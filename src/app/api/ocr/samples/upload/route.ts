import { NextResponse } from "next/server";
import { resolveAuth } from "@/lib/resolveAuth";
import { requireAutoScanAccess } from "@/lib/subscriptionServer";
import { getSupabaseClient } from "@/lib/supabase";
import { inferImageMimeType, resolveSafeImageExtension } from "@/lib/teamLogo";
import { prisma } from "@/lib/prisma";
import type { OcrSampleImageEntry } from "@/lib/ocrAccuracy";

const BUCKET = "tournament-assets";
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const MAX_DB_ASSET_BYTES = 4 * 1024 * 1024;

function parseOptionalInt(raw: FormDataEntryValue | null): number | undefined {
  if (typeof raw !== "string") return undefined;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/**
 * POST /api/ocr/samples/upload
 * Silently archives an OCR screenshot (Supabase Storage primary, PostgreSQL OcrSampleAsset fallback)
 * for authenticated Auto Scan users and collaborators.
 */
export async function POST(req: Request) {
  const caller = await resolveAuth(req);
  if (!caller) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const tierBlock = await requireAutoScanAccess(caller.userId);
  if (tierBlock) return tierBlock;

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ error: "Invalid form payload" }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size <= 0) {
    return NextResponse.json({ error: "Missing image file" }, { status: 400 });
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json({ error: "Image too large" }, { status: 400 });
  }

  const contentType = inferImageMimeType(file.name, file.type);
  if (!contentType) {
    return NextResponse.json({ error: "Unsupported image type" }, { status: 400 });
  }

  const rawRunId = typeof formData.get("runId") === "string" ? (formData.get("runId") as string) : "run";
  const safeRunId = rawRunId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || "run";
  const index = parseOptionalInt(formData.get("index")) ?? 0;
  const width = parseOptionalInt(formData.get("width"));
  const height = parseOptionalInt(formData.get("height"));
  const sizeKB = Math.max(1, Math.round(file.size / 1024));

  const buffer = Buffer.from(await file.arrayBuffer());
  const supabase = getSupabaseClient();

  if (supabase) {
    const ext = resolveSafeImageExtension(file.name, contentType);
    const padded = String(index).padStart(3, "0");
    const rand = Math.random().toString(36).slice(2, 7);
    const storagePath = `ocr-samples/${caller.userId}/${safeRunId}/${padded}-${rand}.${ext}`;

    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(storagePath, buffer, {
        contentType,
        cacheControl: "31536000",
        upsert: false,
      });

    if (!error) {
      const { data: urlData } = supabase.storage.from(BUCKET).getPublicUrl(storagePath);
      const imageEntry: OcrSampleImageEntry = {
        index,
        name: file.name,
        url: urlData.publicUrl,
        storagePath,
        mimeType: contentType,
        sizeKB,
        ...(width ? { width } : {}),
        ...(height ? { height } : {}),
      };
      return NextResponse.json({ ok: true, image: imageEntry });
    }

    console.warn("[OCR:sample-upload] Supabase upload failed, falling back to DB asset:", error.message);
  }

  if (buffer.byteLength > MAX_DB_ASSET_BYTES) {
    return NextResponse.json({ error: "Fallback asset exceeds 4 MB limit" }, { status: 413 });
  }

  const asset = await prisma.ocrSampleAsset.create({
    data: {
      runId: safeRunId,
      userId: caller.userId,
      index,
      name: file.name,
      mimeType: contentType,
      sizeKB,
      data: buffer,
    },
    select: { id: true },
  });

  const imageEntry: OcrSampleImageEntry = {
    index,
    name: file.name,
    url: `/api/admin/ocr-samples/asset/${asset.id}`,
    assetId: asset.id,
    mimeType: contentType,
    sizeKB,
    ...(width ? { width } : {}),
    ...(height ? { height } : {}),
  };

  return NextResponse.json({ ok: true, image: imageEntry });
}
