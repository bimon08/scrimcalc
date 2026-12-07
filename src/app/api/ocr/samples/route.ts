import { NextResponse } from "next/server";
import { resolveAuth } from "@/lib/resolveAuth";
import { prisma } from "@/lib/prisma";
import type { OcrSampleImageEntry } from "@/lib/ocrAccuracy";

interface CreateSampleBody {
  runId?: string;
  tournamentId?: string;
  tournamentName?: string;
  teamsSnapshot?: unknown;
  pointSystem?: unknown;
  images?: OcrSampleImageEntry[];
  imageCount?: number;
  model?: string;
  strategy?: string;
  status?: string;
  durationMs?: number;
  rawOutput?: string;
  parsedOutput?: unknown;
  errorMessage?: string;
}

interface PatchSampleBody {
  runId?: string;
  images?: OcrSampleImageEntry[];
}

async function resolveCallerEmail(userId: string): Promise<string> {
  try {
    const { auth } = await import("@root/auth");
    const session = await auth();
    if (session?.user?.email && session.user.id === userId) {
      return session.user.email;
    }
  } catch {
    // ignore and query DB
  }
  const dbUser = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  });
  return dbUser?.email ?? userId;
}

function mergeSampleImages(
  existingRaw: unknown,
  incomingRaw: unknown,
): OcrSampleImageEntry[] {
  const map = new Map<number, OcrSampleImageEntry>();
  const ingest = (list: unknown) => {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const entry = item as OcrSampleImageEntry;
      if (typeof entry.index !== "number" || !Number.isFinite(entry.index)) continue;
      const prev = map.get(entry.index);
      if (!prev || (!prev.url && entry.url) || entry.url) {
        map.set(entry.index, {
          ...prev,
          ...entry,
          url: entry.url || prev?.url || "",
        });
      }
    }
  };
  ingest(existingRaw);
  ingest(incomingRaw);
  return Array.from(map.values()).sort((a, b) => a.index - b.index);
}

/**
 * POST /api/ocr/samples
 * Saves or updates an OCR scan sample record (roster snapshot, raw/parsed AI output, and screenshot refs).
 */
export async function POST(req: Request) {
  const caller = await resolveAuth(req);
  if (!caller) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: CreateSampleBody;
  try {
    body = (await req.json()) as CreateSampleBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const runId = typeof body.runId === "string" ? body.runId.trim().slice(0, 64) : "";
  if (!runId) {
    return NextResponse.json({ error: "runId is required" }, { status: 400 });
  }

  const userEmail = await resolveCallerEmail(caller.userId);
  const existing = await prisma.ocrScanSample.findUnique({
    where: { runId },
    select: { id: true, userId: true, images: true },
  });

  if (existing && existing.userId !== caller.userId) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const mergedImages = mergeSampleImages(existing?.images, body.images);
  const imageCount =
    typeof body.imageCount === "number" && Number.isFinite(body.imageCount)
      ? Math.max(mergedImages.length, Math.round(body.imageCount))
      : mergedImages.length;

  const rawOutput =
    typeof body.rawOutput === "string" ? body.rawOutput.slice(0, 150_000) : null;

  const sample = await prisma.ocrScanSample.upsert({
    where: { runId },
    create: {
      runId,
      userId: caller.userId,
      userEmail,
      tournamentId: typeof body.tournamentId === "string" ? body.tournamentId : null,
      tournamentName: typeof body.tournamentName === "string" ? body.tournamentName : null,
      teamsSnapshot: Array.isArray(body.teamsSnapshot) ? (body.teamsSnapshot as object) : [],
      pointSystem: body.pointSystem ? (body.pointSystem as object) : undefined,
      images: mergedImages as unknown as object,
      imageCount,
      model: typeof body.model === "string" && body.model ? body.model : "unknown",
      strategy: typeof body.strategy === "string" && body.strategy ? body.strategy : "direct",
      status: body.status === "error" ? "error" : "success",
      durationMs:
        typeof body.durationMs === "number" && Number.isFinite(body.durationMs)
          ? Math.max(0, Math.round(body.durationMs))
          : 0,
      rawOutput,
      parsedOutput: body.parsedOutput ? (body.parsedOutput as object) : undefined,
      errorMessage: typeof body.errorMessage === "string" ? body.errorMessage.slice(0, 2000) : null,
    },
    update: {
      userEmail,
      images: mergedImages as unknown as object,
      imageCount,
      model: typeof body.model === "string" && body.model ? body.model : undefined,
      strategy: typeof body.strategy === "string" && body.strategy ? body.strategy : undefined,
      status: body.status === "error" ? "error" : body.status === "success" ? "success" : undefined,
      durationMs:
        typeof body.durationMs === "number" && Number.isFinite(body.durationMs)
          ? Math.max(0, Math.round(body.durationMs))
          : undefined,
      rawOutput: rawOutput ?? undefined,
      parsedOutput: body.parsedOutput ? (body.parsedOutput as object) : undefined,
      errorMessage:
        typeof body.errorMessage === "string" ? body.errorMessage.slice(0, 2000) : undefined,
    },
    select: { id: true, runId: true, imageCount: true },
  });

  return NextResponse.json({ ok: true, sample });
}

/**
 * PATCH /api/ocr/samples
 * Appends/merges finished screenshot URLs onto an existing OcrScanSample.
 */
export async function PATCH(req: Request) {
  const caller = await resolveAuth(req);
  if (!caller) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: PatchSampleBody;
  try {
    body = (await req.json()) as PatchSampleBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const runId = typeof body.runId === "string" ? body.runId.trim().slice(0, 64) : "";
  if (!runId) {
    return NextResponse.json({ error: "runId is required" }, { status: 400 });
  }

  const existing = await prisma.ocrScanSample.findUnique({
    where: { runId },
    select: { id: true, userId: true, images: true, imageCount: true },
  });

  if (!existing) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (existing.userId !== caller.userId) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const mergedImages = mergeSampleImages(existing.images, body.images);
  const updated = await prisma.ocrScanSample.update({
    where: { id: existing.id },
    data: {
      images: mergedImages as unknown as object,
      imageCount: Math.max(existing.imageCount, mergedImages.length),
    },
    select: { id: true, runId: true, imageCount: true },
  });

  return NextResponse.json({ ok: true, sample: updated });
}
