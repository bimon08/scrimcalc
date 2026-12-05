"use client";

import { useState, useEffect } from "react";
import { signIn } from "next-auth/react";
import { X, Check } from "lucide-react";
import {
  AUTO_SCAN_STRICT_AT,
  BILLING_CYCLES,
  getTierPricingPlans,
  isAutoScanStrictlyGated,
  type BillingCycleId,
  type EffectivePlanTier,
  type PaidPlanTier,
} from "@/lib/pricing";

interface Props {
  userName?: string | null;
  userEmail?: string | null;
  isLoggedIn?: boolean;
  isActive?: boolean;
  currentTier?: EffectivePlanTier;
  defaultTier?: PaidPlanTier;
  onClose: () => void;
}

const CYCLE_SUFFIX: Record<BillingCycleId, string> = {
  "1w": "/wk",
  "1m": "/mo",
  "1y": "/yr",
};

export default function SubscriptionNudge({
  userName,
  userEmail,
  isLoggedIn = true,
  isActive = false,
  currentTier = "FREE",
  defaultTier = "AUTO",
  onClose,
}: Props) {
  const [now, setNow] = useState(() => Date.now());
  const [cycleId, setCycleId] = useState<BillingCycleId>("1w");
  const [selectedTier, setSelectedTier] = useState<PaidPlanTier>(defaultTier);

  useEffect(() => {
    setSelectedTier(defaultTier);
  }, [defaultTier]);

  useEffect(() => {
    const msUntilStrict = AUTO_SCAN_STRICT_AT - Date.now();
    if (msUntilStrict <= 0) return undefined;
    const delay = Math.min(msUntilStrict, 24 * 60 * 60 * 1000);
    const timer = setTimeout(() => setNow(Date.now()), delay);
    return () => clearTimeout(timer);
  }, [now]);

  const cycle = BILLING_CYCLES.find((c) => c.id === cycleId) ?? BILLING_CYCLES[0];
  const plans = getTierPricingPlans(cycleId, now);
  const [autoPlan, normalPlan] = plans;
  const [strictAutoPlan] = getTierPricingPlans(cycleId, AUTO_SCAN_STRICT_AT);
  const selectedPlan = selectedTier === "AUTO" ? autoPlan : normalPlan;
  const strict = isAutoScanStrictlyGated(now);

  const whatsappMessage = `Hi, I'd like to subscribe to ScrimCalc.\n\nName: ${userName ?? "—"}\nEmail: ${userEmail ?? "—"}\nPlan: ${selectedPlan.name} — ${cycle.label} (${selectedPlan.price})\n\nPlease send the payment details.`;
  const whatsappLink = `https://wa.me/918837011018?text=${encodeURIComponent(whatsappMessage)}`;

  const heading =
    currentTier === "NORMAL"
      ? "Upgrade to Auto Scan"
      : !isActive && currentTier === "FREE"
        ? "Choose a plan"
        : "Plans";

  const subheading =
    currentTier === "NORMAL"
      ? "Add automatic screenshot scanning to your plan."
      : !isActive && currentTier === "FREE"
        ? "Free plan is view-only. Includes tables, slots & share."
        : "Includes scoring, tables, slots & share links.";

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-black/75" />

      <div
        className="relative w-full max-w-sm rounded-t-2xl sm:rounded-2xl max-h-[92dvh] overflow-y-auto p-5 anim-slide-up bg-[#120e1e] border border-white/10 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 rounded-lg text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06] transition-colors"
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>

        {!isLoggedIn ? (
          <div className="space-y-4 pt-1">
            <div className="pr-8">
              <h2 className="text-base font-semibold text-white">Sign in</h2>
              <p className="text-xs text-zinc-400 mt-1">
                Sign in with Google to view plans and sync data.
              </p>
            </div>

            <button
              type="button"
              onClick={() => signIn("google")}
              className="w-full flex items-center justify-center gap-2.5 py-2.5 px-4 rounded-xl text-sm font-semibold bg-white text-zinc-950 hover:bg-zinc-200 active:scale-[0.99] transition-all"
            >
              <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24">
                <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4" />
                <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
                <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
                <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
              </svg>
              Continue with Google
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="pr-8">
              <h2 className="text-base font-semibold text-white">{heading}</h2>
              <p className="text-xs text-zinc-400 mt-1">{subheading}</p>
            </div>

            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-white/[0.04] border border-white/[0.07]">
              {BILLING_CYCLES.map((c) => {
                const active = c.id === cycleId;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCycleId(c.id)}
                    className={`py-1.5 px-2 rounded-lg text-xs font-medium transition-colors ${
                      active
                        ? "bg-white/[0.12] text-white font-semibold"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {c.shortLabel}
                  </button>
                );
              })}
            </div>

            <div className="space-y-2">
              {plans.map((plan) => {
                const isAuto = plan.tier === "AUTO";
                const isSelected = selectedTier === plan.tier;
                const isCurrent = isActive && currentTier === plan.tier;

                const subNote =
                  isAuto && !strict && plan.priceNumber !== strictAutoPlan.priceNumber
                    ? `Promo price until Jan 1 · ${strictAutoPlan.price} after`
                    : !isAuto && strict
                      ? "Auto Scan not included"
                      : null;

                return (
                  <button
                    key={plan.tier}
                    type="button"
                    onClick={() => setSelectedTier(plan.tier)}
                    className={`w-full text-left rounded-xl p-3.5 border transition-colors ${
                      isSelected
                        ? isAuto
                          ? "border-emerald-500/60 bg-emerald-500/[0.06]"
                          : "border-violet-400/60 bg-violet-500/[0.07]"
                        : "border-white/10 bg-white/[0.02] hover:border-white/20"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div
                          className={`mt-0.5 h-4 w-4 rounded-full flex items-center justify-center shrink-0 border transition-colors ${
                            isSelected
                              ? isAuto
                                ? "bg-emerald-500 border-emerald-500"
                                : "bg-violet-500 border-violet-500"
                              : "border-zinc-600"
                          }`}
                        >
                          {isSelected && <Check className="h-2.5 w-2.5 text-white stroke-[3]" />}
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-semibold text-white">{plan.name}</span>
                            {isAuto && (
                              <span className="text-[11px] font-medium text-emerald-400">
                                {plan.discount.toLowerCase()}
                              </span>
                            )}
                            {isCurrent && (
                              <span className="text-[11px] text-zinc-500">Current</span>
                            )}
                          </div>
                          <p className="text-xs text-zinc-400 mt-0.5">{plan.tagline}</p>
                          {subNote && (
                            <p className="text-[11px] text-zinc-500 mt-1">{subNote}</p>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0 flex items-baseline gap-1.5">
                        <span className="text-xs text-zinc-500 line-through tabular-nums">
                          {plan.originalPrice}
                        </span>
                        <span className="text-base font-semibold text-white tabular-nums">
                          {plan.price}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="space-y-2 pt-0.5">
              <a
                href={whatsappLink}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-sm font-semibold bg-white text-zinc-950 hover:bg-zinc-200 active:scale-[0.99] transition-all"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
                </svg>
                <span>
                  Continue on WhatsApp · {selectedPlan.price}{CYCLE_SUFFIX[cycleId]}
                </span>
              </a>

              <p className="text-[11px] text-zinc-500 text-center">
                Pay via GPay or UPI · Activated manually
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
