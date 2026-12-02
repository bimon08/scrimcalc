"use client";

import { useState, useEffect } from "react";
import { signIn } from "next-auth/react";
import {
  X,
  Sparkles,
  LogIn,
  Check,
  Flame,
  Lock,
  Camera,
  ClipboardPaste,
  Clock,
  Crown,
} from "lucide-react";
import {
  AUTO_SCAN_STRICT_AT,
  BILLING_CYCLES,
  getStrictCutoffCountdown,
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
    // Refresh countdown every 60s before Jan 1, 2027
    if (msUntilStrict > 0) {
      const interval = setInterval(() => setNow(Date.now()), 60_000);
      return () => clearInterval(interval);
    }
    return undefined;
  }, []);

  const cycle = BILLING_CYCLES.find((c) => c.id === cycleId) ?? BILLING_CYCLES[0];
  const [autoPlan, normalPlan] = getTierPricingPlans(cycleId, now);
  const selectedPlan = selectedTier === "AUTO" ? autoPlan : normalPlan;
  const strict = isAutoScanStrictlyGated(now);
  const countdown = getStrictCutoffCountdown(now);
  const priceDiff = autoPlan.priceNumber - normalPlan.priceNumber;

  const whatsappMessage = `Hi, I'd like to subscribe to ScrimCalc.\n\nName: ${userName ?? "—"}\nEmail: ${userEmail ?? "—"}\nPlan: ${selectedPlan.name}${selectedPlan.recommended ? " (Recommended)" : ""} — ${cycle.label} (${selectedPlan.price})\n\nPlease send the payment details.`;
  const whatsappLink = `https://wa.me/918837011018?text=${encodeURIComponent(whatsappMessage)}`;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/75 backdrop-blur-md" />

      {/* Modal */}
      <div
        className="relative w-full max-w-md sm:rounded-3xl rounded-t-3xl max-h-[92dvh] overflow-y-auto p-4 sm:p-5 space-y-3.5 shadow-2xl animate-in slide-in-from-bottom-4"
        style={{
          background:
            "radial-gradient(circle at top right, rgba(16,185,129,0.14), transparent 52%), radial-gradient(circle at top left, rgba(124,58,237,0.18), transparent 55%), linear-gradient(165deg, #16102b 0%, #0d0919 65%, #091314 100%)",
          border: "1px solid rgba(139,92,246,0.32)",
          boxShadow: "0 24px 64px rgba(0,0,0,0.65), 0 0 40px rgba(16,185,129,0.1)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close */}
        <button
          onClick={onClose}
          className="absolute top-3.5 right-3.5 z-10 p-1.5 rounded-xl transition-colors hover:bg-white/10"
          style={{ color: "rgba(196,181,253,0.6)" }}
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>

        {!isLoggedIn ? (
          /* ── Sign-in prompt for logged-out users ── */
          <div className="space-y-4 py-2">
            <div className="text-center">
              <div
                className="mx-auto h-14 w-14 rounded-2xl flex items-center justify-center mb-3"
                style={{ background: "linear-gradient(135deg,rgba(124,58,237,0.3),rgba(168,85,247,0.2))" }}
              >
                <LogIn className="h-7 w-7 text-violet-400" />
              </div>
              <h2 className="text-lg font-black text-white">Sign in to continue</h2>
              <p className="text-xs mt-1.5" style={{ color: "rgba(167,139,250,0.6)" }}>
                Sign in with your Google account to unlock plans and sync tournaments.
              </p>
            </div>

            <button
              onClick={() => signIn("google")}
              className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-bold text-white active:scale-95 transition-all"
              style={{
                background: "linear-gradient(135deg,#7c3aed,#a855f7)",
                boxShadow: "0 4px 20px rgba(124,58,237,0.35)",
              }}
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
                <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4" />
                <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
                <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
                <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
              </svg>
              Sign in with Google
            </button>
          </div>
        ) : (
          /* ── Logged-in Two-Tier Pricing UI ── */
          <>
            {/* FOMO Strip */}
            <div className="pt-0.5 pr-7">
              <div
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-extrabold tracking-wide uppercase"
                style={{
                  background: "linear-gradient(90deg, rgba(245,158,11,0.22), rgba(16,185,129,0.22))",
                  border: "1px solid rgba(251,191,36,0.4)",
                  color: "#fde68a",
                }}
              >
                <Flame className="h-3 w-3 text-amber-400 shrink-0" />
                <span>
                  {countdown.active
                    ? `50% OFF YEAR-END · ${countdown.days}d ${countdown.hours}h LEFT`
                    : "Limited 25% OFF · Auto Scan Deal"}
                </span>
              </div>
              <h2 className="text-lg font-black text-white mt-2 tracking-tight">
                {!isActive && currentTier === "FREE"
                  ? "Free Plan Locked · Choose a Plan"
                  : currentTier === "NORMAL"
                    ? "Upgrade to Auto Scan"
                    : "Choose Your ScrimCalc Plan"}
              </h2>
              <p className="text-[11px] mt-0.5" style={{ color: "rgba(196,181,253,0.68)" }}>
                {!strict ? (
                  <>
                    Auto Scan is <span className="text-emerald-300 font-bold">50% OFF ({autoPlan.price})</span> — matching Manual price before moving to <span className="text-amber-300 font-semibold">₹75</span> on Jan 1, 2027!
                  </>
                ) : (
                  <>
                    Grab Auto Scan at <span className="text-emerald-300 font-bold">25% OFF ({autoPlan.price})</span> — cut from {autoPlan.originalPrice}.
                  </>
                )}
              </p>
            </div>

            {/* Duration Switcher */}
            <div
              className="grid grid-cols-3 gap-1 p-1 rounded-xl"
              style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}
            >
              {BILLING_CYCLES.map((c) => {
                const active = c.id === cycleId;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCycleId(c.id)}
                    className="relative py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all active:scale-95 flex items-center justify-center gap-1"
                    style={
                      active
                        ? {
                            background: "linear-gradient(135deg, rgba(16,185,129,0.25), rgba(124,58,237,0.25))",
                            border: "1px solid rgba(52,211,153,0.45)",
                            color: "#fff",
                          }
                        : { color: "rgba(196,181,253,0.55)", border: "1px solid transparent" }
                    }
                  >
                    <span>{c.shortLabel}</span>
                    {c.badge && (
                      <span
                        className="text-[8px] font-black px-1 py-0.2 rounded uppercase leading-tight"
                        style={{
                          background: c.id === "1y" ? "rgba(245,158,11,0.22)" : "rgba(139,92,246,0.28)",
                          color: c.id === "1y" ? "#fcd34d" : "#ddd6fe",
                        }}
                      >
                        {c.id === "1y" ? "SAVE" : "HOT"}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Two Paid Plan Cards */}
            <div className="space-y-2.5">
              {/* 1. AUTO SCAN (HERO RECOMMENDED CARD) */}
              {(() => {
                const isSelected = selectedTier === "AUTO";
                return (
                  <button
                    type="button"
                    onClick={() => setSelectedTier("AUTO")}
                    className="relative w-full text-left rounded-2xl p-3.5 transition-all active:scale-[0.99] cursor-pointer"
                    style={{
                      background: isSelected
                        ? "linear-gradient(135deg, rgba(16,185,129,0.18), rgba(5,150,105,0.08) 55%, rgba(124,58,237,0.12))"
                        : "linear-gradient(135deg, rgba(16,185,129,0.08), rgba(255,255,255,0.02))",
                      border: isSelected
                        ? "1.5px solid rgba(52,211,153,0.8)"
                        : "1px solid rgba(52,211,153,0.28)",
                      boxShadow: isSelected ? "0 0 24px rgba(16,185,129,0.22)" : "none",
                    }}
                  >
                    {/* Top Badge Row */}
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className="inline-flex items-center gap-1 text-[9px] font-black px-2 py-0.5 rounded-full uppercase tracking-wider"
                          style={{
                            background: "linear-gradient(135deg, #10b981, #059669)",
                            color: "#fff",
                            boxShadow: "0 2px 10px rgba(16,185,129,0.35)",
                          }}
                        >
                          <Crown className="h-2.5 w-2.5" /> Recommended
                        </span>
                        <span
                          className="text-[9px] font-black px-2 py-0.5 rounded-full uppercase tracking-wider"
                          style={{
                            background: "rgba(245,158,11,0.2)",
                            color: "#fcd34d",
                            border: "1px solid rgba(245,158,11,0.4)",
                          }}
                        >
                          {autoPlan.discount}
                        </span>
                      </div>

                      <div
                        className="w-4 h-4 rounded-full flex items-center justify-center shrink-0 transition-all"
                        style={{
                          background: isSelected ? "#10b981" : "transparent",
                          border: isSelected ? "1.5px solid #6ee7b7" : "1.5px solid rgba(52,211,153,0.4)",
                        }}
                      >
                        {isSelected && <Check className="w-2.5 h-2.5 text-white stroke-[3]" />}
                      </div>
                    </div>

                    {/* Title & Price */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <Camera className="h-4 w-4 text-emerald-400 shrink-0" />
                          <span className="text-base font-black text-white">{autoPlan.name}</span>
                        </div>
                        <p className="text-[11px] mt-0.5" style={{ color: "rgba(167,243,208,0.75)" }}>
                          {autoPlan.tagline}
                        </p>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="flex items-baseline justify-end gap-1.5">
                          <span className="text-xs font-bold line-through text-zinc-400">
                            {autoPlan.originalPrice}
                          </span>
                          <span className="text-xl font-black text-emerald-300 leading-none">
                            {autoPlan.price}
                          </span>
                        </div>
                        <p className="text-[9px] font-semibold mt-0.5" style={{ color: "rgba(110,231,183,0.65)" }}>
                          {autoPlan.perDay} · {cycle.shortLabel}
                        </p>
                      </div>
                    </div>

                    {/* Feature list */}
                    <div className="mt-2.5 pt-2.5 border-t border-emerald-400/15 grid grid-cols-1 gap-1">
                      {autoPlan.features.map((f) => (
                        <div key={f.label} className="flex items-center gap-1.5 text-[11px] text-emerald-50/90">
                          <Check className="h-3 w-3 text-emerald-400 shrink-0" />
                          <span>{f.label}</span>
                        </div>
                      ))}
                    </div>

                    {/* FOMO difference pill */}
                    <div
                      className="mt-2.5 px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 text-[10px] font-bold"
                      style={{
                        background: "rgba(16,185,129,0.14)",
                        border: "1px solid rgba(16,185,129,0.28)",
                        color: "#a7f3d0",
                      }}
                    >
                      <Sparkles className="h-3 w-3 text-amber-300 shrink-0" />
                      <span>
                        {priceDiff <= 0
                          ? `₹0 extra vs Normal this year (${autoPlan.discount}) — jumps to ₹75 on Jan 1, 2027`
                          : `Only ₹${priceDiff} more than Normal — zero manual copy/paste needed`}
                      </span>
                    </div>
                  </button>
                );
              })()}

              {/* 2. NORMAL PLAN (MANUAL / COPY JSON) */}
              {(() => {
                const isSelected = selectedTier === "NORMAL";
                return (
                  <button
                    type="button"
                    onClick={() => setSelectedTier("NORMAL")}
                    className="w-full text-left rounded-2xl p-3.5 transition-all active:scale-[0.99] cursor-pointer"
                    style={{
                      background: isSelected
                        ? "linear-gradient(135deg, rgba(124,58,237,0.24), rgba(168,85,247,0.12))"
                        : "rgba(255,255,255,0.03)",
                      border: isSelected
                        ? "1.5px solid #a855f7"
                        : "1px solid rgba(255,255,255,0.09)",
                      boxShadow: isSelected ? "0 0 18px rgba(168,85,247,0.22)" : "none",
                    }}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <ClipboardPaste className="h-4 w-4 text-violet-400 shrink-0" />
                          <span className="text-sm font-black text-white">{normalPlan.name}</span>
                          <span
                            className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                            style={{
                              background: "rgba(124,58,237,0.2)",
                              color: "#c4b5fd",
                              border: "1px solid rgba(139,92,246,0.3)",
                            }}
                          >
                            Manual JSON
                          </span>
                        </div>
                        <p className="text-[11px] mt-0.5" style={{ color: "rgba(196,181,253,0.6)" }}>
                          Copy prompt → Gemini → Paste JSON
                        </p>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <div className="text-right">
                          <div className="flex items-baseline justify-end gap-1.5">
                            <span className="text-[11px] font-semibold line-through text-zinc-500">
                              {normalPlan.originalPrice}
                            </span>
                            <span className="text-base font-black text-violet-200 leading-none">
                              {normalPlan.price}
                            </span>
                          </div>
                          <p className="text-[9px] mt-0.5" style={{ color: "rgba(196,181,253,0.45)" }}>
                            {normalPlan.perDay} · {cycle.shortLabel}
                          </p>
                        </div>

                        <div
                          className="w-4 h-4 rounded-full flex items-center justify-center shrink-0 transition-all"
                          style={{
                            background: isSelected ? "#a855f7" : "transparent",
                            border: isSelected ? "1.5px solid #c084fc" : "1.5px solid rgba(167,139,250,0.35)",
                          }}
                        >
                          {isSelected && <Check className="w-2.5 h-2.5 text-white stroke-[3]" />}
                        </div>
                      </div>
                    </div>

                    {/* Feature list */}
                    <div className="mt-2 pt-2 border-t border-white/10 space-y-1">
                      {normalPlan.features.map((f) => (
                        <div
                          key={f.label}
                          className="flex items-center gap-1.5 text-[11px]"
                          style={{ color: f.included ? "rgba(237,233,254,0.85)" : "rgba(161,161,170,0.55)" }}
                        >
                          {f.included ? (
                            <Check className="h-3 w-3 text-violet-400 shrink-0" />
                          ) : (
                            <X className="h-3 w-3 text-zinc-500 shrink-0" />
                          )}
                          <span className={f.included ? "" : "line-through"}>{f.label}</span>
                        </div>
                      ))}
                    </div>

                    {!strict && (
                      <div
                        className="mt-2 px-2.5 py-1.5 rounded-lg flex items-start gap-1.5 text-[10px]"
                        style={{
                          background: "rgba(245,158,11,0.1)",
                          border: "1px solid rgba(245,158,11,0.22)",
                          color: "#fde68a",
                        }}
                      >
                        <Clock className="h-3 w-3 text-amber-400 shrink-0 mt-0.5" />
                        <span>
                          <b>Note:</b> ₹50 Normal also lets you test Auto Scan free in 2026 — starting{" "}
                          <b>Jan 1, 2027</b>, Auto Scan requires the ₹75 Auto Scan plan.
                        </span>
                      </div>
                    )}
                  </button>
                );
              })()}
            </div>

            {/* Free Plan Status Strip */}
            <div
              className="rounded-xl px-3 py-2 flex items-center gap-2 text-[11px]"
              style={{
                background: "rgba(239,68,68,0.06)",
                border: "1px dashed rgba(239,68,68,0.25)",
                color: "rgba(252,165,165,0.8)",
              }}
            >
              <Lock className="h-3.5 w-3.5 text-red-400 shrink-0" />
              <span>
                <strong className="text-red-300">Free Plan (₹0):</strong> Read-only — Calculate, Auto Scan, Manual Paste, Tables &amp; Share are locked.
              </span>
            </div>

            {/* WhatsApp CTA */}
            <div className="space-y-1.5 pt-0.5">
              <a
                href={whatsappLink}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-black text-white active:scale-[0.98] transition-all hover:brightness-110"
                style={{
                  background:
                    selectedTier === "AUTO"
                      ? "linear-gradient(135deg, #10b981, #059669)"
                      : "linear-gradient(135deg, #7c3aed, #9333ea)",
                  boxShadow:
                    selectedTier === "AUTO"
                      ? "0 6px 24px rgba(16,185,129,0.35)"
                      : "0 6px 24px rgba(124,58,237,0.35)",
                }}
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
                </svg>
                <span>
                  Unlock {selectedPlan.name} for {selectedPlan.price} ({cycle.shortLabel})
                </span>
              </a>

              <p className="text-[10px] text-center" style={{ color: "rgba(196,181,253,0.4)" }}>
                Instant activation via GPay / UPI · No auto-renewal traps
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
