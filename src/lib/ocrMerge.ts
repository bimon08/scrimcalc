import type { Team } from "./types";

export interface RawGeminiMatch {
  match: number;
  position: number;
  playerKills: Record<string, number>;
}

export interface RawGeminiGroup {
  group: string;
  players: string[];
  matches: RawGeminiMatch[];
}

export interface RawGeminiOutput {
  matches_detected: number;
  groups: RawGeminiGroup[];
}

/** Scan text for complete top-level balanced `{ ... }` JSON object candidates. */
export function extractBalancedJsonObjects(text: string): string[] {
  const candidates: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escape = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === "\\" && inString) {
      escape = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;

    if (ch === "{") {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === "}" && depth > 0) {
      depth--;
      if (depth === 0 && start !== -1) {
        candidates.push(text.slice(start, i + 1));
        start = -1;
      }
    }
  }

  return candidates;
}

/** Extract JSON from Gemini response text (supports plain JSON and ```json fences). */
export function extractJsonFromText(text: string): string {
  const fenced = text.match(/```(?:json)?\s*\n?([\s\S]*?)```/);
  if (fenced) return fenced[1].trim();
  const braceStart = text.indexOf("{");
  const braceEnd = text.lastIndexOf("}");
  if (braceStart !== -1 && braceEnd > braceStart) {
    return text.slice(braceStart, braceEnd + 1);
  }
  return text.trim();
}

/** Repair truncated/malformed JSON — close unclosed brackets, fix trailing commas. */
export function repairTruncatedJson(jsonStr: string): string {
  let s = jsonStr.trim();

  while (s.length > 0) {
    const last = s[s.length - 1];
    if (last === "}" || last === "]" || last === '"' || last === "e" || last === "l" || /\d/.test(last)) break;
    s = s.slice(0, -1);
  }

  s = s.replace(/,\s*([\]}])/g, "$1");

  try {
    JSON.parse(s);
    return s;
  } catch {
    /* needs more repair */
  }

  const stack: string[] = [];
  let inString = false;
  let escape = false;

  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === "\\" && inString) {
      escape = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === "{") stack.push("}");
    else if (ch === "[") stack.push("]");
    else if (ch === "}" || ch === "]") stack.pop();
  }

  if (inString) s += '"';
  s = s.replace(/,\s*$/, "");
  s = s.replace(/:\s*$/, ": null");
  s = s.replace(/,\s*([\]}])/g, "$1");

  while (stack.length > 0) {
    const closer = stack.pop()!;
    s = s.replace(/,\s*$/, "");
    s += closer;
  }

  return s;
}

/** Escape malformed backslash sequences (e.g. truncated `\u` or `\x`) without altering valid JSON escapes. */
function sanitizeInvalidJsonEscapes(jsonStr: string): string {
  return jsonStr.replace(/\\(\\|["\/bfnrt]|u[0-9a-fA-F]{4}|[\s\S]?)/g, (full, esc: string) => {
    if (!esc) return "\\\\";
    if (esc === "\\" || /^["\/bfnrt]$/.test(esc) || /^u[0-9a-fA-F]{4}$/.test(esc)) {
      return full;
    }
    return `\\\\${esc}`;
  });
}

/** Parse Gemini JSON text with escape sanitization, balanced-object, & truncation repair fallbacks. */
export function parseGeminiJson<T = RawGeminiOutput>(text: string): {
  parsed: T;
  jsonRepaired: boolean;
} {
  const jsonStr = extractJsonFromText(text);
  try {
    return { parsed: JSON.parse(jsonStr) as T, jsonRepaired: false };
  } catch {
    const sanitizedFull = sanitizeInvalidJsonEscapes(jsonStr);
    if (sanitizedFull !== jsonStr) {
      try {
        return { parsed: JSON.parse(sanitizedFull) as T, jsonRepaired: true };
      } catch {
        /* continue to balanced-object and truncation repair */
      }
    }

    // 1. Recover when valid JSON is followed by trailing prose/second object ("after JSON at position ...")
    const balancedCandidates = [
      ...extractBalancedJsonObjects(jsonStr),
      ...extractBalancedJsonObjects(text),
    ];
    let firstValidParsed: T | null = null;
    for (const candidate of balancedCandidates) {
      const noTrailingComma = candidate.replace(/,\s*([\]}])/g, "$1");
      const sanitizedCandidate = sanitizeInvalidJsonEscapes(noTrailingComma);
      for (const rawAttempt of [candidate, noTrailingComma, sanitizedCandidate]) {
        try {
          const obj = JSON.parse(rawAttempt) as T;
          if (
            obj &&
            typeof obj === "object" &&
            ("groups" in (obj as Record<string, unknown>) ||
              "matches" in (obj as Record<string, unknown>))
          ) {
            return { parsed: obj, jsonRepaired: true };
          }
          if (firstValidParsed === null) firstValidParsed = obj;
        } catch {
          /* continue trying remaining candidates */
        }
      }
    }
    if (firstValidParsed !== null) {
      return { parsed: firstValidParsed, jsonRepaired: true };
    }

    // 2. Fallback: repair truncated/incomplete JSON starting from the first object opener
    const firstBrace = jsonStr.indexOf("{");
    const repairSource = firstBrace >= 0 ? jsonStr.slice(firstBrace) : jsonStr;
    const repaired = repairTruncatedJson(repairSource);
    try {
      return { parsed: JSON.parse(repaired) as T, jsonRepaired: true };
    } catch {
      const sanitizedRepaired = repairTruncatedJson(sanitizeInvalidJsonEscapes(repairSource));
      return { parsed: JSON.parse(sanitizedRepaired) as T, jsonRepaired: true };
    }
  }
}

function naturalMediaSortKey(name: string): [string, number] {
  const m = name.match(/^(.*?)(?:\s*\((\d+)\))?(\.[^.]+)$/);
  if (!m) return [name.toLowerCase(), 0];
  return [(m[1] + m[3]).toLowerCase(), m[2] ? Number(m[2]) : 0];
}

/**
 * Sort uploaded files in natural WhatsApp/media capture order so base filenames
 * (e.g. `11.24.16 AM.jpeg`) come before duplicate-second suffixes (`(1).jpeg`, `(2).jpeg`).
 */
export function sortFilesNaturally<T extends { name: string }>(files: T[]): T[] {
  return [...files].sort((a, b) => {
    const [baseA, idxA] = naturalMediaSortKey(a.name);
    const [baseB, idxB] = naturalMediaSortKey(b.name);
    if (baseA !== baseB) {
      return baseA.localeCompare(baseB, undefined, { numeric: true });
    }
    return idxA - idxB;
  });
}

/** Validate Stage 1 match grouping: every image index 0..totalImages-1 must appear exactly once. */
export function validateMatchGroups(matches: unknown, totalImages: number): number[][] | null {
  if (!Array.isArray(matches) || matches.length === 0 || totalImages <= 0) return null;

  const seen = new Set<number>();
  const cleaned: number[][] = [];

  for (const group of matches) {
    const rawList = Array.isArray(group)
      ? group
      : group && typeof group === "object" && "indices" in group
        ? (group as { indices?: unknown }).indices
        : null;
    if (!Array.isArray(rawList) || rawList.length === 0) return null;
    const indices: number[] = [];
    for (const item of rawList) {
      if (typeof item !== "number" || !Number.isInteger(item) || item < 0 || item >= totalImages) {
        return null;
      }
      if (seen.has(item)) return null;
      seen.add(item);
      indices.push(item);
    }
    cleaned.push(indices);
  }

  if (seen.size !== totalImages) return null;
  return cleaned;
}

/**
 * Partition image indices into safe chunks that satisfy both a max count per call
 * and a max total byte budget (so large batches never hit Gemini's inline payload cap).
 */
export function buildImageChunks(
  partByteSizes: number[],
  maxPerChunk = 18,
  maxBytesPerChunk = 14 * 1024 * 1024,
): number[][] {
  if (partByteSizes.length === 0) return [];
  const chunks: number[][] = [];
  let current: number[] = [];
  let currentBytes = 0;

  for (let i = 0; i < partByteSizes.length; i++) {
    const size = Math.max(0, partByteSizes[i] || 0);
    const wouldExceedCount = current.length >= maxPerChunk;
    const wouldExceedBytes = current.length > 0 && currentBytes + size > maxBytesPerChunk;
    if (wouldExceedCount || wouldExceedBytes) {
      chunks.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(i);
    currentBytes += size;
  }

  if (current.length > 0) chunks.push(current);
  return chunks;
}

function normKey(s: string): string {
  return s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}

function normPlayer(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’‘\s_\-.]+/g, "")
    .trim();
}

const LATIN_CONFUSABLES: Record<string, string> = {
  đ: "d",
  ð: "d",
  ø: "o",
  ł: "l",
  ß: "s",
  æ: "ae",
  œ: "oe",
  þ: "th",
};

function asciiSkeleton(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[đðøłßæœþ]/g, (ch) => LATIN_CONFUSABLES[ch] ?? ch)
    .replace(/[^a-z0-9]/g, "");
}

function nonAsciiCharSet(s: string): Set<string> {
  const out = new Set<string>();
  for (const ch of Array.from(s.normalize("NFKC"))) {
    if (!/[\s\x00-\x7F]/.test(ch)) {
      out.add(ch);
    }
  }
  return out;
}

function shareStrongCjkOrSymbolOverlap(a: string, b: string): boolean {
  const setA = nonAsciiCharSet(a);
  const setB = nonAsciiCharSet(b);
  const minSize = Math.min(setA.size, setB.size);
  if (minSize < 2) return false;
  let shared = 0;
  for (const ch of setA) {
    if (setB.has(ch)) shared++;
  }
  return shared >= 2 && shared / minSize >= 0.5;
}

function isDecorativeConfusableMatch(rawName: string, candidate: string): boolean {
  const normRaw = normPlayer(rawName);
  const normCand = normPlayer(candidate);
  if (normRaw && normRaw === normCand) return true;

  const skelRaw = asciiSkeleton(rawName);
  const skelCand = asciiSkeleton(candidate);
  if (skelRaw.length >= 3 && skelRaw === skelCand) return true;

  // Handle single non-ASCII glyph misread as a Latin diacritic (e.g. 乛LM10 -> şLM10, NØI・ĀYŪB -> NØI・ĀYŠB)
  const bothHaveNonAscii = /[^\x00-\x7F]/.test(rawName) && /[^\x00-\x7F]/.test(candidate);
  if (bothHaveNonAscii) {
    if (
      Math.min(skelRaw.length, skelCand.length) >= 4 &&
      Math.abs(skelRaw.length - skelCand.length) === 1 &&
      (skelRaw.includes(skelCand) || skelCand.includes(skelRaw))
    ) {
      return true;
    }
    if (
      Math.min(skelRaw.length, skelCand.length) >= 5 &&
      !/\d/.test(skelRaw.slice(-1)) &&
      !/\d/.test(skelCand.slice(-1)) &&
      editDistanceWithin(skelRaw, skelCand, 1)
    ) {
      return true;
    }
  }

  if (skelRaw.length < 3 && skelCand.length < 3) {
    return shareStrongCjkOrSymbolOverlap(rawName, candidate);
  }
  return false;
}

function sharesAnyNonAsciiChar(a: string, b: string): boolean {
  const setA = nonAsciiCharSet(a);
  const setB = nonAsciiCharSet(b);
  for (const ch of setA) {
    if (setB.has(ch)) return true;
  }
  return false;
}

function ocrConfusableSkeleton(s: string): string {
  return asciiSkeleton(s)
    .replace(/0/g, "o")
    .replace(/[1il]/g, "i")
    .replace(/5/g, "s");
}

function clantagXSkeleton(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[×✕✖]/g, "x")
    .toLowerCase()
    .replace(/[đðøłßæœþ]/g, (ch) => LATIN_CONFUSABLES[ch] ?? ch)
    .replace(/[^a-z0-9]/g, "");
}

function collapsedRepeatSkeleton(s: string): string {
  return ocrConfusableSkeleton(s).replace(/([a-z])\1+/g, "$1$1");
}

function isCrossMatchVariant(a: string, b: string): boolean {
  const normA = normPlayer(a);
  const normB = normPlayer(b);
  if (normA && normA === normB) return true;

  const skelA = asciiSkeleton(a);
  const skelB = asciiSkeleton(b);
  if (skelA.length >= 3 && skelA === skelB) return true;

  const clantagA = clantagXSkeleton(a);
  const clantagB = clantagXSkeleton(b);
  if (clantagA.length >= 4 && clantagA === clantagB) return true;

  const confA = ocrConfusableSkeleton(a);
  const confB = ocrConfusableSkeleton(b);
  if (confA.length >= 5 && confA === confB) return true;

  const repA = collapsedRepeatSkeleton(a);
  const repB = collapsedRepeatSkeleton(b);
  if (repA.length >= 5 && repA === repB) return true;

  // Decorative CJK/symbol 1-char OCR slip (e.g. "乛LM10×͜×" vs "叮LMID0×‿×")
  if (
    Math.min(confA.length, confB.length) >= 4 &&
    sharesAnyNonAsciiChar(a, b) &&
    !(/\d$/.test(confA) && /\d$/.test(confB)) &&
    editDistanceWithin(confA, confB, 1)
  ) {
    return true;
  }

  return false;
}

function countComplexity(s: string): { nonAscii: number; punct: number; compactLen: number } {
  const normalizedQuote = s.replace(/[’‘]/g, "'");
  let nonAscii = 0;
  for (const ch of Array.from(normalizedQuote.normalize("NFKC"))) {
    if (!/[\s\x00-\x7F]/.test(ch)) nonAscii++;
  }
  const punct = (normalizedQuote.match(/[^a-zA-Z0-9\s]/g) ?? []).length;
  const compactLen = normalizedQuote.replace(/\s*([^a-zA-Z0-9\s])\s*/g, "$1").trim().length;
  return { nonAscii, punct, compactLen };
}

function shouldPreferRosterSpelling(rosterName: string, screenName: string): boolean {
  const r = countComplexity(rosterName);
  const s = countComplexity(screenName);
  // Never downgrade richer screen Unicode/symbols/spaces to a plainer registration spelling
  if (r.nonAscii !== s.nonAscii) return r.nonAscii > s.nonAscii;
  if (r.punct !== s.punct) return r.punct > s.punct;
  if (r.compactLen !== s.compactLen) return r.compactLen > s.compactLen;
  // Pure ASCII casing-only difference (e.g. "Mxduh" vs "MxDUH"): keep screen casing
  if (r.nonAscii === 0 && rosterName.toLowerCase() === screenName.toLowerCase()) {
    return false;
  }
  // Same non-ASCII complexity (e.g. MRK々FRED vs MRK⁕FRED, NØI・ĀYŪB vs NØI・ĀYŠB): trust exact roster glyphs
  return r.nonAscii > 0;
}

interface SingleMatchSlice {
  entries: Array<{
    group: string;
    players: string[];
    position: number;
    playerKills: Record<string, number>;
  }>;
}

/** Expand a raw batch output (which normally has 1 match, or occasionally 2) into normalized single-match slices. */
function expandBatchToSlices(batch: RawGeminiOutput): SingleMatchSlice[] {
  const byMatchNum = new Map<number, SingleMatchSlice>();

  for (const g of batch.groups ?? []) {
    const groupPlayers = Array.isArray(g.players) ? g.players : [];
    for (const m of g.matches ?? []) {
      const mNum = typeof m.match === "number" && Number.isFinite(m.match) ? m.match : 1;
      let slice = byMatchNum.get(mNum);
      if (!slice) {
        slice = { entries: [] };
        byMatchNum.set(mNum, slice);
      }
      const kills = m.playerKills ?? {};
      const killPlayers = Object.keys(kills);
      const entryPlayers = killPlayers.length > 0 ? killPlayers : groupPlayers;
      slice.entries.push({
        group: g.group || "Unknown",
        players: entryPlayers,
        position: m.position,
        playerKills: kills,
      });
    }
  }

  return Array.from(byMatchNum.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, slice]) => slice);
}

function killsSignature(playerKills: Record<string, number>): string {
  return Object.entries(playerKills)
    .map(([name, k]) => `${normPlayer(name)}:${k}`)
    .sort()
    .join("|");
}

function totalKillsOf(playerKills: Record<string, number>): number {
  return Object.values(playerKills).reduce((sum, k) => sum + (Number.isFinite(k) ? k : 0), 0);
}

function editDistanceWithin(a: string, b: string, maxDist: number): boolean {
  if (Math.abs(a.length - b.length) > maxDist) return false;
  if (a === b) return true;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const curr = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const val = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
      curr.push(val);
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return false;
    prev = curr;
  }
  return prev[b.length] <= maxDist;
}

type SingleMatchEntry = SingleMatchSlice["entries"][number];

/** Compare two squad blocks allowing minor 1-2 glyph OCR drift when group name & total kills match. */
function sameSquadKillsMatch(a: SingleMatchEntry, b: SingleMatchEntry): boolean {
  if (totalKillsOf(a.playerKills) !== totalKillsOf(b.playerKills)) return false;
  if (killsSignature(a.playerKills) === killsSignature(b.playerKills)) return true;
  if (normKey(a.group) !== normKey(b.group)) return false;

  const aList = Object.entries(a.playerKills).map(([name, k]) => ({
    norm: normPlayer(name),
    k: Number.isFinite(k) ? k : 0,
  }));
  const bList = Object.entries(b.playerKills).map(([name, k]) => ({
    norm: normPlayer(name),
    k: Number.isFinite(k) ? k : 0,
  }));
  if (aList.length === 0 || bList.length === 0) return false;

  const usedB = new Array(bList.length).fill(false);
  let exactMatches = 0;
  for (let i = 0; i < aList.length; i++) {
    const j = bList.findIndex(
      (bItem, idx) => !usedB[idx] && bItem.k === aList[i].k && bItem.norm === aList[i].norm,
    );
    if (j !== -1) {
      usedB[j] = true;
      exactMatches++;
    }
  }

  const matchedExactNames = new Set(bList.filter((_, idx) => usedB[idx]).map((x) => x.norm));
  let nearMatches = 0;
  for (const aItem of aList) {
    if (matchedExactNames.has(aItem.norm) || aItem.norm.length < 4) continue;
    const j = bList.findIndex(
      (bItem, idx) =>
        !usedB[idx] &&
        bItem.k === aItem.k &&
        bItem.norm.length >= 4 &&
        editDistanceWithin(aItem.norm, bItem.norm, 2),
    );
    if (j !== -1) {
      usedB[j] = true;
      nearMatches++;
    }
  }

  const minLen = Math.min(aList.length, bList.length);
  const maxLen = Math.max(aList.length, bList.length);
  const totalMatched = exactMatches + nearMatches;
  const minRequired = maxLen <= 2 ? maxLen : maxLen - 1;
  return exactMatches >= Math.min(2, minLen) && totalMatched >= minRequired;
}

/** Detect when two slices came from scroll halves of the SAME match (identical #1 + #2 teams and kills). */
function areSlicesSameMatch(a: SingleMatchSlice, b: SingleMatchSlice): boolean {
  const aTop1 = a.entries.find((e) => e.position === 1);
  const bTop1 = b.entries.find((e) => e.position === 1);
  if (!aTop1 || !bTop1) return false;
  if (!sameSquadKillsMatch(aTop1, bTop1)) return false;

  const aTop2 = a.entries.find((e) => e.position === 2);
  const bTop2 = b.entries.find((e) => e.position === 2);
  if (aTop2 && bTop2) {
    return sameSquadKillsMatch(aTop2, bTop2);
  }

  // If #2 wasn't present in one slice, require same #1 group name and at least 2 players in #1
  return normKey(aTop1.group) === normKey(bTop1.group) && Object.keys(aTop1.playerKills).length >= 2;
}

/** Detect when `curr` is a headless bottom scroll half (#11..#22 or #8..#22 overlap) following `prev` (#1..#10). */
function isAdjacentScrollContinuation(prev: SingleMatchSlice, curr: SingleMatchSlice): boolean {
  if (prev.entries.length === 0 || curr.entries.length === 0) return false;
  const prevPositions = prev.entries.map((e) => e.position).filter((p) => Number.isFinite(p));
  const currPositions = curr.entries.map((e) => e.position).filter((p) => Number.isFinite(p));
  if (prevPositions.length === 0 || currPositions.length === 0) return false;

  const prevSet = new Set(prevPositions);
  if (!prevSet.has(1)) return false;

  const prevMax = Math.max(...prevPositions);
  const currSet = new Set(currPositions);
  if (currSet.has(1)) return false;
  if (currSet.has(2) && prevMax > 3) return false;
  if (currSet.has(3) && prevMax > 4) return false;

  const currMin = Math.min(...currPositions);
  const overlapping = currPositions.filter((p) => prevSet.has(p));

  if (overlapping.length === 0) {
    return currMin > prevMax;
  }

  if (overlapping.length > 4) return false;
  const newOnly = currPositions.filter((p) => !prevSet.has(p));
  if (!newOnly.every((p) => p > prevMax)) return false;

  return overlapping.every((pos) => {
    const pEntry = prev.entries.find((e) => e.position === pos);
    const cEntry = curr.entries.find((e) => e.position === pos);
    if (!pEntry || !cEntry) return false;
    return (
      normKey(pEntry.group) === normKey(cEntry.group) ||
      killsSignature(pEntry.playerKills) === killsSignature(cEntry.playerKills)
    );
  });
}

function findMatchingPlayerKey(
  existingKills: Record<string, number>,
  incomingPlayer: string,
  incomingKeysNormSet: Set<string>,
): string | undefined {
  if (existingKills[incomingPlayer] !== undefined) return incomingPlayer;
  const incomingNorm = normPlayer(incomingPlayer);
  if (!incomingNorm) return undefined;
  const existingKeys = Object.keys(existingKills);
  for (const existing of existingKeys) {
    if (normPlayer(existing) === incomingNorm) return existing;
  }
  if (incomingNorm.length < 4) return undefined;
  for (const existing of existingKeys) {
    const existingNorm = normPlayer(existing);
    if (
      existingNorm.length >= 4 &&
      !incomingKeysNormSet.has(existingNorm) &&
      editDistanceWithin(existingNorm, incomingNorm, 2)
    ) {
      return existing;
    }
  }
  return undefined;
}

function mergeTwoSlices(a: SingleMatchSlice, b: SingleMatchSlice): SingleMatchSlice {
  const byPos = new Map<number, SingleMatchSlice["entries"][number]>();
  for (const entry of [...a.entries, ...b.entries]) {
    const existing = byPos.get(entry.position);
    if (!existing) {
      byPos.set(entry.position, {
        group: entry.group,
        players: [...entry.players],
        position: entry.position,
        playerKills: { ...entry.playerKills },
      });
      continue;
    }
    const mergedKills = { ...existing.playerKills };
    const incomingKeysNormSet = new Set(Object.keys(entry.playerKills).map(normPlayer).filter(Boolean));
    for (const [player, kills] of Object.entries(entry.playerKills)) {
      const targetKey =
        findMatchingPlayerKey(mergedKills, player, incomingKeysNormSet) ?? player;
      if (mergedKills[targetKey] === undefined || kills > mergedKills[targetKey]) {
        mergedKills[targetKey] = kills;
      }
    }
    const mergedPlayers = [...existing.players];
    const incomingPlayersNormSet = new Set(entry.players.map(normPlayer).filter(Boolean));
    for (const p of entry.players) {
      const pNorm = normPlayer(p);
      const alreadyPresent = mergedPlayers.some((ep) => {
        const epNorm = normPlayer(ep);
        if (epNorm === pNorm) return true;
        return (
          pNorm.length >= 4 &&
          epNorm.length >= 4 &&
          !incomingPlayersNormSet.has(epNorm) &&
          editDistanceWithin(epNorm, pNorm, 2)
        );
      });
      if (!alreadyPresent) mergedPlayers.push(p);
    }
    // Prefer the named registered group over a single-letter placeholder
    const preferIncomingGroup =
      existing.group.length <= 2 && entry.group.length > 2;
    byPos.set(entry.position, {
      group: preferIncomingGroup ? entry.group : existing.group,
      players: mergedPlayers,
      position: entry.position,
      playerKills: mergedKills,
    });
  }
  return {
    entries: Array.from(byPos.values()).sort((x, y) => x.position - y.position),
  };
}

/**
 * Merge per-match Gemini outputs deterministically into one RawGeminiOutput.
 * Self-heals split matches (identical #1/#2 teams & kills) and avoids colliding
 * unmatched placeholder letters ("A", "B") across different matches.
 */
export function mergeSingleMatchOcrResults(
  batchOutputs: RawGeminiOutput[],
  registeredTeams: Team[],
): RawGeminiOutput {
  const registeredNameMap = new Map<string, string>();
  const teamNormPlayersMap = new Map<string, Set<string>>();
  for (const team of registeredTeams) {
    const rk = normKey(team.name);
    registeredNameMap.set(rk, team.name);
    const npSet = teamNormPlayersMap.get(rk) ?? new Set<string>();
    for (const p of team.players ?? []) {
      const np = normPlayer(p);
      if (np) npSet.add(np);
    }
    teamNormPlayersMap.set(rk, npSet);
  }

  const countRosterOverlap = (teamName: string, players: string[]) => {
    const rosterSet = teamNormPlayersMap.get(normKey(teamName));
    if (!rosterSet || rosterSet.size === 0) return 0;
    let hits = 0;
    for (const p of players) {
      if (rosterSet.has(normPlayer(p))) hits++;
    }
    return hits;
  };

  // 1. Flatten all batches to per-match slices
  const rawSlices = batchOutputs.flatMap(expandBatchToSlices);

  // 2. Coalesce duplicate slices (same #1/#2) or adjacent headless scroll continuations (#1..10 + #11..22)
  const coalescedSlices: SingleMatchSlice[] = [];
  for (const slice of rawSlices) {
    const dupIdx = coalescedSlices.findIndex((existing) => areSlicesSameMatch(existing, slice));
    if (dupIdx !== -1) {
      coalescedSlices[dupIdx] = mergeTwoSlices(coalescedSlices[dupIdx], slice);
    } else if (
      coalescedSlices.length > 0 &&
      isAdjacentScrollContinuation(coalescedSlices[coalescedSlices.length - 1], slice)
    ) {
      const lastIdx = coalescedSlices.length - 1;
      coalescedSlices[lastIdx] = mergeTwoSlices(coalescedSlices[lastIdx], slice);
    } else {
      coalescedSlices.push(slice);
    }
  }

  // 2b. Strip edge-bleed player rows appearing in two adjacent positions of the same match
  const teamRosterByKey = new Map<string, string[]>();
  for (const team of registeredTeams) {
    teamRosterByKey.set(normKey(team.name), team.players ?? []);
  }
  const rosterOwnsPlayer = (entry: SingleMatchEntry, playerName: string): boolean => {
    const directRoster = teamRosterByKey.get(normKey(entry.group));
    if (directRoster && directRoster.some((rp) => isDecorativeConfusableMatch(playerName, rp))) {
      return true;
    }
    return false;
  };
  const inferTeamKeyForEntry = (entry: SingleMatchEntry): string | undefined => {
    const directKey = normKey(entry.group);
    if (teamRosterByKey.has(directKey)) return directKey;
    const entryPlayers = Object.keys(entry.playerKills);
    let bestKey: string | undefined;
    let bestHits = 0;
    for (const [tk, roster] of teamRosterByKey.entries()) {
      let hits = 0;
      for (const ep of entryPlayers) {
        if (roster.some((rp) => isDecorativeConfusableMatch(ep, rp))) hits++;
      }
      if (hits > bestHits) {
        bestHits = hits;
        bestKey = tk;
      }
    }
    return bestHits > 0 ? bestKey : undefined;
  };
  const rosterOwnsByInferred = (entry: SingleMatchEntry, playerName: string): boolean => {
    if (rosterOwnsPlayer(entry, playerName)) return true;
    const inferred = inferTeamKeyForEntry(entry);
    if (!inferred) return false;
    const roster = teamRosterByKey.get(inferred) ?? [];
    return roster.some((rp) => isDecorativeConfusableMatch(playerName, rp));
  };

  for (const slice of coalescedSlices) {
    for (let i = 0; i < slice.entries.length; i++) {
      for (let j = i + 1; j < slice.entries.length; j++) {
        const a = slice.entries[i];
        const b = slice.entries[j];
        if (Math.abs(a.position - b.position) !== 1) continue;

        const aNames = Object.keys(a.playerKills);
        const bNames = Object.keys(b.playerKills);
        for (const pA of aNames) {
          const matchingB = bNames.find((pB) => isDecorativeConfusableMatch(pA, pB));
          if (!matchingB) continue;

          const aOwns = rosterOwnsByInferred(a, pA);
          const bOwns = rosterOwnsByInferred(b, matchingB);
          const dropFrom =
            bOwns && !aOwns
              ? "a"
              : aOwns && !bOwns
                ? "b"
                : aNames.length > 4 && bNames.length <= 4
                  ? "a"
                  : bNames.length > 4 && aNames.length <= 4
                    ? "b"
                    : null;

          if (dropFrom === "a") {
            delete a.playerKills[pA];
            a.players = a.players.filter((p) => p !== pA);
          } else if (dropFrom === "b") {
            delete b.playerKills[matchingB];
            b.players = b.players.filter((p) => p !== matchingB);
          }
        }
      }
    }
  }

  // 3. Merge groups across matches 1..M
  const mergedGroups: RawGeminiGroup[] = [];
  const registeredGroupIndex = new Map<string, number>();
  let unmatchedCounter = 0;

  const nextUnmatchedLabel = () => {
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    const idx = unmatchedCounter++;
    if (idx < letters.length) return letters[idx];
    return `U${idx + 1}`;
  };

  const isTeamClaimedAtOtherPosInMatch = (
    teamName: string,
    matchNum: number,
    position: number,
  ) => {
    const idx = registeredGroupIndex.get(normKey(teamName));
    if (idx === undefined) return false;
    return mergedGroups[idx].matches.some(
      (m) => m.match === matchNum && m.position !== position,
    );
  };

  const resolveRegisteredTeam = (
    groupName: string,
    players: string[],
    matchNum: number,
    position: number,
    excludeTeamName?: string,
  ): string | undefined => {
    const excludedKey = excludeTeamName ? normKey(excludeTeamName) : undefined;
    const namedCandidate = groupName ? registeredNameMap.get(normKey(groupName)) : undefined;
    const namedTeam =
      namedCandidate && normKey(namedCandidate) !== excludedKey
        ? namedCandidate
        : undefined;

    let bestUnclaimed: { name: string; hits: number } | undefined;
    let bestOverall: { name: string; hits: number } | undefined;

    for (const team of registeredTeams) {
      const tk = normKey(team.name);
      if (excludedKey && tk === excludedKey) continue;
      const hits = countRosterOverlap(team.name, players);
      if (hits <= 0) continue;

      if (!bestOverall || hits > bestOverall.hits) {
        bestOverall = { name: team.name, hits };
      }
      if (!isTeamClaimedAtOtherPosInMatch(team.name, matchNum, position)) {
        if (!bestUnclaimed || hits > bestUnclaimed.hits) {
          bestUnclaimed = { name: team.name, hits };
        }
      }
    }

    if (namedTeam) {
      const namedOverlap = countRosterOverlap(namedTeam, players);
      const namedClaimedAtOtherPos = isTeamClaimedAtOtherPosInMatch(
        namedTeam,
        matchNum,
        position,
      );

      if (bestUnclaimed && normKey(bestUnclaimed.name) !== normKey(namedTeam)) {
        const strongMismatch =
          bestUnclaimed.hits >= 2 &&
          (namedOverlap === 0 || bestUnclaimed.hits >= namedOverlap + 2);
        const collisionFallback =
          namedClaimedAtOtherPos && bestUnclaimed.hits > namedOverlap;
        if (strongMismatch || collisionFallback) {
          return bestUnclaimed.name;
        }
      }
      return namedTeam;
    }

    if (bestUnclaimed) return bestUnclaimed.name;
    return bestOverall?.name;
  };

  const placeIntoRegisteredGroup = (
    canonicalRegistered: string,
    players: string[],
    matchEntry: { match: number; position: number; playerKills: Record<string, number> },
  ): { bumped?: { players: string[]; match: { match: number; position: number; playerKills: Record<string, number> } } } => {
    const regKey = normKey(canonicalRegistered);
    const groupIdx = registeredGroupIndex.get(regKey);
    if (groupIdx === undefined) {
      registeredGroupIndex.set(regKey, mergedGroups.length);
      mergedGroups.push({
        group: canonicalRegistered,
        players: Array.from(new Set(players)),
        matches: [matchEntry],
      });
      return {};
    }

    const target = mergedGroups[groupIdx];
    const existingMatch = target.matches.find((m) => m.match === matchEntry.match);
    if (!existingMatch) {
      target.players = Array.from(new Set([...target.players, ...players]));
      target.matches.push(matchEntry);
      return {};
    }
    if (existingMatch.position === matchEntry.position) {
      target.players = Array.from(new Set([...target.players, ...players]));
      existingMatch.playerKills = { ...existingMatch.playerKills, ...matchEntry.playerKills };
      return {};
    }

    // Two distinct positions in the SAME match collided on one registered team name.
    // Keep whichever block has stronger roster overlap as canonical; return the other to be re-placed.
    const existingPlayers = Object.keys(existingMatch.playerKills);
    const incomingOverlap = countRosterOverlap(canonicalRegistered, players);
    const existingOverlap = countRosterOverlap(canonicalRegistered, existingPlayers);
    if (incomingOverlap > existingOverlap) {
      const bumpedPlayers = Array.from(new Set(existingPlayers));
      const bumpedMatch = { ...existingMatch };
      existingMatch.position = matchEntry.position;
      existingMatch.playerKills = matchEntry.playerKills;
      const remainingOtherMatches = target.matches.filter((m) => m.match !== matchEntry.match);
      target.players = Array.from(
        new Set([
          ...remainingOtherMatches.flatMap((m) => Object.keys(m.playerKills)),
          ...players,
        ]),
      );
      return { bumped: { players: bumpedPlayers, match: bumpedMatch } };
    }
    return { bumped: { players, match: matchEntry } };
  };

  const placeUnmatchedEntry = (
    groupHint: string,
    players: string[],
    matchEntry: { match: number; position: number; playerKills: Record<string, number> },
  ) => {
    const entryNormPlayers = new Set(players.map(normPlayer).filter(Boolean));
    const overlappingIdx = mergedGroups.findIndex((g) => {
      if (registeredNameMap.has(normKey(g.group))) return false;
      const hasDifferentPosInSameMatch = g.matches.some(
        (m) => m.match === matchEntry.match && m.position !== matchEntry.position,
      );
      if (hasDifferentPosInSameMatch) return false;
      return g.players.some((p) => entryNormPlayers.has(normPlayer(p)));
    });

    if (overlappingIdx !== -1) {
      const target = mergedGroups[overlappingIdx];
      target.players = Array.from(new Set([...target.players, ...players]));
      const existingMatch = target.matches.find((m) => m.match === matchEntry.match);
      if (existingMatch) {
        existingMatch.playerKills = { ...existingMatch.playerKills, ...matchEntry.playerKills };
      } else {
        target.matches.push(matchEntry);
      }
      return;
    }

    const label =
      !groupHint.trim() ||
      /^[A-Z]$/i.test(groupHint.trim()) ||
      mergedGroups.some((g) => normKey(g.group) === normKey(groupHint))
        ? nextUnmatchedLabel()
        : groupHint;
    mergedGroups.push({
      group: label,
      players: Array.from(new Set(players)),
      matches: [matchEntry],
    });
  };

  coalescedSlices.forEach((slice, sliceIdx) => {
    const matchNumber = sliceIdx + 1;

    for (const entry of slice.entries) {
      const matchEntry = {
        match: matchNumber,
        position: entry.position,
        playerKills: entry.playerKills,
      };
      const canonicalRegistered = resolveRegisteredTeam(
        entry.group,
        entry.players,
        matchNumber,
        entry.position,
      );

      if (canonicalRegistered) {
        const { bumped } = placeIntoRegisteredGroup(
          canonicalRegistered,
          entry.players,
          matchEntry,
        );
        if (!bumped) continue;

        // Re-check if the displaced block belongs to another unclaimed registered team before falling back to unmatched
        const altRegistered = resolveRegisteredTeam(
          "",
          bumped.players,
          bumped.match.match,
          bumped.match.position,
          canonicalRegistered,
        );
        if (altRegistered && !isTeamClaimedAtOtherPosInMatch(altRegistered, bumped.match.match, bumped.match.position)) {
          const { bumped: secondBump } = placeIntoRegisteredGroup(
            altRegistered,
            bumped.players,
            bumped.match,
          );
          if (!secondBump) continue;
          placeUnmatchedEntry("", secondBump.players, secondBump.match);
        } else {
          placeUnmatchedEntry("", bumped.players, bumped.match);
        }
        continue;
      }

      placeUnmatchedEntry(entry.group, entry.players, matchEntry);
    }
  });

  // 4. Reconcile any orphaned unmatched group whose players match a registered group seen in another match
  const absorbedUnmatchedIndices = new Set<number>();
  mergedGroups.forEach((group, idx) => {
    if (registeredNameMap.has(normKey(group.group))) return;
    const unmatchedNormPlayers = new Set(group.players.map(normPlayer).filter(Boolean));
    if (unmatchedNormPlayers.size === 0) return;

    let bestRegIdx = -1;
    let bestHits = 0;
    for (const [regKey, regIdx] of registeredGroupIndex.entries()) {
      const regGroup = mergedGroups[regIdx];
      const hasMatchConflict = group.matches.some((um) =>
        regGroup.matches.some((rm) => rm.match === um.match && rm.position !== um.position),
      );
      if (hasMatchConflict) continue;

      const combinedRegPlayers = new Set<string>(teamNormPlayersMap.get(regKey) ?? []);
      for (const p of regGroup.players) {
        const np = normPlayer(p);
        if (np) combinedRegPlayers.add(np);
      }

      let hits = 0;
      for (const np of unmatchedNormPlayers) {
        if (combinedRegPlayers.has(np)) hits++;
      }
      if (hits > bestHits) {
        bestHits = hits;
        bestRegIdx = regIdx;
      }
    }

    const requiredHits = unmatchedNormPlayers.size <= 2 ? 1 : 2;
    if (bestRegIdx !== -1 && bestHits >= requiredHits) {
      const regTarget = mergedGroups[bestRegIdx];
      regTarget.players = Array.from(new Set([...regTarget.players, ...group.players]));
      for (const m of group.matches) {
        const existing = regTarget.matches.find((rm) => rm.match === m.match);
        if (existing) {
          existing.playerKills = { ...existing.playerKills, ...m.playerKills };
        } else {
          regTarget.matches.push(m);
        }
      }
      regTarget.matches.sort((a, b) => a.match - b.match);
      absorbedUnmatchedIndices.add(idx);
    }
  });

  const finalGroups =
    absorbedUnmatchedIndices.size > 0
      ? mergedGroups.filter((_, idx) => !absorbedUnmatchedIndices.has(idx))
      : mergedGroups;

  // 5. Canonicalize OCR symbol-drift player names to registered roster or dominant spelling across matches
  const rosterPlayersByGroup = new Map<string, string[]>();
  for (const team of registeredTeams) {
    rosterPlayersByGroup.set(normKey(team.name), team.players ?? []);
  }

  for (const group of finalGroups) {
    const roster = rosterPlayersByGroup.get(normKey(group.group)) ?? [];

    // Build one deterministic canonical spelling per cross-match variant bucket so variants never swap with each other
    const spellingCounts = new Map<string, number>();
    for (const m of group.matches) {
      for (const p of Object.keys(m.playerKills ?? {})) {
        spellingCounts.set(p, (spellingCounts.get(p) ?? 0) + 1);
      }
    }
    const rosterSet = new Set(roster);
    const compareCandidateQuality = (a: string, b: string): number => {
      const ca = countComplexity(a);
      const cb = countComplexity(b);
      if (ca.nonAscii !== cb.nonAscii) return cb.nonAscii - ca.nonAscii;
      const freqDiff = (spellingCounts.get(b) ?? 0) - (spellingCounts.get(a) ?? 0);
      if (freqDiff !== 0) return freqDiff;
      const rosterDiff = (rosterSet.has(b) ? 1 : 0) - (rosterSet.has(a) ? 1 : 0);
      if (rosterDiff !== 0) return rosterDiff;
      if (ca.compactLen !== cb.compactLen) return cb.compactLen - ca.compactLen;
      if (ca.punct !== cb.punct) return cb.punct - ca.punct;
      return a.localeCompare(b);
    };
    const dominantCandidates = Array.from(spellingCounts.keys()).sort(compareCandidateQuality);

    const resolveCanonicalForMatch = (rawName: string, usedByOthers: Set<string>): string => {
      // Unify cross-match OCR variants first so a stale roster typo never splits a player across matches
      const bestCrossMatch = dominantCandidates.find(
        (dc) => !usedByOthers.has(dc) && isCrossMatchVariant(rawName, dc),
      );
      const unifiedScreen =
        bestCrossMatch &&
        bestCrossMatch !== rawName &&
        compareCandidateQuality(bestCrossMatch, rawName) < 0
          ? bestCrossMatch
          : rawName;

      // Exact/normPlayer hit in roster — only adopt roster spelling if it doesn't strip screen symbols/formatting
      const normUnified = normPlayer(unifiedScreen);
      if (normUnified) {
        const normRoster = roster.find(
          (rp) => !usedByOthers.has(rp) && normPlayer(rp) === normUnified,
        );
        if (normRoster && shouldPreferRosterSpelling(normRoster, unifiedScreen)) {
          return normRoster;
        }
      }

      // Unique decorative/symbol confusable hit against unused roster players (only when roster is at least as rich)
      const unusedRoster = roster.filter((rp) => !usedByOthers.has(rp));
      const rosterMatches = unusedRoster.filter(
        (rp) =>
          isDecorativeConfusableMatch(unifiedScreen, rp) &&
          shouldPreferRosterSpelling(rp, unifiedScreen),
      );
      if (rosterMatches.length === 1) return rosterMatches[0];

      // Pure CJK/symbol name fallback when only one unused non-ASCII roster player shares a glyph
      if (asciiSkeleton(unifiedScreen).length === 0) {
        const cjkRosterMatches = unusedRoster.filter(
          (rp) => asciiSkeleton(rp).length === 0 && sharesAnyNonAsciiChar(unifiedScreen, rp),
        );
        if (cjkRosterMatches.length === 1) return cjkRosterMatches[0];
      }

      return unifiedScreen;
    };

    const allCanonicalPlayers: string[] = [];
    for (const m of group.matches) {
      const entries = Object.entries(m.playerKills ?? {});
      const nextKills: Record<string, number> = {};
      for (let i = 0; i < entries.length; i++) {
        const [rawName, kills] = entries[i];
        const usedByOthers = new Set<string>(Object.keys(nextKills));
        for (let j = i + 1; j < entries.length; j++) {
          const otherRaw = entries[j][0];
          usedByOthers.add(otherRaw);
          const otherExact = roster.find(
            (rp) => rp === otherRaw || (normPlayer(otherRaw) && normPlayer(rp) === normPlayer(otherRaw)),
          );
          if (otherExact) usedByOthers.add(otherExact);
        }
        const canonical = resolveCanonicalForMatch(rawName, usedByOthers);
        nextKills[canonical] =
          nextKills[canonical] === undefined ? kills : Math.max(nextKills[canonical], kills);
        if (!allCanonicalPlayers.includes(canonical)) allCanonicalPlayers.push(canonical);
      }
      m.playerKills = nextKills;
    }

    for (const p of group.players) {
      const canonical = resolveCanonicalForMatch(p, new Set());
      if (!allCanonicalPlayers.includes(canonical)) allCanonicalPlayers.push(canonical);
    }
    group.players = allCanonicalPlayers;
  }

  return {
    matches_detected: coalescedSlices.length,
    groups: finalGroups,
  };
}
