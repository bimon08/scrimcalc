import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/adminAuth";
import { prisma } from "@/lib/prisma";
import { auditOcrOutput, type OcrSampleImageEntry } from "@/lib/ocrAccuracy";
import type { RawGeminiOutput } from "@/lib/ocrMerge";
import type { Team } from "@/lib/types";

/**
 * GET /api/admin/ocr-samples
 * Lists captured Auto Scan samples (with computed issue counts) and preserved deleted tournaments for admin testing.
 */
export async function GET(req: Request) {
  const adminCheck = await requireAdminSession();
  if (!adminCheck.ok) return adminCheck.response;

  const url = new URL(req.url);
  const days = Math.min(365, Math.max(1, Number.parseInt(url.searchParams.get("days") || "30", 10) || 30));
  const limit = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get("limit") || "50", 10) || 50));
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  const [rows, archivedRows] = await Promise.all([
    prisma.ocrScanSample.findMany({
      where: { createdAt: { gte: since } },
      orderBy: { createdAt: "desc" },
      take: limit,
    }),
    prisma.archivedTournament.findMany({
      where: { deletedAt: { gte: since } },
      orderBy: { deletedAt: "desc" },
      take: 40,
    }),
  ]);

  const samples = rows.map((row) => {
    const teams = Array.isArray(row.teamsSnapshot) ? (row.teamsSnapshot as unknown as Team[]) : [];
    const parsed = row.parsedOutput as unknown as RawGeminiOutput | null;
    const issues = row.status === "success" ? auditOcrOutput(parsed, teams) : [];
    const images = Array.isArray(row.images) ? (row.images as unknown as OcrSampleImageEntry[]) : [];
    const retests = Array.isArray(row.retestHistory) ? row.retestHistory : [];

    return {
      id: row.id,
      runId: row.runId,
      userId: row.userId,
      userEmail: row.userEmail,
      tournamentId: row.tournamentId,
      tournamentName: row.tournamentName,
      teamCount: teams.length,
      imageCount: Math.max(row.imageCount, images.length),
      uploadedImageCount: images.filter((i) => Boolean(i?.url)).length,
      model: row.model,
      strategy: row.strategy,
      status: row.status,
      durationMs: row.durationMs,
      errorMessage: row.errorMessage,
      retestCount: retests.length,
      errorIssueCount: issues.filter((i) => i.severity === "error").length,
      warningIssueCount: issues.filter((i) => i.severity === "warning").length,
      adminNotes: row.adminNotes,
      createdAt: row.createdAt.toISOString(),
    };
  });

  const archivedTournaments = archivedRows.map((a) => {
    const dataObj = (a.data ?? {}) as {
      teams?: Team[];
      geminiData?: RawGeminiOutput;
      assignments?: Record<string, string>;
    };
    const teamCount = Array.isArray(dataObj.teams) ? dataObj.teams.length : 0;
    const matchesDetected = dataObj.geminiData?.matches_detected ?? 0;
    return {
      id: a.id,
      originalId: a.originalId,
      userId: a.userId,
      userEmail: a.userEmail,
      name: a.name || "Untitled Tournament",
      teamCount,
      matchesDetected,
      deletedAt: a.deletedAt.toISOString(),
      data: a.data,
    };
  });

  return NextResponse.json({ samples, archivedTournaments });
}

/** DELETE /api/admin/ocr-samples?archivedId=... — permanently remove an archived deleted tournament after testing. */
export async function DELETE(req: Request) {
  const adminCheck = await requireAdminSession();
  if (!adminCheck.ok) return adminCheck.response;

  const url = new URL(req.url);
  const archivedId = url.searchParams.get("archivedId")?.trim();
  if (!archivedId) {
    return NextResponse.json({ error: "archivedId required" }, { status: 400 });
  }

  await prisma.archivedTournament.deleteMany({ where: { id: archivedId } });
  return NextResponse.json({ ok: true });
}
