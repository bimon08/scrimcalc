import {
  OcrAttemptLog,
  getKeyHint,
  mapGeminiHttpError,
  mapOcrException,
  resolveOcrThinkingLevel,
  supportsThinkingLevelConfig,
} from "./ocrDiagnostics";
import { parseGeminiJson, validateMatchGroups } from "./ocrMerge";

export type OcrContentPart =
  | { text: string }
  | { inline_data: { mime_type: string; data: string } };

export type ServerFallbackMode = "grouping" | "extract";

export type ServerFallbackTarget =
  | {
      provider: "vertex_express";
      label: string;
      apiKey: string;
      keyHint: string;
      models: string[];
    }
  | {
      provider: "openai_compatible";
      label: string;
      baseUrl: string;
      apiKey: string;
      keyHint: string;
      models: string[];
      extraHeaders?: Record<string, string>;
    }
  | {
      provider: "anthropic";
      label: string;
      apiKey: string;
      keyHint: string;
      models: string[];
    };

export interface ServerFallbackResult {
  usedModel: string;
  provider: string;
  textContent: string;
  inputTokens: number;
  outputTokens: number;
  attempts: OcrAttemptLog[];
}

export const DEFAULT_VERTEX_EXPRESS_MODELS = [
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-3-flash-preview",
] as const;

export const DEFAULT_OPENROUTER_MODELS = [
  "openai/gpt-4.1-mini",
  "qwen/qwen3-vl-235b-a22b-instruct",
] as const;

export const DEFAULT_OPENAI_MODELS = ["gpt-4.1-mini", "gpt-5-mini"] as const;

export const DEFAULT_ANTHROPIC_MODELS = [
  "claude-haiku-5-5",
  "claude-haiku-4-5",
] as const;

function splitCsv(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Normalize an OpenAI-compatible base URL into a full /chat/completions endpoint. */
export function buildChatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  if (trimmed.endsWith("/chat/completions")) return trimmed;
  return `${trimmed}/chat/completions`;
}

/**
 * Resolve all configured server-side fallback targets in cost-optimal order:
 * 1. Free Vertex AI Express Mode keys (VERTEX_EXPRESS_API_KEY)
 * 2. Custom INR / OpenAI-compatible gateway (OCR_FALLBACK_API_KEY + OCR_FALLBACK_BASE_URL)
 * 3. OpenRouter (OPENROUTER_API_KEY)
 * 4. OpenAI direct (OPENAI_API_KEY)
 * 5. Anthropic direct (ANTHROPIC_API_KEY)
 */
export function resolveServerFallbackTargets(
  env: Record<string, string | undefined> = process.env,
): ServerFallbackTarget[] {
  const targets: ServerFallbackTarget[] = [];

  const vertexKeys = splitCsv(env.VERTEX_EXPRESS_API_KEY);
  const vertexModels = splitCsv(env.VERTEX_EXPRESS_MODELS);
  for (const apiKey of vertexKeys) {
    targets.push({
      provider: "vertex_express",
      label: "vertex-express",
      apiKey,
      keyHint: getKeyHint(apiKey),
      models:
        vertexModels.length > 0 ? vertexModels : [...DEFAULT_VERTEX_EXPRESS_MODELS],
    });
  }

  const customKeys = splitCsv(env.OCR_FALLBACK_API_KEY);
  if (customKeys.length > 0) {
    const rawBase = env.OCR_FALLBACK_BASE_URL?.trim() || "https://openrouter.ai/api/v1";
    const baseUrl = buildChatCompletionsUrl(rawBase);
    const customModels = splitCsv(env.OCR_FALLBACK_MODEL);
    const defaultCustom = baseUrl.includes("openrouter.ai")
      ? [...DEFAULT_OPENROUTER_MODELS]
      : ["gpt-4.1-mini"];
    for (const apiKey of customKeys) {
      targets.push({
        provider: "openai_compatible",
        label: "gateway-fallback",
        baseUrl,
        apiKey,
        keyHint: getKeyHint(apiKey),
        models: customModels.length > 0 ? customModels : defaultCustom,
        ...(baseUrl.includes("openrouter.ai")
          ? {
              extraHeaders: {
                "HTTP-Referer": "https://scrimcalc.app",
                "X-Title": "ScrimCalc",
              },
            }
          : {}),
      });
    }
  }

  const openRouterKeys = splitCsv(env.OPENROUTER_API_KEY);
  const openRouterModels = splitCsv(env.OPENROUTER_OCR_MODEL);
  for (const apiKey of openRouterKeys) {
    targets.push({
      provider: "openai_compatible",
      label: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1/chat/completions",
      apiKey,
      keyHint: getKeyHint(apiKey),
      models:
        openRouterModels.length > 0
          ? openRouterModels
          : [...DEFAULT_OPENROUTER_MODELS],
      extraHeaders: {
        "HTTP-Referer": "https://scrimcalc.app",
        "X-Title": "ScrimCalc",
      },
    });
  }

  const openAiKeys = splitCsv(env.OPENAI_API_KEY);
  const openAiModels = splitCsv(env.OPENAI_OCR_MODEL);
  for (const apiKey of openAiKeys) {
    targets.push({
      provider: "openai_compatible",
      label: "openai",
      baseUrl: "https://api.openai.com/v1/chat/completions",
      apiKey,
      keyHint: getKeyHint(apiKey),
      models: openAiModels.length > 0 ? openAiModels : [...DEFAULT_OPENAI_MODELS],
    });
  }

  const anthropicKeys = splitCsv(env.ANTHROPIC_API_KEY);
  const anthropicModels = splitCsv(env.ANTHROPIC_OCR_MODEL);
  for (const apiKey of anthropicKeys) {
    targets.push({
      provider: "anthropic",
      label: "anthropic",
      apiKey,
      keyHint: getKeyHint(apiKey),
      models:
        anthropicModels.length > 0
          ? anthropicModels
          : [...DEFAULT_ANTHROPIC_MODELS],
    });
  }

  return targets;
}

export function hasAnyServerFallback(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return resolveServerFallbackTargets(env).length > 0;
}

/** Validate raw model JSON text before accepting a fallback response. */
export function validateFallbackJsonOutput(
  textContent: string,
  mode: ServerFallbackMode,
  imageCount: number,
): { ok: boolean; reason?: string } {
  if (!textContent.trim()) {
    return { ok: false, reason: "Empty response text" };
  }
  try {
    if (mode === "grouping") {
      const parsed = parseGeminiJson<{ matches?: unknown }>(textContent);
      if (!validateMatchGroups(parsed.parsed?.matches, imageCount)) {
        return { ok: false, reason: "Invalid grouping match indices" };
      }
      return { ok: true };
    }
    const parsed = parseGeminiJson<{ groups?: unknown }>(textContent);
    if (!parsed.parsed || !Array.isArray(parsed.parsed.groups)) {
      return { ok: false, reason: "Missing 'groups' array in JSON" };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : String(err),
    };
  }
}

/** Convert Gemini-shaped parts into OpenAI Chat Completions multimodal content blocks. */
export function toOpenAiContentBlocks(
  parts: OcrContentPart[],
  mode: ServerFallbackMode,
): Array<
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string; detail: "low" | "high" } }
> {
  const detail: "low" | "high" = mode === "grouping" ? "low" : "high";
  return parts.map((part) => {
    if ("text" in part) {
      return { type: "text", text: part.text };
    }
    return {
      type: "image_url",
      image_url: {
        url: `data:${part.inline_data.mime_type || "image/jpeg"};base64,${part.inline_data.data}`,
        detail,
      },
    };
  });
}

/** Convert Gemini-shaped parts into Anthropic Messages API content blocks. */
export function toAnthropicContentBlocks(parts: OcrContentPart[]): Array<
  | { type: "text"; text: string }
  | {
      type: "image";
      source: { type: "base64"; media_type: string; data: string };
    }
> {
  return parts.map((part) => {
    if ("text" in part) {
      return { type: "text", text: part.text };
    }
    return {
      type: "image",
      source: {
        type: "base64",
        media_type: part.inline_data.mime_type || "image/jpeg",
        data: part.inline_data.data,
      },
    };
  });
}

function mapNonGeminiHttpStatus(status: number, bodyText: string): string {
  const msg = bodyText.slice(0, 300);
  if (status === 429) return `429 RATE_LIMITED: ${msg}`;
  if (status === 401 || status === 403) return `${status} AUTH_ERROR: ${msg}`;
  if (status === 503 || status === 502 || status === 504) {
    return `${status} OVERLOADED: ${msg}`;
  }
  return `HTTP ${status}: ${msg}`;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<{ res: Response; rawBody: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const rawBody = await res.text();
    return { res, rawBody };
  } finally {
    clearTimeout(timer);
  }
}

async function callVertexExpressModel(opts: {
  apiKey: string;
  keyHint: string;
  model: string;
  parts: OcrContentPart[];
  mode: ServerFallbackMode;
  maxOutputTokens: number;
  imageCount: number;
  timeoutMs: number;
  attempts: OcrAttemptLog[];
}): Promise<Omit<ServerFallbackResult, "attempts"> | null> {
  const { apiKey, keyHint, model, parts, mode, maxOutputTokens, imageCount, timeoutMs, attempts } = opts;
  const url = `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(model)}:generateContent`;

  const genConfig: Record<string, unknown> = {
    temperature: 0,
    maxOutputTokens,
    responseMimeType: "application/json",
  };
  if (supportsThinkingLevelConfig(model)) {
    genConfig.thinkingConfig = {
      thinkingLevel: resolveOcrThinkingLevel(model, mode),
    };
  }

  const startedAt = Date.now();
  try {
    const { res, rawBody } = await fetchWithTimeout(
      url,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts }],
          generationConfig: genConfig,
        }),
      },
      timeoutMs,
    );
    const durationMs = Date.now() - startedAt;

    if (!res.ok) {
      const mapped = mapGeminiHttpError(res.status, rawBody);
      attempts.push({
        model: `vertex:${model}`,
        attempt: 1,
        keyIndex: 1,
        keyHint,
        httpStatus: res.status,
        errorCode: mapped.errorCode,
        geminiStatus: mapped.geminiStatus,
        message: mapped.message,
        durationMs,
      });
      return null;
    }

    const payload = JSON.parse(rawBody) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    };
    const textContent = payload.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    const validation = validateFallbackJsonOutput(textContent, mode, imageCount);
    if (!validation.ok) {
      attempts.push({
        model: `vertex:${model}`,
        attempt: 1,
        keyIndex: 1,
        keyHint,
        httpStatus: res.status,
        errorCode: "INVALID_JSON_SCHEMA",
        message: validation.reason,
        durationMs,
      });
      return null;
    }

    attempts.push({
      model: `vertex:${model}`,
      attempt: 1,
      keyIndex: 1,
      keyHint,
      httpStatus: res.status,
      durationMs,
    });
    return {
      usedModel: `vertex:${model}`,
      provider: "vertex_express",
      textContent,
      inputTokens: payload.usageMetadata?.promptTokenCount ?? 0,
      outputTokens: payload.usageMetadata?.candidatesTokenCount ?? 0,
    };
  } catch (err) {
    const mapped = mapOcrException(err, "gemini");
    attempts.push({
      model: `vertex:${model}`,
      attempt: 1,
      keyIndex: 1,
      keyHint,
      httpStatus: null,
      errorCode: mapped.errorCode,
      message: mapped.rawMessage,
      durationMs: Date.now() - startedAt,
    });
    return null;
  }
}

async function callOpenAiCompatibleModel(opts: {
  target: Extract<ServerFallbackTarget, { provider: "openai_compatible" }>;
  model: string;
  parts: OcrContentPart[];
  mode: ServerFallbackMode;
  maxOutputTokens: number;
  imageCount: number;
  timeoutMs: number;
  attempts: OcrAttemptLog[];
}): Promise<Omit<ServerFallbackResult, "attempts"> | null> {
  const { target, model, parts, mode, maxOutputTokens, imageCount, timeoutMs, attempts } = opts;
  const contentBlocks = toOpenAiContentBlocks(parts, mode);
  const cappedOutput = Math.max(1024, Math.min(maxOutputTokens, 16384));

  let useJsonMode = true;
  let useMaxCompletionTokens = model.startsWith("gpt-5") || /^o\d/.test(model);

  for (let compatRetry = 0; compatRetry < 2; compatRetry++) {
    const startedAt = Date.now();
    const reqBody: Record<string, unknown> = {
      model,
      temperature: 0,
      messages: [{ role: "user", content: contentBlocks }],
      ...(useMaxCompletionTokens
        ? { max_completion_tokens: cappedOutput }
        : { max_tokens: cappedOutput }),
      ...(useJsonMode ? { response_format: { type: "json_object" } } : {}),
    };

    try {
      const { res, rawBody } = await fetchWithTimeout(
        target.baseUrl,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${target.apiKey}`,
            ...(target.extraHeaders ?? {}),
          },
          body: JSON.stringify(reqBody),
        },
        timeoutMs,
      );
      const durationMs = Date.now() - startedAt;

      if (!res.ok) {
        if (res.status === 400 && compatRetry === 0) {
          const lower = rawBody.toLowerCase();
          if (useJsonMode && lower.includes("response_format")) {
            useJsonMode = false;
            continue;
          }
          if (lower.includes("max_tokens") || lower.includes("max_completion_tokens")) {
            useMaxCompletionTokens = !useMaxCompletionTokens;
            continue;
          }
        }
        attempts.push({
          model,
          attempt: compatRetry + 1,
          keyIndex: 1,
          keyHint: target.keyHint,
          httpStatus: res.status,
          errorCode: res.status === 429 ? "RATE_LIMITED" : "MODEL_OVERLOADED",
          message: mapNonGeminiHttpStatus(res.status, rawBody),
          durationMs,
        });
        return null;
      }

      const payload = JSON.parse(rawBody) as {
        choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const rawContent = payload.choices?.[0]?.message?.content;
      const textContent =
        typeof rawContent === "string"
          ? rawContent
          : Array.isArray(rawContent)
            ? rawContent.map((c) => c?.text ?? "").join("")
            : "";

      const validation = validateFallbackJsonOutput(textContent, mode, imageCount);
      if (!validation.ok) {
        attempts.push({
          model,
          attempt: compatRetry + 1,
          keyIndex: 1,
          keyHint: target.keyHint,
          httpStatus: res.status,
          errorCode: "INVALID_JSON_SCHEMA",
          message: validation.reason,
          durationMs,
        });
        return null;
      }

      attempts.push({
        model,
        attempt: compatRetry + 1,
        keyIndex: 1,
        keyHint: target.keyHint,
        httpStatus: res.status,
        durationMs,
      });
      return {
        usedModel: model,
        provider: target.label,
        textContent,
        inputTokens: payload.usage?.prompt_tokens ?? 0,
        outputTokens: payload.usage?.completion_tokens ?? 0,
      };
    } catch (err) {
      const mapped = mapOcrException(err, "gemini");
      attempts.push({
        model,
        attempt: compatRetry + 1,
        keyIndex: 1,
        keyHint: target.keyHint,
        httpStatus: null,
        errorCode: mapped.errorCode,
        message: mapped.rawMessage,
        durationMs: Date.now() - startedAt,
      });
      return null;
    }
  }

  return null;
}

async function callAnthropicModel(opts: {
  target: Extract<ServerFallbackTarget, { provider: "anthropic" }>;
  model: string;
  parts: OcrContentPart[];
  mode: ServerFallbackMode;
  maxOutputTokens: number;
  imageCount: number;
  timeoutMs: number;
  attempts: OcrAttemptLog[];
}): Promise<Omit<ServerFallbackResult, "attempts"> | null> {
  const { target, model, parts, mode, maxOutputTokens, imageCount, timeoutMs, attempts } = opts;
  const content = toAnthropicContentBlocks(parts);
  const cappedOutput = Math.max(1024, Math.min(maxOutputTokens, 8192));
  const startedAt = Date.now();

  try {
    const { res, rawBody } = await fetchWithTimeout(
      "https://api.anthropic.com/v1/messages",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": target.apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model,
          max_tokens: cappedOutput,
          temperature: 0,
          messages: [{ role: "user", content }],
        }),
      },
      timeoutMs,
    );
    const durationMs = Date.now() - startedAt;

    if (!res.ok) {
      attempts.push({
        model,
        attempt: 1,
        keyIndex: 1,
        keyHint: target.keyHint,
        httpStatus: res.status,
        errorCode: res.status === 429 ? "RATE_LIMITED" : "MODEL_OVERLOADED",
        message: mapNonGeminiHttpStatus(res.status, rawBody),
        durationMs,
      });
      return null;
    }

    const payload = JSON.parse(rawBody) as {
      content?: Array<{ type?: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const textContent = (payload.content ?? [])
      .filter((b) => b.type === "text" && typeof b.text === "string")
      .map((b) => b.text)
      .join("");

    const validation = validateFallbackJsonOutput(textContent, mode, imageCount);
    if (!validation.ok) {
      attempts.push({
        model,
        attempt: 1,
        keyIndex: 1,
        keyHint: target.keyHint,
        httpStatus: res.status,
        errorCode: "INVALID_JSON_SCHEMA",
        message: validation.reason,
        durationMs,
      });
      return null;
    }

    attempts.push({
      model,
      attempt: 1,
      keyIndex: 1,
      keyHint: target.keyHint,
      httpStatus: res.status,
      durationMs,
    });
    return {
      usedModel: model,
      provider: target.label,
      textContent,
      inputTokens: payload.usage?.input_tokens ?? 0,
      outputTokens: payload.usage?.output_tokens ?? 0,
    };
  } catch (err) {
    const mapped = mapOcrException(err, "gemini");
    attempts.push({
      model,
      attempt: 1,
      keyIndex: 1,
      keyHint: target.keyHint,
      httpStatus: null,
      errorCode: mapped.errorCode,
      message: mapped.rawMessage,
      durationMs: Date.now() - startedAt,
    });
    return null;
  }
}

/**
 * Execute OCR against all configured server-side fallback providers sequentially
 * until one produces schema-valid JSON output.
 */
export async function executeServerFallback(opts: {
  parts: OcrContentPart[];
  mode: ServerFallbackMode;
  maxOutputTokens?: number;
  env?: Record<string, string | undefined>;
  totalBudgetMs?: number;
}): Promise<ServerFallbackResult> {
  const {
    parts,
    mode,
    maxOutputTokens = 16384,
    env = process.env,
    totalBudgetMs = 95_000,
  } = opts;

  const targets = resolveServerFallbackTargets(env);
  if (targets.length === 0) {
    throw new Error("NO_SERVER_FALLBACK: No fallback AI provider configured");
  }

  const imageCount = parts.filter((p) => "inline_data" in p).length;
  const attempts: OcrAttemptLog[] = [];
  const deadline = Date.now() + totalBudgetMs;

  for (const target of targets) {
    for (const model of target.models) {
      const remaining = deadline - Date.now();
      if (remaining < 5_000) break;
      const attemptTimeoutMs = Math.min(remaining, mode === "grouping" ? 30_000 : 50_000);

      let result: Omit<ServerFallbackResult, "attempts"> | null = null;
      if (target.provider === "vertex_express") {
        result = await callVertexExpressModel({
          apiKey: target.apiKey,
          keyHint: target.keyHint,
          model,
          parts,
          mode,
          maxOutputTokens,
          imageCount,
          timeoutMs: attemptTimeoutMs,
          attempts,
        });
      } else if (target.provider === "openai_compatible") {
        result = await callOpenAiCompatibleModel({
          target,
          model,
          parts,
          mode,
          maxOutputTokens,
          imageCount,
          timeoutMs: attemptTimeoutMs,
          attempts,
        });
      } else {
        result = await callAnthropicModel({
          target,
          model,
          parts,
          mode,
          maxOutputTokens,
          imageCount,
          timeoutMs: attemptTimeoutMs,
          attempts,
        });
      }

      if (result) {
        return { ...result, attempts };
      }
    }
  }

  const lastMessage = attempts[attempts.length - 1]?.message;
  const err = new Error(
    lastMessage
      ? `All fallback AI models exhausted — last error: ${lastMessage}`
      : "All fallback AI models exhausted",
  ) as Error & { attempts?: OcrAttemptLog[] };
  err.attempts = attempts;
  throw err;
}
