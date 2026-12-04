import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";
import { normalizePhoneKey } from "@/lib/phone";
import { hydrateSavedTournaments } from "@/lib/registrationTeamSync.server";

// GET /api/pay/[token]/tournaments
// Returns all ACTIVE tournaments belonging to the wallet owner.
// Also auto-creates bookings for any active tournament where this wallet's
// phone matches a team leader (catches cases the PUT /api/tournaments missed).
export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  const wallet = await prisma.wallet.findUnique({
    where: { shareToken: token },
    include: {
      bookings: { select: { tournamentId: true, status: true, bookedByAdmin: true, roster: true } },
      user: {
        include: {
          savedTournaments: {
            where: { isActive: true },
            select: { id: true, data: true, entryFee: true },
          },
        },
      },
    },
  });

  if (!wallet) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const bookedIds = new Set(wallet.bookings.map((b) => b.tournamentId));
  const walletNorm = normalizePhoneKey(wallet.phone);
  const hydratedTournaments = await hydrateSavedTournaments(wallet.user.savedTournaments);
  const feeById = new Map(wallet.user.savedTournaments.map((t) => [t.id, t.entryFee]));

  // Auto-create bookings for teams that are IN (not out) and match this wallet's phone
  if (walletNorm) {
    for (const t of hydratedTournaments) {
      if (bookedIds.has(t.id)) continue;
      const matchingTeam = (t.teams ?? []).find(
        (team) => !team.out && team.phone && normalizePhoneKey(team.phone) === walletNorm
      );
      if (!matchingTeam) continue;
      const roster = { teamName: matchingTeam.name ?? "", players: matchingTeam.players ?? [] };
      await prisma.slotBooking.create({
        data: {
          walletId: wallet.id,
          tournamentId: t.id,
          entryFee: feeById.get(t.id) ?? 0,
          status: "PENDING",
          bookedByAdmin: true,
          roster,
        },
      }).catch(() => {});
      bookedIds.add(t.id);
    }
  }


  // Re-fetch bookings after potential auto-create
  const freshBookings = await prisma.slotBooking.findMany({
    where: { walletId: wallet.id },
    select: { id: true, tournamentId: true, status: true, bookedByAdmin: true, roster: true },
  });
  const bookedMap = new Map(freshBookings.map((b) => [b.tournamentId, b]));

  const tournaments = wallet.user.savedTournaments.map((t) => {
    const data = t.data as { name?: string };
    const booking = bookedMap.get(t.id) ?? null;
    return {
      id: t.id,
      name: data.name ?? "Tournament",
      entryFee: t.entryFee,
      bookingStatus: booking?.status ?? null,
      bookingId: booking?.id ?? null,
      bookedByAdmin: booking?.bookedByAdmin ?? false,
      roster: booking?.roster ?? null,
    };
  });

  return NextResponse.json({ tournaments });
}
