import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildImageChunks,
  mergeSingleMatchOcrResults,
  parseGeminiJson,
  sortFilesNaturally,
  validateMatchGroups,
  type RawGeminiOutput,
} from "./ocrMerge";
import type { Team } from "./types";

describe("ocrMerge", () => {
  it("validates Stage 1 match index groups strictly", () => {
    assert.deepEqual(validateMatchGroups([[0, 1, 2], [3, 4, 5]], 6), [
      [0, 1, 2],
      [3, 4, 5],
    ]);
    // Missing index
    assert.equal(validateMatchGroups([[0, 1], [3, 4, 5]], 6), null);
    // Duplicate index
    assert.equal(validateMatchGroups([[0, 1, 2], [2, 3, 4, 5]], 6), null);
    // Out of range
    assert.equal(validateMatchGroups([[0, 1, 6]], 6), null);
    // Empty sub-array
    assert.equal(validateMatchGroups([[0, 1, 2], []], 3), null);
  });

  it("parses plain JSON and repairs truncated JSON", () => {
    const plain = parseGeminiJson('{"matches_detected":1,"groups":[]}');
    assert.equal(plain.jsonRepaired, false);
    assert.equal(plain.parsed.matches_detected, 1);

    const fenced = parseGeminiJson('```json\n{"matches_detected":2,"groups":[]}\n```');
    assert.equal(fenced.jsonRepaired, false);
    assert.equal(fenced.parsed.matches_detected, 2);

    const truncated = parseGeminiJson(
      '{"matches_detected":1,"groups":[{"group":"EST","players":["P1"],"matches":[{"match":1,"position":1,"playerKills":{"P1":4}}]}',
    );
    assert.equal(truncated.jsonRepaired, true);
    assert.equal(truncated.parsed.groups[0].group, "EST");

    // Handles trailing non-whitespace text / second block after valid JSON (position-after-JSON error)
    const trailingGarbage = parseGeminiJson(
      '{"matches_detected":1,"groups":[{"group":"EST","players":["P1"],"matches":[{"match":1,"position":1,"playerKills":{"P1":5}}]}]}\n   extra trailing text }',
    );
    assert.equal(trailingGarbage.jsonRepaired, true);
    assert.equal(trailingGarbage.parsed.groups[0].group, "EST");

    const trailingSecondObj = parseGeminiJson(
      '{"matches_detected":1,"groups":[{"group":"Medicine","players":["M1"],"matches":[{"match":1,"position":2,"playerKills":{"M1":2}}]}]}\n{"note":"ignored"}',
    );
    assert.equal(trailingSecondObj.jsonRepaired, true);
    assert.equal(trailingSecondObj.parsed.groups[0].group, "Medicine");

    // Recovers from invalid \u or backslash escapes (e.g. decorative clan glyph mis-escaped by Gemini)
    const badUnicodeEscape = parseGeminiJson(
      '{"matches_detected":1,"groups":[{"group":"EST","players":["P\\u12G"],"matches":[{"match":1,"position":1,"playerKills":{"P\\u12G":3}}]}]}',
    );
    assert.equal(badUnicodeEscape.jsonRepaired, true);
    assert.equal(badUnicodeEscape.parsed.groups[0].players[0], "P\\u12G");

    // Preserves valid \uXXXX and escaped backslashes when repairing another invalid escape
    const mixedEscapes = parseGeminiJson(
      '{"matches_detected":1,"groups":[{"group":"EST","players":["\\u0041\\\\B\\d"],"matches":[{"match":1,"position":1,"playerKills":{"\\u0041\\\\B\\d":2}}]}]}',
    );
    assert.equal(mixedEscapes.jsonRepaired, true);
    assert.equal(mixedEscapes.parsed.groups[0].players[0], "A\\B\\d");
  });

  it("merges multiple matches and isolates unrelated unmatched letters", () => {
    const teams: Team[] = [
      { id: "1", name: "Medicine", players: ["MA・KEI"] },
      { id: "2", name: "EST", players: ["ESTxPlayer"] },
    ];

    const m1: RawGeminiOutput = {
      matches_detected: 1,
      groups: [
        {
          group: "Medicine",
          players: ["MA・KEI"],
          matches: [{ match: 1, position: 1, playerKills: { "MA・KEI": 6 } }],
        },
        {
          group: "A",
          players: ["RandomOne"],
          matches: [{ match: 1, position: 5, playerKills: { RandomOne: 2 } }],
        },
      ],
    };

    const m2: RawGeminiOutput = {
      matches_detected: 1,
      groups: [
        {
          group: "medicine",
          players: ["MA・KEI", "medDONNIE"],
          matches: [{ match: 1, position: 2, playerKills: { "MA・KEI": 3, medDONNIE: 1 } }],
        },
        {
          group: "A",
          players: ["DifferentSquad"],
          matches: [{ match: 1, position: 4, playerKills: { DifferentSquad: 4 } }],
        },
      ],
    };

    const merged = mergeSingleMatchOcrResults([m1, m2], teams);
    assert.equal(merged.matches_detected, 2);
    assert.equal(merged.groups.length, 3);

    const medicine = merged.groups.find((g) => g.group === "Medicine")!;
    assert.equal(medicine.matches.length, 2);
    assert.deepEqual(
      medicine.matches.map((m) => m.match),
      [1, 2],
    );
    assert.deepEqual(medicine.players, ["MA・KEI", "medDONNIE"]);

    // Unmatched "A" from M1 and M2 had zero overlapping players so they stay separate
    const unmatched = merged.groups.filter((g) => g.group !== "Medicine");
    assert.equal(unmatched.length, 2);
    assert.notEqual(unmatched[0].group, unmatched[1].group);
  });

  it("self-heals when Stage 1 accidentally splits one match into two halves", () => {
    const teams: Team[] = [
      { id: "1", name: "Medicine" },
      { id: "2", name: "EST" },
      { id: "3", name: "PNAR" },
    ];

    const half1: RawGeminiOutput = {
      matches_detected: 1,
      groups: [
        {
          group: "Medicine",
          players: ["P1", "P2"],
          matches: [{ match: 1, position: 1, playerKills: { P1: 5, P2: 2 } }],
        },
        {
          group: "EST",
          players: ["E1"],
          matches: [{ match: 1, position: 2, playerKills: { E1: 3 } }],
        },
      ],
    };

    const half2: RawGeminiOutput = {
      matches_detected: 1,
      groups: [
        {
          group: "Medicine",
          players: ["P1", "P2"],
          matches: [{ match: 1, position: 1, playerKills: { P1: 5, P2: 2 } }],
        },
        {
          group: "EST",
          players: ["E1"],
          matches: [{ match: 1, position: 2, playerKills: { E1: 3 } }],
        },
        {
          group: "PNAR",
          players: ["N1"],
          matches: [{ match: 1, position: 14, playerKills: { N1: 1 } }],
        },
      ],
    };

    const merged = mergeSingleMatchOcrResults([half1, half2], teams);
    assert.equal(merged.matches_detected, 1);
    assert.equal(merged.groups.length, 3);
    assert.equal(merged.groups.find((g) => g.group === "PNAR")?.matches[0].match, 1);
    assert.equal(merged.groups.find((g) => g.group === "PNAR")?.matches[0].position, 14);
  });

  it("deduplicates stylized Unicode math-font variants via NFKC and roster match", () => {
    const teams: Team[] = [
      { id: "s1", name: "𓊈𒆜𝑆𝐩𝐚𝑟𝒕𝑎𝐧𝑠𒆜𓊉", players: ["RoudBER", "OGxJOKER07"] },
    ];
    const m1: RawGeminiOutput = {
      matches_detected: 1,
      groups: [
        {
          group: "𓊈𒆜𝑆𝐩𝐚𝑟𝒕𝑎𝐧𝑠𒆜𓊉",
          players: ["RoudBER", "OGxJOKER07"],
          matches: [{ match: 1, position: 7, playerKills: { RoudBER: 0, OGxJOKER07: 1 } }],
        },
      ],
    };
    const m2: RawGeminiOutput = {
      matches_detected: 1,
      groups: [
        {
          group: "𓊈𒆜𝑆𝑝𝑎𝑟𝑡𝑎𝑛𝑠𒆜𓊉", // different bold/italic math glyphs
          players: ["RoudbeR", "OGxJOKER07"],
          matches: [{ match: 1, position: 8, playerKills: { RoudbeR: 0, OGxJOKER07: 1 } }],
        },
      ],
    };

    const merged = mergeSingleMatchOcrResults([m1, m2], teams);
    assert.equal(merged.matches_detected, 2);
    assert.equal(merged.groups.length, 1);
    assert.equal(merged.groups[0].matches.length, 2);
  });

  it("chunks large image batches safely by both count and byte budget", () => {
    const sizes = new Array(25).fill(100_000);
    assert.deepEqual(buildImageChunks(sizes, 10, 14_000_000), [
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
      [10, 11, 12, 13, 14, 15, 16, 17, 18, 19],
      [20, 21, 22, 23, 24],
    ]);

    const heavy = [600, 600, 600, 600, 600];
    assert.deepEqual(buildImageChunks(heavy, 10, 1300), [
      [0, 1],
      [2, 3],
      [4],
    ]);
  });

  it("stitches headless scroll continuation (#11..#15) after #1..#10 across chunk boundary", () => {
    const teams: Team[] = [
      { id: "t1", name: "EST", players: ["P1"] },
      { id: "t2", name: "PNAR", players: ["P2"] },
      { id: "t3", name: "MRK", players: ["P3"] },
    ];
    const chunk1: RawGeminiOutput = {
      matches_detected: 1,
      groups: [
        { group: "EST", players: ["P1"], matches: [{ match: 1, position: 1, playerKills: { P1: 4 } }] },
        { group: "PNAR", players: ["P2"], matches: [{ match: 1, position: 2, playerKills: { P2: 2 } }] },
      ],
    };
    const chunk2: RawGeminiOutput = {
      matches_detected: 1,
      groups: [
        { group: "MRK", players: ["P3"], matches: [{ match: 1, position: 11, playerKills: { P3: 1 } }] },
      ],
    };

    const merged = mergeSingleMatchOcrResults([chunk1, chunk2], teams);
    assert.equal(merged.matches_detected, 1);
    assert.equal(merged.groups.length, 3);
    assert.equal(merged.groups.find((g) => g.group === "MRK")?.matches[0].match, 1);
    assert.equal(merged.groups.find((g) => g.group === "MRK")?.matches[0].position, 11);
  });

  it("stitches overlapping boundary scroll continuation (#1..#8 + #8..#14) across chunks", () => {
    const teams: Team[] = [
      { id: "t1", name: "EST", players: ["P1"] },
      { id: "t2", name: "PNAR", players: ["P2"] },
      { id: "t3", name: "MRK", players: ["P3"] },
    ];
    const chunk1: RawGeminiOutput = {
      matches_detected: 1,
      groups: [
        { group: "EST", players: ["P1"], matches: [{ match: 1, position: 1, playerKills: { P1: 5 } }] },
        { group: "PNAR", players: ["P2"], matches: [{ match: 1, position: 8, playerKills: { P2: 2 } }] },
      ],
    };
    const chunk2: RawGeminiOutput = {
      matches_detected: 1,
      groups: [
        { group: "PNAR", players: ["P2"], matches: [{ match: 1, position: 8, playerKills: { P2: 2 } }] },
        { group: "MRK", players: ["P3"], matches: [{ match: 1, position: 14, playerKills: { P3: 1 } }] },
      ],
    };

    const merged = mergeSingleMatchOcrResults([chunk1, chunk2], teams);
    assert.equal(merged.matches_detected, 1);
    assert.equal(merged.groups.length, 3);
    assert.equal(merged.groups.find((g) => g.group === "MRK")?.matches[0].match, 1);
    assert.equal(merged.groups.find((g) => g.group === "MRK")?.matches[0].position, 14);
  });

  it("stitches small 1-image top fragment (#1..#3) with scroll continuation (#3..#6)", () => {
    const teams: Team[] = [
      { id: "t1", name: "EST", players: ["P1"] },
      { id: "t2", name: "PNAR", players: ["P2"] },
      { id: "t3", name: "MRK", players: ["P3"] },
    ];
    const chunk1: RawGeminiOutput = {
      matches_detected: 1,
      groups: [
        { group: "EST", players: ["P1"], matches: [{ match: 1, position: 1, playerKills: { P1: 4 } }] },
        { group: "PNAR", players: ["P2"], matches: [{ match: 1, position: 3, playerKills: { P2: 2 } }] },
      ],
    };
    const chunk2: RawGeminiOutput = {
      matches_detected: 1,
      groups: [
        { group: "PNAR", players: ["P2"], matches: [{ match: 1, position: 3, playerKills: { P2: 2 } }] },
        { group: "MRK", players: ["P3"], matches: [{ match: 1, position: 6, playerKills: { P3: 1 } }] },
      ],
    };

    const merged = mergeSingleMatchOcrResults([chunk1, chunk2], teams);
    assert.equal(merged.matches_detected, 1);
    assert.equal(merged.groups.length, 3);
    assert.equal(merged.groups.find((g) => g.group === "MRK")?.matches[0].match, 1);
    assert.equal(merged.groups.find((g) => g.group === "MRK")?.matches[0].position, 6);
  });

  it("sorts WhatsApp duplicate-second media files naturally before grouping", () => {
    const ordered = sortFilesNaturally([
      { name: "WhatsApp Image 2026-11-29 at 11.24.16 AM (2).jpeg" },
      { name: "WhatsApp Image 2026-11-29 at 11.24.16 AM (1).jpeg" },
      { name: "WhatsApp Image 2026-11-29 at 11.24.16 AM.jpeg" },
      { name: "WhatsApp Image 2026-11-29 at 11.24.15 AM.jpeg" },
    ]).map((f) => f.name);
    assert.deepEqual(ordered, [
      "WhatsApp Image 2026-11-29 at 11.24.15 AM.jpeg",
      "WhatsApp Image 2026-11-29 at 11.24.16 AM.jpeg",
      "WhatsApp Image 2026-11-29 at 11.24.16 AM (1).jpeg",
      "WhatsApp Image 2026-11-29 at 11.24.16 AM (2).jpeg",
    ]);
  });

  it("accepts anchored Stage 1 grouping objects with indices", () => {
    assert.deepEqual(
      validateMatchGroups(
        [
          { top1: "P1 3 finishes", indices: [0, 1, 2] },
          { top1: "P2 0 finishes", indices: [3, 4, 5] },
        ],
        6,
      ),
      [
        [0, 1, 2],
        [3, 4, 5],
      ],
    );
  });

  it("never collapses two different positions from the same match that share a registered name", () => {
    const teams: Team[] = [
      { id: "t1", name: "HELLOW NIGGA", players: ["ACMARWEIN", "NIGGAm", "BROPANIC", "RIMYy"] },
    ];
    const match1: RawGeminiOutput = {
      matches_detected: 1,
      groups: [
        {
          group: "HELLOW NIGGA",
          players: ["4DExBanOGzEST", "Eatfuvkandfly"],
          matches: [{ match: 1, position: 20, playerKills: { "4DExBanOGzEST": 0, Eatfuvkandfly: 2 } }],
        },
        {
          group: "HELLOW NIGGA",
          players: ["RIMYy", "ACMARWEIN", "BROPANIC", "NIGGAm"],
          matches: [{ match: 1, position: 19, playerKills: { RIMYy: 0, ACMARWEIN: 0, BROPANIC: 0, NIGGAm: 0 } }],
        },
      ],
    };

    const merged = mergeSingleMatchOcrResults([match1], teams);
    assert.equal(merged.groups.length, 2);
    const canonical = merged.groups.find((g) => g.group === "HELLOW NIGGA");
    assert.equal(canonical?.matches[0].position, 19);
    const secondary = merged.groups.find((g) => g.group !== "HELLOW NIGGA");
    assert.equal(secondary?.matches[0].position, 20);
  });

  it("resolves mislabeled teams by best registered roster overlap including diacritics without spawning phantom groups", () => {
    const teams: Team[] = [
      { id: "t-partit", name: "PARTIT", players: ["Pw×Bahkthang", "JJustFolen", "LehkaipathAr", "Goblïnd"] },
      { id: "t-9human", name: "9HUMAN", players: ["Buaid", "Saaaalit", "DANTE×D", "BAHTRACK99"] },
      { id: "t-4ue", name: "4 Unmatched Elite", players: ["4UExLeeXD", "4UExKolisTheOG", "4UExVENOM"] },
      { id: "t-estx4de", name: "ESTx4DE", players: ["4DExBanOGzEST", "INTxWITCH30", "R4Ý", "FATALxCornor14"] },
    ];

    const match1: RawGeminiOutput = {
      matches_detected: 1,
      groups: [
        {
          group: "9HUMAN",
          players: ["Pw×Bahkthang", "JJustFolen", "LehkaipathAr", "Goblind", "月Buaid", "Saaaalit", "DANTE×D", "BAHTRACK99"],
          matches: [
            { match: 1, position: 9, playerKills: { "Pw×Bahkthang": 0, JJustFolen: 1, LehkaipathAr: 0, Goblind: 1 } },
            { match: 1, position: 17, playerKills: { 月Buaid: 0, Saaaalit: 0, "DANTE×D": 0, BAHTRACK99: 0 } },
          ],
        },
      ],
    };

    const match2: RawGeminiOutput = {
      matches_detected: 1,
      groups: [
        {
          group: "PARTIT",
          players: ["Pw×Bahkthang", "JJustFolen", "LehkaipathAr", "Goblïnd"],
          matches: [{ match: 1, position: 6, playerKills: { "Pw×Bahkthang": 0, JJustFolen: 0, LehkaipathAr: 0, "Goblïnd": 0 } }],
        },
        {
          group: "ESTx4DE",
          players: ["Khon buaid", "4UExVENOM", "4UExKolisTheOG"],
          matches: [{ match: 1, position: 18, playerKills: { "Khon buaid": 0, "4UExVENOM": 0, "4UExKolisTheOG": 1 } }],
        },
        {
          group: "ESTx4DE",
          players: ["4DExBanOGzEST", "INTxWITCH30", "R4Ý", "FATALxCornor14"],
          matches: [{ match: 1, position: 21, playerKills: { "4DExBanOGzEST": 0, "INTxWITCH30": 0, "R4Ý": 1, "FATALxCornor14": 0 } }],
        },
      ],
    };

    const merged = mergeSingleMatchOcrResults([match1, match2], teams);
    assert.equal(merged.matches_detected, 2);
    assert.equal(merged.groups.length, 4);
    assert.deepEqual(
      merged.groups.map((g) => g.group).sort(),
      ["4 Unmatched Elite", "9HUMAN", "ESTx4DE", "PARTIT"],
    );
    const partit = merged.groups.find((g) => g.group === "PARTIT");
    assert.deepEqual(partit?.matches.map((m) => [m.match, m.position]), [
      [1, 9],
      [2, 6],
    ]);
    const fourUe = merged.groups.find((g) => g.group === "4 Unmatched Elite");
    assert.deepEqual(fourUe?.matches.map((m) => [m.match, m.position]), [[2, 18]]);
  });

  it("reconciles a displaced Match 1 block into its registered team seen later in Match 2", () => {
    const teams: Team[] = [
      { id: "t-partit", name: "PARTIT", players: [] },
      { id: "t-9human", name: "9HUMAN", players: ["Saaaalit", "DANTE×D"] },
    ];

    const match1: RawGeminiOutput = {
      matches_detected: 1,
      groups: [
        {
          group: "9HUMAN",
          players: ["Pw×Bahkthang", "JJustFolen", "LehkaipathAr", "Goblind", "月Buaid", "Saaaalit", "DANTE×D", "BAHTRACK99"],
          matches: [
            { match: 1, position: 9, playerKills: { "Pw×Bahkthang": 0, JJustFolen: 1, LehkaipathAr: 0, Goblind: 1 } },
            { match: 1, position: 17, playerKills: { 月Buaid: 0, Saaaalit: 0, "DANTE×D": 0, BAHTRACK99: 0 } },
          ],
        },
      ],
    };

    const match2: RawGeminiOutput = {
      matches_detected: 1,
      groups: [
        {
          group: "PARTIT",
          players: ["Pw×Bahkthang", "JJustFolen", "LehkaipathAr", "Goblïnd"],
          matches: [{ match: 1, position: 6, playerKills: { "Pw×Bahkthang": 0, JJustFolen: 0, LehkaipathAr: 0, "Goblïnd": 0 } }],
        },
      ],
    };

    const merged = mergeSingleMatchOcrResults([match1, match2], teams);
    assert.equal(merged.groups.length, 2);
    const partit = merged.groups.find((g) => g.group === "PARTIT");
    assert.deepEqual(partit?.matches.map((m) => [m.match, m.position]), [
      [1, 9],
      [2, 6],
    ]);
  });

  it("coalesces duplicate #1/#2 match slices despite 1-glyph OCR drift without double-counting kills", () => {
    const teams: Team[] = [
      { id: "t-hn", name: "HELLOW NIGGA", players: ["NIGGAm", "ACMARWEIN", "I'D WIN", "×BROPANIC"] },
      { id: "t-pnar", name: "PNAR", players: ["MxDUH", "CxZRX", "CxDISKO", "YAMATO1666"] },
    ];

    const leakedSliceFromM2: RawGeminiOutput = {
      matches_detected: 1,
      groups: [
        {
          group: "HELLOW NIGGA",
          players: ["NIGGAm", "ACMARWEIN", "I'D WIN", "メBROPANIC"],
          matches: [{ match: 1, position: 1, playerKills: { NIGGAm: 3, ACMARWEIN: 1, "I'D WIN": 6, "メBROPANIC": 2 } }],
        },
        {
          group: "PNAR",
          players: ["MxDUH", "CxZRX", "CxDISKO", "YAMATO1666"],
          matches: [{ match: 1, position: 2, playerKills: { MxDUH: 3, CxZRX: 4, CxDISKO: 3, YAMATO1666: 1 } }],
        },
      ],
    };

    const fullSliceM3: RawGeminiOutput = {
      matches_detected: 1,
      groups: [
        {
          group: "HELLOW NIGGA",
          players: ["NIGGAm", "ACMARWEIN", "I'D WIN", "×BROPANIC"],
          matches: [{ match: 1, position: 1, playerKills: { NIGGAm: 3, ACMARWEIN: 1, "I'D WIN": 6, "×BROPANIC": 2 } }],
        },
        {
          group: "PNAR",
          players: ["MxDUH", "CxZRX", "CxDISKO", "YAMATOI666"],
          matches: [{ match: 1, position: 2, playerKills: { MxDUH: 3, CxZRX: 4, CxDISKO: 3, YAMATOI666: 1 } }],
        },
      ],
    };

    const merged = mergeSingleMatchOcrResults([leakedSliceFromM2, fullSliceM3], teams);
    assert.equal(merged.matches_detected, 1);
    assert.equal(merged.groups.length, 2);

    const hn = merged.groups.find((g) => g.group === "HELLOW NIGGA");
    const hnKills = Object.values(hn?.matches[0].playerKills ?? {}).reduce((a, b) => a + b, 0);
    assert.equal(hnKills, 12);
    assert.equal(Object.keys(hn?.matches[0].playerKills ?? {}).length, 4);

    const pnar = merged.groups.find((g) => g.group === "PNAR");
    const pnarKills = Object.values(pnar?.matches[0].playerKills ?? {}).reduce((a, b) => a + b, 0);
    assert.equal(pnarKills, 11);
    assert.equal(Object.keys(pnar?.matches[0].playerKills ?? {}).length, 4);
  });

  it("strips adjacent edge-bleed players and unifies symbol-drift spellings without merging distinct players", () => {
    const teams: Team[] = [
      { id: "t-t2k", name: "t2k", players: ["T2K CHeeTah", "M4MARIT'"] },
      { id: "t-lmb", name: "Lmb", players: ["MxDUH", "SCOOBY Doo", "xParaboY", "M×F×W×"] },
      { id: "t-mrk", name: "MRK ESPORTS", players: ["MRK々FRED", "MRK٭NIKKYBOY"] },
      { id: "t-heal", name: "HEALING", players: ["亗AXEツ", "乛LM10×͜×"] },
      { id: "t-nong", name: "NONGSHIM", players: ["爪尺孔ㄥ凵", "FAaaaaahz"] },
      { id: "t-tac", name: "Tactical sports", players: ["NØI・ĀYŪB"] },
    ];

    const m1: RawGeminiOutput = {
      matches_detected: 1,
      groups: [
        {
          group: "MRK ESPORTS",
          players: ["MRK⁕FRED", "MRK⛄NIKKYBOY"],
          matches: [{ match: 1, position: 8, playerKills: { "MRK⁕FRED": 2, "MRK⛄NIKKYBOY": 1 } }],
        },
        {
          group: "HEALING",
          players: ["╜AXEツ", "şLM10×◝×"],
          matches: [{ match: 1, position: 6, playerKills: { "╜AXEツ": 1, "şLM10×◝×": 3 } }],
        },
        {
          group: "NONGSHIM",
          players: ["㋟尺孜ㄭㄯ", "FAaaaaahha"],
          matches: [{ match: 1, position: 11, playerKills: { "㋟尺孜ㄭㄯ": 0, FAaaaaahha: 1 } }],
        },
        {
          group: "Tactical sports",
          players: ["NØI・ĀYŠB"],
          matches: [{ match: 1, position: 2, playerKills: { "NØI・ĀYŠB": 0 } }],
        },
        {
          group: "t2k",
          players: ["T2K CHeeTah", "M4MARIT'", "MxDUH"],
          matches: [{ match: 1, position: 14, playerKills: { "T2K CHeeTah": 1, "M4MARIT'": 0, MxDUH: 0 } }],
        },
        {
          group: "Lmb",
          players: ["MxDUH", "SCOOBY Doo", "xParaboY", "M×F×W×"],
          matches: [{ match: 1, position: 15, playerKills: { MxDUH: 0, "SCOOBY Doo": 1, xParaboY: 0, "M×F×W×": 0 } }],
        },
      ],
    };

    const merged = mergeSingleMatchOcrResults([m1], teams);

    const t2k = merged.groups.find((g) => g.group === "t2k");
    assert.deepEqual(t2k?.matches[0].playerKills, { "T2K CHeeTah": 1, "M4MARIT'": 0 });
    assert.ok(!t2k?.players.includes("MxDUH"));

    const mrk = merged.groups.find((g) => g.group === "MRK ESPORTS");
    assert.deepEqual(mrk?.matches[0].playerKills, { "MRK々FRED": 2, "MRK٭NIKKYBOY": 1 });

    const heal = merged.groups.find((g) => g.group === "HEALING");
    assert.deepEqual(heal?.matches[0].playerKills, { "亗AXEツ": 1, "乛LM10×͜×": 3 });

    const nong = merged.groups.find((g) => g.group === "NONGSHIM");
    assert.deepEqual(nong?.matches[0].playerKills, { "爪尺孔ㄥ凵": 0, FAaaaaahha: 1 });

    const tac = merged.groups.find((g) => g.group === "Tactical sports");
    assert.deepEqual(tac?.matches[0].playerKills, { "NØI・ĀYŪB": 0 });
  });

  it("preserves richer screen spellings over plain registration names and unifies cross-match 1/I/5/S drift", () => {
    const prodRoster: Team[] = [
      { id: "t1", name: "Tactical sports", players: ["Ninja Sumit", "TAC sharping"] },
      { id: "t2", name: "Lmb", players: ["FINAL BOSS", "Mxduh"] },
      { id: "t3", name: "DIVINE ESPORTS", players: ["DExGHOUL"] },
      { id: "t4", name: "4DE", players: ["I’D WIN"] },
    ];

    const m1: RawGeminiOutput = {
      matches_detected: 1,
      groups: [
        {
          group: "Tactical sports",
          players: ["NINJAダSÚMIT", "TACxSHARPING"],
          matches: [{ match: 1, position: 1, playerKills: { "NINJAダSÚMIT": 2, TACxSHARPING: 3 } }],
        },
        {
          group: "Lmb",
          players: ["〖FINAL〗BOSS", "MxDUH"],
          matches: [{ match: 1, position: 2, playerKills: { "〖FINAL〗BOSS": 1, MxDUH: 0 } }],
        },
        {
          group: "DIVINE ESPORTS",
          players: ["DExGHOUL15"],
          matches: [{ match: 1, position: 3, playerKills: { DExGHOUL15: 4 } }],
        },
        {
          group: "4DE",
          players: ["I'D WIN"],
          matches: [{ match: 1, position: 4, playerKills: { "I'D WIN": 2 } }],
        },
      ],
    };

    const m2: RawGeminiOutput = {
      matches_detected: 1,
      groups: [
        {
          group: "Lmb",
          players: ["〖FINAL〗BOSS", "MxDUH"],
          matches: [{ match: 1, position: 1, playerKills: { "〖FINAL〗BOSS": 2, MxDUH: 1 } }],
        },
        {
          group: "DIVINE ESPORTS",
          players: ["DExGHOULIS"],
          matches: [{ match: 1, position: 4, playerKills: { DExGHOULIS: 2 } }],
        },
        {
          group: "4DE",
          players: ["I'D W1N"],
          matches: [{ match: 1, position: 5, playerKills: { "I'D W1N": 1 } }],
        },
      ],
    };

    const m3: RawGeminiOutput = {
      matches_detected: 1,
      groups: [
        {
          group: "Tactical sports",
          players: ["NINJAダSÚMIT", "TACxSHARPING"],
          matches: [{ match: 1, position: 1, playerKills: { "NINJAダSÚMIT": 5, TACxSHARPING: 1 } }],
        },
        {
          group: "DIVINE ESPORTS",
          players: ["DExGHOUL15"],
          matches: [{ match: 1, position: 5, playerKills: { DExGHOUL15: 1 } }],
        },
        {
          group: "4DE",
          players: ["I'D WIN"],
          matches: [{ match: 1, position: 6, playerKills: { "I'D WIN": 0 } }],
        },
      ],
    };

    const merged = mergeSingleMatchOcrResults([m1, m2, m3], prodRoster);

    const tac = merged.groups.find((g) => g.group === "Tactical sports");
    assert.deepEqual(tac?.matches[0].playerKills, { "NINJAダSÚMIT": 2, TACxSHARPING: 3 });

    const lmb = merged.groups.find((g) => g.group === "Lmb");
    assert.deepEqual(lmb?.matches[0].playerKills, { "〖FINAL〗BOSS": 1, MxDUH: 0 });

    const divine = merged.groups.find((g) => g.group === "DIVINE ESPORTS");
    assert.equal(divine?.players.length, 1);
    assert.deepEqual(divine?.matches.map((m) => m.playerKills), [
      { DExGHOUL15: 4 },
      { DExGHOUL15: 2 },
      { DExGHOUL15: 1 },
    ]);

    const fourDe = merged.groups.find((g) => g.group === "4DE");
    assert.equal(fourDe?.players.length, 1);
    assert.deepEqual(fourDe?.matches.map((m) => m.playerKills), [
      { "I'D WIN": 2 },
      { "I'D WIN": 1 },
      { "I'D WIN": 0 },
    ]);
  });

  it("unifies cross-match player splits even when noisy duplicate variants exist in registered rosters", () => {
    const noisyRoster: Team[] = [
      { id: "r1", name: "4DE", players: ["I’D WIN", "I'D W1N"] },
      { id: "r2", name: "Team Kakashi", players: ["Yourstepdad"] },
      { id: "r3", name: "NONGSHIM", players: ["KynditxTmoh", "Kyndit×Tmoh"] },
      { id: "r4", name: "We The Maniac (WTM)", players: ["WTM×xSILENCEx", "WTM××SILENCEx"] },
      { id: "r5", name: "Mawkyrwat-MKT", players: ["MKT•EXODUS", "MKT•DROK"] },
      { id: "r6", name: "MRK ESPORTS", players: ["MRK٭NIKKYBOY"] },
      { id: "r7", name: "HEALING", players: ["乛LMI0×͜×", "乛LM10×͜×"] },
      { id: "r8", name: "777Shillong", players: ["Dantayy"] },
    ];

    const slice = (
      match: number,
      pos: number,
      group: string,
      playerKills: Record<string, number>,
    ): RawGeminiOutput => ({
      matches_detected: 1,
      groups: [{ group, players: Object.keys(playerKills), matches: [{ match, position: pos, playerKills }] }],
    });

    const m1 = {
      matches_detected: 1,
      groups: [
        slice(1, 1, "Team Kakashi", { Yourstepdäd: 9 }).groups[0],
        slice(1, 2, "4DE", { "I'D WIN": 0 }).groups[0],
        slice(1, 3, "NONGSHIM", { "Kyndit×Tmoh": 0 }).groups[0],
        slice(1, 4, "We The Maniac (WTM)", { "WTM××SILENCEx": 0 }).groups[0],
        slice(1, 5, "Mawkyrwat-MKT", { "MKT • EXO D US": 1, "MKT • DROK": 0 }).groups[0],
        slice(1, 6, "MRK ESPORTS", { "MRK٭NIKKYBOY": 0 }).groups[0],
        slice(1, 7, "HEALING", { "乛LM10×͜×": 0 }).groups[0],
        slice(1, 8, "777Shillong", { Dantayyy: 1 }).groups[0],
      ],
    };
    const m2 = {
      matches_detected: 1,
      groups: [
        slice(1, 1, "Team Kakashi", { Yourstepdäd: 6 }).groups[0],
        slice(1, 2, "4DE", { "I'D WIN": 3 }).groups[0],
        slice(1, 3, "NONGSHIM", { "Kyndit×Tmoh": 1 }).groups[0],
        slice(1, 4, "We The Maniac (WTM)", { "WTM×xSILENCEx": 0 }).groups[0],
        slice(1, 5, "Mawkyrwat-MKT", { "MKT • EXO D US": 1, "MKT•DROK": 1 }).groups[0],
        slice(1, 6, "MRK ESPORTS", { "MRK*®NIKKYBOY": 2 }).groups[0],
        slice(1, 7, "HEALING", { "叮LMID0×‿×": 0 }).groups[0],
        slice(1, 8, "777Shillong", { Dantayyyy: 0 }).groups[0],
      ],
    };
    const m3 = {
      matches_detected: 1,
      groups: [
        slice(1, 1, "Team Kakashi", { Yourstepdad: 9 }).groups[0],
        slice(1, 2, "4DE", { "I’D WIN": 3 }).groups[0],
        slice(1, 3, "NONGSHIM", { KynditxTmoh: 1 }).groups[0],
        slice(1, 4, "We The Maniac (WTM)", { "WTM××SILENCEx": 0 }).groups[0],
        slice(1, 5, "Mawkyrwat-MKT", { "MKT • EXO D US": 2, "MKT•DROK": 1 }).groups[0],
        slice(1, 6, "MRK ESPORTS", { "MRK٭NIKKYBOY": 0 }).groups[0],
        slice(1, 7, "HEALING", { "乛LM10×͜×": 1 }).groups[0],
        slice(1, 8, "777Shillong", { Dantayyyy: 2 }).groups[0],
      ],
    };

    const merged = mergeSingleMatchOcrResults([m1, m2, m3], noisyRoster);

    const fourDe = merged.groups.find((g) => g.group === "4DE");
    assert.deepEqual(fourDe?.players, ["I'D WIN"]);

    const kakashi = merged.groups.find((g) => g.group === "Team Kakashi");
    assert.deepEqual(kakashi?.players, ["Yourstepdäd"]);

    const nong = merged.groups.find((g) => g.group === "NONGSHIM");
    assert.deepEqual(nong?.players, ["Kyndit×Tmoh"]);

    const wtm = merged.groups.find((g) => g.group === "We The Maniac (WTM)");
    assert.deepEqual(wtm?.players, ["WTM××SILENCEx"]);

    const mkt = merged.groups.find((g) => g.group === "Mawkyrwat-MKT");
    assert.deepEqual(mkt?.players, ["MKT • EXO D US", "MKT•DROK"]);

    const mrk = merged.groups.find((g) => g.group === "MRK ESPORTS");
    assert.deepEqual(mrk?.players, ["MRK٭NIKKYBOY"]);

    const heal = merged.groups.find((g) => g.group === "HEALING");
    assert.deepEqual(heal?.players, ["乛LM10×͜×"]);

    const s777 = merged.groups.find((g) => g.group === "777Shillong");
    assert.deepEqual(s777?.players, ["Dantayyyy"]);
  });
});
