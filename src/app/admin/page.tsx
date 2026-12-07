"use client";

import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { authFetch } from "@/lib/authFetch";
import { formatDurationMs, type OcrTrace } from "@/lib/ocrDiagnostics";
import { formatPlanTierLabel, isAutoScanStrictlyGated, normalizePlanTier, type PaidPlanTier } from "@/lib/pricing";
import { Crown, ChevronLeft, ChevronDown, ChevronUp, RefreshCw, Clock, UserCheck, Search, Activity, Zap, Image, Timer, AlertTriangle, BarChart3, Copy, FlaskConical } from "lucide-react";
import { toast } from "sonner";
import OcrScanLab from "./components/OcrScanLab";

interface UserRow {
  id: string;
  email: string;
  name: string | null;
  image: string | null;
  role: string;
  subscriptionEnd: string | null;
  pendingPlanDays: number | null;
  planTier?: string | null;
  pendingPlanTier?: string | null;
  isTrial?: boolean;
  createdAt: string;
  _count: { savedTournaments: number };
}

interface UsageSummary {
  totalCalls: number;
  successCalls: number;
  errorCalls: number;
  fallbackCalls?: number;
  totalImages: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalTokens: number;
  avgDurationMs: number;
}

interface UsagePerUser {
  userId: string;
  email: string;
  calls: number;
  images: number;
  inputTokens: number;
  outputTokens: number;
  errors: number;
}

interface UsageRecent {
  id: string;
  userId?: string;
  userEmail: string;
  model: string;
  imageCount: number;
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
  status: string;
  errorMessage: string | null;
  errorCode?: string | null;
  runId?: string | null;
  hadFallback?: boolean;
  jsonRepaired?: boolean;
  trace?: OcrTrace | null;
  createdAt: string;
}

interface UsageData {
  period: { days: number; since: string };
  summary: UsageSummary;
  perUser: UsagePerUser[];
  perModel: { model: string; calls: number; inputTokens: number; outputTokens: number }[];
  errorBreakdown?: { errorCode: string; count: number; lastMessage: string }[];
  daily: { date: string; calls: number; images: number; tokens: number }[];
  recent: UsageRecent[];
}

const DURATION_OPTIONS = [
  { label: "7 days", days: 7 },
  { label: "1 month", days: 30 },
  { label: "3 months", days: 90 },
  { label: "6 months", days: 180 },
  { label: "1 year", days: 365 },
];

export default function AdminPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [grantTier, setGrantTier] = useState<PaidPlanTier>("AUTO");
  const [activeTab, setActiveTab] = useState<"users" | "usage" | "scan-lab">("users");
  const [scanLabRunId, setScanLabRunId] = useState<string | null>(null);
  const [scanLabRefreshKey, setScanLabRefreshKey] = useState(0);

  // Usage state
  const [usageData, setUsageData] = useState<UsageData | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);
  const [usageDays, setUsageDays] = useState(30);
  const [usageStatusFilter, setUsageStatusFilter] = useState<"all" | "error" | "success">("all");
  const [usageSearch, setUsageSearch] = useState("");
  const [expandedRunIds, setExpandedRunIds] = useState<Set<string>>(new Set());

  const toggleRunExpand = (id: string) => {
    setExpandedRunIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  useEffect(() => {
    if (status === "unauthenticated") router.push("/login");
  }, [status, router]);

  const fetchUsers = async () => {
    setLoading(true);
    try {
      const res = await authFetch("/api/admin/users");
      if (res.status === 403) { router.push("/"); return; }
      const data = await res.json();
      setUsers(data.users ?? []);
    } catch { toast.error("Failed to load users"); }
    setLoading(false);
  };

  const fetchUsage = async (days: number) => {
    setUsageLoading(true);
    try {
      const res = await authFetch(`/api/admin/usage?days=${days}`);
      if (res.ok) {
        const data = await res.json();
        setUsageData(data);
      } else {
        toast.error("Failed to load usage data");
      }
    } catch { toast.error("Failed to load usage data"); }
    setUsageLoading(false);
  };

  useEffect(() => { fetchUsers(); }, []);
  useEffect(() => {
    if (activeTab === "usage") fetchUsage(usageDays);
  }, [activeTab, usageDays]);

  const extendSub = async (userId: string, days: number) => {
    setActionLoading(userId);
    try {
      const res = await authFetch("/api/admin/users", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, days, planTier: grantTier }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success(data.message);
        fetchUsers();
      } else {
        toast.error(data.error || "Failed");
      }
    } catch { toast.error("Failed"); }
    setActionLoading(null);
  };

  const revokeSub = async (userId: string) => {
    setActionLoading(userId);
    try {
      const res = await authFetch("/api/admin/users", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, revoke: true }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success("Subscription revoked");
        fetchUsers();
      }
    } catch { toast.error("Failed"); }
    setActionLoading(null);
  };

  const getSubStatus = (u: UserRow) => {
    if (u.role === "ADMIN") return { label: "Admin", color: "#fbbf24", active: true };
    if (u.pendingPlanDays) {
      const pendingTierLabel = formatPlanTierLabel(normalizePlanTier(u.pendingPlanTier));
      return { label: `Pending ${u.pendingPlanDays}d · ${pendingTierLabel}`, color: "#60a5fa", active: false };
    }
    if (!u.subscriptionEnd) return { label: "Free (No sub)", color: "#6b7280", active: false };
    const end = new Date(u.subscriptionEnd);
    const msLeft = end.getTime() - Date.now();
    const days = Math.floor(msLeft / (1000 * 60 * 60 * 24));
    if (msLeft > 0) {
      const displayLabel = days > 0
        ? `${days}d left`
        : `${Math.floor((msLeft % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60))}h left`;
      const tierTag = u.isTrial
        ? "Trial"
        : formatPlanTierLabel(normalizePlanTier(u.planTier));
      return {
        label: `${tierTag} · ${displayLabel}`,
        color: days <= 3 ? "#f97316" : normalizePlanTier(u.planTier) === "NORMAL" && !u.isTrial ? "#c084fc" : "#4ade80",
        active: true,
      };
    }
    return { label: "Expired (Free)", color: "#ef4444", active: false };
  };

  const filtered = users.filter(u => {
    const q = search.toLowerCase();
    return u.email.toLowerCase().includes(q) || (u.name?.toLowerCase().includes(q) ?? false);
  });

  const formatTokens = (n: number) => {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
    return n.toString();
  };

  const formatDuration = formatDurationMs;

  const formatTimeAgo = (iso: string) => {
    const diff = Date.now() - new Date(iso).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    return `${days}d ago`;
  };

  if (!session) return null;

  return (
    <div className="min-h-screen pb-24" style={{ background: "#0c0914" }}>
      {/* Header */}
      <div className="px-4 pt-10 pb-3 sticky top-0 z-10 backdrop-blur-md" style={{ background: "rgba(12,9,20,0.9)", borderBottom: "1px solid rgba(124,58,237,0.15)" }}>
        <div className="flex items-center gap-3 mb-3">
          <button onClick={() => router.push("/")} className="p-1.5 rounded-lg" style={{ color: "rgba(167,139,250,0.5)" }}>
            <ChevronLeft className="h-5 w-5" />
          </button>
          <div className="flex-1">
            <h1 className="text-lg font-black text-white flex items-center gap-2">
              <Crown className="h-4 w-4 text-amber-400" /> Admin
            </h1>
            <p className="text-[10px]" style={{ color: "rgba(167,139,250,0.45)" }}>{users.length} users</p>
          </div>
          <button
            onClick={() =>
              activeTab === "users"
                ? fetchUsers()
                : activeTab === "usage"
                  ? fetchUsage(usageDays)
                  : setScanLabRefreshKey((k) => k + 1)
            }
            className="p-2 rounded-lg"
            style={{ color: "rgba(167,139,250,0.5)" }}
          >
            <RefreshCw className={`h-4 w-4 ${loading || usageLoading ? "animate-spin" : ""}`} />
          </button>
        </div>

        {/* Tab switcher */}
        <div className="flex gap-1 p-0.5 rounded-xl mb-3" style={{ background: "rgba(124,58,237,0.06)", border: "1px solid rgba(124,58,237,0.12)" }}>
          <button
            onClick={() => setActiveTab("users")}
            className="flex-1 py-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5"
            style={{
              background: activeTab === "users" ? "rgba(124,58,237,0.2)" : "transparent",
              color: activeTab === "users" ? "#c4b5fd" : "rgba(167,139,250,0.4)",
              border: activeTab === "users" ? "1px solid rgba(124,58,237,0.3)" : "1px solid transparent",
            }}
          >
            <UserCheck className="h-3.5 w-3.5" /> Users
          </button>
          <button
            onClick={() => setActiveTab("usage")}
            className="flex-1 py-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5"
            style={{
              background: activeTab === "usage" ? "rgba(124,58,237,0.2)" : "transparent",
              color: activeTab === "usage" ? "#c4b5fd" : "rgba(167,139,250,0.4)",
              border: activeTab === "usage" ? "1px solid rgba(124,58,237,0.3)" : "1px solid transparent",
            }}
          >
            <Activity className="h-3.5 w-3.5" /> Usage
          </button>
          <button
            onClick={() => setActiveTab("scan-lab")}
            className="flex-1 py-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5"
            style={{
              background: activeTab === "scan-lab" ? "rgba(16,185,129,0.18)" : "transparent",
              color: activeTab === "scan-lab" ? "#6ee7b7" : "rgba(167,139,250,0.4)",
              border: activeTab === "scan-lab" ? "1px solid rgba(52,211,153,0.35)" : "1px solid transparent",
            }}
          >
            <FlaskConical className="h-3.5 w-3.5" /> Scan Lab
          </button>
          <button
            onClick={() => router.push("/admin/tournaments")}
            className="flex-1 py-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5"
            style={{
              background: "transparent",
              color: "rgba(167,139,250,0.4)",
              border: "1px solid transparent",
            }}
          >
            🏆 Tournaments
          </button>
        </div>

        {/* Search & Grant Tier — only for Users tab */}
        {activeTab === "users" && (
          <div className="space-y-2">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5" style={{ color: "rgba(167,139,250,0.35)" }} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name or email…"
                className="w-full pl-9 pr-4 py-2.5 rounded-xl bg-transparent text-sm text-white placeholder-zinc-600 focus:outline-none"
                style={{ background: "rgba(124,58,237,0.06)", border: "1px solid rgba(124,58,237,0.15)" }}
              />
            </div>
            <div className="flex items-center gap-1.5 text-[11px]">
              <span className="text-zinc-500 font-semibold shrink-0">Grant tier:</span>
              {([
                { id: "AUTO" as const, label: isAutoScanStrictlyGated() ? "Auto Scan (₹75)" : "Auto Scan (₹50 · 50% OFF)", color: "#34d399", bg: "rgba(16,185,129,0.18)", border: "rgba(52,211,153,0.45)" },
                { id: "NORMAL" as const, label: "Normal (₹50)", color: "#c4b5fd", bg: "rgba(124,58,237,0.22)", border: "rgba(139,92,246,0.45)" },
              ]).map((t) => {
                const active = grantTier === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setGrantTier(t.id)}
                    className="flex-1 py-1.5 px-2.5 rounded-lg font-bold transition-all"
                    style={{
                      background: active ? t.bg : "rgba(255,255,255,0.03)",
                      border: `1px solid ${active ? t.border : "rgba(255,255,255,0.08)"}`,
                      color: active ? t.color : "rgba(161,161,170,0.6)",
                    }}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Tab Content */}
      <div className="px-4 pt-4">
        {activeTab === "scan-lab" ? (
          <OcrScanLab initialRunId={scanLabRunId} refreshTrigger={scanLabRefreshKey} />
        ) : activeTab === "users" ? (
          /* ======== USERS TAB ======== */
          <div className="space-y-2">
            {loading && users.length === 0 ? (
              <div className="flex justify-center py-16">
                <div className="h-6 w-6 rounded-full border-2 border-violet-500 border-t-transparent animate-spin" />
              </div>
            ) : filtered.length === 0 ? (
              <p className="text-center py-12 text-sm text-zinc-600">No users found</p>
            ) : (
              filtered.map((u) => {
                const sub = getSubStatus(u);
                const isProcessing = actionLoading === u.id;
                return (
                  <div key={u.id} className="rounded-xl p-3.5 space-y-2.5" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(124,58,237,0.1)" }}>
                    {/* User info row */}
                    <div className="flex items-center gap-3">
                      {u.image ? (
                        <img src={u.image} className="h-9 w-9 rounded-full ring-1 ring-zinc-700 shrink-0" alt="" />
                      ) : (
                        <div className="h-9 w-9 rounded-full bg-zinc-800 flex items-center justify-center text-sm font-bold text-zinc-400 shrink-0">
                          {u.name?.[0] ?? "?"}
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold text-white truncate">{u.name ?? "—"}</p>
                        <p className="text-[10px] text-zinc-500 truncate">{u.email}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: `${sub.color}15`, color: sub.color }}>
                          {sub.label}
                        </span>
                        <p className="text-[9px] text-zinc-600 mt-0.5">{u._count.savedTournaments} tournaments</p>
                      </div>
                    </div>

                    {/* Action buttons — not for admin */}
                    {u.role !== "ADMIN" && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {DURATION_OPTIONS.map((opt) => (
                          <button
                            key={opt.days}
                            onClick={() => extendSub(u.id, opt.days)}
                            disabled={isProcessing}
                            className="px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all active:scale-95 disabled:opacity-40"
                            style={{ background: "rgba(124,58,237,0.1)", color: "#c4b5fd", border: "1px solid rgba(124,58,237,0.2)" }}
                          >
                            +{opt.label}
                          </button>
                        ))}
                        {sub.active && (
                          <button
                            onClick={() => revokeSub(u.id)}
                            disabled={isProcessing}
                            className="px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all active:scale-95 disabled:opacity-40 ml-auto"
                            style={{ background: "rgba(239,68,68,0.08)", color: "#f87171", border: "1px solid rgba(239,68,68,0.15)" }}
                          >
                            Revoke
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        ) : (
          /* ======== USAGE TAB ======== */
          <div className="space-y-4">
            {/* Time range selector + dev copy */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex gap-1.5">
                {[7, 30, 90].map((d) => (
                  <button
                    key={d}
                    onClick={() => setUsageDays(d)}
                    className="px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all"
                    style={{
                      background: usageDays === d ? "rgba(124,58,237,0.2)" : "rgba(124,58,237,0.06)",
                      color: usageDays === d ? "#c4b5fd" : "rgba(167,139,250,0.4)",
                      border: `1px solid ${usageDays === d ? "rgba(124,58,237,0.3)" : "rgba(124,58,237,0.1)"}`,
                    }}
                  >
                    {d}d
                  </button>
                ))}
              </div>
              {process.env.NODE_ENV === "development" && usageData && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(JSON.stringify(usageData, null, 2));
                      toast.success("All dev API usage data copied");
                    } catch {
                      toast.error("Failed to copy");
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all active:scale-95"
                  style={{
                    background: "rgba(245,158,11,0.14)",
                    border: "1px solid rgba(245,158,11,0.35)",
                    color: "#fbbf24",
                  }}
                >
                  <Copy className="h-3 w-3" /> Dev Copy All
                </button>
              )}
            </div>

            {usageLoading && !usageData ? (
              <div className="flex justify-center py-16">
                <div className="h-6 w-6 rounded-full border-2 border-violet-500 border-t-transparent animate-spin" />
              </div>
            ) : usageData ? (
              <>
                {/* Summary Cards */}
                <div className="grid grid-cols-2 gap-2">
                  <StatCard icon={<Zap className="h-4 w-4" />} label="Total API Calls" value={usageData.summary.totalCalls.toString()} sublabel={usageData.summary.fallbackCalls ? `${usageData.summary.fallbackCalls} fallback` : undefined} color="#a78bfa" />
                  <StatCard icon={<BarChart3 className="h-4 w-4" />} label="Total Tokens" value={formatTokens(usageData.summary.totalTokens)} sublabel={`In: ${formatTokens(usageData.summary.totalInputTokens)} / Out: ${formatTokens(usageData.summary.totalOutputTokens)}`} color="#60a5fa" />
                  <StatCard icon={<Image className="h-4 w-4" />} label="Images Processed" value={usageData.summary.totalImages.toString()} color="#4ade80" />
                  <StatCard icon={<Timer className="h-4 w-4" />} label="Avg Response" value={formatDuration(usageData.summary.avgDurationMs)} color="#fbbf24" />
                  <StatCard icon={<Activity className="h-4 w-4" />} label="Success Rate" value={usageData.summary.totalCalls > 0 ? `${((usageData.summary.successCalls / usageData.summary.totalCalls) * 100).toFixed(0)}%` : "—"} color="#4ade80" />
                  <StatCard icon={<AlertTriangle className="h-4 w-4" />} label="Errors" value={usageData.summary.errorCalls.toString()} color={usageData.summary.errorCalls > 0 ? "#f87171" : "#4ade80"} />
                </div>

                {/* Mapped Error Breakdown */}
                {usageData.errorBreakdown && usageData.errorBreakdown.length > 0 && (
                  <div className="rounded-xl p-3.5" style={{ background: "rgba(239,68,68,0.05)", border: "1px solid rgba(239,68,68,0.18)" }}>
                    <h3 className="text-xs font-bold text-red-300 mb-2 flex items-center gap-1.5">
                      <AlertTriangle className="h-3 w-3" /> Error Breakdown
                    </h3>
                    <div className="space-y-1.5">
                      {usageData.errorBreakdown.map((eb) => (
                        <div key={eb.errorCode} className="flex items-start justify-between gap-2 text-[11px]">
                          <div className="min-w-0 flex-1">
                            <span className="font-mono font-bold text-red-400">{eb.errorCode}</span>
                            <p className="text-[10px] text-zinc-400 truncate">{eb.lastMessage}</p>
                          </div>
                          <span className="text-[11px] font-bold text-red-300 shrink-0">{eb.count}x</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Model breakdown */}
                {usageData.perModel.length > 0 && (
                  <div className="rounded-xl p-3.5" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(124,58,237,0.1)" }}>
                    <h3 className="text-xs font-bold text-zinc-400 mb-2 flex items-center gap-1.5">
                      <Zap className="h-3 w-3" /> Models Used
                    </h3>
                    <div className="space-y-1.5">
                      {usageData.perModel.map((m) => (
                        <div key={m.model} className="flex items-center justify-between">
                          <span className="text-[11px] font-mono text-violet-300">{m.model}</span>
                          <div className="flex items-center gap-3">
                            <span className="text-[10px] text-zinc-500">{formatTokens(m.inputTokens + m.outputTokens)} tokens</span>
                            <span className="text-[11px] font-bold text-white">{m.calls} calls</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Per-user breakdown */}
                {usageData.perUser.length > 0 && (
                  <div className="rounded-xl p-3.5" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(124,58,237,0.1)" }}>
                    <h3 className="text-xs font-bold text-zinc-400 mb-2 flex items-center gap-1.5">
                      <UserCheck className="h-3 w-3" /> Usage by User
                    </h3>
                    <div className="space-y-2">
                      {usageData.perUser.map((u) => (
                        <div key={u.userId} className="flex items-center justify-between py-1.5" style={{ borderBottom: "1px solid rgba(124,58,237,0.06)" }}>
                          <div className="min-w-0 flex-1">
                            <p className="text-[11px] font-bold text-white truncate">{u.email}</p>
                            <p className="text-[9px] text-zinc-500">{u.images} images · {formatTokens(u.inputTokens + u.outputTokens)} tokens</p>
                          </div>
                          <div className="text-right shrink-0 ml-2">
                            <span className="text-[11px] font-bold text-violet-300">{u.calls} calls</span>
                            {u.errors > 0 && (
                              <p className="text-[9px] text-red-400">{u.errors} errors</p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Recent calls + expandable diagnostic traces */}
                {usageData.recent.length > 0 && (() => {
                  const q = usageSearch.trim().toLowerCase();
                  const filteredRecent = usageData.recent.filter((r) => {
                    if (usageStatusFilter !== "all" && r.status !== usageStatusFilter) return false;
                    if (!q) return true;
                    return (
                      r.userEmail.toLowerCase().includes(q) ||
                      r.model.toLowerCase().includes(q) ||
                      (r.errorCode?.toLowerCase().includes(q) ?? false) ||
                      (r.errorMessage?.toLowerCase().includes(q) ?? false) ||
                      (r.runId?.toLowerCase().includes(q) ?? false)
                    );
                  });

                  return (
                    <div className="rounded-xl p-3.5 space-y-2.5" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(124,58,237,0.1)" }}>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs font-bold text-zinc-400 flex items-center gap-1.5">
                          <Clock className="h-3 w-3" /> Recent API Calls ({filteredRecent.length})
                        </h3>
                        <div className="flex gap-1">
                          {(["all", "error", "success"] as const).map((f) => (
                            <button
                              key={f}
                              onClick={() => setUsageStatusFilter(f)}
                              className="px-2 py-0.5 rounded text-[10px] font-bold capitalize transition-all"
                              style={{
                                background: usageStatusFilter === f ? "rgba(124,58,237,0.25)" : "rgba(255,255,255,0.04)",
                                color: usageStatusFilter === f ? "#c4b5fd" : "#71717a",
                              }}
                            >
                              {f}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="relative">
                        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3 w-3 text-zinc-500" />
                        <input
                          value={usageSearch}
                          onChange={(e) => setUsageSearch(e.target.value)}
                          placeholder="Filter by email, model, error code, or runId…"
                          className="w-full pl-8 pr-3 py-1.5 rounded-lg text-[11px] text-white placeholder-zinc-600 focus:outline-none"
                          style={{ background: "rgba(124,58,237,0.06)", border: "1px solid rgba(124,58,237,0.14)" }}
                        />
                      </div>

                      <div className="space-y-1.5">
                        {filteredRecent.length === 0 ? (
                          <p className="text-center py-4 text-[11px] text-zinc-600">No matching calls</p>
                        ) : (
                          filteredRecent.map((r) => {
                            const isExpanded = expandedRunIds.has(r.id);
                            const trace = r.trace;
                            return (
                              <div key={r.id} className="rounded-lg transition-colors" style={{ borderBottom: "1px solid rgba(124,58,237,0.08)", background: isExpanded ? "rgba(124,58,237,0.06)" : "transparent" }}>
                                <button
                                  type="button"
                                  onClick={() => toggleRunExpand(r.id)}
                                  className="w-full flex items-center gap-2 py-2 px-1.5 text-left"
                                >
                                  <div
                                    className="h-2 w-2 rounded-full shrink-0"
                                    style={{ background: r.status === "success" ? "#4ade80" : "#f87171" }}
                                  />
                                  <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="text-[10px] font-bold text-white truncate max-w-[140px]">{r.userEmail}</span>
                                      <span className="text-[9px] font-mono text-zinc-400">{r.model.replace("gemini-", "")}</span>
                                      {r.errorCode && (
                                        <span className="text-[8px] font-mono font-bold px-1 py-0.5 rounded bg-red-500/15 text-red-400">{r.errorCode}</span>
                                      )}
                                      {r.hadFallback && (
                                        <span className="text-[8px] font-bold px-1 py-0.5 rounded bg-amber-500/15 text-amber-300">fallback</span>
                                      )}
                                      {r.jsonRepaired && (
                                        <span className="text-[8px] font-bold px-1 py-0.5 rounded bg-sky-500/15 text-sky-300">repaired</span>
                                      )}
                                      {r.runId && (
                                        <span className="text-[8px] font-mono text-zinc-600">#{r.runId}</span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-2 text-[9px] text-zinc-500 mt-0.5">
                                      <span>{r.imageCount} img</span>
                                      <span>{formatTokens(r.inputTokens + r.outputTokens)} tok</span>
                                      <span>{formatDuration(r.durationMs)}</span>
                                      {r.errorMessage && (
                                        <span className="text-red-400 truncate">{r.errorMessage}</span>
                                      )}
                                    </div>
                                  </div>
                                  <span className="text-[9px] text-zinc-600 shrink-0">{formatTimeAgo(r.createdAt)}</span>
                                  {isExpanded ? <ChevronUp className="h-3 w-3 text-zinc-500 shrink-0" /> : <ChevronDown className="h-3 w-3 text-zinc-500 shrink-0" />}
                                </button>

                                {isExpanded && (
                                  <div className="px-3 pb-3 pt-1 space-y-2 text-[10px] border-t border-violet-500/10">
                                    {r.errorMessage && (
                                      <div className="p-2 rounded bg-red-500/10 border border-red-500/20 text-red-300 break-words">
                                        <span className="font-bold">{r.errorCode ?? "ERROR"}: </span>
                                        {r.errorMessage}
                                        {trace?.rawError && trace.rawError !== r.errorMessage && (
                                          <p className="text-[9px] text-red-400/80 font-mono mt-1 break-all">Raw: {trace.rawError}</p>
                                        )}
                                      </div>
                                    )}

                                    {trace ? (
                                      <>
                                        <div className="grid grid-cols-2 gap-1.5 text-[9px] text-zinc-400">
                                          <div>Stage: <span className="text-white font-mono">{trace.stageReached}</span></div>
                                          <div>Key: <span className="text-white font-mono">#{trace.keyIndex ?? "?"}/{trace.totalKeys ?? "?"} ({trace.keyHint ?? "?"})</span></div>
                                          {trace.tournamentName && (
                                            <div className="col-span-2 truncate">Tournament: <span className="text-white">{trace.tournamentName}</span> ({trace.teamCount ?? 0} teams)</div>
                                          )}
                                          {trace.images && (
                                            <div className="col-span-2">
                                              Payload: <span className="text-white font-mono">{trace.images.count} imgs · {trace.images.totalOrigKB}KB → {trace.images.totalPrepKB}KB · req {trace.images.payloadKB}KB</span>
                                            </div>
                                          )}
                                          {trace.timings && (
                                            <div className="col-span-2">
                                              Timings: <span className="text-white font-mono">cfg {trace.timings.configMs ?? 0}ms · prep {trace.timings.prepMs ?? 0}ms · ai {trace.timings.geminiMs ?? 0}ms · parse {trace.timings.parseMs ?? 0}ms</span>
                                            </div>
                                          )}
                                          {trace.result && (
                                            <div className="col-span-2">
                                              Output: <span className="text-emerald-300 font-mono">{trace.result.groupsCount ?? 0} groups · {trace.result.matchesDetected ?? 0} matches · finish={trace.result.finishReason ?? "?"}{typeof trace.result.thoughtsTokens === "number" ? ` · thoughts=${trace.result.thoughtsTokens}` : ""}</span>
                                            </div>
                                          )}
                                        </div>

                                        {trace.attempts && trace.attempts.length > 0 && (
                                          <div className="space-y-1">
                                            <p className="text-[9px] font-bold text-zinc-400 uppercase tracking-wider">Attempts ({trace.attempts.length})</p>
                                            <div className="space-y-1">
                                              {trace.attempts.map((a, idx) => (
                                                <div key={idx} className="p-1.5 rounded bg-black/30 border border-white/5 font-mono text-[9px]">
                                                  <div className="flex items-center justify-between gap-2">
                                                    <span className={a.httpStatus && a.httpStatus < 300 ? "text-emerald-400" : "text-amber-300"}>
                                                      #{idx + 1} {a.model} (try {a.attempt}, key #{a.keyIndex} {a.keyHint})
                                                    </span>
                                                    <span className="text-zinc-400 shrink-0">
                                                      {a.httpStatus ?? "NET"} · {a.durationMs >= 1000 ? formatDuration(a.durationMs) : `${a.durationMs}ms`}
                                                    </span>
                                                  </div>
                                                  {(a.errorCode || a.message) && (
                                                    <p className="text-red-300/90 mt-0.5 break-all">
                                                      {a.errorCode ? `[${a.errorCode}] ` : ""}{a.message}
                                                    </p>
                                                  )}
                                                </div>
                                              ))}
                                            </div>
                                          </div>
                                        )}

                                        {trace.client?.userAgent && (
                                          <p className="text-[9px] text-zinc-500 break-all font-mono">
                                            UA: {trace.client.userAgent}
                                          </p>
                                        )}

                                        <div className="flex items-center gap-2 flex-wrap">
                                          <button
                                            type="button"
                                            onClick={() => {
                                              navigator.clipboard.writeText(JSON.stringify(trace, null, 2));
                                              toast.success("Trace JSON copied");
                                            }}
                                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-violet-500/15 hover:bg-violet-500/25 text-violet-300 text-[9px] font-bold"
                                          >
                                            <Copy className="h-2.5 w-2.5" /> Copy trace JSON
                                          </button>
                                          {r.runId && (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setScanLabRunId(r.runId ?? null);
                                                setActiveTab("scan-lab");
                                              }}
                                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-[9px] font-bold"
                                            >
                                              <FlaskConical className="h-2.5 w-2.5" /> Open in Scan Lab
                                            </button>
                                          )}
                                        </div>
                                      </>
                                    ) : (
                                      <p className="text-[9px] text-zinc-500 italic">Legacy log entry (no structured trace)</p>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  );
                })()}
              </>
            ) : (
              <p className="text-center py-12 text-sm text-zinc-600">No usage data</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Reusable stat card component */
function StatCard({ icon, label, value, sublabel, color }: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sublabel?: string;
  color: string;
}) {
  return (
    <div className="rounded-xl p-3" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(124,58,237,0.1)" }}>
      <div className="flex items-center gap-1.5 mb-1" style={{ color: `${color}80` }}>
        {icon}
        <span className="text-[9px] font-bold uppercase tracking-wider">{label}</span>
      </div>
      <p className="text-xl font-black" style={{ color }}>{value}</p>
      {sublabel && <p className="text-[9px] text-zinc-500 mt-0.5">{sublabel}</p>}
    </div>
  );
}

