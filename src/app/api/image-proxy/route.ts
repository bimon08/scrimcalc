import { NextRequest, NextResponse } from "next/server";

const MAX_BYTES = 10 * 1024 * 1024;

function isAllowedSupabaseAssetUrl(rawUrl: string): URL | null {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabaseUrl) return null;

  try {
    const allowedOrigin = new URL(supabaseUrl).origin;
    const target = new URL(rawUrl);
    if (target.protocol !== "https:" && target.protocol !== "http:") return null;
    if (target.origin !== allowedOrigin) return null;
    if (!target.pathname.startsWith("/storage/v1/object/public/")) return null;
    return target;
  } catch {
    return null;
  }
}

/**
 * Same-origin proxy for public Supabase tournament assets (team logos, etc.) so
 * browser canvas exports (`html2canvas`) never fail due to cached non-CORS responses.
 */
export async function GET(req: NextRequest) {
  const rawUrl = req.nextUrl.searchParams.get("url")?.trim() ?? "";
  const target = isAllowedSupabaseAssetUrl(rawUrl);
  if (!target) {
    return NextResponse.json({ error: "Invalid asset URL" }, { status: 400 });
  }

  try {
    const upstream = await fetch(target.toString(), {
      signal: AbortSignal.timeout(8000),
    });
    if (!upstream.ok) {
      return NextResponse.json({ error: "Asset fetch failed" }, { status: upstream.status });
    }

    const contentType = upstream.headers.get("content-type") || "application/octet-stream";
    if (!contentType.startsWith("image/")) {
      return NextResponse.json({ error: "Unsupported asset type" }, { status: 400 });
    }

    const buf = await upstream.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) {
      return NextResponse.json({ error: "Asset too large" }, { status: 413 });
    }

    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=86400",
      },
    });
  } catch {
    return NextResponse.json({ error: "Failed to proxy asset" }, { status: 502 });
  }
}
