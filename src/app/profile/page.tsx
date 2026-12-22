"use client";

import { useSession, signOut } from "next-auth/react";
import { LogOut, Key, Copy, Check, ChevronRight, Sparkles, Crown, SlidersHorizontal, QrCode, Upload, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { authFetch } from "@/lib/authFetch";
import SubscriptionNudge from "@/components/subscription-gate";
import { PushNotificationsCard } from "@/components/push-notifications-card";
import { formatPlanTierLabel, normalizePlanTier } from "@/lib/pricing";
import { inferImageMimeType, isRemoteImageUrl, preparePaymentProofFile } from "@/lib/teamLogo";
import {
  DEFAULT_FIELD_CONFIG,
  FieldConfig,
  FieldVisibility,
  REGISTRATION_STEP_FIELDS,
} from "@/lib/registrationValidation";

export default function ProfilePage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const [syncKey, setSyncKey] = useState<string | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showPlans, setShowPlans] = useState(false);

  // Default registration field settings state
  const [showDefaults, setShowDefaults] = useState(false);
  const [defaultFC, setDefaultFC] = useState<FieldConfig>({ ...DEFAULT_FIELD_CONFIG });
  const [savedFC, setSavedFC] = useState<FieldConfig>({ ...DEFAULT_FIELD_CONFIG });
  const [openTournamentCount, setOpenTournamentCount] = useState<number>(0);
  const [loadingDefaults, setLoadingDefaults] = useState(true);
  const [savingDefaults, setSavingDefaults] = useState(false);
  const [applyingOpen, setApplyingOpen] = useState(false);

  // Default QR code scanner & UPI ID state
  const [showQrDefaults, setShowQrDefaults] = useState(false);
  const [defaultQrUrl, setDefaultQrUrl] = useState<string | null>(null);
  const [savedQrUrl, setSavedQrUrl] = useState<string | null>(null);
  const [defaultUpiId, setDefaultUpiId] = useState("");
  const [savedUpiId, setSavedUpiId] = useState("");
  const [uploadingQr, setUploadingQr] = useState(false);
  const [savingPayment, setSavingPayment] = useState(false);
  const [applyingPaymentOpen, setApplyingPaymentOpen] = useState(false);
  const qrInputRef = useRef<HTMLInputElement>(null);

  const applyDefaultsResponse = (data: {
    defaultFieldConfig?: Partial<FieldConfig> | null;
    defaultQrImageUrl?: string | null;
    defaultUpiId?: string | null;
    openTournamentCount?: number;
  }) => {
    if (data.defaultFieldConfig) {
      const fc = { ...DEFAULT_FIELD_CONFIG, ...data.defaultFieldConfig } as FieldConfig;
      setDefaultFC(fc);
      setSavedFC(fc);
    }
    if (data.defaultQrImageUrl !== undefined) {
      const qr = data.defaultQrImageUrl ?? null;
      setDefaultQrUrl(qr);
      setSavedQrUrl(qr);
    }
    if (data.defaultUpiId !== undefined) {
      const upi = data.defaultUpiId ?? "";
      setDefaultUpiId(upi);
      setSavedUpiId(upi);
    }
    if (typeof data.openTournamentCount === "number") {
      setOpenTournamentCount(data.openTournamentCount);
    }
  };

  useEffect(() => {
    if (status === "unauthenticated") router.push("/login");
  }, [status, router]);

  useEffect(() => {
    if (!session?.user?.id) return;
    let cancelled = false;
    setLoadingDefaults(true);
    authFetch("/api/profile/defaults")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        applyDefaultsResponse(data);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingDefaults(false);
      });
    return () => {
      cancelled = true;
    };
  }, [session?.user?.id]);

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

  const hasUnsavedDefaults = (Object.keys(DEFAULT_FIELD_CONFIG) as (keyof FieldConfig)[]).some(
    (k) => defaultFC[k] !== savedFC[k],
  );

  const hasUnsavedPayment =
    defaultQrUrl !== savedQrUrl || defaultUpiId.trim() !== savedUpiId.trim();

  const savePaymentDefaults = async (opts: {
    qrUrl?: string | null;
    upiId?: string;
    applyToOpen?: boolean;
    successMessage?: string;
  }) => {
    const nextQr = opts.qrUrl !== undefined ? opts.qrUrl : defaultQrUrl;
    const nextUpi = (opts.upiId !== undefined ? opts.upiId : defaultUpiId).trim();
    const applyToOpen = opts.applyToOpen === true;

    if (applyToOpen) setApplyingPaymentOpen(true);
    else setSavingPayment(true);

    try {
      const res = await authFetch("/api/profile/defaults", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          qrImageUrl: nextQr,
          upiId: nextUpi || null,
          applyToOpen,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(err.error || "Failed to save payment defaults");
      } else {
        const data = await res.json();
        applyDefaultsResponse(data);
        if (applyToOpen) {
          const updated = data.updatedOpenCount ?? 0;
          toast.success(
            updated > 0
              ? `Saved QR & applied to ${updated} open tournament${updated === 1 ? "" : "s"}`
              : "Payment defaults saved (no open tournaments active)",
          );
        } else {
          toast.success(opts.successMessage || "Default payment QR settings saved");
        }
      }
    } catch {
      toast.error("Network error while saving payment defaults");
    }

    setSavingPayment(false);
    setApplyingPaymentOpen(false);
  };

  const handleQrFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!inferImageMimeType(file.name, file.type)) {
      toast.error("Please select an image file");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Max 10 MB");
      return;
    }

    setUploadingQr(true);
    try {
      const prepared = await preparePaymentProofFile(file);
      if (!prepared.file) {
        toast.error(prepared.error || "Could not read selected QR image");
        setUploadingQr(false);
        return;
      }
      const fd = new FormData();
      fd.append("file", prepared.file, prepared.file.name || "qr.jpg");
      const res = await authFetch("/api/upload", { method: "POST", body: fd });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        toast.error(data.error || "Failed to upload QR image");
        setUploadingQr(false);
        return;
      }
      setDefaultQrUrl(data.url);
      await savePaymentDefaults({
        qrUrl: data.url,
        successMessage: "Default QR code uploaded & saved",
      });
    } catch {
      toast.error("Upload error");
    }
    setUploadingQr(false);
  };

  const saveDefaults = async (applyToOpen: boolean) => {
    if (applyToOpen) setApplyingOpen(true);
    else setSavingDefaults(true);

    try {
      const res = await authFetch("/api/profile/defaults", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fieldConfig: defaultFC, applyToOpen }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(err.error || "Failed to save default settings");
      } else {
        const data = await res.json();
        const nextFC = { ...DEFAULT_FIELD_CONFIG, ...(data.defaultFieldConfig ?? defaultFC) } as FieldConfig;
        setDefaultFC(nextFC);
        setSavedFC(nextFC);
        if (typeof data.openTournamentCount === "number") {
          setOpenTournamentCount(data.openTournamentCount);
        }
        if (applyToOpen) {
          const updated = data.updatedOpenCount ?? 0;
          toast.success(
            updated > 0
              ? `Saved defaults & updated ${updated} open tournament${updated === 1 ? "" : "s"}`
              : "Defaults saved (no open tournaments active)",
          );
        } else {
          toast.success("Default registration settings saved");
        }
      }
    } catch {
      toast.error("Network error while saving settings");
    }

    setSavingDefaults(false);
    setApplyingOpen(false);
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

  const emailVis = defaultFC.email;
  const emailBadgeText = emailVis === "required" ? "Email: Req" : emailVis === "optional" ? "Email: Opt" : "Email: Hide";
  const emailBadgeStyle =
    emailVis === "required"
      ? { background: "rgba(34,197,94,0.14)", color: "#4ade80", border: "1px solid rgba(34,197,94,0.28)" }
      : emailVis === "optional"
        ? { background: "rgba(251,191,36,0.14)", color: "#fbbf24", border: "1px solid rgba(251,191,36,0.28)" }
        : { background: "rgba(239,68,68,0.14)", color: "#f87171", border: "1px solid rgba(239,68,68,0.28)" };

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

        {/* Registration Alerts (Web Push) */}
        <PushNotificationsCard />

        {/* Default QR Code Scanner & UPI */}
        <button
          type="button"
          onClick={() => setShowQrDefaults((prev) => !prev)}
          className="w-full flex items-center gap-3 py-3.5 px-4 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-300 text-sm font-semibold hover:bg-amber-500/15 transition-colors"
        >
          <QrCode className="h-4 w-4 shrink-0" />
          <span className="flex-1 text-left">Default QR Code Scanner</span>
          {!loadingDefaults && (
            <span
              className="text-[10px] font-bold px-2 py-0.5 rounded-md shrink-0"
              style={
                savedQrUrl
                  ? { background: "rgba(34,197,94,0.14)", color: "#4ade80", border: "1px solid rgba(34,197,94,0.28)" }
                  : { background: "rgba(161,161,170,0.12)", color: "#a1a1aa", border: "1px solid rgba(161,161,170,0.25)" }
              }
            >
              {savedQrUrl ? "QR Set" : "Not Set"}
            </span>
          )}
          <ChevronRight className={`h-4 w-4 shrink-0 transition-transform ${showQrDefaults ? "rotate-90" : ""}`} />
        </button>

        {showQrDefaults && (
          <div className="px-3.5 py-3.5 rounded-xl bg-zinc-900 border border-zinc-800 space-y-3">
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Upload your default UPI QR code scanner (and optional UPI ID) once — it will automatically pre-fill on every new tournament registration page.
            </p>

            <input
              ref={qrInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleQrFileSelected}
            />

            {loadingDefaults ? (
              <p className="text-xs text-zinc-500 py-2">Loading saved QR…</p>
            ) : (
              <>
                {defaultQrUrl ? (
                  <div className="space-y-2.5">
                    <div className="rounded-xl bg-white p-3 flex items-center justify-center border border-zinc-700/60">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={defaultQrUrl}
                        alt="Default payment QR code"
                        crossOrigin={isRemoteImageUrl(defaultQrUrl) ? "anonymous" : undefined}
                        className="max-h-52 w-auto object-contain rounded-lg"
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={uploadingQr || savingPayment || applyingPaymentOpen}
                        onClick={() => qrInputRef.current?.click()}
                        className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-bold transition-all active:scale-95 disabled:opacity-40"
                        style={{
                          background: "rgba(251,191,36,0.14)",
                          border: "1px solid rgba(251,191,36,0.3)",
                          color: "#fcd34d",
                        }}
                      >
                        <Upload className="h-3.5 w-3.5" />
                        {uploadingQr ? "Uploading…" : "Change QR"}
                      </button>
                      <button
                        type="button"
                        disabled={uploadingQr || savingPayment || applyingPaymentOpen}
                        onClick={() =>
                          savePaymentDefaults({
                            qrUrl: null,
                            successMessage: "Default QR code removed",
                          })
                        }
                        className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-bold transition-all active:scale-95 disabled:opacity-40"
                        style={{
                          background: "rgba(239,68,68,0.12)",
                          border: "1px solid rgba(239,68,68,0.28)",
                          color: "#f87171",
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={uploadingQr}
                    onClick={() => qrInputRef.current?.click()}
                    className="w-full flex flex-col items-center justify-center gap-1.5 py-6 px-4 rounded-xl transition-all active:scale-[0.99] disabled:opacity-50"
                    style={{
                      border: "1.5px dashed rgba(251,191,36,0.35)",
                      background: "rgba(251,191,36,0.05)",
                    }}
                  >
                    <QrCode className="h-7 w-7 text-amber-400/75" />
                    <span className="text-xs font-bold text-amber-200">
                      {uploadingQr ? "Uploading QR…" : "Tap to upload QR code scanner"}
                    </span>
                    <span className="text-[10px] text-zinc-500">PNG, JPG, WEBP · max 10 MB</span>
                  </button>
                )}

                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-1">
                    Default UPI ID (Optional)
                  </label>
                  <input
                    type="text"
                    value={defaultUpiId}
                    onChange={(e) => setDefaultUpiId(e.target.value)}
                    placeholder="yourname@okhdfcbank"
                    className="w-full rounded-xl px-3 py-2 text-xs text-white bg-zinc-950 border border-zinc-800 focus:outline-none focus:border-amber-500/50"
                  />
                </div>

                <div className="flex flex-col gap-2 pt-1">
                  <button
                    type="button"
                    disabled={savingPayment || applyingPaymentOpen || uploadingQr || !hasUnsavedPayment}
                    onClick={() => savePaymentDefaults({ applyToOpen: false })}
                    className="w-full py-2.5 px-3 rounded-xl text-xs font-bold transition-all active:scale-[0.99] disabled:opacity-40"
                    style={{
                      background: "rgba(251,191,36,0.16)",
                      border: "1px solid rgba(251,191,36,0.35)",
                      color: "#fcd34d",
                    }}
                  >
                    {savingPayment
                      ? "Saving…"
                      : hasUnsavedPayment
                        ? "Save as Default for New Tournaments"
                        : "Saved as Default"}
                  </button>

                  <button
                    type="button"
                    disabled={
                      savingPayment ||
                      applyingPaymentOpen ||
                      uploadingQr ||
                      openTournamentCount === 0 ||
                      (!defaultQrUrl && !defaultUpiId.trim())
                    }
                    onClick={() => savePaymentDefaults({ applyToOpen: true })}
                    className="w-full py-2.5 px-3 rounded-xl text-xs font-bold transition-all active:scale-[0.99] disabled:opacity-40"
                    style={{
                      background: "rgba(34,197,94,0.14)",
                      border: "1px solid rgba(34,197,94,0.32)",
                      color: "#4ade80",
                    }}
                  >
                    {applyingPaymentOpen
                      ? "Applying…"
                      : openTournamentCount > 0
                        ? `Apply QR & UPI to Existing Open (${openTournamentCount})`
                        : "Apply to Existing Open (0 active)"}
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* Default Registration Field Settings */}
        <button
          type="button"
          onClick={() => setShowDefaults((prev) => !prev)}
          className="w-full flex items-center gap-3 py-3.5 px-4 rounded-xl bg-sky-500/10 border border-sky-500/20 text-sky-300 text-sm font-semibold hover:bg-sky-500/15 transition-colors"
        >
          <SlidersHorizontal className="h-4 w-4 shrink-0" />
          <span className="flex-1 text-left">Default Registration Fields</span>
          {!loadingDefaults && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md shrink-0" style={emailBadgeStyle}>
              {emailBadgeText}
            </span>
          )}
          <ChevronRight className={`h-4 w-4 shrink-0 transition-transform ${showDefaults ? "rotate-90" : ""}`} />
        </button>

        {showDefaults && (
          <div className="px-3.5 py-3.5 rounded-xl bg-zinc-900 border border-zinc-800 space-y-3">
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Choose whether fields like <span className="text-white font-semibold">Email</span>, State, Logo, Squad IDs, or Payment are <span className="text-emerald-400 font-semibold">Required</span>, <span className="text-amber-300 font-semibold">Optional</span>, or <span className="text-red-400 font-semibold">Hidden</span> on every new tournament registration link.
            </p>

            {loadingDefaults ? (
              <p className="text-xs text-zinc-500 py-2">Loading saved defaults…</p>
            ) : (
              <>
                <div className="space-y-2.5">
                  {REGISTRATION_STEP_FIELDS.map((group) => {
                    const allHidden = group.fields.every((f) => defaultFC[f.key] === "hidden");
                    return (
                      <div
                        key={group.step}
                        className="rounded-xl overflow-hidden"
                        style={{
                          background: allHidden ? "rgba(239,68,68,0.04)" : "rgba(255,255,255,0.025)",
                          border: `1px solid ${allHidden ? "rgba(239,68,68,0.18)" : "rgba(255,255,255,0.06)"}`,
                        }}
                      >
                        <div className="flex items-center justify-between px-3 py-2">
                          <div className="flex items-center gap-2">
                            <span className="text-sm">{group.emoji}</span>
                            <span className="text-xs font-bold text-zinc-200">{group.label}</span>
                          </div>
                          {allHidden && (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-red-500/15 text-red-400">
                              HIDDEN
                            </span>
                          )}
                        </div>
                        <div className="px-3 pb-2.5 space-y-0.5">
                          {group.fields.map((f) => {
                            const val: FieldVisibility = defaultFC[f.key];
                            return (
                              <div key={f.key} className="flex items-center justify-between py-1.5 gap-2">
                                <span
                                  className="text-xs font-medium"
                                  style={{ color: val === "hidden" ? "rgba(161,161,170,0.45)" : "#e4e4e7" }}
                                >
                                  {f.label}
                                </span>
                                <div className="flex gap-1 shrink-0">
                                  {(["required", "optional", "hidden"] as const).map((opt) => (
                                    <button
                                      key={opt}
                                      type="button"
                                      onClick={() =>
                                        setDefaultFC((prev) => ({
                                          ...prev,
                                          [f.key]: opt,
                                        }))
                                      }
                                      className="px-2 py-1 rounded text-[10px] font-bold transition-all active:scale-95"
                                      style={{
                                        background:
                                          val === opt
                                            ? opt === "hidden"
                                              ? "rgba(239,68,68,0.18)"
                                              : opt === "required"
                                                ? "rgba(34,197,94,0.18)"
                                                : "rgba(251,191,36,0.18)"
                                            : "transparent",
                                        color:
                                          val === opt
                                            ? opt === "hidden"
                                              ? "#f87171"
                                              : opt === "required"
                                                ? "#4ade80"
                                                : "#fbbf24"
                                            : "rgba(161,161,170,0.45)",
                                        border: `1px solid ${
                                          val === opt
                                            ? opt === "hidden"
                                              ? "rgba(239,68,68,0.35)"
                                              : opt === "required"
                                                ? "rgba(34,197,94,0.35)"
                                                : "rgba(251,191,36,0.35)"
                                            : "rgba(255,255,255,0.06)"
                                        }`,
                                      }}
                                    >
                                      {opt === "required" ? "Req" : opt === "optional" ? "Opt" : "Hide"}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-col gap-2 pt-1">
                  <button
                    type="button"
                    disabled={savingDefaults || applyingOpen || !hasUnsavedDefaults}
                    onClick={() => saveDefaults(false)}
                    className="w-full py-2.5 px-3 rounded-xl text-xs font-bold transition-all active:scale-[0.99] disabled:opacity-40"
                    style={{
                      background: "rgba(56,189,248,0.16)",
                      border: "1px solid rgba(56,189,248,0.35)",
                      color: "#7dd3fc",
                    }}
                  >
                    {savingDefaults
                      ? "Saving…"
                      : hasUnsavedDefaults
                        ? "Save as Default for New Tournaments"
                        : "Saved as Default"}
                  </button>

                  <button
                    type="button"
                    disabled={savingDefaults || applyingOpen || openTournamentCount === 0}
                    onClick={() => saveDefaults(true)}
                    className="w-full py-2.5 px-3 rounded-xl text-xs font-bold transition-all active:scale-[0.99] disabled:opacity-40"
                    style={{
                      background: "rgba(34,197,94,0.14)",
                      border: "1px solid rgba(34,197,94,0.32)",
                      color: "#4ade80",
                    }}
                  >
                    {applyingOpen
                      ? "Applying…"
                      : openTournamentCount > 0
                        ? `Apply to Existing Open (${openTournamentCount})`
                        : "Apply to Existing Open (0 active)"}
                  </button>
                </div>
              </>
            )}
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
