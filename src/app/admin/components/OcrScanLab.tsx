"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { authFetch } from "@/lib/authFetch";
import {
  ADMIN_RETEST_MODELS,
  buildAssignedOcrPreview,
  type OcrAccuracyIssue,
  type OcrDiffSummary,
  type OcrRetestRun,
  type OcrSampleImageEntry,
} from "@/lib/ocrAccuracy";
import { createOcrRunId, formatDurationMs } from "@/lib/ocrDiagnostics";
import type { RawGeminiOutput } from "@/lib/ocrMerge";
import { generateDirectPrompt, generateSingleMatchPrompt } from "@/lib/prompt";
import type { PointSystem, Team } from "@/lib/types";
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  FlaskConical,
  Loader2,
  Moon,
  Play,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";

interface SampleSummaryRow {
  id: string;
  runId: string;
  userId: string;
  userEmail: string;
  tournamentId: string | null;
  tournamentName: string | null;
  teamCount: number;
  imageCount: number;
  uploadedImageCount: number;
  model: string;
  strategy: string;
  status: string;
  durationMs: number;
  errorMessage: string | null;
  retestCount: number;
  errorIssueCount: number;
  warningIssueCount: number;
  adminNotes: string | null;
  createdAt: string;
}

interface SampleDetailRecord {
  id: string;
  runId: string;
  userId: string;
  userEmail: string;
  tournamentId: string | null;
  tournamentName: string | null;
  teamsSnapshot: Team[];
  pointSystem: PointSystem | null;
  images: OcrSampleImageEntry[];
  imageCount: number;
  model: string;
  strategy: string;
  status: string;
  durationMs: number;
  rawOutput: string | null;
  parsedOutput: RawGeminiOutput | null;
  errorMessage: string | null;
  retestHistory: OcrRetestRun[] | null;
  adminNotes: string | null;
  createdAt: string;
  updatedAt: string;
  issues: OcrAccuracyIssue[];
}

interface ArchivedTournamentRow {
  id: string;
  originalId: string;
  userId: string;
  userEmail: string;
  name: string;
  teamCount: number;
  matchesDetected: number;
  deletedAt: string;
  data: {
    teams?: Team[];
    geminiData?: RawGeminiOutput;
    pointSystem?: PointSystem;
    assignments?: Record<string, string>;
  };
}

function isPeakScrimIst(iso: string): boolean {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return false;
  // IST = UTC + 5:30 -> peak late-scrim window 19:30 to 02:30 IST
  const utcMinutes = date.getUTCHours() * 60 + date.getUTCMinutes();
  const istMinutes = (utcMinutes + 330) % 1440;
  return istMinutes >= 19 * 60 + 30 || istMinutes <= 2 * 60 + 30;
}

function formatIstStamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  } catch {
    return iso;
  }
}

function buildProxyFetchUrl(url: string): string {
  if (url.startsWith("/")) return url;
  return `/api/image-proxy?url=${encodeURIComponent(url)}`;
}

async function encodeImageUrlToBase64(
  url: string,
  maxSide: number,
  quality: number,
): Promise<{ mimeType: string; dataBase64: string }> {
  const res = await fetch(buildProxyFetchUrl(url));
  if (!res.ok) throw new Error(`Failed to load image (${res.status})`);
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const longest = Math.max(img.width, img.height);
        const scale = Math.min(1, maxSide / longest);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          reject(new Error("Canvas unavailable"));
          return;
        }
        ctx.imageSmoothingEnabled = scale < 1;
        if (scale < 1) ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (outBlob) => {
            URL.revokeObjectURL(objectUrl);
            if (!outBlob) {
              reject(new Error("JPEG encode failed"));
              return;
            }
            const reader = new FileReader();
            reader.onload = () => {
              const result = String(reader.result || "");
              const comma = result.indexOf(",");
              resolve({
                mimeType: "image/jpeg",
                dataBase64: comma >= 0 ? result.slice(comma + 1) : result,
              });
            };
            reader.onerror = () => reject(new Error("Read failed"));
            reader.readAsDataURL(outBlob);
          },
          "image/jpeg",
          quality,
        );
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Image decode failed"));
    };
    img.src = objectUrl;
  });
}

export default function OcrScanLab({
  initialRunId,
  refreshTrigger = 0,
}: {
  initialRunId?: string | null;
  refreshTrigger?: number;
}) {
  const [subView, setSubView] = useState<"scans" | "deleted">("scans");
  const [days, setDays] = useState(30);
  const [search, setSearch] = useState("");
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [loadingList, setLoadingList] = useState(true);
  const [samples, setSamples] = useState<SampleSummaryRow[]>([]);
  const [archived, setArchived] = useState<ArchivedTournamentRow[]>([]);

  // Detail inspector state
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detail, setDetail] = useState<SampleDetailRecord | null>(null);
  const [selectedImageIndices, setSelectedImageIndices] = useState<Set<number>>(new Set());
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  // Re-test config state
  const [model, setModel] = useState("best-accuracy");
  const [customModel, setCustomModel] = useState("");
  const [thinkingLevel, setThinkingLevel] = useState<"auto" | "MINIMAL" | "LOW" | "MEDIUM" | "HIGH">("MEDIUM");
  const [resolutionMode, setResolutionMode] = useState<"original" | "prod-1600" | "hd-2200">("original");
  const [promptMode, setPromptMode] = useState<"direct" | "single-match" | "custom">("direct");
  const [customPrompt, setCustomPrompt] = useState("");
  const [includeRoster, setIncludeRoster] = useState(true);
  const [runningRetest, setRunningRetest] = useState(false);
  const [retestStatusText, setRetestStatusText] = useState("");

  // Active comparison tab: "original" or a retest run id
  const [activeRunView, setActiveRunView] = useState<string>("original");
  const [selectedMatchFilter, setSelectedMatchFilter] = useState<number | null>(null);
  const [showRawJson, setShowRawJson] = useState(false);
  const [notesDraft, setNotesDraft] = useState("");
  const [savingNotes, setSavingNotes] = useState(false);

  // Direct Admin Test Upload Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [uploadTestFiles, setUploadTestFiles] = useState<File[]>([]);
  const [uploadTestName, setUploadTestName] = useState("Admin Accuracy Test");
  const [uploadTestTeamsJson, setUploadTestTeamsJson] = useState("");
  const [creatingTest, setCreatingTest] = useState(false);
  const adminFileInputRef = useRef<HTMLInputElement>(null);

  // Archived tournament inspector
  const [expandedArchivedId, setExpandedArchivedId] = useState<string | null>(null);

  const fetchList = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await authFetch(`/api/admin/ocr-samples?days=${days}&limit=80`);
      if (!res.ok) {
        toast.error("Failed to load Scan Lab samples");
        setLoadingList(false);
        return;
      }
      const data = (await res.json()) as {
        samples?: SampleSummaryRow[];
        archivedTournaments?: ArchivedTournamentRow[];
      };
      setSamples(data.samples ?? []);
      setArchived(data.archivedTournaments ?? []);
    } catch {
      toast.error("Failed to load Scan Lab samples");
    }
    setLoadingList(false);
  }, [days]);

  const openSampleDetail = useCallback(async (id: string) => {
    setSelectedId(id);
    setLoadingDetail(true);
    setSelectedMatchFilter(null);
    setShowRawJson(false);
    try {
      const res = await authFetch(`/api/admin/ocr-samples/${id}`);
      if (!res.ok) {
        toast.error("Failed to load scan details");
        setLoadingDetail(false);
        return;
      }
      const data = (await res.json()) as { sample: SampleDetailRecord };
      const s = data.sample;
      setDetail(s);
      setNotesDraft(s.adminNotes ?? "");
      const validIndices = (Array.isArray(s.images) ? s.images : [])
        .filter((img) => Boolean(img?.url))
        .map((img) => img.index);
      setSelectedImageIndices(new Set(validIndices));
      const retests = Array.isArray(s.retestHistory) ? s.retestHistory : [];
      setActiveRunView(retests[0]?.id ?? "original");
      const teams = Array.isArray(s.teamsSnapshot) ? s.teamsSnapshot : [];
      setCustomPrompt(generateDirectPrompt(teams));
    } catch {
      toast.error("Could not load scan sample");
    }
    setLoadingDetail(false);
  }, []);

  useEffect(() => {
    void fetchList();
  }, [fetchList, refreshTrigger]);

  useEffect(() => {
    if (!initialRunId || samples.length === 0) return;
    const match = samples.find((s) => s.runId === initialRunId);
    if (match && match.id !== selectedId) {
      void openSampleDetail(match.id);
    }
  }, [initialRunId, samples, selectedId, openSampleDetail]);

  const handlePromptPresetChange = (mode: "direct" | "single-match" | "custom") => {
    setPromptMode(mode);
    if (!detail) return;
    const teams = includeRoster && Array.isArray(detail.teamsSnapshot) ? detail.teamsSnapshot : [];
    if (mode === "direct") {
      setCustomPrompt(generateDirectPrompt(teams));
    } else if (mode === "single-match") {
      setCustomPrompt(generateSingleMatchPrompt(teams, Math.max(1, selectedImageIndices.size)));
    }
  };

  const executeSingleRetest = async (overrideModel?: string, overrideThinking?: typeof thinkingLevel) => {
    if (!detail) return;
    const chosenImages = (detail.images ?? [])
      .filter((img) => Boolean(img.url) && selectedImageIndices.has(img.index))
      .sort((a, b) => a.index - b.index);
    if (chosenImages.length === 0) {
      toast.error("Select at least one screenshot");
      return;
    }

    const effectiveModel = overrideModel || customModel.trim() || model;
    const effectiveThinking = overrideThinking || thinkingLevel;

    let clientPreparedParts:
      | Array<{ index: number; mimeType: string; dataBase64: string }>
      | undefined;

    if (resolutionMode !== "original") {
      setRetestStatusText(`Encoding ${chosenImages.length} images (${resolutionMode})…`);
      const maxSide = resolutionMode === "hd-2200" ? 2200 : 1600;
      const quality = resolutionMode === "hd-2200" ? 0.92 : 0.85;
      clientPreparedParts = await Promise.all(
        chosenImages.map(async (img) => {
          const encoded = await encodeImageUrlToBase64(img.url, maxSide, quality);
          return { index: img.index, ...encoded };
        }),
      );
    }

    setRetestStatusText(`Running ${effectiveModel} (${effectiveThinking})…`);
    const res = await authFetch(`/api/admin/ocr-samples/${detail.id}/retest`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: effectiveModel,
        thinkingLevel: effectiveThinking,
        promptMode,
        customPrompt: promptMode === "custom" ? customPrompt : undefined,
        includeRoster,
        resolutionMode,
        imageIndices: chosenImages.map((i) => i.index),
        ...(clientPreparedParts ? { clientPreparedParts } : {}),
      }),
    });

    const data = (await res.json()) as {
      ok?: boolean;
      run?: OcrRetestRun;
      error?: string;
    };

    if (!res.ok || !data.run) {
      if (data.run) {
        setDetail((prev) =>
          prev
            ? { ...prev, retestHistory: [data.run!, ...(prev.retestHistory ?? [])] }
            : prev,
        );
      }
      throw new Error(data.error || `Re-test failed (${res.status})`);
    }

    setDetail((prev) => {
      if (!prev) return prev;
      const nextHistory = [data.run!, ...(prev.retestHistory ?? [])].slice(0, 15);
      return { ...prev, retestHistory: nextHistory };
    });
    setActiveRunView(data.run.id);
    setSelectedMatchFilter(null);
    return data.run;
  };

  const handleRunRetest = async () => {
    if (!detail || runningRetest) return;
    setRunningRetest(true);
    try {
      const run = await executeSingleRetest();
      if (run) {
        toast.success(`Re-tested with ${run.model} in ${formatDurationMs(run.durationMs)}`);
        void fetchList();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Re-test failed");
    } finally {
      setRunningRetest(false);
      setRetestStatusText("");
    }
  };

  const handleBenchmarkTopModels = async () => {
    if (!detail || runningRetest) return;
    setRunningRetest(true);
    const benchmarkTargets: Array<{ model: string; thinking: typeof thinkingLevel }> = [
      { model: "gemini-3-flash-preview", thinking: "MEDIUM" },
      { model: "gemini-2.5-pro", thinking: "HIGH" },
      { model: "gemini-2.5-flash", thinking: "MEDIUM" },
    ];
    let wins = 0;
    try {
      for (const target of benchmarkTargets) {
        try {
          setRetestStatusText(`Benchmarking ${target.model} (${target.thinking})…`);
          const run = await executeSingleRetest(target.model, target.thinking);
          if (run) wins++;
        } catch (err) {
          toast.error(`${target.model}: ${err instanceof Error ? err.message : "failed"}`);
        }
      }
      if (wins > 0) {
        toast.success(`Completed ${wins}/${benchmarkTargets.length} benchmark runs`);
        void fetchList();
      }
    } finally {
      setRunningRetest(false);
      setRetestStatusText("");
    }
  };

  const handleSaveNotes = async () => {
    if (!detail) return;
    setSavingNotes(true);
    try {
      const res = await authFetch(`/api/admin/ocr-samples/${detail.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ adminNotes: notesDraft }),
      });
      if (!res.ok) throw new Error("Save failed");
      setDetail((prev) => (prev ? { ...prev, adminNotes: notesDraft } : prev));
      toast.success("Notes saved");
    } catch {
      toast.error("Could not save notes");
    }
    setSavingNotes(false);
  };

  const handleDeleteSample = async (id: string) => {
    try {
      const res = await authFetch(`/api/admin/ocr-samples/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Delete failed");
      toast.success("Sample & images deleted");
      if (selectedId === id) {
        setSelectedId(null);
        setDetail(null);
      }
      setSamples((prev) => prev.filter((s) => s.id !== id));
    } catch {
      toast.error("Failed to delete sample");
    }
  };

  const handleDeleteArchived = async (archivedId: string) => {
    try {
      const res = await authFetch(`/api/admin/ocr-samples?archivedId=${encodeURIComponent(archivedId)}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("Delete failed");
      setArchived((prev) => prev.filter((a) => a.id !== archivedId));
      toast.success("Deleted archived tournament");
    } catch {
      toast.error("Failed to delete archive");
    }
  };

  const handleCreateAdminSample = async () => {
    if (uploadTestFiles.length === 0) {
      toast.error("Pick screenshots first");
      return;
    }
    let parsedTeams: Team[] = [];
    if (uploadTestTeamsJson.trim()) {
      try {
        const raw = JSON.parse(uploadTestTeamsJson.trim());
        parsedTeams = Array.isArray(raw) ? raw : [];
      } catch {
        toast.error("Teams JSON is invalid");
        return;
      }
    }

    setCreatingTest(true);
    const newRunId = `adm-${createOcrRunId()}`;
    try {
      const uploaded: OcrSampleImageEntry[] = [];
      for (let i = 0; i < uploadTestFiles.length; i++) {
        const file = uploadTestFiles[i];
        const fd = new FormData();
        fd.append("file", file, file.name);
        fd.append("runId", newRunId);
        fd.append("index", String(i));
        const upRes = await authFetch("/api/ocr/samples/upload", { method: "POST", body: fd });
        if (!upRes.ok) {
          const errBody = await upRes.json().catch(() => ({}));
          throw new Error(errBody.error || `Upload failed for ${file.name}`);
        }
        const upData = (await upRes.json()) as { image: OcrSampleImageEntry };
        uploaded.push({ ...upData.image, index: i });
      }

      const saveRes = await authFetch("/api/ocr/samples", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          runId: newRunId,
          tournamentName: uploadTestName.trim() || "Admin Test Case",
          teamsSnapshot: parsedTeams,
          images: uploaded,
          imageCount: uploaded.length,
          model: "manual-upload",
          strategy: "direct",
          status: "success",
          durationMs: 0,
        }),
      });
      const saveData = (await saveRes.json()) as { ok?: boolean; sample?: { id: string } };
      if (!saveRes.ok || !saveData.sample?.id) throw new Error("Failed to save test sample");

      toast.success("Test case created — ready to run AI");
      setShowCreateModal(false);
      setUploadTestFiles([]);
      setUploadTestTeamsJson("");
      await fetchList();
      await openSampleDetail(saveData.sample.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create test case");
    } finally {
      setCreatingTest(false);
    }
  };

  const handleLoadArchivedIntoUpload = (a: ArchivedTournamentRow) => {
    const teams = Array.isArray(a.data?.teams)
      ? a.data.teams.map((t) => ({ id: t.id, name: t.name, players: t.players }))
      : [];
    setUploadTestName(a.name || "Restored Test");
    setUploadTestTeamsJson(JSON.stringify(teams, null, 2));
    setShowCreateModal(true);
    toast.success(`Loaded ${teams.length} teams from deleted tournament`);
  };

  const filteredSamples = useMemo(() => {
    const q = search.trim().toLowerCase();
    return samples.filter((s) => {
      if (onlyIssues && s.errorIssueCount === 0 && s.warningIssueCount === 0 && s.status !== "error") {
        return false;
      }
      if (!q) return true;
      return (
        s.userEmail.toLowerCase().includes(q) ||
        (s.tournamentName?.toLowerCase().includes(q) ?? false) ||
        s.runId.toLowerCase().includes(q) ||
        s.model.toLowerCase().includes(q)
      );
    });
  }, [samples, search, onlyIssues]);

  const filteredArchived = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return archived;
    return archived.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.userEmail.toLowerCase().includes(q) ||
        a.originalId.toLowerCase().includes(q),
    );
  }, [archived, search]);

  const activeRetest = useMemo(() => {
    if (!detail || activeRunView === "original") return null;
    return (detail.retestHistory ?? []).find((r) => r.id === activeRunView) ?? null;
  }, [detail, activeRunView]);

  const displayedPreview = useMemo(() => {
    if (!detail) return null;
    const teams = Array.isArray(detail.teamsSnapshot) ? detail.teamsSnapshot : [];
    const output = activeRetest ? activeRetest.parsedOutput : detail.parsedOutput;
    return buildAssignedOcrPreview(output, teams, detail.pointSystem);
  }, [detail, activeRetest]);

  const displayedIssues: OcrAccuracyIssue[] = useMemo(() => {
    if (!detail) return [];
    return activeRetest ? activeRetest.issues ?? [] : detail.issues ?? [];
  }, [detail, activeRetest]);

  const displayedDiff: OcrDiffSummary | null = activeRetest?.diff ?? null;

  // ======== DETAIL VIEW ========
  if (selectedId) {
    const images = (detail?.images ?? [])
      .filter((i) => Boolean(i?.url))
      .sort((a, b) => a.index - b.index);
    const teams = Array.isArray(detail?.teamsSnapshot) ? detail!.teamsSnapshot : [];
    const retests = Array.isArray(detail?.retestHistory) ? detail!.retestHistory : [];
    const rawJsonToShow = activeRetest
      ? activeRetest.rawOutput || JSON.stringify(activeRetest.parsedOutput, null, 2)
      : detail?.rawOutput || JSON.stringify(detail?.parsedOutput, null, 2);

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setSelectedId(null);
              setDetail(null);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-violet-300 transition-colors"
            style={{ background: "rgba(124,58,237,0.12)", border: "1px solid rgba(124,58,237,0.25)" }}
          >
            <ChevronLeft className="h-3.5 w-3.5" /> Back to Scan Lab
          </button>

          {detail && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={async () => {
                  const debugBundle = {
                    runId: detail.runId,
                    userEmail: detail.userEmail,
                    tournamentName: detail.tournamentName,
                    capturedAt: detail.createdAt,
                    originalModel: detail.model,
                    originalDurationMs: detail.durationMs,
                    teamsSnapshot: teams,
                    images: images.map((i) => ({ index: i.index, url: i.url, sizeKB: i.sizeKB, width: i.width, height: i.height })),
                    originalParsed: detail.parsedOutput,
                    activeRetest,
                    adminNotes: notesDraft,
                  };
                  try {
                    await navigator.clipboard.writeText(JSON.stringify(debugBundle, null, 2));
                    toast.success("Sample & retest bundle copied");
                  } catch {
                    toast.error("Copy failed");
                  }
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-amber-500/15 border border-amber-500/30 text-amber-300"
              >
                <Copy className="h-3 w-3" /> Copy Debug Bundle
              </button>
              <button
                type="button"
                onClick={() => handleDeleteSample(detail.id)}
                className="p-1.5 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 hover:bg-red-500/20"
                title="Delete sample & screenshots"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {loadingDetail || !detail ? (
          <div className="flex justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin text-violet-400" />
          </div>
        ) : (
          <>
            {/* Sample Header */}
            <div className="rounded-xl p-3.5 space-y-2" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(124,58,237,0.16)" }}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-black text-white truncate">
                      {detail.tournamentName || "Untitled Scan"}
                    </span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300">
                      #{detail.runId}
                    </span>
                    {isPeakScrimIst(detail.createdAt) && (
                      <span className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/25">
                        <Moon className="h-2.5 w-2.5" /> Late Scrim
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    {detail.userEmail} · {formatIstStamp(detail.createdAt)} IST
                  </p>
                </div>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                    detail.status === "success"
                      ? "bg-emerald-500/15 text-emerald-300"
                      : "bg-red-500/15 text-red-300"
                  }`}
                >
                  {detail.status}
                </span>
              </div>

              <div className="flex flex-wrap gap-2 text-[10px] text-zinc-400 pt-1">
                <span className="px-2 py-0.5 rounded bg-black/30 border border-white/5 font-mono">
                  Model: <b className="text-white">{detail.model}</b>
                </span>
                <span className="px-2 py-0.5 rounded bg-black/30 border border-white/5 font-mono">
                  Strategy: <b className="text-white">{detail.strategy}</b>
                </span>
                <span className="px-2 py-0.5 rounded bg-black/30 border border-white/5 font-mono">
                  Time: <b className="text-white">{formatDurationMs(detail.durationMs)}</b>
                </span>
                <span className="px-2 py-0.5 rounded bg-black/30 border border-white/5 font-mono">
                  Roster: <b className="text-white">{teams.length} teams</b>
                </span>
                <span className="px-2 py-0.5 rounded bg-black/30 border border-white/5 font-mono">
                  Screenshots: <b className="text-white">{images.length}/{detail.imageCount}</b>
                </span>
              </div>
              {detail.errorMessage && (
                <div className="p-2 rounded bg-red-500/10 border border-red-500/20 text-[11px] text-red-300 font-mono break-words">
                  {detail.errorMessage}
                </div>
              )}
            </div>

            {/* Uploaded Screenshots Strip */}
            <div className="rounded-xl p-3.5 space-y-2.5" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(124,58,237,0.12)" }}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
                  <FlaskConical className="h-3.5 w-3.5 text-emerald-400" />
                  Stored Screenshots ({selectedImageIndices.size}/{images.length} selected for re-test)
                </h3>
                {images.length > 1 && (
                  <div className="flex gap-1.5 text-[10px]">
                    <button
                      type="button"
                      onClick={() => setSelectedImageIndices(new Set(images.map((i) => i.index)))}
                      className="px-2 py-0.5 rounded bg-white/5 hover:bg-white/10 text-zinc-300 font-semibold"
                    >
                      All
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedImageIndices(new Set(images.slice(0, 2).map((i) => i.index)))}
                      className="px-2 py-0.5 rounded bg-white/5 hover:bg-white/10 text-zinc-300 font-semibold"
                    >
                      First 2
                    </button>
                  </div>
                )}
              </div>

              {images.length === 0 ? (
                <p className="text-xs text-zinc-500 italic py-4 text-center">
                  No archived screenshot URLs on this record yet.
                </p>
              ) : (
                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2">
                  {images.map((img, i) => {
                    const checked = selectedImageIndices.has(img.index);
                    return (
                      <div
                        key={img.index}
                        className={`relative rounded-lg overflow-hidden border transition-all ${
                          checked ? "border-emerald-400/60" : "border-white/10 opacity-50"
                        }`}
                        style={{ background: "#09070f" }}
                      >
                        <button
                          type="button"
                          onClick={() => setLightboxIdx(i)}
                          className="block w-full aspect-[4/3] overflow-hidden"
                        >
                          <img
                            src={img.url}
                            alt={`Screenshot ${img.index + 1}`}
                            className="h-full w-full object-cover hover:scale-105 transition-transform"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedImageIndices((prev) => {
                              const next = new Set(prev);
                              if (next.has(img.index)) next.delete(img.index);
                              else next.add(img.index);
                              return next;
                            });
                          }}
                          className={`absolute top-1 right-1 h-5 w-5 rounded flex items-center justify-center text-[10px] font-bold border ${
                            checked
                              ? "bg-emerald-500 text-black border-emerald-300"
                              : "bg-black/75 text-zinc-400 border-white/20"
                          }`}
                          title="Include in re-test"
                        >
                          {checked ? <Check className="h-3 w-3" /> : ""}
                        </button>
                        <div className="px-1.5 py-1 flex items-center justify-between text-[9px] text-zinc-400 bg-black/70">
                          <span className="font-bold text-white">#{img.index + 1}</span>
                          <span>
                            {img.width && img.height ? `${img.width}×${img.height}` : `${img.sizeKB}KB`}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Re-Test / Regenerate Controls */}
            <div className="rounded-xl p-3.5 space-y-3" style={{ background: "linear-gradient(135deg, rgba(16,185,129,0.06), rgba(124,58,237,0.06))", border: "1px solid rgba(52,211,153,0.22)" }}>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-xs font-black text-emerald-300 flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5" /> Re-Test / Regenerate AI Scan
                </h3>
                <button
                  type="button"
                  onClick={handleBenchmarkTopModels}
                  disabled={runningRetest || images.length === 0}
                  className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 disabled:opacity-40"
                >
                  Benchmark Top 3 Models
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div>
                  <label className="block text-[10px] font-bold text-zinc-400 mb-1">Model</label>
                  <select
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg text-xs text-white bg-black/50 border border-white/10 focus:outline-none"
                  >
                    <option value="best-accuracy">★ Best Accuracy Preset (Pro / 3-Flash)</option>
                    <option value="auto">Production Auto Order (OCR_MODELS)</option>
                    {ADMIN_RETEST_MODELS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                    <option value="server-fallback">Server Fallback Provider (OpenRouter / OpenAI / Vertex)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-zinc-400 mb-1">Custom Model Override (optional)</label>
                  <input
                    value={customModel}
                    onChange={(e) => setCustomModel(e.target.value)}
                    placeholder="e.g. gemini-2.5-pro-preview-06-05"
                    className="w-full px-2.5 py-2 rounded-lg text-xs text-white bg-black/50 border border-white/10 placeholder-zinc-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-zinc-400 mb-1">Thinking Budget</label>
                  <select
                    value={thinkingLevel}
                    onChange={(e) => setThinkingLevel(e.target.value as typeof thinkingLevel)}
                    className="w-full px-2.5 py-2 rounded-lg text-xs text-white bg-black/50 border border-white/10 focus:outline-none"
                  >
                    <option value="MEDIUM">MEDIUM (Recommended Accuracy)</option>
                    <option value="HIGH">HIGH (Maximum Reasoning)</option>
                    <option value="LOW">LOW (Fast)</option>
                    <option value="MINIMAL">MINIMAL</option>
                    <option value="auto">auto (Production Default)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-zinc-400 mb-1">Image Resolution</label>
                  <select
                    value={resolutionMode}
                    onChange={(e) => setResolutionMode(e.target.value as typeof resolutionMode)}
                    className="w-full px-2.5 py-2 rounded-lg text-xs text-white bg-black/50 border border-white/10 focus:outline-none"
                  >
                    <option value="original">Stored Original (Sharpest native pixels)</option>
                    <option value="hd-2200">HD JPEG (2200px · 92%)</option>
                    <option value="prod-1600">Simulate Current App (1600px · 85% JPEG)</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(["direct", "single-match", "custom"] as const).map((pm) => (
                    <button
                      key={pm}
                      type="button"
                      onClick={() => handlePromptPresetChange(pm)}
                      className="px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all"
                      style={{
                        background: promptMode === pm ? "rgba(124,58,237,0.28)" : "rgba(255,255,255,0.04)",
                        border: `1px solid ${promptMode === pm ? "rgba(139,92,246,0.5)" : "rgba(255,255,255,0.08)"}`,
                        color: promptMode === pm ? "#ddd6fe" : "#a1a1aa",
                      }}
                    >
                      {pm === "direct" ? "Direct Multi-Match Prompt" : pm === "single-match" ? "Single-Match Prompt" : "Edit Custom Prompt"}
                    </button>
                  ))}
                </div>

                <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeRoster}
                    onChange={(e) => setIncludeRoster(e.target.checked)}
                    className="rounded accent-emerald-500"
                  />
                  Include {teams.length} registered teams
                </label>
              </div>

              {promptMode === "custom" && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] text-zinc-400 font-bold">Custom Prompt</span>
                    <button
                      type="button"
                      onClick={() => setCustomPrompt(generateDirectPrompt(includeRoster ? teams : []))}
                      className="text-[10px] text-violet-300 hover:underline"
                    >
                      Reset to production prompt
                    </button>
                  </div>
                  <textarea
                    value={customPrompt}
                    onChange={(e) => setCustomPrompt(e.target.value)}
                    rows={7}
                    className="w-full p-2.5 rounded-lg text-[11px] font-mono text-zinc-200 bg-black/60 border border-white/10 focus:outline-none"
                  />
                </div>
              )}

              <button
                type="button"
                onClick={handleRunRetest}
                disabled={runningRetest || images.length === 0}
                className="w-full py-2.5 px-4 rounded-xl text-xs font-black text-white flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-40"
                style={{ background: "linear-gradient(135deg, #059669, #10b981)", boxShadow: "0 4px 16px rgba(16,185,129,0.25)" }}
              >
                {runningRetest ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{retestStatusText || "Re-testing scan…"}</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" />
                    <span>Regenerate / Re-test Selected ({selectedImageIndices.size})</span>
                  </>
                )}
              </button>
            </div>

            {/* Run Switcher (Original vs Retests) */}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setActiveRunView("original")}
                  className="shrink-0 px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-all"
                  style={{
                    background: activeRunView === "original" ? "rgba(124,58,237,0.25)" : "rgba(255,255,255,0.03)",
                    borderColor: activeRunView === "original" ? "rgba(139,92,246,0.5)" : "rgba(255,255,255,0.08)",
                    color: activeRunView === "original" ? "#e9d5ff" : "#a1a1aa",
                  }}
                >
                  Original ({detail.model.replace("gemini-", "")})
                </button>
                {retests.map((rt, idx) => (
                  <button
                    key={rt.id}
                    type="button"
                    onClick={() => setActiveRunView(rt.id)}
                    className="shrink-0 px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-all flex items-center gap-1.5"
                    style={{
                      background: activeRunView === rt.id ? "rgba(16,185,129,0.2)" : "rgba(255,255,255,0.03)",
                      borderColor: activeRunView === rt.id ? "rgba(52,211,153,0.45)" : "rgba(255,255,255,0.08)",
                      color: activeRunView === rt.id ? "#6ee7b7" : rt.status === "error" ? "#fca5a5" : "#a1a1aa",
                    }}
                  >
                    <span>
                      #{retests.length - idx} {rt.model.replace("gemini-", "")} ({rt.thinkingLevel}/{rt.resolutionMode === "original" ? "orig" : rt.resolutionMode === "prod-1600" ? "1600" : "2200"})
                    </span>
                    <span className="opacity-70">{formatDurationMs(rt.durationMs)}</span>
                    {rt.diff && rt.diff.changedCount > 0 && (
                      <span className="px-1 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9px]">
                        {rt.diff.changedCount} Δ
                      </span>
                    )}
                  </button>
                ))}
              </div>

              {activeRetest && (
                <div className="rounded-xl p-3 text-[11px] space-y-2" style={{ background: "rgba(16,185,129,0.05)", border: "1px solid rgba(52,211,153,0.18)" }}>
                  <div className="flex flex-wrap items-center gap-2 text-zinc-300">
                    <span>Model: <b className="text-emerald-300 font-mono">{activeRetest.model}</b></span>
                    <span>· Thinking: <b>{activeRetest.thinkingLevel}</b></span>
                    <span>· Res: <b>{activeRetest.resolutionMode}</b></span>
                    <span>· Prompt: <b>{activeRetest.promptMode}</b></span>
                    <span>· Tokens: <b>{activeRetest.inputTokens + activeRetest.outputTokens}</b>{typeof activeRetest.thoughtsTokens === "number" && activeRetest.thoughtsTokens > 0 ? ` (thoughts ${activeRetest.thoughtsTokens})` : ""}</span>
                  </div>
                  {activeRetest.errorMessage && (
                    <p className="text-red-300 font-mono">{activeRetest.errorMessage}</p>
                  )}
                  {displayedDiff && (
                    <div className="space-y-1.5 pt-1 border-t border-white/5">
                      <div className="flex items-center gap-2 text-[10px] font-bold text-amber-300">
                        <ArrowLeftRight className="h-3 w-3" />
                        <span>
                          Diff vs Original: {displayedDiff.changedCount} change(s) · Total Kills {displayedDiff.totalKillsBefore} → {displayedDiff.totalKillsAfter} · Teams {displayedDiff.groupsBefore} → {displayedDiff.groupsAfter} · Unmatched {displayedDiff.unmatchedBefore} → {displayedDiff.unmatchedAfter}
                        </span>
                      </div>
                      {displayedDiff.items.length > 0 && (
                        <div className="space-y-1 max-h-44 overflow-y-auto">
                          {displayedDiff.items.map((item, idx) => (
                            <div key={idx} className="px-2 py-1 rounded bg-black/40 border border-white/5 text-[10px]">
                              <span className="font-bold text-white">{item.detail}</span>
                              {item.before && (
                                <p className="text-zinc-400 font-mono text-[9px] mt-0.5">
                                  Before: <span className="text-red-300">{item.before}</span> → After: <span className="text-emerald-300">{item.after}</span>
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Accuracy Audit Flags */}
              {displayedIssues.length > 0 && (
                <div className="rounded-xl p-3 space-y-1.5" style={{ background: "rgba(245,158,11,0.06)", border: "1px solid rgba(245,158,11,0.22)" }}>
                  <p className="text-[11px] font-bold text-amber-300 flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5" /> Auto Audit Flags ({displayedIssues.length})
                  </p>
                  <div className="space-y-1 max-h-40 overflow-y-auto">
                    {displayedIssues.map((iss, idx) => (
                      <div key={idx} className="text-[10px] flex items-start gap-2">
                        <span
                          className={`font-mono font-bold px-1 rounded shrink-0 ${
                            iss.severity === "error"
                              ? "bg-red-500/20 text-red-300"
                              : iss.severity === "warning"
                                ? "bg-amber-500/20 text-amber-300"
                                : "bg-sky-500/20 text-sky-300"
                          }`}
                        >
                          {iss.code}
                        </span>
                        <span className="text-zinc-300">{iss.message}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Extracted Scoreboard Breakdown */}
              <div className="rounded-xl p-3.5 space-y-2.5" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(124,58,237,0.12)" }}>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="text-xs font-bold text-white">
                      Extracted Table ({displayedPreview?.assigned.length ?? 0} teams · {displayedPreview?.totalKills ?? 0} total kills · {displayedPreview?.matchesDetected ?? 0} matches)
                    </h4>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {displayedPreview && displayedPreview.matchesDetected > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => setSelectedMatchFilter(null)}
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${selectedMatchFilter === null ? "bg-violet-500 text-white" : "bg-white/5 text-zinc-400"}`}
                        >
                          All
                        </button>
                        {Array.from({ length: displayedPreview.matchesDetected }, (_, i) => i + 1).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setSelectedMatchFilter(m)}
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${selectedMatchFilter === m ? "bg-violet-500 text-white" : "bg-white/5 text-zinc-400"}`}
                          >
                            M{m}
                          </button>
                        ))}
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowRawJson((v) => !v)}
                      className="px-2 py-0.5 rounded text-[10px] font-bold bg-white/5 text-violet-300"
                    >
                      {showRawJson ? "Table" : "Raw JSON"}
                    </button>
                  </div>
                </div>

                {showRawJson ? (
                  <pre className="p-2.5 rounded-lg bg-black/60 border border-white/10 text-[10px] font-mono text-zinc-300 overflow-x-auto max-h-96">
                    {rawJsonToShow || "(empty)"}
                  </pre>
                ) : !displayedPreview || displayedPreview.assigned.length === 0 ? (
                  <p className="text-xs text-zinc-500 text-center py-6">No extracted scoreboard groups</p>
                ) : (
                  <div className="space-y-1.5 max-h-[420px] overflow-y-auto">
                    {displayedPreview.assigned.map((g, gIdx) => {
                      const shownMatches =
                        selectedMatchFilter === null
                          ? g.matches
                          : g.matches.filter((m) => m.match === selectedMatchFilter);
                      if (shownMatches.length === 0) return null;
                      return (
                        <div key={`${g.group}-${gIdx}`} className="p-2.5 rounded-lg bg-black/35 border border-white/5 space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-mono font-bold text-violet-300">R{g.rank}</span>
                              <span className="font-bold text-white truncate">
                                {g.teamName || `Unmatched "${g.group}"`}
                              </span>
                              {g.teamName && g.teamName.toLowerCase() !== g.group.toLowerCase() && (
                                <span className="text-[10px] text-zinc-500 truncate">({g.group})</span>
                              )}
                            </div>
                            <span className="text-[11px] font-mono text-emerald-300 shrink-0">
                              {g.totals.totalPoints} pts · {g.totals.totalKills}k
                            </span>
                          </div>
                          <div className="space-y-1 pl-2 border-l border-violet-500/20">
                            {shownMatches.map((m) => (
                              <div key={m.match} className="text-[10px] text-zinc-300 flex flex-wrap items-center gap-1.5">
                                <span className="font-bold text-zinc-400">M{m.match} #{m.position}</span>
                                <span className="text-zinc-500">({m.placementPoints}p+{m.teamKills}k):</span>
                                {Object.entries(m.playerKills ?? {}).map(([pname, pk]) => (
                                  <span key={pname} className="px-1.5 py-0.5 rounded bg-white/5 font-mono text-[9px]">
                                    {pname} <b className="text-violet-300">{pk}k</b>
                                  </span>
                                ))}
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Admin Notes */}
            <div className="rounded-xl p-3.5 space-y-2" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(124,58,237,0.12)" }}>
              <label className="block text-xs font-bold text-zinc-300">Testing Notes / What Was Wrong</label>
              <textarea
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
                rows={2}
                placeholder="e.g. M1 #3 PlayerX was 5 kills not 0; fixed when using HIGH thinking or 2200px..."
                className="w-full p-2 rounded-lg text-xs text-white bg-black/40 border border-white/10 placeholder-zinc-600 focus:outline-none"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleSaveNotes}
                  disabled={savingNotes}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold bg-violet-500/20 border border-violet-500/35 text-violet-200 disabled:opacity-40"
                >
                  <Save className="h-3 w-3" /> {savingNotes ? "Saving…" : "Save Notes"}
                </button>
              </div>
            </div>
          </>
        )}

        {/* Lightbox */}
        {lightboxIdx !== null && images[lightboxIdx] && (
          <div
            className="fixed inset-0 z-[120] bg-black/95 backdrop-blur-md flex flex-col justify-between p-4"
            onClick={() => setLightboxIdx(null)}
          >
            <div className="flex items-center justify-between" onClick={(e) => e.stopPropagation()}>
              <span className="text-xs font-bold text-white">
                Screenshot #{images[lightboxIdx].index + 1} ({lightboxIdx + 1}/{images.length}) ·{" "}
                {images[lightboxIdx].width ? `${images[lightboxIdx].width}×${images[lightboxIdx].height}` : `${images[lightboxIdx].sizeKB}KB`}
              </span>
              <div className="flex items-center gap-2">
                <a
                  href={images[lightboxIdx].url}
                  download={images[lightboxIdx].name || `screenshot-${lightboxIdx + 1}.jpg`}
                  target="_blank"
                  rel="noreferrer"
                  className="p-2 rounded-lg bg-white/10 text-white hover:bg-white/20"
                >
                  <Download className="h-4 w-4" />
                </a>
                <button
                  type="button"
                  onClick={() => setLightboxIdx(null)}
                  className="p-2 rounded-lg bg-white/10 text-white hover:bg-white/20"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="relative flex-1 flex items-center justify-center min-h-0 my-2" onClick={(e) => e.stopPropagation()}>
              {images.length > 1 && (
                <button
                  type="button"
                  onClick={() => setLightboxIdx((p) => (p! > 0 ? p! - 1 : images.length - 1))}
                  className="absolute left-2 p-2.5 rounded-full bg-black/75 text-white border border-white/15"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
              )}
              <img
                src={images[lightboxIdx].url}
                alt="Zoomed screenshot"
                className="max-h-[82vh] max-w-[92vw] object-contain rounded-xl border border-white/10"
              />
              {images.length > 1 && (
                <button
                  type="button"
                  onClick={() => setLightboxIdx((p) => (p! < images.length - 1 ? p! + 1 : 0))}
                  className="absolute right-2 p-2.5 rounded-full bg-black/75 text-white border border-white/15"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ======== LIST VIEW ========
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setSubView("scans")}
            className="px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all"
            style={{
              background: subView === "scans" ? "rgba(16,185,129,0.2)" : "rgba(255,255,255,0.04)",
              color: subView === "scans" ? "#6ee7b7" : "#a1a1aa",
              border: `1px solid ${subView === "scans" ? "rgba(52,211,153,0.35)" : "rgba(255,255,255,0.08)"}`,
            }}
          >
            Captured Scans ({samples.length})
          </button>
          <button
            type="button"
            onClick={() => setSubView("deleted")}
            className="px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all"
            style={{
              background: subView === "deleted" ? "rgba(124,58,237,0.22)" : "rgba(255,255,255,0.04)",
              color: subView === "deleted" ? "#ddd6fe" : "#a1a1aa",
              border: `1px solid ${subView === "deleted" ? "rgba(139,92,246,0.38)" : "rgba(255,255,255,0.08)"}`,
            }}
          >
            Deleted Tournaments ({archived.length})
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowCreateModal(true)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-500/15 border border-emerald-500/35 text-emerald-300"
        >
          <Plus className="h-3.5 w-3.5" /> New Test Case
        </button>
      </div>

      {/* Filters */}
      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search email, tournament, model, runId…"
            className="w-full pl-9 pr-3 py-2 rounded-xl text-xs text-white placeholder-zinc-600 focus:outline-none"
            style={{ background: "rgba(124,58,237,0.06)", border: "1px solid rgba(124,58,237,0.15)" }}
          />
        </div>
        {subView === "scans" && (
          <button
            type="button"
            onClick={() => setOnlyIssues((v) => !v)}
            className={`px-2.5 py-2 rounded-xl text-[11px] font-bold border transition-all ${
              onlyIssues
                ? "bg-amber-500/20 border-amber-500/40 text-amber-300"
                : "bg-white/5 border-white/10 text-zinc-400"
            }`}
          >
            Issues Only
          </button>
        )}
        <select
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
          className="px-2.5 py-2 rounded-xl text-[11px] font-bold bg-white/5 border border-white/10 text-zinc-300"
        >
          <option value={7}>7d</option>
          <option value={30}>30d</option>
          <option value={90}>90d</option>
        </select>
      </div>

      {loadingList ? (
        <div className="flex justify-center py-14">
          <Loader2 className="h-6 w-6 animate-spin text-violet-400" />
        </div>
      ) : subView === "scans" ? (
        filteredSamples.length === 0 ? (
          <div className="text-center py-12 space-y-2">
            <p className="text-xs text-zinc-500">No captured Auto Scan samples found yet.</p>
            <p className="text-[11px] text-zinc-600">
              Scans run by any user automatically archive screenshots, teams, and results here.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {filteredSamples.map((s) => (
              <div
                key={s.id}
                onClick={() => openSampleDetail(s.id)}
                className="rounded-xl p-3 cursor-pointer transition-all hover:border-emerald-400/35"
                style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(124,58,237,0.12)" }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold text-white truncate max-w-[220px]">
                        {s.tournamentName || "Untitled Tournament"}
                      </span>
                      <span className="text-[9px] font-mono text-zinc-400">#{s.runId}</span>
                      {isPeakScrimIst(s.createdAt) && (
                        <span className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300">
                          <Moon className="h-2.5 w-2.5" /> Peak
                        </span>
                      )}
                      {s.status === "error" && (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-red-500/20 text-red-300">
                          Failed
                        </span>
                      )}
                      {s.errorIssueCount > 0 && (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-red-500/15 text-red-300">
                          {s.errorIssueCount} err
                        </span>
                      )}
                      {s.warningIssueCount > 0 && (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300">
                          {s.warningIssueCount} warn
                        </span>
                      )}
                      {s.retestCount > 0 && (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                          {s.retestCount} retest{s.retestCount > 1 ? "s" : ""}
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-zinc-400 mt-0.5 truncate">
                      {s.userEmail} · {formatIstStamp(s.createdAt)} IST
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDeleteSample(s.id);
                    }}
                    className="p-1.5 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-red-500/10 shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-3 text-[10px] text-zinc-500 mt-1.5 flex-wrap font-mono">
                  <span>{s.uploadedImageCount}/{s.imageCount} imgs</span>
                  <span>{s.teamCount} teams</span>
                  <span>{s.model.replace("gemini-", "")}</span>
                  <span>{formatDurationMs(s.durationMs)}</span>
                </div>
              </div>
            ))}
          </div>
        )
      ) : filteredArchived.length === 0 ? (
        <p className="text-center py-12 text-xs text-zinc-500">
          No deleted tournaments preserved in this period.
        </p>
      ) : (
        <div className="space-y-2">
          {filteredArchived.map((a) => {
            const isOpen = expandedArchivedId === a.id;
            const teams = Array.isArray(a.data?.teams) ? a.data.teams : [];
            return (
              <div
                key={a.id}
                className="rounded-xl p-3 space-y-2"
                style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(124,58,237,0.14)" }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-white truncate">{a.name}</p>
                    <p className="text-[10px] text-zinc-400">
                      {a.userEmail} · Deleted {formatIstStamp(a.deletedAt)} IST
                    </p>
                    <div className="flex items-center gap-2 text-[10px] text-zinc-500 mt-1 font-mono">
                      <span>{a.teamCount} teams</span>
                      <span>· {a.matchesDetected} matches calculated</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleLoadArchivedIntoUpload(a)}
                      className="px-2 py-1 rounded-lg text-[10px] font-bold bg-emerald-500/15 border border-emerald-500/30 text-emerald-300"
                    >
                      Test w/ Roster
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedArchivedId(isOpen ? null : a.id)}
                      className="px-2 py-1 rounded-lg text-[10px] font-bold bg-white/5 text-zinc-300"
                    >
                      {isOpen ? "Hide" : "Inspect"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteArchived(a.id)}
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-red-500/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {isOpen && (
                  <div className="pt-2 border-t border-white/10 space-y-2 text-[10px]">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-violet-300 flex items-center gap-1">
                        <Users className="h-3 w-3" /> Roster ({teams.length})
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          await navigator.clipboard.writeText(JSON.stringify(a.data, null, 2));
                          toast.success("Deleted tournament JSON copied");
                        }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 font-bold"
                      >
                        <Copy className="h-2.5 w-2.5" /> Copy Full JSON
                      </button>
                    </div>
                    <div className="max-h-40 overflow-y-auto space-y-1">
                      {teams.map((t, idx) => (
                        <div key={t.id || idx} className="px-2 py-1 rounded bg-black/40 text-zinc-300">
                          <b>{t.name}</b>
                          {t.players && t.players.length > 0 && (
                            <span className="text-zinc-500"> — {t.players.join(", ")}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Direct Admin Test Case Upload Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => !creatingTest && setShowCreateModal(false)}>
          <div
            className="w-full max-w-md rounded-2xl p-4 space-y-3"
            style={{ background: "#141022", border: "1px solid rgba(124,58,237,0.3)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-white">New Scan Lab Test Case</h3>
              <button type="button" onClick={() => !creatingTest && setShowCreateModal(false)} className="text-zinc-400">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-zinc-400 mb-1">Test Name</label>
              <input
                value={uploadTestName}
                onChange={(e) => setUploadTestName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg text-xs text-white bg-black/40 border border-white/10 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold text-zinc-400 mb-1">Screenshots</label>
              <input
                ref={adminFileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.target.files || []);
                  if (files.length > 0) setUploadTestFiles((prev) => [...prev, ...files]);
                }}
              />
              <button
                type="button"
                onClick={() => adminFileInputRef.current?.click()}
                className="w-full py-3 rounded-xl border-2 border-dashed border-emerald-500/35 bg-emerald-500/5 text-xs font-bold text-emerald-300 flex items-center justify-center gap-2"
              >
                <Upload className="h-4 w-4" />
                {uploadTestFiles.length > 0
                  ? `${uploadTestFiles.length} screenshot(s) selected · tap to add`
                  : "Choose screenshots to test"}
              </button>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-zinc-400 mb-1">
                Registered Teams JSON (optional — Array of {`{ name, players }`})
              </label>
              <textarea
                value={uploadTestTeamsJson}
                onChange={(e) => setUploadTestTeamsJson(e.target.value)}
                rows={4}
                placeholder='[{"id":"1","name":"Team Alpha","players":["P1","P2","P3","P4"]}]'
                className="w-full p-2 rounded-lg text-[10px] font-mono text-white bg-black/40 border border-white/10 placeholder-zinc-600 focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={handleCreateAdminSample}
              disabled={creatingTest || uploadTestFiles.length === 0}
              className="w-full py-2.5 rounded-xl text-xs font-black text-white bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 flex items-center justify-center gap-2"
            >
              {creatingTest ? <><Loader2 className="h-4 w-4 animate-spin" /> Uploading…</> : <><Clock className="h-3.5 w-3.5" /> Upload & Open in Scan Lab</>}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
