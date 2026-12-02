import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { canUseAutoScanAccess } from "@/lib/pricing";

/** Verify whether the resolved userId (or collaborator's host) can invoke AI Auto Scan. */
export async function requireAutoScanAccess(userId: string): Promise<NextResponse | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      role: true,
      subscriptionEnd: true,
      planTier: true,
      isTrial: true,
    },
  });

  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const isAdmin = user.role === "ADMIN";
  const isActive = isAdmin || (user.subscriptionEnd ? user.subscriptionEnd.getTime() > Date.now() : false);
  const access = canUseAutoScanAccess({
    isAdmin,
    isActive,
    planTier: user.planTier,
    isTrial: user.isTrial,
  });

  if (access.allowed) return null;

  if (access.reason === "normal_tier_locked") {
    return NextResponse.json(
      {
        error: "Auto Scan requires the Auto Scan plan (₹75, 25% OFF). Your Normal plan supports Manual mode.",
        code: "AUTO_SCAN_PLAN_REQUIRED",
      },
      { status: 403 },
    );
  }

  return NextResponse.json(
    {
      error: "Subscription required. Choose Auto Scan (₹75) or Normal (₹50) to continue.",
      code: "SUBSCRIPTION_REQUIRED",
    },
    { status: 403 },
  );
}
