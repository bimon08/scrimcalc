import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/adminAuth";
import { prisma } from "@/lib/prisma";

/** GET /api/admin/ocr-samples/asset/[id] — serve fallback binary image asset (admin only). */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const adminCheck = await requireAdminSession();
  if (!adminCheck.ok) return adminCheck.response;

  const { id } = await params;
  const asset = await prisma.ocrSampleAsset.findUnique({
    where: { id },
    select: { mimeType: true, data: true, name: true },
  });

  if (!asset) {
    return NextResponse.json({ error: "Asset not found" }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(asset.data), {
    status: 200,
    headers: {
      "Content-Type": asset.mimeType || "image/jpeg",
      "Cache-Control": "private, max-age=86400",
    },
  });
}
