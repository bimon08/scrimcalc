"use client";

import { useSession, signOut } from "next-auth/react";
import { LogOut, Key, Copy, Check, ChevronRight, Sparkles, Crown } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { authFetch } from "@/lib/authFetch";
import SubscriptionNudge from "@/components/subscription-gate";
import { formatPlanTierLabel, normalizePlanTier } from "@/lib/pricing";

export default function ProfilePage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const [syncKey, setSyncKey] = useState<string | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showPlans, setShowPlans] = useState(false);

  useEffect(() => {
    if (status === "unauthenticated") router.push("/login");
  }, [status, router]);

  const fetchSyncKey = async () => {
    if (syncKey) { setShowKey(!showKey); return; }
    try {
      const res = await authFetch("/api/sync-key");
      const data = await res.json();
      setSyncKey(data.key);
      setShowKey(true);
    } catch { /* ignore */ }
  };

  const copyKey = () => {
    if (!syncKey) return;
    navigator.clipboard.writeText(syncKey);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (!session) return null;

  // Subscription info from session
  const role = session.user.role ?? "USER";
  const subEnd = session.user.subscriptionEnd;
  const planTier = normalizePlanTier(session.user.planTier);
  const isTrial = session.user.isTrial ?? false;
  const isAdmin = role === "ADMIN";

  let subLabel = "";
  let subColor = "";
  let daysLeft: number | null = null;
  let isActive = isAdmin;

  if (isAdmin) {
    subLabel = "Admin · Unlimited";
    subColor = "#fbbf24";
  } else if (subEnd) {
    const end = new Date(subEnd);
    const msLeft = end.getTime() - Date.now();
    daysLeft = Math.floor(msLeft / (1000 * 60 * 60 * 24));
    if (msLeft > 0) {
      isActive = true;
      const totalMins = Math.floor(msLeft / (1000 * 60));
      const d = Math.floor(totalMins / (60 * 24));
      const h = Math.floor((totalMins % (60 * 24)) / 60);
      const m = totalMins % 60;
      const tierPrefix = isTrial ? "Trial" : formatPlanTierLabel(planTier);
      if (d > 0) {
        subLabel = `${tierPrefix} · ${d}d ${h}h remaining`;
      } else if (h > 0) {
        subLabel = `${tierPrefix} · ${h}h ${m}m remaining`;
      } else {
        subLabel = `${tierPrefix} · ${m}m remaining`;
      }
      subColor = daysLeft <= 3 ? "#f97316" : planTier === "NORMAL" && !isTrial ? "#c084fc" : "#4ade80";
    } else {
      subLabel = "Free Plan (Expired)";
      subColor = "#ef4444";
    }
  } else {
    subLabel = "Free Plan (Locked)";
    subColor = "#ef4444";
  }

  return (
    <div className="min-h-screen bg-zinc-950 pb-24">
      <div className="px-4 pt-10 pb-6 flex flex-col items-center gap-3">
        {session.user?.image ? (
          <img src={session.user.image} className="h-20 w-20 rounded-full ring-2 ring-zinc-700" alt="" />
        ) : (
          <div className="h-20 w-20 rounded-full bg-zinc-800 flex items-center justify-center text-2xl font-bold text-zinc-400">
            {session.user?.name?.[0] ?? "?"}
          </div>
        )}
        <div className="text-center">
          <p className="text-base font-bold text-white">{session.user?.name}</p>
          <p className="text-xs text-zinc-500">{session.user?.email}</p>
        </div>
      </div>

      <div className="px-4 space-y-3">
        {/* Subscription Status (tap to view/upgrade plans) */}
        <button
          type="button"
          onClick={() => setShowPlans(true)}
          className="w-full flex items-center gap-3 py-3.5 px-4 rounded-xl text-sm font-semibold text-left transition-all active:scale-[0.99]"
          style={{
            background: isAdmin ? "rgba(251,191,36,0.08)" : subColor === "#4ade80" ? "rgba(74,222,128,0.08)" : subColor === "#c084fc" ? "rgba(192,132,252,0.08)" : subColor === "#f97316" ? "rgba(249,115,22,0.08)" : "rgba(239,68,68,0.08)",
            border: `1px solid ${isAdmin ? "rgba(251,191,36,0.2)" : subColor === "#4ade80" ? "rgba(74,222,128,0.2)" : subColor === "#c084fc" ? "rgba(192,132,252,0.25)" : subColor === "#f97316" ? "rgba(249,115,22,0.2)" : "rgba(239,68,68,0.2)"}`,
          }}
        >
          {isAdmin ? (
            <Crown className="h-4 w-4 shrink-0" style={{ color: "#fbbf24" }} />
          ) : (
            <Sparkles className="h-4 w-4 shrink-0" style={{ color: subColor }} />
          )}
          <div className="flex-1 min-w-0">
            <span style={{ color: subColor }}>{subLabel}</span>
            {!isAdmin && subEnd && daysLeft !== null && daysLeft > 0 && (
              <p className="text-[10px] text-zinc-500 mt-0.5">
                Expires {new Date(subEnd).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
              </p>
            )}
          </div>
          <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-400/25 shrink-0">
            Plans
          </span>
        </button>

        {/* Sync Key */}
        <button
          onClick={fetchSyncKey}
          className="w-full flex items-center gap-3 py-3.5 px-4 rounded-xl bg-violet-500/10 border border-violet-500/20 text-violet-300 text-sm font-semibold hover:bg-violet-500/15 transition-colors"
        >
          <Key className="h-4 w-4" />
          <span className="flex-1 text-left">Sync Key</span>
          <ChevronRight className={`h-4 w-4 transition-transform ${showKey ? "rotate-90" : ""}`} />
        </button>

        {showKey && syncKey && (
          <div className="px-4 py-3 rounded-xl bg-zinc-900 border border-zinc-800 space-y-2">
            <p className="text-[11px] text-zinc-500">Share this key with collaborators so they can join and sync data with your account.</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-xs text-violet-300 font-mono bg-zinc-800 px-3 py-2 rounded-lg break-all select-all">
                {syncKey}
              </code>
              <button
                onClick={copyKey}
                className="p-2 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 transition-colors"
              >
                {copied ? <Check className="h-4 w-4 text-green-400" /> : <Copy className="h-4 w-4 text-violet-300" />}
              </button>
            </div>
          </div>
        )}

        {/* Log Out */}
        <button
          onClick={() => signOut({ callbackUrl: "/login" })}
          className="w-full flex items-center justify-center gap-2 py-3.5 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm font-semibold hover:bg-red-500/15 transition-colors"
        >
          <LogOut className="h-4 w-4" />
          Log Out
        </button>
      </div>

      {showPlans && (
        <SubscriptionNudge
          userName={session.user?.name}
          userEmail={session.user?.email}
          isLoggedIn={true}
          isActive={isActive}
          currentTier={isAdmin ? "ADMIN" : !isActive ? "FREE" : planTier}
          defaultTier="AUTO"
          onClose={() => setShowPlans(false)}
        />
      )}
    </div>
  );
}
