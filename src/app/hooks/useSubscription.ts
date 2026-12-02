"use client";
import { useSession } from "next-auth/react";
import { useCallback, useEffect, useState } from "react";
import {
  AUTO_SCAN_STRICT_AT,
  canUseAutoScanAccess,
  normalizePlanTier,
  type EffectivePlanTier,
  type PaidPlanTier,
} from "@/lib/pricing";

export interface SubscriptionInfo {
  /** Whether the user's trial/subscription is still active */
  isActive: boolean;
  /** Whether the user is admin (always active) */
  isAdmin: boolean;
  /** Whether the user is signed in */
  isLoggedIn: boolean;
  /** Days remaining (whole days, 0 when <24h left) */
  daysLeft: number | null;
  /** Hours remaining (only meaningful when daysLeft === 0 and still active) */
  hoursLeft: number | null;
  /** Whether the user is on a free trial */
  isTrial: boolean;
  /** Active subscription plan tier ("NORMAL" or "AUTO") */
  planTier: PaidPlanTier;
  /** Overall effective access level ("FREE" | "NORMAL" | "AUTO" | "ADMIN") */
  effectiveTier: EffectivePlanTier;
  /** Whether user can run AI Auto Scan right now (includes 2026 grace access for Normal plan) */
  canAutoScan: boolean;
  /** True when user is on Normal plan in 2026 using complimentary Auto Scan preview */
  isAutoScanGracePreview: boolean;
  /** Pending plan days (admin-assigned, waiting for user to activate) */
  pendingPlanDays: number | null;
  /** Pending plan tier (admin-assigned, waiting for user to activate) */
  pendingPlanTier: PaidPlanTier | null;
  /** Show the subscription nudge modal */
  showNudge: boolean;
  setShowNudge: (v: boolean) => void;
  /** Preferred tier highlighted when opening the pricing modal */
  nudgeDefaultTier: PaidPlanTier;
  /** Open the pricing modal with an optional highlighted tier */
  openNudge: (preferredTier?: PaidPlanTier) => void;
  /** Show the pending plan activation modal */
  showActivation: boolean;
  setShowActivation: (v: boolean) => void;
  /**
   * Wraps any action callback. If subscription is expired, shows the nudge
   * instead of running the callback. Admin always passes through.
   */
  guard: <T extends unknown[]>(fn: (...args: T) => void) => (...args: T) => void;
}

export function useSubscription(): SubscriptionInfo {
  const { data: session } = useSession();
  const [showNudge, setShowNudge] = useState(false);
  const [nudgeDefaultTier, setNudgeDefaultTier] = useState<PaidPlanTier>("AUTO");
  const [showActivation, setShowActivation] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const msUntilStrict = AUTO_SCAN_STRICT_AT - Date.now();
    if (msUntilStrict <= 0) return;
    const delay = Math.min(msUntilStrict, 24 * 60 * 60 * 1000);
    const timer = setTimeout(() => setNow(Date.now()), delay);
    return () => clearTimeout(timer);
  }, [now]);

  const isLoggedIn = !!session?.user;
  const role = session?.user?.role ?? "USER";
  const subEnd = session?.user?.subscriptionEnd;
  const pendingPlanDays = session?.user?.pendingPlanDays ?? null;
  const pendingPlanTier = session?.user?.pendingPlanTier
    ? normalizePlanTier(session.user.pendingPlanTier)
    : null;
  const isTrial = session?.user?.isTrial ?? false;
  const planTier = normalizePlanTier(session?.user?.planTier);
  const isAdmin = role === "ADMIN";

  let isActive = true;
  let daysLeft: number | null = null;
  let hoursLeft: number | null = null;

  if (!isAdmin && subEnd) {
    const end = new Date(subEnd);
    const msLeft = end.getTime() - now;
    isActive = msLeft > 0;
    daysLeft = Math.floor(msLeft / (1000 * 60 * 60 * 24));
    hoursLeft = Math.max(0, Math.floor((msLeft % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60)));
  } else if (!isAdmin && !subEnd) {
    // No subscription end set and not admin = free/expired
    isActive = false;
    daysLeft = 0;
    hoursLeft = 0;
  }

  if (isAdmin) {
    isActive = true;
    daysLeft = null;
    hoursLeft = null;
  }

  const autoAccess = canUseAutoScanAccess({ isAdmin, isActive, planTier, isTrial }, now);
  const effectiveTier: EffectivePlanTier = isAdmin
    ? "ADMIN"
    : !isActive
      ? "FREE"
      : planTier;

  const openNudge = useCallback((preferredTier: PaidPlanTier = "AUTO") => {
    setNudgeDefaultTier(preferredTier);
    setShowNudge(true);
  }, []);

  const guard = useCallback(<T extends unknown[]>(fn: (...args: T) => void) => {
    return (...args: T) => {
      if (isAdmin || isActive) {
        fn(...args);
      } else {
        setNudgeDefaultTier("AUTO");
        setShowNudge(true);
      }
    };
  }, [isAdmin, isActive]);

  return {
    isActive,
    isAdmin,
    isLoggedIn,
    daysLeft,
    hoursLeft,
    isTrial,
    planTier,
    effectiveTier,
    canAutoScan: autoAccess.allowed,
    isAutoScanGracePreview: autoAccess.isGracePreview,
    pendingPlanDays,
    pendingPlanTier,
    showNudge,
    setShowNudge,
    nudgeDefaultTier,
    openNudge,
    showActivation,
    setShowActivation,
    guard,
  };
}
