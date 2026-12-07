import { Team } from "./types";

/**
 * Generate the Gemini OCR prompt for manual Copy/Paste flow.
 * Gemini only extracts raw data (position + kills). Points are calculated by the website.
 */
export function generatePrompt(teams: Team[]): string {
  const hasTeams = teams.length > 0;

  const rosterSection = hasTeams
    ? `\nREGISTERED TEAMS (${teams.length}):
${teams.map((t, i) => {
  const playerList = (t.players && t.players.length > 0)
    ? ` — Players: ${t.players.join(", ")}`
    : "";
  return `${i + 1}. ${t.name}${playerList}`;
}).join("\n")}
`
    : "";

  return `Extract BGMI scoreboard stats from screenshots I'll upload.

Upload flow: I'll send screenshots in batches. For each batch, ONLY reply with the word "received" and nothing else. Do NOT analyze or process any images until I send a message that says exactly "ok". Only then should you analyze ALL uploaded images together.
${rosterSection}
BGMI SCOREBOARD LAYOUT:
- LEFT PANEL: #1 (crown) and #2 (silver) teams with player rows showing "[Name] ... [N finishes]"
- RIGHT PANEL: Positions #3–#14, each block has a position number + player rows
- "N finishes" = N kills
- Players in same position block = teammates (max 4)
- Multiple screenshots per match (scrollable). Same #1 and #2 teams = same match.

TASK:
1. Group images by match (same #1/#2 = same match). Label M1, M2, M3…
2. For each match, read every position block: position number, exact player names (keep Unicode/symbols), kills
3. Match players to registered teams above. Unmatched → use letters A, B, C…
4. NEVER merge two position blocks into one group. Each block = one group.
5. Do NOT calculate points. Only output positions and kills.

OUTPUT FORMAT — CRITICAL RULES:
- Wrap the JSON in a \`\`\`json code block
- Output COMPACT/MINIFIED JSON on a single line (no indentation, no newlines inside the JSON)
- The ENTIRE JSON must be complete and valid — never stop mid-way
- Do NOT write anything after the closing \`\`\` of the code block — no summary, no explanation

Example output format:
\`\`\`json
{"matches_detected":4,"groups":[{"group":"TeamName","players":["Player1","Player2"],"matches":[{"match":1,"position":1,"playerKills":{"Player1":5,"Player2":3}}]}]}
\`\`\`

RULES:
- One position block = one group entry. Never combine blocks.
- Player names EXACTLY as on screen
- "players" = union of all players seen across all matches for that group
- Skip matches where a team doesn't appear

I'll upload images now. Reply ONLY with "received" for each batch. Do NOT start analyzing until I say "ok".`;
}

function formatRosterSection(teams: Team[]): string {
  if (teams.length === 0) return "";
  return `\nREGISTERED TEAMS (${teams.length}):
${teams
  .map((t, i) => {
    const playerList =
      t.players && t.players.length > 0 ? ` — Players: ${t.players.join(", ")}` : "";
    return `${i + 1}. ${t.name}${playerList}`;
  })
  .join("\n")}
`;
}

const SHARED_SCOREBOARD_RULES = `BGMI SCOREBOARD LAYOUT:
- LEFT PANEL: #1 (crown icon) and #2 (silver icon) teams — each shows player rows: "[Name] ... [N finishes]"
- RIGHT PANEL: Positions #3–#25 in separate blocks, each block has a position badge (#3, #4, ...) + player rows
- Each player row: "[PlayerName]    [N finishes]" — the integer immediately BEFORE "finishes" is their KILL COUNT
- Players in the same position block = teammates (max 4 per squad)
- Multiple screenshots show different scroll offsets of the scoreboard. Read every complete or numbered position block visible, and deduplicate overlapping blocks across screenshots of the same match.
- EDGE-BLEED GUARD: Never attach a clipped player row below a horizontal divider line to the block above it if that lower block's position number badge is cut off below the frame — another screenshot covers that lower position block in full.

DIGIT READING — CRITICAL FOR 100% ACCURACY:
- Read every "N finishes" digit individually by its exact shape:
  • "0" is a wide closed oval/circle — output 0 whenever you see the oval (0 finishes is very common!)
  • "1" is a narrow single vertical stroke with a small top serif and flat base — do NOT confuse with "0" or "7"
  • "2" has a curved top and flat horizontal bottom stroke; "3" has two curved bumps on the right
  • "5" has a flat top bar and curved bottom; "6" has a bottom loop; "8" has two stacked loops; "9" has a top loop
- Never omit a visible player with 0 finishes — output all visible players and their exact kill count (including 0).
- Re-verify every kill count digit once before outputting.

PLAYER NAME MATCHING:
- Match each squad to the closest registered team above using player names if registered teams are provided.
- Registered player lists may contain outdated spellings, punctuation differences, or old typos — ALWAYS transcribe the exact glyphs, punctuation (・ vs •, × vs x, ' vs ’), spacing, and diacritics visible in the screenshot pixels.
- Output the EXACT in-game name as shown on screen in "players" and "playerKills" — NEVER overwrite or simplify it with a plain registered roster spelling (e.g. keep "〖FINAL〗BOSS", "NINJAダSÚMIT", "爪尺孔ㄥ凵", "WOJxFRANK'", "MKT・EXO D US" verbatim as displayed).
- NEVER invent or add a registered roster player who is not visibly shown in that match block (max 4 players per block).
- Distinguish lookalike glyphs carefully in BGMI's condensed font: "1" vs "I" vs "l", "0" vs "O", "5" vs "S", and count repeated letters carefully.`;

/**
 * Prompt for Stage 1 lightweight match grouping across thumbnails.
 */
export function generateMatchGroupingPrompt(imageCount: number): string {
  return `You are given ${imageCount} BGMI match scoreboard screenshots labeled Image 0 through Image ${imageCount - 1}.
Screenshots from the same match show the SAME #1 team and #2 team on the LEFT PANEL with the SAME player names and kill numbers.

GROUPING RULES:
1. Check EVERY screenshot Image 0..${imageCount - 1} carefully by reading BOTH the #1 team AND #2 team player names and finishes on its LEFT PANEL (different matches can have the same #1 team).
2. Put screenshots with the exact same #1 AND #2 teams and scores in the same match entry. Preserve match order (Match 1, Match 2, ...).
3. Include EVERY index 0..${imageCount - 1} in exactly ONE match entry. Never skip or duplicate an index.

Return ONLY valid COMPACT JSON:
{"matches":[{"top1":"#1 first player name + finishes","top2":"#2 first player name + finishes","indices":[0,1,2]}]}`;
}

/**
 * Prompt for Stage 1 single-collage match grouping when client-side pixel clustering is inconclusive.
 */
export function generateCollageMatchGroupingPrompt(
  totalImages: number,
  tileIndices: number[],
): string {
  const firstIdx = tileIndices[0] ?? 0;
  const lastIdx = tileIndices[tileIndices.length - 1] ?? totalImages - 1;
  return `This single collage shows ${tileIndices.length} BGMI scoreboard left-panel crops in a grid, labeled #${firstIdx} through #${lastIdx} in yellow badges.
Each tile shows BOTH the #1 squad (top, gold crown) AND the #2 squad (bottom, "2") for one screenshot.
CRITICAL: Two different matches can have the SAME #1 team! Two tiles belong to the SAME match ONLY if BOTH:
1) ALL #1 player names and kill numbers match, AND
2) ALL #2 player names and kill numbers match.
Check every single tile #${firstIdx} through #${lastIdx} carefully.
Group all ${tileIndices.length} indices (${tileIndices.join(",")}) by match in order, with each index appearing exactly once.
Return ONLY valid COMPACT JSON: {"matches":[{"top1":"#1 first player + finishes","top2":"#2 first player + finishes","indices":[${firstIdx}]}]}`;
}

/**
 * Prompt for Stage 2 focused extraction of a single match (or small subset).
 */
export function generateSingleMatchPrompt(teams: Team[], imageCount: number): string {
  const rosterSection = formatRosterSection(teams);
  return `Extract BGMI scoreboard stats from these ${imageCount} screenshot(s), which belong to ONE match (scrollable views of the same match scoreboard).
${rosterSection}
${SHARED_SCOREBOARD_RULES}

TASK:
1. Combine all scroll views of this match and read EVERY position block (#1 through #25) without missing any team or player.
2. If the same position block appears across two overlapping screenshots, emit it ONCE (keeping the most complete player list for that block).
3. Match squads to registered teams above. For unmatched squads, use group letters "A", "B", "C"...
4. NEVER merge two different position blocks into one group. Each position block = one group entry.
5. Note: If these screenshots actually show 2 distinct matches (different #1/#2 teams and scores), set "matches_detected" to 2 and label match 1 and 2; otherwise use "matches_detected": 1 and "match": 1.
6. Do NOT calculate points. Only output positions and playerKills.

OUTPUT FORMAT — CRITICAL RULES:
- Output ONLY valid COMPACT JSON (no markdown fences, no commentary, no newlines inside JSON).
Example:
{"matches_detected":1,"groups":[{"group":"TeamName","players":["Player1","Player2"],"matches":[{"match":1,"position":1,"playerKills":{"Player1":5,"Player2":0}}]}]}`;
}

/**
 * Direct prompt for single-call multi-match API OCR (used for <= 7 images or fallback).
 */
export function generateDirectPrompt(teams: Team[]): string {
  const rosterSection = formatRosterSection(teams);
  return `Extract BGMI scoreboard stats from the screenshots provided.
${rosterSection}
${SHARED_SCOREBOARD_RULES}

TASK:
1. Group images by match (same #1/#2 teams and scores = same match). Label M1, M2, M3…
2. For each match, read EVERY position block: position number, exact player names (preserve Unicode/symbols), and kill counts.
3. Match players to registered teams. Unmatched players → use group letters A, B, C…
4. NEVER merge two position blocks into one group. Each position block = exactly one group.
5. Do NOT calculate points. Only output positions and kills.

OUTPUT FORMAT — CRITICAL RULES:
- Output ONLY valid COMPACT JSON (no markdown fences, no summary, no explanation).
Example:
{"matches_detected":4,"groups":[{"group":"TeamName","players":["Player1","Player2"],"matches":[{"match":1,"position":1,"playerKills":{"Player1":5,"Player2":0}}]}]}

RULES:
- One position block = one group entry. Never combine blocks.
- Player names EXACTLY as on screen — preserve all Unicode, CJK, special chars, superscripts, subscripts.
- "players" = union of all unique players seen across ALL matches for that group.
- Skip matches where a team doesn't appear at all.`;
}
