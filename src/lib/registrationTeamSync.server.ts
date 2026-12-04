import { prisma } from "@/lib/prisma";
import { Team, Tournament } from "@/lib/types";
import {
  SyncRegistrationRecord,
  TeamSyncOutcome,
  syncAllVerifiedRegistrationsToTeams,
  syncVerifiedRegistrationToTeams,
} from "./registrationTeamSync";

const REG_SYNC_SELECT = {
  id: true,
  teamName: true,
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

function serializeSavedTournament(
  rawData: Record<string, unknown>,
  shareToken: string | null,
  shortCode: string | null,
): Tournament {
  return {
    ...(rawData as unknown as Tournament),
    ...(shareToken ? { shareToken } : {}),
    ...(shortCode ? { shortCode } : {}),
  };
}

/**
 * Syncs verified registration state into the linked SavedTournament's `data.teams`.
 * Uses optimistic concurrency on `updatedAt` so rapid concurrent accepts never drop teams.
 */
export async function syncSavedTournamentWithRegistrations(params: {
  tournamentPageId: string;
  savedTournamentId: string;
  ownerUserId: string;
  targetReg?: SyncRegistrationRecord;
  previousPhone?: string | null;
}): Promise<{
  tournament: Tournament | null;
  teamSync: Omit<TeamSyncOutcome, "teams"> | null;
}> {
  const { tournamentPageId, savedTournamentId, ownerUserId, targetReg, previousPhone } = params;

  for (let attempt = 0; attempt < 4; attempt++) {
    const [saved, verifiedRegs] = await Promise.all([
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
        where: { tournamentId: tournamentPageId, status: "VERIFIED" },
        select: REG_SYNC_SELECT,
      }),
    ]);

    if (!saved) return { tournament: null, teamSync: null };

    const rawData = (saved.data ?? {}) as Record<string, unknown>;
    const currentTeams = Array.isArray(rawData.teams) ? (rawData.teams as Team[]) : [];

    const outcome = targetReg
      ? syncVerifiedRegistrationToTeams(currentTeams, targetReg, verifiedRegs, { previousPhone })
      : syncAllVerifiedRegistrationsToTeams(currentTeams, verifiedRegs);

    const { teams: nextTeams, ...teamSync } = outcome;

    if (!outcome.changed) {
      return {
        tournament: serializeSavedTournament(rawData, saved.shareToken, saved.shortCode),
        teamSync,
      };
    }

    const nextData: Record<string, unknown> = {
      ...rawData,
      teams: nextTeams,
      updatedAt: new Date().toISOString(),
    };

    const res = await prisma.savedTournament.updateMany({
      where: { id: saved.id, updatedAt: saved.updatedAt },
      data: { data: nextData as object },
    });

    if (res.count === 1) {
      return {
        tournament: serializeSavedTournament(nextData, saved.shareToken, saved.shortCode),
        teamSync,
      };
    }
  }

  // Final fallback write after optimistic retries
  const [saved, verifiedRegs] = await Promise.all([
    prisma.savedTournament.findFirst({
      where: { id: savedTournamentId, userId: ownerUserId },
      select: { id: true, data: true, shareToken: true, shortCode: true },
    }),
    prisma.tournamentRegistration.findMany({
      where: { tournamentId: tournamentPageId, status: "VERIFIED" },
      select: REG_SYNC_SELECT,
    }),
  ]);
  if (!saved) return { tournament: null, teamSync: null };

  const rawData = (saved.data ?? {}) as Record<string, unknown>;
  const currentTeams = Array.isArray(rawData.teams) ? (rawData.teams as Team[]) : [];
  const outcome = targetReg
    ? syncVerifiedRegistrationToTeams(currentTeams, targetReg, verifiedRegs, { previousPhone })
    : syncAllVerifiedRegistrationsToTeams(currentTeams, verifiedRegs);
  const { teams: nextTeams, ...teamSync } = outcome;

  if (!outcome.changed) {
    return {
      tournament: serializeSavedTournament(rawData, saved.shareToken, saved.shortCode),
      teamSync,
    };
  }

  const nextData: Record<string, unknown> = {
    ...rawData,
    teams: nextTeams,
    updatedAt: new Date().toISOString(),
  };

  await prisma.savedTournament.update({
    where: { id: saved.id },
    data: { data: nextData as object },
  });

  return {
    tournament: serializeSavedTournament(nextData, saved.shareToken, saved.shortCode),
    teamSync,
  };
}
