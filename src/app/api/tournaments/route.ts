import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";
import { Tournament, Team } from "@/lib/types";
import { resolveAuth } from "@/lib/resolveAuth";
import { uniqueSlug } from "@/lib/slugify";
import { normalizePhoneKey } from "@/lib/phone";
import { getOwnerTournamentPageDefaults } from "@/lib/ownerDefaults.server";
import {
  applyTeamEditsToRegistrationsAndDehydrate,
  hydrateSavedTournaments,
  hydrateSingleSavedTournament,
} from "@/lib/registrationTeamSync.server";

// GET /api/tournaments — fetch all tournaments for the current user (or collaborator)
export async function GET(req: Request) {
  const caller = await resolveAuth(req);
  if (!caller) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const rows = await prisma.savedTournament.findMany({
    where: { userId: caller.userId },
    orderBy: { updatedAt: "desc" },
  });

  const tournaments = await hydrateSavedTournaments(rows);
  // Also fetch the user's shared codes for imported tournaments
  const user = await prisma.user.findUnique({
    where: { id: caller.userId },
    select: { sharedCodes: true },
  });

  return NextResponse.json({
    tournaments,
    sharedCodes: user?.sharedCodes ?? [],
    isCollaborator: caller.isCollaborator,
  });
}

// PUT /api/tournaments — server-side team-level merge upsert (single-storage dehydrated links)
export async function PUT(req: Request) {
  const caller = await resolveAuth(req);
  if (!caller) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { tournaments, sharedCodes } = await req.json() as { tournaments: Tournament[]; sharedCodes?: string[] };
  if (!Array.isArray(tournaments)) return NextResponse.json({ error: "Invalid" }, { status: 400 });

  // Persist shared codes if provided
  if (Array.isArray(sharedCodes)) {
    await prisma.user.update({
      where: { id: caller.userId },
      data: { sharedCodes },
    });
  }

  const hydratedTeamsById = new Map<string, Team[]>();

  await Promise.all(
    tournaments.map(async (incoming) => {
      const stored = await prisma.savedTournament.findUnique({ where: { id: incoming.id } });
      const storedHydrated = stored ? await hydrateSingleSavedTournament(stored) : null;
      let mergedData: Tournament = incoming;

      if (storedHydrated) {
        const storedTs = storedHydrated.updatedAt ? Date.parse(storedHydrated.updatedAt) : 0;
        const incomingTs = incoming.updatedAt ? Date.parse(incoming.updatedAt) : 0;
        const storedIsNewer = storedTs > 0 && incomingTs > 0 && storedTs > incomingTs;

        // Team-level union: keep teams from both sides
        const incomingTeamMap = new Map<string, Team>((incoming.teams ?? []).map(t => [t.id, t]));
        const storedTeamMap   = new Map<string, Team>((storedHydrated.teams ?? []).map(t => [t.id, t]));
        const allTeamIds = new Set([...incomingTeamMap.keys(), ...storedTeamMap.keys()]);
        const mergedTeams: Team[] = [];
        allTeamIds.forEach(id => {
          const inc = incomingTeamMap.get(id);
          const sto = storedTeamMap.get(id);
          if (!inc) { mergedTeams.push(sto!); return; }
          if (!sto) { mergedTeams.push(inc); return; }
          const incEdited = Boolean(inc.editedAt);
          if (storedIsNewer && !incEdited) {
            mergedTeams.push({
              ...inc,
              ...sto,
              phone: sto.phone || inc.phone || undefined,
              players: (sto.players?.length ? sto.players : inc.players) ?? [],
              ...(sto.registrationId || inc.registrationId
                ? { registrationId: sto.registrationId ?? inc.registrationId }
                : {}),
            });
            return;
          }
          // Both exist — incoming wins, stored fills gaps (except explicitly edited logo removal)
          const mergedTeam: Team = {
            ...sto,
            ...inc,
            phone: inc.phone || sto.phone || undefined,
            players: (inc.players?.length ? inc.players : sto.players) ?? [],
            ...(inc.registrationId || sto.registrationId
              ? { registrationId: inc.registrationId ?? sto.registrationId }
              : {}),
          };
          if (incEdited) {
            if (inc.logo) mergedTeam.logo = inc.logo;
            else delete mergedTeam.logo;
          }
          mergedTeams.push(mergedTeam);
        });
        mergedData = storedIsNewer
          ? { ...incoming, ...storedHydrated, teams: mergedTeams }
          : { ...incoming, teams: mergedTeams };
      }

      const { storedTeams, hydratedTeams } = await applyTeamEditsToRegistrationsAndDehydrate({
        savedTournamentId: incoming.id,
        mergedTeams: mergedData.teams ?? [],
        incomingTeams: incoming.teams ?? [],
        storedHydratedTeams: storedHydrated?.teams ?? [],
        incomingUpdatedAt: incoming.updatedAt,
      });
      hydratedTeamsById.set(incoming.id, hydratedTeams);

      const dataToStore = {
        ...mergedData,
        teams: storedTeams,
      };

      return prisma.savedTournament.upsert({
        where: { id: incoming.id },
        update: {
          data: dataToStore as object,
          userId: caller.userId,
          entryFee: incoming.entryFee ?? 0,
          isActive: incoming.isActive ?? false,
        },
        create: {
          id: incoming.id,
          userId: caller.userId,
          data: dataToStore as object,
          entryFee: incoming.entryFee ?? 0,
          isActive: incoming.isActive ?? false,
        },
      });
    })
  );

  // Auto-create TournamentPage for any tournament that doesn't have one yet
  let ownerDefaults: Awaited<ReturnType<typeof getOwnerTournamentPageDefaults>> | null = null;
  for (const incoming of tournaments) {
    const existing = await prisma.tournamentPage.findUnique({
      where: { savedTournamentId: incoming.id },
      select: { id: true },
    });
    if (!existing) {
      try {
        if (!ownerDefaults) {
          ownerDefaults = await getOwnerTournamentPageDefaults(caller.userId);
        }
        const slug = await uniqueSlug(incoming.name || "tournament");
        await prisma.tournamentPage.create({
          data: {
            slug,
            name: incoming.name || "Untitled Tournament",
            userId: caller.userId,
            savedTournamentId: incoming.id,
            entryFeeAmount: incoming.entryFee ?? 0,
            entryFee: incoming.entryFee ? `₹${incoming.entryFee}` : null,
            themeColor: "#8b5cf6",
            particleStyle: "sparks",
            isActive: true,
            ...(ownerDefaults.fieldConfig ? { fieldConfig: ownerDefaults.fieldConfig } : {}),
            ...(ownerDefaults.qrImageUrl ? { qrImageUrl: ownerDefaults.qrImageUrl } : {}),
            ...(ownerDefaults.upiId ? { upiId: ownerDefaults.upiId } : {}),
          },
        });
      } catch { /* slug race condition or other — non-fatal */ }
    }
  }
  // Run auto-book logic for any active tournaments
  for (const incoming of tournaments) {
    if (!incoming.isActive) continue;

    const hydratedTeams = hydratedTeamsById.get(incoming.id) ?? incoming.teams ?? [];
    // Find all IN teams with phone numbers
    const activeTeams = hydratedTeams.filter(t => !t.out && t.phone);
    if (!activeTeams.length) continue;

    // Find matching wallets
    const wallets = await prisma.wallet.findMany({
      where: { userId: caller.userId, phone: { not: null } },
      select: { id: true, phone: true }
    });

    // Find existing bookings to avoid duplicates
    const existingBookings = await prisma.slotBooking.findMany({
      where: { tournamentId: incoming.id },
      select: { walletId: true }
    });
    const bookedIds = new Set(existingBookings.map(b => b.walletId));

    for (const team of activeTeams) {
      const phoneKey = normalizePhoneKey(team.phone);
      if (!phoneKey) continue;

      const wallet = wallets.find(w => normalizePhoneKey(w.phone) === phoneKey);
      if (!wallet || bookedIds.has(wallet.id)) continue;

      const roster = { teamName: team.name ?? "", players: team.players ?? [] };
      await prisma.slotBooking.create({
        data: {
          walletId: wallet.id,
          tournamentId: incoming.id,
          entryFee: incoming.entryFee ?? 0,
          status: "PENDING",
          bookedByAdmin: true,
          roster
        },
      }).catch(() => {});
      bookedIds.add(wallet.id);
    }
  }

  return NextResponse.json({ ok: true, count: tournaments.length });
}

// POST /api/tournaments — alias for PUT (needed because navigator.sendBeacon always sends POST)
export async function POST(req: Request) {
  return PUT(req);
}
