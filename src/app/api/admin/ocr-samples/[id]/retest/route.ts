import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/adminAuth";
import { prisma } from "@/lib/prisma";
import {
  OCR_MODELS,
  createOcrRunId,
  mapGeminiHttpError,
  resolveOcrThinkingLevel,
  supportsThinkingLevelConfig,
} from "@/lib/ocrDiagnostics";
import { parseGeminiJson, type RawGeminiOutput } from "@/lib/ocrMerge";
import { executeServerFallback, hasAnyServerFallback, type OcrContentPart } from "@/lib/ocrServerFallback";
import { generateDirectPrompt, generateSingleMatchPrompt } from "@/lib/prompt";
import {
  auditOcrOutput,
  diffOcrOutputs,
  type OcrRetestRun,
  type OcrSampleImageEntry,
} from "@/lib/ocrAccuracy";
import type { PointSystem, Team } from "@/lib/types";

export const maxDuration = 300;

const BEST_ACCURACY_MODELS = [
  "gemini-2.5-pro",
  "gemini-3-flash-preview",
  "gemini-3.1-pro-preview",
  "gemini-3-pro-preview",
  "gemini-2.5-flash",
  "gemini-3.8-flash",
] as const;

interface RetestRequestBody {
  model?: string;
  thinkingLevel?: "auto" | "MINIMAL" | "LOW" | "MEDIUM" | "HIGH";
  promptMode?: "direct" | "single-match" | "custom";
  customPrompt?: string;
  includeRoster?: boolean;
  resolutionMode?: "original" | "prod-1600" | "hd-2200";
  imageIndices?: number[];
  clientPreparedParts?: Array<{
    index: number;
    mimeType: string;
    dataBase64: string;
  }>;
}

function buildGenerationConfig(opts: {
  model: string;
  requestedThinking: string;
  skipThinking: boolean;
  skipJsonMime: boolean;
}): Record<string, unknown> {
  const { model, requestedThinking, skipThinking, skipJsonMime } = opts;
  const config: Record<string, unknown> = {
    temperature: 0,
    maxOutputTokens: 65536,
    ...(!skipJsonMime ? { responseMimeType: "application/json" } : {}),
  };

  if (skipThinking) return config;

  if (supportsThinkingLevelConfig(model)) {
    const level =
      requestedThinking === "auto"
        ? resolveOcrThinkingLevel(model, "extract")
        : requestedThinking;
    config.thinkingConfig = { thinkingLevel: level };
  } else if (requestedThinking !== "auto") {
    const budgetMap: Record<string, number> = {
      MINIMAL: 512,
      LOW: 1024,
      MEDIUM: 4096,
      HIGH: 8192,
    };
    const budget = budgetMap[requestedThinking];
    if (budget) {
      config.thinkingConfig = { thinkingBudget: budget };
    }
  }

  return config;
}

async function resolveStoredImagePart(
  img: OcrSampleImageEntry,
): Promise<{ inline_data: { mime_type: string; data: string } }> {
  if (img.assetId) {
    const asset = await prisma.ocrSampleAsset.findUnique({
      where: { id: img.assetId },
      select: { mimeType: true, data: true },
    });
    if (!asset) {
      throw new Error(`Missing stored asset ${img.assetId}`);
    }
    return {
      inline_data: {
        mime_type: asset.mimeType || img.mimeType || "image/jpeg",
        data: Buffer.from(asset.data).toString("base64"),
      },
    };
  }

  if (!img.url || !/^https?:\/\//i.test(img.url)) {
    throw new Error(`Image #${img.index + 1} has no accessible URL`);
  }

  const res = await fetch(img.url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) {
    throw new Error(`Failed to fetch stored image #${img.index + 1} (HTTP ${res.status})`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  const mime = res.headers.get("content-type") || img.mimeType || "image/jpeg";
  return {
    inline_data: {
      mime_type: mime,
      data: buf.toString("base64"),
    },
  };
}

/**
 * POST /api/admin/ocr-samples/[id]/retest
 * Re-runs AI extraction on stored screenshots under chosen model/thinking/prompt/resolution settings,
 * compares against original output, and persists the run in `retestHistory`.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const adminCheck = await requireAdminSession();
  if (!adminCheck.ok) return adminCheck.response;

  const { id } = await params;
  const sample = await prisma.ocrScanSample.findUnique({ where: { id } });
  if (!sample) {
    return NextResponse.json({ error: "Sample not found" }, { status: 404 });
  }

  let body: RetestRequestBody;
  try {
    body = (await req.json()) as RetestRequestBody;
  } catch {
    body = {};
  }

  const allImages = (
    Array.isArray(sample.images) ? (sample.images as unknown as OcrSampleImageEntry[]) : []
  )
    .filter((img) => img && typeof img.index === "number" && Boolean(img.url))
    .sort((a, b) => a.index - b.index);

  if (allImages.length === 0 && (!body.clientPreparedParts || body.clientPreparedParts.length === 0)) {
    return NextResponse.json({ error: "No stored images available to re-test" }, { status: 400 });
  }

  const requestedIndices =
    Array.isArray(body.imageIndices) && body.imageIndices.length > 0
      ? new Set(body.imageIndices)
      : null;

  const selectedImages = requestedIndices
    ? allImages.filter((img) => requestedIndices.has(img.index))
    : allImages;

  const includeRoster = body.includeRoster !== false;
  const promptMode: OcrRetestRun["promptMode"] =
    body.promptMode === "custom"
      ? "custom"
      : body.promptMode === "single-match"
        ? "single-match"
        : "direct";
  const resolutionMode: OcrRetestRun["resolutionMode"] =
    body.resolutionMode === "prod-1600"
      ? "prod-1600"
      : body.resolutionMode === "hd-2200"
        ? "hd-2200"
        : "original";
  const thinkingLevel = body.thinkingLevel || "auto";
  const modelChoice = body.model?.trim() || "auto";

  const teams = Array.isArray(sample.teamsSnapshot)
    ? (sample.teamsSnapshot as unknown as Team[])
    : [];
  const promptTeams = includeRoster ? teams : [];

  const startedAt = Date.now();
  try {
    const clientPartsMap = new Map<number, { mimeType: string; dataBase64: string }>();
    for (const part of body.clientPreparedParts ?? []) {
      if (part && typeof part.index === "number" && part.dataBase64) {
        clientPartsMap.set(part.index, {
          mimeType: part.mimeType || "image/jpeg",
          dataBase64: part.dataBase64,
        });
      }
    }

    const imageParts: OcrContentPart[] =
      clientPartsMap.size > 0
        ? Array.from(clientPartsMap.entries())
            .sort((a, b) => a[0] - b[0])
            .map(([, p]) => ({
              inline_data: { mime_type: p.mimeType, data: p.dataBase64 },
            }))
        : await Promise.all(selectedImages.map(resolveStoredImagePart));

    if (imageParts.length === 0) {
      return NextResponse.json({ error: "No images selected for re-test" }, { status: 400 });
    }

    const promptText =
      promptMode === "custom" && body.customPrompt?.trim()
        ? body.customPrompt.trim()
        : promptMode === "single-match"
          ? generateSingleMatchPrompt(promptTeams, imageParts.length)
          : generateDirectPrompt(promptTeams);

    const parts: OcrContentPart[] = [{ text: promptText }, ...imageParts];

    let usedModel = modelChoice;
    let provider = "gemini";
    let textContent = "";
    let inputTokens = 0;
    let outputTokens = 0;
    let thoughtsTokens = 0;

    if (modelChoice === "server-fallback") {
      if (!hasAnyServerFallback(process.env)) {
        return NextResponse.json({ error: "No server fallback provider configured" }, { status: 503 });
      }
      const fb = await executeServerFallback({
        parts,
        mode: "extract",
        maxOutputTokens: 65536,
      });
      usedModel = fb.usedModel;
      provider = fb.provider;
      textContent = fb.textContent;
      inputTokens = fb.inputTokens;
      outputTokens = fb.outputTokens;
    } else {
      const apiKeys = (process.env.GEMINI_API_KEYS || process.env.GOOGLE_GEMINI_API_KEY || "")
        .split(",")
        .map((k) => k.trim())
        .filter(Boolean);

      if (apiKeys.length === 0) {
        return NextResponse.json({ error: "Gemini API keys not configured" }, { status: 500 });
      }

      const candidateModels =
        modelChoice === "auto"
          ? [...OCR_MODELS]
          : modelChoice === "best-accuracy"
            ? [...BEST_ACCURACY_MODELS]
            : [modelChoice];

      let lastErrMsg = "All Gemini attempts failed";
      let succeeded = false;

      outer:
      for (const candidateModel of candidateModels) {
        for (const apiKey of apiKeys) {
          let skipThinking = false;
          let skipJsonMime = false;

          for (let cfgTry = 0; cfgTry < 3; cfgTry++) {
            const generationConfig = buildGenerationConfig({
              model: candidateModel,
              requestedThinking: thinkingLevel,
              skipThinking,
              skipJsonMime,
            });
            const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${candidateModel}:generateContent?key=${apiKey}`;

            let res: Response;
            try {
              res = await fetch(endpoint, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ contents: [{ parts }], generationConfig }),
                signal: AbortSignal.timeout(120_000),
              });
            } catch (netErr) {
              lastErrMsg = netErr instanceof Error ? netErr.message : String(netErr);
              break;
            }

            if (res.ok) {
              const json = (await res.json()) as Record<string, unknown>;
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const candidate = (json as any)?.candidates?.[0];
              const txt: string | undefined = candidate?.content?.parts?.[0]?.text;
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const usage = (json as any)?.usageMetadata;
              if (!txt) {
                lastErrMsg = `${candidateModel} returned empty response (${candidate?.finishReason ?? "unknown"})`;
                break;
              }
              usedModel = candidateModel;
              textContent = txt;
              inputTokens = usage?.promptTokenCount ?? 0;
              outputTokens = usage?.candidatesTokenCount ?? 0;
              thoughtsTokens = usage?.thoughtsTokenCount ?? 0;
              succeeded = true;
              break outer;
            }

            const errBody = await res.text();
            const mapped = mapGeminiHttpError(res.status, errBody);
            lastErrMsg = `${candidateModel}: ${mapped.message}`;

            if (res.status === 400) {
              let retried = false;
              if (!skipThinking && /thinking/i.test(mapped.message)) {
                skipThinking = true;
                retried = true;
              }
              if (!skipJsonMime && /response.?mime|json/i.test(mapped.message)) {
                skipJsonMime = true;
                retried = true;
              }
              if (retried) continue;
              // Hard bad request on specific model
              break;
            }

            if (mapped.errorCode === "MODEL_NOT_FOUND") {
              break; // try next model
            }

            if (mapped.rotateKey) {
              continue; // try next key on same model
            }

            // 503 / 5xx — rotate key or advance model
          }
          if (candidateModels.length > 1 && lastErrMsg.includes("is not found")) {
            break;
          }
        }
      }

      if (!succeeded) {
        const failedRun: OcrRetestRun = {
          id: createOcrRunId(),
          testedAt: new Date().toISOString(),
          model: modelChoice,
          provider,
          thinkingLevel,
          promptMode,
          resolutionMode,
          includeRoster,
          imageIndices:
            selectedImages.length > 0
              ? selectedImages.map((i) => i.index)
              : Array.from(clientPartsMap.keys()),
          durationMs: Date.now() - startedAt,
          inputTokens: 0,
          outputTokens: 0,
          status: "error",
          errorMessage: lastErrMsg.slice(0, 500),
          issues: [],
        };

        const prevHistory = Array.isArray(sample.retestHistory)
          ? (sample.retestHistory as unknown as OcrRetestRun[])
          : [];
        await prisma.ocrScanSample.update({
          where: { id: sample.id },
          data: {
            retestHistory: [failedRun, ...prevHistory].slice(0, 15) as unknown as object,
          },
        });

        return NextResponse.json({ error: lastErrMsg, run: failedRun }, { status: 502 });
      }
    }

    const { parsed, jsonRepaired } = parseGeminiJson<RawGeminiOutput>(textContent);
    if (!parsed || !Array.isArray(parsed.groups)) {
      throw new Error("Parsed re-test output is missing 'groups' array");
    }

    const issues = auditOcrOutput(parsed, teams);
    const pointSystem = (sample.pointSystem as unknown as PointSystem | null) ?? null;
    const diff = diffOcrOutputs(
      sample.parsedOutput as unknown as RawGeminiOutput | null,
      parsed,
      teams,
      pointSystem,
    );

    const run: OcrRetestRun = {
      id: createOcrRunId(),
      testedAt: new Date().toISOString(),
      model: usedModel,
      provider,
      thinkingLevel,
      promptMode,
      resolutionMode,
      includeRoster,
      imageIndices:
        selectedImages.length > 0
          ? selectedImages.map((i) => i.index)
          : Array.from(clientPartsMap.keys()),
      durationMs: Date.now() - startedAt,
      inputTokens,
      outputTokens,
      thoughtsTokens,
      jsonRepaired,
      status: "success",
      rawOutput: textContent.slice(0, 80_000),
      parsedOutput: parsed,
      issues,
      diff,
    };

    const prevHistory = Array.isArray(sample.retestHistory)
      ? (sample.retestHistory as unknown as OcrRetestRun[])
      : [];
    const nextHistory = [run, ...prevHistory].slice(0, 15).map((entry, idx) =>
      idx >= 3 && entry.rawOutput ? { ...entry, rawOutput: entry.rawOutput.slice(0, 8000) } : entry,
    );

    await prisma.ocrScanSample.update({
      where: { id: sample.id },
      data: {
        retestHistory: nextHistory as unknown as object,
      },
    });

    return NextResponse.json({ ok: true, run, promptUsed: promptText });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
