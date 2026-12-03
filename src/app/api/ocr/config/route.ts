import { NextResponse } from "next/server";
import { resolveAuth } from "@/lib/resolveAuth";
import { getKeyHint, OCR_MODELS } from "@/lib/ocrDiagnostics";
import { hasAnyServerFallback } from "@/lib/ocrServerFallback";
import { requireAutoScanAccess } from "@/lib/subscriptionServer";

/**
 * GET /api/ocr/config
 * Returns Gemini API key(s) (with safe keyIndex/keyHint metadata) and model list
 * to authenticated users with active Auto Scan access.
 * - ?pool=1 returns all available keys for parallel per-match worker distribution
 * - ?exclude=0,1 excludes failed key indices when rotating
 */
export async function GET(req: Request) {
  const caller = await resolveAuth(req);
  if (!caller) {
    console.warn("[OCR:config]", JSON.stringify({ event: "unauthorized" }));
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const tierBlock = await requireAutoScanAccess(caller.userId);
  if (tierBlock) return tierBlock;

  const apiKeys = (process.env.GEMINI_API_KEYS || process.env.GOOGLE_GEMINI_API_KEY || "")
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);

  const hasServerFallback = hasAnyServerFallback(process.env);

  if (apiKeys.length === 0 && !hasServerFallback) {
    console.error("[OCR:config]", JSON.stringify({ event: "no_api_keys", userId: caller.userId }));
    return NextResponse.json({ error: "No API keys configured" }, { status: 500 });
  }

  if (apiKeys.length === 0) {
    return NextResponse.json({
      key: "",
      keyIndex: 0,
      rawKeyIndex: -1,
      keyHint: "fallback",
      totalKeys: 0,
      keys: [],
      hasServerFallback: true,
      isCollaborator: caller.isCollaborator,
      models: OCR_MODELS,
    });
  }

  const url = new URL(req.url);
  const excludeParam = url.searchParams.get("exclude") ?? "";
  const wantPool = url.searchParams.get("pool") === "1";
  const excluded = new Set(
    excludeParam
      .split(",")
      .map((v) => Number.parseInt(v.trim(), 10))
      .filter((n) => Number.isInteger(n) && n >= 0 && n < apiKeys.length),
  );

  const candidateIndices = apiKeys
    .map((_, idx) => idx)
    .filter((idx) => !excluded.has(idx));

  if (candidateIndices.length === 0) {
    console.warn(
      "[OCR:config]",
      JSON.stringify({
        event: "all_keys_excluded",
        userId: caller.userId,
        totalKeys: apiKeys.length,
        excluded: Array.from(excluded),
      }),
    );
    return NextResponse.json(
      { error: "All configured API keys failed", exhaustedKeys: true, totalKeys: apiKeys.length },
      { status: 503 },
    );
  }

  const keyIndex = candidateIndices[Math.floor(Math.random() * candidateIndices.length)];
  const key = apiKeys[keyIndex];
  const keyHint = getKeyHint(key);
  const keyPool = wantPool
    ? candidateIndices.map((idx) => ({
        key: apiKeys[idx],
        keyIndex: idx + 1,
        rawKeyIndex: idx,
        keyHint: getKeyHint(apiKeys[idx]),
      }))
    : undefined;

  console.info(
    "[OCR:config]",
    JSON.stringify({
      event: "issued",
      userId: caller.userId,
      isCollaborator: caller.isCollaborator,
      keyIndex: keyIndex + 1,
      keyHint,
      totalKeys: apiKeys.length,
      poolIssued: wantPool ? candidateIndices.length : 0,
      excludedCount: excluded.size,
      models: OCR_MODELS,
    }),
  );

  return NextResponse.json({
    key,
    keyIndex: keyIndex + 1,
    rawKeyIndex: keyIndex,
    keyHint,
    totalKeys: apiKeys.length,
    hasServerFallback,
    ...(keyPool ? { keys: keyPool } : {}),
    isCollaborator: caller.isCollaborator,
    models: OCR_MODELS,
  });
}
