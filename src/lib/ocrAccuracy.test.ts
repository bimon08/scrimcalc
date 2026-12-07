import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { auditOcrOutput, buildAssignedOcrPreview, diffOcrOutputs } from "./ocrAccuracy";
import type { RawGeminiOutput } from "./ocrMerge";
import type { Team } from "./types";

const sampleTeams: Team[] = [
  { id: "t1", name: "Team Alpha", players: ["A1", "A2", "A3", "A4"] },
  { id: "t2", name: "Team Bravo", players: ["B1", "B2", "B3", "B4"] },
];

describe("ocrAccuracy helpers", () => {
  it("flags duplicate positions and merged squads cleanly", () => {
    const raw: RawGeminiOutput = {
      matches_detected: 1,
      groups: [
        {
          group: "Team Alpha",
          players: ["A1", "A2"],
          matches: [{ match: 1, position: 2, playerKills: { A1: 3, A2: 1 } }],
        },
        {
          group: "Team Bravo",
          players: ["B1", "B2", "B3", "B4", "Extra"],
          matches: [
            {
              match: 1,
              position: 2,
              playerKills: { B1: 2, B2: 1, B3: 0, B4: 0, Extra: 1 },
            },
          ],
        },
      ],
    };

    const issues = auditOcrOutput(raw, sampleTeams);
    const codes = new Set(issues.map((i) => i.code));
    assert.ok(codes.has("MISSING_FIRST_PLACE"));
    assert.ok(codes.has("DUPLICATE_POSITION"));
    assert.ok(codes.has("MERGED_SQUAD"));
  });

  it("computes match diffs and total kill deltas between user scan and retest", () => {
    const before: RawGeminiOutput = {
      matches_detected: 1,
      groups: [
        {
          group: "Team Alpha",
          players: ["A1", "A2"],
          matches: [{ match: 1, position: 1, playerKills: { A1: 1, A2: 0 } }],
        },
      ],
    };
    const after: RawGeminiOutput = {
      matches_detected: 1,
      groups: [
        {
          group: "Team Alpha",
          players: ["A1", "A2"],
          matches: [{ match: 1, position: 1, playerKills: { A1: 4, A2: 0 } }],
        },
        {
          group: "Team Bravo",
          players: ["B1"],
          matches: [{ match: 1, position: 2, playerKills: { B1: 2 } }],
        },
      ],
    };

    const diff = diffOcrOutputs(before, after, sampleTeams);
    assert.equal(diff.totalKillsBefore, 1);
    assert.equal(diff.totalKillsAfter, 6);
    assert.equal(diff.changedCount, 2);
    assert.ok(diff.items.some((i) => i.kind === "kills" && i.group === "Team Alpha"));
    assert.ok(diff.items.some((i) => i.kind === "added" && i.group === "Team Bravo"));

    const preview = buildAssignedOcrPreview(after, sampleTeams);
    assert.equal(preview.assigned[0].teamName, "Team Alpha");
  });
});
