import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@root/auth";
import { Team } from "@/lib/types";
import {
  hydrateSingleSavedTournament,
  updateRegistrationStatusAndHydrate,
} from "@/lib/registrationTeamSync.server";

/** Get current user */
async function getUser() {
  const session = await auth();
  if (!session?.user?.id) return null;
  return { id: session.user.id };
}

function summarizeTeams(teams: readonly Team[]) {
  return teams.map((t) => ({
    id: t.id,
    name: t.name,
    phone: t.phone ?? null,
    out: Boolean(t.out),
    registrationId: t.registrationId ?? null,
  }));
}

// GET /api/tournament-registrations?tournamentId=<savedTournamentId>
// Returns registrations + hydrated tournament for a tournament page linked to savedTournamentId
export async function GET(req: NextRequest) {
  const user = await getUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const tournamentId = req.nextUrl.searchParams.get("tournamentId");
  if (!tournamentId) return Response.json({ error: "tournamentId required" }, { status: 400 });

  // Find the tournament page linked to this saved tournament
  const page = await prisma.tournamentPage.findUnique({
    where: { savedTournamentId: tournamentId },
    select: { id: true, userId: true, name: true, slug: true },
  });
  if (!page) return Response.json({ error: "No registration page found" }, { status: 404 });
  if (page.userId !== user.id) return Response.json({ error: "Forbidden" }, { status: 403 });

  const [registrations, savedTournament] = await Promise.all([
    prisma.tournamentRegistration.findMany({
      where: { tournamentId: page.id },
      orderBy: { createdAt: "desc" },
    }),
    prisma.savedTournament.findFirst({
      where: { id: tournamentId, userId: user.id },
      select: { id: true, data: true, shareToken: true, shortCode: true },
    }),
  ]);

  const hydratedTournament = savedTournament
    ? await hydrateSingleSavedTournament(savedTournament)
    : null;

  const counts = {
    total: registrations.length,
    pending: registrations.filter(r => r.status === "PENDING").length,
    verified: registrations.filter(r => r.status === "VERIFIED").length,
    rejected: registrations.filter(r => r.status === "REJECTED").length,
  };

  return Response.json({
    registrations,
    counts,
    page: { name: page.name, slug: page.slug },
    tournament: hydratedTournament,
    tournamentTeams: summarizeTeams(hydratedTournament?.teams ?? []),
  });
}

// PATCH /api/tournament-registrations — update registration status or logo & return hydrated tournament
export async function PATCH(req: NextRequest) {
  const user = await getUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await req.json()) as {
    id?: string;
    status?: string;
    teamLogoUrl?: string | null;
  };
  const id = typeof body.id === "string" ? body.id.trim() : "";
  const hasStatus = body.status !== undefined;
  const hasLogoUpdate = body.teamLogoUrl !== undefined;

  if (!id || (!hasStatus && !hasLogoUpdate)) {
    return Response.json({ error: "id and status or teamLogoUrl required" }, { status: 400 });
  }
  if (hasStatus && !["VERIFIED", "REJECTED", "PENDING"].includes(body.status!)) {
    return Response.json({ error: "Valid status required" }, { status: 400 });
  }

  // Verify ownership through the tournament page
  const reg = await prisma.tournamentRegistration.findUnique({
    where: { id },
    select: {
      tournament: { select: { id: true, userId: true, savedTournamentId: true } },
    },
  });
  if (!reg) return Response.json({ error: "Not found" }, { status: 404 });
  if (reg.tournament.userId !== user.id) return Response.json({ error: "Forbidden" }, { status: 403 });

  const updateData: { status?: string; teamLogoUrl?: string | null } = {};
  if (hasStatus) updateData.status = body.status;
  if (hasLogoUpdate) {
    updateData.teamLogoUrl =
      typeof body.teamLogoUrl === "string" && body.teamLogoUrl.trim()
        ? body.teamLogoUrl.trim()
        : null;
  }

  const updated = await prisma.tournamentRegistration.update({
    where: { id },
    data: updateData,
  });

  let tournament = null;
  let teamSync = null;
  if (reg.tournament.savedTournamentId) {
    const syncRes = await updateRegistrationStatusAndHydrate({
      tournamentPageId: reg.tournament.id,
      savedTournamentId: reg.tournament.savedTournamentId,
      ownerUserId: user.id,
      targetReg: updated,
    });
    tournament = syncRes.tournament;
    teamSync = syncRes.teamSync;
  }

  return Response.json({ registration: updated, tournament, teamSync });
}
