"use client";
import { useState, useRef, useEffect, ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import standingsThemes from "@/lib/standingsThemes";

type Theme = typeof standingsThemes[0];

interface Props {
  themes?: Theme[];
  renderCard: (theme: Theme, index: number, isActive: boolean) => ReactNode;
  activeRef?: React.RefObject<HTMLDivElement | null>;
  align?: "center" | "start";
  initialIndex?: number;
  peek?: boolean;
  cardWidth?: string;
  showDots?: boolean;
  onActiveIndexChange?: (index: number) => void;
}

export default function ThemeCarousel({
  themes = standingsThemes,
  renderCard,
  align = "center",
  initialIndex = 0,
  peek = false,
  cardWidth,
  showDots = true,
  onActiveIndexChange,
}: Props) {
  const maxIdx = Math.max(0, themes.length - 1);
  const [rawIdx, setRawIdx] = useState(() =>
    Math.max(0, Math.min(initialIndex, maxIdx))
  );
  const idx = Math.max(0, Math.min(rawIdx, maxIdx));

  // Track touch start to detect intentional left/right swipe vs. vertical scroll
  const touchStartX = useRef(0);
  const touchStartY = useRef(0);
  const stripRef = useRef<HTMLDivElement>(null);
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

  // Sync active index if themes shrink so parent stays aligned
  useEffect(() => {
    if (rawIdx !== idx) {
      setRawIdx(idx);
      onChangeRef.current?.(idx);
    }
  }, [rawIdx, idx]);

  // Handle horizontal swipe on the strip itself (not vertical scroll inside cards)
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;

    const onTouchStart = (e: TouchEvent) => {
      touchStartX.current = e.touches[0].clientX;
      touchStartY.current = e.touches[0].clientY;
    };

    const onTouchMove = (e: TouchEvent) => {
      const dx = Math.abs(e.touches[0].clientX - touchStartX.current);
      const dy = Math.abs(e.touches[0].clientY - touchStartY.current);
      if (dx > dy && dx > 8) e.preventDefault();
    };

    const onTouchEnd = (e: TouchEvent) => {
      const touch = e.changedTouches[0];
      if (!touch) return;
      const dx = touch.clientX - touchStartX.current;
      const dy = Math.abs(touch.clientY - touchStartY.current);
      if (Math.abs(dx) > 36 && Math.abs(dx) > dy) {
        const next = Math.max(
          0,
          Math.min(idxRef.current + (dx < 0 ? 1 : -1), maxIdxRef.current),
        );
        if (next !== idxRef.current) {
          setRawIdx(next);
          onChangeRef.current?.(next);
        }
      }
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
  const stepGap = peek ? "12px" : "16px";
  const resolvedCardW = cardWidth || (peek ? "min(300px, 74vw, 37dvh)" : "calc(100vw - 48px)");
  const leftOffset = peek ? "24px" : "24px";
  const translateX = `calc(${leftOffset} - ${idx} * (${resolvedCardW} + ${stepGap}))`;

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

      {/* Cards strip — transform-based horizontally, scrollable vertically for 15+ team posters */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar py-1 flex flex-col" ref={stripRef}>
        <div
          className={`flex items-start will-change-transform ${align === "start" ? "" : "my-auto"}`}
          style={{
            gap: stepGap,
            transform: `translateX(${translateX})`,
            transition: "transform 0.36s cubic-bezier(0.25, 0.8, 0.25, 1)",
          }}
        >
          {themes.map((t, i) => {
            const isActive = i === idx;
            return (
              <div
                key={t.id}
                className="shrink-0 transition-opacity duration-200"
                style={{
                  width: resolvedCardW,
                  opacity: peek && !isActive ? 0.86 : 1,
                }}
                onClick={peek && !isActive ? () => goTo(i) : undefined}
              >
                {renderCard(t, i, isActive)}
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
