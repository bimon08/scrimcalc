"use client";

import { Fragment, useState, useRef, useEffect } from "react";
import { useParams } from "next/navigation";
import { toast } from "sonner";
import { normalizePhoneKey } from "@/lib/phone";
import {
  inferImageMimeType,
  isRemoteImageUrl,
  optimizeTeamLogoFile,
  preparePaymentProofFile,
} from "@/lib/teamLogo";
import {
  DEFAULT_FIELD_CONFIG,
  ExtraPlayer,
  FieldConfig,
  SQUAD_PROFILE_STORAGE_KEY,
  SavedRegistrationSummary,
  SavedSquadProfile,
  extractSavedSquadProfile,
  isFieldRequired as req,
  isFieldVisible as vis,
  normalizeFieldConfig,
  registrationStorageKey,
  resolveSavedStateForTournament,
  sanitizeExtraPlayers,
  sanitizeTeamTag,
} from "@/lib/registrationValidation";
import "./tournament-page.css";

const DEFAULT_STATES = [
  "Arunachal Pradesh",
  "Assam",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Tripura",
  "Sikkim",
];

/* ── Tournament Config Type ── */
interface TournamentConfig {
  id: string;
  slug: string;
  name: string;
  subtitle: string | null;
  description: string | null;
  bannerUrl: string | null;
  backgroundUrl: string | null;
  themeColor: string;
  particleStyle: string;
  prizePool: string | null;
  entryFee: string | null;
  entryFeeAmount: number;
  region: string | null;
  deadline: string | null;
  bonusText: string | null;
  gameMode: string | null;
  dateRange: string | null;
  eligibility: string | null;
  stateList: string[];
  upiId: string | null;
  qrImageUrl: string | null;
  termsEligibility: string | null;
  termsDates: string | null;
  termsExtra: string | null;
  footerText: string | null;
  fieldConfig: Record<string, string> | null;
  isActive: boolean;
}

interface StoredTournamentReg {
  editToken: string;
  snapshot?: SavedRegistrationSummary;
}

function readLocalJson<T>(key: string): T | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeLocalJson(key: string, value: unknown) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota/privacy mode errors
  }
}

function removeLocalKey(key: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore storage errors
  }
}

/* ── Color Helpers ── */
function hexToRgb(hex: string) {
  const h = hex.replace("#", "");
  return {
    r: parseInt(h.substring(0, 2), 16),
    g: parseInt(h.substring(2, 4), 16),
    b: parseInt(h.substring(4, 6), 16),
  };
}

function themeVars(color: string): React.CSSProperties {
  const { r, g, b } = hexToRgb(color);
  return {
    "--tc": color,
    "--tc-rgb": `${r}, ${g}, ${b}`,
    "--tc-light": `rgba(${r}, ${g}, ${b}, 0.08)`,
    "--tc-border": `rgba(${r}, ${g}, ${b}, 0.12)`,
    "--tc-bg": `rgba(${r}, ${g}, ${b}, 0.04)`,
  } as React.CSSProperties;
}

/* ── Deterministic pseudo-random helper (SSR-safe) ── */
function seeded(i: number, salt: number): number {
  const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/* ── Particles (EST Fire Embers & Liquid Sparkles) ── */
function Particles({ style, color }: { style: string; color: string }) {
  if (style === "none") return null;
  const { r, g, b } = hexToRgb(color);

  if (style === "sparks") {
    const count = 28;
    return (
      <div className="tp-particles" aria-hidden="true">
        {Array.from({ length: count }).map((_, i) => {
          const isStar = i % 3 === 0;
          const isCrimson = i % 4 === 1;
          const size = isStar ? 8 + seeded(i, 1) * 10 : 3 + seeded(i, 2) * 5;
          const left = seeded(i, 3) * 100;
          const delay = seeded(i, 4) * 10;
          const dur = 6 + seeded(i, 5) * 8;
          const drift = -60 + seeded(i, 6) * 120;
          const sway = 18 + seeded(i, 7) * 32;

          return (
            <span
              key={i}
              className={`tp-particle tp-particle-sparks ${isStar ? "is-star" : "is-ember"} ${isCrimson ? "is-crimson" : "is-gold"}`}
              style={{
                "--size": `${size.toFixed(1)}px`,
                "--left": `${left.toFixed(2)}%`,
                "--delay": `${delay.toFixed(2)}s`,
                "--dur": `${dur.toFixed(2)}s`,
                "--drift": `${drift.toFixed(1)}px`,
                "--rot": `${(seeded(i, 8) * 360).toFixed(0)}deg`,
                "--sway": `${sway.toFixed(1)}px`,
              } as React.CSSProperties}
            />
          );
        })}
      </div>
    );
  }

  const particleConfig: Record<string, { count: number; gradient: string; shape: string }> = {
    petals: {
      count: 15,
      gradient: `radial-gradient(ellipse at 30% 30%, rgba(${r},${g},${b},0.9), rgba(${r},${g},${b},0.7) 50%, rgba(${r},${g},${b},0.3))`,
      shape: "50% 0 50% 0",
    },
    snow: {
      count: 25,
      gradient: "radial-gradient(circle, rgba(255,255,255,0.95), rgba(220,230,255,0.6))",
      shape: "50%",
    },
  };
  const cfg = particleConfig[style] || particleConfig.petals;

  return (
    <div className="tp-particles" aria-hidden="true">
      {Array.from({ length: cfg.count }).map((_, i) => (
        <span
          key={i}
          className={`tp-particle tp-particle-${style}`}
          style={{
            "--size": `${(style === "snow" ? 4 + seeded(i, 1) * 8 : 10 + seeded(i, 2) * 18).toFixed(1)}px`,
            "--left": `${(seeded(i, 3) * 100).toFixed(2)}%`,
            "--delay": `${(seeded(i, 4) * 16).toFixed(2)}s`,
            "--dur": `${(8 + seeded(i, 5) * 10).toFixed(2)}s`,
            "--drift": `${(-80 + seeded(i, 6) * 160).toFixed(1)}px`,
            "--rot": `${(seeded(i, 7) * 360).toFixed(0)}deg`,
            "--sway": `${(30 + seeded(i, 8) * 60).toFixed(1)}px`,
            background: cfg.gradient,
            borderRadius: cfg.shape,
          } as React.CSSProperties}
        />
      ))}
    </div>
  );
}

interface UploadFileResult {
  url?: string;
  error?: string;
}

async function uploadPublicImage(
  file: File,
  folder: string,
  silent = false,
): Promise<UploadFileResult> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = new FormData();
      fd.append("file", file, file.name || "image.jpg");
      fd.append("folder", folder);
      const res = await fetch("/api/upload/public", { method: "POST", body: fd });
      if (res.ok) {
        const d = (await res.json()) as { url?: string };
        if (d.url) return { url: d.url };
        return { error: "Upload succeeded without file URL" };
      }
      const errBody = (await res.json().catch(() => ({}))) as { error?: string };
      const msg =
        res.status === 413
          ? "Image file is too large — please try a smaller screenshot"
          : errBody.error || `Server error (${res.status})`;
      if (res.status >= 500 && attempt === 0) continue;
      if (!silent) console.error("Public upload failed:", res.status, msg);
      return { error: msg };
    } catch (err) {
      if (attempt === 0) continue;
      if (!silent) console.error("Public upload network/file error:", err);
      return {
        error: "Could not upload image — check connection or re-select screenshot",
      };
    }
  }
  return { error: "Upload failed" };
}

/**
 * Starts uploading a selected image silently in the background so submitting
 * is near-instant, without showing upload status or errors until Submit.
 */
function useEagerImageUpload(folder: string | null) {
  const [file, setFile] = useState<File | null>(null);
  const seqRef = useRef(0);
  const uploadedUrlRef = useRef<string | null>(null);
  const fileRef = useRef<File | null>(null);
  const folderRef = useRef<string | null>(folder);
  const inFlightRef = useRef<{ seq: number; promise: Promise<UploadFileResult> } | null>(null);

  useEffect(() => {
    folderRef.current = folder;
  }, [folder]);

  const startUpload = (
    nextFile: File,
    seq: number,
    targetFolder: string,
    silent: boolean,
  ): Promise<UploadFileResult> => {
    const promise = uploadPublicImage(nextFile, targetFolder, silent).then((res) => {
      if (seqRef.current !== seq) return {};
      if (inFlightRef.current?.seq === seq) inFlightRef.current = null;
      if (res.url) {
        uploadedUrlRef.current = res.url;
      }
      return res;
    });
    inFlightRef.current = { seq, promise };
    return promise;
  };

  const selectFile = (nextFile: File | null) => {
    const seq = ++seqRef.current;
    fileRef.current = nextFile;
    uploadedUrlRef.current = null;
    inFlightRef.current = null;
    setFile(nextFile);

    if (!nextFile) return;

    const targetFolder = folderRef.current;
    if (!targetFolder) return;

    void startUpload(nextFile, seq, targetFolder, true);
  };

  const ensureUploaded = async (targetFolder: string): Promise<UploadFileResult | null> => {
    if (!fileRef.current) return null;
    if (uploadedUrlRef.current) return { url: uploadedUrlRef.current };
    const seq = seqRef.current;
    if (inFlightRef.current?.seq === seq) {
      const res = await inFlightRef.current.promise;
      if (res.url) return res;
      if (seqRef.current !== seq || !fileRef.current) return { error: "Upload cancelled" };
      // Silent background upload failed earlier — retry loudly now that user clicked Submit
      return await startUpload(fileRef.current, seq, targetFolder, false);
    }
    return await startUpload(fileRef.current, seq, targetFolder, false);
  };

  return {
    file,
    selectFile,
    ensureUploaded,
  };
}

/* ── File Upload ── */
function FileZone({
  id,
  label,
  hint,
  accept,
  file,
  onFile,
  existingUrl,
  existingLabel = "Saved file",
  onClearExisting,
  maxMB = 10,
  isLogo = false,
  compact = false,
}: {
  id: string;
  label: string;
  hint: string;
  accept: string;
  file: File | null;
  onFile: (f: File | null) => void;
  existingUrl?: string | null;
  existingLabel?: string;
  onClearExisting?: () => void;
  maxMB?: number;
  isLogo?: boolean;
  compact?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const triedDataFallbackRef = useRef(false);

  useEffect(() => {
    setPreviewFailed(false);
    triedDataFallbackRef.current = false;
    if (!file) {
      setPreview(null);
      return;
    }
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  const handleSelectedFile = async (f: File | undefined) => {
    if (!f) return;
    if (!inferImageMimeType(f.name, f.type)) {
      toast.error("Please choose an image file");
      if (ref.current) ref.current.value = "";
      return;
    }
    if (f.size > maxMB * 1024 * 1024) {
      toast.error(`Max ${maxMB} MB`);
      if (ref.current) ref.current.value = "";
      return;
    }
    if (isLogo) {
      const processed = await optimizeTeamLogoFile(f);
      onFile(processed);
      return;
    }
    const prepared = await preparePaymentProofFile(f);
    if (!prepared.file) {
      toast.error(prepared.error || "Could not load screenshot. Please try another image.");
      if (ref.current) ref.current.value = "";
      return;
    }
    onFile(prepared.file);
  };

  return (
    <div
      className={`tp-drop-zone ${compact ? "compact" : ""} ${file || existingUrl ? "has-file" : ""}`}
      onClick={() => ref.current?.click()}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void handleSelectedFile(e.dataTransfer.files[0]);
      }}
    >
      <input
        ref={ref}
        id={id}
        type="file"
        accept={accept}
        className="sr-only"
        onChange={(e) => {
          void handleSelectedFile(e.target.files?.[0]);
        }}
      />
      {file && preview ? (
        <div className="tp-file-preview">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {inferImageMimeType(file.name, file.type) && !previewFailed ? (
            <img
              src={preview}
              alt=""
              className={`tp-preview-img ${isLogo ? "logo-fit" : ""}`}
              onError={() => {
                // Retry once via data URL when iOS WKWebView blocks blob: previews
                if (!triedDataFallbackRef.current) {
                  triedDataFallbackRef.current = true;
                  const reader = new FileReader();
                  reader.onloadend = () => {
                    if (typeof reader.result === "string") {
                      setPreview(reader.result);
                    } else {
                      setPreviewFailed(true);
                    }
                  };
                  reader.onerror = () => setPreviewFailed(true);
                  reader.readAsDataURL(file);
                  return;
                }
                setPreviewFailed(true);
              }}
            />
          ) : (
            <div className="tp-file-icon-box">IMG</div>
          )}
          <div className="tp-file-meta">
            <span className="tp-file-name">{file.name}</span>
            <span className="tp-file-size">
              {file.size < 1024 * 1024
                ? `${Math.max(1, Math.round(file.size / 1024))} KB`
                : `${(file.size / 1024 / 1024).toFixed(1)} MB`}
            </span>
          </div>
          <button
            type="button"
            className="tp-remove-btn"
            onClick={(e) => {
              e.stopPropagation();
              onFile(null);
              if (ref.current) ref.current.value = "";
            }}
          >
            ✕
          </button>
        </div>
      ) : existingUrl ? (
        <div className="tp-file-preview">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={existingUrl}
            alt={existingLabel}
            crossOrigin={isRemoteImageUrl(existingUrl) ? "anonymous" : undefined}
            className={`tp-preview-img ${isLogo ? "logo-fit" : ""}`}
          />
          <div className="tp-file-meta">
            <span className="tp-file-name">{existingLabel}</span>
            <span className="tp-file-size">Tap to replace</span>
          </div>
          <button
            type="button"
            className="tp-remove-btn"
            onClick={(e) => {
              e.stopPropagation();
              onClearExisting?.();
            }}
          >
            ✕
          </button>
        </div>
      ) : (
        <div className={`tp-drop-empty ${compact ? "compact" : ""}`}>
          <svg width={compact ? 18 : 24} height={compact ? 18 : 24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ flexShrink: 0 }}>
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="17 8 12 3 7 8" />
            <line x1="12" y1="3" x2="12" y2="15" />
          </svg>
          {compact ? (
            <div className="tp-file-meta">
              <span className="tp-drop-text">{label}</span>
              <span className="tp-drop-sub">{hint}</span>
            </div>
          ) : (
            <>
              <span className="tp-drop-text">{label}</span>
              <span className="tp-drop-sub">{hint}</span>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/* ── Image with loading skeleton ── */
function LoadingImage({ src, alt, className }: { src: string; alt: string; className: string }) {
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  return (
    <div className="tp-img-wrap" style={{ position: "relative" }}>
      {!loaded && !error && <div className="tp-img-skeleton" />}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        className={className}
        style={{ opacity: loaded ? 1 : 0, transition: "opacity 0.3s ease" }}
        onLoad={() => setLoaded(true)}
        onError={() => setError(true)}
      />
    </div>
  );
}

/* ── Label helper ── */
function FieldLabel({ text, fieldKey, fc }: { text: string; fieldKey: keyof FieldConfig; fc: FieldConfig }) {
  return (
    <label className="tp-fl">
      {text}{" "}
      {req(fc, fieldKey) ? <span className="tp-req">*</span> : <span className="tp-opt">(optional)</span>}
    </label>
  );
}

function getActiveStepDefs(fc: FieldConfig, skipPay: boolean) {
  const stepDefs: { key: string; label: string; visible: boolean }[] = [
    { key: "team", label: "Team", visible: vis(fc, "state") || vis(fc, "teamName") || vis(fc, "teamTag") || vis(fc, "teamLogo") },
    { key: "igl", label: "Leader", visible: vis(fc, "iglName") || vis(fc, "iglId") || vis(fc, "whatsapp") || vis(fc, "email") || vis(fc, "basicInfoSs") },
    { key: "squad", label: "Squad", visible: vis(fc, "squadNames") || vis(fc, "squadIds") },
    { key: "pay", label: "Pay", visible: !skipPay && (vis(fc, "utrNumber") || vis(fc, "paymentProof")) },
  ];
  return stepDefs.filter((s) => s.visible);
}

function isStepCompleteForValues(
  stepKey: string,
  fc: FieldConfig,
  vals: {
    state: string;
    teamName: string;
    teamTag: string;
    hasTeamLogo: boolean;
    iglName: string;
    iglId: string;
    hasIglBasicInfo: boolean;
    whatsapp: string;
    email: string;
    p2Ign: string;
    p2Id: string;
    hasP2BasicInfo: boolean;
    p3Ign: string;
    p3Id: string;
    hasP3BasicInfo: boolean;
    p4Ign: string;
    p4Id: string;
    hasP4BasicInfo: boolean;
    p5Active: boolean;
    hasP5BasicInfo: boolean;
    utrNumber: string;
    hasPaymentProof: boolean;
    declaration: boolean;
  },
): boolean {
  switch (stepKey) {
    case "team":
      return (
        (!req(fc, "state") || vals.state !== "") &&
        (!req(fc, "teamName") || vals.teamName.trim().length >= 2) &&
        (!req(fc, "teamTag") || sanitizeTeamTag(vals.teamTag).length >= 2) &&
        (!vis(fc, "teamTag") || sanitizeTeamTag(vals.teamTag).length === 0 || sanitizeTeamTag(vals.teamTag).length >= 2) &&
        (!req(fc, "teamLogo") || vals.hasTeamLogo)
      );
    case "igl":
      return (
        (!req(fc, "iglName") || vals.iglName.trim() !== "") &&
        (!req(fc, "iglId") || vals.iglId.trim() !== "") &&
        (!req(fc, "basicInfoSs") || vals.hasIglBasicInfo) &&
        (!req(fc, "whatsapp") || normalizePhoneKey(vals.whatsapp).length >= 10) &&
        (!req(fc, "email") || vals.email.includes("@"))
      );
    case "squad":
      return (
        (!req(fc, "squadNames") || [vals.p2Ign, vals.p3Ign, vals.p4Ign].every((v) => v.trim() !== "")) &&
        (!req(fc, "squadIds") || [vals.p2Id, vals.p3Id, vals.p4Id].every((v) => v.trim() !== "")) &&
        (!req(fc, "basicInfoSs") ||
          (vals.hasP2BasicInfo &&
            vals.hasP3BasicInfo &&
            vals.hasP4BasicInfo &&
            (!vals.p5Active || vals.hasP5BasicInfo)))
      );
    case "pay":
      return (
        vals.declaration &&
        (!req(fc, "utrNumber") || /^\d{12}$/.test(vals.utrNumber.trim())) &&
        (!req(fc, "paymentProof") || vals.hasPaymentProof)
      );
    default:
      return true;
  }
}

interface InitialTournamentTheme {
  name: string;
  subtitle: string | null;
  themeColor: string;
  backgroundUrl: string | null;
  particleStyle: string;
}

/* ── Main ── */
export default function TournamentRegistrationPage({
  initialTheme = null,
}: {
  initialTheme?: InitialTournamentTheme | null;
}) {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const [config, setConfig] = useState<TournamentConfig | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [loading, setLoading] = useState(true);

  // Persisted registration & edit state
  const [savedReg, setSavedReg] = useState<SavedRegistrationSummary | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [autoFilledProfile, setAutoFilledProfile] = useState<SavedSquadProfile | null>(null);
  const [showStatePrompt, setShowStatePrompt] = useState(false);

  // Form state
  const [state, setState] = useState("");
  const [teamName, setTeamName] = useState("");
  const [teamTag, setTeamTag] = useState("");
  const teamLogoUpload = useEagerImageUpload(config ? `logos/${config.slug}` : slug ? `logos/${slug}` : null);
  const teamLogo = teamLogoUpload.file;
  const setTeamLogo = teamLogoUpload.selectFile;
  const [existingTeamLogoUrl, setExistingTeamLogoUrl] = useState<string | null>(null);
  const [iglName, setIglName] = useState("");
  const [iglId, setIglId] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [email, setEmail] = useState("");
  const [p2Ign, setP2Ign] = useState("");
  const [p2Id, setP2Id] = useState("");
  const [p3Ign, setP3Ign] = useState("");
  const [p3Id, setP3Id] = useState("");
  const [p4Ign, setP4Ign] = useState("");
  const [p4Id, setP4Id] = useState("");
  const basicInfoFolder = config ? `basic-info/${config.slug}` : slug ? `basic-info/${slug}` : null;
  const iglBasicInfoUpload = useEagerImageUpload(basicInfoFolder);
  const [existingIglBasicInfoUrl, setExistingIglBasicInfoUrl] = useState<string | null>(null);
  const p2BasicInfoUpload = useEagerImageUpload(basicInfoFolder);
  const [existingP2BasicInfoUrl, setExistingP2BasicInfoUrl] = useState<string | null>(null);
  const p3BasicInfoUpload = useEagerImageUpload(basicInfoFolder);
  const [existingP3BasicInfoUrl, setExistingP3BasicInfoUrl] = useState<string | null>(null);
  const p4BasicInfoUpload = useEagerImageUpload(basicInfoFolder);
  const [existingP4BasicInfoUrl, setExistingP4BasicInfoUrl] = useState<string | null>(null);
  const p5BasicInfoUpload = useEagerImageUpload(basicInfoFolder);
  const [extraPlayers, setExtraPlayers] = useState<ExtraPlayer[]>([]);
  const paymentProofUpload = useEagerImageUpload(
    config ? `payments/${config.slug}` : slug ? `payments/${slug}` : null,
  );
  const paymentProof = paymentProofUpload.file;
  const setPaymentProof = paymentProofUpload.selectFile;
  const [existingPaymentProofUrl, setExistingPaymentProofUrl] = useState<string | null>(null);
  const [utrNumber, setUtrNumber] = useState("");
  const [showUtrHelp, setShowUtrHelp] = useState(false);
  const formRef = useRef<HTMLFormElement | null>(null);
  const stepsRef = useRef<HTMLDivElement | null>(null);
  const handleFormFocusCapture = (e: React.FocusEvent<HTMLFormElement>) => {
    if (typeof window === "undefined" || window.innerWidth >= 640) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") return;
    const el = stepsRef.current;
    if (!el) return;
    if (el.getBoundingClientRect().top > 18) {
      setTimeout(() => {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
    }
  };
  const [declaration, setDeclaration] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [step, setStep] = useState(0);
  const [shaking, setShaking] = useState(false);

  const goToStep = (nextStep: number) => {
    setStep(nextStep);
    if (typeof window === "undefined") return;
    const el = stepsRef.current;
    if (el && el.getBoundingClientRect().top < 0) {
      requestAnimationFrame(() => {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  };

  const hydrateFromValues = (src: {
    state?: string | null;
    teamName?: string | null;
    teamTag?: string | null;
    teamLogoUrl?: string | null;
    iglName?: string | null;
    iglId?: string | null;
    iglBasicInfoUrl?: string | null;
    whatsapp?: string | null;
    email?: string | null;
    player2Ign?: string | null;
    player2Id?: string | null;
    player2BasicInfoUrl?: string | null;
    player3Ign?: string | null;
    player3Id?: string | null;
    player3BasicInfoUrl?: string | null;
    player4Ign?: string | null;
    player4Id?: string | null;
    player4BasicInfoUrl?: string | null;
    extraPlayers?: ExtraPlayer[];
    utrNumber?: string | null;
    paymentProofUrl?: string | null;
  }) => {
    setState(src.state ?? "");
    setTeamName(src.teamName ?? "");
    setTeamTag(sanitizeTeamTag(src.teamTag));
    setExistingTeamLogoUrl(src.teamLogoUrl ?? null);
    setTeamLogo(null);
    setIglName(src.iglName ?? "");
    setIglId(src.iglId ?? "");
    setExistingIglBasicInfoUrl(src.iglBasicInfoUrl ?? null);
    iglBasicInfoUpload.selectFile(null);
    setWhatsapp(src.whatsapp ?? "");
    setEmail(src.email ?? "");
    setP2Ign(src.player2Ign ?? "");
    setP2Id(src.player2Id ?? "");
    setExistingP2BasicInfoUrl(src.player2BasicInfoUrl ?? null);
    p2BasicInfoUpload.selectFile(null);
    setP3Ign(src.player3Ign ?? "");
    setP3Id(src.player3Id ?? "");
    setExistingP3BasicInfoUrl(src.player3BasicInfoUrl ?? null);
    p3BasicInfoUpload.selectFile(null);
    setP4Ign(src.player4Ign ?? "");
    setP4Id(src.player4Id ?? "");
    setExistingP4BasicInfoUrl(src.player4BasicInfoUrl ?? null);
    p4BasicInfoUpload.selectFile(null);
    p5BasicInfoUpload.selectFile(null);
    setExtraPlayers(sanitizeExtraPlayers(src.extraPlayers));
    setPaymentProof(null);
    setExistingPaymentProofUrl(src.paymentProofUrl ?? null);
    if (src.utrNumber !== undefined) setUtrNumber(src.utrNumber ?? "");
  };

  useEffect(() => {
    let cancelled = false;

    const loadAll = async () => {
      const urlEditToken =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("edit")?.trim() || ""
          : "";
      const storedReg = readLocalJson<StoredTournamentReg>(registrationStorageKey(slug));
      const lookupToken = urlEditToken || storedReg?.editToken || "";

      const [pageData, regResult] = await Promise.all([
        fetch(`/api/tournament-pages?slug=${slug}`)
          .then((r) => {
            if (!r.ok) throw new Error("not_found");
            return r.json();
          })
          .catch(() => null),
        lookupToken
          ? fetch(
              `/api/tournament-register?slug=${encodeURIComponent(slug)}&editToken=${encodeURIComponent(lookupToken)}`,
            )
              .then(async (r) => ({ ok: r.ok, status: r.status, data: await r.json().catch(() => null) }))
              .catch(() => ({ ok: false, status: 0, data: null }))
          : Promise.resolve(null),
      ]);

      if (cancelled) return;
      if (!pageData?.page) {
        setLoadError(true);
        setLoading(false);
        return;
      }

      const loadedConfig: TournamentConfig = pageData.page;
      setConfig(loadedConfig);
      const fcLoaded = normalizeFieldConfig(loadedConfig.fieldConfig);
      const allowedStates = loadedConfig.stateList.length > 0 ? loadedConfig.stateList : DEFAULT_STATES;

      // 1. Existing registration for THIS tournament -> show saved card (prevent double registration)
      if (regResult?.ok && regResult.data?.registration) {
        const reg = regResult.data.registration as SavedRegistrationSummary;
        setSavedReg(reg);
        hydrateFromValues(reg);
        writeLocalJson(registrationStorageKey(slug), { editToken: reg.editToken, snapshot: reg });
        writeLocalJson(SQUAD_PROFILE_STORAGE_KEY, extractSavedSquadProfile(reg));
        setLoading(false);
        return;
      }

      // If token explicitly returned 404, clear stale local registration for this tournament
      if (regResult && regResult.status === 404) {
        removeLocalKey(registrationStorageKey(slug));
      } else if (!regResult?.ok && storedReg?.snapshot) {
        // Offline / temporary failure fallback using locally stored snapshot
        const snap = { ...storedReg.snapshot, canEdit: loadedConfig.isActive };
        setSavedReg(snap);
        hydrateFromValues(snap);
        setLoading(false);
        return;
      }

      // 2. New tournament -> prefill reusable squad profile from previous tournaments
      const profile = readLocalJson<SavedSquadProfile>(SQUAD_PROFILE_STORAGE_KEY);
      if (profile && (profile.teamName || profile.iglName)) {
        const matchedState = resolveSavedStateForTournament(profile.state, allowedStates);
        const hydratedValues = {
          state: matchedState,
          teamName: profile.teamName,
          teamTag: profile.teamTag ?? "",
          teamLogoUrl: profile.teamLogoUrl,
          iglName: profile.iglName,
          iglId: profile.iglId,
          iglBasicInfoUrl: profile.iglBasicInfoUrl,
          whatsapp: profile.whatsapp,
          email: profile.email,
          player2Ign: profile.player2Ign,
          player2Id: profile.player2Id,
          player2BasicInfoUrl: profile.player2BasicInfoUrl,
          player3Ign: profile.player3Ign,
          player3Id: profile.player3Id,
          player3BasicInfoUrl: profile.player3BasicInfoUrl,
          player4Ign: profile.player4Ign,
          player4Id: profile.player4Id,
          player4BasicInfoUrl: profile.player4BasicInfoUrl,
          extraPlayers: profile.extraPlayers ?? [],
        };
        hydrateFromValues(hydratedValues);
        setAutoFilledProfile(profile);

        // Compute first incomplete step so returning teams jump straight past already-completed steps
        const steps = getActiveStepDefs(fcLoaded, false);
        const subEntry = hydratedValues.extraPlayers[0];
        const valsForStepCheck = {
          state: matchedState,
          teamName: hydratedValues.teamName,
          teamTag: hydratedValues.teamTag,
          hasTeamLogo: Boolean(hydratedValues.teamLogoUrl),
          iglName: hydratedValues.iglName,
          iglId: hydratedValues.iglId,
          hasIglBasicInfo: Boolean(hydratedValues.iglBasicInfoUrl),
          whatsapp: hydratedValues.whatsapp,
          email: hydratedValues.email,
          p2Ign: hydratedValues.player2Ign,
          p2Id: hydratedValues.player2Id,
          hasP2BasicInfo: Boolean(hydratedValues.player2BasicInfoUrl),
          p3Ign: hydratedValues.player3Ign,
          p3Id: hydratedValues.player3Id,
          hasP3BasicInfo: Boolean(hydratedValues.player3BasicInfoUrl),
          p4Ign: hydratedValues.player4Ign,
          p4Id: hydratedValues.player4Id,
          hasP4BasicInfo: Boolean(hydratedValues.player4BasicInfoUrl),
          p5Active: Boolean(subEntry && (subEntry.ign.trim() || subEntry.id.trim())),
          hasP5BasicInfo: Boolean(subEntry?.basicInfoUrl),
          utrNumber: "",
          hasPaymentProof: false,
          declaration: false,
        };
        const firstIncompleteIdx = steps.findIndex(
          (s) => !isStepCompleteForValues(s.key, fcLoaded, valsForStepCheck),
        );
        if (firstIncompleteIdx >= 0) {
          setStep(firstIncompleteIdx);
        }

        // If State is required & missing (e.g. previous tournament didn't ask for state), pop up quick state selector
        if (loadedConfig.isActive && vis(fcLoaded, "state") && req(fcLoaded, "state") && !matchedState) {
          setShowStatePrompt(true);
        }
      }

      setLoading(false);
    };

    void loadAll();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const fc = config ? normalizeFieldConfig(config.fieldConfig) : DEFAULT_FIELD_CONFIG;
  const isResubmitting = Boolean(isEditing && savedReg?.status?.toUpperCase() === "REJECTED");
  const activeSteps = getActiveStepDefs(fc, isEditing && !isResubmitting);
  const activeStepLabels = activeSteps.map((s) => s.label);
  const activeStepKey = activeSteps[step]?.key ?? activeSteps[0]?.key ?? "team";
  const hasTeamLogo = teamLogo !== null || Boolean(existingTeamLogoUrl);
  const hasIglBasicInfo = iglBasicInfoUpload.file !== null || Boolean(existingIglBasicInfoUrl);
  const hasP2BasicInfo = p2BasicInfoUpload.file !== null || Boolean(existingP2BasicInfoUrl);
  const hasP3BasicInfo = p3BasicInfoUpload.file !== null || Boolean(existingP3BasicInfoUrl);
  const hasP4BasicInfo = p4BasicInfoUpload.file !== null || Boolean(existingP4BasicInfoUrl);
  const p5Active = Boolean(extraPlayers[0] && (extraPlayers[0].ign.trim() || extraPlayers[0].id.trim()));
  const hasP5BasicInfo = p5BasicInfoUpload.file !== null || Boolean(extraPlayers[0]?.basicInfoUrl);
  const hasPaymentProof = paymentProof !== null || (isResubmitting && Boolean(existingPaymentProofUrl));

  const canNextForStep = (): boolean =>
    isStepCompleteForValues(activeStepKey, fc, {
      state,
      teamName,
      teamTag,
      hasTeamLogo,
      iglName,
      iglId,
      hasIglBasicInfo,
      whatsapp,
      email,
      p2Ign,
      p2Id,
      hasP2BasicInfo,
      p3Ign,
      p3Id,
      hasP3BasicInfo,
      p4Ign,
      p4Id,
      hasP4BasicInfo,
      p5Active,
      hasP5BasicInfo,
      utrNumber,
      hasPaymentProof,
      declaration,
    });

  const getStepHints = (): string[] => {
    const hints: string[] = [];
    switch (activeStepKey) {
      case "team":
        if (req(fc, "state") && state === "") hints.push("Select your state");
        if (req(fc, "teamName") && teamName.trim().length < 2) hints.push("Enter team name (min 2 chars)");
        if (req(fc, "teamTag") && sanitizeTeamTag(teamTag).length < 2) hints.push("Enter 2–5 char Team Tag");
        else if (vis(fc, "teamTag") && teamTag.trim() && sanitizeTeamTag(teamTag).length < 2) hints.push("Team Tag must be 2–5 characters");
        if (req(fc, "teamLogo") && !hasTeamLogo) hints.push("Upload team logo");
        break;
      case "igl":
        if (req(fc, "iglName") && iglName.trim() === "") hints.push("Enter in-game name");
        if (req(fc, "iglId") && iglId.trim() === "") hints.push("Enter BGMI player ID");
        if (req(fc, "basicInfoSs") && !hasIglBasicInfo) hints.push("Upload IGL Basic Info SS");
        if (req(fc, "whatsapp") && normalizePhoneKey(whatsapp).length < 10) hints.push("Enter WhatsApp number");
        if (req(fc, "email") && !email.includes("@")) hints.push("Enter valid email");
        break;
      case "squad":
        if (req(fc, "squadNames") && ![p2Ign, p3Ign, p4Ign].every((v) => v.trim())) hints.push("Enter all player names");
        if (req(fc, "squadIds") && ![p2Id, p3Id, p4Id].every((v) => v.trim())) hints.push("Enter all player IDs");
        if (req(fc, "basicInfoSs") && !(hasP2BasicInfo && hasP3BasicInfo && hasP4BasicInfo)) {
          hints.push("Upload Basic Info SS for all squad players");
        }
        if (req(fc, "basicInfoSs") && p5Active && !hasP5BasicInfo) {
          hints.push("Upload Basic Info SS for substitute player");
        }
        break;
      case "pay":
        if (req(fc, "utrNumber") && !/^\d{12}$/.test(utrNumber.trim())) hints.push("Enter 12-digit UTR number");
        if (req(fc, "paymentProof") && !hasPaymentProof) hints.push("Upload payment screenshot");
        if (!declaration) hints.push("Accept the declaration");
        break;
    }
    return hints;
  };

  const handleSubmit = async () => {
    if (!config) return;
    setSubmitting(true);
    try {
      const resolveUploadUrl = async (
        uploader: ReturnType<typeof useEagerImageUpload>,
        existingUrl: string | null,
        folder: string,
        label: string,
      ): Promise<{ ok: true; url: string | null } | { ok: false }> => {
        if (!uploader.file) return { ok: true, url: existingUrl };
        const uploaded = await uploader.ensureUploaded(folder);
        if (!uploaded?.url) {
          toast.error(
            uploaded?.error
              ? `Failed to upload ${label}: ${uploaded.error}`
              : `Failed to upload ${label}`,
          );
          return { ok: false };
        }
        return { ok: true, url: uploaded.url };
      };

      const logoRes = await resolveUploadUrl(
        teamLogoUpload,
        existingTeamLogoUrl,
        `logos/${config.slug}`,
        "team logo",
      );
      if (!logoRes.ok) {
        setSubmitting(false);
        return;
      }
      const teamLogoUrl: string | null | undefined = logoRes.url;

      const basicFolder = `basic-info/${config.slug}`;
      let iglBasicInfoUrl: string | null | undefined = vis(fc, "basicInfoSs")
        ? existingIglBasicInfoUrl
        : undefined;
      let player2BasicInfoUrl: string | null | undefined = vis(fc, "basicInfoSs")
        ? existingP2BasicInfoUrl
        : undefined;
      let player3BasicInfoUrl: string | null | undefined = vis(fc, "basicInfoSs")
        ? existingP3BasicInfoUrl
        : undefined;
      let player4BasicInfoUrl: string | null | undefined = vis(fc, "basicInfoSs")
        ? existingP4BasicInfoUrl
        : undefined;
      let p5BasicInfoUrl: string | undefined = extraPlayers[0]?.basicInfoUrl;

      if (vis(fc, "basicInfoSs")) {
        const [iglRes, p2Res, p3Res, p4Res, p5Res] = await Promise.all([
          resolveUploadUrl(iglBasicInfoUpload, existingIglBasicInfoUrl, basicFolder, "IGL Basic Info SS"),
          resolveUploadUrl(p2BasicInfoUpload, existingP2BasicInfoUrl, basicFolder, "Player 2 Basic Info SS"),
          resolveUploadUrl(p3BasicInfoUpload, existingP3BasicInfoUrl, basicFolder, "Player 3 Basic Info SS"),
          resolveUploadUrl(p4BasicInfoUpload, existingP4BasicInfoUrl, basicFolder, "Player 4 Basic Info SS"),
          extraPlayers[0]
            ? resolveUploadUrl(
                p5BasicInfoUpload,
                extraPlayers[0].basicInfoUrl ?? null,
                basicFolder,
                "Player 5 Basic Info SS",
              )
            : Promise.resolve({ ok: true as const, url: null }),
        ]);
        if (!iglRes.ok || !p2Res.ok || !p3Res.ok || !p4Res.ok || !p5Res.ok) {
          setSubmitting(false);
          return;
        }
        iglBasicInfoUrl = iglRes.url;
        player2BasicInfoUrl = p2Res.url;
        player3BasicInfoUrl = p3Res.url;
        player4BasicInfoUrl = p4Res.url;
        p5BasicInfoUrl = p5Res.url ?? undefined;
      }

      const extraWithSs = extraPlayers.map((ep, idx) =>
        idx === 0
          ? p5BasicInfoUrl
            ? { ...ep, basicInfoUrl: p5BasicInfoUrl }
            : { ign: ep.ign, id: ep.id }
          : ep,
      );
      const cleanedExtra = sanitizeExtraPlayers(extraWithSs);

      if (isEditing && savedReg) {
        let paymentProofUrl: string | null | undefined = isResubmitting ? existingPaymentProofUrl : undefined;
        if (isResubmitting && paymentProof) {
          const payRes = await resolveUploadUrl(
            paymentProofUpload,
            existingPaymentProofUrl,
            `payments/${config.slug}`,
            "payment screenshot",
          );
          if (!payRes.ok) {
            setSubmitting(false);
            return;
          }
          paymentProofUrl = payRes.url;
        }

        const res = await fetch("/api/tournament-register", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tournamentSlug: config.slug,
            editToken: savedReg.editToken,
            state: vis(fc, "state") ? state : undefined,
            teamName,
            teamTag: vis(fc, "teamTag") ? sanitizeTeamTag(teamTag) : undefined,
            teamLogoUrl,
            iglName,
            iglId: vis(fc, "iglId") ? iglId : undefined,
            iglBasicInfoUrl,
            whatsapp: vis(fc, "whatsapp") ? whatsapp : undefined,
            email: vis(fc, "email") ? email : undefined,
            player2Ign: vis(fc, "squadNames") ? p2Ign : undefined,
            player2Id: vis(fc, "squadIds") ? p2Id : undefined,
            player2BasicInfoUrl,
            player3Ign: vis(fc, "squadNames") ? p3Ign : undefined,
            player3Id: vis(fc, "squadIds") ? p3Id : undefined,
            player3BasicInfoUrl,
            player4Ign: vis(fc, "squadNames") ? p4Ign : undefined,
            player4Id: vis(fc, "squadIds") ? p4Id : undefined,
            player4BasicInfoUrl,
            extraPlayers: cleanedExtra,
            ...(isResubmitting
              ? {
                  utrNumber: vis(fc, "utrNumber") ? utrNumber : undefined,
                  paymentProofUrl,
                }
              : {}),
          }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          if (res.status === 403) {
            const lockedReg = { ...savedReg, canEdit: false };
            setSavedReg(lockedReg);
            setConfig({ ...config, isActive: false });
            setIsEditing(false);
            writeLocalJson(registrationStorageKey(config.slug), {
              editToken: lockedReg.editToken,
              snapshot: lockedReg,
            });
          }
          toast.error(err.error || (isResubmitting ? "Could not resubmit registration" : "Could not update roster"));
          setSubmitting(false);
          return;
        }
        const data = (await res.json()) as { registration: SavedRegistrationSummary };
        setSavedReg(data.registration);
        hydrateFromValues(data.registration);
        writeLocalJson(registrationStorageKey(config.slug), {
          editToken: data.registration.editToken,
          snapshot: data.registration,
        });
        writeLocalJson(SQUAD_PROFILE_STORAGE_KEY, extractSavedSquadProfile(data.registration));
        setIsEditing(false);
        setDeclaration(false);
        setStep(0);
        toast.success(isResubmitting ? "Registration resubmitted!" : "Roster updated!");
        setSubmitting(false);
        return;
      }

      // Create new registration
      const payRes = await resolveUploadUrl(
        paymentProofUpload,
        null,
        `payments/${config.slug}`,
        "payment screenshot",
      );
      if (!payRes.ok) {
        setSubmitting(false);
        return;
      }
      const paymentProofUrl: string | undefined = payRes.url ?? undefined;

      const res = await fetch("/api/tournament-register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tournamentSlug: config.slug,
          state: vis(fc, "state") ? state : undefined,
          teamName,
          teamTag: vis(fc, "teamTag") ? sanitizeTeamTag(teamTag) : undefined,
          teamLogoUrl: teamLogoUrl ?? undefined,
          iglName,
          iglId: vis(fc, "iglId") ? iglId : undefined,
          iglBasicInfoUrl: iglBasicInfoUrl ?? undefined,
          whatsapp: vis(fc, "whatsapp") ? whatsapp : undefined,
          email: vis(fc, "email") ? email : undefined,
          player2Ign: vis(fc, "squadNames") ? p2Ign : undefined,
          player2Id: vis(fc, "squadIds") ? p2Id : undefined,
          player2BasicInfoUrl: player2BasicInfoUrl ?? undefined,
          player3Ign: vis(fc, "squadNames") ? p3Ign : undefined,
          player3Id: vis(fc, "squadIds") ? p3Id : undefined,
          player3BasicInfoUrl: player3BasicInfoUrl ?? undefined,
          player4Ign: vis(fc, "squadNames") ? p4Ign : undefined,
          player4Id: vis(fc, "squadIds") ? p4Id : undefined,
          player4BasicInfoUrl: player4BasicInfoUrl ?? undefined,
          extraPlayers: cleanedExtra.length > 0 ? cleanedExtra : undefined,
          utrNumber: vis(fc, "utrNumber") ? utrNumber : undefined,
          paymentProofUrl,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(err.error || "Registration failed");
        setSubmitting(false);
        return;
      }

      const data = (await res.json()) as { registration: SavedRegistrationSummary };
      setSavedReg(data.registration);
      hydrateFromValues(data.registration);
      writeLocalJson(registrationStorageKey(config.slug), {
        editToken: data.registration.editToken,
        snapshot: data.registration,
      });
      writeLocalJson(SQUAD_PROFILE_STORAGE_KEY, extractSavedSquadProfile(data.registration));
      setAutoFilledProfile(null);
      setIsEditing(false);
      toast.success("Registration submitted!");
    } catch {
      toast.error("Network error. Please try again.");
    }
    setSubmitting(false);
  };

  const handleQuickStateSelect = (chosenState: string) => {
    setState(chosenState);
    if (autoFilledProfile) {
      const updatedProfile: SavedSquadProfile = {
        ...autoFilledProfile,
        state: chosenState,
        updatedAt: Date.now(),
      };
      setAutoFilledProfile(updatedProfile);
      writeLocalJson(SQUAD_PROFILE_STORAGE_KEY, updatedProfile);
    }
    setShowStatePrompt(false);

    // Jump straight past all already-filled steps (normally directly to Pay)
    const nextIdx = activeSteps.findIndex(
      (s) =>
        !isStepCompleteForValues(s.key, fc, {
          state: chosenState,
          teamName,
          teamTag,
          hasTeamLogo,
          iglName,
          iglId,
          hasIglBasicInfo,
          whatsapp,
          email,
          p2Ign,
          p2Id,
          hasP2BasicInfo,
          p3Ign,
          p3Id,
          hasP3BasicInfo,
          p4Ign,
          p4Id,
          hasP4BasicInfo,
          p5Active,
          hasP5BasicInfo,
          utrNumber,
          hasPaymentProof: paymentProof !== null,
          declaration,
        }),
    );
    if (nextIdx >= 0) {
      setStep(nextIdx);
    }
  };

  const handleClearSavedProfile = () => {
    removeLocalKey(SQUAD_PROFILE_STORAGE_KEY);
    setAutoFilledProfile(null);
    setState("");
    setTeamName("");
    setTeamLogo(null);
    setExistingTeamLogoUrl(null);
    setIglName("");
    setIglId("");
    setWhatsapp("");
    setEmail("");
    setP2Ign("");
    setP2Id("");
    setP3Ign("");
    setP3Id("");
    setP4Ign("");
    setP4Id("");
    setExtraPlayers([]);
    setPaymentProof(null);
    setExistingPaymentProofUrl(null);
    setUtrNumber("");
    setDeclaration(false);
    setStep(0);
    toast.success("Cleared saved squad profile");
  };

  if (loading) {
    const loaderColor = initialTheme?.themeColor || "#d97706";
    return (
      <div
        className="tp-page"
        style={{
          ...themeVars(loaderColor),
          "--bg-image": `url(${initialTheme?.backgroundUrl || "/images/est-logo.jpg"})`,
        } as React.CSSProperties}
      >
        <div className="tp-bg-emblem" aria-hidden="true" />
        <Particles style={initialTheme?.particleStyle ?? "sparks"} color={loaderColor} />
        <div className="tp-center">
          <div className="tp-loading">
            <div className="tp-loading-card">
              <div className="tp-spinner" />
              <p className="tp-loading-title">
                {initialTheme?.name || "Loading tournament…"}
              </p>
              <span className="tp-loading-sub">
                {initialTheme?.name ? "Preparing registration…" : "Fetching tournament details…"}
              </span>
              <div className="tp-loading-bars">
                <div className="tp-loading-bar" style={{ width: "85%", margin: "0 auto" }} />
                <div className="tp-loading-bar" style={{ width: "60%", margin: "0 auto" }} />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (loadError || !config) {
    return (
      <div
        className="tp-page"
        style={{
          ...themeVars("#dc2626"),
          "--bg-image": "url(/images/est-logo.jpg)",
        } as React.CSSProperties}
      >
        <div className="tp-bg-emblem" aria-hidden="true" />
        <Particles style="sparks" color="#dc2626" />
        <div className="tp-center">
          <div className="tp-error-card">
            <div className="tp-error-icon">✕</div>
            <h1>Tournament Not Found</h1>
            <p>This tournament page doesn&apos;t exist or has been removed.</p>
          </div>
        </div>
      </div>
    );
  }

  const states = config.stateList.length > 0 ? config.stateList : DEFAULT_STATES;

  if (!config.isActive && !savedReg) {
    return (
      <div
        className="tp-page"
        style={{
          ...themeVars(config.themeColor),
          "--bg-image": `url(${config.backgroundUrl || "/images/est-logo.jpg"})`,
        } as React.CSSProperties}
      >
        <div className="tp-bg-emblem" aria-hidden="true" />
        <Particles style={config.particleStyle} color={config.themeColor} />
        <div className="tp-center">
          <div className="tp-error-card">
            <div className="tp-error-icon">⏰</div>
            <h1>Registration Closed</h1>
            <p>
              Registration for <strong>{config.name}</strong> is currently closed.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (savedReg && !isEditing) {
    const canEditNow = Boolean(config.isActive && savedReg.canEdit !== false);
    const statusUpper = (savedReg.status || "PENDING").toUpperCase();
    const statusLabel =
      statusUpper === "VERIFIED" ? "Verified" : statusUpper === "REJECTED" ? "Rejected" : "Pending";
    const badgeClass =
      statusUpper === "VERIFIED"
        ? "tp-s-badge verified"
        : statusUpper === "REJECTED"
          ? "tp-s-badge rejected"
          : "tp-s-badge";
    const rosterRows = [
      { label: "IGL", ign: savedReg.iglName, id: savedReg.iglId, basicInfoUrl: savedReg.iglBasicInfoUrl },
      ...(savedReg.player2Ign || savedReg.player2Id || savedReg.player2BasicInfoUrl
        ? [{ label: "Player 2", ign: savedReg.player2Ign, id: savedReg.player2Id, basicInfoUrl: savedReg.player2BasicInfoUrl }]
        : []),
      ...(savedReg.player3Ign || savedReg.player3Id || savedReg.player3BasicInfoUrl
        ? [{ label: "Player 3", ign: savedReg.player3Ign, id: savedReg.player3Id, basicInfoUrl: savedReg.player3BasicInfoUrl }]
        : []),
      ...(savedReg.player4Ign || savedReg.player4Id || savedReg.player4BasicInfoUrl
        ? [{ label: "Player 4", ign: savedReg.player4Ign, id: savedReg.player4Id, basicInfoUrl: savedReg.player4BasicInfoUrl }]
        : []),
      ...savedReg.extraPlayers.map((ep, idx) => ({
        label: `Player ${5 + idx} (Sub)`,
        ign: ep.ign,
        id: ep.id,
        basicInfoUrl: ep.basicInfoUrl ?? null,
      })),
    ];

    const copyEditLink = () => {
      if (typeof window === "undefined" || !savedReg.editToken) return;
      const link = `${window.location.origin}/tournament/${config.slug}?edit=${savedReg.editToken}`;
      navigator.clipboard.writeText(link);
      toast.success("Edit roster link copied!");
    };

    return (
      <div
        className="tp-page"
        style={{
          ...themeVars(config.themeColor),
          "--bg-image": `url(${config.backgroundUrl || "/images/est-logo.jpg"})`,
        } as React.CSSProperties}
      >
        <div className="tp-bg-emblem" aria-hidden="true" />
        <Particles style={config.particleStyle} color={config.themeColor} />
        <div className="tp-center">
          <div className="tp-success-card">
            {savedReg.teamLogoUrl ? (
              <div className="tp-success-logo">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={savedReg.teamLogoUrl}
                  alt={savedReg.teamName}
                  crossOrigin={isRemoteImageUrl(savedReg.teamLogoUrl) ? "anonymous" : undefined}
                />
              </div>
            ) : (
              <div className="tp-success-icon">{statusUpper === "REJECTED" ? "!" : "✓"}</div>
            )}
            <h1>
              {statusUpper === "VERIFIED"
                ? "Registration Verified!"
                : statusUpper === "REJECTED"
                  ? "Registration Needs Attention"
                  : "Registration Received!"}
            </h1>
            <p>
              <strong>{savedReg.teamName}</strong> · {config.name}
            </p>

            <div className="tp-s-rows">
              <div className="tp-s-row">
                <span>Team</span>
                <strong>
                  {savedReg.teamName}
                  {savedReg.teamTag ? <code> [{savedReg.teamTag}]</code> : null}
                </strong>
              </div>
              {vis(fc, "state") && savedReg.state && (
                <div className="tp-s-row">
                  <span>State</span>
                  <strong>{savedReg.state}</strong>
                </div>
              )}
              {vis(fc, "utrNumber") && savedReg.utrNumber && (
                <div className="tp-s-row">
                  <span>UTR / Ref</span>
                  <code className="tp-s-utr">{savedReg.utrNumber}</code>
                </div>
              )}
              <div className="tp-s-row">
                <span>Status</span>
                <span className={badgeClass}>{statusLabel}</span>
              </div>
            </div>

            <div className="tp-s-roster">
              <div className="tp-s-roster-title">Registered Squad</div>
              {rosterRows.map((p) => (
                <div key={p.label} className="tp-s-roster-item">
                  <span>{p.label}</span>
                  <strong>
                    {p.ign || "—"}
                    {p.id ? <code>#{p.id}</code> : null}
                    {p.basicInfoUrl ? (
                      <a
                        href={p.basicInfoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="tp-ss-pill"
                      >
                        Basic Info SS ✓
                      </a>
                    ) : null}
                  </strong>
                </div>
              ))}
            </div>

            {canEditNow ? (
              <div className="tp-saved-actions">
                <button
                  type="button"
                  className="tp-btn-primary"
                  onClick={() => {
                    hydrateFromValues(savedReg);
                    setDeclaration(false);
                    setStep(0);
                    setIsEditing(true);
                  }}
                >
                  {statusUpper === "REJECTED" ? "Edit & Resubmit" : "Edit Roster"}
                </button>
                {savedReg.editToken && (
                  <button type="button" className="tp-btn-secondary" onClick={copyEditLink}>
                    Copy Private Edit Link
                  </button>
                )}
              </div>
            ) : (
              <div className="tp-locked-banner">
                {statusUpper === "REJECTED"
                  ? "Registration is closed — resubmission is now locked."
                  : "Registration is closed — roster editing is now locked."}
              </div>
            )}

            <p className="tp-s-note">
              Saved on this device so you won&apos;t register twice.
              {statusUpper === "REJECTED"
                ? " Update your details above and resubmit for verification."
                : statusUpper === "PENDING"
                  ? " We'll confirm verification via WhatsApp."
                  : ""}
            </p>
          </div>
        </div>
      </div>
    );
  }

  const cleanStr = (v: string | null | undefined) => (typeof v === "string" ? v.trim() : "");
  const hasOtherHeaderStats = Boolean(
    cleanStr(config.prizePool) || cleanStr(config.region) || cleanStr(config.deadline),
  );
  const infoBarItems = [
    cleanStr(config.prizePool) ? { label: "Prize Pool", value: cleanStr(config.prizePool), gold: true } : null,
    cleanStr(config.entryFee) && hasOtherHeaderStats
      ? { label: "Entry Fee", value: cleanStr(config.entryFee) }
      : null,
    cleanStr(config.region) ? { label: "Region", value: cleanStr(config.region) } : null,
    cleanStr(config.deadline) ? { label: "Deadline", value: cleanStr(config.deadline) } : null,
  ].filter((item): item is { label: string; value: string; gold?: boolean } => item !== null);

  const detailChips = [
    cleanStr(config.gameMode),
    cleanStr(config.dateRange),
    cleanStr(config.eligibility),
  ].filter(Boolean);

  const descriptionText = cleanStr(config.description);
  const eligibilityText = cleanStr(config.termsEligibility) || cleanStr(config.eligibility);
  const termsExtraText = cleanStr(config.termsExtra);
  const bonusText = cleanStr(config.bonusText);
  const showAboutSection = Boolean(descriptionText || (cleanStr(config.prizePool) && bonusText) || eligibilityText || termsExtraText);

  return (
    <div
      className="tp-page"
      style={{
        ...themeVars(config.themeColor),
        "--bg-image": `url(${config.backgroundUrl || "/images/est-logo.jpg"})`,
      } as React.CSSProperties}
    >
      <div className="tp-bg-emblem" aria-hidden="true" />
      <Particles style={config.particleStyle} color={config.themeColor} />

      <div className="tp-center">
        {/* Banner or Clean Compact Header */}
        {config.bannerUrl ? (
          <LoadingImage src={config.bannerUrl} alt={config.name} className="tp-banner" />
        ) : (
          <div className="tp-hero-head">
            <div className="tp-hero-emblem">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/images/est-logo.jpg" alt="EST" />
            </div>
            <div className="tp-hero-meta">
              <div className="tp-hero-top">
                <h1 className="tp-hero-title">{config.name}</h1>
                <span className="tp-hero-badge">
                  <span className="tp-hero-dot" />
                  Open
                </span>
              </div>
              {cleanStr(config.subtitle) && <p className="tp-hero-sub">{cleanStr(config.subtitle)}</p>}
            </div>
          </div>
        )}

        {/* Info Bar — only rendered when at least 1 stat exists */}
        {infoBarItems.length > 0 && (
          <div className="tp-info-bar">
            {infoBarItems.map((item, idx) => (
              <Fragment key={item.label}>
                {idx > 0 && <div className="tp-ib-sep" />}
                <div className="tp-ib-item">
                  <span className="tp-ib-label">{item.label}</span>
                  <span className={`tp-ib-val ${item.gold ? "gold" : ""}`}>{item.value}</span>
                </div>
              </Fragment>
            ))}
          </div>
        )}

        {bonusText && <p className="tp-bonus">{bonusText}</p>}

        {/* Quick Details — only rendered when at least 1 chip exists */}
        {detailChips.length > 0 && (
          <div className="tp-details">
            {detailChips.map((chip) => (
              <div key={chip} className="tp-fd-chip">{chip}</div>
            ))}
          </div>
        )}

        {/* About Section — only rendered when tournament has rich details */}
        {showAboutSection && (
          <div className="tp-about">
            {config.bannerUrl && (
              <h2 className="tp-about-title">
                {config.name} {cleanStr(config.subtitle) && <span>{cleanStr(config.subtitle)}</span>}
              </h2>
            )}
            {descriptionText && <p className="tp-about-text">{descriptionText}</p>}
            {(cleanStr(config.prizePool) || eligibilityText || termsExtraText) && (
              <div className="tp-about-grid">
                {cleanStr(config.prizePool) && (
                  <div className="tp-about-item">
                    <span className="tp-about-icon">💰</span>
                    <div>
                      <strong>Prize Pool</strong>
                      <span>
                        {cleanStr(config.prizePool)}
                        {bonusText ? ` ${bonusText}` : ""}
                      </span>
                    </div>
                  </div>
                )}
                {eligibilityText && (
                  <div className="tp-about-item">
                    <span className="tp-about-icon">📍</span>
                    <div>
                      <strong>Eligibility</strong>
                      <span>{eligibilityText}</span>
                    </div>
                  </div>
                )}
                {termsExtraText && (
                  <div className="tp-about-item">
                    <span className="tp-about-icon">⚠️</span>
                    <div>
                      <strong>Terms</strong>
                      <span>{termsExtraText}</span>
                    </div>
                  </div>
                )}
              </div>
            )}
            <p className="tp-about-cta">Ready to dominate? Fill out the registration below accurately to secure your slot!</p>
          </div>
        )}

        {/* ── Form ── */}
        <div className="tp-card">
          <h2 className="tp-card-title">
            {isResubmitting
              ? "Edit & Resubmit Registration"
              : isEditing
                ? "Edit Your Squad Roster"
                : "Register Your Squad"}
          </h2>

          {isEditing && (
            <div className="tp-autofill-bar">
              <span>
                {isResubmitting
                  ? "Registration rejected — update details & payment, then resubmit"
                  : "Editing saved team — payment stays verified"}
              </span>
              <div className="tp-autofill-bar-actions">
                <button
                  type="button"
                  className="tp-autofill-link"
                  onClick={() => {
                    if (savedReg) hydrateFromValues(savedReg);
                    setIsEditing(false);
                    setStep(0);
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {!isEditing && autoFilledProfile && (
            <div className="tp-autofill-bar">
              <span>
                ✓ Squad loaded{autoFilledProfile.teamName ? ` (${autoFilledProfile.teamName})` : ""}
              </span>
              <div className="tp-autofill-bar-actions">
                {step > 0 && (
                  <button type="button" className="tp-autofill-link" onClick={() => goToStep(0)}>
                    Edit Squad
                  </button>
                )}
                <button type="button" className="tp-autofill-clear" onClick={handleClearSavedProfile}>
                  Clear
                </button>
              </div>
            </div>
          )}

          {/* Steps */}
          <div className="tp-steps" ref={stepsRef}>
            {activeStepLabels.map((t, i) => {
              const canJump = isEditing || Boolean(autoFilledProfile) || i < step;
              return (
                <div
                  key={t}
                  className={`tp-stp ${i < step ? "done" : ""} ${i === step ? "cur" : ""}`}
                  style={canJump ? { cursor: "pointer" } : undefined}
                  onClick={() => {
                    if (canJump) goToStep(i);
                  }}
                >
                  <div className="tp-stp-dot">
                    {i < step ? (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    ) : (
                      <span>{i + 1}</span>
                    )}
                  </div>
                  <span className="tp-stp-label">{t}</span>
                </div>
              );
            })}
            <div className="tp-stp-track">
              <div className="tp-stp-fill" style={{ width: `${(step / Math.max(activeSteps.length - 1, 1)) * 100}%` }} />
            </div>
          </div>

          <form
            id="tp-reg-form"
            ref={formRef}
            onFocusCapture={handleFormFocusCapture}
            onSubmit={(e) => {
              e.preventDefault();
              if (step < activeSteps.length - 1) goToStep(step + 1);
              else handleSubmit();
            }}
          >
            {/* ── STEP: Team ── */}
            {activeStepKey === "team" && (
              <div className="tp-form-step">
                {vis(fc, "state") && (
                  <div className="tp-field">
                    <FieldLabel text="State" fieldKey="state" fc={fc} />
                    <div className="tp-state-grid">
                      {states.map((s) => (
                        <button key={s} type="button" className={`tp-st-chip ${state === s ? "sel" : ""}`} onClick={() => setState(s)}>
                          <span className="tp-st-radio" />
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {vis(fc, "teamName") && (
                  <div className="tp-field">
                    <FieldLabel text="Team Name" fieldKey="teamName" fc={fc} />
                    <input id="tn" className="tp-fi" placeholder="Your squad name" value={teamName} onChange={(e) => setTeamName(e.target.value)} />
                  </div>
                )}
                {vis(fc, "teamTag") && (
                  <div className="tp-field">
                    <FieldLabel text="Team Tag" fieldKey="teamTag" fc={fc} />
                    <input
                      id="ttag"
                      className="tp-fi"
                      maxLength={5}
                      style={{ textTransform: "uppercase", letterSpacing: "0.08em", fontWeight: 700 }}
                      placeholder="2–5 chars ALL CAPS (e.g. GODL)"
                      value={teamTag}
                      onChange={(e) => setTeamTag(sanitizeTeamTag(e.target.value))}
                    />
                  </div>
                )}
                {vis(fc, "teamLogo") && (
                  <div className="tp-field">
                    <FieldLabel text="Team Logo" fieldKey="teamLogo" fc={fc} />
                    <FileZone
                      id="tl"
                      label="Upload logo"
                      hint="PNG, JPG, WEBP · auto-optimized (max 10 MB)"
                      accept="image/*"
                      file={teamLogo}
                      onFile={setTeamLogo}
                      existingUrl={existingTeamLogoUrl}
                      existingLabel="Saved team logo"
                      onClearExisting={() => setExistingTeamLogoUrl(null)}
                      maxMB={10}
                      isLogo
                    />
                  </div>
                )}
              </div>
            )}

            {/* ── STEP: IGL ── */}
            {activeStepKey === "igl" && (
              <div className="tp-form-step">
                <div className="tp-row2">
                  {vis(fc, "iglName") && (
                    <div className="tp-field">
                      <FieldLabel text="In-Game Name" fieldKey="iglName" fc={fc} />
                      <input className="tp-fi" placeholder="IGN" value={iglName} onChange={(e) => setIglName(e.target.value)} />
                    </div>
                  )}
                  {vis(fc, "iglId") && (
                    <div className="tp-field">
                      <FieldLabel text="BGMI Player ID" fieldKey="iglId" fc={fc} />
                      <input className="tp-fi" placeholder="Numeric ID" value={iglId} onChange={(e) => setIglId(e.target.value)} />
                    </div>
                  )}
                </div>
                {vis(fc, "basicInfoSs") && (
                  <div className="tp-field">
                    <FieldLabel text="Basic Info SS" fieldKey="basicInfoSs" fc={fc} />
                    <FileZone
                      id="igl-ss"
                      label="Upload Basic Info SS"
                      hint="In-game profile screenshot showing IGN & BGMI ID"
                      accept="image/*"
                      file={iglBasicInfoUpload.file}
                      onFile={iglBasicInfoUpload.selectFile}
                      existingUrl={existingIglBasicInfoUrl}
                      existingLabel="Saved Basic Info SS"
                      onClearExisting={() => setExistingIglBasicInfoUrl(null)}
                      maxMB={10}
                      compact
                    />
                  </div>
                )}
                {vis(fc, "whatsapp") && (
                  <div className="tp-field">
                    <FieldLabel text="WhatsApp Number" fieldKey="whatsapp" fc={fc} />
                    <input className="tp-fi" type="tel" placeholder="+91 XXXXX XXXXX" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} />
                  </div>
                )}
                {vis(fc, "email") && (
                  <div className="tp-field">
                    <FieldLabel text="Email" fieldKey="email" fc={fc} />
                    <input className="tp-fi" type="email" placeholder="your@email.com" value={email} onChange={(e) => setEmail(e.target.value)} />
                  </div>
                )}
              </div>
            )}

            {activeStepKey === "squad" && (
              <div className="tp-form-step">
                {/* Max 5 total: IGL + Player 2-4 + 1 sub */}
                {[
                  { id: "p2-ss", l: "Player 2", ig: p2Ign, sI: setP2Ign, pi: p2Id, sP: setP2Id, up: p2BasicInfoUpload, ex: existingP2BasicInfoUrl, sEx: setExistingP2BasicInfoUrl },
                  { id: "p3-ss", l: "Player 3", ig: p3Ign, sI: setP3Ign, pi: p3Id, sP: setP3Id, up: p3BasicInfoUpload, ex: existingP3BasicInfoUrl, sEx: setExistingP3BasicInfoUrl },
                  { id: "p4-ss", l: "Player 4", ig: p4Ign, sI: setP4Ign, pi: p4Id, sP: setP4Id, up: p4BasicInfoUpload, ex: existingP4BasicInfoUrl, sEx: setExistingP4BasicInfoUrl },
                ].map((p, idx) => (
                  <div key={p.l} className="tp-player-block">
                    <span className="tp-pb-label">{p.l}</span>
                    <div className="tp-row2">
                      {vis(fc, "squadNames") && (
                        <input
                          className="tp-fi"
                          placeholder="In-Game Name"
                          value={p.ig}
                          onChange={(e) => {
                            p.sI(e.target.value);
                            if (idx === 2 && e.target.value.trim() && extraPlayers.length === 0) {
                              setExtraPlayers([{ ign: "", id: "" }]);
                            }
                          }}
                        />
                      )}
                      {vis(fc, "squadIds") && (
                        <input
                          className="tp-fi"
                          placeholder="BGMI ID"
                          value={p.pi}
                          onChange={(e) => {
                            p.sP(e.target.value);
                            if (idx === 2 && e.target.value.trim() && extraPlayers.length === 0 && !vis(fc, "squadNames")) {
                              setExtraPlayers([{ ign: "", id: "" }]);
                            }
                          }}
                        />
                      )}
                    </div>
                    {vis(fc, "basicInfoSs") && (
                      <div style={{ marginTop: "8px" }}>
                        <FileZone
                          id={p.id}
                          label={req(fc, "basicInfoSs") ? "Upload Basic Info SS *" : "Upload Basic Info SS (optional)"}
                          hint="In-game profile screenshot showing IGN & BGMI ID"
                          accept="image/*"
                          file={p.up.file}
                          onFile={p.up.selectFile}
                          existingUrl={p.ex}
                          existingLabel="Saved Basic Info SS"
                          onClearExisting={() => p.sEx(null)}
                          maxMB={10}
                          compact
                        />
                      </div>
                    )}
                  </div>
                ))}
                {extraPlayers.map((ep, idx) => (
                  <div key={`extra-${idx}`} className="tp-player-block" style={{ animation: "fadeSlideIn 200ms ease" }}>
                    <div className="tp-pb-label" style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <span>Player {5 + idx}</span>
                      <button
                        type="button"
                        onClick={() => {
                          p5BasicInfoUpload.selectFile(null);
                          setExtraPlayers((prev) => prev.filter((_, i) => i !== idx));
                        }}
                        style={{ background: "none", border: "none", color: "var(--tp-muted)", fontSize: "12px", cursor: "pointer", padding: "2px 6px", opacity: 0.6 }}
                      >
                        ✕
                      </button>
                    </div>
                    <div className="tp-row2">
                      {vis(fc, "squadNames") && (
                        <input
                          className="tp-fi"
                          placeholder="In-Game Name"
                          value={ep.ign}
                          onChange={(e) => {
                            const v = e.target.value;
                            setExtraPlayers((prev) => prev.map((p, i) => (i === idx ? { ...p, ign: v } : p)));
                            if (idx === extraPlayers.length - 1 && v.trim() && extraPlayers.length < 1) {
                              setExtraPlayers((prev) => [...prev, { ign: "", id: "" }]);
                            }
                          }}
                          onBlur={() => {
                            setExtraPlayers((prev) => {
                              const cleaned = [...prev];
                              while (
                                cleaned.length > 0 &&
                                !cleaned[cleaned.length - 1].ign.trim() &&
                                !cleaned[cleaned.length - 1].id.trim() &&
                                !cleaned[cleaned.length - 1].basicInfoUrl &&
                                !p5BasicInfoUpload.file
                              ) {
                                cleaned.pop();
                              }
                              return cleaned;
                            });
                          }}
                        />
                      )}
                      {vis(fc, "squadIds") && (
                        <input
                          className="tp-fi"
                          placeholder="BGMI ID"
                          value={ep.id}
                          onChange={(e) => {
                            const v = e.target.value;
                            setExtraPlayers((prev) => prev.map((p, i) => (i === idx ? { ...p, id: v } : p)));
                            if (!vis(fc, "squadNames") && idx === extraPlayers.length - 1 && v.trim() && extraPlayers.length < 1) {
                              setExtraPlayers((prev) => [...prev, { ign: "", id: "" }]);
                            }
                          }}
                          onBlur={() => {
                            if (!vis(fc, "squadNames")) {
                              setExtraPlayers((prev) => {
                                const cleaned = [...prev];
                                while (
                                  cleaned.length > 0 &&
                                  !cleaned[cleaned.length - 1].ign.trim() &&
                                  !cleaned[cleaned.length - 1].id.trim() &&
                                  !cleaned[cleaned.length - 1].basicInfoUrl &&
                                  !p5BasicInfoUpload.file
                                ) {
                                  cleaned.pop();
                                }
                                return cleaned;
                              });
                            }
                          }}
                        />
                      )}
                    </div>
                    {vis(fc, "basicInfoSs") && (
                      <div style={{ marginTop: "8px" }}>
                        <FileZone
                          id={`p${5 + idx}-ss`}
                          label={
                            req(fc, "basicInfoSs") && (ep.ign.trim() || ep.id.trim())
                              ? "Upload Basic Info SS *"
                              : "Upload Basic Info SS (optional)"
                          }
                          hint="In-game profile screenshot showing IGN & BGMI ID"
                          accept="image/*"
                          file={p5BasicInfoUpload.file}
                          onFile={p5BasicInfoUpload.selectFile}
                          existingUrl={ep.basicInfoUrl ?? null}
                          existingLabel="Saved Basic Info SS"
                          onClearExisting={() =>
                            setExtraPlayers((prev) =>
                              prev.map((p, i) => (i === idx ? { ign: p.ign, id: p.id } : p)),
                            )
                          }
                          maxMB={10}
                          compact
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* ── STEP: Payment ── */}
            {activeStepKey === "pay" && (
              <div className="tp-form-step">
                {/* Full-size QR + UPI */}
                {(config.qrImageUrl || config.upiId) && (
                  <div className="tp-qr-section">
                    {config.qrImageUrl && (
                      <div className="tp-qr-wrap">
                        <LoadingImage src={config.qrImageUrl} alt="Payment QR" className="tp-qr-img" />
                      </div>
                    )}
                    <div className="tp-qr-bottom">
                      {config.upiId && (
                        <div className="tp-qr-upi-row">
                          <code>{config.upiId}</code>
                          <button
                            type="button"
                            className="tp-copy-btn"
                            onClick={() => {
                              navigator.clipboard.writeText(config.upiId!);
                              toast.success("UPI ID copied!");
                            }}
                          >
                            Copy
                          </button>
                        </div>
                      )}
                      {config.entryFee && (
                        <span className="tp-qr-amt">
                          Fee: <strong>{config.entryFee}</strong>
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {vis(fc, "utrNumber") && (
                  <div className="tp-field">
                    <div className="tp-fl-row">
                      <FieldLabel text="12-Digit UPI Transaction ID / UTR" fieldKey="utrNumber" fc={fc} />
                      <button
                        type="button"
                        className={`tp-hint-btn ${shaking && req(fc, "utrNumber") && !/^\d{12}$/.test(utrNumber.trim()) ? "tp-glow" : ""}`}
                        onClick={() => setShowUtrHelp(true)}
                      >
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="12" cy="12" r="10" />
                          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
                          <line x1="12" y1="17" x2="12.01" y2="17" />
                        </svg>
                        Where to find?
                      </button>
                    </div>
                    <input
                      id="utr"
                      className={`tp-fi tp-utr-input ${shaking && req(fc, "utrNumber") && !/^\d{12}$/.test(utrNumber.trim()) ? "tp-shake" : ""}`}
                      placeholder="Enter 12-digit UTR (e.g. 664195439987)"
                      value={utrNumber}
                      maxLength={12}
                      inputMode="numeric"
                      onChange={(e) => setUtrNumber(e.target.value.replace(/\D/g, "").slice(0, 12))}
                    />
                    <div className="tp-utr-counter-row">
                      <span className="tp-utr-pending">Must be 12 digits</span>
                      <span className={`tp-utr-count ${utrNumber.length === 12 ? "done" : ""}`}>{utrNumber.length}/12</span>
                    </div>
                  </div>
                )}

                {vis(fc, "paymentProof") && (
                  <div className={`tp-field ${shaking && req(fc, "paymentProof") && !hasPaymentProof ? "tp-shake-wrap" : ""}`}>
                    <FieldLabel text="Payment Screenshot" fieldKey="paymentProof" fc={fc} />
                    <FileZone
                      id="pp"
                      label="Upload payment screenshot"
                      hint="PNG, JPG · max 10 MB"
                      accept="image/*"
                      file={paymentProof}
                      onFile={setPaymentProof}
                      existingUrl={isResubmitting ? existingPaymentProofUrl : null}
                      existingLabel="Saved payment proof"
                      onClearExisting={() => setExistingPaymentProofUrl(null)}
                      maxMB={10}
                      compact
                    />
                  </div>
                )}

                <label className={`tp-decl ${shaking && !declaration ? "tp-shake" : ""}`}>
                  <input type="checkbox" checked={declaration} onChange={(e) => setDeclaration(e.target.checked)} />
                  <span className="tp-decl-box" />
                  <span className="tp-decl-text">
                    I confirm all details are accurate and all players are eligible representatives of the selected state. False info may lead to disqualification.
                  </span>
                </label>
              </div>
            )}
          </form>
        </div>

        {/* Terms */}
        {(cleanStr(config.termsEligibility) || cleanStr(config.termsDates) || termsExtraText) && (
          <div className="tp-terms">
            {cleanStr(config.termsEligibility) && (
              <div className="tp-term-block">
                <strong>Eligibility</strong>
                <span>{cleanStr(config.termsEligibility)}</span>
              </div>
            )}
            {cleanStr(config.termsDates) && (
              <div className="tp-term-block">
                <strong>Dates</strong>
                <span>{cleanStr(config.termsDates)}</span>
              </div>
            )}
            {termsExtraText && (
              <div className="tp-term-block">
                <strong>Terms</strong>
                <span>{termsExtraText}</span>
              </div>
            )}
          </div>
        )}

        {cleanStr(config.footerText) && <footer className="tp-foot">{cleanStr(config.footerText)}</footer>}
      </div>

      {/* ── Fixed Bottom Action Dock (Always anchored to bottom of display) ── */}
      <div className="tp-form-dock">
        <div className="tp-form-dock-inner">
          {!canNextForStep() && getStepHints().length > 0 && shaking && (
            <div className="tp-hints">
              {getStepHints().map((h) => (
                <span key={h} className="tp-hint">
                  • {h}
                </span>
              ))}
            </div>
          )}

          <div className="tp-form-btns">
            {step > 0 && (
              <button type="button" className="tp-btn-secondary" onClick={() => goToStep(step - 1)}>
                ← Back
              </button>
            )}
            <div style={{ position: "relative", flex: 1 }}>
              <button
                type="submit"
                form="tp-reg-form"
                className={`tp-btn-primary ${!canNextForStep() ? "off" : ""}`}
                disabled={!canNextForStep() || submitting}
                style={{ width: "100%" }}
              >
                {submitting
                  ? isResubmitting
                    ? "Resubmitting…"
                    : isEditing
                      ? "Saving…"
                      : "Submitting…"
                  : step < activeSteps.length - 1
                    ? "Continue →"
                    : isResubmitting
                      ? "Resubmit Registration"
                      : isEditing
                        ? "Save Roster Changes"
                        : "Submit Registration"}
              </button>
              {!canNextForStep() && !submitting && (
                <div
                  style={{ position: "absolute", inset: 0, cursor: "pointer", zIndex: 2 }}
                  onClick={() => {
                    setShaking(true);
                    requestAnimationFrame(() => {
                      const target =
                        formRef.current?.querySelector(".tp-shake, .tp-shake-wrap, .tp-glow") ||
                        formRef.current?.querySelector(".tp-decl") ||
                        formRef.current?.lastElementChild;
                      target?.scrollIntoView({ behavior: "smooth", block: "center" });
                    });
                    setTimeout(() => setShaking(false), 1400);
                  }}
                />
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ── Quick State Selection Popup (for returning saved squads missing State) ── */}
      {showStatePrompt && (
        <div className="tp-utr-modal-overlay" onClick={() => setShowStatePrompt(false)}>
          <div className="tp-utr-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="tp-utr-modal-head">
              <div>
                <h3 className="tp-utr-modal-title">Select Your State</h3>
                <p className="tp-utr-modal-sub">
                  Squad <strong>{teamName || "roster"}</strong> loaded from your last registration — pick a state to continue in 1 tap.
                </p>
              </div>
              <button type="button" className="tp-utr-modal-close" onClick={() => setShowStatePrompt(false)} aria-label="Close">
                ✕
              </button>
            </div>
            <div className="tp-utr-modal-body">
              <div className="tp-state-grid">
                {states.map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={`tp-st-chip ${state === s ? "sel" : ""}`}
                    onClick={() => handleQuickStateSelect(s)}
                  >
                    <span className="tp-st-radio" />
                    {s}
                  </button>
                ))}
              </div>
            </div>
            <div className="tp-utr-modal-foot">
              <button
                type="button"
                className="tp-btn-secondary"
                style={{ width: "100%" }}
                onClick={() => {
                  setShowStatePrompt(false);
                  setStep(0);
                }}
              >
                Edit Full Squad Form Instead
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── UTR Visual Guide Modal ── */}
      {showUtrHelp && (
        <div className="tp-utr-modal-overlay" onClick={() => setShowUtrHelp(false)}>
          <div className="tp-utr-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="tp-utr-modal-head">
              <div>
                <h3 className="tp-utr-modal-title">12-Digit UPI Transaction ID</h3>
                <p className="tp-utr-modal-sub">Look for the 12 digits shown on your receipt</p>
              </div>
              <button type="button" className="tp-utr-modal-close" onClick={() => setShowUtrHelp(false)} aria-label="Close">
                ✕
              </button>
            </div>
            <div className="tp-utr-modal-body">
              <div className="tp-utr-app-bar">
                <span className="tp-app-tag">
                  <b>GPay:</b> UPI transaction ID
                </span>
                <span className="tp-app-tag">
                  <b>PhonePe:</b> UTR
                </span>
                <span className="tp-app-tag">
                  <b>Paytm:</b> UPI Ref No.
                </span>
              </div>
              <div className="tp-utr-sample-wrap">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/images/upi-id-guide.png" alt="UPI transaction ID receipt example" className="tp-utr-sample-img" />
              </div>
            </div>
            <div className="tp-utr-modal-foot">
              <button type="button" className="tp-btn-primary tp-utr-got-it" onClick={() => setShowUtrHelp(false)}>
                Got It
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
