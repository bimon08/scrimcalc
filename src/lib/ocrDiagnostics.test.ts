import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  OCR_MODELS,
  decodeOcrDiagnostic,
  encodeOcrDiagnostic,
  formatDurationMs,
  formatElapsedSeconds,
  getFriendlyOcrMessage,
  getKeyHint,
  mapGeminiHttpError,
  mapOcrException,
  orderOcrModels,
  resolveFallbackTimeoutCapMs,
  resolveOcrThinkingLevel,
  summarizeAttemptErrorCode,
  supportsThinkingLevelConfig,
  type OcrTrace,
} from "./ocrDiagnostics";

describe("ocrDiagnostics", () => {
  it("masks API keys safely", () => {
    assert.equal(getKeyHint(""), "none");
    assert.equal(getKeyHint("AIzaSyD1234567890wxyz"), "...wxyz");
    assert.equal(getKeyHint("abcd"), "...abcd");
  });

  it("maps Gemini HTTP errors accurately", () => {
    const notFound = mapGeminiHttpError(
      404,
      JSON.stringify({
        error: {
          code: 404,
          status: "NOT_FOUND",
          message: "models/gemini-4-hydrogen is not found for API version v1beta",
        },
      }),
    );
    assert.equal(notFound.errorCode, "MODEL_NOT_FOUND");
    assert.equal(notFound.skipModel, true);
    assert.equal(notFound.retrySameModel, false);

    const rateLimit = mapGeminiHttpError(
      429,
      JSON.stringify({ error: { status: "RESOURCE_EXHAUSTED", message: "Quota exceeded" } }),
    );
    assert.equal(rateLimit.errorCode, "RATE_LIMITED");
    assert.equal(rateLimit.retrySameModel, true);
    assert.equal(rateLimit.rotateKey, true);

    const invalidKey = mapGeminiHttpError(
      400,
      JSON.stringify({
        error: {
          status: "INVALID_ARGUMENT",
          message: "API key not valid. Please pass a valid API key.",
          details: [{ reason: "API_KEY_INVALID" }],
        },
      }),
    );
    assert.equal(invalidKey.errorCode, "INVALID_API_KEY");
    assert.equal(invalidKey.rotateKey, true);

    const payloadTooLarge = mapGeminiHttpError(
      400,
      JSON.stringify({
        error: {
          status: "INVALID_ARGUMENT",
          message: "Request payload size exceeds the limit: 20971520 bytes.",
        },
      }),
    );
    assert.equal(payloadTooLarge.errorCode, "PAYLOAD_TOO_LARGE");
    assert.equal(payloadTooLarge.skipModel, false);
  });

  it("maps client exceptions across stages", () => {
    assert.equal(mapOcrException(new Error("IMAGE_LOAD_FAILED: photo.heic"), "prepare").errorCode, "IMAGE_PREP_FAILED");
    assert.equal(mapOcrException(new TypeError("Failed to fetch"), "gemini", false).errorCode, "NETWORK_ERROR");
    assert.equal(mapOcrException(new TypeError("Failed to fetch"), "gemini", true).errorCode, "OFFLINE");
    const abortErr = new Error("Aborted");
    abortErr.name = "AbortError";
    assert.equal(mapOcrException(abortErr, "gemini").errorCode, "TIMEOUT");
    assert.equal(mapOcrException(new Error("INVALID_JSON_SCHEMA: missing 'groups' array"), "parse").errorCode, "INVALID_JSON_SCHEMA");
  });

  it("prioritizes attempt error codes cleanly", () => {
    assert.equal(
      summarizeAttemptErrorCode([
        { model: "gemini-4-hydrogen", attempt: 1, keyIndex: 1, keyHint: "...1111", httpStatus: 404, errorCode: "MODEL_NOT_FOUND", durationMs: 120 },
        { model: "gemini-3.8-flash", attempt: 1, keyIndex: 1, keyHint: "...1111", httpStatus: 429, errorCode: "RATE_LIMITED", durationMs: 220 },
      ]),
      "RATE_LIMITED",
    );
    assert.equal(
      summarizeAttemptErrorCode([
        { model: "gemini-4-hydrogen", attempt: 1, keyIndex: 1, keyHint: "...1111", httpStatus: 404, errorCode: "MODEL_NOT_FOUND", durationMs: 120 },
      ]),
      "MODEL_NOT_FOUND",
    );
    assert.equal(
      summarizeAttemptErrorCode([
        { model: "gemini-3.8-flash", attempt: 1, keyIndex: 2, keyHint: "...88ao", httpStatus: 503, errorCode: "MODEL_OVERLOADED", durationMs: 14000 },
        { model: "gemini-4-hydrogen", attempt: 2, keyIndex: 1, keyHint: "...ucbA", httpStatus: 503, errorCode: "MODEL_OVERLOADED", durationMs: 9900 },
        { model: "gemini-3.5-flash", attempt: 3, keyIndex: 2, keyHint: "...88ao", httpStatus: null, errorCode: "TIMEOUT", durationMs: 60000 },
      ]),
      "MODEL_OVERLOADED",
    );
  });

  it("encodes and decodes success and error traces without breaking legacy rows", () => {
    const trace: OcrTrace = {
      runId: "run12345",
      source: "client",
      stageReached: "done",
      keyIndex: 1,
      keyHint: "...ab12",
      totalKeys: 2,
      attempts: [
        { model: "gemini-4-hydrogen", attempt: 1, keyIndex: 1, keyHint: "...ab12", httpStatus: 404, errorCode: "MODEL_NOT_FOUND", message: "Not found", durationMs: 140 },
        { model: "gemini-3.8-flash", attempt: 1, keyIndex: 1, keyHint: "...ab12", httpStatus: 200, durationMs: 3200 },
      ],
      result: { usedModel: "gemini-3.8-flash", hadFallback: true, jsonRepaired: false, groupsCount: 16, matchesDetected: 4 },
    };

    const encodedSuccess = encodeOcrDiagnostic("success", "gemini-3.8-flash · 4 img", trace);
    const decodedSuccess = decodeOcrDiagnostic("success", encodedSuccess);
    assert.equal(decodedSuccess.displayError, null);
    assert.equal(decodedSuccess.trace?.runId, "run12345");
    assert.equal(decodedSuccess.trace?.result?.hadFallback, true);
    assert.equal(decodedSuccess.trace?.attempts.length, 2);

    const errMsg = getFriendlyOcrMessage("RATE_LIMITED");
    const encodedErr = encodeOcrDiagnostic("error", `[RATE_LIMITED] ${errMsg}`, {
      ...trace,
      stageReached: "gemini",
      errorCode: "RATE_LIMITED",
      friendlyMessage: errMsg,
    });
    const decodedErr = decodeOcrDiagnostic("error", encodedErr);
    assert.match(decodedErr.displayError ?? "", /RATE_LIMITED/);
    assert.equal(decodedErr.trace?.errorCode, "RATE_LIMITED");

    const legacyErr = decodeOcrDiagnostic("error", "All API models exhausted");
    assert.equal(legacyErr.displayError, "All API models exhausted");
    assert.equal(legacyErr.trace, null);
  });

  it("formats elapsed seconds and millisecond durations with minutes when >= 60s", () => {
    assert.equal(formatElapsedSeconds(0), "0s");
    assert.equal(formatElapsedSeconds(45), "45s");
    assert.equal(formatElapsedSeconds(60), "1m 00s");
    assert.equal(formatElapsedSeconds(200), "3m 20s");
    assert.equal(formatElapsedSeconds(3665), "1h 01m 05s");

    assert.equal(formatDurationMs(41_412), "41.4s");
    assert.equal(formatDurationMs(59_949), "59.9s");
    assert.equal(formatDurationMs(59_950), "1m");
    assert.equal(formatDurationMs(200_000), "3m 20s");
    assert.equal(formatDurationMs(245_576), "4m 06s");
    assert.equal(formatDurationMs(341_531), "5m 42s");
  });

  it("picks per-model thinking budgets tuned for speed and accuracy", () => {
    assert.equal(OCR_MODELS[0], "gemini-3-flash-preview");
    assert.ok(OCR_MODELS.includes("gemini-3.1-flash-lite"));
    assert.equal(resolveOcrThinkingLevel("gemini-3.1-flash-lite", "extract"), "MEDIUM");
    assert.equal(resolveOcrThinkingLevel("gemini-3.5-flash-lite", "extract"), "MEDIUM");
    assert.equal(resolveOcrThinkingLevel("gemini-3.1-flash-lite-preview", "extract"), "MEDIUM");
    assert.equal(resolveOcrThinkingLevel("gemini-3.1-flash-lite", "grouping"), "MEDIUM");
    assert.equal(resolveOcrThinkingLevel("gemini-3-flash-preview", "grouping"), "LOW");
    assert.equal(resolveOcrThinkingLevel("gemini-3-flash-preview", "extract"), "LOW");
    assert.equal(resolveOcrThinkingLevel("gemini-3.8-flash", "grouping"), "LOW");
    assert.equal(resolveOcrThinkingLevel("gemini-4-hydrogen", "grouping"), "LOW");
    assert.equal(resolveOcrThinkingLevel("gemini-4-hydrogen", "extract"), "LOW");
    assert.equal(supportsThinkingLevelConfig("gemini-3.8-flash"), true);
    assert.equal(supportsThinkingLevelConfig("gemini-3.5-flash-lite"), true);
    assert.equal(supportsThinkingLevelConfig("gemini-2.5-flash"), false);
  });

  it("orders healthy models first and pushes quota-exhausted models behind overloaded ones", () => {
    const ordered = orderOcrModels(OCR_MODELS, {
      deadModels: new Set(["gemini-3.8-flash"]),
      overloadedModels: new Set(["gemini-3.6-flash"]),
      quotaExhaustedModels: new Set(["gemini-3-flash-preview"]),
      preferredModel: "gemini-3.1-flash-lite-preview",
    });
    assert.equal(ordered[0], "gemini-3.1-flash-lite-preview");
    assert.ok(!ordered.includes("gemini-3.8-flash"));
    assert.equal(ordered[ordered.length - 2], "gemini-3.6-flash");
    assert.equal(ordered[ordered.length - 1], "gemini-3-flash-preview");

    const longQuotaErr = mapGeminiHttpError(
      429,
      JSON.stringify({
        error: {
          status: "RESOURCE_EXHAUSTED",
          message: `${"You exceeded your current quota, please check your plan and billing details. ".repeat(5)}Quota metric: generate_content_free_tier_requests PerDay`,
        },
      }),
    );
    assert.equal(longQuotaErr.errorCode, "RATE_LIMITED");
    assert.equal(longQuotaErr.isDailyOrModelQuota, true);

    assert.ok(resolveFallbackTimeoutCapMs(55_000) >= 40_000);
    assert.equal(resolveFallbackTimeoutCapMs(40_000, 35_000), 35_000);
  });
});
