import { randomBytes } from "node:crypto";
import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { sendRegistrationPush } from "@/lib/webPush";
import {
  isFieldRequired,
  normalizeFieldConfig,
  sanitizeExtraPlayers,
  sanitizeTeamTag,
  SavedRegistrationSummary,
  validateRegistrationFields,
} from "@/lib/registrationValidation";

type RegistrationRecord = {
  id: string;
  status: string;
  editToken: string | null;
  state: string | null;
  teamName: string;
  teamTag: string | null;
  teamLogoUrl: string | null;
  iglName: string;
  iglId: string | null;
  iglBasicInfoUrl: string | null;
  whatsapp: string | null;
  email: string | null;
  player2Ign: string | null;
  player2Id: string | null;
  player2BasicInfoUrl: string | null;
  player3Ign: string | null;
  player3Id: string | null;
  player3BasicInfoUrl: string | null;
  player4Ign: string | null;
  player4Id: string | null;
  player4BasicInfoUrl: string | null;
  extraPlayers: unknown;
  utrNumber: string | null;
  paymentProofUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
};

function cleanOptUrl(raw: unknown): string | null {
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
}

function resolveUpdatedUrl(incoming: unknown, existing: string | null): string | null {
  if (incoming === null) return null;
  if (typeof incoming === "string") return incoming.trim() || null;
  return existing;
}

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
    teamTag: reg.teamTag,
    teamLogoUrl: reg.teamLogoUrl,
    iglName: reg.iglName,
    iglId: reg.iglId,
    iglBasicInfoUrl: reg.iglBasicInfoUrl,
    whatsapp: reg.whatsapp,
    email: reg.email,
    player2Ign: reg.player2Ign,
    player2Id: reg.player2Id,
    player2BasicInfoUrl: reg.player2BasicInfoUrl,
    player3Ign: reg.player3Ign,
    player3Id: reg.player3Id,
    player3BasicInfoUrl: reg.player3BasicInfoUrl,
    player4Ign: reg.player4Ign,
    player4Id: reg.player4Id,
    player4BasicInfoUrl: reg.player4BasicInfoUrl,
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
    const teamTag = sanitizeTeamTag(body.teamTag) || null;
    const teamLogoUrl = cleanOptUrl(body.teamLogoUrl);
    const iglBasicInfoUrl = cleanOptUrl(body.iglBasicInfoUrl);
    const player2BasicInfoUrl = cleanOptUrl(body.player2BasicInfoUrl);
    const player3BasicInfoUrl = cleanOptUrl(body.player3BasicInfoUrl);
    const player4BasicInfoUrl = cleanOptUrl(body.player4BasicInfoUrl);
    const utrNumber = cleanOptUrl(body.utrNumber);
    const paymentProofUrl = cleanOptUrl(body.paymentProofUrl);

    const registration = await prisma.tournamentRegistration.create({
      data: {
        tournamentId: tournament.id,
        ...rosterData,
        teamTag,
        teamLogoUrl,
        iglBasicInfoUrl,
        player2BasicInfoUrl,
        player3BasicInfoUrl,
        player4BasicInfoUrl,
        utrNumber,
        paymentProofUrl,
        editToken,
      },
    });

    await sendRegistrationPush(tournament.id, registration.teamName).catch((err) => {
      console.error("Push notification error:", err);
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
    const effectiveTeamTag =
      body.teamTag === undefined
        ? existing.teamTag
        : sanitizeTeamTag(body.teamTag) || null;
    const effectiveLogoUrlForCheck = resolveUpdatedUrl(body.teamLogoUrl, existing.teamLogoUrl);
    const nextIglBasicInfoUrl = resolveUpdatedUrl(body.iglBasicInfoUrl, existing.iglBasicInfoUrl);
    const nextPlayer2BasicInfoUrl = resolveUpdatedUrl(
      body.player2BasicInfoUrl,
      existing.player2BasicInfoUrl,
    );
    const nextPlayer3BasicInfoUrl = resolveUpdatedUrl(
      body.player3BasicInfoUrl,
      existing.player3BasicInfoUrl,
    );
    const nextPlayer4BasicInfoUrl = resolveUpdatedUrl(
      body.player4BasicInfoUrl,
      existing.player4BasicInfoUrl,
    );
    const check = validateRegistrationFields(
      {
        ...body,
        teamTag: effectiveTeamTag,
        teamLogoUrl: effectiveLogoUrlForCheck,
        iglBasicInfoUrl: nextIglBasicInfoUrl,
        player2BasicInfoUrl: nextPlayer2BasicInfoUrl,
        player3BasicInfoUrl: nextPlayer3BasicInfoUrl,
        player4BasicInfoUrl: nextPlayer4BasicInfoUrl,
      },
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
    const nextLogoUrl = effectiveLogoUrlForCheck;

    let nextUtrNumber = existing.utrNumber;
    let nextPaymentProofUrl = existing.paymentProofUrl;
    if (isResubmit) {
      nextUtrNumber = resolveUpdatedUrl(body.utrNumber, existing.utrNumber);
      nextPaymentProofUrl = resolveUpdatedUrl(body.paymentProofUrl, existing.paymentProofUrl);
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
        teamTag: effectiveTeamTag,
        teamLogoUrl: nextLogoUrl,
        iglBasicInfoUrl: nextIglBasicInfoUrl,
        player2BasicInfoUrl: nextPlayer2BasicInfoUrl,
        player3BasicInfoUrl: nextPlayer3BasicInfoUrl,
        player4BasicInfoUrl: nextPlayer4BasicInfoUrl,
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

    return Response.json({
      registration: serializeRegistration(updated, existing.tournament.isActive),
    });
  } catch (err) {
    console.error("Roster update error:", err);
    return Response.json({ error: "Internal server error" }, { status: 500 });
  }
}
