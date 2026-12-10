// Ordered fastest/most reliable first across scrim-hour latency & accuracy; 3.5-flash-lite & flash backups follow
export const OCR_MODELS = [
  "gemini-3.1-flash-lite",
  "gemini-3.1-flash-lite-preview",
  "gemini-3.5-flash-lite",
  "gemini-3-flash-preview",
  "gemini-3.5-flash",
  "gemini-3.8-flash",
  "gemini-4-hydrogen",
  "gemini-3.6-flash",
  "gemini-3.7-flash",
] as const;

export type OcrThinkingLevel = "MINIMAL" | "LOW" | "MEDIUM";

/** Whether a model accepts thinkingConfig.thinkingLevel (Gemini 3.x / 4 do; 2.5 GA does not). */
export function supportsThinkingLevelConfig(model: string): boolean {
  return !model.startsWith("gemini-2.5");
}

/** Pick per-model thinking budget tuned for speed and accuracy across Gemini 3.x/4 families. */
export function resolveOcrThinkingLevel(
  model: string,
  _mode: "grouping" | "extract",
): OcrThinkingLevel {
  if (model.startsWith("gemini-3.5-flash-lite")) {
    return "MEDIUM";
  }
  // gemini-3.1-flash-lite runs fastest at LOW with 100% slot/kill accuracy;
  // gemini-3-flash-preview, gemini-3.8-flash, and gemini-4-hydrogen reject MINIMAL (400 INVALID_ARGUMENT)
  return "LOW";
}

/** Order candidate OCR models cleanly: healthy preferredModel first, other healthy next, overloaded next, quota-exhausted last. */
export function orderOcrModels(
  models: readonly string[],
  opts: {
    deadModels: Set<string>;
    overloadedModels: Set<string>;
    quotaExhaustedModels?: Set<string>;
    preferredModel?: string;
  },
): string[] {
  const { deadModels, overloadedModels, quotaExhaustedModels, preferredModel } = opts;
  const seen = new Set<string>();
  const healthy: string[] = [];
  const overloaded: string[] = [];
  const quotaExhausted: string[] = [];

  const pushUnique = (model: string, target: string[]) => {
    if (!model || deadModels.has(model) || seen.has(model)) return;
    seen.add(model);
    target.push(model);
  };

  if (
    preferredModel &&
    models.includes(preferredModel) &&
    !overloadedModels.has(preferredModel) &&
    !quotaExhaustedModels?.has(preferredModel)
  ) {
    pushUnique(preferredModel, healthy);
  }
  for (const m of models) {
    if (quotaExhaustedModels?.has(m)) {
      pushUnique(m, quotaExhausted);
    } else if (overloadedModels.has(m)) {
      pushUnique(m, overloaded);
    } else {
      pushUnique(m, healthy);
    }
  }
  return [...healthy, ...overloaded, ...quotaExhausted];
}

/** Compute an adaptive per-attempt fallback timeout cap that avoids premature 22s kills at peak load. */
export function resolveFallbackTimeoutCapMs(
  timeoutMs: number,
  explicitCapMs?: number,
): number {
  if (explicitCapMs !== undefined && explicitCapMs > 0) {
    return Math.min(timeoutMs, explicitCapMs);
  }
  if (timeoutMs <= 55_000) {
    return Math.min(timeoutMs, Math.max(32_000, Math.round(timeoutMs * 0.8)));
  }
  if (timeoutMs <= 90_000) {
    return Math.min(timeoutMs, 55_000);
  }
  return Math.min(timeoutMs, 65_000);
}

export type OcrErrorCode =
  | "CONFIG_UNAUTHORIZED"
  | "CONFIG_FAILED"
  | "IMAGE_PREP_FAILED"
  | "OFFLINE"
  | "NETWORK_ERROR"
  | "TIMEOUT"
  | "MODEL_NOT_FOUND"
  | "RATE_LIMITED"
  | "MODEL_OVERLOADED"
  | "INVALID_API_KEY"
  | "PERMISSION_DENIED"
  | "PAYLOAD_TOO_LARGE"
  | "BAD_REQUEST"
  | "SAFETY_BLOCKED"
  | "EMPTY_RESPONSE"
  | "MAX_TOKENS_TRUNCATED"
  | "JSON_PARSE_FAILED"
  | "INVALID_JSON_SCHEMA"
  | "ALL_MODELS_EXHAUSTED"
  | "SERVER_ERROR"
  | "UNKNOWN_ERROR";

export type OcrStage = "config" | "prepare" | "gemini" | "parse" | "apply" | "done";

export interface OcrAttemptLog {
  model: string;
  attempt: number;
  keyIndex: number;
  keyHint: string;
  httpStatus: number | null;
  errorCode?: OcrErrorCode;
  geminiStatus?: string;
  message?: string;
  durationMs: number;
}

export interface OcrImageMeta {
  name: string;
  type: string;
  origKB: number;
  prepKB: number;
  dims?: string;
}

export interface OcrTrace {
  runId: string;
  source: "client" | "server";
  stageReached: OcrStage;
  errorCode?: OcrErrorCode;
  friendlyMessage?: string;
  rawError?: string;
  keyIndex?: number;
  keyHint?: string;
  totalKeys?: number;
  isCollaborator?: boolean;
  tournamentId?: string;
  tournamentName?: string;
  teamCount?: number;
  images?: {
    count: number;
    totalOrigKB: number;
    totalPrepKB: number;
    payloadKB: number;
    files: OcrImageMeta[];
  };
  timings?: {
    totalMs: number;
    configMs?: number;
    prepMs?: number;
    geminiMs?: number;
    parseMs?: number;
  };
  attempts: OcrAttemptLog[];
  result?: {
    usedModel: string;
    finishReason?: string;
    blockReason?: string;
    jsonRepaired?: boolean;
    hadFallback?: boolean;
    groupsCount?: number;
    matchesDetected?: number;
    thoughtsTokens?: number;
    responseChars?: number;
    responsePreview?: string;
  };
  client?: {
    userAgent?: string;
    online?: boolean;
    origin?: string;
  };
}

export interface DecodedOcrDiagnostic {
  displayError: string | null;
  summary: string;
  trace: OcrTrace | null;
}

const TRACE_MARKER = "\n__OCR_TRACE__:";

/** Mask an API key down to a safe 4-character suffix hint for logs. */
export function getKeyHint(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return "none";
  return trimmed.length <= 4 ? `...${trimmed}` : `...${trimmed.slice(-4)}`;
}

/** Generate a short correlation ID for a single Auto Scan run. */
export function createOcrRunId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().slice(0, 8);
  }
  return Math.random().toString(36).slice(2, 10);
}

/** Parse Gemini error JSON safely when an HTTP request returns non-2xx. */
export function parseGeminiErrorBody(rawBody: string): {
  geminiStatus?: string;
  geminiMessage?: string;
  geminiReason?: string;
} {
  if (!rawBody) return {};
  try {
    const parsed = JSON.parse(rawBody) as {
      error?: {
        status?: string;
        message?: string;
        details?: Array<{ reason?: string }>;
      };
    };
    const err = parsed?.error;
    if (!err) return { geminiMessage: rawBody.slice(0, 300) };
    const reason = err.details?.find((d) => typeof d?.reason === "string")?.reason;
    return {
      geminiStatus: err.status,
      geminiMessage: err.message,
      geminiReason: reason,
    };
  } catch {
    return { geminiMessage: rawBody.slice(0, 300) };
  }
}

/** Map a Gemini HTTP status + parsed body into a structured OcrErrorCode. */
export function mapGeminiHttpError(
  httpStatus: number,
  rawBody: string,
): {
  errorCode: OcrErrorCode;
  geminiStatus?: string;
  message: string;
  retrySameModel: boolean;
  rotateKey: boolean;
  skipModel: boolean;
  isDailyOrModelQuota?: boolean;
} {
  const { geminiStatus, geminiMessage, geminiReason } = parseGeminiErrorBody(rawBody);
  const fullText = `${geminiStatus ?? ""} ${geminiReason ?? ""} ${geminiMessage ?? ""} ${rawBody}`;
  const msg = (geminiMessage || rawBody || `HTTP ${httpStatus}`).slice(0, 300);
  const combined = fullText.toLowerCase();

  if (httpStatus === 404) {
    return {
      errorCode: "MODEL_NOT_FOUND",
      geminiStatus,
      message: msg,
      retrySameModel: false,
      rotateKey: false,
      skipModel: true,
    };
  }

  if (httpStatus === 429) {
    const isDailyOrModelQuota = /perday|free_tier|limit:\s*0|check your plan and billing/i.test(combined);
    return {
      errorCode: "RATE_LIMITED",
      geminiStatus,
      message: msg,
      retrySameModel: true,
      rotateKey: true,
      skipModel: true,
      isDailyOrModelQuota,
    };
  }

  if (httpStatus === 503) {
    return {
      errorCode: "MODEL_OVERLOADED",
      geminiStatus,
      message: msg,
      retrySameModel: true,
      rotateKey: false,
      skipModel: true,
    };
  }

  if (httpStatus === 413 || /payload size exceeds|too large|entity too large/i.test(combined)) {
    return {
      errorCode: "PAYLOAD_TOO_LARGE",
      geminiStatus,
      message: msg,
      retrySameModel: false,
      rotateKey: false,
      skipModel: false,
    };
  }

  if (
    httpStatus === 401 ||
    /api_key_invalid|api key not valid|expired api key|invalid api key/i.test(combined)
  ) {
    return {
      errorCode: "INVALID_API_KEY",
      geminiStatus,
      message: msg,
      retrySameModel: false,
      rotateKey: true,
      skipModel: false,
    };
  }

  if (httpStatus === 403 || geminiStatus === "PERMISSION_DENIED") {
    return {
      errorCode: "PERMISSION_DENIED",
      geminiStatus,
      message: msg,
      retrySameModel: false,
      rotateKey: true,
      skipModel: false,
    };
  }

  if (httpStatus === 400) {
    return {
      errorCode: "BAD_REQUEST",
      geminiStatus,
      message: msg,
      retrySameModel: false,
      rotateKey: false,
      skipModel: true,
    };
  }

  if (httpStatus >= 500) {
    return {
      errorCode: "SERVER_ERROR",
      geminiStatus,
      message: msg,
      retrySameModel: true,
      rotateKey: false,
      skipModel: true,
    };
  }

  return {
    errorCode: "UNKNOWN_ERROR",
    geminiStatus,
    message: msg,
    retrySameModel: false,
    rotateKey: false,
    skipModel: true,
  };
}

/** Map a thrown error into a structured OcrErrorCode. */
export function mapOcrException(
  err: unknown,
  stage: OcrStage,
  isOffline = false,
): { errorCode: OcrErrorCode; rawMessage: string } {
  const rawMessage = err instanceof Error ? err.message : String(err || "Unknown error");

  if (isOffline) {
    return { errorCode: "OFFLINE", rawMessage };
  }
  if (err instanceof Error && err.name === "AbortError") {
    return { errorCode: "TIMEOUT", rawMessage: rawMessage || "Request timed out" };
  }
  if (/timeout|timed out/i.test(rawMessage)) {
    return { errorCode: "TIMEOUT", rawMessage };
  }
  if (/unauthorized|401/i.test(rawMessage) && stage === "config") {
    return { errorCode: "CONFIG_UNAUTHORIZED", rawMessage };
  }
  if (stage === "config") {
    return { errorCode: "CONFIG_FAILED", rawMessage };
  }
  if (stage === "prepare" || /IMAGE_LOAD_FAILED|CANVAS_CONTEXT_FAILED|IMAGE_ENCODE_FAILED/i.test(rawMessage)) {
    return { errorCode: "IMAGE_PREP_FAILED", rawMessage };
  }
  if (/Failed to fetch|NetworkError|Load failed|ERR_NETWORK|fetch failed/i.test(rawMessage)) {
    return { errorCode: "NETWORK_ERROR", rawMessage };
  }
  if (/SAFETY|RECITATION|BLOCKLIST|blockReason/i.test(rawMessage)) {
    return { errorCode: "SAFETY_BLOCKED", rawMessage };
  }
  if (/No response text/i.test(rawMessage)) {
    return { errorCode: "EMPTY_RESPONSE", rawMessage };
  }
  if (/missing 'groups'|INVALID_JSON_SCHEMA/i.test(rawMessage)) {
    return { errorCode: "INVALID_JSON_SCHEMA", rawMessage };
  }
  if (stage === "parse" || /JSON|Unexpected token/i.test(rawMessage)) {
    return { errorCode: "JSON_PARSE_FAILED", rawMessage };
  }
  if (/exhausted/i.test(rawMessage)) {
    return { errorCode: "ALL_MODELS_EXHAUSTED", rawMessage };
  }

  return { errorCode: "UNKNOWN_ERROR", rawMessage };
}

/** Pick the most informative error code from a list of failed Gemini attempts. */
export function summarizeAttemptErrorCode(attempts: OcrAttemptLog[]): OcrErrorCode {
  if (attempts.length === 0) return "ALL_MODELS_EXHAUSTED";
  const codes = attempts.map((a) => a.errorCode).filter(Boolean) as OcrErrorCode[];
  const countOf = (target: OcrErrorCode) => codes.filter((c) => c === target).length;

  const overloadCount = countOf("MODEL_OVERLOADED");
  const timeoutCount = countOf("TIMEOUT");
  const rateLimitCount = countOf("RATE_LIMITED");

  if (codes.includes("PAYLOAD_TOO_LARGE")) return "PAYLOAD_TOO_LARGE";
  if (codes.includes("NETWORK_ERROR")) return "NETWORK_ERROR";
  // When Google returns a 503 high-demand wave across most attempts, report overload cleanly instead of misleading timeout
  if (overloadCount > 0 && overloadCount > timeoutCount && overloadCount >= rateLimitCount) {
    return "MODEL_OVERLOADED";
  }
  if (timeoutCount > 0) return "TIMEOUT";
  if (rateLimitCount > 0) return "RATE_LIMITED";
  if (overloadCount > 0) return "MODEL_OVERLOADED";
  if (codes.includes("INVALID_API_KEY")) return "INVALID_API_KEY";
  if (codes.includes("PERMISSION_DENIED")) return "PERMISSION_DENIED";
  if (codes.every((c) => c === "MODEL_NOT_FOUND")) return "MODEL_NOT_FOUND";
  return codes[codes.length - 1] ?? "ALL_MODELS_EXHAUSTED";
}

/** Human-friendly message shown in UI toast / error box. */
export function getFriendlyOcrMessage(code: OcrErrorCode, detail?: string): string {
  switch (code) {
    case "CONFIG_UNAUTHORIZED":
      return "Session expired — please sign in again before scanning.";
    case "CONFIG_FAILED":
      return "Could not initialize AI scanner configuration.";
    case "IMAGE_PREP_FAILED":
      return "One or more screenshots could not be read or resized on this device.";
    case "OFFLINE":
      return "You appear to be offline — reconnect and try again.";
    case "NETWORK_ERROR":
      return "Could not reach Gemini AI from this network (check connection, VPN, or ad-blocker).";
    case "TIMEOUT":
      return "AI scan timed out under heavy load — please try again in a moment.";
    case "MODEL_NOT_FOUND":
      return "Configured AI model was not found (404) — fallback models unavailable.";
    case "RATE_LIMITED":
      return "AI rate limit reached (429) — wait 30–60 seconds and try again.";
    case "MODEL_OVERLOADED":
      return "Gemini AI servers are temporarily overloaded (503) — please retry.";
    case "INVALID_API_KEY":
      return "Gemini API key was rejected — check API key configuration.";
    case "PERMISSION_DENIED":
      return "Gemini API access denied (403) — key restriction or regional block.";
    case "PAYLOAD_TOO_LARGE":
      return "Screenshots are too large for one request — try fewer images per scan.";
    case "BAD_REQUEST":
      return detail ? `AI rejected the request: ${detail.slice(0, 120)}` : "AI rejected the image request (400).";
    case "SAFETY_BLOCKED":
      return "AI blocked the response due to a content/safety filter.";
    case "EMPTY_RESPONSE":
      return "AI returned an empty response — please retry.";
    case "MAX_TOKENS_TRUNCATED":
      return "AI response was cut off — try fewer screenshots per batch.";
    case "JSON_PARSE_FAILED":
      return "AI returned malformed match data that could not be parsed.";
    case "INVALID_JSON_SCHEMA":
      return "AI response did not contain valid match groups.";
    case "ALL_MODELS_EXHAUSTED":
      return "All AI models failed after retries — please try again.";
    case "SERVER_ERROR":
      return "Gemini server returned an internal error (5xx) — please retry.";
    default:
      return detail ? detail.slice(0, 160) : "OCR failed — please try again.";
  }
}

/** Build a compact, sanitized diagnostic payload to store in ApiUsage.errorMessage. */
export function encodeOcrDiagnostic(
  status: "success" | "error",
  summary: string,
  trace: OcrTrace,
): string {
  const safeTrace: OcrTrace = {
    ...trace,
    rawError: trace.rawError?.slice(0, 500),
    friendlyMessage: trace.friendlyMessage?.slice(0, 300),
    attempts: (trace.attempts ?? []).slice(0, 80).map((a) => ({
      ...a,
      message: a.message?.slice(0, 300),
    })),
    images: trace.images
      ? {
          ...trace.images,
          files: trace.images.files.slice(0, 100),
        }
      : undefined,
    result: trace.result
      ? {
          ...trace.result,
          responsePreview: trace.result.responsePreview?.slice(0, 500),
        }
      : undefined,
  };

  const prefix = status === "success" ? `[OK] ${summary}` : summary;
  return `${prefix}${TRACE_MARKER}${JSON.stringify(safeTrace)}`;
}

/** Decode a stored ApiUsage.errorMessage into clean error display + optional OcrTrace. */
export function decodeOcrDiagnostic(
  status: string,
  rawErrorMessage: string | null,
): DecodedOcrDiagnostic {
  if (!rawErrorMessage) {
    return { displayError: null, summary: "", trace: null };
  }

  const markerIdx = rawErrorMessage.indexOf(TRACE_MARKER);
  if (markerIdx === -1) {
    return {
      displayError: status === "success" ? null : rawErrorMessage,
      summary: rawErrorMessage,
      trace: null,
    };
  }

  const summary = rawErrorMessage.slice(0, markerIdx).trim();
  const jsonPart = rawErrorMessage.slice(markerIdx + TRACE_MARKER.length);

  try {
    const trace = JSON.parse(jsonPart) as OcrTrace;
    return {
      displayError:
        status === "success"
          ? null
          : summary || trace.friendlyMessage || trace.rawError || "OCR failed",
      summary,
      trace,
    };
  } catch {
    return {
      displayError: status === "success" ? null : summary || rawErrorMessage,
      summary,
      trace: null,
    };
  }
}

/** Format whole elapsed seconds for live timers (e.g. `42s`, `1m 05s`, `3m 20s`). */
export function formatElapsedSeconds(seconds: number): string {
  const safeSec = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  if (safeSec < 60) return `${safeSec}s`;
  const hours = Math.floor(safeSec / 3600);
  const mins = Math.floor((safeSec % 3600) / 60);
  const remSec = safeSec % 60;
  if (hours > 0) {
    return `${hours}h ${String(mins).padStart(2, "0")}m ${String(remSec).padStart(2, "0")}s`;
  }
  return `${mins}m ${String(remSec).padStart(2, "0")}s`;
}

/** Format a millisecond duration cleanly with minutes when >= 1 min (e.g. `41.4s`, `3m 20s`). */
export function formatDurationMs(ms: number): string {
  const safeMs = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  const tenthsTotal = Math.round(safeMs / 100);
  if (tenthsTotal < 600) {
    return `${(tenthsTotal / 10).toFixed(1)}s`;
  }
  const totalSec = Math.round(safeMs / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const remSec = totalSec % 60;
  if (hours > 0) {
    return `${hours}h ${String(mins).padStart(2, "0")}m ${String(remSec).padStart(2, "0")}s`;
  }
  return remSec === 0 ? `${mins}m` : `${mins}m ${String(remSec).padStart(2, "0")}s`;
}
