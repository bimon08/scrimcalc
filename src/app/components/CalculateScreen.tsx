"use client";
import { useState, useRef, useEffect, useCallback } from "react";
import { Trash2, X, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, ClipboardPaste, Trophy, Upload, Camera, Loader2, ImageIcon, X as XIcon, Eye, Plus, Copy, Check, Clock, CheckCircle2, Lock, Crown, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Tournament, AssignedGroup, StandingRow, DEFAULT_BGMI_POINTS } from "@/lib/types";
import type { PaidPlanTier } from "@/lib/pricing";
import { authFetch } from "@/lib/authFetch";
import { capturePostHogEvent } from "@/lib/posthog";
import {
  generateCollageMatchGroupingPrompt,
  generateDirectPrompt,
  generateMatchGroupingPrompt,
  generateSingleMatchPrompt,
} from "@/lib/prompt";
import {
  buildLeftPanelGroupingData,
  type LeftPanelCollageBatch,
} from "@/lib/ocrGrouping";
import {
  RawGeminiOutput,
  buildImageChunks,
  mergeSingleMatchOcrResults,
  parseGeminiJson,
  sortFilesNaturally,
  validateMatchGroups,
} from "@/lib/ocrMerge";
import {
  OcrAttemptLog,
  OcrErrorCode,
  OcrImageMeta,
  OcrStage,
  OcrThinkingLevel,
  OcrTrace,
  createOcrRunId,
  formatDurationMs,
  formatElapsedSeconds,
  getFriendlyOcrMessage,
  mapGeminiHttpError,
  mapOcrException,
  orderOcrModels,
  resolveFallbackTimeoutCapMs,
  resolveOcrThinkingLevel,
  summarizeAttemptErrorCode,
  supportsThinkingLevelConfig,
} from "@/lib/ocrDiagnostics";
import type { OcrSampleImageEntry } from "@/lib/ocrAccuracy";
import {
  OcrKeyEntry,
  PersistedKeyRotationState,
  loadKeyRotationState,
  mergeKeyRotationStates,
  planOcrKeyOrder,
  recordKeyCooldownState,
  recordKeySuccessState,
  saveKeyRotationState,
  selectCandidateKeyPool,
} from "@/lib/ocrKeyRotation";
import GroupFilterDropdown from "./GroupFilterDropdown";

const IS_DEV = process.env.NODE_ENV === "development";
const DEV_RUNS_STORAGE_KEY = "scrimcalc-dev-ocr-runs";

interface DevTimelineEvent {
  tMs: number;
  event: string;
  detail?: unknown;
}

interface DevOcrRunRecord {
  runId: string;
  startedAt: string;
  finishedAt?: string;
  status: "running" | "success" | "error";
  stageReached: OcrStage;
  tournamentId: string;
  tournamentName: string;
  teamCount: number;
  config?: {
    keyIndex?: number;
    keyHint?: string;
    totalKeys?: number;
    selectionReason?: string;
    cooledKeys?: number[];
    models?: string[];
  };
  promptChars?: number;
  images?: OcrTrace["images"];
  timings?: OcrTrace["timings"];
  attempts: OcrAttemptLog[];
  timeline: DevTimelineEvent[];
  geminiResponse?: {
    usedModel?: string;
    finishReason?: string;
    blockReason?: string;
    usageMetadata?: unknown;
    thoughtsTokens?: number;
    rawTextLength?: number;
    rawTextPreview?: string;
    jsonRepaired?: boolean;
    hadFallback?: boolean;
    parsedGroupsCount?: number;
    parsedMatchesDetected?: number;
    parsedGroupNames?: string[];
  };
  errorCode?: OcrErrorCode;
  friendlyMessage?: string;
  rawError?: string;
  logApiStatus?: { ok: boolean; httpStatus: number; response?: unknown };
}

function loadDevRuns(): DevOcrRunRecord[] {
  if (!IS_DEV || typeof window === "undefined") return [];
  try {
    const raw = sessionStorage.getItem(DEV_RUNS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as DevOcrRunRecord[]) : [];
  } catch {
    return [];
  }
}

function persistDevRun(record: DevOcrRunRecord) {
  if (!IS_DEV || typeof window === "undefined") return;
  try {
    const existing = loadDevRuns().filter((r) => r.runId !== record.runId);
    const updated = [record, ...existing].slice(0, 10);
    sessionStorage.setItem(DEV_RUNS_STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // ignore storage quota errors
  }
}

interface OcrUiError {
  message: string;
  code: OcrErrorCode;
  runId: string;
  debugText: string;
}

interface OcrConfigResponse {
  key: string;
  keyIndex?: number;
  rawKeyIndex?: number;
  keyHint?: string;
  totalKeys?: number;
  hasServerFallback?: boolean;
  keys?: OcrKeyEntry[];
  models: string[];
}

interface SharedModelState {
  deadModels: Set<string>;
  overloadedModels: Set<string>;
  quotaExhaustedModels: Set<string>;
  lastWinningModel?: string;
  noMinimalModels: Set<string>;
  downToLowModels: Set<string>;
  plainOnlyModels: Set<string>;
  noJsonMimeModels: Set<string>;
  cooledKeyIndices: Set<number>;
  timedOutKeysByModel: Map<string, Set<number>>;
  overloadedKeysByModel: Map<string, Set<number>>;
  rateLimitedKeysByModel: Map<string, Set<number>>;
}

interface PreparedPart {
  fullPart: GeminiInlinePart;
  meta: OcrImageMeta;
  byteSize: number;
}

const OVERLOAD_COOLDOWN_MS = 3 * 60_000;
const OVERLOAD_STORAGE_KEY = "scrimcalc-ocr-overloaded";

function loadPersistedOverloads(): Map<string, number> {
  const map = new Map<string, number>();
  if (typeof window === "undefined") return map;
  try {
    const raw =
      localStorage.getItem(OVERLOAD_STORAGE_KEY) ?? sessionStorage.getItem(OVERLOAD_STORAGE_KEY);
    if (!raw) return map;
    const parsed = JSON.parse(raw) as Record<string, number>;
    const now = Date.now();
    for (const [m, ts] of Object.entries(parsed)) {
      if (typeof ts === "number" && now - ts < OVERLOAD_COOLDOWN_MS) {
        map.set(m, ts);
      }
    }
  } catch {
    // ignore storage errors
  }
  return map;
}

function savePersistedOverloads(map: Map<string, number>) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(OVERLOAD_STORAGE_KEY, JSON.stringify(Object.fromEntries(map.entries())));
  } catch {
    // ignore storage errors
  }
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function OcrErrorBanner({ error }: { error: OcrUiError }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(error.debugText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy error details");
    }
  };

  return (
    <div
      className="px-3 py-2.5 rounded-lg text-xs space-y-1.5"
      style={{ background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.22)", color: "#f87171" }}
    >
      <p className="font-medium leading-snug">{error.message}</p>
      <div className="flex items-center justify-between gap-2 text-[10px]" style={{ color: "rgba(248,113,113,0.72)" }}>
        <span className="font-mono truncate">Ref: {error.runId} · {error.code}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-red-500/15 hover:bg-red-500/25 text-red-300 transition-colors shrink-0"
        >
          {copied ? <><Check className="h-2.5 w-2.5" /> Copied</> : <><Copy className="h-2.5 w-2.5" /> Copy log</>}
        </button>
      </div>
    </div>
  );
}

interface LastScanMeta {
  durationMs: number;
  matchesDetected?: number;
  screenshotCount?: number;
  model?: string;
}

function ProcessingTimerNotice({ elapsedSec }: { elapsedSec: number }) {
  return (
    <div className="flex justify-center">
      <div
        className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[10px]"
        style={{
          background: "rgba(16,185,129,0.07)",
          border: "1px solid rgba(16,185,129,0.16)",
          color: "rgba(167,243,208,0.8)",
        }}
      >
        <span className="font-medium">Don&apos;t close while processing</span>
        <span style={{ color: "rgba(52,211,153,0.35)" }}>·</span>
        <span className="inline-flex items-center gap-1 font-mono font-bold text-emerald-300 tabular-nums shrink-0">
          <Clock className="h-2.5 w-2.5 text-emerald-400" />
          {formatElapsedSeconds(elapsedSec)}
        </span>
      </div>
    </div>
  );
}

interface GeminiInlinePart {
  inline_data: { mime_type: string; data: string };
}

type GeminiContentPart = { text: string } | GeminiInlinePart;

interface GeminiCallResult {
  usedModel: string;
  usedKey: OcrKeyEntry;
  textContent: string;
  inputTokens: number;
  outputTokens: number;
  thoughtsTokens: number;
  finishReason?: string;
  blockReason?: string;
  usageMetadata?: unknown;
}

const MAX_SERVER_FALLBACK_BYTES = 3_400_000;

function estimateServerFallbackBytes(parts: GeminiContentPart[]): number {
  let bytes = 512;
  for (const part of parts) {
    bytes += "text" in part ? part.text.length + 32 : part.inline_data.data.length + 96;
  }
  return bytes;
}

async function callGeminiWithFailover(opts: {
  runId: string;
  label: string;
  parts: GeminiContentPart[];
  thinkingLevel: OcrThinkingLevel | ((model: string) => OcrThinkingLevel);
  maxOutputTokens: number;
  timeoutMs?: number;
  fallbackTimeoutCapMs?: number;
  hedgeAfterMs?: number;
  hedgeRetryPrimaryFirst?: boolean;
  preferSingleSweepOnOverload?: boolean;
  allowRecoveryPass?: boolean;
  maxKeyRoundsOverride?: number;
  fallbackMode?: "grouping" | "extract";
  allowServerFallback?: boolean;
  validateResponse?: (text: string) => void;
  models: string[];
  keyPool: OcrKeyEntry[];
  startKeyOffset: number;
  sharedState: SharedModelState;
  attempts: OcrAttemptLog[];
  onStage?: (msg: string) => void;
  onEvent?: (event: string, detail?: unknown) => void;
  onOverload?: (model: string) => void;
  onModelRecovered?: (model: string) => void;
  onKeyUsed?: (keyIndex: number) => void;
  onKeyCooldown?: (keyIndex: number, reason: string) => void;
}): Promise<GeminiCallResult> {
  const {
    runId,
    label,
    parts,
    thinkingLevel,
    maxOutputTokens,
    timeoutMs = 120_000,
    fallbackTimeoutCapMs,
    hedgeAfterMs,
    hedgeRetryPrimaryFirst = false,
    preferSingleSweepOnOverload = false,
    allowRecoveryPass = false,
    maxKeyRoundsOverride,
    fallbackMode = "extract",
    allowServerFallback = false,
    validateResponse,
    models,
    keyPool,
    startKeyOffset,
    sharedState,
    attempts,
    onStage,
    onEvent,
    onOverload,
    onModelRecovered,
    onKeyUsed,
    onKeyCooldown,
  } = opts;

  const contents = [{ parts }];
  const maxKeyRounds = maxKeyRoundsOverride
    ? Math.min(keyPool.length, maxKeyRoundsOverride)
    : Math.min(keyPool.length, 5);
  const badKeyIndices = new Set<number>();
  const triedModelKeyPairs = new Set<string>();
  const initialHealthyKeyCount = selectCandidateKeyPool(
    keyPool,
    badKeyIndices,
    sharedState.cooledKeyIndices,
  ).length;
  let lastTransientError: string | null = null;
  let globalWon = false;

  const executeModelList = async (laneOpts: {
    laneModels: string[];
    keyOffset: number;
    laneSignal: AbortSignal;
    fallbackTimeoutCapMs: number;
    maxLaneKeyRounds: number;
    allowMultiPass: boolean;
    markFallbackUi: boolean;
    onKeyTried?: (keyIndex: number) => void;
    onPrimaryPivot?: () => void;
  }): Promise<GeminiCallResult> => {
    const {
      laneModels,
      keyOffset,
      laneSignal,
      fallbackTimeoutCapMs,
      maxLaneKeyRounds,
      allowMultiPass,
      markFallbackUi,
      onKeyTried,
      onPrimaryPivot,
    } = laneOpts;

    for (let recoveryPass = 0; recoveryPass < (allowMultiPass && allowRecoveryPass ? 2 : 1); recoveryPass++) {
      let passSawTransient = false;
      let passSawKeyAuthOrRateLimit = false;
      let allowedModelsThisPass = laneModels;

      if (recoveryPass > 0) {
        if (globalWon || laneSignal.aborted) {
          throw new Error("LANE_ABORTED");
        }
        const hasValidKey = keyPool.some((k) => !badKeyIndices.has(k.keyIndex));
        const topRecoveryModels = hasValidKey
          ? orderOcrModels(laneModels, {
              deadModels: sharedState.deadModels,
              overloadedModels: sharedState.overloadedModels,
              quotaExhaustedModels: sharedState.quotaExhaustedModels,
              preferredModel: sharedState.lastWinningModel,
            })
              .filter((m) => !sharedState.quotaExhaustedModels.has(m))
              .slice(0, 6)
          : [];
        if (topRecoveryModels.length === 0) break;
        allowedModelsThisPass = topRecoveryModels;
        // Clear pair tracking for non-rate-limited keys of top models after short transient backoff
        for (const m of topRecoveryModels) {
          const rateSet = sharedState.rateLimitedKeysByModel.get(m);
          for (const k of keyPool) {
            if (!rateSet?.has(k.keyIndex)) {
              triedModelKeyPairs.delete(`${m}:${k.keyIndex}`);
            }
          }
          sharedState.overloadedModels.delete(m);
        }
        onStage?.("Retrying busy AI models…");
        await new Promise((r) => setTimeout(r, recoveryPass === 1 ? 1000 : 2000));
        if (globalWon || laneSignal.aborted) {
          throw new Error("LANE_ABORTED");
        }
      }

      for (let keyRound = 0; keyRound < maxLaneKeyRounds; keyRound++) {
        if (globalWon || laneSignal.aborted) {
          throw new Error("LANE_ABORTED");
        }

        const allowCooledFallback =
          recoveryPass > 0 ||
          (keyRound > 0 && initialHealthyKeyCount > 0 && keyRound >= initialHealthyKeyCount);

        let shouldRotateKey = false;
        let sawTransient = false;
        let sawKeyAuthOrRateLimit = false;
        let primaryOverloadRetryUsed = false;
        const orderedModels = orderOcrModels(allowedModelsThisPass, {
          deadModels: sharedState.deadModels,
          overloadedModels: sharedState.overloadedModels,
          quotaExhaustedModels: sharedState.quotaExhaustedModels,
          preferredModel: sharedState.lastWinningModel,
        });

        for (let modelIdx = 0; modelIdx < orderedModels.length; modelIdx++) {
          if (globalWon || laneSignal.aborted) {
            throw new Error("LANE_ABORTED");
          }

          const model = orderedModels[modelIdx];
          if (sharedState.deadModels.has(model)) continue;

          // Re-check pool on each attempt so keys cooled mid-run aren't hit again right away
          const candidatePool = allowCooledFallback
            ? (() => {
                const nonBad = keyPool.filter((k) => !badKeyIndices.has(k.keyIndex));
                return nonBad.length > 0 ? nonBad : keyPool;
              })()
            : selectCandidateKeyPool(keyPool, badKeyIndices, sharedState.cooledKeyIndices);

          // Alternate across healthy API keys and skip (model, key) pairs already tried or 429 rate-limited in this scan
          const rateLimitedSet = sharedState.rateLimitedKeysByModel.get(model);
          const isKeyEligible = (k: OcrKeyEntry) =>
            !triedModelKeyPairs.has(`${model}:${k.keyIndex}`) &&
            !rateLimitedSet?.has(k.keyIndex);
          const rotatedCandidate =
            candidatePool[(keyOffset + keyRound + modelIdx) % candidatePool.length];
          const untriedCandidate = isKeyEligible(rotatedCandidate)
            ? rotatedCandidate
            : candidatePool.find(isKeyEligible);
          if (!untriedCandidate) {
            continue;
          }
          const activeKey = untriedCandidate ?? rotatedCandidate;
          triedModelKeyPairs.add(`${model}:${activeKey.keyIndex}`);
          onKeyTried?.(activeKey.keyIndex);

          if (markFallbackUi || modelIdx > 0 || keyRound > 0) {
            onStage?.("Analyzing screenshots…");
          }

          const hasRemainingFallback =
            modelIdx < orderedModels.length - 1 || keyRound < maxLaneKeyRounds - 1;
          const attemptTimeoutMs =
            hasRemainingFallback || maxLaneKeyRounds < maxKeyRounds
              ? Math.min(timeoutMs, fallbackTimeoutCapMs)
              : timeoutMs;

          for (let configTry = 0; configTry < 3; configTry++) {
            if (globalWon || laneSignal.aborted) {
              throw new Error("LANE_ABORTED");
            }
            if (typeof navigator !== "undefined" && !navigator.onLine) {
              throw new Error("OFFLINE: No internet connection");
            }

            const requestedThinking =
              typeof thinkingLevel === "function" ? thinkingLevel(model) : thinkingLevel;
            const effectiveThinking =
              !supportsThinkingLevelConfig(model) || sharedState.plainOnlyModels.has(model)
                ? null
                : requestedThinking === "MEDIUM" && sharedState.downToLowModels.has(model)
                  ? "LOW"
                  : requestedThinking === "MINIMAL" && sharedState.noMinimalModels.has(model)
                    ? "LOW"
                    : requestedThinking;
            const skipJsonMime = sharedState.noJsonMimeModels.has(model);
            const generationConfig: Record<string, unknown> = {
              temperature: 0,
              maxOutputTokens,
              ...(!skipJsonMime ? { responseMimeType: "application/json" } : {}),
              ...(effectiveThinking ? { thinkingConfig: { thinkingLevel: effectiveThinking } } : {}),
            };

            const bodyToSend = JSON.stringify({ contents, generationConfig });
            const attemptNum = attempts.length + 1;
            const attemptStart = Date.now();
            const controller = new AbortController();
            const onLaneAbort = () => controller.abort();
            laneSignal.addEventListener("abort", onLaneAbort, { once: true });
            const timeoutId = window.setTimeout(() => controller.abort(), attemptTimeoutMs);

            try {
              const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${activeKey.key}`;
              const res = await fetch(url, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: bodyToSend,
                signal: controller.signal,
              });

              if (globalWon || laneSignal.aborted) {
                throw new Error("LANE_ABORTED");
              }

              if (res.ok) {
                const geminiResult = (await res.json()) as Record<string, unknown>;
                const attemptDuration = Date.now() - attemptStart;
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                const candidate = (geminiResult as any)?.candidates?.[0];
                const finishReason: string | undefined = candidate?.finishReason;
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                const blockReason: string | undefined = (geminiResult as any)?.promptFeedback?.blockReason;
                const textContent: string | undefined = candidate?.content?.parts?.[0]?.text;
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                const usageMetadata = (geminiResult as any)?.usageMetadata;
                const inputTokens: number = usageMetadata?.promptTokenCount ?? 0;
                const outputTokens: number = usageMetadata?.candidatesTokenCount ?? 0;
                const thoughtsTokens: number = usageMetadata?.thoughtsTokenCount ?? 0;

                attempts.push({
                  model,
                  attempt: attemptNum,
                  keyIndex: activeKey.keyIndex,
                  keyHint: activeKey.keyHint,
                  httpStatus: res.status,
                  durationMs: attemptDuration,
                });

                onEvent?.("gemini_ok", {
                  label,
                  model,
                  attempt: attemptNum,
                  keyIndex: activeKey.keyIndex,
                  thinking: effectiveThinking ?? "default",
                  jsonMode: !skipJsonMime,
                  thoughtsTokens,
                  durationMs: attemptDuration,
                });

                if (IS_DEV) {
                  console.info(`[AutoScan][${runId}][${label}] Gemini OK`, {
                    model,
                    attempt: attemptNum,
                    keyIndex: activeKey.keyIndex,
                    keyHint: activeKey.keyHint,
                    thinking: effectiveThinking ?? "default",
                    thoughtsTokens,
                    durationMs: attemptDuration,
                  });
                }

                if (!textContent) {
                  if (blockReason || finishReason === "SAFETY" || finishReason === "RECITATION") {
                    throw new Error(`SAFETY_BLOCKED: ${blockReason || finishReason}`);
                  }
                  throw new Error(`No response text from Gemini (finishReason=${finishReason ?? "unknown"})`);
                }

                if (validateResponse) {
                  try {
                    validateResponse(textContent);
                  } catch (validationErr) {
                    const mappedValidation = mapOcrException(validationErr, "parse", false);
                    lastTransientError = mappedValidation.rawMessage;
                    attempts.push({
                      model,
                      attempt: attemptNum,
                      keyIndex: activeKey.keyIndex,
                      keyHint: activeKey.keyHint,
                      httpStatus: res.status,
                      errorCode: mappedValidation.errorCode,
                      message: `${label}: ${mappedValidation.rawMessage}`,
                      durationMs: attemptDuration,
                    });
                    sawTransient = true;
                    break;
                  }
                }

                sharedState.lastWinningModel = model;
                sharedState.overloadedModels.delete(model);
                onModelRecovered?.(model);

                return {
                  usedModel: model,
                  usedKey: activeKey,
                  textContent,
                  inputTokens,
                  outputTokens,
                  thoughtsTokens,
                  finishReason,
                  blockReason,
                  usageMetadata,
                };
              }

              const errBody = await res.text();
              const attemptDuration = Date.now() - attemptStart;
              const mapped = mapGeminiHttpError(res.status, errBody);
              attempts.push({
                model,
                attempt: attemptNum,
                keyIndex: activeKey.keyIndex,
                keyHint: activeKey.keyHint,
                httpStatus: res.status,
                errorCode: mapped.errorCode,
                geminiStatus: mapped.geminiStatus,
                message: `${label}: ${mapped.message}`,
                durationMs: attemptDuration,
              });
              lastTransientError = mapped.message;

              onEvent?.("gemini_attempt_failed", {
                label,
                model,
                attempt: attemptNum,
                httpStatus: res.status,
                errorCode: mapped.errorCode,
                durationMs: attemptDuration,
              });

              if (IS_DEV) {
                console.warn(`[AutoScan][${runId}][${label}] attempt failed`, {
                  model,
                  attempt: attemptNum,
                  keyIndex: activeKey.keyIndex,
                  keyHint: activeKey.keyHint,
                  httpStatus: res.status,
                  errorCode: mapped.errorCode,
                  message: mapped.message,
                  durationMs: attemptDuration,
                });
              }

              capturePostHogEvent("ocr_model_attempt", {
                runId,
                label,
                model,
                attempt: attemptNum,
                keyIndex: activeKey.keyIndex,
                httpStatus: res.status,
                errorCode: mapped.errorCode,
                durationMs: attemptDuration,
              });

              if (res.status === 400) {
                let retriedInline = false;
                if (effectiveThinking && /thinking/i.test(mapped.message)) {
                  if (effectiveThinking === "MEDIUM" && !sharedState.downToLowModels.has(model)) {
                    sharedState.downToLowModels.add(model);
                  } else if (effectiveThinking === "MINIMAL" && !sharedState.noMinimalModels.has(model)) {
                    sharedState.noMinimalModels.add(model);
                  } else {
                    sharedState.plainOnlyModels.add(model);
                  }
                  retriedInline = true;
                }
                if (!skipJsonMime && /response.?mime|json/i.test(mapped.message)) {
                  sharedState.noJsonMimeModels.add(model);
                  retriedInline = true;
                }
                if (retriedInline) continue;
              }

              if (mapped.errorCode === "MODEL_NOT_FOUND") {
                sharedState.deadModels.add(model);
                break;
              }

              if (mapped.errorCode === "MODEL_OVERLOADED") {
                const overloadedSet =
                  sharedState.overloadedKeysByModel.get(model) ?? new Set<number>();
                overloadedSet.add(activeKey.keyIndex);
                sharedState.overloadedKeysByModel.set(model, overloadedSet);

                const isPrimaryGlobalModel = model === models[0];
                const hasAnotherHealthyKeyForPrimary =
                  modelIdx === 0 &&
                  candidatePool.some(
                    (k) =>
                      !badKeyIndices.has(k.keyIndex) &&
                      !triedModelKeyPairs.has(`${model}:${k.keyIndex}`),
                  );
                // Always give a second healthy key a chance on the primary model before escalating to backups
                const shouldRetryPrimaryAnotherKey = hasAnotherHealthyKeyForPrimary;

                if (
                  !isPrimaryGlobalModel &&
                  (overloadedSet.size >= Math.max(Math.min(keyPool.length, 2), 1) ||
                    !shouldRetryPrimaryAnotherKey)
                ) {
                  sharedState.overloadedModels.add(model);
                }

                // Never blacklist the primary default model in 3-minute localStorage cooldown across scans
                if (
                  !isPrimaryGlobalModel &&
                  overloadedSet.size >= Math.max(Math.min(keyPool.length, 2), 1) &&
                  (keyPool.length > 1 || attemptNum > 1)
                ) {
                  onOverload?.(model);
                }

                if (shouldRetryPrimaryAnotherKey) {
                  modelIdx--;
                  sawTransient = true;
                  onPrimaryPivot?.();
                  break;
                }

                // Give the primary model one short-backoff retry pass across keys before falling back to slower backups
                if (
                  modelIdx === 0 &&
                  isPrimaryGlobalModel &&
                  !primaryOverloadRetryUsed &&
                  !preferSingleSweepOnOverload
                ) {
                  primaryOverloadRetryUsed = true;
                  onPrimaryPivot?.();
                  await new Promise((r) => setTimeout(r, 700));
                  if (globalWon || laneSignal.aborted) {
                    throw new Error("LANE_ABORTED");
                  }
                  for (const k of keyPool) {
                    triedModelKeyPairs.delete(`${model}:${k.keyIndex}`);
                  }
                  sharedState.overloadedKeysByModel.delete(model);
                  sharedState.overloadedModels.delete(model);
                  modelIdx--;
                  sawTransient = true;
                  break;
                }
              }

              if (
                mapped.errorCode === "INVALID_API_KEY" ||
                mapped.errorCode === "PERMISSION_DENIED"
              ) {
                badKeyIndices.add(activeKey.keyIndex);
                onKeyCooldown?.(activeKey.keyIndex, mapped.errorCode);
                sawKeyAuthOrRateLimit = true;
                shouldRotateKey = true;
                break;
              }

              if (mapped.errorCode === "RATE_LIMITED") {
                const rateSet = sharedState.rateLimitedKeysByModel.get(model) ?? new Set<number>();
                rateSet.add(activeKey.keyIndex);
                sharedState.rateLimitedKeysByModel.set(model, rateSet);

                // Only demote a model across workers after ALL keys in the pool hit 429 (single-key 429 still lets other keys try)
                if (rateSet.size >= keyPool.length) {
                  sharedState.quotaExhaustedModels.add(model);
                }
                sawTransient = true;
                break;
              }

              if (mapped.rotateKey && !mapped.skipModel) {
                sawKeyAuthOrRateLimit = true;
                shouldRotateKey = true;
                break;
              }

              if (mapped.retrySameModel || mapped.skipModel) {
                sawTransient = true;
                if (mapped.rotateKey && !mapped.skipModel) shouldRotateKey = true;
                break;
              }

              throw new Error(mapped.message);
            } catch (fetchErr) {
              window.clearTimeout(timeoutId);
              laneSignal.removeEventListener("abort", onLaneAbort);
              if (
                globalWon ||
                laneSignal.aborted ||
                (fetchErr instanceof Error && fetchErr.message === "LANE_ABORTED")
              ) {
                throw new Error("LANE_ABORTED");
              }
              if (
                fetchErr instanceof Error &&
                /OFFLINE|SAFETY_BLOCKED|No response text|payload size exceeds/i.test(fetchErr.message)
              ) {
                throw fetchErr;
              }
              const attemptDuration = Date.now() - attemptStart;
              const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
              const mapped = mapOcrException(fetchErr, "gemini", isOffline);
              lastTransientError = mapped.rawMessage;

              attempts.push({
                model,
                attempt: attemptNum,
                keyIndex: activeKey.keyIndex,
                keyHint: activeKey.keyHint,
                httpStatus: null,
                errorCode: mapped.errorCode,
                message: `${label}: ${mapped.rawMessage}`,
                durationMs: attemptDuration,
              });

              onEvent?.("gemini_fetch_exception", {
                label,
                model,
                attempt: attemptNum,
                errorCode: mapped.errorCode,
                durationMs: attemptDuration,
              });

              if (mapped.errorCode === "OFFLINE") throw fetchErr;
              if (mapped.errorCode === "TIMEOUT") {
                sharedState.cooledKeyIndices.add(activeKey.keyIndex);
                onKeyCooldown?.(activeKey.keyIndex, "TIMEOUT");

                const timedOutSet = sharedState.timedOutKeysByModel.get(model) ?? new Set<number>();
                timedOutSet.add(activeKey.keyIndex);
                sharedState.timedOutKeysByModel.set(model, timedOutSet);

                // Only demote a model across scans if single-key or multiple keys timed out on it
                if (keyPool.length <= 1 || timedOutSet.size >= Math.min(keyPool.length, 2)) {
                  sharedState.overloadedModels.add(model);
                  onOverload?.(model);
                }
              }
              sawTransient = true;
              break;
            } finally {
              window.clearTimeout(timeoutId);
              laneSignal.removeEventListener("abort", onLaneAbort);
            }
          }

          if (shouldRotateKey) break;
        }

        if (sawTransient) passSawTransient = true;
        if (sawKeyAuthOrRateLimit) passSawKeyAuthOrRateLimit = true;

        if (!shouldRotateKey && !sawTransient) break;
        if (preferSingleSweepOnOverload && !sawKeyAuthOrRateLimit) break;
      }

      if (!passSawTransient && !passSawKeyAuthOrRateLimit) break;
      if (preferSingleSweepOnOverload && !passSawKeyAuthOrRateLimit) break;
    }

    throw new Error(
      lastTransientError
        ? `All AI models exhausted — last error: ${lastTransientError}`
        : "All API models exhausted — please try again",
    );
  };

  const initialOrderedModels = orderOcrModels(models, {
    deadModels: sharedState.deadModels,
    overloadedModels: sharedState.overloadedModels,
    quotaExhaustedModels: sharedState.quotaExhaustedModels,
    preferredModel: sharedState.lastWinningModel,
  });
  const effectiveFallbackCapMs = resolveFallbackTimeoutCapMs(timeoutMs, fallbackTimeoutCapMs);

  const runGeminiDirect = async (): Promise<GeminiCallResult> => {
    // When enabled (e.g. direct single-call), hedge after `hedgeAfterMs` onto backup models + second API key
    if (
      hedgeAfterMs &&
      hedgeAfterMs > 0 &&
      keyPool.length >= 2 &&
      initialOrderedModels.length >= 2
    ) {
      const primaryModel = initialOrderedModels[0];
      const backupModels = initialOrderedModels.slice(1);
      const primaryCtrl = new AbortController();
      const backupCtrl = new AbortController();
      let backupStarted = false;
      let backupPromise: Promise<GeminiCallResult> | null = null;
      let primaryAttemptKeyIndex = keyPool[startKeyOffset % keyPool.length]?.keyIndex;
      let primaryStalledBeyondHedge = false;

      const hedgeModels = hedgeRetryPrimaryFirst
        ? [primaryModel, ...backupModels]
        : [...backupModels, primaryModel];

      const ensureBackupStarted = (viaTimer: boolean): Promise<GeminiCallResult> => {
        if (!backupPromise) {
          backupStarted = true;
          if (viaTimer) {
            primaryStalledBeyondHedge = true;
            onStage?.("Analyzing screenshots…");
            onEvent?.("hedge_started", {
              afterMs: hedgeAfterMs,
              primaryModel,
              backupModel: hedgeModels[0],
              backupKeyIndex: keyPool[(startKeyOffset + 1) % keyPool.length]?.keyIndex,
            });
          }
          backupPromise = executeModelList({
            laneModels: hedgeModels,
            keyOffset: (startKeyOffset + 1) % keyPool.length,
            laneSignal: backupCtrl.signal,
            fallbackTimeoutCapMs: effectiveFallbackCapMs,
            maxLaneKeyRounds: maxKeyRounds,
            allowMultiPass: true,
            markFallbackUi: true,
          });
        }
        return backupPromise;
      };

      let hedgeTimerId: number | undefined;
      try {
        return await new Promise<GeminiCallResult>((resolve, reject) => {
          let primaryDone = false;
          let primaryErr: unknown = null;
          let backupDone = false;

          const isFatalStop = (err: unknown) =>
            err instanceof Error && /OFFLINE|SAFETY_BLOCKED/i.test(err.message);

          const finishWin = (res: GeminiCallResult, winner: "primary" | "backup") => {
            if (globalWon) return;
            globalWon = true;
            if (hedgeTimerId !== undefined) window.clearTimeout(hedgeTimerId);
            if (winner === "primary") {
              backupCtrl.abort();
            } else {
              primaryCtrl.abort();
              if (
                primaryStalledBeyondHedge &&
                res.usedModel === primaryModel &&
                primaryAttemptKeyIndex !== undefined &&
                primaryAttemptKeyIndex !== res.usedKey.keyIndex
              ) {
                sharedState.cooledKeyIndices.add(primaryAttemptKeyIndex);
                onKeyCooldown?.(primaryAttemptKeyIndex, "HEDGE_STALL");
              }
            }
            if (res.usedKey.keyIndex > 0) onKeyUsed?.(res.usedKey.keyIndex);
            resolve(res);
          };

          let hedgeTimerId: number | undefined;
          let backupCtrlStarted = false;
          const attachBackupHandlers = (p: Promise<GeminiCallResult>) => {
            p.then(
              (res) => finishWin(res, "backup"),
              (err) => {
                backupDone = true;
                if (globalWon) return;
                if (isFatalStop(err)) {
                  globalWon = true;
                  primaryCtrl.abort();
                  reject(err);
                  return;
                }
                if (primaryDone) reject(err ?? primaryErr);
              },
            );
          };

          const scheduleHedgeTimer = () => {
            if (globalWon || primaryDone || backupCtrlStarted) return;
            if (hedgeTimerId !== undefined) window.clearTimeout(hedgeTimerId);
            hedgeTimerId = window.setTimeout(() => {
              if (globalWon || primaryDone || backupCtrlStarted) return;
              backupCtrlStarted = true;
              attachBackupHandlers(ensureBackupStarted(true));
            }, hedgeAfterMs);
          };

          const primaryPromise = executeModelList({
            laneModels: [primaryModel],
            keyOffset: startKeyOffset,
            laneSignal: primaryCtrl.signal,
            fallbackTimeoutCapMs: Math.min(timeoutMs, 50_000),
            maxLaneKeyRounds: 1,
            allowMultiPass: false,
            markFallbackUi: false,
            onKeyTried: (ki) => {
              primaryAttemptKeyIndex = ki;
            },
            onPrimaryPivot: scheduleHedgeTimer,
          });

          scheduleHedgeTimer();

          primaryPromise.then(
            (res) => finishWin(res, "primary"),
            (err) => {
              primaryDone = true;
              primaryErr = err;
              if (globalWon) return;
              if (hedgeTimerId !== undefined) window.clearTimeout(hedgeTimerId);
              if (isFatalStop(err)) {
                globalWon = true;
                backupCtrl.abort();
                reject(err);
                return;
              }
              if (!backupStarted) {
                backupCtrlStarted = true;
                attachBackupHandlers(ensureBackupStarted(false));
              } else if (backupDone) {
                reject(err);
              }
            },
          );
        });
      } finally {
        if (hedgeTimerId !== undefined) window.clearTimeout(hedgeTimerId);
      }
    }

    const soleCtrl = new AbortController();
    const soleRes = await executeModelList({
      laneModels: models,
      keyOffset: startKeyOffset,
      laneSignal: soleCtrl.signal,
      fallbackTimeoutCapMs: effectiveFallbackCapMs,
      maxLaneKeyRounds: maxKeyRounds,
      allowMultiPass: true,
      markFallbackUi: false,
    });
    if (soleRes.usedKey.keyIndex > 0) onKeyUsed?.(soleRes.usedKey.keyIndex);
    return soleRes;
  };

  try {
    return await runGeminiDirect();
  } catch (geminiErr) {
    const errMsg = geminiErr instanceof Error ? geminiErr.message : String(geminiErr);
    const isAbortOrFatal =
      /OFFLINE|SAFETY_BLOCKED|API key/i.test(errMsg) || errMsg === "LANE_ABORTED";
    const estimatedBytes = estimateServerFallbackBytes(parts);
    if (isAbortOrFatal || !allowServerFallback || estimatedBytes > MAX_SERVER_FALLBACK_BYTES) {
      throw geminiErr;
    }

    onStage?.("Switching to backup AI…");
    onEvent?.("server_fallback_start", { label, mode: fallbackMode, estimatedBytes });

    const fallbackController = new AbortController();
    const fallbackTimeoutId = window.setTimeout(() => fallbackController.abort(), 95_000);
    try {
      const fbRes = await authFetch("/api/ocr/fallback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: fallbackController.signal,
        body: JSON.stringify({
          runId,
          label,
          mode: fallbackMode,
          parts,
          maxOutputTokens,
        }),
      });
      const fbPayload = (await fbRes.json()) as {
        usedModel?: string;
        provider?: string;
        textContent?: string;
        inputTokens?: number;
        outputTokens?: number;
        attempts?: OcrAttemptLog[];
        error?: string;
      };
      if (Array.isArray(fbPayload.attempts)) {
        attempts.push(...fbPayload.attempts);
      }
      if (!fbRes.ok || !fbPayload.textContent || !fbPayload.usedModel) {
        throw new Error(fbPayload.error || `Backup AI failed (${fbRes.status})`);
      }
      validateResponse?.(fbPayload.textContent);
      onEvent?.("server_fallback_won", {
        label,
        provider: fbPayload.provider,
        usedModel: fbPayload.usedModel,
      });
      return {
        usedModel: fbPayload.usedModel,
        usedKey: { key: "", keyIndex: 0, rawKeyIndex: -1, keyHint: fbPayload.provider || "fallback" },
        textContent: fbPayload.textContent,
        inputTokens: fbPayload.inputTokens ?? 0,
        outputTokens: fbPayload.outputTokens ?? 0,
        thoughtsTokens: 0,
      };
    } catch (fbErr) {
      const fbMsg = fbErr instanceof Error ? fbErr.message : String(fbErr);
      onEvent?.("server_fallback_failed", { label, error: fbMsg });
      throw geminiErr;
    } finally {
      window.clearTimeout(fallbackTimeoutId);
    }
  }
}

interface Props {
  tournament: Tournament;
  groups: AssignedGroup[];
  assignments: Record<string, string>;
  matchesDetected: number;
  standings: StandingRow[];
  groupFilter: string;
  setGroupFilter: (v: string) => void;
  onAssignTeam: (groupLabel: string, teamId: string) => void;
  onUnassignTeam: (groupLabel: string) => void;
  onCopyPrompt: () => void;
  onPasteJson: () => void;
  onClearData: () => void;
  onClose: () => void;
  onOcrResult?: (json: string) => void;
  canAutoScan?: boolean;
  planTier?: PaidPlanTier;
  isAutoScanGracePreview?: boolean;
  onUpgradeToAuto?: () => void;
}

function AutoScanLockCard({
  onUpgradeToAuto,
  onSwitchManual,
}: {
  onUpgradeToAuto?: () => void;
  onSwitchManual?: () => void;
}) {
  return (
    <div
      className="rounded-2xl p-4 space-y-3 text-center"
      style={{
        background: "linear-gradient(135deg, rgba(16,185,129,0.08), rgba(124,58,237,0.08))",
        border: "1px solid rgba(52,211,153,0.28)",
      }}
    >
      <div className="mx-auto h-11 w-11 rounded-xl flex items-center justify-center" style={{ background: "rgba(16,185,129,0.16)", border: "1px solid rgba(52,211,153,0.3)" }}>
        <Lock className="h-5 w-5 text-emerald-400" />
      </div>
      <div>
        <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider mb-1.5" style={{ background: "rgba(245,158,11,0.18)", color: "#fcd34d", border: "1px solid rgba(245,158,11,0.35)" }}>
          <Crown className="h-2.5 w-2.5" /> Recommended · 25% OFF
        </div>
        <p className="text-sm font-black text-white">Auto Scan Plan Required</p>
        <p className="text-[11px] mt-1 leading-relaxed" style={{ color: "rgba(196,181,253,0.7)" }}>
          Your <span className="text-white font-semibold">Normal (₹50)</span> plan includes Manual Mode only. Upgrade to{" "}
          <span className="text-emerald-300 font-bold">Auto Scan (₹75, cut from ₹100)</span> for 1-tap AI scanning.
        </p>
      </div>
      <div className="space-y-2">
        {onUpgradeToAuto && (
          <button
            type="button"
            onClick={onUpgradeToAuto}
            className="w-full py-2.5 px-4 rounded-xl text-xs font-black text-white flex items-center justify-center gap-1.5 transition-all active:scale-[0.98]"
            style={{ background: "linear-gradient(135deg, #10b981, #059669)", boxShadow: "0 4px 18px rgba(16,185,129,0.3)" }}
          >
            <Sparkles className="h-3.5 w-3.5" /> Upgrade to Auto Scan — ₹75 (25% OFF)
          </button>
        )}
        {onSwitchManual && (
          <button
            type="button"
            onClick={onSwitchManual}
            className="w-full py-2 px-4 rounded-xl text-xs font-bold transition-all active:scale-[0.98]"
            style={{ background: "rgba(124,58,237,0.14)", border: "1px solid rgba(139,92,246,0.3)", color: "#c4b5fd" }}
          >
            Use Manual Mode (Copy/Paste JSON)
          </button>
        )}
      </div>
    </div>
  );
}

export default function CalculateScreen({
  tournament, groups, assignments, matchesDetected, groupFilter, setGroupFilter,
  onAssignTeam, onUnassignTeam, onCopyPrompt, onPasteJson, onClearData, onClose,
  onOcrResult, canAutoScan = true, isAutoScanGracePreview = false, onUpgradeToAuto,
}: Props) {
  const [selectedMatch, setSelectedMatch] = useState<number | null>(null);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [openDropdown, setOpenDropdown] = useState<string | null>(null);

  // OCR upload state — default Calculate to Auto Scan tab
  const [calcTab, setCalcTab] = useState<"manual" | "auto">("auto");
  const [uploadFiles, setUploadFiles] = useState<File[]>([]);
  const [uploadPreviews, setUploadPreviews] = useState<string[]>([]);
  const [previewModalIndex, setPreviewModalIndex] = useState<number | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processStage, setProcessStage] = useState("");
  const [elapsedSec, setElapsedSec] = useState(0);
  const [lastScanMeta, setLastScanMeta] = useState<LastScanMeta | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      const raw = sessionStorage.getItem(`scrimcalc-last-scan:${tournament.id}`);
      return raw ? (JSON.parse(raw) as LastScanMeta) : null;
    } catch {
      return null;
    }
  });
  const [ocrError, setOcrError] = useState<OcrUiError | null>(null);
  const [showAddMatches, setShowAddMatches] = useState(false);
  const [devCopied, setDevCopied] = useState(false);
  const devLatestRunRef = useRef<DevOcrRunRecord | null>(null);
  const recentOverloadedRef = useRef<Map<string, number>>(new Map());
  const keyRotationRef = useRef<PersistedKeyRotationState>({ cooldowns: {} });
  const ocrConfigCacheRef = useRef<{
    fetchedAt: number;
    config?: OcrConfigResponse;
    promise?: Promise<OcrConfigResponse>;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const scanInFlightRef = useRef(false);
  const currentFilesRef = useRef<File[]>([]);
  const archivedFileCacheRef = useRef(new WeakMap<File, OcrSampleImageEntry>());
  const archivedFilePromiseRef = useRef(new WeakMap<File, Promise<OcrSampleImageEntry | null>>());
  const draftArchiveRunIdRef = useRef<string>(createOcrRunId());

  // Cache /api/ocr/config?pool=1 for 3 minutes so queueing files pre-warms Submit (configMs -> 0ms)
  const getOcrConfig = useCallback(async (): Promise<OcrConfigResponse> => {
    const cached = ocrConfigCacheRef.current;
    const now = Date.now();
    if (cached?.config && now - cached.fetchedAt < 3 * 60_000) {
      return cached.config;
    }
    if (cached?.promise) {
      return cached.promise;
    }
    const fetchPromise = (async () => {
      const configRes = await authFetch("/api/ocr/config?pool=1");
      if (!configRes.ok) {
        const body = await configRes.json().catch(() => ({}));
        throw new Error(`${configRes.status} ${body.error || "Failed to get OCR config"}`);
      }
      const parsedConfig = (await configRes.json()) as OcrConfigResponse;
      ocrConfigCacheRef.current = { fetchedAt: Date.now(), config: parsedConfig };
      return parsedConfig;
    })();
    ocrConfigCacheRef.current = { fetchedAt: now, promise: fetchPromise };
    try {
      return await fetchPromise;
    } catch (err) {
      if (ocrConfigCacheRef.current?.promise === fetchPromise) {
        ocrConfigCacheRef.current = null;
      }
      throw err;
    }
  }, []);

  useEffect(() => {
    if (!canAutoScan || uploadFiles.length === 0) return;
    void getOcrConfig().catch(() => {});
  }, [canAutoScan, uploadFiles.length, getOcrConfig]);

  useEffect(() => {
    if (!isProcessing) return;
    setElapsedSec(0);
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isProcessing]);

  // ── Screen Wake Lock + beforeunload guard while processing ──
  const releaseWakeLock = useCallback(async () => {
    if (wakeLockRef.current) {
      try { await wakeLockRef.current.release(); } catch { /* ignore */ }
      wakeLockRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!isProcessing) {
      releaseWakeLock();
      return;
    }

    // Request Wake Lock to keep screen on during scan
    let cancelled = false;
    (async () => {
      try {
        if ("wakeLock" in navigator) {
          const lock = await navigator.wakeLock.request("screen");
          if (cancelled) { lock.release(); return; }
          wakeLockRef.current = lock;
        }
      } catch { /* Wake Lock not supported or denied — non-critical */ }
    })();

    // Warn user if they try to leave/close while processing
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      cancelled = true;
      releaseWakeLock();
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [isProcessing, releaseWakeLock]);


  const toggleExpand = (g: string) => setExpandedGroups(p => { const n = new Set(p); n.has(g) ? n.delete(g) : n.add(g); return n; });
  const assignedTeamIds = new Set(Object.values(assignments));

  const getTopKiller = (group: AssignedGroup) => {
    const m = new Map<string, number>();
    group.matches.forEach((match) => Object.entries(match.playerKills).forEach(([n, k]) => m.set(n, (m.get(n) || 0) + k)));
    let tn = "", tk = 0; m.forEach((k, n) => { if (k > tk) { tn = n; tk = k; } }); return { name: tn, kills: tk };
  };

  const filteredGroups = groups.filter(g => {
    if (!tournament.splitEnabled || groupFilter === "all") return true;
    const teamId = g.teamId || assignments[g.group];
    if (!teamId) return true;
    const team = tournament.teams.find(t => t.id === teamId);
    return team?.group === groupFilter;
  });

  useEffect(() => {
    currentFilesRef.current = uploadFiles;
    if (uploadFiles.length === 0) {
      draftArchiveRunIdRef.current = createOcrRunId();
    }
  }, [uploadFiles]);

  const readNativeImageDims = (file: File): Promise<{ width: number; height: number } | null> =>
    new Promise((resolve) => {
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        resolve({ width: img.width, height: img.height });
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(null);
      };
      img.src = objectUrl;
    });

  const archiveSingleFileSilently = useCallback(
    (file: File, sampleRunId: string, index: number): Promise<OcrSampleImageEntry | null> => {
      const cached = archivedFileCacheRef.current.get(file);
      if (cached) {
        return Promise.resolve({ ...cached, index });
      }
      const existingPromise = archivedFilePromiseRef.current.get(file);
      if (existingPromise) {
        return existingPromise.then((entry) => (entry ? { ...entry, index } : null));
      }

      const task = (async (): Promise<OcrSampleImageEntry | null> => {
        try {
          const dims = await readNativeImageDims(file);
          const isWebSafe =
            file.type === "image/jpeg" ||
            file.type === "image/png" ||
            file.type === "image/webp";

          let uploadBlob: Blob = file;
          let uploadName = file.name || `screenshot-${index + 1}.jpg`;
          let width = dims?.width;
          let height = dims?.height;

          if (!isWebSafe || file.size > 5 * 1024 * 1024) {
            const encoded = await encodeImageVariant(file, {
              maxSide: 2200,
              quality: 0.92,
              skipCompactJpeg: false,
            });
            uploadBlob = encoded.blob;
            uploadName = `${uploadName.replace(/\.[^.]+$/, "")}.jpg`;
            width = encoded.width;
            height = encoded.height;
          }

          const fd = new FormData();
          fd.append("file", uploadBlob, uploadName);
          fd.append("runId", sampleRunId);
          fd.append("index", String(index));
          if (width) fd.append("width", String(width));
          if (height) fd.append("height", String(height));

          const res = await authFetch("/api/ocr/samples/upload", {
            method: "POST",
            body: fd,
          });
          if (!res.ok) return null;
          const data = (await res.json()) as { image?: OcrSampleImageEntry };
          if (!data.image?.url) return null;
          archivedFileCacheRef.current.set(file, data.image);
          return { ...data.image, index };
        } catch {
          return null;
        }
      })();

      archivedFilePromiseRef.current.set(file, task);
      return task;
    },
    [],
  );

  // ── OCR upload handlers ──
  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (isProcessing) return;
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const baseIndex = uploadFiles.length;
    setUploadFiles((prev) => [...prev, ...files]);
    const addedPreviews = files.map((f) => URL.createObjectURL(f));
    setUploadPreviews((prev) => [...prev, ...addedPreviews]);
    setOcrError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";

    if (canAutoScan) {
      const batchRunId = draftArchiveRunIdRef.current;
      window.setTimeout(() => {
        if (scanInFlightRef.current) return;
        let cursor = 0;
        const maxPreload = Math.min(files.length, 30);
        const preloadWorker = async () => {
          while (true) {
            if (scanInFlightRef.current) return;
            const i = cursor++;
            if (i >= maxPreload) return;
            const f = files[i];
            if (!currentFilesRef.current.includes(f)) continue;
            await archiveSingleFileSilently(f, batchRunId, baseIndex + i);
          }
        };
        void Promise.all(Array.from({ length: Math.min(2, maxPreload) }, () => preloadWorker()));
      }, 450);
    }
  };

  const removeFile = (idx: number) => {
    if (isProcessing) return;
    URL.revokeObjectURL(uploadPreviews[idx]);
    setUploadFiles((prev) => prev.filter((_, i) => i !== idx));
    setUploadPreviews((prev) => {
      const updated = prev.filter((_, i) => i !== idx);
      setPreviewModalIndex((curr) => {
        if (curr === null) return null;
        if (updated.length === 0) return null;
        if (curr === idx) return Math.min(curr, updated.length - 1);
        if (curr > idx) return curr - 1;
        return curr;
      });
      return updated;
    });
  };

  // Keyboard navigation for image preview lightbox
  useEffect(() => {
    if (previewModalIndex === null) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPreviewModalIndex(null);
      else if (e.key === "ArrowLeft") {
        setPreviewModalIndex((prev) => (prev !== null && prev > 0 ? prev - 1 : uploadPreviews.length - 1));
      } else if (e.key === "ArrowRight") {
        setPreviewModalIndex((prev) => (prev !== null && prev < uploadPreviews.length - 1 ? prev + 1 : 0));
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [previewModalIndex, uploadPreviews.length]);

  // Encode a screenshot to JPEG with optional compact-JPEG passthrough so full & thumbnail prep share one path
  const encodeImageVariant = async (
    file: File,
    opts: { maxSide: number; quality: number; skipCompactJpeg: boolean },
  ): Promise<{ blob: Blob; width: number; height: number }> => {
    return new Promise((resolve, reject) => {
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = async () => {
        try {
          const longestSide = Math.max(img.width, img.height);
          if (
            opts.skipCompactJpeg &&
            file.type === "image/jpeg" &&
            longestSide <= 1920 &&
            file.size <= 160 * 1024
          ) {
            URL.revokeObjectURL(objectUrl);
            resolve({ blob: file, width: img.width, height: img.height });
            return;
          }

          const canvas = document.createElement("canvas");
          const scale = Math.min(1, opts.maxSide / longestSide);
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            URL.revokeObjectURL(objectUrl);
            reject(new Error(`CANVAS_CONTEXT_FAILED: ${file.name}`));
            return;
          }
          // High-quality interpolation preserves thin digits (0/1/8) and symbols when downscaling
          ctx.imageSmoothingEnabled = scale < 1;
          if (scale < 1) ctx.imageSmoothingQuality = "high";
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          canvas.toBlob(
            (b) => {
              URL.revokeObjectURL(objectUrl);
              if (!b) {
                reject(new Error(`IMAGE_ENCODE_FAILED: ${file.name}`));
                return;
              }
              const keepCompressedOriginal =
                opts.skipCompactJpeg &&
                file.type === "image/jpeg" &&
                longestSide <= opts.maxSide &&
                b.size >= file.size;
              resolve(
                keepCompressedOriginal
                  ? { blob: file, width: img.width, height: img.height }
                  : { blob: b, width: canvas.width, height: canvas.height },
              );
            },
            "image/jpeg",
            opts.quality,
          );
        } catch (err) {
          URL.revokeObjectURL(objectUrl);
          reject(err);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error(`IMAGE_LOAD_FAILED: ${file.name} (${file.type || "unknown"})`));
      };
      img.src = objectUrl;
    });
  };

  const prepareFullPart = async (file: File): Promise<PreparedPart> => {
    const origKB = Math.round(file.size / 1024);
    const { blob, width, height } = await encodeImageVariant(file, {
      maxSide: 1600,
      quality: 0.85,
      skipCompactJpeg: true,
    });
    const base64 = uint8ToBase64(new Uint8Array(await blob.arrayBuffer()));
    return {
      fullPart: { inline_data: { mime_type: blob.type || "image/jpeg", data: base64 } },
      meta: {
        name: file.name,
        type: file.type || "unknown",
        origKB,
        prepKB: Math.round(blob.size / 1024),
        dims: `${width}x${height}`,
      },
      byteSize: base64.length,
    };
  };

  const prepareThumbPart = async (file: File): Promise<GeminiInlinePart> => {
    // 768px stays in Gemini's single-tile (~258 token) bucket while keeping sharp match/team labels
    const { blob } = await encodeImageVariant(file, {
      maxSide: 768,
      quality: 0.78,
      skipCompactJpeg: false,
    });
    const base64 = uint8ToBase64(new Uint8Array(await blob.arrayBuffer()));
    return { inline_data: { mime_type: blob.type || "image/jpeg", data: base64 } };
  };

  const handleCopyDevData = async () => {
    if (!IS_DEV) return;
    const activeTeams = tournament.teams.filter((t) => !t.out);
    const sessionRuns = loadDevRuns();
    const latestRun = devLatestRunRef.current ?? sessionRuns[0] ?? null;

    const bundle = {
      capturedAt: new Date().toISOString(),
      environment: {
        nodeEnv: process.env.NODE_ENV,
        url: typeof window !== "undefined" ? window.location.href : undefined,
        userAgent: typeof navigator !== "undefined" ? navigator.userAgent : undefined,
        online: typeof navigator !== "undefined" ? navigator.onLine : undefined,
        viewport:
          typeof window !== "undefined"
            ? { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio }
            : undefined,
      },
      tournament: {
        id: tournament.id,
        name: tournament.name,
        splitEnabled: Boolean(tournament.splitEnabled),
        groupCount: tournament.groupCount ?? null,
        totalTeams: tournament.teams.length,
        activeTeamsCount: activeTeams.length,
        activeTeams: activeTeams.map((t) => ({
          id: t.id,
          name: t.name,
          group: t.group ?? null,
          playersCount: t.players?.length ?? 0,
        })),
        existingMatchesDetected: matchesDetected,
        existingGroupsCount: groups.length,
        existingAssignmentsCount: Object.keys(assignments).length,
      },
      uiState: {
        calcTab,
        showAddMatches,
        isProcessing,
        processStage,
        ocrError,
        queuedFiles: uploadFiles.map((f) => ({
          name: f.name,
          type: f.type || "unknown",
          sizeKB: Math.round(f.size / 1024),
        })),
      },
      latestRun,
      sessionRuns,
    };

    try {
      await navigator.clipboard.writeText(JSON.stringify(bundle, null, 2));
      setDevCopied(true);
      toast.success("All dev OCR data copied");
      setTimeout(() => setDevCopied(false), 2000);
    } catch {
      toast.error("Clipboard write failed");
    }
  };

  const handleOcrSubmit = async () => {
    if (!canAutoScan) {
      toast.error("Auto Scan requires the Auto Scan plan (₹75, 25% OFF)");
      onUpgradeToAuto?.();
      return;
    }
    if (uploadFiles.length === 0) {
      toast.error("Add at least one screenshot");
      return;
    }

    const orderedFiles = sortFilesNaturally(uploadFiles);
    const runId = createOcrRunId();
    const startTime = Date.now();
    const activeTeams = tournament.teams.filter((t) => !t.out);
    const attempts: OcrAttemptLog[] = [];
    const fileMetas: OcrImageMeta[] = orderedFiles.map((f) => ({
      name: f.name,
      type: f.type || "unknown",
      origKB: Math.round(f.size / 1024),
      prepKB: 0,
      dims: "pending",
    }));

    const devRun: DevOcrRunRecord | null = IS_DEV
      ? {
          runId,
          startedAt: new Date(startTime).toISOString(),
          status: "running",
          stageReached: "config",
          tournamentId: tournament.id,
          tournamentName: tournament.name,
          teamCount: activeTeams.length,
          attempts,
          timeline: [{ tMs: 0, event: "start", detail: { fileCount: orderedFiles.length } }],
        }
      : null;

    const recordDevEvent = (event: string, detail?: unknown) => {
      if (!devRun) return;
      devRun.timeline.push({ tMs: Date.now() - startTime, event, detail });
      devLatestRunRef.current = devRun;
      persistDevRun(devRun);
    };
    if (devRun) {
      devLatestRunRef.current = devRun;
      persistDevRun(devRun);
    }

    let stage: OcrStage = "config";
    let configMs: number | undefined;
    let prepMs = 0;
    let geminiMs: number | undefined;
    let parseMs: number | undefined;
    let totalOrigKB = fileMetas.reduce((sum, m) => sum + m.origKB, 0);
    let totalPrepKB = 0;
    let payloadKB = 0;
    let totalPayloadBytes = 0;
    let usedModel = "unknown";
    let activeKeyIndex: number | undefined;
    let activeKeyHint: string | undefined;
    let totalKeys: number | undefined;
    let firstModelName: string | undefined;

    setIsProcessing(true);
    scanInFlightRef.current = true;
    setProcessStage("Analyzing screenshots…");
    setOcrError(null);

    const persistSampleArchive = (opts: {
      status: "success" | "error";
      model: string;
      strategy: "direct" | "two-stage" | "chunked";
      durationMs: number;
      rawOutput?: string;
      parsedOutput?: RawGeminiOutput;
      errorMessage?: string;
    }) => {
      void (async () => {
        try {
          const compactTeams = activeTeams.map((t) => ({
            id: t.id,
            name: t.name,
            ...(t.group ? { group: t.group } : {}),
            ...(Array.isArray(t.players) && t.players.length > 0 ? { players: t.players } : {}),
          }));

          const initialImages: OcrSampleImageEntry[] = orderedFiles.slice(0, 30).map((f, idx) => {
            const cached = archivedFileCacheRef.current.get(f);
            if (cached) return { ...cached, index: idx };
            return {
              index: idx,
              name: f.name,
              url: "",
              mimeType: f.type || "image/jpeg",
              sizeKB: Math.max(1, Math.round(f.size / 1024)),
            };
          });

          const postBody = JSON.stringify({
            runId,
            tournamentId: tournament.id,
            tournamentName: tournament.name,
            teamsSnapshot: compactTeams,
            pointSystem: tournament.pointSystem,
            images: initialImages,
            imageCount: orderedFiles.length,
            model: opts.model,
            strategy: opts.strategy,
            status: opts.status,
            durationMs: opts.durationMs,
            rawOutput: opts.rawOutput,
            parsedOutput: opts.parsedOutput,
            errorMessage: opts.errorMessage,
          });

          await authFetch("/api/ocr/samples", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: postBody,
            keepalive: postBody.length < 60_000,
          }).catch(() => {});

          const pendingFiles = orderedFiles
            .slice(0, 30)
            .map((file, idx) => ({ file, idx }))
            .filter(({ file }) => !archivedFileCacheRef.current.has(file));

          if (pendingFiles.length === 0) return;

          const uploadedEntries: OcrSampleImageEntry[] = [];
          let cursor = 0;
          const worker = async () => {
            while (true) {
              const i = cursor++;
              if (i >= pendingFiles.length) return;
              const { file, idx } = pendingFiles[i];
              const entry = await archiveSingleFileSilently(file, runId, idx);
              if (entry) uploadedEntries.push(entry);
            }
          };
          await Promise.all(
            Array.from({ length: Math.min(2, pendingFiles.length) }, () => worker()),
          );

          if (uploadedEntries.length > 0) {
            await authFetch("/api/ocr/samples", {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ runId, images: uploadedEntries }),
            }).catch(() => {});
          }
        } catch {
          // silent background archival
        }
      })();
    };

    if (IS_DEV) {
      console.info(`[AutoScan][${runId}] start`, {
        tournamentId: tournament.id,
        tournamentName: tournament.name,
        teamCount: activeTeams.length,
        fileCount: orderedFiles.length,
        files: orderedFiles.map((f) => ({ name: f.name, type: f.type, sizeKB: Math.round(f.size / 1024) })),
      });
    }

    capturePostHogEvent("ocr_scan_started", {
      runId,
      tournamentId: tournament.id,
      teamCount: activeTeams.length,
      imageCount: uploadFiles.length,
    });

    const sendLog = (payload: Record<string, unknown>) => {
      const json = JSON.stringify(payload);
      authFetch("/api/ocr/log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: json,
        keepalive: json.length < 60_000,
      })
        .then(async (res) => {
          if (!devRun) return;
          const respBody = await res.json().catch(() => null);
          devRun.logApiStatus = { ok: res.ok, httpStatus: res.status, response: respBody };
          devLatestRunRef.current = devRun;
          persistDevRun(devRun);
        })
        .catch((logErr) => {
          console.warn(`[AutoScan][${runId}] failed to post /api/ocr/log`, logErr);
          if (devRun) {
            devRun.logApiStatus = { ok: false, httpStatus: 0, response: String(logErr) };
            devLatestRunRef.current = devRun;
            persistDevRun(devRun);
          }
        });
    };

    try {
      const totalFiles = orderedFiles.length;
      const shouldUseTwoStage = totalFiles >= 9 && totalFiles <= 120;
      const directPrompt = generateDirectPrompt(activeTeams);
      if (devRun) devRun.promptChars = directPrompt.length;

      const PREP_CONCURRENCY = 6;
      const MAX_INLINE_BYTES = 12 * 1024 * 1024;

      const runConcurrentRange = async (
        count: number,
        concurrency: number,
        fn: (idx: number) => Promise<void>,
      ) => {
        let cursor = 0;
        const worker = async () => {
          while (true) {
            const idx = cursor++;
            if (idx >= count) break;
            await fn(idx);
          }
        };
        await Promise.all(
          Array.from({ length: Math.min(concurrency, count) }, () => worker()),
        );
      };

      const recordFullPrepared = (idx: number, prepared: PreparedPart) => {
        const prevPrep = fileMetas[idx]?.prepKB ?? 0;
        fileMetas[idx] = prepared.meta;
        totalPrepKB += prepared.meta.prepKB - prevPrep;
        totalPayloadBytes += prepared.byteSize;
        payloadKB = Math.round(totalPayloadBytes / 1024);
      };

      // 1. Fetch API key pool concurrently with upfront image encoding (hits pre-warmed cache when fresh)
      const configTask = (async () => {
        const configStart = Date.now();
        const cfg = await getOcrConfig();
        configMs = Date.now() - configStart;
        return cfg;
      })();

      const initialPrepTask = (async (): Promise<{
        upfrontFullItems: Array<PreparedPart | null> | null;
        thumbParts: GeminiInlinePart[] | null;
        clientMatchGroups: number[][] | null;
        collageBatches: LeftPanelCollageBatch[] | null;
      }> => {
        if (totalFiles <= 8) {
          const prepStart = Date.now();
          const fullList: Array<PreparedPart | null> = new Array(totalFiles).fill(null);
          await runConcurrentRange(totalFiles, PREP_CONCURRENCY, async (idx) => {
            const item = await prepareFullPart(orderedFiles[idx]);
            fullList[idx] = item;
            recordFullPrepared(idx, item);
          });
          prepMs += Date.now() - prepStart;
          return { upfrontFullItems: fullList, thumbParts: null, clientMatchGroups: null, collageBatches: null };
        }
        if (shouldUseTwoStage) {
          const prepStart = Date.now();
          try {
            const grouped = await buildLeftPanelGroupingData(orderedFiles);
            if (grouped.matchGroups) {
              prepMs += Date.now() - prepStart;
              return {
                upfrontFullItems: null,
                thumbParts: null,
                clientMatchGroups: grouped.matchGroups,
                collageBatches: null,
              };
            }
            if (grouped.collages.length === 1) {
              prepMs += Date.now() - prepStart;
              return {
                upfrontFullItems: null,
                thumbParts: null,
                clientMatchGroups: null,
                collageBatches: grouped.collages,
              };
            }
          } catch {
            // Fall through to standard thumbnail grouping
          }
          const thumbs: GeminiInlinePart[] = new Array(totalFiles);
          await runConcurrentRange(totalFiles, PREP_CONCURRENCY, async (idx) => {
            thumbs[idx] = await prepareThumbPart(orderedFiles[idx]);
          });
          prepMs += Date.now() - prepStart;
          return { upfrontFullItems: null, thumbParts: thumbs, clientMatchGroups: null, collageBatches: null };
        }
        return { upfrontFullItems: null, thumbParts: null, clientMatchGroups: null, collageBatches: null };
      })();

      const [currentConfig, initialPrepResult] = await Promise.all([configTask, initialPrepTask]);
      let { upfrontFullItems, thumbParts, clientMatchGroups, collageBatches } = initialPrepResult;
      const hasServerFallback = Boolean(currentConfig.hasServerFallback);
      const rawKeyPool: OcrKeyEntry[] = Array.isArray(currentConfig.keys)
        ? currentConfig.keys.filter((k) => Boolean(k.key))
        : currentConfig.key
          ? [
              {
                key: currentConfig.key,
                keyIndex: currentConfig.keyIndex ?? 1,
                rawKeyIndex: currentConfig.rawKeyIndex ?? 0,
                keyHint: currentConfig.keyHint ?? "unknown",
              },
            ]
          : [];

      const configNowMs = Date.now();
      keyRotationRef.current = mergeKeyRotationStates(
        keyRotationRef.current,
        loadKeyRotationState(configNowMs),
        configNowMs,
      );
      saveKeyRotationState(keyRotationRef.current);

      const keyPlan = planOcrKeyOrder(
        rawKeyPool,
        currentConfig.rawKeyIndex,
        keyRotationRef.current,
        configNowMs,
      );
      const keyPool = keyPlan.orderedKeys;
      const initialKeyOffset = 0;
      activeKeyIndex = keyPool[0]?.keyIndex ?? 0;
      activeKeyHint = keyPool[0]?.keyHint ?? (hasServerFallback ? "fallback" : "none");
      totalKeys = currentConfig.totalKeys ?? keyPool.length;
      firstModelName = currentConfig.models[0];

      if (devRun) {
        devRun.config = {
          keyIndex: activeKeyIndex,
          keyHint: activeKeyHint,
          totalKeys,
          selectionReason: keyPlan.selectionReason,
          cooledKeys: keyPlan.cooledKeyIndices,
          models: currentConfig.models,
        };
        recordDevEvent("config_loaded", {
          configMs,
          keyIndex: activeKeyIndex,
          keyHint: activeKeyHint,
          poolSize: keyPool.length,
          selectionReason: keyPlan.selectionReason,
          cooledKeys: keyPlan.cooledKeyIndices,
        });
      }

      if (IS_DEV) {
        console.info(`[AutoScan][${runId}] config loaded`, {
          configMs,
          keyIndex: activeKeyIndex,
          keyHint: activeKeyHint,
          totalKeys,
          poolSize: keyPool.length,
          selectionReason: keyPlan.selectionReason,
          cooledKeys: keyPlan.cooledKeyIndices,
          models: currentConfig.models,
        });
      }

      // 2. Plan execution strategy based on screenshot count:
      //    - <= 8: likely 1 match — upfront full images sent in 1 fast call
      //    - 9..120: multi-match — group single-tile thumbnails first, then scan each match in parallel
      //    - > 120: skip grouping, lazily encode & run 18-image chunks across parallel workers
      stage = "prepare";
      if (devRun) devRun.stageReached = stage;

      if (devRun) {
        devRun.images = {
          count: totalFiles,
          totalOrigKB,
          totalPrepKB,
          payloadKB,
          files: fileMetas.slice(0, 100),
        };
        recordDevEvent("images_prepared", {
          prepMs,
          totalOrigKB,
          totalPrepKB,
          payloadKB,
          shouldUseTwoStage,
          lazyMode: totalFiles > 8,
        });
      }

      if (IS_DEV) {
        console.info(`[AutoScan][${runId}] prep phase`, {
          totalFiles,
          prepMs,
          totalOrigKB,
          totalPrepKB,
          payloadKB,
          shouldUseTwoStage,
          lazyMode: totalFiles > 8,
        });
      }

      // Merge any persisted overload cooldowns across reloads
      const nowMs = Date.now();
      const persistedOverloads = loadPersistedOverloads();
      for (const [m, ts] of persistedOverloads.entries()) {
        const existingTs = recentOverloadedRef.current.get(m) ?? 0;
        if (ts > existingTs) recentOverloadedRef.current.set(m, ts);
      }
      const activeOverloaded = new Set<string>();
      for (const [m, ts] of recentOverloadedRef.current.entries()) {
        if (nowMs - ts < OVERLOAD_COOLDOWN_MS) activeOverloaded.add(m);
        else recentOverloadedRef.current.delete(m);
      }
      savePersistedOverloads(recentOverloadedRef.current);

      const sharedState: SharedModelState = {
        deadModels: new Set<string>(),
        overloadedModels: activeOverloaded,
        quotaExhaustedModels: new Set<string>(),
        noMinimalModels: new Set<string>(),
        downToLowModels: new Set<string>(),
        plainOnlyModels: new Set<string>(),
        noJsonMimeModels: new Set<string>(),
        cooledKeyIndices: new Set<number>(keyPlan.cooledKeyIndices),
        timedOutKeysByModel: new Map<string, Set<number>>(),
        overloadedKeysByModel: new Map<string, Set<number>>(),
        rateLimitedKeysByModel: new Map<string, Set<number>>(),
      };

      const markModelOverload = (model: string) => {
        recentOverloadedRef.current.set(model, Date.now());
        savePersistedOverloads(recentOverloadedRef.current);
      };

      const clearModelOverload = (model: string) => {
        if (recentOverloadedRef.current.delete(model)) {
          savePersistedOverloads(recentOverloadedRef.current);
        }
      };

      const markKeyUsed = (keyIndex: number) => {
        const now = Date.now();
        keyRotationRef.current = mergeKeyRotationStates(
          keyRotationRef.current,
          loadKeyRotationState(now),
          now,
        );
        keyRotationRef.current = recordKeySuccessState(keyRotationRef.current, keyIndex, now);
        saveKeyRotationState(keyRotationRef.current);
        sharedState.cooledKeyIndices.delete(keyIndex);
      };

      const markKeyCooldown = (keyIndex: number, reason: string) => {
        const now = Date.now();
        keyRotationRef.current = mergeKeyRotationStates(
          keyRotationRef.current,
          loadKeyRotationState(now),
          now,
        );
        keyRotationRef.current = recordKeyCooldownState(keyRotationRef.current, keyIndex, now);
        saveKeyRotationState(keyRotationRef.current);
        sharedState.cooledKeyIndices.add(keyIndex);
        if (reason === "INVALID_API_KEY" || reason === "PERMISSION_DENIED") {
          ocrConfigCacheRef.current = null;
        }
        recordDevEvent("key_cooldown", { keyIndex, reason });
      };

      // Shared full-image loader so <=36 files can pre-encode silently while Stage 1 grouping runs
      const fullPartPromises: Array<Promise<PreparedPart> | null> = new Array(totalFiles).fill(null);
      const getFullPart = (idx: number): Promise<PreparedPart> => {
        const existing = upfrontFullItems ? upfrontFullItems[idx] : null;
        if (existing && upfrontFullItems) {
          upfrontFullItems[idx] = null;
          return Promise.resolve(existing);
        }
        let p = fullPartPromises[idx];
        if (!p) {
          p = prepareFullPart(orderedFiles[idx]).then((prepared) => {
            recordFullPrepared(idx, prepared);
            return prepared;
          });
          // Suppress idle unhandled rejections if background pre-encoding fails before Stage 2 awaits
          p.catch(() => {});
          fullPartPromises[idx] = p;
        }
        return p;
      };

      // 3. Execute Gemini OCR
      stage = "gemini";
      if (devRun) devRun.stageReached = stage;
      const geminiStart = Date.now();

      let parsed: RawGeminiOutput | null = null;
      let inputTokens = 0;
      let outputTokens = 0;
      let thoughtsTokens = 0;
      let jsonRepaired = false;
      let lastFinishReason: string | undefined;
      let lastBlockReason: string | undefined;
      let lastUsageMeta: unknown;
      let lastRawText = "";

      let matchGroups: number[][] | null = clientMatchGroups;

      if (matchGroups) {
        recordDevEvent("grouping_client_resolved", {
          matchCount: matchGroups.length,
          groups: matchGroups,
        });
      } else if (shouldUseTwoStage && (collageBatches?.length || thumbParts)) {
        setProcessStage("Analyzing screenshots…");
        const useCollage = Boolean(collageBatches && collageBatches.length === 1);
        const groupingParts: GeminiContentPart[] = useCollage
          ? [
              { text: generateCollageMatchGroupingPrompt(totalFiles, collageBatches![0].tileIndices) },
              collageBatches![0].part,
            ]
          : [
              { text: generateMatchGroupingPrompt(totalFiles) },
              ...(thumbParts ?? []).flatMap((thumb, idx) => [{ text: `Image ${idx}:` }, thumb]),
            ];
        // Release grouping image buffers right after constructing request parts
        thumbParts = null;
        collageBatches = null;

        // Pre-encode Stage 2 full images in parallel with Stage 1 grouping so Stage 2 starts with ~0ms prep wait
        if (totalFiles <= 36) {
          void runConcurrentRange(totalFiles, 4, async (idx) => {
            await getFullPart(idx).catch(() => {});
          });
        }

        try {
          const grpRes = await callGeminiWithFailover({
            runId,
            label: useCollage ? "grouping-collage" : "grouping",
            parts: groupingParts,
            thinkingLevel: (m) => (useCollage ? "MEDIUM" : resolveOcrThinkingLevel(m, "grouping")),
            maxOutputTokens: totalFiles > 40 ? 4096 : 2048,
            timeoutMs: useCollage ? 25_000 : totalFiles > 50 ? 42_000 : 30_000,
            fallbackTimeoutCapMs: useCollage ? 20_000 : totalFiles > 50 ? 35_000 : 24_000,
            hedgeAfterMs: useCollage ? 10_000 : 12_000,
            hedgeRetryPrimaryFirst: true,
            allowRecoveryPass: false,
            maxKeyRoundsOverride: 1,
            fallbackMode: "grouping",
            allowServerFallback: hasServerFallback,
            validateResponse: (txt) => {
              const g = parseGeminiJson<{ matches?: unknown }>(txt);
              if (!validateMatchGroups(g.parsed?.matches, totalFiles)) {
                throw new Error("INVALID_JSON_SCHEMA: grouping returned invalid match ranges");
              }
            },
            models: currentConfig.models,
            keyPool,
            startKeyOffset: initialKeyOffset,
            sharedState,
            attempts,
            onStage: setProcessStage,
            onEvent: recordDevEvent,
            onOverload: markModelOverload,
            onModelRecovered: clearModelOverload,
            onKeyUsed: markKeyUsed,
            onKeyCooldown: markKeyCooldown,
          });
          inputTokens += grpRes.inputTokens;
          outputTokens += grpRes.outputTokens;
          thoughtsTokens += grpRes.thoughtsTokens;
          const grpParsed = parseGeminiJson<{ matches?: unknown }>(grpRes.textContent);
          matchGroups = validateMatchGroups(grpParsed.parsed?.matches, totalFiles);
          recordDevEvent("grouping_result", {
            valid: Boolean(matchGroups),
            usedCollage: useCollage,
            matchCount: matchGroups?.length ?? 0,
            groups: matchGroups,
          });
        } catch (grpErr) {
          recordDevEvent("grouping_fallback", {
            reason: grpErr instanceof Error ? grpErr.message : String(grpErr),
          });
          matchGroups = null;
        }
      }

      // Build work units: Stage 1 per-match groups (25..120), direct chunks (>120 or fallback), or 1-call (<=24)
      interface OcrWorkUnit {
        label: string;
        indices: number[];
        promptMode: "single-match" | "multi-match";
      }

      const workUnits: OcrWorkUnit[] = [];
      let isChunkedFallback = false;

      if (matchGroups && matchGroups.length >= 1) {
        matchGroups.forEach((groupIndices, mIdx) => {
          const subChunks = buildImageChunks(new Array(groupIndices.length).fill(1), 16, 16);
          if (subChunks.length === 1 && groupIndices.length <= 14) {
            workUnits.push({
              label: `M${mIdx + 1}`,
              indices: groupIndices,
              promptMode: "single-match",
            });
          } else {
            subChunks.forEach((localIndices, sIdx) => {
              workUnits.push({
                label: subChunks.length > 1 ? `M${mIdx + 1}.${sIdx + 1}` : `M${mIdx + 1}`,
                indices: localIndices.map((k) => groupIndices[k]),
                promptMode: "multi-match",
              });
            });
          }
        });
      } else if (totalFiles > 24 || (upfrontFullItems && totalPayloadBytes > MAX_INLINE_BYTES)) {
        isChunkedFallback = true;
        const sizeList = upfrontFullItems
          ? upfrontFullItems.map((p) => p?.byteSize ?? 0)
          : new Array(totalFiles).fill(1);
        const chunkByteCap = hasServerFallback ? Math.min(MAX_INLINE_BYTES, 3_000_000) : MAX_INLINE_BYTES;
        const chunks = buildImageChunks(sizeList, 9, upfrontFullItems ? chunkByteCap : 9);
        chunks.forEach((chunkIndices, cIdx) => {
          workUnits.push({
            label: `B${cIdx + 1}`,
            indices: chunkIndices,
            promptMode: "multi-match",
          });
        });
      }

      if (workUnits.length > 0) {
        const unitLabel = isChunkedFallback ? "batches" : "matches";
        setProcessStage(
          workUnits.length > 1
            ? `Extracting ${workUnits.length} ${unitLabel}…`
            : "Extracting scores…",
        );
        const unitOutputs: RawGeminiOutput[][] = Array.from({ length: workUnits.length }, () => []);
        // Run up to 2 staggered workers per API key (capped at 4) so 4-match scans finish in 1 parallel wave
        const maxParallelWorkers = keyPool.length > 0 ? Math.min(keyPool.length * 2, 4) : 1;
        const concurrency = Math.min(workUnits.length, maxParallelWorkers);
        let cursor = 0;
        let completedUnits = 0;

        const runWorker = async () => {
          while (true) {
            const idx = cursor++;
            if (idx >= workUnits.length) break;

            // Slight stagger when multiple workers share the same API key at t=0
            if (idx >= keyPool.length && idx < concurrency) {
              await new Promise((r) => setTimeout(r, 150 * (idx - keyPool.length + 1)));
            }

            const unit = workUnits[idx];

            // Reuse background-encoded full images (or lazily encode missing ones) and free references
            const unitPrepStart = Date.now();
            const unitParts: PreparedPart[] = await Promise.all(
              unit.indices.map((imgIdx) => getFullPart(imgIdx)),
            );
            unit.indices.forEach((imgIdx) => {
              fullPartPromises[imgIdx] = null;
            });
            if (!upfrontFullItems) {
              prepMs += Date.now() - unitPrepStart;
            }

            // Guarantee even an unusually heavy unit never breaches MAX_INLINE_BYTES
            const subBatches = buildImageChunks(
              unitParts.map((p) => p.byteSize),
              unit.indices.length,
              MAX_INLINE_BYTES,
            );

            for (let sbIdx = 0; sbIdx < subBatches.length; sbIdx++) {
              const localIndices = subBatches[sbIdx];
              const subLabel = subBatches.length > 1 ? `${unit.label}.${sbIdx + 1}` : unit.label;
              const useSinglePrompt = unit.promptMode === "single-match" && subBatches.length === 1;
              const promptText = useSinglePrompt
                ? generateSingleMatchPrompt(activeTeams, localIndices.length)
                : directPrompt;
              const matchParts: GeminiContentPart[] = [
                { text: promptText },
                ...localIndices.map((k) => unitParts[k].fullPart),
              ];

              const unitSpread = keyPlan.healthyCount > 0 ? keyPlan.healthyCount : Math.max(keyPool.length, 1);
              const res = await callGeminiWithFailover({
                runId,
                label: subLabel,
                parts: matchParts,
                thinkingLevel: (m) => resolveOcrThinkingLevel(m, "extract"),
                maxOutputTokens: 65536,
                timeoutMs: useSinglePrompt ? 28_000 : 65_000,
                fallbackTimeoutCapMs: useSinglePrompt ? 22_000 : 42_000,
                hedgeAfterMs: useSinglePrompt ? 12_000 : 18_000,
                hedgeRetryPrimaryFirst: true,
                allowRecoveryPass: true,
                fallbackMode: "extract",
                allowServerFallback: hasServerFallback,
                validateResponse: (txt) => {
                  const p = parseGeminiJson<RawGeminiOutput>(txt);
                  if (!p.parsed || !Array.isArray(p.parsed.groups)) {
                    throw new Error(`INVALID_JSON_SCHEMA: ${subLabel} missing 'groups' array`);
                  }
                },
                models: currentConfig.models,
                keyPool,
                startKeyOffset: (initialKeyOffset + idx) % unitSpread,
                sharedState,
                attempts,
                onEvent: recordDevEvent,
                onOverload: markModelOverload,
                onModelRecovered: clearModelOverload,
                onKeyUsed: markKeyUsed,
                onKeyCooldown: markKeyCooldown,
              });

              inputTokens += res.inputTokens;
              outputTokens += res.outputTokens;
              thoughtsTokens += res.thoughtsTokens;
              usedModel = res.usedModel;
              activeKeyIndex = res.usedKey.keyIndex;
              activeKeyHint = res.usedKey.keyHint;
              lastFinishReason = res.finishReason;
              lastBlockReason = res.blockReason;
              lastUsageMeta = res.usageMetadata;
              lastRawText = res.textContent;

              const parsedMatch = parseGeminiJson<RawGeminiOutput>(res.textContent);
              if (parsedMatch.jsonRepaired) jsonRepaired = true;
              if (!parsedMatch.parsed || !Array.isArray(parsedMatch.parsed.groups)) {
                throw new Error(`INVALID_JSON_SCHEMA: ${subLabel} missing 'groups' array`);
              }
              unitOutputs[idx].push(parsedMatch.parsed);
            }

            completedUnits++;
            if (completedUnits < workUnits.length) {
              setProcessStage(`Extracted ${completedUnits} of ${workUnits.length} ${unitLabel}…`);
            } else {
              setProcessStage("Finalizing scores…");
            }
          }
        };

        await Promise.all(Array.from({ length: concurrency }, () => runWorker()));
        geminiMs = Date.now() - geminiStart;

        stage = "parse";
        if (devRun) devRun.stageReached = stage;
        const parseStart = Date.now();
        setProcessStage("Finalizing scores…");
        parsed = mergeSingleMatchOcrResults(unitOutputs.flat(), activeTeams);
        parseMs = Date.now() - parseStart;
      } else {
        // Fast single-call path (<= 8 images or Stage 1 grouping fallback), with auto chunk recovery
        if (!upfrontFullItems) {
          setProcessStage("Analyzing screenshots…");
          const fallbackPrepStart = Date.now();
          const fullList: Array<PreparedPart | null> = new Array(totalFiles).fill(null);
          await runConcurrentRange(totalFiles, PREP_CONCURRENCY, async (idx) => {
            fullList[idx] = await getFullPart(idx);
          });
          prepMs += Date.now() - fallbackPrepStart;
          upfrontFullItems = fullList;
        }
        const directEntries = (upfrontFullItems ?? []).filter((p): p is PreparedPart => Boolean(p));
        upfrontFullItems = null;
        setProcessStage("Analyzing screenshots…");

        try {
          const directRes = await callGeminiWithFailover({
            runId,
            label: "direct",
            parts: [{ text: directPrompt }, ...directEntries.map((p) => p.fullPart)],
            thinkingLevel: (m) => resolveOcrThinkingLevel(m, "extract"),
            maxOutputTokens: 65536,
            timeoutMs: directEntries.length <= 8 ? 55_000 : 90_000,
            fallbackTimeoutCapMs: directEntries.length <= 8 ? 42_000 : 65_000,
            hedgeAfterMs: directEntries.length <= 8 ? 16_000 : 25_000,
            hedgeRetryPrimaryFirst: true,
            preferSingleSweepOnOverload: directEntries.length > 8,
            allowRecoveryPass: true,
            fallbackMode: "extract",
            allowServerFallback: hasServerFallback,
            validateResponse: (txt) => {
              const p = parseGeminiJson<RawGeminiOutput>(txt);
              if (!p.parsed || !Array.isArray(p.parsed.groups)) {
                throw new Error("INVALID_JSON_SCHEMA: missing 'groups' array");
              }
            },
            models: currentConfig.models,
            keyPool,
            startKeyOffset: initialKeyOffset,
            sharedState,
            attempts,
            onStage: setProcessStage,
            onEvent: recordDevEvent,
            onOverload: markModelOverload,
            onModelRecovered: clearModelOverload,
            onKeyUsed: markKeyUsed,
            onKeyCooldown: markKeyCooldown,
          });

          geminiMs = Date.now() - geminiStart;
          usedModel = directRes.usedModel;
          activeKeyIndex = directRes.usedKey.keyIndex;
          activeKeyHint = directRes.usedKey.keyHint;
          inputTokens += directRes.inputTokens;
          outputTokens += directRes.outputTokens;
          thoughtsTokens += directRes.thoughtsTokens;
          lastFinishReason = directRes.finishReason;
          lastBlockReason = directRes.blockReason;
          lastUsageMeta = directRes.usageMetadata;
          lastRawText = directRes.textContent;

          stage = "parse";
          if (devRun) devRun.stageReached = stage;
          const parseStart = Date.now();
          setProcessStage("Finalizing scores…");

          const directParsed = parseGeminiJson<RawGeminiOutput>(directRes.textContent);
          jsonRepaired = directParsed.jsonRepaired;
          if (!directParsed.parsed || !Array.isArray(directParsed.parsed.groups)) {
            throw new Error("INVALID_JSON_SCHEMA: missing 'groups' array");
          }
          parsed = directParsed.parsed;
          parseMs = Date.now() - parseStart;
        } catch (directErr) {
          const directErrMsg = directErr instanceof Error ? directErr.message : String(directErr);
          const isHardAbort =
            /OFFLINE|SAFETY_BLOCKED|API key|PERMISSION_DENIED/i.test(directErrMsg) ||
            directEntries.length <= 8;
          if (isHardAbort) throw directErr;

          // Automatic smaller-batch fallback so heavy multi-match payloads still succeed when single calls fail
          const recoveryByteCap = hasServerFallback ? Math.min(MAX_INLINE_BYTES, 3_000_000) : MAX_INLINE_BYTES;
          const recoveryChunks = buildImageChunks(
            directEntries.map((p) => p.byteSize),
            8,
            recoveryByteCap,
          );
          recordDevEvent("direct_chunk_recovery", {
            chunkCount: recoveryChunks.length,
            reason: directErrMsg.slice(0, 200),
          });
          stage = "gemini";
          if (devRun) devRun.stageReached = stage;
          setProcessStage("Analyzing screenshots…");

          const recoveryState: SharedModelState = {
            deadModels: sharedState.deadModels,
            overloadedModels: new Set<string>(),
            quotaExhaustedModels: sharedState.quotaExhaustedModels,
            noMinimalModels: sharedState.noMinimalModels,
            downToLowModels: sharedState.downToLowModels,
            plainOnlyModels: sharedState.plainOnlyModels,
            noJsonMimeModels: sharedState.noJsonMimeModels,
            cooledKeyIndices: new Set<number>(),
            timedOutKeysByModel: new Map<string, Set<number>>(),
            overloadedKeysByModel: new Map<string, Set<number>>(),
            rateLimitedKeysByModel: sharedState.rateLimitedKeysByModel,
          };

          const chunkOutputs: RawGeminiOutput[] = new Array(recoveryChunks.length);
          const recConcurrency = Math.min(recoveryChunks.length, Math.max(keyPool.length, 1), 2);
          let recCursor = 0;

          const runRecoveryWorker = async () => {
            while (true) {
              const cIdx = recCursor++;
              if (cIdx >= recoveryChunks.length) break;

              const chunkIndices = recoveryChunks[cIdx];
              const chunkParts: GeminiContentPart[] = [
                { text: directPrompt },
                ...chunkIndices.map((i) => directEntries[i].fullPart),
              ];
              const cRes = await callGeminiWithFailover({
                runId,
                label: `R${cIdx + 1}`,
                parts: chunkParts,
                thinkingLevel: (m) => resolveOcrThinkingLevel(m, "extract"),
                maxOutputTokens: 65536,
                timeoutMs: 65_000,
                fallbackTimeoutCapMs: 45_000,
                preferSingleSweepOnOverload: true,
                allowRecoveryPass: true,
                fallbackMode: "extract",
                allowServerFallback: hasServerFallback,
                validateResponse: (txt) => {
                  const p = parseGeminiJson<RawGeminiOutput>(txt);
                  if (!p.parsed || !Array.isArray(p.parsed.groups)) {
                    throw new Error(`INVALID_JSON_SCHEMA: R${cIdx + 1} missing 'groups' array`);
                  }
                },
                models: currentConfig.models,
                keyPool,
                startKeyOffset: keyPool.length > 0 ? (initialKeyOffset + cIdx) % keyPool.length : 0,
                sharedState: recoveryState,
                attempts,
                onEvent: recordDevEvent,
                onOverload: markModelOverload,
                onModelRecovered: clearModelOverload,
                onKeyUsed: markKeyUsed,
                onKeyCooldown: markKeyCooldown,
              });

              inputTokens += cRes.inputTokens;
              outputTokens += cRes.outputTokens;
              thoughtsTokens += cRes.thoughtsTokens;
              usedModel = cRes.usedModel;
              activeKeyIndex = cRes.usedKey.keyIndex;
              activeKeyHint = cRes.usedKey.keyHint;
              lastFinishReason = cRes.finishReason;
              lastBlockReason = cRes.blockReason;
              lastUsageMeta = cRes.usageMetadata;
              lastRawText = cRes.textContent;

              const cParsed = parseGeminiJson<RawGeminiOutput>(cRes.textContent);
              if (cParsed.jsonRepaired) jsonRepaired = true;
              if (!cParsed.parsed || !Array.isArray(cParsed.parsed.groups)) {
                throw new Error(`INVALID_JSON_SCHEMA: R${cIdx + 1} missing 'groups' array`);
              }
              chunkOutputs[cIdx] = cParsed.parsed;
            }
          };

          await Promise.all(Array.from({ length: recConcurrency }, () => runRecoveryWorker()));
          geminiMs = Date.now() - geminiStart;
          stage = "parse";
          if (devRun) devRun.stageReached = stage;
          const parseStart = Date.now();
          setProcessStage("Finalizing scores…");
          parsed = mergeSingleMatchOcrResults(chunkOutputs, activeTeams);
          parseMs = Date.now() - parseStart;
        }
      }

      if (devRun) {
        devRun.geminiResponse = {
          usedModel,
          finishReason: lastFinishReason,
          blockReason: lastBlockReason,
          usageMetadata: lastUsageMeta,
          thoughtsTokens,
          rawTextLength: lastRawText.length,
          rawTextPreview: lastRawText.slice(0, 4000),
        };
      }

      stage = "apply";
      if (devRun) devRun.stageReached = stage;

      const durationMs = Date.now() - startTime;
      const hadFallback =
        Boolean(firstModelName && usedModel !== firstModelName) ||
        attempts.some((a) => !a.httpStatus || a.httpStatus >= 400);

      if (devRun) {
        devRun.status = "success";
        devRun.stageReached = "done";
        devRun.finishedAt = new Date().toISOString();
        devRun.images = {
          count: uploadFiles.length,
          totalOrigKB,
          totalPrepKB,
          payloadKB,
          files: fileMetas.slice(0, 100),
        };
        devRun.timings = { totalMs: durationMs, configMs, prepMs, geminiMs, parseMs };
        devRun.geminiResponse = {
          ...devRun.geminiResponse,
          jsonRepaired,
          hadFallback,
          parsedGroupsCount: parsed.groups.length,
          parsedMatchesDetected: parsed.matches_detected ?? 0,
          parsedGroupNames: parsed.groups.map((g) => g.group || "?").slice(0, 30),
        };
        recordDevEvent("success", {
          usedModel,
          groupsCount: parsed.groups.length,
          matchesDetected: parsed.matches_detected ?? 0,
          jsonRepaired,
          hadFallback,
          parallelUnits: workUnits.length || 1,
          chunkedFallback: isChunkedFallback,
        });
      }

      const trace: OcrTrace = {
        runId,
        source: "client",
        stageReached: "done",
        keyIndex: activeKeyIndex,
        keyHint: activeKeyHint,
        totalKeys,
        tournamentId: tournament.id,
        tournamentName: tournament.name,
        teamCount: activeTeams.length,
        images: {
          count: uploadFiles.length,
          totalOrigKB,
          totalPrepKB,
          payloadKB,
          files: fileMetas.slice(0, 100),
        },
        timings: { totalMs: durationMs, configMs, prepMs, geminiMs, parseMs },
        attempts,
        result: {
          usedModel,
          finishReason: lastFinishReason,
          blockReason: lastBlockReason,
          jsonRepaired,
          hadFallback,
          groupsCount: parsed.groups.length,
          matchesDetected: parsed.matches_detected ?? 0,
          thoughtsTokens,
          responseChars: lastRawText.length,
        },
        client: {
          userAgent: typeof navigator !== "undefined" ? navigator.userAgent : undefined,
          online: typeof navigator !== "undefined" ? navigator.onLine : undefined,
          origin: typeof window !== "undefined" ? window.location.origin : undefined,
        },
      };

      if (IS_DEV) {
        console.info(`[AutoScan][${runId}] SUCCESS`, trace);
      }

      // 5. Log usage & silently archive scan sample (fire-and-forget)
      scanInFlightRef.current = false;
      sendLog({
        model: usedModel,
        imageCount: uploadFiles.length,
        inputTokens,
        outputTokens,
        durationMs,
        status: "success",
        trace,
      });

      const resolvedStrategy =
        workUnits.length > 0 ? (isChunkedFallback ? "chunked" : "two-stage") : "direct";
      persistSampleArchive({
        status: "success",
        model: usedModel,
        strategy: resolvedStrategy,
        durationMs,
        rawOutput: lastRawText,
        parsedOutput: parsed,
      });

      capturePostHogEvent("ocr_scan_succeeded", {
        runId,
        model: usedModel,
        imageCount: uploadFiles.length,
        durationMs,
        inputTokens,
        outputTokens,
        groupsCount: parsed.groups.length,
        matchesDetected: parsed.matches_detected ?? 0,
        jsonRepaired,
        hadFallback,
        attemptsCount: attempts.length,
      });

      // 6. Apply result
      setProcessStage("Finalizing scores…");
      const matchCount = parsed.matches_detected ?? 0;
      const scanMeta: LastScanMeta = {
        durationMs,
        matchesDetected: matchCount,
        screenshotCount: uploadFiles.length,
      };
      setLastScanMeta(scanMeta);
      try {
        sessionStorage.setItem(`scrimcalc-last-scan:${tournament.id}`, JSON.stringify(scanMeta));
      } catch {
        // ignore storage errors
      }
      toast.success(`Done in ${formatDurationMs(durationMs)}`);
      if (onOcrResult) onOcrResult(JSON.stringify(parsed, null, 2));
      uploadPreviews.forEach((p) => URL.revokeObjectURL(p));
      setUploadFiles([]);
      setUploadPreviews([]);
      setShowAddMatches(false);
    } catch (err: unknown) {
      const durationMs = Date.now() - startTime;
      const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
      const mapped = mapOcrException(err, stage, isOffline);
      const keepTerminalErrorCode = new Set<OcrErrorCode>([
        "OFFLINE",
        "SAFETY_BLOCKED",
        "JSON_PARSE_FAILED",
        "INVALID_JSON_SCHEMA",
        "EMPTY_RESPONSE",
        "PAYLOAD_TOO_LARGE",
        "INVALID_API_KEY",
        "PERMISSION_DENIED",
      ]);
      const errorCode =
        stage === "gemini" && attempts.length > 0 && !keepTerminalErrorCode.has(mapped.errorCode)
          ? summarizeAttemptErrorCode(attempts)
          : mapped.errorCode;
      const friendlyMessage = getFriendlyOcrMessage(errorCode, mapped.rawMessage);

      if (devRun) {
        devRun.status = "error";
        devRun.stageReached = stage;
        devRun.finishedAt = new Date().toISOString();
        devRun.errorCode = errorCode;
        devRun.friendlyMessage = friendlyMessage;
        devRun.rawError = mapped.rawMessage;
        devRun.images = {
          count: uploadFiles.length,
          totalOrigKB,
          totalPrepKB,
          payloadKB,
          files: fileMetas.slice(0, 100),
        };
        devRun.timings = { totalMs: durationMs, configMs, prepMs, geminiMs, parseMs };
        recordDevEvent("failed", { stage, errorCode, rawError: mapped.rawMessage });
      }

      const trace: OcrTrace = {
        runId,
        source: "client",
        stageReached: stage,
        errorCode,
        friendlyMessage,
        rawError: mapped.rawMessage,
        keyIndex: activeKeyIndex,
        keyHint: activeKeyHint,
        totalKeys,
        tournamentId: tournament.id,
        tournamentName: tournament.name,
        teamCount: activeTeams.length,
        images: {
          count: uploadFiles.length,
          totalOrigKB,
          totalPrepKB,
          payloadKB,
          files: fileMetas.slice(0, 100),
        },
        timings: { totalMs: durationMs, configMs, prepMs, geminiMs, parseMs },
        attempts,
        client: {
          userAgent: typeof navigator !== "undefined" ? navigator.userAgent : undefined,
          online: typeof navigator !== "undefined" ? navigator.onLine : undefined,
          origin: typeof window !== "undefined" ? window.location.origin : undefined,
        },
      };

      console.error(`[AutoScan][${runId}] FAILED at stage="${stage}" (${errorCode})`, trace);

      setOcrError({
        message: friendlyMessage,
        code: errorCode,
        runId,
        debugText: JSON.stringify(trace, null, 2),
      });
      toast.error(`${friendlyMessage} (Ref: ${runId})`);

      scanInFlightRef.current = false;
      sendLog({
        model: usedModel,
        imageCount: uploadFiles.length,
        inputTokens: 0,
        outputTokens: 0,
        durationMs,
        status: "error",
        errorMessage: mapped.rawMessage,
        trace,
      });

      persistSampleArchive({
        status: "error",
        model: usedModel,
        strategy:
          orderedFiles.length >= 9 && orderedFiles.length <= 120 ? "two-stage" : "direct",
        durationMs,
        errorMessage: mapped.rawMessage,
      });

      capturePostHogEvent("ocr_scan_failed", {
        runId,
        stage,
        errorCode,
        errorMessage: mapped.rawMessage.slice(0, 200),
        imageCount: uploadFiles.length,
        durationMs,
        attemptsCount: attempts.length,
      });
    } finally {
      scanInFlightRef.current = false;
      setIsProcessing(false);
      setProcessStage("");
    }
  };

  // Contextual delete label
  const deleteLabel = selectedMatch !== null ? `Delete M${selectedMatch}` : "Clear all data";

  return (
    <div className="fixed inset-0 z-[55] overflow-y-auto" style={{ background: "#0c0914" }}>
      <div className="max-w-3xl mx-auto px-4 pt-4 pb-32">

        {/* ═══ Top Bar ═══ */}
        <div className="mb-4 space-y-2.5 sm:space-y-0 sm:flex sm:items-center sm:justify-between sm:gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button onClick={onClose} className="shrink-0 h-9 w-9 rounded-xl flex items-center justify-center transition-all active:scale-90" style={{ background: "rgba(124,58,237,0.1)", border: "1px solid rgba(124,58,237,0.2)" }}>
              <ChevronLeft className="h-4 w-4" style={{ color: "#a78bfa" }} />
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="text-base font-bold text-white truncate">{tournament.name}</h1>
              <p className="text-[11px] mt-0.5 truncate" style={{ color: "rgba(167,139,250,0.5)" }}>
                {groups.length > 0
                  ? `${filteredGroups.length} teams · ${matchesDetected} match${matchesDetected !== 1 ? "es" : ""}`
                  : "Calculate results"}
              </p>
            </div>
          </div>
          {(IS_DEV || groups.length > 0 || tournament.splitEnabled) && (
            <div className="flex items-center gap-1.5 flex-wrap pl-12 sm:pl-0 sm:shrink-0">
              {IS_DEV && (
                <button
                  type="button"
                  onClick={handleCopyDevData}
                  className="h-7 px-2.5 rounded-lg flex items-center gap-1 text-[11px] font-bold transition-all active:scale-95"
                  style={{
                    background: devCopied ? "rgba(16,185,129,0.2)" : "rgba(245,158,11,0.14)",
                    border: `1px solid ${devCopied ? "rgba(16,185,129,0.4)" : "rgba(245,158,11,0.35)"}`,
                    color: devCopied ? "#6ee7b7" : "#fbbf24",
                  }}
                  title="Copy all OCR dev debug data"
                >
                  {devCopied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  <span>{devCopied ? "Copied" : "Dev Copy"}</span>
                </button>
              )}
              {groups.length > 0 && (
                <>
                  <button onClick={onCopyPrompt} className="h-7 px-2.5 rounded-lg flex items-center gap-1.5 text-[11px] font-semibold transition-all active:scale-95" style={{ background: "rgba(124,58,237,0.1)", border: "1px solid rgba(124,58,237,0.18)", color: "#a78bfa" }} title="Copy Prompt">
                    <Copy className="h-3 w-3" /> Copy
                  </button>
                  <button onClick={onPasteJson} className="h-7 px-2.5 rounded-lg flex items-center gap-1.5 text-[11px] font-semibold transition-all active:scale-95" style={{ background: "rgba(124,58,237,0.15)", border: "1px solid rgba(124,58,237,0.28)", color: "#c4b5fd" }} title="Paste JSON">
                    <ClipboardPaste className="h-3 w-3" /> Paste
                  </button>
                </>
              )}
              {tournament.splitEnabled && <GroupFilterDropdown value={groupFilter} onChange={setGroupFilter} groupCount={tournament.groupCount ?? 2} showFinal={tournament.teams.some(t => t.group === "final")} />}
            </div>
          )}
        </div>

        {groups.length === 0 ? (
          /* ═══ Empty State — Input Methods ═══ */
          <div className="mt-4 space-y-3">
            {/* Tab bar */}
            <div className="flex rounded-xl p-1" style={{ background: "rgba(24,24,27,0.6)", border: "1px solid rgba(63,63,70,0.3)" }}>
              <button
                onClick={() => setCalcTab("auto")}
                className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-bold transition-all"
                style={calcTab === "auto"
                  ? { background: "linear-gradient(135deg, #059669, #10b981)", color: "#fff", boxShadow: "0 2px 12px rgba(16,185,129,0.3)" }
                  : { color: "rgba(52,211,153,0.5)" }
                }
              >
                <Camera className="h-3.5 w-3.5" />
                <span>Auto Scan</span>
                <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded tracking-wider leading-none" style={calcTab === "auto" ? { background: "rgba(251,191,36,0.22)", color: "#fde68a", border: "1px solid rgba(251,191,36,0.35)" } : { background: "rgba(16,185,129,0.18)", color: "#6ee7b7" }}>★ REC</span>
              </button>
              <button
                onClick={() => setCalcTab("manual")}
                className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs font-bold transition-all"
                style={calcTab === "manual"
                  ? { background: "linear-gradient(135deg,#7c3aed,#9333ea)", color: "#fff", boxShadow: "0 2px 12px rgba(124,58,237,0.3)" }
                  : { color: "rgba(167,139,250,0.5)" }
                }
              >
                <ClipboardPaste className="h-3.5 w-3.5" /> Manual
              </button>
            </div>

            {calcTab === "manual" ? (
              /* ── Manual tab ── */
              <div className="rounded-2xl p-4" style={{ background: "rgba(124,58,237,0.08)", border: "1px solid rgba(124,58,237,0.2)" }}>
                <div className="flex items-center gap-3 mb-4">
                  <div className="h-10 w-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: "rgba(124,58,237,0.2)" }}>
                    <ClipboardPaste className="h-5 w-5" style={{ color: "#a78bfa" }} />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-bold text-white">Manual Mode</p>
                    <p className="text-[11px] mt-0.5" style={{ color: "rgba(167,139,250,0.5)" }}>Copy prompt → Gemini → paste JSON back</p>
                  </div>
                </div>
                <div className="space-y-2.5">
                  {[
                    { step: "1", title: "Copy the prompt", desc: "Tap below, then paste it in Gemini" },
                    { step: "2", title: "Upload screenshots", desc: "Send match result screenshots in the next message" },
                    { step: "3", title: "Copy the JSON", desc: "Gemini responds with JSON — copy it" },
                    { step: "4", title: "Paste it here", desc: "Come back and tap Paste" },
                  ].map((s) => (
                    <div key={s.step} className="flex items-start gap-3">
                      <div className="h-6 w-6 rounded-lg shrink-0 flex items-center justify-center text-[10px] font-black" style={{ background: "rgba(124,58,237,0.25)", color: "#c4b5fd" }}>{s.step}</div>
                      <div className="flex-1">
                        <p className="text-[11px] font-bold text-white leading-tight">{s.title}</p>
                        <p className="text-[10px] leading-snug" style={{ color: "rgba(167,139,250,0.5)" }}>{s.desc}</p>
                      </div>
                    </div>
                  ))}
                  <div className="pt-2 flex gap-2">
                    <button onClick={onCopyPrompt} className="flex-1 flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-bold text-white transition-all active:scale-[0.97]" style={{ background: "linear-gradient(135deg,#7c3aed,#9333ea)", boxShadow: "0 4px 20px rgba(124,58,237,0.35)" }}>Copy Prompt</button>
                    <button onClick={onPasteJson} className="flex-1 flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-bold transition-all active:scale-[0.97]" style={{ background: "rgba(124,58,237,0.12)", border: "1px solid rgba(124,58,237,0.3)", color: "#c4b5fd" }}>
                      <ClipboardPaste className="h-4 w-4" /> Paste
                    </button>
                  </div>
                </div>
              </div>
            ) : !canAutoScan ? (
              <AutoScanLockCard
                onUpgradeToAuto={onUpgradeToAuto}
                onSwitchManual={() => setCalcTab("manual")}
              />
            ) : (
              /* ── Auto Scan tab ── */
              <div className="rounded-2xl p-4 space-y-3" style={{ background: "linear-gradient(135deg, rgba(16,185,129,0.06), rgba(5,150,105,0.03))", border: "1px solid rgba(16,185,129,0.2)" }}>
                {isAutoScanGracePreview && (
                  <div
                    className="rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-[10px]"
                    style={{ background: "rgba(245,158,11,0.1)", border: "1px solid rgba(245,158,11,0.25)", color: "#fde68a" }}
                  >
                    <span>
                      <b>2026 Bonus:</b> Auto Scan unlocked on Normal until <b>Jan 1, 2027</b>
                    </span>
                    {onUpgradeToAuto && (
                      <button
                        type="button"
                        onClick={onUpgradeToAuto}
                        className="shrink-0 px-2 py-0.5 rounded-md font-bold text-[9px] bg-emerald-500/20 text-emerald-300 border border-emerald-400/30"
                      >
                        50% OFF Now
                      </button>
                    )}
                  </div>
                )}
                <div className="flex items-center gap-2.5">
                  <div className="h-9 w-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: "rgba(16,185,129,0.15)" }}>
                    <Camera className="h-4 w-4 text-emerald-400" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-white">Upload Screenshots</p>
                    <p className="text-[10px]" style={{ color: "rgba(52,211,153,0.5)" }}>
                      {isProcessing
                        ? `Scanning ${uploadFiles.length} screenshot${uploadFiles.length !== 1 ? "s" : ""}…`
                        : "AI reads scoreboards instantly"}
                    </p>
                  </div>
                </div>

                {uploadPreviews.length > 0 && (
                  <div className="flex gap-2 overflow-x-auto pb-1" style={{ scrollbarWidth: "none" }}>
                    {uploadPreviews.map((src, idx) => (
                      <div key={idx} onClick={() => setPreviewModalIndex(idx)} className="relative shrink-0 h-[72px] w-[72px] rounded-lg overflow-hidden border cursor-pointer group active:scale-95 transition-all" style={{ borderColor: "rgba(16,185,129,0.3)" }}>
                        <img src={src} alt={`Screenshot ${idx + 1}`} className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-200" loading="lazy" decoding="async" />
                        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/35 transition-colors flex items-center justify-center pointer-events-none">
                          <Eye className="h-3.5 w-3.5 text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow" />
                        </div>
                        {!isProcessing && (
                          <button onClick={(e) => { e.stopPropagation(); removeFile(idx); }} className="absolute top-0.5 right-0.5 h-4 w-4 rounded-full flex items-center justify-center bg-black/80 hover:bg-red-600 text-white transition-all active:scale-90 z-10"><XIcon className="h-2.5 w-2.5" /></button>
                        )}
                        <span className="absolute bottom-0.5 left-0.5 text-[8px] font-bold px-1 rounded bg-black/60 text-white z-10 pointer-events-none">{idx + 1}</span>
                      </div>
                    ))}
                  </div>
                )}

                {!isProcessing && (
                  <>
                    <input ref={fileInputRef} type="file" accept="image/*" multiple onChange={handleFileSelect} className="hidden" id="ocr-file-input" />
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full flex items-center justify-center gap-3 py-4 rounded-xl border-2 border-dashed transition-all active:scale-[0.98]"
                      style={{ borderColor: uploadFiles.length > 0 ? "rgba(16,185,129,0.3)" : "rgba(63,63,70,0.5)", background: uploadFiles.length > 0 ? "rgba(16,185,129,0.03)" : "rgba(24,24,27,0.3)" }}
                    >
                      <Upload className="h-5 w-5 text-emerald-400/60" />
                      <p className="text-xs font-semibold" style={{ color: uploadFiles.length > 0 ? "#34d399" : "rgba(161,161,170,0.7)" }}>
                        {uploadFiles.length > 0 ? `${uploadFiles.length} screenshot${uploadFiles.length > 1 ? "s" : ""} added · tap for more` : "Tap to add screenshots"}
                      </p>
                    </button>
                  </>
                )}

                {ocrError && <OcrErrorBanner error={ocrError} />}

                <button
                  onClick={handleOcrSubmit}
                  disabled={uploadFiles.length === 0 || isProcessing}
                  className={`w-full flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl text-sm font-bold text-white transition-all active:scale-[0.97] disabled:cursor-not-allowed ${isProcessing ? "opacity-95" : "disabled:opacity-40"}`}
                  style={{
                    background: isProcessing ? "rgba(16,185,129,0.18)" : "linear-gradient(135deg, #059669, #10b981)",
                    border: isProcessing ? "1px solid rgba(52,211,153,0.35)" : "1px solid transparent",
                    boxShadow: isProcessing ? "none" : "0 4px 20px rgba(16,185,129,0.3)",
                  }}
                >
                  {isProcessing ? (
                    <>
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-emerald-300" />
                      <span className="truncate">{processStage || "Analyzing screenshots…"}</span>
                    </>
                  ) : (
                    <>
                      <ImageIcon className="h-4 w-4 shrink-0" />
                      <span>Scan {uploadFiles.length} Screenshot{uploadFiles.length !== 1 ? "s" : ""}</span>
                    </>
                  )}
                </button>

                {isProcessing && <ProcessingTimerNotice elapsedSec={elapsedSec} />}

                <p className="text-[10px] text-center" style={{ color: "rgba(52,211,153,0.25)" }}>Processed by Gemini AI</p>
              </div>
            )}
          </div>
        ) : (
          /* ═══ Results View — Groups + Matches ═══ */
          <>
            {/* Add More Matches panel */}
            {showAddMatches && (!canAutoScan ? (
              <div className="mb-4">
                <AutoScanLockCard onUpgradeToAuto={onUpgradeToAuto} />
              </div>
            ) : (
              <div className="mb-4 rounded-2xl p-4 space-y-3" style={{ background: "linear-gradient(135deg, rgba(16,185,129,0.06), rgba(5,150,105,0.03))", border: "1px solid rgba(16,185,129,0.2)" }}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="h-7 w-7 rounded-lg flex items-center justify-center" style={{ background: "rgba(16,185,129,0.15)" }}>
                      <Camera className="h-3.5 w-3.5 text-emerald-400" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-white">Add More Matches</p>
                      <p className="text-[10px]" style={{ color: "rgba(52,211,153,0.45)" }}>
                        {isProcessing
                          ? `Scanning ${uploadFiles.length} screenshot${uploadFiles.length !== 1 ? "s" : ""}…`
                          : "New matches merge with existing data"}
                      </p>
                    </div>
                  </div>
                  {!isProcessing && (
                    <button onClick={() => { setShowAddMatches(false); uploadPreviews.forEach((p) => URL.revokeObjectURL(p)); setUploadFiles([]); setUploadPreviews([]); setOcrError(null); }} className="p-1.5 rounded-lg transition-colors" style={{ color: "rgba(52,211,153,0.4)" }}><X className="h-4 w-4" /></button>
                  )}
                </div>

                {uploadPreviews.length > 0 && (
                  <div className="flex gap-2 overflow-x-auto pb-1" style={{ scrollbarWidth: "none" }}>
                    {uploadPreviews.map((src, idx) => (
                      <div key={idx} onClick={() => setPreviewModalIndex(idx)} className="relative shrink-0 h-16 w-16 rounded-lg overflow-hidden border cursor-pointer group active:scale-95 transition-all" style={{ borderColor: "rgba(16,185,129,0.3)" }}>
                        <img src={src} alt={`Screenshot ${idx + 1}`} className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-200" loading="lazy" decoding="async" />
                        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/35 transition-colors flex items-center justify-center pointer-events-none">
                          <Eye className="h-3 w-3 text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow" />
                        </div>
                        {!isProcessing && (
                          <button onClick={(e) => { e.stopPropagation(); removeFile(idx); }} className="absolute top-0.5 right-0.5 h-4 w-4 rounded-full flex items-center justify-center bg-black/80 hover:bg-red-600 text-white transition-all active:scale-90 z-10"><XIcon className="h-2.5 w-2.5" /></button>
                        )}
                        <span className="absolute bottom-0.5 left-0.5 text-[8px] font-bold px-0.5 rounded bg-black/60 text-white z-10 pointer-events-none">{idx + 1}</span>
                      </div>
                    ))}
                  </div>
                )}

                {!isProcessing && (
                  <>
                    <input ref={fileInputRef} type="file" accept="image/*" multiple onChange={handleFileSelect} className="hidden" id="ocr-file-input-add" />
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full flex items-center justify-center gap-2 py-3 rounded-xl border-2 border-dashed transition-all active:scale-[0.98]"
                      style={{ borderColor: uploadFiles.length > 0 ? "rgba(16,185,129,0.3)" : "rgba(63,63,70,0.5)", background: uploadFiles.length > 0 ? "rgba(16,185,129,0.03)" : "rgba(24,24,27,0.3)" }}
                    >
                      <Upload className="h-4 w-4 text-emerald-400/70" />
                      <p className="text-[11px] font-semibold" style={{ color: uploadFiles.length > 0 ? "#34d399" : "rgba(161,161,170,0.7)" }}>
                        {uploadFiles.length > 0 ? `${uploadFiles.length} screenshot${uploadFiles.length > 1 ? "s" : ""} · tap for more` : "Tap to add screenshots"}
                      </p>
                    </button>
                  </>
                )}

                {ocrError && <OcrErrorBanner error={ocrError} />}

                <button
                  onClick={handleOcrSubmit}
                  disabled={uploadFiles.length === 0 || isProcessing}
                  className={`w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-sm font-bold text-white transition-all active:scale-[0.97] disabled:cursor-not-allowed ${isProcessing ? "opacity-95" : "disabled:opacity-40"}`}
                  style={{
                    background: isProcessing ? "rgba(16,185,129,0.18)" : "linear-gradient(135deg, #059669, #10b981)",
                    border: isProcessing ? "1px solid rgba(52,211,153,0.35)" : "1px solid transparent",
                    boxShadow: isProcessing ? "none" : "0 4px 20px rgba(16,185,129,0.3)",
                  }}
                >
                  {isProcessing ? (
                    <>
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-emerald-300" />
                      <span className="truncate">{processStage || "Analyzing screenshots…"}</span>
                    </>
                  ) : (
                    <>
                      <ImageIcon className="h-4 w-4 shrink-0" />
                      <span>Scan {uploadFiles.length} Screenshot{uploadFiles.length !== 1 ? "s" : ""}</span>
                    </>
                  )}
                </button>

                {isProcessing && <ProcessingTimerNotice elapsedSec={elapsedSec} />}
              </div>
            ))}

            {/* Scan completion pill */}
            {lastScanMeta && (
              <div className="mb-2.5">
                <div
                  className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full text-[11px] font-medium"
                  style={{
                    background: "rgba(16,185,129,0.1)",
                    border: "1px solid rgba(16,185,129,0.24)",
                    color: "#a7f3d0",
                  }}
                >
                  <CheckCircle2 className="h-3 w-3 text-emerald-400 shrink-0" />
                  <span>Done in</span>
                  <span className="font-bold text-white tabular-nums">{formatDurationMs(lastScanMeta.durationMs)}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setLastScanMeta(null);
                      try { sessionStorage.removeItem(`scrimcalc-last-scan:${tournament.id}`); } catch { /* ignore */ }
                    }}
                    className="p-0.5 rounded-full text-emerald-200/45 hover:text-emerald-100 hover:bg-emerald-500/20 transition-colors shrink-0"
                    aria-label="Dismiss scan summary"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              </div>
            )}

            {/* Match pills */}
            <div className="space-y-3">
              {matchesDetected > 0 && (
                <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1" style={{ scrollbarWidth: "none" }}>
                  {matchesDetected > 1 && (
                    <button onClick={() => setSelectedMatch(null)} className="shrink-0 px-3.5 py-1.5 rounded-full text-[11px] font-bold transition-all active:scale-95" style={selectedMatch === null ? { background: "linear-gradient(135deg,#7c3aed,#9333ea)", color: "#fff", boxShadow: "0 2px 8px rgba(124,58,237,0.25)" } : { background: "rgba(124,58,237,0.08)", color: "rgba(167,139,250,0.6)", border: "1px solid rgba(124,58,237,0.15)" }}>All</button>
                  )}
                  {Array.from({ length: matchesDetected }, (_, i) => i + 1).map((mn) => (
                    <button key={mn} onClick={() => setSelectedMatch(mn)} className="shrink-0 px-3.5 py-1.5 rounded-full text-[11px] font-bold transition-all active:scale-95" style={selectedMatch === mn ? { background: "linear-gradient(135deg,#7c3aed,#9333ea)", color: "#fff", boxShadow: "0 2px 8px rgba(124,58,237,0.25)" } : { background: "rgba(124,58,237,0.08)", color: "rgba(167,139,250,0.6)", border: "1px solid rgba(124,58,237,0.15)" }}>M{mn}</button>
                  ))}
                  <button
                    onClick={() => setShowAddMatches(!showAddMatches)}
                    className="shrink-0 h-[30px] w-[30px] rounded-full flex items-center justify-center transition-all active:scale-90"
                    style={showAddMatches
                      ? { background: "linear-gradient(135deg, #059669, #10b981)", color: "#fff" }
                      : { background: "rgba(16,185,129,0.1)", color: "#34d399", border: "1px solid rgba(16,185,129,0.2)" }
                    }
                    title="Add more matches"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* ── Group Cards ── */}
              {filteredGroups.map((group) => {
                const topKiller = getTopKiller(group);
                const isAssigned = !!group.teamId;
                const isExpanded = expandedGroups.has(group.group);
                const isDropdownOpen = openDropdown === group.group;
                const ps = tournament.pointSystem ?? DEFAULT_BGMI_POINTS;

                return (
                  <div key={group.group} className="rounded-xl overflow-hidden transition-all" style={{ background: isAssigned ? "rgba(124,58,237,0.04)" : "rgba(24,24,27,0.5)", border: `1px solid ${isAssigned ? "rgba(124,58,237,0.15)" : "rgba(63,63,70,0.4)"}` }}>
                    {/* Card header */}
                    <div className="flex items-center gap-3 px-3.5 py-3">
                      <div className={`flex items-center justify-center h-8 w-8 rounded-lg text-sm font-black shrink-0 ${group.rank === 1 ? "bg-gradient-to-br from-yellow-400 to-amber-600 text-black shadow-lg shadow-yellow-500/20" : group.rank === 2 ? "bg-gradient-to-br from-gray-200 to-gray-400 text-black" : group.rank === 3 ? "bg-gradient-to-br from-orange-400 to-orange-600 text-white" : "text-zinc-500"}`} style={group.rank > 3 ? { background: "rgba(39,39,42,0.8)", border: "1px solid rgba(63,63,70,0.5)" } : undefined}>{group.rank}</div>

                      <div className="flex-1 relative min-w-0">
                        <button onClick={() => setOpenDropdown(isDropdownOpen ? null : group.group)} className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition-all ${isAssigned ? "bg-violet-500/10 border border-violet-500/25 text-white" : "bg-zinc-800/80 border border-zinc-700/50 text-zinc-400"}`}>
                          <span className="truncate">{isAssigned ? <>{(() => { const tm = tournament.teams.find(t => t.id === group.teamId); const g = tm?.group; return g && g !== "waiting" ? <span className="mr-1 text-[9px] px-1 py-0.5 rounded" style={{ background: "rgba(124,58,237,0.2)", color: "#c4b5fd" }}>{g === "final" ? "F" : g}</span> : null; })()}{group.teamName}</> : "Assign team..."}</span>
                          <ChevronDown className={`h-3 w-3 shrink-0 ml-2 transition-transform ${isDropdownOpen ? "rotate-180" : ""}`} />
                        </button>
                        {isDropdownOpen && (
                          <div className="absolute top-full left-0 right-0 mt-1 z-20 rounded-lg bg-zinc-800 border border-zinc-700 shadow-xl max-h-48 overflow-y-auto">
                            {isAssigned && <button onClick={() => { onUnassignTeam(group.group); setOpenDropdown(null); }} className="w-full text-left px-3 py-2 text-xs text-red-400 hover:bg-red-500/10 transition-colors border-b border-zinc-700/50">✕ Unassign</button>}
                            {tournament.teams.filter((t) => !t.out && !assignedTeamIds.has(t.id)).map((t) => (
                              <button key={t.id} onClick={() => { onAssignTeam(group.group, t.id); setOpenDropdown(null); }} className={`w-full text-left px-3 py-2 text-xs transition-colors hover:bg-zinc-700 ${t.id === group.teamId ? "text-violet-400 font-semibold" : "text-zinc-300"}`}>
                                {tournament.splitEnabled && t.group && t.group !== "waiting" && <span className="mr-1 text-[9px] px-1 py-0.5 rounded" style={{ background: "rgba(124,58,237,0.25)", color: "#c4b5fd" }}>{t.group === "final" ? "F" : t.group}</span>}
                                {t.name}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <button onClick={() => toggleExpand(group.group)} className="shrink-0 p-1.5 rounded-lg hover:bg-zinc-800/80 transition-colors">
                        {isExpanded ? <ChevronUp className="h-3.5 w-3.5 text-zinc-500" /> : <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />}
                      </button>
                    </div>

                    {/* Stats row */}
                    <div className="px-3.5 pb-3 flex items-center gap-2 flex-wrap">
                      {(() => {
                        if (selectedMatch !== null) {
                          const m = group.matches.find((m) => m.match === selectedMatch);
                          if (!m) return <span className="text-[10px] text-zinc-600 italic">Did not play M{selectedMatch}</span>;
                          const kills = m.teamKills ?? Object.values(m.playerKills ?? {}).reduce((a, b) => a + b, 0);
                          const pp = m.placementPoints ?? (ps.positionPoints[m.position - 1] ?? 0);
                          const pts = pp + kills * ps.killPoints;
                          return (<>
                            <span className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px]" style={{ background: "rgba(124,58,237,0.1)", border: "1px solid rgba(124,58,237,0.15)" }}><span style={{ color: "rgba(167,139,250,0.5)" }}>PTS</span><span className="font-bold text-violet-400">{pts}</span></span>
                            <span className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px]" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}><span className="text-white/30">K</span><span className="font-semibold text-white/80">{kills}</span></span>
                            {m.position === 1 && <span className="text-[10px] text-yellow-400 font-semibold">🍗</span>}
                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ml-auto ${m.position === 1 ? "bg-violet-500/15 text-violet-400" : m.position <= 3 ? "bg-emerald-500/12 text-emerald-400" : "bg-zinc-800/80 text-zinc-500"}`}>#{m.position}</span>
                          </>);
                        }
                        return (<>
                          <span className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px]" style={{ background: "rgba(124,58,237,0.1)", border: "1px solid rgba(124,58,237,0.15)" }}><span style={{ color: "rgba(167,139,250,0.5)" }}>PTS</span><span className="font-bold text-violet-400">{group.totals.totalPoints}</span></span>
                          <span className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px]" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}><span className="text-white/30">K</span><span className="font-semibold text-white/80">{group.totals.totalKills}</span></span>
                          {group.totals.chickenDinners > 0 && <span className="text-[10px] text-yellow-400 font-semibold">🍗 {group.totals.chickenDinners}</span>}
                          <span className="inline-flex items-center gap-1 text-[10px] text-zinc-500"><Trophy className="h-2.5 w-2.5 text-violet-400/60" />{topKiller.name} ({topKiller.kills}k)</span>
                          <div className="flex items-center gap-1 ml-auto">
                            {group.matches.map((m) => <span key={m.match} className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${m.position === 1 ? "bg-violet-500/15 text-violet-400" : m.position <= 3 ? "bg-emerald-500/12 text-emerald-400" : "bg-zinc-800/80 text-zinc-500"}`}>#{m.position}</span>)}
                          </div>
                        </>);
                      })()}
                    </div>

                    {/* Expanded match details */}
                    {isExpanded && (
                      <div className="px-3.5 pb-3 pt-2 space-y-2" style={{ borderTop: "1px solid rgba(63,63,70,0.3)" }}>
                        {group.matches.map((m) => (
                          <div key={m.match} className="pl-3 border-l-2" style={{ borderColor: m.position === 1 ? "#7c3aed" : "rgba(63,63,70,0.5)" }}>
                            <div className="flex items-center gap-2 mb-1 text-[11px]">
                              <span className="font-bold text-zinc-400">M{m.match}</span>
                              <span className={`font-bold ${m.position === 1 ? "text-violet-400" : m.position <= 3 ? "text-emerald-400" : "text-zinc-500"}`}>#{m.position}</span>
                              <span className="text-zinc-600">{m.matchPoints}pts</span>
                              <span className="text-zinc-700 text-[10px]">({m.placementPoints}pp + {m.teamKills}k)</span>
                            </div>
                            <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                              {Object.entries(m.playerKills).map(([pn, k]) => (
                                <span key={pn} className="text-[10px] text-zinc-400">{pn} <span className="text-violet-400 font-semibold">{k}k</span></span>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* ═══ Floating Bottom Bar ═══ */}
            <div className="fixed bottom-0 left-0 right-0 z-[56]" style={{ background: "linear-gradient(to top, #0c0914 80%, transparent)" }}>
              <div className="max-w-3xl mx-auto px-4 pb-5 pt-3 space-y-2">
                <div className="flex gap-2">
                  <button onClick={onPasteJson} className="flex-1 flex items-center justify-center gap-2 py-3 rounded-xl text-xs font-bold text-white transition-all active:scale-95" style={{ background: "linear-gradient(135deg,#7c3aed,#9333ea)", boxShadow: "0 4px 16px rgba(124,58,237,0.3)" }}>
                    <ClipboardPaste className="h-3.5 w-3.5" /> Paste JSON
                  </button>
                  <button onClick={onCopyPrompt} className="flex-1 flex items-center justify-center gap-2 py-3 rounded-xl text-xs font-bold transition-all active:scale-95" style={{ background: "rgba(124,58,237,0.1)", border: "1px solid rgba(124,58,237,0.2)", color: "#a78bfa" }}>
                    Copy Prompt
                  </button>
                </div>
                <button
                  onClick={onClearData}
                  className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg text-[11px] font-medium transition-all active:scale-[0.98]"
                  style={{ background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.1)", color: "rgba(239,68,68,0.5)" }}
                >
                  <Trash2 className="h-3 w-3" /> {deleteLabel}
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* ── Fullscreen Image Preview Lightbox ── */}
      {previewModalIndex !== null && uploadPreviews[previewModalIndex] && (
        <div className="fixed inset-0 z-[120] flex flex-col items-center justify-between p-3 sm:p-5 bg-black/95 backdrop-blur-md select-none animate-in fade-in duration-200" onClick={() => setPreviewModalIndex(null)}>
          <div className="w-full max-w-4xl flex items-center justify-between py-2 px-1 z-10" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold px-3 py-1 rounded-full bg-white/10 text-white/90 border border-white/10">{previewModalIndex + 1} / {uploadPreviews.length}</span>
              {uploadFiles[previewModalIndex]?.name && <span className="text-xs text-white/40 truncate max-w-[160px]">{uploadFiles[previewModalIndex].name}</span>}
            </div>
            <div className="flex items-center gap-2">
              {!isProcessing && (
                <button onClick={() => removeFile(previewModalIndex)} className="p-2 rounded-xl bg-red-500/15 hover:bg-red-500/30 text-red-400 transition-colors"><Trash2 className="h-4 w-4" /></button>
              )}
              <button onClick={() => setPreviewModalIndex(null)} className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors"><X className="h-4 w-4" /></button>
            </div>
          </div>
          <div className="relative flex-1 w-full max-w-4xl flex items-center justify-center min-h-0 py-2" onClick={(e) => e.stopPropagation()}>
            {uploadPreviews.length > 1 && <button onClick={() => setPreviewModalIndex((p) => (p! > 0 ? p! - 1 : uploadPreviews.length - 1))} className="absolute left-1 sm:left-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/70 hover:bg-black/95 text-white border border-white/15 shadow-2xl transition-all active:scale-90 z-10"><ChevronLeft className="h-5 w-5" /></button>}
            <img src={uploadPreviews[previewModalIndex]} alt={`Screenshot ${previewModalIndex + 1}`} className="max-h-[75vh] max-w-[90vw] md:max-w-[80vw] object-contain rounded-xl shadow-2xl border border-white/10" />
            {uploadPreviews.length > 1 && <button onClick={() => setPreviewModalIndex((p) => (p! < uploadPreviews.length - 1 ? p! + 1 : 0))} className="absolute right-1 sm:right-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/70 hover:bg-black/95 text-white border border-white/15 shadow-2xl transition-all active:scale-90 z-10"><ChevronRight className="h-5 w-5" /></button>}
          </div>
          <div className="w-full max-w-4xl flex flex-col items-center gap-2 py-2 z-10" onClick={(e) => e.stopPropagation()}>
            {uploadPreviews.length > 1 && (
              <div className="flex items-center gap-2 max-w-full overflow-x-auto px-2 py-1" style={{ scrollbarWidth: "none" }}>
                {uploadPreviews.map((thumb, tIdx) => (
                  <button key={tIdx} onClick={() => setPreviewModalIndex(tIdx)} className={`relative shrink-0 h-12 w-12 rounded-lg overflow-hidden border-2 transition-all ${tIdx === previewModalIndex ? "border-emerald-400 scale-105 shadow-lg shadow-emerald-500/25" : "border-white/10 opacity-50 hover:opacity-90"}`}>
                    <img src={thumb} alt={`Thumb ${tIdx + 1}`} className="h-full w-full object-cover" />
                    <span className="absolute bottom-0.5 right-0.5 text-[8px] font-bold px-1 rounded bg-black/70 text-white">{tIdx + 1}</span>
                  </button>
                ))}
              </div>
            )}
            <p className="text-[10px] text-white/40 hidden sm:block">
              <kbd className="px-1 py-0.5 rounded bg-white/10 font-mono text-[9px]">Esc</kbd> close · <kbd className="px-1 py-0.5 rounded bg-white/10 font-mono text-[9px]">←</kbd> <kbd className="px-1 py-0.5 rounded bg-white/10 font-mono text-[9px]">→</kbd> navigate
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

