import html2canvas from "html2canvas-pro";
import { toast } from "sonner";
import {
  DEFAULT_TEAM_LOGO,
  isRemoteImageUrl,
  mipmapDownscaleImageElement,
} from "./teamLogo";

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("read_failed"));
    };
    reader.onerror = () => reject(new Error("read_error"));
    reader.readAsDataURL(blob);
  });
}

async function fetchAsDataUrl(src: string): Promise<string | null> {
  const tryUrl = async (url: string, mode: RequestMode) => {
    const res = await fetch(url, { mode });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.size || (blob.type && !blob.type.startsWith("image/"))) return null;
    return blobToDataUrl(blob);
  };

  try {
    const direct = await tryUrl(src, "cors");
    if (direct) return direct;
  } catch {
    // Fall through to same-origin proxy
  }

  try {
    const proxied = await tryUrl(`/api/image-proxy?url=${encodeURIComponent(src)}`, "same-origin");
    if (proxied) return proxied;
  } catch {
    // Fall through
  }

  return null;
}

async function waitForImgReady(img: HTMLImageElement): Promise<void> {
  if (img.complete && img.naturalWidth > 0) return;
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    img.addEventListener("load", finish, { once: true });
    img.addEventListener("error", finish, { once: true });
    setTimeout(finish, 3000);
  });
}

/**
 * Inline remote images inside `el` as data URLs and progressively mipmap small team
 * logo thumbnails before `html2canvas` so exported PNGs are crisp and CORS-safe.
 */
async function prepareImagesForExport(el: HTMLElement): Promise<() => void> {
  const imgs = Array.from(el.querySelectorAll<HTMLImageElement>("img"));
  const remoteSrcs = Array.from(
    new Set(
      imgs
        .map((img) => img.getAttribute("src") || "")
        .filter((src) => isRemoteImageUrl(src)),
    ),
  );

  const restores: Array<{
    img: HTMLImageElement;
    src: string | null;
    crossOrigin: string | null;
  }> = [];

  if (remoteSrcs.length > 0) {
    const dataUrlMap = new Map<string, string>();
    await Promise.all(
      remoteSrcs.map(async (src) => {
        const dataUrl = await fetchAsDataUrl(src);
        dataUrlMap.set(src, dataUrl ?? DEFAULT_TEAM_LOGO);
      }),
    );

    for (const img of imgs) {
      const rawSrc = img.getAttribute("src") || "";
      const replacement = dataUrlMap.get(rawSrc);
      if (!replacement) continue;
      restores.push({
        img,
        src: rawSrc,
        crossOrigin: img.getAttribute("crossorigin"),
      });
      img.removeAttribute("crossorigin");
      img.setAttribute("src", replacement);
    }
  }

  await Promise.all(imgs.map(waitForImgReady));

  // Progressively mipmap oversized team logos (e.g. 256/512px) down to 96px PNG
  let updatedAnyLogo = false;
  for (const img of imgs) {
    if (img.dataset.teamLogo !== "1") continue;
    const curSrc = img.getAttribute("src") || "";
    if (!curSrc) continue;
    const mip = mipmapDownscaleImageElement(img, curSrc, 96);
    if (!mip || mip === curSrc) continue;
    restores.push({
      img,
      src: curSrc,
      crossOrigin: img.getAttribute("crossorigin"),
    });
    img.removeAttribute("crossorigin");
    img.setAttribute("src", mip);
    updatedAnyLogo = true;
  }

  if (updatedAnyLogo) {
    await Promise.all(imgs.map(waitForImgReady));
  }

  return () => {
    for (let i = restores.length - 1; i >= 0; i--) {
      const item = restores[i];
      if (item.crossOrigin !== null) {
        item.img.setAttribute("crossorigin", item.crossOrigin);
      }
      if (item.src !== null) {
        item.img.setAttribute("src", item.src);
      }
    }
  };
}

function triggerBlobDownload(blob: Blob | null, fallbackDataUrl: string, fileName: string): void {
  const a = document.createElement("a");
  a.download = fileName;
  if (blob) {
    const url = URL.createObjectURL(blob);
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return;
  }
  a.href = fallbackDataUrl;
  a.click();
}

export async function exportCardAsImage({
  element,
  fileName,
  shareTitle,
  download,
}: {
  element: HTMLElement;
  fileName: string;
  shareTitle: string;
  download: boolean;
}): Promise<void> {
  const outputFileName = /\.(png|jpe?g|webp)$/i.test(fileName)
    ? fileName.replace(/\.(jpe?g|webp)$/i, ".png")
    : `${fileName}.png`;

  const prevRadius = element.style.borderRadius;
  element.style.borderRadius = "0px";
  const overlayEls = element.querySelectorAll<HTMLElement>(".absolute.inset-0");
  const prevOverlayRadii = Array.from(overlayEls).map((o) => o.style.borderRadius);
  overlayEls.forEach((o) => {
    o.style.borderRadius = "0px";
  });

  let restoreImages = () => {};
  try {
    restoreImages = await prepareImagesForExport(element);

    const rect = element.getBoundingClientRect();
    const aspect = rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 16 / 9;
    const targetWidth = aspect > 1.25 ? 1920 : 1440;
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 2 : 2;
    const scale = Math.min(8, Math.max(2, dpr, targetWidth / Math.max(1, rect.width)));

    const canvas = await html2canvas(element, {
      useCORS: true,
      allowTaint: true,
      scale,
      backgroundColor: null,
      logging: false,
      imageTimeout: 8000,
      imageSmoothing: true,
      imageSmoothingQuality: "high",
    });

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png"),
    );

    if (download) {
      triggerBlobDownload(pngBlob, canvas.toDataURL("image/png"), outputFileName);
      toast.success("Downloaded!");
      return;
    }

    if (pngBlob && typeof navigator !== "undefined" && navigator.share) {
      const file = new File([pngBlob], outputFileName, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: shareTitle });
          return;
        } catch (shareErr: unknown) {
          if ((shareErr as Error).name === "AbortError") return;
        }
      }
    }

    if (typeof navigator !== "undefined" && navigator.clipboard && window.ClipboardItem) {
      try {
        if (pngBlob) {
          await navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlob })]);
          toast.success("Image copied to clipboard!");
          return;
        }
      } catch {
        // Fall through to direct download
      }
    }

    triggerBlobDownload(pngBlob, canvas.toDataURL("image/png"), outputFileName);
    toast.success("Downloaded image");
  } catch (err: unknown) {
    if ((err as Error).name !== "AbortError") {
      console.error("Capture error:", err);
      toast.error("Failed to generate image");
    }
  } finally {
    restoreImages();
    element.style.borderRadius = prevRadius;
    overlayEls.forEach((o, i) => {
      o.style.borderRadius = prevOverlayRadii[i] || "";
    });
  }
}
