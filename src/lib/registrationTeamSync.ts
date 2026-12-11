import { Team } from "./types";
import { formatStoredPhone, isSamePhone, normalizePhoneKey } from "./phone";
import { ExtraPlayer, sanitizeExtraPlayers, sanitizeTeamTag } from "./registrationValidation";

export interface SyncRegistrationRecord {
  id: string;
  teamName: string;
  teamTag?: string | null;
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

export interface SyncRegistrationWithIds extends SyncRegistrationRecord {
  iglId: string | null;
  player2Id: string | null;
  player3Id: string | null;
  player4Id: string | null;
}

/**
 * Shape stored inside `SavedTournament.data.teams`.
 * Registration-linked entries omit name/captain/phone/players/logo so those fields
 * exist in only ONE storage (`TournamentRegistration`) and are joined on read.
 */
export interface StoredTeamEntry {
  id: string;
  registrationId?: string;
  name?: string;
  captain?: string;
  phone?: string;
  notes?: string;
  slot?: number;
  players?: string[];
  out?: boolean;
  group?: string;
  logo?: string;
  tags?: string[];
}

export type TeamSyncAction =
  | "added"
  | "updated"
  | "replaced"
  | "kept_newer"
  | "removed"
  | "fallback_to_other"
  | "unchanged";

export interface TeamSyncOutcome {
  teams: StoredTeamEntry[];
  changed: boolean;
  action: TeamSyncAction;
  replacedTeamName?: string;
  winningTeamName?: string;
  winningRegId?: string;
  removedTeamName?: string;
}

function toMs(val: Date | string): number {
  if (val instanceof Date) return val.getTime();
  const parsed = Date.parse(val);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/** Deterministic Team.id for a verified registration that does not yet have a stored link. */
export function deterministicTeamIdForReg(regId: string): string {
  return `reg_${regId}`;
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

/** Build a full runtime `Team` by joining a `TournamentRegistration` with any stored link metadata. */
export function buildTeamFromRegistration(
  reg: SyncRegistrationRecord,
  storedMeta?: Partial<StoredTeamEntry>,
): Team {
  const players = buildPlayersFromRegistration(reg);
  const cleanPhone = formatStoredPhone(reg.whatsapp);
  const cleanLogo =
    typeof reg.teamLogoUrl === "string" && reg.teamLogoUrl.trim()
      ? reg.teamLogoUrl.trim()
      : undefined;
  const captain = reg.iglName.trim() || undefined;
  const isSameReg = storedMeta?.registrationId === reg.id;

  const team: Team = {
    id: storedMeta?.id || deterministicTeamIdForReg(reg.id),
    name: reg.teamName.trim(),
    out: Boolean(storedMeta?.out),
    registrationId: reg.id,
  };
  if (captain) team.captain = captain;
  if (cleanPhone) team.phone = cleanPhone;
  if (players.length > 0) team.players = players;
  if (cleanLogo) team.logo = cleanLogo;
  if (storedMeta?.group) team.group = storedMeta.group;
  if (isSameReg && storedMeta?.slot !== undefined) team.slot = storedMeta.slot;
  if (isSameReg && storedMeta?.notes) team.notes = storedMeta.notes;
  const regTag = sanitizeTeamTag(reg.teamTag);
  if (regTag) {
    const restMeta = isSameReg
      ? (storedMeta?.tags ?? []).filter((tg) => sanitizeTeamTag(tg) !== regTag)
      : [];
    team.tags = [regTag, ...restMeta];
  } else if (isSameReg && storedMeta?.tags?.length) {
    team.tags = storedMeta.tags;
  }
  return team;
}

/**
 * Strips duplicated registration fields (`name`, `captain`, `phone`, `players`, `logo`,
 * `editedAt`) from registration-linked teams so only `TournamentRegistration` stores them.
 * Manual teams (without `registrationId`) retain their full fields in `SavedTournament.data`.
 */
export function dehydrateTeamForStorage(team: Team | StoredTeamEntry): StoredTeamEntry {
  if (team.registrationId) {
    const slim: StoredTeamEntry = {
      id: team.id,
      registrationId: team.registrationId,
    };
    if (team.out) slim.out = true;
    if (team.group) slim.group = team.group;
    if (team.slot !== undefined) slim.slot = team.slot;
    if (team.notes) slim.notes = team.notes;
    if (team.tags?.length) slim.tags = team.tags;
    return slim;
  }

  const manual: StoredTeamEntry = {
    id: team.id,
    name: team.name ?? "",
  };
  if (team.captain) manual.captain = team.captain;
  if (team.phone) manual.phone = team.phone;
  if (team.notes) manual.notes = team.notes;
  if (team.slot !== undefined) manual.slot = team.slot;
  if (team.players?.length) manual.players = team.players;
  if (team.out) manual.out = true;
  if (team.group) manual.group = team.group;
  if (team.logo) manual.logo = team.logo;
  if (team.tags?.length) manual.tags = team.tags;
  return manual;
}

export function dehydrateTeamsForStorage(
  teams: readonly (Team | StoredTeamEntry)[],
): StoredTeamEntry[] {
  return teams.map(dehydrateTeamForStorage);
}

/**
 * Single-storage read-join: hydrates `SavedTournament.data.teams` using `VERIFIED`
 * registrations from `TournamentRegistration`.
 * - Registered teams always reflect live `TournamentRegistration` data.
 * - Phone clashes automatically resolve to the latest `VERIFIED` registration.
 * - Any `VERIFIED` registration without a stored link yet is appended deterministically.
 */
export function hydrateTournamentTeams(
  storedTeams: readonly StoredTeamEntry[],
  allRegsForPage: readonly SyncRegistrationRecord[],
): Team[] {
  const verifiedRegs = allRegsForPage.filter((r) => r.status === "VERIFIED");
  const winnerByPhone = pickLatestVerifiedByPhone(verifiedRegs);
  const regById = new Map<string, SyncRegistrationRecord>(
    allRegsForPage.map((r) => [r.id, r]),
  );
  const verifiedById = new Map<string, SyncRegistrationRecord>(
    verifiedRegs.map((r) => [r.id, r]),
  );

  const placedWinnerIds = new Set<string>();
  const result: Team[] = [];

  for (const entry of storedTeams) {
    if (entry.registrationId) {
      const verifiedReg = verifiedById.get(entry.registrationId);
      let resolvedReg: SyncRegistrationRecord | undefined;

      if (verifiedReg) {
        const pk = normalizePhoneKey(verifiedReg.whatsapp);
        resolvedReg = pk ? winnerByPhone.get(pk) ?? verifiedReg : verifiedReg;
      } else {
        // Registration was un-verified/rejected; fall back if another verified reg shares its phone
        const origReg = regById.get(entry.registrationId);
        const pk = normalizePhoneKey(origReg?.whatsapp);
        resolvedReg = pk ? winnerByPhone.get(pk) : undefined;
      }

      if (!resolvedReg) continue;
      if (placedWinnerIds.has(resolvedReg.id)) continue;

      const isTakeover = resolvedReg.id !== entry.registrationId;
      result.push(
        buildTeamFromRegistration(resolvedReg, {
          ...entry,
          out: isTakeover ? false : entry.out,
        }),
      );
      placedWinnerIds.add(resolvedReg.id);
      continue;
    }

    // Manual / legacy team without registrationId
    const pk = normalizePhoneKey(entry.phone);
    const clashingWinner = pk ? winnerByPhone.get(pk) : undefined;
    if (clashingWinner) {
      if (placedWinnerIds.has(clashingWinner.id)) continue;
      // Verified registration takes over manual/cloned slot with out:false
      result.push(
        buildTeamFromRegistration(clashingWinner, {
          ...entry,
          out: false,
        }),
      );
      placedWinnerIds.add(clashingWinner.id);
      continue;
    }

    if (entry.name?.trim()) {
      result.push({
        ...(entry as Team),
        name: entry.name,
      });
    }
  }

  // Append any remaining winning VERIFIED registrations not yet represented in storedTeams
  const remainingWinners = verifiedRegs
    .filter((r) => {
      if (placedWinnerIds.has(r.id)) return false;
      const pk = normalizePhoneKey(r.whatsapp);
      return !pk || winnerByPhone.get(pk)?.id === r.id;
    })
    .sort((a, b) => compareRegistrationsByRecency(a, b));

  for (const winner of remainingWinners) {
    result.push(buildTeamFromRegistration(winner));
    placedWinnerIds.add(winner.id);
  }

  return result;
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

/** True when any registration-relevant field on a Team changed between two snapshots. */
export function hasTeamSyncFieldsChanged(prev: Team, next: Team): boolean {
  return (
    prev.name.trim() !== next.name.trim() ||
    (prev.phone ?? "").trim() !== (next.phone ?? "").trim() ||
    (prev.logo ?? "") !== (next.logo ?? "") ||
    (prev.registrationId ?? undefined) !== (next.registrationId ?? undefined) ||
    !sameStringArray(prev.players, next.players) ||
    !sameStringArray(prev.tags, next.tags)
  );
}

/**
 * Updates lightweight slot links in `SavedTournament.data.teams` when a registration's
 * status changes (`VERIFIED` / `REJECTED` / `PENDING`).
 * Never stores duplicate `name`/`players`/`phone`/`logo` on linked entries.
 */
export function applyRegistrationStatusChangeToStoredTeams(
  currentStoredTeams: readonly StoredTeamEntry[],
  targetReg: SyncRegistrationRecord,
  allRegsForPage: readonly SyncRegistrationRecord[],
): TeamSyncOutcome {
  const verifiedRegs = allRegsForPage
    .filter((r) => r.status === "VERIFIED" && r.id !== targetReg.id)
    .concat(targetReg.status === "VERIFIED" ? [targetReg] : []);

  const winnerByPhone = pickLatestVerifiedByPhone(verifiedRegs);
  const regById = new Map<string, SyncRegistrationRecord>(
    allRegsForPage.map((r) => [r.id, r]),
  );
  regById.set(targetReg.id, targetReg);

  const targetPhone = normalizePhoneKey(targetReg.whatsapp);
  const teams = currentStoredTeams.map(dehydrateTeamForStorage);

  const findLinkIdx = (regId: string, phoneKey: string) => {
    const byReg = teams.findIndex((t) => t.registrationId === regId);
    if (byReg >= 0) return byReg;
    if (!phoneKey) return -1;
    return teams.findIndex((t) => {
      if (!t.registrationId) return normalizePhoneKey(t.phone) === phoneKey;
      const linked = regById.get(t.registrationId);
      return normalizePhoneKey(linked?.whatsapp) === phoneKey;
    });
  };

  if (targetReg.status === "VERIFIED") {
    const winner = targetPhone ? winnerByPhone.get(targetPhone) : undefined;
    if (winner && winner.id !== targetReg.id) {
      // A strictly newer VERIFIED registration holds this phone
      const nextTeams = teams.filter((t) => t.registrationId !== targetReg.id);
      const winnerIdx = nextTeams.findIndex((t) => t.registrationId === winner.id);
      if (winnerIdx === -1) {
        nextTeams.push({ id: deterministicTeamIdForReg(winner.id), registrationId: winner.id });
      }
      return {
        teams: nextTeams,
        changed: JSON.stringify(teams) !== JSON.stringify(nextTeams),
        action: "kept_newer",
        winningTeamName: winner.teamName,
        winningRegId: winner.id,
      };
    }

    const matchIdx = findLinkIdx(targetReg.id, targetPhone);
    if (matchIdx === -1) {
      const nextTeams: StoredTeamEntry[] = [
        ...teams,
        { id: deterministicTeamIdForReg(targetReg.id), registrationId: targetReg.id },
      ];
      return { teams: nextTeams, changed: true, action: "added" };
    }

    const matched = teams[matchIdx];
    const replacedReg = matched.registrationId
      ? regById.get(matched.registrationId)
      : undefined;
    const replacedTeamName =
      matched.registrationId !== targetReg.id
        ? (replacedReg?.teamName ?? matched.name)
        : undefined;

    const updatedEntry: StoredTeamEntry = {
      id: matched.id,
      registrationId: targetReg.id,
      ...(matched.group ? { group: matched.group } : {}),
      ...(matched.registrationId === targetReg.id && matched.slot !== undefined
        ? { slot: matched.slot }
        : {}),
      ...(matched.registrationId === targetReg.id && matched.notes
        ? { notes: matched.notes }
        : {}),
      ...(matched.registrationId === targetReg.id && matched.tags?.length
        ? { tags: matched.tags }
        : {}),
    };

    const nextTeams: StoredTeamEntry[] = [];
    teams.forEach((t, idx) => {
      if (idx === matchIdx) {
        nextTeams.push(updatedEntry);
        return;
      }
      const dupReg = t.registrationId === targetReg.id;
      const tPhone = t.registrationId
        ? normalizePhoneKey(regById.get(t.registrationId)?.whatsapp)
        : normalizePhoneKey(t.phone);
      const dupPhone = targetPhone !== "" && tPhone === targetPhone;
      if (!dupReg && !dupPhone) nextTeams.push(t);
    });

    return {
      teams: nextTeams,
      changed: JSON.stringify(teams) !== JSON.stringify(nextTeams),
      action: replacedTeamName ? "replaced" : "updated",
      ...(replacedTeamName ? { replacedTeamName } : {}),
    };
  }

  // Un-verified (PENDING / REJECTED)
  const ownedIdx = teams.findIndex((t) => t.registrationId === targetReg.id);
  if (ownedIdx === -1) {
    return { teams, changed: false, action: "unchanged" };
  }

  const fallbackWinner = targetPhone ? winnerByPhone.get(targetPhone) : undefined;
  if (fallbackWinner) {
    const fallbackPhone = normalizePhoneKey(fallbackWinner.whatsapp);
    const nextTeams: StoredTeamEntry[] = [];
    teams.forEach((t, idx) => {
      if (idx === ownedIdx) {
        nextTeams.push({
          id: t.id,
          registrationId: fallbackWinner.id,
          ...(t.group ? { group: t.group } : {}),
        });
        return;
      }
      const dupReg = t.registrationId === fallbackWinner.id || t.registrationId === targetReg.id;
      const tPhone = t.registrationId
        ? normalizePhoneKey(regById.get(t.registrationId)?.whatsapp)
        : normalizePhoneKey(t.phone);
      const dupPhone = fallbackPhone !== "" && tPhone === fallbackPhone;
      if (!dupReg && !dupPhone) nextTeams.push(t);
    });
    return {
      teams: nextTeams,
      changed: true,
      action: "fallback_to_other",
      winningTeamName: fallbackWinner.teamName,
      winningRegId: fallbackWinner.id,
      removedTeamName: targetReg.teamName,
    };
  }

  const nextTeams = teams.filter((t) => t.registrationId !== targetReg.id);
  return {
    teams: nextTeams,
    changed: true,
    action: "removed",
    removedTeamName: targetReg.teamName,
  };
}

/**
 * Maps edits made to a tournament `Team` (e.g. via Edit Teams) back to the
 * linked `TournamentRegistration` record while preserving player IDs.
 * Returns null if no fields on the registration need updating.
 */
export function buildRegistrationUpdateFromTeam(
  team: Team,
  existingReg: SyncRegistrationWithIds,
): {
  teamName: string;
  teamTag?: string | null;
  teamLogoUrl: string | null;
  iglName: string;
  iglId: string | null;
  whatsapp: string | null;
  player2Ign: string | null;
  player2Id: string | null;
  player3Ign: string | null;
  player3Id: string | null;
  player4Ign: string | null;
  player4Id: string | null;
  extraPlayers: ExtraPlayer[];
} | null {
  const nextTeamName = team.name.trim() || existingReg.teamName;

  const seenPlayers = new Set<string>();
  const nextPlayers: string[] = [];
  for (const raw of team.players ?? []) {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seenPlayers.has(key)) continue;
    seenPlayers.add(key);
    nextPlayers.push(trimmed);
  }

  const oldSlots: Array<{ ign: string; id: string; basicInfoUrl?: string }> = [
    { ign: (existingReg.iglName ?? "").trim(), id: (existingReg.iglId ?? "").trim() },
    { ign: (existingReg.player2Ign ?? "").trim(), id: (existingReg.player2Id ?? "").trim() },
    { ign: (existingReg.player3Ign ?? "").trim(), id: (existingReg.player3Id ?? "").trim() },
    { ign: (existingReg.player4Ign ?? "").trim(), id: (existingReg.player4Id ?? "").trim() },
    ...sanitizeExtraPlayers(existingReg.extraPlayers).map((ep) => ({
      ign: ep.ign.trim(),
      id: ep.id.trim(),
      basicInfoUrl: ep.basicInfoUrl?.trim() || undefined,
    })),
  ];

  const oldSlotByIgn = new Map<string, { id: string; basicInfoUrl?: string }>();
  for (const slot of oldSlots) {
    if (slot.ign && (slot.id || slot.basicInfoUrl)) {
      const k = slot.ign.toLowerCase();
      if (!oldSlotByIgn.has(k)) {
        oldSlotByIgn.set(k, { id: slot.id, basicInfoUrl: slot.basicInfoUrl });
      }
    }
  }

  const presentNewIgns = new Set(nextPlayers.map((p) => p.toLowerCase()));
  const usedIds = new Set<string>();
  const mappedSlots = nextPlayers.map((ign, idx) => {
    const k = ign.toLowerCase();
    const matched = oldSlotByIgn.get(k);
    if (matched) {
      if (matched.id && !usedIds.has(matched.id)) {
        usedIds.add(matched.id);
        return { ign, id: matched.id, basicInfoUrl: matched.basicInfoUrl };
      }
      if (!matched.id && matched.basicInfoUrl) {
        return { ign, id: "", basicInfoUrl: matched.basicInfoUrl };
      }
    }
    const oldAtSlot = oldSlots[idx];
    if (oldAtSlot && (!oldAtSlot.ign || !presentNewIgns.has(oldAtSlot.ign.toLowerCase()))) {
      if (oldAtSlot.id && !usedIds.has(oldAtSlot.id)) {
        usedIds.add(oldAtSlot.id);
        return { ign, id: oldAtSlot.id, basicInfoUrl: oldAtSlot.basicInfoUrl };
      }
      if (!oldAtSlot.id && oldAtSlot.basicInfoUrl) {
        return { ign, id: "", basicInfoUrl: oldAtSlot.basicInfoUrl };
      }
    }
    return { ign, id: "", basicInfoUrl: undefined };
  });

  const nextIglName = mappedSlots[0]?.ign || existingReg.iglName;
  const nextIglId = mappedSlots[0] ? (mappedSlots[0].id || null) : existingReg.iglId;
  const nextP2Ign = mappedSlots[1]?.ign ?? null;
  const nextP2Id = mappedSlots[1] ? (mappedSlots[1].id || null) : null;
  const nextP3Ign = mappedSlots[2]?.ign ?? null;
  const nextP3Id = mappedSlots[2] ? (mappedSlots[2].id || null) : null;
  const nextP4Ign = mappedSlots[3]?.ign ?? null;
  const nextP4Id = mappedSlots[3] ? (mappedSlots[3].id || null) : null;
  const nextExtra: ExtraPlayer[] = mappedSlots[4]
    ? [
        mappedSlots[4].basicInfoUrl
          ? { ign: mappedSlots[4].ign, id: mappedSlots[4].id, basicInfoUrl: mappedSlots[4].basicInfoUrl }
          : { ign: mappedSlots[4].ign, id: mappedSlots[4].id },
      ]
    : [];

  const nextWhatsapp =
    team.phone?.trim() && !isSamePhone(team.phone, existingReg.whatsapp)
      ? (formatStoredPhone(team.phone) ?? team.phone.trim())
      : existingReg.whatsapp;

  const nextLogoUrl =
    typeof team.logo === "string" && team.logo.trim()
      ? team.logo.trim()
      : team.registrationId === existingReg.id
        ? null
        : existingReg.teamLogoUrl;

  const oldExtra = sanitizeExtraPlayers(existingReg.extraPlayers);
  const extraUnchanged =
    oldExtra.length === nextExtra.length &&
    oldExtra.every(
      (e, i) =>
        e.ign === nextExtra[i].ign &&
        e.id === nextExtra[i].id &&
        (e.basicInfoUrl ?? "") === (nextExtra[i].basicInfoUrl ?? ""),
    );

  const nextTeamTag = sanitizeTeamTag(team.tags?.[0]) || null;
  const prevTeamTag = sanitizeTeamTag(existingReg.teamTag) || null;

  const unchanged =
    nextTeamName === existingReg.teamName &&
    nextTeamTag === prevTeamTag &&
    (nextLogoUrl ?? null) === (existingReg.teamLogoUrl ?? null) &&
    nextIglName === existingReg.iglName &&
    (nextIglId ?? null) === (existingReg.iglId ?? null) &&
    (nextWhatsapp ?? null) === (existingReg.whatsapp ?? null) &&
    (nextP2Ign ?? null) === (existingReg.player2Ign ?? null) &&
    (nextP2Id ?? null) === (existingReg.player2Id ?? null) &&
    (nextP3Ign ?? null) === (existingReg.player3Ign ?? null) &&
    (nextP3Id ?? null) === (existingReg.player3Id ?? null) &&
    (nextP4Ign ?? null) === (existingReg.player4Ign ?? null) &&
    (nextP4Id ?? null) === (existingReg.player4Id ?? null) &&
    extraUnchanged;

  if (unchanged) return null;

  return {
    teamName: nextTeamName,
    ...(nextTeamTag !== prevTeamTag ? { teamTag: nextTeamTag } : {}),
    teamLogoUrl: nextLogoUrl ?? null,
    iglName: nextIglName,
    iglId: nextIglId,
    whatsapp: nextWhatsapp ?? null,
    player2Ign: nextP2Ign,
    player2Id: nextP2Id,
    player3Ign: nextP3Ign,
    player3Id: nextP3Id,
    player4Ign: nextP4Ign,
    player4Id: nextP4Id,
    extraPlayers: nextExtra,
  };
}
