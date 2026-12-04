import { auth } from "@root/auth";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { normalizeFieldConfig } from "@/lib/registrationValidation";

/**
 * GET /api/profile/defaults
 * Returns the logged-in user's default registration FieldConfig plus count of
 * currently active (open) registration pages owned by the user.
 */
export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [user, openTournamentCount] = await Promise.all([
    prisma.user.findUnique({
      where: { id: session.user.id },
      select: { defaultFieldConfig: true },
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
    openTournamentCount,
  });
}

/**
 * PUT /api/profile/defaults
 * Saves default registration field settings on the user's account and, when
 * `applyToOpen: true`, updates all currently active registration pages too.
 */
export async function PUT(req: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: { fieldConfig?: unknown; applyToOpen?: unknown };
  try {
    body = (await req.json()) as { fieldConfig?: unknown; applyToOpen?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!body.fieldConfig || typeof body.fieldConfig !== "object" || Array.isArray(body.fieldConfig)) {
    return NextResponse.json({ error: "fieldConfig object is required" }, { status: 400 });
  }

  const normalized = normalizeFieldConfig(body.fieldConfig as Record<string, string>);
  const applyToOpen = body.applyToOpen === true;

  await prisma.user.update({
    where: { id: session.user.id },
    data: {
      defaultFieldConfig: normalized as unknown as Prisma.InputJsonValue,
    },
  });

  let updatedOpenCount = 0;
  let openTournamentCount = 0;

  if (applyToOpen) {
    const res = await prisma.tournamentPage.updateMany({
      where: { userId: session.user.id, isActive: true },
      data: {
        fieldConfig: normalized as unknown as Prisma.InputJsonValue,
      },
    });
    updatedOpenCount = res.count;
    openTournamentCount = res.count;
  } else {
    openTournamentCount = await prisma.tournamentPage.count({
      where: { userId: session.user.id, isActive: true },
    });
  }

  return NextResponse.json({
    defaultFieldConfig: normalized,
    updatedOpenCount,
    openTournamentCount,
  });
}
