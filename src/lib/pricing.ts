export type PaidPlanTier = "NORMAL" | "AUTO";
export type EffectivePlanTier = "FREE" | "NORMAL" | "AUTO" | "ADMIN";
export type BillingCycleId = "1w" | "1m" | "1y";

/**
 * NOTE (2026 Year-End -> Jan 1, 2027 IST schedule):
 * - During 2026 (now < AUTO_SCAN_STRICT_AT):
 *   - Auto Scan is 50% OFF (₹100 -> ₹50/wk), matching the ₹50 Normal price for a limited time.
 *   - Users on the ₹50 Normal plan also retain complimentary Auto Scan preview access.
 * - Starting Jan 1, 2027 (00:00:00 IST, now >= AUTO_SCAN_STRICT_AT):
 *   - Auto Scan adjusts to 25% OFF (₹100 -> ₹75/wk) and strictly unlocks AI Auto Scan.
 *   - Normal stays ₹50/wk (Manual Copy/Paste JSON only; Auto Scan locked).
 * - Free (expired / no active plan) users cannot perform tournament or calculator actions.
 */
export const AUTO_SCAN_STRICT_AT = new Date("2027-01-01T00:00:00+05:30").getTime();

export interface TierPlanOption {
  tier: PaidPlanTier;
  name: string;
  tagline: string;
  price: string;
  priceNumber: number;
  originalPrice: string;
  discount: string;
  perDay: string;
  recommended: boolean;
  features: Array<{ label: string; included: boolean }>;
}

export interface BillingCycleOption {
  id: BillingCycleId;
  label: string;
  shortLabel: string;
  days: number;
  badge?: string;
}

export const BILLING_CYCLES: readonly BillingCycleOption[] = [
  { id: "1w", label: "1 Week", shortLabel: "1 Week", days: 7 },
  { id: "1m", label: "1 Month", shortLabel: "1 Month", days: 30, badge: "POPULAR" },
  { id: "1y", label: "1 Year", shortLabel: "1 Year", days: 365, badge: "2 MO FREE" },
];

type PriceEntry = {
  price: string;
  priceNumber: number;
  originalPrice: string;
  discount: string;
  perDay: string;
};

const NORMAL_CYCLE_PRICES: Record<BillingCycleId, PriceEntry> = {
  "1w": { price: "₹50", priceNumber: 50, originalPrice: "₹65", discount: "23% OFF", perDay: "₹7/day" },
  "1m": { price: "₹150", priceNumber: 150, originalPrice: "₹195", discount: "23% OFF", perDay: "₹5/day" },
  "1y": { price: "₹1,500", priceNumber: 1500, originalPrice: "₹1,950", discount: "23% OFF", perDay: "₹4/day" },
};

const AUTO_2026_CYCLE_PRICES: Record<BillingCycleId, PriceEntry> = {
  "1w": { price: "₹50", priceNumber: 50, originalPrice: "₹100", discount: "50% OFF", perDay: "₹7/day" },
  "1m": { price: "₹150", priceNumber: 150, originalPrice: "₹300", discount: "50% OFF", perDay: "₹5/day" },
  "1y": { price: "₹1,500", priceNumber: 1500, originalPrice: "₹3,000", discount: "50% OFF", perDay: "₹4/day" },
};

const AUTO_2027_CYCLE_PRICES: Record<BillingCycleId, PriceEntry> = {
  "1w": { price: "₹75", priceNumber: 75, originalPrice: "₹100", discount: "25% OFF", perDay: "₹11/day" },
  "1m": { price: "₹225", priceNumber: 225, originalPrice: "₹300", discount: "25% OFF", perDay: "₹7.5/day" },
  "1y": { price: "₹2,250", priceNumber: 2250, originalPrice: "₹3,000", discount: "25% OFF", perDay: "₹6/day" },
};

/** Normalize raw DB/session string to a valid PaidPlanTier (defaults to AUTO for existing subscribers). */
export function normalizePlanTier(raw?: string | null): PaidPlanTier {
  if (raw?.toUpperCase() === "NORMAL") return "NORMAL";
  return "AUTO";
}

/** Format human label for a tier. */
export function formatPlanTierLabel(tier: PaidPlanTier): string {
  return tier === "AUTO" ? "Auto Scan" : "Normal";
}

/** True once the Jan 1, 2027 strict tier cutoff has taken effect. */
export function isAutoScanStrictlyGated(now: number = Date.now()): boolean {
  return now >= AUTO_SCAN_STRICT_AT;
}

export interface AutoScanAccessResult {
  allowed: boolean;
  reason: "admin" | "auto_plan" | "trial" | "normal_grace_2026" | "normal_tier_locked" | "inactive";
  isGracePreview: boolean;
}

/**
 * Determine whether the user can run AI Auto Scan.
 * NOTE: Normal (₹50) users retain Auto Scan preview access before Jan 1, 2027 (IST);
 * starting Jan 1, 2027 they are restricted to Manual mode (Copy/Paste JSON).
 */
export function canUseAutoScanAccess(
  opts: {
    isAdmin: boolean;
    isActive: boolean;
    planTier?: string | null;
    isTrial?: boolean;
  },
  now: number = Date.now(),
): AutoScanAccessResult {
  if (opts.isAdmin) {
    return { allowed: true, reason: "admin", isGracePreview: false };
  }
  if (!opts.isActive) {
    return { allowed: false, reason: "inactive", isGracePreview: false };
  }
  if (opts.isTrial) {
    return { allowed: true, reason: "trial", isGracePreview: false };
  }

  const tier = normalizePlanTier(opts.planTier);
  if (tier === "AUTO") {
    return { allowed: true, reason: "auto_plan", isGracePreview: false };
  }

  if (!isAutoScanStrictlyGated(now)) {
    return { allowed: true, reason: "normal_grace_2026", isGracePreview: true };
  }

  return { allowed: false, reason: "normal_tier_locked", isGracePreview: false };
}

/** Return countdown breakdown until Jan 1, 2027 strict gating (or active: false afterward). */
export function getStrictCutoffCountdown(now: number = Date.now()): {
  active: boolean;
  days: number;
  hours: number;
  minutes: number;
} {
  const diff = AUTO_SCAN_STRICT_AT - now;
  if (diff <= 0) {
    return { active: false, days: 0, hours: 0, minutes: 0 };
  }
  const totalMinutes = Math.floor(diff / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  return { active: true, days, hours, minutes };
}

/** Build ordered tier plan cards (Auto Scan first as Recommended, then Normal) for a billing cycle. */
export function getTierPricingPlans(
  cycle: BillingCycleId,
  now: number = Date.now(),
): [TierPlanOption, TierPlanOption] {
  const strict = isAutoScanStrictlyGated(now);
  const autoPrices = strict ? AUTO_2027_CYCLE_PRICES[cycle] : AUTO_2026_CYCLE_PRICES[cycle];
  const normalPrices = NORMAL_CYCLE_PRICES[cycle];

  const autoPlan: TierPlanOption = {
    tier: "AUTO",
    name: "Auto Scan",
    tagline: strict
      ? "1-tap AI reads screenshots in seconds"
      : "50% OFF limited deal — same price as Manual!",
    ...autoPrices,
    recommended: true,
    features: [
      { label: "AI Screenshot Auto Scan (instant points)", included: true },
      { label: "Manual Mode (Copy Prompt & Paste JSON)", included: true },
      { label: "All Tables, Warhead, Fraggers & Slots", included: true },
      { label: "Share Links, Collaborators & Cloud Sync", included: true },
    ],
  };

  const normalPlan: TierPlanOption = {
    tier: "NORMAL",
    name: "Normal",
    tagline: strict
      ? "Manual Mode (Copy Prompt -> Paste JSON)"
      : "Manual Mode (+ free Auto Scan until Jan 1, 2027)",
    ...normalPrices,
    recommended: false,
    features: [
      {
        label: strict
          ? "AI Screenshot Auto Scan"
          : "AI Auto Scan (free bonus ends Jan 1, 2027)",
        included: !strict,
      },
      { label: "Manual Mode (Copy Prompt & Paste JSON)", included: true },
      { label: "All Tables, Warhead, Fraggers & Slots", included: true },
      { label: "Share Links, Collaborators & Cloud Sync", included: true },
    ],
  };

  return [autoPlan, normalPlan];
}
