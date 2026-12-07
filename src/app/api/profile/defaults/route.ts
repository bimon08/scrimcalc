import { auth } from "@root/auth";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { cleanOptionalText } from "@/lib/ownerDefaults.server";
import { normalizeFieldConfig } from "@/lib/registrationValidation";

/**
 * GET /api/profile/defaults
 * Returns the logged-in user's default registration FieldConfig, payment QR/UPI defaults,
 * and count of currently active (open) registration pages owned by the user.
 */
export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [user, openTournamentCount] = await Promise.all([
    prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        defaultFieldConfig: true,
        defaultQrImageUrl: true,
        defaultUpiId: true,
      },
    }),
    prisma.tournamentPage.count({
      where: { userId: session.user.id, isActive: true },
    }),
  ]);

  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  return NextResponse.json({
    defaultFieldConfig: normalizeFieldConfig(
      user.defaultFieldConfig as Record<string, string> | null,
    ),
    defaultQrImageUrl: cleanOptionalText(user.defaultQrImageUrl),
    defaultUpiId: cleanOptionalText(user.defaultUpiId),
    openTournamentCount,
  });
}

/**
 * PUT /api/profile/defaults
 * Saves default registration field settings and/or default payment QR / UPI ID on
 * the user's account and, when `applyToOpen: true`, updates active registration pages too.
 */
export async function PUT(req: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: {
    fieldConfig?: unknown;
    qrImageUrl?: unknown;
    upiId?: unknown;
    applyToOpen?: unknown;
  };
  try {
    body = (await req.json()) as {
      fieldConfig?: unknown;
      qrImageUrl?: unknown;
      upiId?: unknown;
      applyToOpen?: unknown;
    };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const hasFieldConfig = body.fieldConfig !== undefined;
  const hasQr = body.qrImageUrl !== undefined;
  const hasUpi = body.upiId !== undefined;

  if (!hasFieldConfig && !hasQr && !hasUpi) {
    return NextResponse.json(
      { error: "Provide at least one default setting to update" },
      { status: 400 },
    );
  }

  if (
    hasFieldConfig &&
    (!body.fieldConfig || typeof body.fieldConfig !== "object" || Array.isArray(body.fieldConfig))
  ) {
    return NextResponse.json({ error: "fieldConfig object is required" }, { status: 400 });
  }

  if (hasQr && body.qrImageUrl !== null && typeof body.qrImageUrl !== "string") {
    return NextResponse.json({ error: "qrImageUrl must be a string or null" }, { status: 400 });
  }

  if (hasUpi && body.upiId !== null && typeof body.upiId !== "string") {
    return NextResponse.json({ error: "upiId must be a string or null" }, { status: 400 });
  }

  const userUpdateData: Prisma.UserUpdateInput = {};
  const pageUpdateData: Prisma.TournamentPageUpdateManyMutationInput = {};

  if (hasFieldConfig) {
    const normalized = normalizeFieldConfig(body.fieldConfig as Record<string, string>);
    userUpdateData.defaultFieldConfig = normalized as unknown as Prisma.InputJsonValue;
    pageUpdateData.fieldConfig = normalized as unknown as Prisma.InputJsonValue;
  }

  if (hasQr) {
    const cleanQr = cleanOptionalText(body.qrImageUrl);
    userUpdateData.defaultQrImageUrl = cleanQr;
    pageUpdateData.qrImageUrl = cleanQr;
  }

  if (hasUpi) {
    const cleanUpi = cleanOptionalText(body.upiId);
    userUpdateData.defaultUpiId = cleanUpi;
    pageUpdateData.upiId = cleanUpi;
  }

  const applyToOpen = body.applyToOpen === true;

  const updatedUser = await prisma.user.update({
    where: { id: session.user.id },
    data: userUpdateData,
    select: {
      defaultFieldConfig: true,
      defaultQrImageUrl: true,
      defaultUpiId: true,
    },
  });

  let updatedOpenCount = 0;
  let openTournamentCount = 0;

  if (applyToOpen) {
    const res = await prisma.tournamentPage.updateMany({
      where: { userId: session.user.id, isActive: true },
      data: pageUpdateData,
    });
    updatedOpenCount = res.count;
    openTournamentCount = res.count;
  } else {
    openTournamentCount = await prisma.tournamentPage.count({
      where: { userId: session.user.id, isActive: true },
    });
  }

  return NextResponse.json({
    defaultFieldConfig: normalizeFieldConfig(
      updatedUser.defaultFieldConfig as Record<string, string> | null,
    ),
    defaultQrImageUrl: cleanOptionalText(updatedUser.defaultQrImageUrl),
    defaultUpiId: cleanOptionalText(updatedUser.defaultUpiId),
    updatedOpenCount,
    openTournamentCount,
  });
}
