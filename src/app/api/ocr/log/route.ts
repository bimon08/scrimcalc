import { NextResponse } from "next/server";
import { resolveAuth } from "@/lib/resolveAuth";
import { prisma } from "@/lib/prisma";
import { encodeOcrDiagnostic, OcrTrace } from "@/lib/ocrDiagnostics";

/**
 * POST /api/ocr/log
 * Logs a client-side OCR run (success or error) with structured diagnostic trace
 * to both server logs (Vercel/local stdout) and PostgreSQL (ApiUsage).
 */
export async function POST(req: Request) {
  const caller = await resolveAuth(req);
  if (!caller) {
    console.warn("[OCR:log]", JSON.stringify({ event: "unauthorized" }));
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { auth: getAuth } = await import("@root/auth");
    const session = await getAuth();
    let userEmail = session?.user?.email ?? null;

    if (!userEmail) {
      const dbUser = await prisma.user.findUnique({
        where: { id: caller.userId },
        select: { email: true },
      });
      userEmail = dbUser?.email ?? "unknown";
    }

    const body = (await req.json()) as {
      model?: string;
      imageCount?: number;
      inputTokens?: number;
      outputTokens?: number;
      durationMs?: number;
      status?: string;
      errorMessage?: string;
      trace?: OcrTrace;
    };

    const status = body.status === "error" ? "error" : "success";
    const model = body.model || "unknown";
    const imageCount = Number.isFinite(body.imageCount) ? Math.max(0, Math.round(body.imageCount!)) : 0;
    const inputTokens = Number.isFinite(body.inputTokens) ? Math.max(0, Math.round(body.inputTokens!)) : 0;
    const outputTokens = Number.isFinite(body.outputTokens) ? Math.max(0, Math.round(body.outputTokens!)) : 0;
    const durationMs = Number.isFinite(body.durationMs) ? Math.max(0, Math.round(body.durationMs!)) : 0;

    let storedErrorMessage: string | undefined = body.errorMessage || undefined;

    if (body.trace) {
      const trace: OcrTrace = {
        ...body.trace,
        isCollaborator: caller.isCollaborator,
      };
      const summary =
        status === "success"
          ? `${model} · ${imageCount} img · ${durationMs}ms${trace.result?.hadFallback ? " (fallback)" : ""}${trace.result?.jsonRepaired ? " (repaired)" : ""}`
          : `[${trace.errorCode ?? "ERROR"}] ${body.errorMessage || trace.friendlyMessage || trace.rawError || "OCR failed"}`;
      storedErrorMessage = encodeOcrDiagnostic(status, summary, trace);

      const logPayload = {
        runId: trace.runId,
        userId: caller.userId,
        userEmail,
        isCollaborator: caller.isCollaborator,
        status,
        model,
        imageCount,
        inputTokens,
        outputTokens,
        durationMs,
        stageReached: trace.stageReached,
        errorCode: trace.errorCode ?? null,
        errorMessage: body.errorMessage ?? null,
        keyIndex: trace.keyIndex ?? null,
        keyHint: trace.keyHint ?? null,
        images: trace.images
          ? {
              count: trace.images.count,
              origKB: trace.images.totalOrigKB,
              prepKB: trace.images.totalPrepKB,
              payloadKB: trace.images.payloadKB,
            }
          : null,
        timings: trace.timings ?? null,
        attempts: trace.attempts.map((a) => ({
          model: a.model,
          attempt: a.attempt,
          keyIndex: a.keyIndex,
          httpStatus: a.httpStatus,
          errorCode: a.errorCode ?? null,
          durationMs: a.durationMs,
          message: a.message?.slice(0, 140),
        })),
        result: trace.result ?? null,
      };

      if (status === "error") {
        console.error("[OCR:log]", JSON.stringify(logPayload));
      } else {
        console.info("[OCR:log]", JSON.stringify(logPayload));
      }
    } else {
      const fallbackLog = {
        userId: caller.userId,
        userEmail,
        status,
        model,
        imageCount,
        durationMs,
        errorMessage: body.errorMessage ?? null,
      };
      if (status === "error") {
        console.error("[OCR:log]", JSON.stringify(fallbackLog));
      } else {
        console.info("[OCR:log]", JSON.stringify(fallbackLog));
      }
    }

    const created = await prisma.apiUsage.create({
      data: {
        userId: caller.userId,
        userEmail,
        model,
        imageCount,
        inputTokens,
        outputTokens,
        durationMs,
        status,
        errorMessage: storedErrorMessage,
      },
    });

    return NextResponse.json({ ok: true, id: created.id });
  } catch (e) {
    console.error("[OCR:log] Failed to persist OCR usage:", e);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
