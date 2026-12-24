"use client";
import { useState, useRef, useEffect, useLayoutEffect, ReactNode } from "react";
import { ChevronLeft, ChevronRight, Maximize2 } from "lucide-react";
import standingsThemes from "@/lib/standingsThemes";

type Theme = typeof standingsThemes[0];
type CarouselFormat = "poster" | "square" | "landscape";

interface Props {
  themes?: Theme[];
  renderCard: (theme: Theme, index: number, isActive: boolean, cardWidthPx?: number) => ReactNode;
  activeRef?: React.RefObject<HTMLDivElement | null>;
  align?: "center" | "start";
  initialIndex?: number;
  peek?: boolean;
  format?: CarouselFormat;
  cardWidth?: string;
  showDots?: boolean;
  onActiveIndexChange?: (index: number) => void;
  onActiveCardClick?: () => void;
}

export default function ThemeCarousel({
  themes = standingsThemes,
  renderCard,
  align = "center",
  initialIndex = 0,
  peek = false,
  format = "poster",
  cardWidth,
  showDots = true,
  onActiveIndexChange,
  onActiveCardClick,
}: Props) {
  const maxIdx = Math.max(0, themes.length - 1);
  const [rawIdx, setRawIdx] = useState(() =>
    Math.max(0, Math.min(initialIndex, maxIdx))
  );
  const idx = Math.max(0, Math.min(rawIdx, maxIdx));

  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [cardNaturalH, setCardNaturalH] = useState(0);

  // Track touch start to detect intentional left/right swipe
  const touchStartX = useRef(0);
  const touchStartY = useRef(0);
  const touchMovedRef = useRef(false);
  const stripRef = useRef<HTMLDivElement>(null);
  const activeCardContentRef = useRef<HTMLDivElement>(null);
  const idxRef = useRef(idx);
  idxRef.current = idx;
  const maxIdxRef = useRef(maxIdx);
  maxIdxRef.current = maxIdx;
  const onChangeRef = useRef(onActiveIndexChange);
  onChangeRef.current = onActiveIndexChange;

  const goTo = (i: number) => {
    const clamped = Math.max(0, Math.min(i, maxIdx));
    setRawIdx(clamped);
    onActiveIndexChange?.(clamped);
  };

  // Sync when parent updates active index externally (e.g. from full-screen preview)
  useEffect(() => {
    const clamped = Math.max(0, Math.min(initialIndex, maxIdx));
    setRawIdx((prev) => (prev === clamped ? prev : clamped));
  }, [initialIndex, maxIdx]);

  // Sync active index if themes shrink so parent stays aligned
  useEffect(() => {
    if (rawIdx !== idx) {
      setRawIdx(idx);
      onChangeRef.current?.(idx);
    }
  }, [rawIdx, idx]);

  // Measure carousel viewport width & height for preview-only auto-fit scaling
  useLayoutEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      setViewportSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [themes.length]);

  // Measure active card's natural unscaled height via offsetHeight (pre-transform)
  useLayoutEffect(() => {
    const node = activeCardContentRef.current;
    if (!node) return;
    const measure = () => {
      const h = node.offsetHeight;
      if (h > 0) setCardNaturalH((prev) => (prev === h ? prev : h));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(node);
    return () => ro.disconnect();
  }, [idx, themes.length, format, viewportSize.w]);

  // Handle horizontal swipe on the strip itself
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;

    const onTouchStart = (e: TouchEvent) => {
      touchStartX.current = e.touches[0].clientX;
      touchStartY.current = e.touches[0].clientY;
      touchMovedRef.current = false;
    };

    const onTouchMove = (e: TouchEvent) => {
      const dx = Math.abs(e.touches[0].clientX - touchStartX.current);
      const dy = Math.abs(e.touches[0].clientY - touchStartY.current);
      if (dx > 10 || dy > 10) touchMovedRef.current = true;
      if (dx > dy && dx > 8) e.preventDefault();
    };

    const onTouchEnd = (e: TouchEvent) => {
      const touch = e.changedTouches[0];
      if (!touch) return;
      const dx = touch.clientX - touchStartX.current;
      const dy = Math.abs(touch.clientY - touchStartY.current);
      if (Math.abs(dx) > 36 && Math.abs(dx) > dy) {
        touchMovedRef.current = true;
        const next = Math.max(
          0,
          Math.min(idxRef.current + (dx < 0 ? 1 : -1), maxIdxRef.current),
        );
        if (next !== idxRef.current) {
          setRawIdx(next);
          onChangeRef.current?.(next);
        }
      }
      setTimeout(() => {
        touchMovedRef.current = false;
      }, 120);
    };

    strip.addEventListener("touchstart", onTouchStart, { passive: true });
    strip.addEventListener("touchmove", onTouchMove, { passive: false });
    strip.addEventListener("touchend", onTouchEnd, { passive: true });
    return () => {
      strip.removeEventListener("touchstart", onTouchStart);
      strip.removeEventListener("touchmove", onTouchMove);
      strip.removeEventListener("touchend", onTouchEnd);
    };
  }, []);

  if (themes.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center px-6 text-center">
        <p className="text-sm font-semibold text-white/60">No matching templates</p>
        <p className="text-xs text-white/35 mt-1">Try a different search or filter tab</p>
      </div>
    );
  }

  const currentTheme = themes[idx];
  const hasMeasure = viewportSize.w > 0 && viewportSize.h > 0;
  const baseW = hasMeasure
    ? peek
      ? format === "poster"
        ? Math.max(220, Math.min(300, Math.round(viewportSize.w * 0.74)))
        : format === "square"
          ? Math.max(220, Math.min(320, Math.round(viewportSize.w * 0.76)))
          : Math.max(240, Math.min(370, Math.round(viewportSize.w * 0.82)))
      : Math.max(240, viewportSize.w - 48)
    : 0;

  const availableH = Math.max(120, viewportSize.h - 10);
  const previewScale =
    peek && hasMeasure && cardNaturalH > availableH
      ? Math.max(0.42, availableH / cardNaturalH)
      : 1;

  const gapPx = peek ? 12 : 16;
  const visualW = hasMeasure ? Math.round(baseW * previewScale) : 0;
  const visualH = hasMeasure && cardNaturalH > 0 ? Math.round(cardNaturalH * previewScale) : 0;
  const leftOffsetPx = hasMeasure
    ? themes.length === 1
      ? Math.max(12, Math.round((viewportSize.w - visualW) / 2))
      : 24
    : 24;

  const fallbackW = cardWidth || (peek ? "min(300px, 74vw, 35dvh)" : "calc(100vw - 48px)");
  const translateX = hasMeasure
    ? `${leftOffsetPx - idx * (visualW + gapPx)}px`
    : `calc(24px - ${idx} * (${fallbackW} + ${gapPx}px))`;

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden relative">
      {/* Arrows (subtle on desktop/hover, unobtrusive in peek mode) */}
      {idx > 0 && (
        <button
          type="button"
          onClick={() => goTo(idx - 1)}
          aria-label="Previous template"
          className={`absolute left-1.5 z-20 p-1.5 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-white/80 hover:text-white hover:bg-black/80 transition-all ${peek ? "hidden sm:flex" : ""}`}
          style={{ top: "48%", transform: "translateY(-50%)" }}
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
      )}
      {idx < themes.length - 1 && (
        <button
          type="button"
          onClick={() => goTo(idx + 1)}
          aria-label="Next template"
          className={`absolute right-1.5 z-20 p-1.5 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-white/80 hover:text-white hover:bg-black/80 transition-all ${peek ? "hidden sm:flex" : ""}`}
          style={{ top: "48%", transform: "translateY(-50%)" }}
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      )}

      {/* Cards strip — transform-based horizontally, preview auto-scales to fit vertically without scroll */}
      <div
        className={`flex-1 min-h-0 overflow-hidden py-1 flex ${align === "start" ? "items-start" : "items-center"}`}
        ref={stripRef}
      >
        <div
          className="flex items-center will-change-transform"
          style={{
            gap: `${gapPx}px`,
            transform: `translateX(${translateX})`,
            transition: "transform 0.36s cubic-bezier(0.25, 0.8, 0.25, 1)",
          }}
        >
          {themes.map((t, i) => {
            const isActive = i === idx;
            return (
              <div
                key={t.id}
                className="shrink-0 transition-opacity duration-200 relative"
                style={{
                  width: hasMeasure ? `${visualW}px` : fallbackW,
                  height: peek && visualH > 0 ? `${visualH}px` : undefined,
                  opacity: peek && !isActive ? 0.86 : 1,
                  cursor: isActive && onActiveCardClick ? "zoom-in" : peek && !isActive ? "pointer" : undefined,
                }}
                onClick={() => {
                  if (touchMovedRef.current) return;
                  if (peek && !isActive) {
                    goTo(i);
                  } else if (isActive) {
                    onActiveCardClick?.();
                  }
                }}
              >
                <div
                  ref={isActive ? activeCardContentRef : undefined}
                  data-preview-scale={previewScale < 1 ? "1" : undefined}
                  style={{
                    width: hasMeasure ? `${baseW}px` : "100%",
                    transform: previewScale < 1 ? `scale(${previewScale})` : undefined,
                    transformOrigin: "top left",
                  }}
                >
                  {renderCard(t, i, isActive, hasMeasure ? baseW : undefined)}
                </div>

                {isActive && onActiveCardClick && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onActiveCardClick();
                    }}
                    aria-label="View poster larger"
                    className="absolute bottom-2 right-2 z-20 w-7 h-7 rounded-full bg-black/55 backdrop-blur-md border border-white/20 text-white/85 hover:text-white hover:bg-black/80 flex items-center justify-center shadow-lg transition-all active:scale-90"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Theme name + dots (optional) */}
      {showDots && (
        <div className="pt-1.5 pb-0 px-4">
          <p className="text-center text-sm font-bold text-white mb-1.5">{currentTheme.name}</p>
          <div className="flex justify-center gap-1.5 flex-wrap">
            {themes.map((t, i) => (
              <button
                key={t.id}
                type="button"
                onClick={() => goTo(i)}
                className="transition-all duration-300"
                style={{
                  width: idx === i ? "20px" : "6px",
                  height: "6px",
                  borderRadius: "3px",
                  background: idx === i ? t.previewColors[1] : "rgba(255,255,255,0.2)",
                  boxShadow: idx === i ? `0 0 8px ${t.previewColors[1]}60` : "none",
                }}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
