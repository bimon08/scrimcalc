import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { Team, Tournament } from "@/lib/types";
import { normalizePhoneKey } from "./phone";
import {
  StoredTeamEntry,
  SyncRegistrationRecord,
  SyncRegistrationWithIds,
  TeamSyncOutcome,
  applyRegistrationStatusChangeToStoredTeams,
  buildRegistrationUpdateFromTeam,
  dehydrateTeamsForStorage,
  hasTeamSyncFieldsChanged,
  hydrateTournamentTeams,
  pickLatestVerifiedByPhone,
} from "./registrationTeamSync";

export const REG_SYNC_SELECT = {
  id: true,
  teamName: true,
  teamTag: true,
  teamLogoUrl: true,
  iglName: true,
  whatsapp: true,
  player2Ign: true,
  player3Ign: true,
  player4Ign: true,
  extraPlayers: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} as const;

const REG_WITH_IDS_SELECT = {
  ...REG_SYNC_SELECT,
  iglId: true,
  player2Id: true,
  player3Id: true,
  player4Id: true,
} as const;

export interface SavedTournamentRowLike {
  id: string;
  data: unknown;
  shareToken?: string | null;
  shortCode?: string | null;
}

function maxTimestampIso(baseIso: unknown, regs: readonly SyncRegistrationRecord[]): string | undefined {
  let maxMs = typeof baseIso === "string" ? Date.parse(baseIso) : 0;
  if (Number.isNaN(maxMs)) maxMs = 0;

  for (const r of regs) {
    const ms = r.updatedAt instanceof Date ? r.updatedAt.getTime() : Date.parse(String(r.updatedAt));
    if (!Number.isNaN(ms) && ms > maxMs) maxMs = ms;
  }
  return maxMs > 0 ? new Date(maxMs).toISOString() : undefined;
}

function serializeHydratedTournament(
  row: SavedTournamentRowLike,
  regs: readonly SyncRegistrationRecord[],
): Tournament {
  const rawData = (row.data ?? {}) as Record<string, unknown>;
  const storedTeams = Array.isArray(rawData.teams) ? (rawData.teams as StoredTeamEntry[]) : [];
  const hydratedTeams = hydrateTournamentTeams(storedTeams, regs);
  const latestUpdatedAt = maxTimestampIso(rawData.updatedAt, regs);

  return {
    ...(rawData as unknown as Tournament),
    teams: hydratedTeams,
    ...(latestUpdatedAt ? { updatedAt: latestUpdatedAt } : {}),
    ...(row.shareToken ? { shareToken: row.shareToken } : {}),
    ...(row.shortCode ? { shortCode: row.shortCode } : {}),
  };
}

/**
 * Batch-hydrates SavedTournament rows by joining VERIFIED registrations from their
 * linked TournamentPage in a single query.
 */
export async function hydrateSavedTournaments(
  rows: readonly SavedTournamentRowLike[],
): Promise<Tournament[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);

  const pages = await prisma.tournamentPage.findMany({
    where: { savedTournamentId: { in: ids } },
    select: {
      savedTournamentId: true,
      registrations: {
        where: { status: "VERIFIED" },
        select: REG_SYNC_SELECT,
      },
    },
  });

  const regsByTournamentId = new Map<string, SyncRegistrationRecord[]>();
  for (const p of pages) {
    if (p.savedTournamentId) {
      regsByTournamentId.set(p.savedTournamentId, p.registrations);
    }
  }

  return rows.map((row) =>
    serializeHydratedTournament(row, regsByTournamentId.get(row.id) ?? []),
  );
}

export async function hydrateSingleSavedTournament(
  row: SavedTournamentRowLike,
): Promise<Tournament> {
  const [hydrated] = await hydrateSavedTournaments([row]);
  return hydrated;
}

/**
 * Updates lightweight slot links (`id`, `registrationId`, `group`, etc.) in
 * `SavedTournament.data.teams` when a registration's status changes, without duplicating
 * name/players/phone/logo. Returns the newly hydrated Tournament.
 */
export async function updateRegistrationStatusAndHydrate(params: {
  tournamentPageId: string;
  savedTournamentId: string;
  ownerUserId: string;
  targetReg: SyncRegistrationRecord;
}): Promise<{
  tournament: Tournament | null;
  teamSync: Omit<TeamSyncOutcome, "teams"> | null;
}> {
  const { tournamentPageId, savedTournamentId, ownerUserId, targetReg } = params;

  for (let attempt = 0; attempt < 4; attempt++) {
    const [saved, allRegs] = await Promise.all([
      prisma.savedTournament.findFirst({
        where: { id: savedTournamentId, userId: ownerUserId },
        select: {
          id: true,
          data: true,
          shareToken: true,
          shortCode: true,
          updatedAt: true,
        },
      }),
      prisma.tournamentRegistration.findMany({
        where: { tournamentId: tournamentPageId },
        select: REG_SYNC_SELECT,
      }),
    ]);

    if (!saved) return { tournament: null, teamSync: null };

    const rawData = (saved.data ?? {}) as Record<string, unknown>;
    const currentStoredTeams = Array.isArray(rawData.teams)
      ? (rawData.teams as StoredTeamEntry[])
      : [];

    const outcome = applyRegistrationStatusChangeToStoredTeams(
      currentStoredTeams,
      targetReg,
      allRegs,
    );
    const { teams: nextStoredTeams, ...teamSync } = outcome;

    const dehydrated = dehydrateTeamsForStorage(nextStoredTeams);
    const hasLegacyDuplication = JSON.stringify(currentStoredTeams) !== JSON.stringify(dehydrated);

    if (!outcome.changed && !hasLegacyDuplication) {
      return {
        tournament: serializeHydratedTournament(saved, allRegs),
        teamSync,
      };
    }

    const nextData: Record<string, unknown> = {
      ...rawData,
      teams: dehydrated,
      updatedAt: new Date().toISOString(),
    };

    const res = await prisma.savedTournament.updateMany({
      where: { id: saved.id, updatedAt: saved.updatedAt },
      data: { data: nextData as object },
    });

    if (res.count === 1) {
      return {
        tournament: serializeHydratedTournament({ ...saved, data: nextData }, allRegs),
        teamSync,
      };
    }
  }

  // Final fallback write after optimistic retries
  const [saved, allRegs] = await Promise.all([
    prisma.savedTournament.findFirst({
      where: { id: savedTournamentId, userId: ownerUserId },
      select: { id: true, data: true, shareToken: true, shortCode: true },
    }),
    prisma.tournamentRegistration.findMany({
      where: { tournamentId: tournamentPageId },
      select: REG_SYNC_SELECT,
    }),
  ]);
  if (!saved) return { tournament: null, teamSync: null };

  const rawData = (saved.data ?? {}) as Record<string, unknown>;
  const currentStoredTeams = Array.isArray(rawData.teams)
    ? (rawData.teams as StoredTeamEntry[])
    : [];
  const outcome = applyRegistrationStatusChangeToStoredTeams(
    currentStoredTeams,
    targetReg,
    allRegs,
  );
  const { teams: nextStoredTeams, ...teamSync } = outcome;
  const nextData: Record<string, unknown> = {
    ...rawData,
    teams: dehydrateTeamsForStorage(nextStoredTeams),
    updatedAt: new Date().toISOString(),
  };

  await prisma.savedTournament.update({
    where: { id: saved.id },
    data: { data: nextData as object },
  });

  return {
    tournament: serializeHydratedTournament({ ...saved, data: nextData }, allRegs),
    teamSync,
  };
}

/**
 * Applies any registration-backed team edits pushed from ScrimCalc (`Edit Teams`) directly
 * to the single-storage `TournamentRegistration` table, then returns dehydrated `StoredTeamEntry[]`
 * so `SavedTournament.data.teams` never duplicates registration fields.
 */
export async function applyTeamEditsToRegistrationsAndDehydrate(params: {
  savedTournamentId: string;
  mergedTeams: readonly Team[];
  incomingTeams: readonly Team[];
  storedHydratedTeams: readonly Team[];
  incomingUpdatedAt?: string;
}): Promise<{ storedTeams: StoredTeamEntry[]; hydratedTeams: Team[] }> {
  const {
    savedTournamentId,
    mergedTeams,
    incomingTeams,
    storedHydratedTeams,
    incomingUpdatedAt,
  } = params;

  const hasCandidates = mergedTeams.some(
    (t) => Boolean(t.registrationId) || normalizePhoneKey(t.phone) !== "",
  );
  if (!hasCandidates) {
    return {
      storedTeams: dehydrateTeamsForStorage(mergedTeams),
      hydratedTeams: [...mergedTeams],
    };
  }

  const page = await prisma.tournamentPage.findUnique({
    where: { savedTournamentId },
    select: { id: true },
  });
  if (!page) {
    return {
      storedTeams: dehydrateTeamsForStorage(mergedTeams),
      hydratedTeams: [...mergedTeams],
    };
  }

  const regIds = mergedTeams
    .map((t) => t.registrationId)
    .filter((id): id is string => Boolean(id));

  const regs = await prisma.tournamentRegistration.findMany({
    where: {
      tournamentId: page.id,
      OR: [
        { status: "VERIFIED" },
        ...(regIds.length > 0 ? [{ id: { in: regIds } }] : []),
      ],
    },
    select: REG_WITH_IDS_SELECT,
  });

  if (regs.length === 0) {
    return {
      storedTeams: dehydrateTeamsForStorage(mergedTeams),
      hydratedTeams: [...mergedTeams],
    };
  }

  const regById = new Map<string, SyncRegistrationWithIds>(regs.map((r) => [r.id, r]));
  const verifiedWinnerByPhone = pickLatestVerifiedByPhone(regs) as Map<
    string,
    SyncRegistrationWithIds
  >;
  const incomingById = new Map<string, Team>(incomingTeams.map((t) => [t.id, t]));
  const storedById = new Map<string, Team>(storedHydratedTeams.map((t) => [t.id, t]));
  const incomingTs = incomingUpdatedAt ? Date.parse(incomingUpdatedAt) : 0;

  const normalizedMerged: Team[] = [];

  for (const team of mergedTeams) {
    const incomingTeam = incomingById.get(team.id);
    const storedTeam = storedById.get(team.id);

    const targetReg = team.registrationId
      ? regById.get(team.registrationId)
      : (() => {
          const pk = normalizePhoneKey(team.phone);
          return pk ? verifiedWinnerByPhone.get(pk) : undefined;
        })();

    if (!targetReg) {
      normalizedMerged.push(team);
      continue;
    }

    const regTs =
      targetReg.updatedAt instanceof Date
        ? targetReg.updatedAt.getTime()
        : Date.parse(String(targetReg.updatedAt));
    const editedTs = incomingTeam?.editedAt ? Date.parse(incomingTeam.editedAt) : 0;

    const explicitlyEdited = editedTs > 0 && (!regTs || editedTs >= regTs);
    const implicitlyChanged =
      Boolean(incomingTeam) &&
      (!storedTeam || hasTeamSyncFieldsChanged(storedTeam, incomingTeam!)) &&
      (!incomingTs || !regTs || incomingTs >= regTs);

    if (explicitlyEdited || implicitlyChanged) {
      const updatePayload = buildRegistrationUpdateFromTeam(team, targetReg);
      if (updatePayload) {
        const updatedReg = await prisma.tournamentRegistration.update({
          where: { id: targetReg.id },
          data: {
            ...updatePayload,
            extraPlayers:
              updatePayload.extraPlayers.length > 0
                ? (updatePayload.extraPlayers as unknown as Prisma.InputJsonValue)
                : Prisma.DbNull,
          },
          select: REG_WITH_IDS_SELECT,
        });
        regById.set(updatedReg.id, updatedReg);
      }
    }

    normalizedMerged.push({
      ...team,
      registrationId: targetReg.id,
    });
  }

  const storedTeams = dehydrateTeamsForStorage(normalizedMerged);
  const allRegsNow = Array.from(regById.values());
  const hydratedTeams = hydrateTournamentTeams(storedTeams, allRegsNow);
  return { storedTeams, hydratedTeams };
}
