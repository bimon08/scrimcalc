import { Team } from "./types";
import { formatStoredPhone, normalizePhoneKey } from "./phone";
import { sanitizeExtraPlayers } from "./registrationValidation";

export interface SyncRegistrationRecord {
  id: string;
  teamName: string;
  teamLogoUrl: string | null;
  iglName: string;
  whatsapp: string | null;
  player2Ign: string | null;
  player3Ign: string | null;
  player4Ign: string | null;
  extraPlayers: unknown;
  status: string;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export type TeamSyncAction =
  | "added"
  | "updated"
  | "replaced"
  | "kept_newer"
  | "removed"
  | "fallback_to_other"
  | "unchanged"
  | "bulk_synced";

export interface TeamSyncOutcome {
  teams: Team[];
  changed: boolean;
  action: TeamSyncAction;
  replacedTeamName?: string;
  winningTeamName?: string;
  winningRegId?: string;
  removedTeamName?: string;
  addedCount?: number;
  replacedCount?: number;
  updatedCount?: number;
}

function toMs(val: Date | string): number {
  if (val instanceof Date) return val.getTime();
  const parsed = Date.parse(val);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * Returns > 0 if `a` is strictly newer than `b`, < 0 if older.
 * Uses submission `createdAt` first so verification click order never lets an
 * older submission overwrite a newer registration.
 */
export function compareRegistrationsByRecency(
  a: Pick<SyncRegistrationRecord, "id" | "createdAt" | "updatedAt">,
  b: Pick<SyncRegistrationRecord, "id" | "createdAt" | "updatedAt">,
): number {
  const createdDiff = toMs(a.createdAt) - toMs(b.createdAt);
  if (createdDiff !== 0) return createdDiff;
  const updatedDiff = toMs(a.updatedAt) - toMs(b.updatedAt);
  if (updatedDiff !== 0) return updatedDiff;
  return a.id.localeCompare(b.id);
}

/** Build a deduplicated, ordered player roster (IGL first) from a registration. */
export function buildPlayersFromRegistration(
  reg: Pick<
    SyncRegistrationRecord,
    "iglName" | "player2Ign" | "player3Ign" | "player4Ign" | "extraPlayers"
  >,
): string[] {
  const extraIgns = sanitizeExtraPlayers(reg.extraPlayers).map((p) => p.ign);
  const raw = [
    reg.iglName,
    reg.player2Ign,
    reg.player3Ign,
    reg.player4Ign,
    ...extraIgns,
  ];
  const seen = new Set<string>();
  const players: string[] = [];
  for (const entry of raw) {
    const trimmed = typeof entry === "string" ? entry.trim() : "";
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    players.push(trimmed);
  }
  return players;
}

/** Convert a registration into a tournament `Team`, preserving slot/group metadata when updating. */
export function buildTeamFromRegistration(
  reg: SyncRegistrationRecord,
  existing?: Team,
  generateId: () => string = () => globalThis.crypto.randomUUID(),
): Team {
  const isSameReg = existing?.registrationId === reg.id;
  const players = buildPlayersFromRegistration(reg);
  const cleanPhone = formatStoredPhone(reg.whatsapp);
  const cleanLogo =
    typeof reg.teamLogoUrl === "string" && reg.teamLogoUrl.trim()
      ? reg.teamLogoUrl.trim()
      : isSameReg && existing?.logo
        ? existing.logo
        : undefined;
  const captain = reg.iglName.trim() || undefined;

  const team: Team = {
    id: existing ? existing.id : generateId(),
    name: reg.teamName.trim(),
    out: false,
    registrationId: reg.id,
  };
  if (captain) team.captain = captain;
  if (cleanPhone) team.phone = cleanPhone;
  else if (isSameReg && existing?.phone) team.phone = existing.phone;
  if (players.length > 0) team.players = players;
  if (cleanLogo) team.logo = cleanLogo;
  if (existing?.group) team.group = existing.group;
  if (isSameReg && existing?.slot !== undefined) team.slot = existing.slot;
  if (isSameReg && existing?.notes) team.notes = existing.notes;
  if (isSameReg && existing?.tags) team.tags = existing.tags;
  return team;
}

/** Pick the single latest VERIFIED registration per normalized phone number. */
export function pickLatestVerifiedByPhone(
  regs: readonly SyncRegistrationRecord[],
): Map<string, SyncRegistrationRecord> {
  const winners = new Map<string, SyncRegistrationRecord>();
  for (const reg of regs) {
    if (reg.status !== "VERIFIED") continue;
    const key = normalizePhoneKey(reg.whatsapp);
    if (!key) continue;
    const current = winners.get(key);
    if (!current || compareRegistrationsByRecency(reg, current) > 0) {
      winners.set(key, reg);
    }
  }
  return winners;
}

function sameStringArray(a?: readonly string[], b?: readonly string[]): boolean {
  const arrA = a ?? [];
  const arrB = b ?? [];
  if (arrA.length !== arrB.length) return false;
  for (let i = 0; i < arrA.length; i++) {
    if (arrA[i] !== arrB[i]) return false;
  }
  return true;
}

function isSameTeam(a: Team, b: Team): boolean {
  return (
    a.id === b.id &&
    a.name === b.name &&
    (a.captain ?? undefined) === (b.captain ?? undefined) &&
    (a.phone ?? undefined) === (b.phone ?? undefined) &&
    (a.notes ?? undefined) === (b.notes ?? undefined) &&
    a.slot === b.slot &&
    Boolean(a.out) === Boolean(b.out) &&
    (a.group ?? undefined) === (b.group ?? undefined) &&
    (a.logo ?? undefined) === (b.logo ?? undefined) &&
    (a.registrationId ?? undefined) === (b.registrationId ?? undefined) &&
    sameStringArray(a.players, b.players) &&
    sameStringArray(a.tags, b.tags)
  );
}

function teamsEqual(a: readonly Team[], b: readonly Team[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!isSameTeam(a[i], b[i])) return false;
  }
  return true;
}

function upsertRegIntoTeams(
  teams: Team[],
  reg: SyncRegistrationRecord,
  generateId: () => string,
): { teams: Team[]; matched: boolean; replacedTeamName?: string; updated: boolean } {
  const phoneKey = normalizePhoneKey(reg.whatsapp);
  const regIdx = teams.findIndex((t) => t.registrationId === reg.id);
  const phoneIndices: number[] = [];
  if (phoneKey) {
    teams.forEach((t, idx) => {
      if (normalizePhoneKey(t.phone) === phoneKey) phoneIndices.push(idx);
    });
  }

  const primaryIdx = regIdx >= 0 ? regIdx : (phoneIndices[0] ?? -1);
  if (primaryIdx === -1) {
    const added = buildTeamFromRegistration(reg, undefined, generateId);
    return {
      teams: [...teams, added],
      matched: false,
      updated: false,
    };
  }

  const primaryExisting = teams[primaryIdx];
  const clashingTeam = phoneIndices
    .map((idx) => teams[idx])
    .find((t) => t.registrationId !== reg.id);
  const replacedTeamName = clashingTeam?.name;

  const updatedTeam = buildTeamFromRegistration(reg, primaryExisting, generateId);
  const nextTeams: Team[] = [];
  teams.forEach((t, idx) => {
    if (idx === primaryIdx) {
      nextTeams.push(updatedTeam);
      return;
    }
    const isDuplicateReg = t.registrationId === reg.id;
    const isDuplicatePhone = phoneKey !== "" && normalizePhoneKey(t.phone) === phoneKey;
    if (!isDuplicateReg && !isDuplicatePhone) {
      nextTeams.push(t);
    }
  });

  return {
    teams: nextTeams,
    matched: true,
    replacedTeamName,
    updated: !teamsEqual(teams, nextTeams),
  };
}

/**
 * Syncs a single registration status/roster update into a tournament's `teams` list.
 * When phone numbers clash, the latest VERIFIED registration (by `createdAt`) wins.
 */
export function syncVerifiedRegistrationToTeams(
  currentTeams: readonly Team[],
  targetReg: SyncRegistrationRecord,
  allVerifiedRegs: readonly SyncRegistrationRecord[],
  options?: {
    previousPhone?: string | null;
    generateId?: () => string;
  },
): TeamSyncOutcome {
  const generateId = options?.generateId ?? (() => globalThis.crypto.randomUUID());
  const baseTeams = [...currentTeams];

  // Build consistent verified pool reflecting `targetReg`'s latest state.
  const verifiedPool: SyncRegistrationRecord[] = allVerifiedRegs.filter(
    (r) => r.status === "VERIFIED" && r.id !== targetReg.id,
  );
  if (targetReg.status === "VERIFIED") {
    verifiedPool.push(targetReg);
  }

  const winnerByPhone = pickLatestVerifiedByPhone(verifiedPool);
  const targetPhone = normalizePhoneKey(targetReg.whatsapp);
  const prevPhone = normalizePhoneKey(options?.previousPhone);

  if (targetReg.status === "VERIFIED") {
    const winner = targetPhone ? winnerByPhone.get(targetPhone) : undefined;

    if (winner && winner.id !== targetReg.id) {
      // A strictly newer VERIFIED registration already holds this phone number.
      let nextTeams = baseTeams.filter((t) => t.registrationId !== targetReg.id);
      const ensured = upsertRegIntoTeams(nextTeams, winner, generateId);
      nextTeams = ensured.teams;

      if (prevPhone && prevPhone !== targetPhone) {
        const prevWinner = winnerByPhone.get(prevPhone);
        if (prevWinner) {
          nextTeams = upsertRegIntoTeams(nextTeams, prevWinner, generateId).teams;
        }
      }

      return {
        teams: nextTeams,
        changed: !teamsEqual(baseTeams, nextTeams),
        action: "kept_newer",
        winningTeamName: winner.teamName,
        winningRegId: winner.id,
      };
    }

    const upsert = upsertRegIntoTeams(baseTeams, targetReg, generateId);
    let nextTeams = upsert.teams;

    if (prevPhone && prevPhone !== targetPhone) {
      const prevWinner = winnerByPhone.get(prevPhone);
      if (prevWinner) {
        nextTeams = upsertRegIntoTeams(nextTeams, prevWinner, generateId).teams;
      }
    }

    const changed = !teamsEqual(baseTeams, nextTeams);
    const action: TeamSyncAction = !upsert.matched
      ? "added"
      : upsert.replacedTeamName
        ? "replaced"
        : "updated";

    return {
      teams: nextTeams,
      changed,
      action,
      ...(upsert.replacedTeamName ? { replacedTeamName: upsert.replacedTeamName } : {}),
    };
  }

  // Un-verified or rejected: remove team owned by targetReg, or restore older verified clash.
  const ownedIdx = baseTeams.findIndex((t) => t.registrationId === targetReg.id);
  if (ownedIdx === -1) {
    return {
      teams: baseTeams,
      changed: false,
      action: "unchanged",
    };
  }

  const removedTeamName = baseTeams[ownedIdx].name;
  const fallbackWinner = targetPhone ? winnerByPhone.get(targetPhone) : undefined;
  if (fallbackWinner) {
    const replacedSlot = buildTeamFromRegistration(
      fallbackWinner,
      baseTeams[ownedIdx],
      generateId,
    );
    const fallbackPhone = normalizePhoneKey(fallbackWinner.whatsapp);
    const nextTeams: Team[] = [];
    baseTeams.forEach((t, idx) => {
      if (idx === ownedIdx) {
        nextTeams.push(replacedSlot);
        return;
      }
      const dupReg = t.registrationId === fallbackWinner.id || t.registrationId === targetReg.id;
      const dupPhone = fallbackPhone !== "" && normalizePhoneKey(t.phone) === fallbackPhone;
      if (!dupReg && !dupPhone) {
        nextTeams.push(t);
      }
    });

    return {
      teams: nextTeams,
      changed: !teamsEqual(baseTeams, nextTeams),
      action: "fallback_to_other",
      winningTeamName: fallbackWinner.teamName,
      winningRegId: fallbackWinner.id,
      removedTeamName,
    };
  }

  const nextTeams = baseTeams.filter((t) => t.registrationId !== targetReg.id);
  return {
    teams: nextTeams,
    changed: !teamsEqual(baseTeams, nextTeams),
    action: "removed",
    removedTeamName,
  };
}

/**
 * Bulk-syncs all winning VERIFIED registrations (latest per phone) into `currentTeams`.
 */
export function syncAllVerifiedRegistrationsToTeams(
  currentTeams: readonly Team[],
  allVerifiedRegs: readonly SyncRegistrationRecord[],
  generateId: () => string = () => globalThis.crypto.randomUUID(),
): TeamSyncOutcome {
  const verifiedOnly = allVerifiedRegs.filter((r) => r.status === "VERIFIED");
  const winnerByPhone = pickLatestVerifiedByPhone(verifiedOnly);
  const winners = verifiedOnly
    .filter((r) => {
      const key = normalizePhoneKey(r.whatsapp);
      return !key || winnerByPhone.get(key)?.id === r.id;
    })
    .sort((a, b) => compareRegistrationsByRecency(a, b));

  let teams = [...currentTeams];
  let addedCount = 0;
  let replacedCount = 0;
  let updatedCount = 0;

  for (const reg of winners) {
    const res = upsertRegIntoTeams(teams, reg, generateId);
    teams = res.teams;
    if (!res.matched) addedCount++;
    else if (res.replacedTeamName) replacedCount++;
    else if (res.updated) updatedCount++;
  }

  return {
    teams,
    changed: !teamsEqual(currentTeams, teams),
    action: "bulk_synced",
    addedCount,
    replacedCount,
    updatedCount,
  };
}
