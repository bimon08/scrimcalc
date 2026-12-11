import { NextRequest, NextResponse } from "next/server";
import { getSupabaseClient } from "@/lib/supabase";
import { inferImageMimeType, resolveSafeImageExtension } from "@/lib/teamLogo";

const BUCKET = "tournament-assets";
const MAX_SIZE = 10 * 1024 * 1024; // 10MB

function sanitizeFolder(raw: unknown): string {
  const str = typeof raw === "string" ? raw.trim() : "";
  if (/^(logos|payments|basic-info)\/[a-z0-9-]+$/i.test(str)) {
    return str;
  }
  return "registrations";
}

// POST /api/upload/public — upload an image (no auth, for registration forms)
export async function POST(req: NextRequest) {
  let formData: FormData;
  try {
    formData = await req.formData();
  } catch (err) {
    console.error("Public upload formData parse error:", err);
    return NextResponse.json({ error: "Invalid upload payload" }, { status: 400 });
  }

  const file = formData.get("file") as File | null;
  const folder = sanitizeFolder(formData.get("folder"));

  if (!file) return NextResponse.json({ error: "No file provided" }, { status: 400 });
  if (file.size <= 0) return NextResponse.json({ error: "Empty image file" }, { status: 400 });
  if (file.size > MAX_SIZE) return NextResponse.json({ error: "File too large (max 10 MB)" }, { status: 400 });

  const contentType = inferImageMimeType(file.name, file.type);
  if (!contentType) return NextResponse.json({ error: "Only images allowed" }, { status: 400 });

  const supabase = getSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ error: "Storage is not configured" }, { status: 503 });
  }

  const ext = resolveSafeImageExtension(file.name, contentType);
  const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(path, buffer, {
        contentType,
        cacheControl: "31536000",
        upsert: false,
      });

    if (error) {
      console.error("Public upload Supabase error:", {
        message: error.message,
        name: error.name,
        folder,
        contentType,
        size: file.size,
      });
      return NextResponse.json({ error: error.message || "Upload failed" }, { status: 500 });
    }

    const { data: urlData } = supabase.storage.from(BUCKET).getPublicUrl(path);
    return NextResponse.json({ url: urlData.publicUrl });
  } catch (err) {
    console.error("Public upload unexpected error:", err);
    return NextResponse.json({ error: "Upload failed" }, { status: 500 });
  }
}
