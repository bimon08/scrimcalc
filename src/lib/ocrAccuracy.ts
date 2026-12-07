import { autoAssignAndEnrich, normalizeGeminiData } from "./gemini";
import { OCR_MODELS } from "./ocrDiagnostics";
import type { RawGeminiOutput } from "./ocrMerge";
import {
  DEFAULT_BGMI_POINTS,
  type AssignedGroup,
  type GeminiOutput,
  type PointSystem,
  type Team,
  type Tournament,
} from "./types";

export interface OcrSampleImageEntry {
  index: number;
  name: string;
  url: string;
  storagePath?: string;
  assetId?: string;
  mimeType: string;
  sizeKB: number;
  width?: number;
  height?: number;
}

export interface OcrAccuracyIssue {
  severity: "error" | "warning" | "info";
  match?: number;
  group?: string;
  code: string;
  message: string;
}

export interface OcrSampleDiffItem {
  match: number;
  group: string;
  kind: "added" | "removed" | "position" | "kills" | "players";
  detail: string;
  before?: string;
  after?: string;
}

export interface OcrDiffSummary {
  changedCount: number;
  totalKillsBefore: number;
  totalKillsAfter: number;
  groupsBefore: number;
  groupsAfter: number;
  unmatchedBefore: number;
  unmatchedAfter: number;
  items: OcrSampleDiffItem[];
}

export interface OcrRetestRun {
  id: string;
  testedAt: string;
  model: string;
  provider?: string;
  thinkingLevel: string;
  promptMode: "direct" | "single-match" | "custom";
  resolutionMode: "original" | "prod-1600" | "hd-2200";
  includeRoster: boolean;
  imageIndices: number[];
  durationMs: number;
  inputTokens: number;
  outputTokens: number;
  thoughtsTokens?: number;
  jsonRepaired?: boolean;
  status: "success" | "error";
  errorMessage?: string;
  rawOutput?: string;
  parsedOutput?: RawGeminiOutput;
  issues: OcrAccuracyIssue[];
  diff?: OcrDiffSummary;
}

export const ADMIN_RETEST_MODELS: string[] = Array.from(
  new Set([
    ...OCR_MODELS,
    "gemini-2.5-pro",
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
    "gemini-3-pro-preview",
    "gemini-3.1-pro-preview",
  ]),
);

function buildSyntheticTournament(
  teams: Team[],
  pointSystem?: PointSystem | null,
): Tournament {
  return {
    id: "ocr-audit",
    name: "OCR Audit",
    createdAt: "",
    teams: Array.isArray(teams) ? teams : [],
    pointSystem: pointSystem ?? DEFAULT_BGMI_POINTS,
  };
}

/** Normalize and match raw OCR output against a saved team roster snapshot. */
export function buildAssignedOcrPreview(
  raw: RawGeminiOutput | null | undefined,
  teams: Team[],
  pointSystem?: PointSystem | null,
): {
  matchesDetected: number;
  assigned: AssignedGroup[];
  totalKills: number;
  unmatchedCount: number;
} {
  if (!raw || !Array.isArray(raw.groups)) {
    return { matchesDetected: 0, assigned: [], totalKills: 0, unmatchedCount: 0 };
  }
  const tournament = buildSyntheticTournament(teams, pointSystem);
  const rawAsGemini: GeminiOutput = {
    matches_detected: raw.matches_detected ?? 0,
    groups: raw.groups.map((g) => ({
      rank: 0,
      group: g.group,
      players: Array.isArray(g.players) ? g.players : [],
      matches: (g.matches ?? []).map((m) => ({
        match: m.match,
        position: m.position,
        placementPoints: 0,
        playerKills: m.playerKills ?? {},
        teamKills: 0,
        matchPoints: 0,
      })),
      totals: {
        totalPoints: 0,
        chickenDinners: 0,
        totalPlacementPoints: 0,
        totalKills: 0,
        lastMatchPosition: 0,
      },
    })),
  };
  const normalized = normalizeGeminiData(rawAsGemini, tournament);
  const { assigned } = autoAssignAndEnrich(tournament, normalized, {});
  assigned.sort((a, b) => b.totals.totalPoints - a.totals.totalPoints);
  assigned.forEach((g, idx) => {
    g.rank = idx + 1;
  });
  const totalKills = assigned.reduce((sum, g) => sum + g.totals.totalKills, 0);
  const unmatchedCount = assigned.filter((g) => !g.teamId).length;
  return {
    matchesDetected: normalized.matches_detected || 0,
    assigned,
    totalKills,
    unmatchedCount,
  };
}

/** Detect common BGMI scoreboard extraction defects (duplicate slots, merged squads, missing players). */
export function auditOcrOutput(
  raw: RawGeminiOutput | null | undefined,
  teams: Team[],
): OcrAccuracyIssue[] {
  const issues: OcrAccuracyIssue[] = [];
  if (!raw || !Array.isArray(raw.groups) || raw.groups.length === 0) {
    issues.push({
      severity: "error",
      code: "NO_GROUPS",
      message: "No teams/groups were extracted.",
    });
    return issues;
  }

  const byMatchPositions = new Map<number, Map<number, string[]>>();
  const byMatchTeams = new Map<number, Set<string>>();

  const tournament = buildSyntheticTournament(teams);
  const { assigned } = buildAssignedOcrPreview(raw, tournament.teams);

  for (const g of assigned) {
    if (teams.length > 0 && !g.teamId) {
      issues.push({
        severity: "info",
        group: g.group,
        code: "UNMATCHED_GROUP",
        message: `Group "${g.group}" did not auto-match any registered team.`,
      });
    }

    for (const m of g.matches ?? []) {
      const mNum = m.match;
      const killsEntries = Object.entries(m.playerKills ?? {});
      if (killsEntries.length === 0) {
        issues.push({
          severity: "warning",
          match: mNum,
          group: g.teamName || g.group,
          code: "EMPTY_PLAYER_KILLS",
          message: `M${mNum} ${g.teamName || g.group} (#${m.position}) has 0 extracted player rows.`,
        });
      }
      if (killsEntries.length > 4) {
        issues.push({
          severity: "error",
          match: mNum,
          group: g.teamName || g.group,
          code: "MERGED_SQUAD",
          message: `M${mNum} ${g.teamName || g.group} (#${m.position}) has ${killsEntries.length} players (>4) — likely merged two squads.`,
        });
      }
      for (const [playerName, kills] of killsEntries) {
        if (!Number.isFinite(kills) || kills < 0 || kills > 30) {
          issues.push({
            severity: "warning",
            match: mNum,
            group: g.teamName || g.group,
            code: "SUSPICIOUS_KILLS",
            message: `M${mNum} ${g.teamName || g.group}: "${playerName}" has unusual kills (${kills}).`,
          });
        }
      }

      if (!byMatchPositions.has(mNum)) byMatchPositions.set(mNum, new Map());
      const posMap = byMatchPositions.get(mNum)!;
      const list = posMap.get(m.position) ?? [];
      list.push(g.teamName || g.group);
      posMap.set(m.position, list);

      if (g.teamId) {
        const seenTeams = byMatchTeams.get(mNum) ?? new Set<string>();
        if (seenTeams.has(g.teamId)) {
          issues.push({
            severity: "error",
            match: mNum,
            group: g.teamName || g.group,
            code: "DUPLICATE_TEAM",
            message: `M${mNum}: Registered team "${g.teamName}" appears in multiple blocks.`,
          });
        }
        seenTeams.add(g.teamId);
        byMatchTeams.set(mNum, seenTeams);
      }
    }
  }

  for (const [mNum, posMap] of Array.from(byMatchPositions.entries()).sort((a, b) => a[0] - b[0])) {
    if (!posMap.has(1)) {
      issues.push({
        severity: "warning",
        match: mNum,
        code: "MISSING_FIRST_PLACE",
        message: `M${mNum}: Position #1 is missing.`,
      });
    }
    for (const [pos, names] of posMap.entries()) {
      if (names.length > 1) {
        issues.push({
          severity: "error",
          match: mNum,
          code: "DUPLICATE_POSITION",
          message: `M${mNum}: #${pos} claimed multiple times (${names.join(", ")}).`,
        });
      }
    }
  }

  return issues;
}

function formatKillsBrief(playerKills: Record<string, number>): string {
  const entries = Object.entries(playerKills ?? {});
  if (entries.length === 0) return "no players";
  const total = entries.reduce((sum, [, k]) => sum + (Number.isFinite(k) ? k : 0), 0);
  return `${total}k (${entries.map(([n, k]) => `${n}:${k}`).join(", ")})`;
}

/** Compare baseline user scan output vs an admin re-test output, keyed cleanly per match & position/team. */
export function diffOcrOutputs(
  beforeRaw: RawGeminiOutput | null | undefined,
  afterRaw: RawGeminiOutput | null | undefined,
  teams: Team[],
  pointSystem?: PointSystem | null,
): OcrDiffSummary {
  const beforePreview = buildAssignedOcrPreview(beforeRaw, teams, pointSystem);
  const afterPreview = buildAssignedOcrPreview(afterRaw, teams, pointSystem);
  const items: OcrSampleDiffItem[] = [];

  type MatchEntryKeyed = {
    match: number;
    key: string;
    label: string;
    position: number;
    playerKills: Record<string, number>;
    totalKills: number;
  };

  const indexEntries = (assigned: AssignedGroup[]): Map<string, MatchEntryKeyed> => {
    const map = new Map<string, MatchEntryKeyed>();
    for (const g of assigned) {
      for (const m of g.matches ?? []) {
        const label = g.teamName || g.group;
        const identity = g.teamId ? `team:${g.teamId}` : `pos:${m.position}:${g.group.toLowerCase().trim()}`;
        const mapKey = `M${m.match}:${identity}`;
        const totalKills = Object.values(m.playerKills ?? {}).reduce(
          (s, k) => s + (Number.isFinite(k) ? k : 0),
          0,
        );
        map.set(mapKey, {
          match: m.match,
          key: mapKey,
          label,
          position: m.position,
          playerKills: m.playerKills ?? {},
          totalKills,
        });
      }
    }
    return map;
  };

  const beforeMap = indexEntries(beforePreview.assigned);
  const afterMap = indexEntries(afterPreview.assigned);

  for (const [k, b] of beforeMap.entries()) {
    const a = afterMap.get(k);
    if (!a) {
      items.push({
        match: b.match,
        group: b.label,
        kind: "removed",
        detail: `M${b.match} #${b.position} ${b.label} removed (${b.totalKills}k)`,
        before: `#${b.position} · ${formatKillsBrief(b.playerKills)}`,
        after: "—",
      });
      continue;
    }
    if (b.position !== a.position) {
      items.push({
        match: b.match,
        group: a.label,
        kind: "position",
        detail: `M${b.match} ${a.label}: #${b.position} -> #${a.position}`,
        before: `#${b.position}`,
        after: `#${a.position}`,
      });
    }
    const beforeBrief = formatKillsBrief(b.playerKills);
    const afterBrief = formatKillsBrief(a.playerKills);
    if (b.totalKills !== a.totalKills) {
      items.push({
        match: b.match,
        group: a.label,
        kind: "kills",
        detail: `M${b.match} #${a.position} ${a.label}: ${b.totalKills}k -> ${a.totalKills}k`,
        before: beforeBrief,
        after: afterBrief,
      });
    } else if (beforeBrief !== afterBrief) {
      items.push({
        match: b.match,
        group: a.label,
        kind: "players",
        detail: `M${b.match} #${a.position} ${a.label}: player split/names changed`,
        before: beforeBrief,
        after: afterBrief,
      });
    }
  }

  for (const [k, a] of afterMap.entries()) {
    if (!beforeMap.has(k)) {
      items.push({
        match: a.match,
        group: a.label,
        kind: "added",
        detail: `M${a.match} #${a.position} ${a.label} newly detected (${a.totalKills}k)`,
        before: "—",
        after: `#${a.position} · ${formatKillsBrief(a.playerKills)}`,
      });
    }
  }

  items.sort((x, y) => x.match - y.match || x.group.localeCompare(y.group));

  return {
    changedCount: items.length,
    totalKillsBefore: beforePreview.totalKills,
    totalKillsAfter: afterPreview.totalKills,
    groupsBefore: beforePreview.assigned.length,
    groupsAfter: afterPreview.assigned.length,
    unmatchedBefore: beforePreview.unmatchedCount,
    unmatchedAfter: afterPreview.unmatchedCount,
    items,
  };
}
