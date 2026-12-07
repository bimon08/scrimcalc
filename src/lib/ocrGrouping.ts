export interface LeftPanelCollageBatch {
  part: { inline_data: { mime_type: string; data: string } };
  tileIndices: number[];
}

export interface LeftPanelGroupingResult {
  matchGroups: number[][] | null;
  collages: LeftPanelCollageBatch[];
}

const VEC_W = 40;
const VEC_H = 30;
const SAME_MATCH_MAX_DIFF = 0.4;
const MIN_INTER_CLUSTER_DIFF = 0.85;
const COLLAGE_TILE_W = 390;
const COLLAGE_TILE_H = 220;
const COLLAGE_COLS = 4;
const MAX_TILES_PER_COLLAGE = 24;

function l1MeanDiff(a: Float32Array, b: Float32Array): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return Number.POSITIVE_INFINITY;
  let sum = 0;
  for (let i = 0; i < len; i++) {
    sum += Math.abs(a[i] - b[i]);
  }
  return sum / len;
}

/**
 * Cluster left-panel luminance vectors into distinct matches when same-match frames
 * share a tight visual anchor and cross-match boundaries show a clear separation.
 * Returns null if clustering is ambiguous (e.g., mixed phone aspect ratios/crops).
 */
export function clusterLeftPanelVectors(vectors: Float32Array[]): number[][] | null {
  if (vectors.length === 0) return null;

  const clusters: Array<{ anchor: Float32Array; indices: number[]; maxDiff: number }> = [];

  for (let idx = 0; idx < vectors.length; idx++) {
    const vec = vectors[idx];
    let bestClusterIdx = -1;
    let bestDiff = Number.POSITIVE_INFINITY;

    for (let cIdx = 0; cIdx < clusters.length; cIdx++) {
      const diff = l1MeanDiff(vec, clusters[cIdx].anchor);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestClusterIdx = cIdx;
      }
    }

    if (bestClusterIdx !== -1 && bestDiff <= SAME_MATCH_MAX_DIFF) {
      const target = clusters[bestClusterIdx];
      target.indices.push(idx);
      if (bestDiff > target.maxDiff) target.maxDiff = bestDiff;
    } else {
      clusters.push({ anchor: vec, indices: [idx], maxDiff: 0 });
    }
  }

  // Degenerate singleton-per-image output indicates mixed aspect ratios or crops
  if (vectors.length >= 4 && clusters.length === vectors.length) {
    return null;
  }

  if (clusters.length > 1) {
    let maxIntra = 0;
    for (const c of clusters) {
      if (c.maxDiff > maxIntra) maxIntra = c.maxDiff;
    }

    let minInter = Number.POSITIVE_INFINITY;
    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        const d = l1MeanDiff(clusters[i].anchor, clusters[j].anchor);
        if (d < minInter) minInter = d;
      }
    }

    const requiredInter = Math.max(MIN_INTER_CLUSTER_DIFF, maxIntra * 3.0);
    if (minInter < requiredInter) {
      return null;
    }
  }

  return clusters.map((c) => c.indices);
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function loadBrowserImage(file: File): Promise<{ img: HTMLImageElement; revoke: () => void }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, revoke: () => URL.revokeObjectURL(url) });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`IMAGE_LOAD_FAILED: ${file.name}`));
    };
    img.src = url;
  });
}

function computeLeftPanelCrop(w: number, h: number) {
  return {
    sx: Math.round(w * 0.11),
    sy: Math.round(h * 0.17),
    sw: Math.max(1, Math.round(w * 0.41)),
    sh: Math.max(1, Math.round(h * 0.67)),
  };
}

/**
 * Group screenshots locally in the browser using #1/#2 left-panel visual similarity.
 * Falls back to compact 1-image stitched collage(s) only when pixel clustering is ambiguous.
 */
export async function buildLeftPanelGroupingData(files: File[]): Promise<LeftPanelGroupingResult> {
  if (typeof document === "undefined" || files.length === 0) {
    return { matchGroups: null, collages: [] };
  }

  const vecCanvas = document.createElement("canvas");
  vecCanvas.width = VEC_W;
  vecCanvas.height = VEC_H;
  const vecCtx = vecCanvas.getContext("2d", { willReadFrequently: true });
  if (!vecCtx) return { matchGroups: null, collages: [] };

  const loaded = await Promise.all(files.map((f) => loadBrowserImage(f)));
  try {
    const vectors: Float32Array[] = loaded.map(({ img }) => {
      const { sx, sy, sw, sh } = computeLeftPanelCrop(img.width, img.height);
      vecCtx.clearRect(0, 0, VEC_W, VEC_H);
      vecCtx.drawImage(img, sx, sy, sw, sh, 0, 0, VEC_W, VEC_H);
      const data = vecCtx.getImageData(0, 0, VEC_W, VEC_H).data;
      const lum = new Float32Array(VEC_W * VEC_H);
      for (let i = 0; i < lum.length; i++) {
        const p = i * 4;
        lum[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
      }
      return lum;
    });

    const matchGroups = clusterLeftPanelVectors(vectors);
    if (matchGroups) {
      return { matchGroups, collages: [] };
    }

    // Build compact stitched left-panel collages for fallback Gemini grouping
    const collages: LeftPanelCollageBatch[] = [];
    for (let start = 0; start < loaded.length; start += MAX_TILES_PER_COLLAGE) {
      const end = Math.min(loaded.length, start + MAX_TILES_PER_COLLAGE);
      const tileIndices = Array.from({ length: end - start }, (_, k) => start + k);
      const rows = Math.ceil(tileIndices.length / COLLAGE_COLS);
      const cCanvas = document.createElement("canvas");
      cCanvas.width = COLLAGE_COLS * COLLAGE_TILE_W;
      cCanvas.height = rows * COLLAGE_TILE_H;
      const cCtx = cCanvas.getContext("2d");
      if (!cCtx) continue;

      cCtx.fillStyle = "#000000";
      cCtx.fillRect(0, 0, cCanvas.width, cCanvas.height);

      tileIndices.forEach((imgIdx, localIdx) => {
        const { img } = loaded[imgIdx];
        const { sx, sy, sw, sh } = computeLeftPanelCrop(img.width, img.height);
        const col = localIdx % COLLAGE_COLS;
        const row = Math.floor(localIdx / COLLAGE_COLS);
        const x = col * COLLAGE_TILE_W;
        const y = row * COLLAGE_TILE_H;

        cCtx.drawImage(img, sx, sy, sw, sh, x + 2, y + 2, COLLAGE_TILE_W - 4, COLLAGE_TILE_H - 4);

        const label = `#${imgIdx}`;
        cCtx.font = "bold 18px sans-serif";
        const badgeW = Math.max(48, Math.ceil(cCtx.measureText(label).width) + 18);
        cCtx.fillStyle = "#f5b014";
        cCtx.fillRect(x + 6, y + 6, badgeW, 28);
        cCtx.fillStyle = "#000000";
        cCtx.fillText(label, x + 14, y + 26);
      });

      const blob = await new Promise<Blob | null>((resolve) =>
        cCanvas.toBlob((b) => resolve(b), "image/jpeg", 0.84),
      );
      if (!blob) continue;
      const base64 = uint8ToBase64(new Uint8Array(await blob.arrayBuffer()));
      collages.push({
        part: { inline_data: { mime_type: "image/jpeg", data: base64 } },
        tileIndices,
      });
    }

    return { matchGroups: null, collages };
  } finally {
    loaded.forEach(({ revoke }) => revoke());
  }
}
