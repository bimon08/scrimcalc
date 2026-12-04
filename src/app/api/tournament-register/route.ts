import { randomBytes } from "node:crypto";
import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  isFieldRequired,
  normalizeFieldConfig,
  sanitizeExtraPlayers,
  SavedRegistrationSummary,
  validateRegistrationFields,
} from "@/lib/registrationValidation";
import { syncSavedTournamentWithRegistrations } from "@/lib/registrationTeamSync.server";

type RegistrationRecord = {
  id: string;
  status: string;
  editToken: string | null;
  state: string | null;
  teamName: string;
  teamLogoUrl: string | null;
  iglName: string;
  iglId: string | null;
  whatsapp: string | null;
  email: string | null;
  player2Ign: string | null;
  player2Id: string | null;
  player3Ign: string | null;
  player3Id: string | null;
  player4Ign: string | null;
  player4Id: string | null;
  extraPlayers: unknown;
  utrNumber: string | null;
  paymentProofUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
};

function serializeRegistration(
  reg: RegistrationRecord,
  canEdit: boolean,
): SavedRegistrationSummary {
  return {
    id: reg.id,
    status: reg.status,
    editToken: reg.editToken ?? "",
    canEdit,
    state: reg.state,
    teamName: reg.teamName,
    teamLogoUrl: reg.teamLogoUrl,
    iglName: reg.iglName,
    iglId: reg.iglId,
    whatsapp: reg.whatsapp,
    email: reg.email,
    player2Ign: reg.player2Ign,
    player2Id: reg.player2Id,
    player3Ign: reg.player3Ign,
    player3Id: reg.player3Id,
    player4Ign: reg.player4Ign,
    player4Id: reg.player4Id,
    extraPlayers: sanitizeExtraPlayers(reg.extraPlayers),
    utrNumber: reg.utrNumber,
    paymentProofUrl: reg.paymentProofUrl,
    createdAt: reg.createdAt.toISOString(),
    updatedAt: reg.updatedAt.toISOString(),
  };
}

function buildRosterData(body: Record<string, unknown>) {
  const cleanOpt = (v: unknown) =>
    typeof v === "string" && v.trim() ? v.trim() : null;
  const cleanedExtra = sanitizeExtraPlayers(body.extraPlayers);

  return {
    state: cleanOpt(body.state),
    teamName: typeof body.teamName === "string" ? body.teamName.trim() : "",
    iglName: typeof body.iglName === "string" ? body.iglName.trim() : "",
    iglId: cleanOpt(body.iglId),
    whatsapp: cleanOpt(body.whatsapp),
    email: cleanOpt(body.email),
    player2Ign: cleanOpt(body.player2Ign),
    player2Id: cleanOpt(body.player2Id),
    player3Ign: cleanOpt(body.player3Ign),
    player3Id: cleanOpt(body.player3Id),
    player4Ign: cleanOpt(body.player4Ign),
    player4Id: cleanOpt(body.player4Id),
    extraPlayers:
      cleanedExtra.length > 0
        ? (cleanedExtra as unknown as Prisma.InputJsonValue)
        : Prisma.DbNull,
  };
}

// GET — fetch an existing registration by its private editToken + tournament slug
export async function GET(req: NextRequest) {
  try {
    const slug = req.nextUrl.searchParams.get("slug")?.trim() ?? "";
    const editToken = req.nextUrl.searchParams.get("editToken")?.trim() ?? "";
    if (!slug || !editToken) {
      return Response.json(
        { error: "slug and editToken are required" },
        { status: 400 },
      );
    }

    const reg = await prisma.tournamentRegistration.findFirst({
      where: {
        editToken,
        tournament: { slug },
      },
      include: {
        tournament: { select: { isActive: true } },
      },
    });

    if (!reg) {
      return Response.json({ error: "Registration not found" }, { status: 404 });
    }

    return Response.json({
      registration: serializeRegistration(reg, reg.tournament.isActive),
    });
  } catch (err) {
    console.error("Registration lookup error:", err);
    return Response.json({ error: "Internal server error" }, { status: 500 });
  }
}

// POST — submit a new registration (public, returns private editToken)
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const tournamentSlug =
      typeof body.tournamentSlug === "string" ? body.tournamentSlug.trim() : "";

    if (!tournamentSlug) {
      return Response.json(
        { error: "Missing tournamentSlug" },
        { status: 400 },
      );
    }

    const tournament = await prisma.tournamentPage.findUnique({
      where: { slug: tournamentSlug },
      select: { id: true, isActive: true, fieldConfig: true },
    });
    if (!tournament) {
      return Response.json({ error: "Tournament not found" }, { status: 404 });
    }
    if (!tournament.isActive) {
      return Response.json({ error: "Registration is closed" }, { status: 400 });
    }

    const fc = normalizeFieldConfig(
      tournament.fieldConfig as Record<string, string> | null,
    );
    const check = validateRegistrationFields(body, fc, "create");
    if (!check.ok) {
      return Response.json(
        { error: check.error || "Invalid registration data" },
        { status: 400 },
      );
    }

    const rosterData = buildRosterData(body);
    const editToken = randomBytes(24).toString("hex");
    const teamLogoUrl =
      typeof body.teamLogoUrl === "string" && body.teamLogoUrl.trim()
        ? body.teamLogoUrl.trim()
        : null;
    const utrNumber =
      typeof body.utrNumber === "string" && body.utrNumber.trim()
        ? body.utrNumber.trim()
        : null;
    const paymentProofUrl =
      typeof body.paymentProofUrl === "string" && body.paymentProofUrl.trim()
        ? body.paymentProofUrl.trim()
        : null;

    const registration = await prisma.tournamentRegistration.create({
      data: {
        tournamentId: tournament.id,
        ...rosterData,
        teamLogoUrl,
        utrNumber,
        paymentProofUrl,
        editToken,
      },
    });

    return Response.json(
      { registration: serializeRegistration(registration, true) },
      { status: 201 },
    );
  } catch (err) {
    console.error("Registration error:", err);
    return Response.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PATCH — update an existing team's roster while registration remains open
export async function PATCH(req: NextRequest) {
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const tournamentSlug =
      typeof body.tournamentSlug === "string" ? body.tournamentSlug.trim() : "";
    const editToken =
      typeof body.editToken === "string" ? body.editToken.trim() : "";

    if (!tournamentSlug || !editToken) {
      return Response.json(
        { error: "Missing tournamentSlug or editToken" },
        { status: 400 },
      );
    }

    const existing = await prisma.tournamentRegistration.findFirst({
      where: {
        editToken,
        tournament: { slug: tournamentSlug },
      },
      include: {
        tournament: {
          select: {
            id: true,
            isActive: true,
            fieldConfig: true,
            userId: true,
            savedTournamentId: true,
          },
        },
      },
    });

    if (!existing) {
      return Response.json({ error: "Registration not found" }, { status: 404 });
    }
    if (!existing.tournament.isActive) {
      return Response.json(
        { error: "Registration is closed — roster editing is locked" },
        { status: 403 },
      );
    }

    const isResubmit = existing.status === "REJECTED";
    const fc = normalizeFieldConfig(
      existing.tournament.fieldConfig as Record<string, string> | null,
    );
    const check = validateRegistrationFields(
      body,
      fc,
      isResubmit ? "create" : "edit",
    );
    if (!check.ok) {
      return Response.json(
        { error: check.error || "Invalid roster update" },
        { status: 400 },
      );
    }

    const rosterData = buildRosterData(body);
    let nextLogoUrl = existing.teamLogoUrl;
    if (body.teamLogoUrl === null) {
      nextLogoUrl = null;
    } else if (typeof body.teamLogoUrl === "string") {
      nextLogoUrl = body.teamLogoUrl.trim() || null;
    }

    let nextUtrNumber = existing.utrNumber;
    let nextPaymentProofUrl = existing.paymentProofUrl;
    if (isResubmit) {
      if (body.utrNumber === null) {
        nextUtrNumber = null;
      } else if (typeof body.utrNumber === "string") {
        nextUtrNumber = body.utrNumber.trim() || null;
      }
      if (body.paymentProofUrl === null) {
        nextPaymentProofUrl = null;
      } else if (typeof body.paymentProofUrl === "string") {
        nextPaymentProofUrl = body.paymentProofUrl.trim() || null;
      }
      if (isFieldRequired(fc, "paymentProof") && !nextPaymentProofUrl) {
        return Response.json(
          { error: "Payment screenshot is required" },
          { status: 400 },
        );
      }
    }

    const updated = await prisma.tournamentRegistration.update({
      where: { id: existing.id },
      data: {
        ...rosterData,
        teamLogoUrl: nextLogoUrl,
        ...(isResubmit
          ? {
              utrNumber: nextUtrNumber,
              paymentProofUrl: nextPaymentProofUrl,
              status: "PENDING",
              createdAt: new Date(),
            }
          : {}),
      },
    });

    if (
      updated.status === "VERIFIED" &&
      existing.tournament.savedTournamentId &&
      existing.tournament.userId
    ) {
      try {
        await syncSavedTournamentWithRegistrations({
          tournamentPageId: existing.tournament.id,
          savedTournamentId: existing.tournament.savedTournamentId,
          ownerUserId: existing.tournament.userId,
          targetReg: updated,
          previousPhone: existing.whatsapp,
        });
      } catch (syncErr) {
        console.error("Verified roster sync error:", syncErr);
      }
    }

    return Response.json({
      registration: serializeRegistration(updated, existing.tournament.isActive),
    });
  } catch (err) {
    console.error("Roster update error:", err);
    return Response.json({ error: "Internal server error" }, { status: 500 });
  }
}
