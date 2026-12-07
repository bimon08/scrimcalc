import { NextRequest, NextResponse } from "next/server";
import { auth } from "@root/auth";
import { getSupabaseClient } from "@/lib/supabase";
import { inferImageMimeType, resolveSafeImageExtension } from "@/lib/teamLogo";

const BUCKET = "tournament-assets";
const MAX_SIZE = 10 * 1024 * 1024; // 10MB

// POST /api/upload — upload an image to Supabase Storage
export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ error: "Invalid upload payload" }, { status: 400 });
  }

  const file = formData.get("file") as File | null;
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
  const path = `${session.user.id}/${Date.now()}-${Math.random().toString(36).slice(2, 6)}.${ext}`;

  const buffer = Buffer.from(await file.arrayBuffer());
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, buffer, {
      contentType,
      cacheControl: "31536000",
      upsert: false,
    });

  if (error) {
    console.error("Upload error:", error);
    return NextResponse.json({ error: error.message || "Upload failed" }, { status: 500 });
  }

  const { data: urlData } = supabase.storage.from(BUCKET).getPublicUrl(path);

  return NextResponse.json({ url: urlData.publicUrl });
}
