import { NextResponse } from "next/server";
import { resolveAuth } from "@/lib/resolveAuth";
import { requireAutoScanAccess } from "@/lib/subscriptionServer";
import { createOcrRunId, OcrAttemptLog } from "@/lib/ocrDiagnostics";
import {
  executeServerFallback,
  hasAnyServerFallback,
  OcrContentPart,
  ServerFallbackMode,
} from "@/lib/ocrServerFallback";

// Allow long server-side multi-provider recovery on Vercel
export const maxDuration = 300;

interface FallbackRequestBody {
  runId?: string;
  label?: string;
  mode?: ServerFallbackMode;
  parts?: OcrContentPart[];
  maxOutputTokens?: number;
}

/**
 * POST /api/ocr/fallback
 * Server-side failover endpoint invoked when client direct Gemini calls exhaust
 * (e.g. peak scrim 503/429 outages). Supports Vertex AI Express Mode, custom INR /
 * OpenAI-compatible gateways, OpenRouter, OpenAI, and Anthropic without exposing keys.
 */
export async function POST(req: Request) {
  const caller = await resolveAuth(req);
  if (!caller) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const tierBlock = await requireAutoScanAccess(caller.userId);
  if (tierBlock) return tierBlock;

  if (!hasAnyServerFallback(process.env)) {
    return NextResponse.json(
      { error: "Server fallback provider is not configured" },
      { status: 503 },
    );
  }

  let body: FallbackRequestBody;
  try {
    body = (await req.json()) as FallbackRequestBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON request body" }, { status: 400 });
  }

  const runId = typeof body.runId === "string" && body.runId ? body.runId : createOcrRunId();
  const label = typeof body.label === "string" && body.label ? body.label : "fallback";
  const mode: ServerFallbackMode = body.mode === "grouping" ? "grouping" : "extract";
  const parts = body.parts;
  const maxOutputTokens =
    typeof body.maxOutputTokens === "number" && Number.isFinite(body.maxOutputTokens)
      ? Math.max(1024, Math.min(Math.round(body.maxOutputTokens), 65536))
      : 16384;

  if (!Array.isArray(parts) || parts.length === 0) {
    return NextResponse.json({ error: "No OCR parts supplied" }, { status: 400 });
  }

  const startedAt = Date.now();
  try {
    const result = await executeServerFallback({
      parts,
      mode,
      maxOutputTokens,
    });
    const durationMs = Date.now() - startedAt;
    console.info(
      "[OCR:fallback]",
      JSON.stringify({
        runId,
        label,
        mode,
        userId: caller.userId,
        provider: result.provider,
        usedModel: result.usedModel,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        durationMs,
        attemptCount: result.attempts.length,
      }),
    );
    return NextResponse.json({
      usedModel: result.usedModel,
      provider: result.provider,
      textContent: result.textContent,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      attempts: result.attempts,
    });
  } catch (err: unknown) {
    const durationMs = Date.now() - startedAt;
    const message = err instanceof Error ? err.message : "Server fallback failed";
    const attempts = (err as { attempts?: OcrAttemptLog[] })?.attempts ?? [];
    console.error(
      "[OCR:fallback]",
      JSON.stringify({
        runId,
        label,
        mode,
        userId: caller.userId,
        error: message,
        durationMs,
        attemptCount: attempts.length,
      }),
    );
    return NextResponse.json(
      { error: message, attempts },
      { status: 502 },
    );
  }
}
