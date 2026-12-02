import { NextResponse } from "next/server";
import { auth } from "@/../auth";
import { prisma } from "@/lib/prisma";
import { formatPlanTierLabel, normalizePlanTier } from "@/lib/pricing";

/** POST /api/subscription/activate — user activates their pending plan */
export async function POST() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await prisma.user.findUnique({ where: { id: session.user.id } });
  if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });

  if (!user.pendingPlanDays || user.pendingPlanDays <= 0) {
    return NextResponse.json({ error: "No pending plan to activate" }, { status: 400 });
  }

  const days = user.pendingPlanDays;
  const nextTier = normalizePlanTier(user.pendingPlanTier);
  const now = new Date();

  // Only stack remaining duration when extending the same tier; switching tiers starts from now
  const canStackExisting =
    !!user.subscriptionEnd &&
    user.subscriptionEnd > now &&
    !user.isTrial &&
    normalizePlanTier(user.planTier) === nextTier;

  const currentEnd = canStackExisting ? user.subscriptionEnd! : now;
  const newEnd = new Date(currentEnd);
  newEnd.setDate(newEnd.getDate() + days);

  await prisma.user.update({
    where: { id: user.id },
    data: {
      subscriptionEnd: newEnd,
      planTier: nextTier,
      pendingPlanDays: null,
      pendingPlanTier: null,
      isTrial: false,
    },
  });

  return NextResponse.json({
    success: true,
    subscriptionEnd: newEnd.toISOString(),
    days,
    planTier: nextTier,
    message: `${days}-day ${formatPlanTierLabel(nextTier)} plan activated! Expires ${newEnd.toLocaleDateString("en-IN")}`,
  });
}
