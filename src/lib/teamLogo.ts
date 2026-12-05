import type { SyntheticEvent } from "react";

export const DEFAULT_TEAM_LOGO = "/images/default-team-logo.png";

export const MIN_LOGO_ASPECT = 0.62;
export const MAX_LOGO_ASPECT = 1.62;

export interface CropBox {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export interface NormalizedLogoLayout extends CropBox {
  dx: number;
  dy: number;
  dw: number;
  dh: number;
  canvasSize: number;
}

/**
 * Resolve the effective team logo image URL: uses the team's uploaded/custom logo
 * when present, or falls back to the transparent default crest.
 */
export function resolveTeamLogo(logo?: string | null): string {
  const cleaned = typeof logo === "string" ? logo.trim() : "";
  return cleaned.length > 0 ? cleaned : DEFAULT_TEAM_LOGO;
}

/** True when the team has its own non-default logo string set. */
export function hasCustomTeamLogo(logo?: string | null): boolean {
  const cleaned = typeof logo === "string" ? logo.trim() : "";
  return cleaned.length > 0 && cleaned !== DEFAULT_TEAM_LOGO;
}

/** True for external HTTP(S) logo URLs that require CORS/inlining during canvas export. */
export function isRemoteImageUrl(url?: string | null): boolean {
  return typeof url === "string" && /^https?:\/\//i.test(url.trim());
}

/**
 * Returns true when an image has an extreme portrait/landscape ratio where
 * `object-fit: cover` prevents it from shrinking into a tiny sliver on rows.
 */
export function shouldUseCoverForAspect(width: number, height: number): boolean {
  if (!width || !height) return false;
  const ratio = width / height;
  return ratio < MIN_LOGO_ASPECT || ratio > MAX_LOGO_ASPECT;
}

/**
 * Trim excess transparent outer padding (or uniform letterbox margins on screenshots)
 * so logos fill their badge cleanly instead of looking tiny.
 */
export function findTrimmedLogoBounds(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
): CropBox {
  if (width <= 0 || height <= 0) {
    return { sx: 0, sy: 0, sw: width, sh: height };
  }

  const px = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    return [rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3]];
  };

  // Determine uniform outer edge color if corners are opaque & match closely
  const corners = [
    px(0, 0),
    px(width - 1, 0),
    px(0, height - 1),
    px(width - 1, height - 1),
  ];
  const anyTransparentCorner = corners.some((c) => c[3] <= 16);
  const opaqueUniformBg =
    !anyTransparentCorner &&
    corners.every(
      (c) =>
        Math.abs(c[0] - corners[0][0]) <= 18 &&
        Math.abs(c[1] - corners[0][1]) <= 18 &&
        Math.abs(c[2] - corners[0][2]) <= 18,
    )
      ? corners[0]
      : null;

  const isBgPixel = (x: number, y: number) => {
    const [r, g, b, a] = px(x, y);
    if (a <= 16) return true;
    if (!opaqueUniformBg) return false;
    return (
      Math.abs(r - opaqueUniformBg[0]) <= 18 &&
      Math.abs(g - opaqueUniformBg[1]) <= 18 &&
      Math.abs(b - opaqueUniformBg[2]) <= 18
    );
  };

  const isRowBg = (y: number) => {
    let bgCount = 0;
    for (let x = 0; x < width; x++) {
      if (isBgPixel(x, y)) bgCount++;
    }
    return bgCount >= width * 0.97;
  };

  const isColBg = (x: number, top: number, bottom: number) => {
    const span = bottom - top + 1;
    let bgCount = 0;
    for (let y = top; y <= bottom; y++) {
      if (isBgPixel(x, y)) bgCount++;
    }
    return bgCount >= span * 0.97;
  };

  let top = 0;
  let bottom = height - 1;
  while (top < bottom && isRowBg(top)) top++;
  while (bottom > top && isRowBg(bottom)) bottom--;

  let left = 0;
  let right = width - 1;
  while (left < right && isColBg(left, top, bottom)) left++;
  while (right > left && isColBg(right, top, bottom)) right--;

  const trimmedW = right - left + 1;
  const trimmedH = bottom - top + 1;

  // Guard against trimming away a minimalist solid-color square image
  if (
    trimmedW < 16 ||
    trimmedH < 16 ||
    (!anyTransparentCorner && (trimmedW < width * 0.15 || trimmedH < height * 0.15))
  ) {
    return { sx: 0, sy: 0, sw: width, sh: height };
  }

  // Require meaningful opaque trim (>= 4px) unless transparent alpha trim
  const trimmedLines = top + (height - 1 - bottom) + left + (width - 1 - right);
  if (!anyTransparentCorner && trimmedLines < 4) {
    return { sx: 0, sy: 0, sw: width, sh: height };
  }

  return { sx: left, sy: top, sw: trimmedW, sh: trimmedH };
}

/**
 * Compute bounded crop + centered square layout (`canvasSize x canvasSize`) so extreme
 * portrait/wide logos auto-clamp to readable proportions instead of shrinking to slivers.
 */
export function computeSmartLogoLayout(
  bounds: CropBox,
  canvasSize = 512,
): NormalizedLogoLayout {
  let { sx, sy, sw, sh } = bounds;
  if (sw <= 0 || sh <= 0) {
    return { sx: 0, sy: 0, sw: 0, sh: 0, dx: 0, dy: 0, dw: canvasSize, dh: canvasSize, canvasSize };
  }

  const ratio = sw / sh;
  if (ratio > MAX_LOGO_ASPECT) {
    const nextW = Math.max(1, Math.round(sh * MAX_LOGO_ASPECT));
    sx += Math.round((sw - nextW) / 2);
    sw = nextW;
  } else if (ratio < MIN_LOGO_ASPECT) {
    const nextH = Math.max(1, Math.round(sw / MIN_LOGO_ASPECT));
    sy += Math.round((sh - nextH) / 2);
    sh = nextH;
  }

  const scale = canvasSize / Math.max(sw, sh);
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));
  const dx = Math.round((canvasSize - dw) / 2);
  const dy = Math.round((canvasSize - dh) / 2);

  return { sx, sy, sw, sh, dx, dy, dw, dh, canvasSize };
}

export interface SteppedResizePlan {
  targetW: number;
  targetH: number;
  steps: Array<{ w: number; h: number }>;
}

const MAX_MIPMAP_CACHE = 200;
const mipmapCache = new Map<string, string>();

/**
 * Compute progressive half-step dimensions from `(srcW, srcH)` down to `targetMaxDim`
 * (preserving aspect ratio) so multi-step Canvas 2D downscaling stays crisp.
 */
export function computeSteppedDimensions(
  srcW: number,
  srcH: number,
  targetMaxDim = 96,
): SteppedResizePlan {
  if (srcW <= 0 || srcH <= 0 || targetMaxDim <= 0 || Math.max(srcW, srcH) <= targetMaxDim) {
    return {
      targetW: Math.max(0, Math.round(srcW)),
      targetH: Math.max(0, Math.round(srcH)),
      steps: [],
    };
  }

  const ratio = targetMaxDim / Math.max(srcW, srcH);
  const targetW = Math.max(1, Math.round(srcW * ratio));
  const targetH = Math.max(1, Math.round(srcH * ratio));
  const steps: Array<{ w: number; h: number }> = [];

  let curW = srcW;
  let curH = srcH;
  while (curW * 0.5 >= targetW * 1.25 || curH * 0.5 >= targetH * 1.25) {
    curW = Math.max(targetW, Math.round(curW * 0.5));
    curH = Math.max(targetH, Math.round(curH * 0.5));
    steps.push({ w: curW, h: curH });
  }
  steps.push({ w: targetW, h: targetH });

  return { targetW, targetH, steps };
}

/**
 * Downscale a loaded `<img>` element in progressive `0.5x` steps into a crisp lossless
 * PNG data URL (capped to `targetMaxDim` on its longest side) and cache per `cacheKey`.
 */
export function mipmapDownscaleImageElement(
  img: HTMLImageElement,
  cacheKey: string,
  targetMaxDim = 96,
): string | null {
  if (typeof document === "undefined") return null;

  const fullKey = `${cacheKey}@${targetMaxDim}`;
  const cached = mipmapCache.get(fullKey);
  if (cached) return cached;

  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH || Math.max(srcW, srcH) <= targetMaxDim + 16) {
    return null;
  }

  const plan = computeSteppedDimensions(srcW, srcH, targetMaxDim);
  if (plan.steps.length === 0) return null;

  try {
    let source: CanvasImageSource = img;
    let curW = srcW;
    let curH = srcH;
    let lastCanvas: HTMLCanvasElement | null = null;

    for (const step of plan.steps) {
      const c = document.createElement("canvas");
      c.width = step.w;
      c.height = step.h;
      const ctx = c.getContext("2d");
      if (!ctx) return null;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(source, 0, 0, curW, curH, 0, 0, step.w, step.h);
      source = c;
      curW = step.w;
      curH = step.h;
      lastCanvas = c;
    }

    if (!lastCanvas) return null;
    const dataUrl = lastCanvas.toDataURL("image/png");
    if (mipmapCache.size >= MAX_MIPMAP_CACHE) {
      const oldest = mipmapCache.keys().next().value;
      if (oldest !== undefined) mipmapCache.delete(oldest);
    }
    mipmapCache.set(fullKey, dataUrl);
    return dataUrl;
  } catch {
    // Tainted cross-origin image: caller keeps the original src safely
    return null;
  }
}

/** Fallback `onError` handler for team logo `<img>` elements. */
export function handleTeamLogoImgError(e: SyntheticEvent<HTMLImageElement>): void {
  const img = e.currentTarget;
  if (img.dataset.logoFallbackApplied === "1") return;
  img.dataset.logoFallbackApplied = "1";
  img.removeAttribute("crossorigin");
  img.src = DEFAULT_TEAM_LOGO;
}

async function renderNormalizedLogoCanvas(
  file: File,
  canvasSize = 512,
): Promise<HTMLCanvasElement | null> {
  if (
    typeof window === "undefined" ||
    !file.type.startsWith("image/") ||
    file.type === "image/gif" ||
    file.type === "image/svg+xml"
  ) {
    return null;
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("decode_failed"));
      el.src = objectUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) return null;

    // Sample pixels on a compact work canvas to detect uniform/transparent margins fast
    const sampleScale = Math.min(1, 512 / Math.max(srcW, srcH));
    const sW = Math.max(1, Math.round(srcW * sampleScale));
    const sH = Math.max(1, Math.round(srcH * sampleScale));
    const sampleCanvas = document.createElement("canvas");
    sampleCanvas.width = sW;
    sampleCanvas.height = sH;
    const sCtx = sampleCanvas.getContext("2d", { willReadFrequently: true });
    if (!sCtx) return null;
    sCtx.drawImage(img, 0, 0, sW, sH);
    const imgData = sCtx.getImageData(0, 0, sW, sH);
    const sampleBounds = findTrimmedLogoBounds(imgData.data, sW, sH);

    // Map trimmed sample bounds back to full source pixel coordinates
    const bounds: CropBox = {
      sx: Math.round((sampleBounds.sx / sW) * srcW),
      sy: Math.round((sampleBounds.sy / sH) * srcH),
      sw: Math.max(1, Math.round((sampleBounds.sw / sW) * srcW)),
      sh: Math.max(1, Math.round((sampleBounds.sh / sH) * srcH)),
    };

    const layout = computeSmartLogoLayout(bounds, canvasSize);
    const outCanvas = document.createElement("canvas");
    outCanvas.width = canvasSize;
    outCanvas.height = canvasSize;
    const outCtx = outCanvas.getContext("2d");
    if (!outCtx) return null;

    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = "high";

    // Step down oversized photos (> 2x target) before drawing onto the centered square canvas
    if (layout.sw > layout.dw * 2 || layout.sh > layout.dh * 2) {
      let stepCanvas = document.createElement("canvas");
      let curW = Math.max(layout.dw, Math.round(layout.sw * 0.5));
      let curH = Math.max(layout.dh, Math.round(layout.sh * 0.5));
      stepCanvas.width = curW;
      stepCanvas.height = curH;
      const stepCtx = stepCanvas.getContext("2d");
      if (stepCtx) {
        stepCtx.imageSmoothingEnabled = true;
        stepCtx.imageSmoothingQuality = "high";
        stepCtx.drawImage(img, layout.sx, layout.sy, layout.sw, layout.sh, 0, 0, curW, curH);
        while (curW * 0.5 >= layout.dw * 1.25 || curH * 0.5 >= layout.dh * 1.25) {
          const nw = Math.max(layout.dw, Math.round(curW * 0.5));
          const nh = Math.max(layout.dh, Math.round(curH * 0.5));
          const next = document.createElement("canvas");
          next.width = nw;
          next.height = nh;
          const nCtx = next.getContext("2d");
          if (!nCtx) break;
          nCtx.imageSmoothingEnabled = true;
          nCtx.imageSmoothingQuality = "high";
          nCtx.drawImage(stepCanvas, 0, 0, curW, curH, 0, 0, nw, nh);
          stepCanvas = next;
          curW = nw;
          curH = nh;
        }
        outCtx.drawImage(stepCanvas, 0, 0, curW, curH, layout.dx, layout.dy, layout.dw, layout.dh);
        return outCanvas;
      }
    }

    outCtx.drawImage(
      img,
      layout.sx,
      layout.sy,
      layout.sw,
      layout.sh,
      layout.dx,
      layout.dy,
      layout.dw,
      layout.dh,
    );
    return outCanvas;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Normalize and compress an uploaded registration team logo into a crisp centered
 * square (`512x512` WebP) with uniform margin trimming and bounded aspect clamping.
 */
export async function optimizeTeamLogoFile(file: File, canvasSize = 512): Promise<File> {
  const canvas = await renderNormalizedLogoCanvas(file, canvasSize);
  if (!canvas) return file;

  const mimeType = "image/webp";
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, mimeType, 0.9),
  );
  if (!blob) return file;

  const baseName = file.name.replace(/\.[^/.]+$/, "") || "team-logo";
  return new File([blob], `${baseName}.webp`, { type: mimeType });
}

/**
 * Normalize an admin-uploaded logo directly into a compact WebP data URL (`256x256`).
 */
export async function renderNormalizedLogoDataUrl(file: File, canvasSize = 256): Promise<string | null> {
  const canvas = await renderNormalizedLogoCanvas(file, canvasSize);
  if (!canvas) return null;
  return canvas.toDataURL("image/webp", 0.85);
}
