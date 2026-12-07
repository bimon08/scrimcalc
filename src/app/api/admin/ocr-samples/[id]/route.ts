import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/adminAuth";
import { prisma } from "@/lib/prisma";
import { getSupabaseClient } from "@/lib/supabase";
import { auditOcrOutput, type OcrSampleImageEntry } from "@/lib/ocrAccuracy";
import type { RawGeminiOutput } from "@/lib/ocrMerge";
import type { Team } from "@/lib/types";

const BUCKET = "tournament-assets";

/** GET /api/admin/ocr-samples/[id] — full sample payload including images, teamsSnapshot, output & retest history. */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const adminCheck = await requireAdminSession();
  if (!adminCheck.ok) return adminCheck.response;

  const { id } = await params;
  const sample = await prisma.ocrScanSample.findUnique({ where: { id } });
  if (!sample) {
    return NextResponse.json({ error: "Sample not found" }, { status: 404 });
  }

  const teams = Array.isArray(sample.teamsSnapshot)
    ? (sample.teamsSnapshot as unknown as Team[])
    : [];
  const parsed = sample.parsedOutput as unknown as RawGeminiOutput | null;
  const issues = sample.status === "success" ? auditOcrOutput(parsed, teams) : [];

  return NextResponse.json({
    sample: {
      ...sample,
      createdAt: sample.createdAt.toISOString(),
      updatedAt: sample.updatedAt.toISOString(),
      issues,
    },
  });
}

/** PATCH /api/admin/ocr-samples/[id] — save admin notes or edited roster snapshot for re-testing. */
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const adminCheck = await requireAdminSession();
  if (!adminCheck.ok) return adminCheck.response;

  const { id } = await params;
  const body = (await req.json().catch(() => ({}))) as {
    adminNotes?: string | null;
    teamsSnapshot?: Team[];
  };

  const updated = await prisma.ocrScanSample.update({
    where: { id },
    data: {
      ...(body.adminNotes !== undefined ? { adminNotes: body.adminNotes } : {}),
      ...(Array.isArray(body.teamsSnapshot) ? { teamsSnapshot: body.teamsSnapshot as object } : {}),
    },
  });

  return NextResponse.json({ ok: true, sample: updated });
}

/** DELETE /api/admin/ocr-samples/[id] — delete sample, DB assets, and uploaded Supabase screenshots. */
export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const adminCheck = await requireAdminSession();
  if (!adminCheck.ok) return adminCheck.response;

  const { id } = await params;
  const existing = await prisma.ocrScanSample.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const images = Array.isArray(existing.images)
    ? (existing.images as unknown as OcrSampleImageEntry[])
    : [];
  const storagePaths = images
    .map((img) => img?.storagePath)
    .filter((p): p is string => typeof p === "string" && p.length > 0);

  if (storagePaths.length > 0) {
    const supabase = getSupabaseClient();
    if (supabase) {
      await supabase.storage.from(BUCKET).remove(storagePaths).catch((err) => {
        console.warn("[Admin:ocr-samples] Supabase remove failed:", err);
      });
    }
  }

  const assetIds = images
    .map((img) => img?.assetId)
    .filter((aid): aid is string => typeof aid === "string" && aid.length > 0);

  await prisma.ocrSampleAsset.deleteMany({
    where:
      assetIds.length > 0
        ? { OR: [{ runId: existing.runId }, { id: { in: assetIds } }] }
        : { runId: existing.runId },
  });
  await prisma.ocrScanSample.delete({ where: { id } });

  return NextResponse.json({ ok: true });
}
