import { NextResponse } from "next/server";
import { resolveAuth } from "@/lib/resolveAuth";
import { requireAutoScanAccess } from "@/lib/subscriptionServer";
import { Team } from "@/lib/types";
import { prisma } from "@/lib/prisma";
import { generateDirectPrompt } from "@/lib/prompt";
import { parseGeminiJson } from "@/lib/ocrMerge";
import {
  OCR_MODELS,
  OcrAttemptLog,
  OcrStage,
  OcrTrace,
  createOcrRunId,
  encodeOcrDiagnostic,
  getFriendlyOcrMessage,
  getKeyHint,
  mapGeminiHttpError,
  mapOcrException,
  summarizeAttemptErrorCode,
} from "@/lib/ocrDiagnostics";

// Allow up to 300s (5 min) — 16+ full-res screenshots can take a while
export const maxDuration = 300;

/**
 * POST /api/ocr
 * Accepts FormData with:
 *   - images: File[] (screenshot files)
 *   - teams: string (JSON-stringified Team[])
 *
 * Sends images + prompt to Gemini Flash for OCR, returns the parsed JSON.
 */
export async function POST(req: Request) {
  const runId = createOcrRunId();
  const startTime = Date.now();
  const caller = await resolveAuth(req);
  if (!caller) {
    console.warn("[OCR:server]", JSON.stringify({ runId, event: "unauthorized" }));
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const tierBlock = await requireAutoScanAccess(caller.userId);
  if (tierBlock) return tierBlock;

  let userEmail = "unknown";
  try {
    const { auth: getAuth } = await import("@root/auth");
    const session = await getAuth();
    if (session?.user?.email) {
      userEmail = session.user.email;
    } else {
      const dbUser = await prisma.user.findUnique({
        where: { id: caller.userId },
        select: { email: true },
      });
      userEmail = dbUser?.email ?? caller.userId;
    }
  } catch {
    userEmail = caller.userId;
  }

  // Support multiple API keys (comma-separated) for rotation on rate limits
  const apiKeys = (process.env.GEMINI_API_KEYS || process.env.GOOGLE_GEMINI_API_KEY || "")
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);

  if (apiKeys.length === 0) {
    console.error("[OCR:server]", JSON.stringify({ runId, userEmail, event: "no_api_keys" }));
    return NextResponse.json(
      { error: "Gemini API key not configured" },
      { status: 500 },
    );
  }

  let stage: OcrStage = "prepare";
  const attempts: OcrAttemptLog[] = [];
  let imageCount = 0;
  let usedModel = "unknown";
  let lastKeyIdx = 0;
  let totalOrigKB = 0;
  let payloadKB = 0;

  try {
    const formData = await req.formData();
    const teamsRaw = formData.get("teams") as string | null;
    const teams: Team[] = teamsRaw ? JSON.parse(teamsRaw) : [];

    // Collect image files
    const imageFiles: File[] = [];
    for (const [key, value] of formData.entries()) {
      if (key === "images" && value instanceof File) {
        imageFiles.push(value);
      }
    }

    imageCount = imageFiles.length;
    if (imageCount === 0) {
      return NextResponse.json(
        { error: "No images uploaded" },
        { status: 400 },
      );
    }

    const prompt = generateDirectPrompt(teams);
    const models = [...OCR_MODELS];

    // Convert all images to base64 once
    const prepStart = Date.now();
    const fileMeta = await Promise.all(
      imageFiles.map(async (file) => {
        const buffer = Buffer.from(await file.arrayBuffer());
        const base64 = buffer.toString("base64");
        const origKB = Math.round(file.size / 1024);
        totalOrigKB += origKB;
        return {
          part: { inline_data: { mime_type: file.type || "image/jpeg", data: base64 } },
          meta: { name: file.name, type: file.type || "image/jpeg", origKB, prepKB: origKB },
        };
      }),
    );
    const prepMs = Date.now() - prepStart;

    const requestBody = JSON.stringify({
      contents: [{ parts: [{ text: prompt }, ...fileMeta.map((f) => f.part)] }],
      generationConfig: { temperature: 0, maxOutputTokens: 65536 },
    });
    payloadKB = Math.round(Buffer.byteLength(requestBody, "utf8") / 1024);

    console.info(
      "[OCR:server]",
      JSON.stringify({ runId, userEmail, event: "start", imageCount, payloadKB, totalKeys: apiKeys.length }),
    );

    const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
    stage = "gemini";
    const geminiStart = Date.now();

    let geminiResult: Record<string, unknown> | null = null;
    let usedKeyIdx = 0;

    outer:
    for (let keyIdx = 0; keyIdx < apiKeys.length; keyIdx++) {
      const currentKey = apiKeys[keyIdx];
      const keyHint = getKeyHint(currentKey);
      lastKeyIdx = keyIdx;

      for (const model of models) {
        for (let attempt = 0; attempt < 3; attempt++) {
          if (attempt > 0) {
            await delay(2000 * attempt);
          }

          const attemptStart = Date.now();
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${currentKey}`;
          let res: Response;
          try {
            res = await fetch(url, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: requestBody,
            });
          } catch (fetchErr) {
            const mapped = mapOcrException(fetchErr, "gemini");
            attempts.push({
              model,
              attempt: attempt + 1,
              keyIndex: keyIdx + 1,
              keyHint,
              httpStatus: null,
              errorCode: mapped.errorCode,
              message: mapped.rawMessage,
              durationMs: Date.now() - attemptStart,
            });
            continue;
          }

          if (res.ok) {
            geminiResult = (await res.json()) as Record<string, unknown>;
            usedModel = model;
            usedKeyIdx = keyIdx;
            attempts.push({
              model,
              attempt: attempt + 1,
              keyIndex: keyIdx + 1,
              keyHint,
              httpStatus: res.status,
              durationMs: Date.now() - attemptStart,
            });
            break outer;
          }

          const errBody = await res.text();
          const mapped = mapGeminiHttpError(res.status, errBody);
          attempts.push({
            model,
            attempt: attempt + 1,
            keyIndex: keyIdx + 1,
            keyHint,
            httpStatus: res.status,
            errorCode: mapped.errorCode,
            geminiStatus: mapped.geminiStatus,
            message: mapped.message,
            durationMs: Date.now() - attemptStart,
          });

          if (mapped.retrySameModel) continue;
          if (mapped.rotateKey && !mapped.skipModel) continue outer;
          if (mapped.skipModel) break;
          throw new Error(`API error ${res.status} — ${mapped.message}`);
        }

        if (geminiResult) break;
      }
    }

    const geminiMs = Date.now() - geminiStart;
    if (!geminiResult) {
      const code = summarizeAttemptErrorCode(attempts);
      throw new Error(`${code}: All ${apiKeys.length} API key(s) × ${models.length} models exhausted`);
    }

    stage = "parse";
    const parseStart = Date.now();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const candidate = (geminiResult as any)?.candidates?.[0];
    const finishReason: string | undefined = candidate?.finishReason;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const blockReason: string | undefined = (geminiResult as any)?.promptFeedback?.blockReason;
    const textContent: string | undefined = candidate?.content?.parts?.[0]?.text;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const usageMetadata = (geminiResult as any)?.usageMetadata;
    const inputTokens = usageMetadata?.promptTokenCount ?? 0;
    const outputTokens = usageMetadata?.candidatesTokenCount ?? 0;

    if (!textContent) {
      throw new Error(blockReason ? `SAFETY_BLOCKED: ${blockReason}` : `No response text from Gemini (finishReason=${finishReason ?? "unknown"})`);
    }

    const { parsed, jsonRepaired } = parseGeminiJson<{ matches_detected?: number; groups?: unknown[] }>(textContent);

    if (!parsed || !Array.isArray(parsed.groups)) {
      throw new Error("INVALID_JSON_SCHEMA: missing 'groups' array");
    }

    const parseMs = Date.now() - parseStart;
    const durationMs = Date.now() - startTime;
    const hadFallback = usedModel !== models[0];
    const trace: OcrTrace = {
      runId,
      source: "server",
      stageReached: "done",
      keyIndex: usedKeyIdx + 1,
      keyHint: getKeyHint(apiKeys[usedKeyIdx]),
      totalKeys: apiKeys.length,
      isCollaborator: caller.isCollaborator,
      teamCount: teams.length,
      images: {
        count: imageCount,
        totalOrigKB,
        totalPrepKB: totalOrigKB,
        payloadKB,
        files: fileMeta.map((f) => f.meta),
      },
      timings: { totalMs: durationMs, prepMs, geminiMs, parseMs },
      attempts,
      result: {
        usedModel,
        finishReason,
        blockReason,
        jsonRepaired,
        hadFallback,
        groupsCount: parsed.groups.length,
        matchesDetected: parsed.matches_detected ?? 0,
        responseChars: textContent.length,
      },
    };

    console.info(
      "[OCR:server]",
      JSON.stringify({ runId, userEmail, status: "success", usedModel, imageCount, durationMs, hadFallback, jsonRepaired }),
    );

    const summary = `${usedModel} · ${imageCount} img · ${durationMs}ms${hadFallback ? " (fallback)" : ""}${jsonRepaired ? " (repaired)" : ""}`;
    await logApiUsage(
      caller.userId,
      userEmail,
      usedModel,
      imageCount,
      inputTokens,
      outputTokens,
      durationMs,
      "success",
      encodeOcrDiagnostic("success", summary, trace),
    );

    return NextResponse.json({ data: parsed, runId });
  } catch (err: unknown) {
    const durationMs = Date.now() - startTime;
    const mapped = mapOcrException(err, stage);
    const errorCode =
      attempts.length > 0 && stage === "gemini"
        ? summarizeAttemptErrorCode(attempts)
        : mapped.errorCode;
    const friendly = getFriendlyOcrMessage(errorCode, mapped.rawMessage);

    const trace: OcrTrace = {
      runId,
      source: "server",
      stageReached: stage,
      errorCode,
      friendlyMessage: friendly,
      rawError: mapped.rawMessage,
      keyIndex: lastKeyIdx + 1,
      keyHint: apiKeys[lastKeyIdx] ? getKeyHint(apiKeys[lastKeyIdx]) : "none",
      totalKeys: apiKeys.length,
      isCollaborator: caller.isCollaborator,
      images: { count: imageCount, totalOrigKB, totalPrepKB: totalOrigKB, payloadKB, files: [] },
      timings: { totalMs: durationMs },
      attempts,
    };

    console.error(
      "[OCR:server]",
      JSON.stringify({ runId, userEmail, status: "error", stage, errorCode, rawError: mapped.rawMessage, attempts }),
    );

    await logApiUsage(
      caller.userId,
      userEmail,
      usedModel,
      imageCount,
      0,
      0,
      durationMs,
      "error",
      encodeOcrDiagnostic("error", `[${errorCode}] ${friendly}`, trace),
    );

    return NextResponse.json({ error: friendly, errorCode, runId }, { status: 500 });
  }
}

/** Log API usage to the database (fire-and-forget, never blocks response) */
async function logApiUsage(
  userId: string,
  userEmail: string,
  model: string,
  imageCount: number,
  inputTokens: number,
  outputTokens: number,
  durationMs: number,
  status: string,
  errorMessage?: string,
) {
  try {
    await prisma.apiUsage.create({
      data: { userId, userEmail, model, imageCount, inputTokens, outputTokens, durationMs, status, errorMessage },
    });
  } catch (e) {
    console.error("Failed to log API usage:", e);
  }
}
