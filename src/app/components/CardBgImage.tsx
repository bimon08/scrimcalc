"use client";

import { isRemoteImageUrl } from "@/lib/teamLogo";

/**
 * Renders card backdrop artwork as an `<img>` element instead of CSS `background-image`
 * so `html2canvas-pro` draws it directly at full export resolution rather than resizing
 * to small CSS preview pixels first.
 */
export function CardBgImage({
  src,
  borderRadius,
}: {
  src?: string | null;
  borderRadius?: string;
}) {
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      crossOrigin={isRemoteImageUrl(src) ? "anonymous" : undefined}
      className="absolute inset-0 w-full h-full object-cover object-center pointer-events-none select-none"
      style={borderRadius ? { borderRadius } : undefined}
    />
  );
}
