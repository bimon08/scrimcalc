import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@root/auth";
import { Team } from "@/lib/types";
import { syncSavedTournamentWithRegistrations } from "@/lib/registrationTeamSync.server";

/** Get current user */
async function getUser() {
  const session = await auth();
  if (!session?.user?.id) return null;
  return { id: session.user.id };
}

function summarizeTeams(data: unknown) {
  const raw = (data ?? null) as { teams?: Team[] } | null;
  if (!Array.isArray(raw?.teams)) return [];
  return raw.teams.map((t) => ({
    id: t.id,
    name: t.name,
    phone: t.phone ?? null,
    out: Boolean(t.out),
    registrationId: t.registrationId ?? null,
  }));
}

// GET /api/tournament-registrations?tournamentId=<savedTournamentId>
// Returns registrations for a tournament page linked to the given savedTournamentId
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
      select: { data: true },
    }),
  ]);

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
    tournamentTeams: summarizeTeams(savedTournament?.data),
  });
}

// PATCH /api/tournament-registrations — update registration status & sync tournament team list
export async function PATCH(req: NextRequest) {
  const user = await getUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const { id, status } = await req.json();
  if (!id || !["VERIFIED", "REJECTED", "PENDING"].includes(status)) {
    return Response.json({ error: "id and valid status required" }, { status: 400 });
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

  const updated = await prisma.tournamentRegistration.update({
    where: { id },
    data: { status },
  });

  let tournament = null;
  let teamSync = null;
  if (reg.tournament.savedTournamentId) {
    const syncRes = await syncSavedTournamentWithRegistrations({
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

// POST /api/tournament-registrations — bulk sync verified registrations into tournament team list
export async function POST(req: NextRequest) {
  const user = await getUser();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const { tournamentId } = (await req.json()) as { tournamentId?: string };
  if (!tournamentId) return Response.json({ error: "tournamentId required" }, { status: 400 });

  const page = await prisma.tournamentPage.findUnique({
    where: { savedTournamentId: tournamentId },
    select: { id: true, userId: true, savedTournamentId: true },
  });
  if (!page) return Response.json({ error: "No registration page found" }, { status: 404 });
  if (page.userId !== user.id) return Response.json({ error: "Forbidden" }, { status: 403 });
  if (!page.savedTournamentId) return Response.json({ error: "No linked tournament" }, { status: 400 });

  const { tournament, teamSync } = await syncSavedTournamentWithRegistrations({
    tournamentPageId: page.id,
    savedTournamentId: page.savedTournamentId,
    ownerUserId: user.id,
  });

  return Response.json({ tournament, teamSync });
}
