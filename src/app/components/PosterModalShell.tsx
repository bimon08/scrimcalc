"use client";
import { useState, useRef, useCallback, useEffect, useLayoutEffect, type ReactNode } from "react";
import {
  X,
  Search,
  Info,
  Palette,
  ImagePlus,
  Settings,
  Check,
  Download,
  Share2,
  Trash2,
  Plus,
  Tag,
  Type,
  Image as ImageIcon,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
} from "lucide-react";
import { toast } from "sonner";
import standingsThemes, { type StandingsTheme } from "@/lib/standingsThemes";
import { exportCardAsImage } from "@/lib/exportCapture";
import { isRemoteImageUrl } from "@/lib/teamLogo";
import { TeamNameMode } from "@/lib/registrationValidation";
import ThemeCarousel from "./ThemeCarousel";

export type PosterFormat = "poster" | "square" | "landscape";
export type PosterCategory = "poster" | "classic" | "custom";

export interface PosterMeta {
  weekDay: string;
  organiser: string;
  gameLabel: string;
}

const POSTER_META_KEY = "scrimcalc:poster-meta";
const DEFAULT_POSTER_META: PosterMeta = {
  weekDay: "Week 01 Day 01",
  organiser: "ScrimCalc",
  gameLabel: "BATTLEGROUNDS MOBILE INDIA",
};

export function usePosterMetaPreference(): [PosterMeta, (next: PosterMeta) => void] {
  const [meta, setMeta] = useState<PosterMeta>(DEFAULT_POSTER_META);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(POSTER_META_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<PosterMeta>;
      setMeta({
        weekDay: typeof parsed.weekDay === "string" ? parsed.weekDay : DEFAULT_POSTER_META.weekDay,
        organiser: typeof parsed.organiser === "string" ? parsed.organiser : DEFAULT_POSTER_META.organiser,
        gameLabel: typeof parsed.gameLabel === "string" ? parsed.gameLabel : DEFAULT_POSTER_META.gameLabel,
      });
    } catch {
      // ignore storage read errors
    }
  }, []);

  const updateMeta = useCallback((next: PosterMeta) => {
    setMeta(next);
    try {
      localStorage.setItem(POSTER_META_KEY, JSON.stringify(next));
    } catch {
      // ignore storage write errors
    }
  }, []);

  return [meta, updateMeta];
}

type LogoShape = "none" | "circle" | "rounded" | "square" | "hexagon";

interface OverlayLogo {
  id: string;
  src: string;
  x: number;
  y: number;
  width: number;
  height: number;
  shape: LogoShape;
}

interface ColorFilters {
  hue: number;
  saturate: number;
  brightness: number;
  contrast: number;
}

const DEFAULT_FILTERS: ColorFilters = { hue: 0, saturate: 100, brightness: 100, contrast: 100 };

const FILTER_DEFS = [
  { label: "Hue", key: "hue" as const, min: 0, max: 360 },
  { label: "Saturation", key: "saturate" as const, min: 0, max: 200 },
  { label: "Brightness", key: "brightness" as const, min: 0, max: 200 },
  { label: "Contrast", key: "contrast" as const, min: 0, max: 200 },
];

const BG_PRESETS = [
  "transparent", "#ffffff", "#000000", "#061b3a", "#1a1a2e",
  "#e74c3c", "#e67e22", "#f1c40f", "#2ecc71", "#3498db",
  "#9b59b6", "#e91e63", "#00bcd4", "#795548",
];

const SHAPE_CLIP: Record<LogoShape, string | undefined> = {
  none: undefined,
  circle: "circle(50%)",
  rounded: "inset(0 round 20%)",
  square: "inset(0)",
  hexagon: "polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%)",
};

const SHAPE_ICONS: Record<LogoShape, string> = {
  none: "—",
  circle: "●",
  rounded: "▢",
  square: "■",
  hexagon: "⬡",
};

const sliderBg = (v: number, min: number, max: number) => {
  const pct = ((v - min) / (max - min)) * 100;
  return `linear-gradient(to right, #c084fc ${pct}%, rgba(255,255,255,0.14) ${pct}%)`;
};

export interface ModeOption {
  key: string;
  label: string;
}

interface Props {
  title: string;
  onClose: () => void;
  headerRight?: ReactNode;
  format: PosterFormat;
  onFormatChange: (f: PosterFormat) => void;
  nameMode: TeamNameMode;
  onNameModeChange: (m: TeamNameMode) => void;
  showLogos: boolean;
  onToggleLogos: () => void;
  posterMeta: PosterMeta;
  onPosterMetaChange: (meta: PosterMeta) => void;
  modeLabel: string;
  modeOptions?: ModeOption[];
  modeValue?: string;
  onModeChange?: (key: string) => void;
  onModeToggle?: () => void;
  moreExtras?: ReactNode;
  exportFileName: string;
  shareTitle: string;
  renderCard: (theme: StandingsTheme, options: { isActive: boolean; cardWidth: string }) => ReactNode;
}

export default function PosterModalShell({
  title,
  onClose,
  headerRight,
  format,
  onFormatChange,
  nameMode,
  onNameModeChange,
  showLogos,
  onToggleLogos,
  posterMeta,
  onPosterMetaChange,
  modeLabel,
  modeOptions,
  modeValue,
  onModeChange,
  onModeToggle,
  moreExtras,
  exportFileName,
  shareTitle,
  renderCard,
}: Props) {
  const captureRef = useRef<HTMLDivElement>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const bgImageInputRef = useRef<HTMLInputElement>(null);

  const [category, setCategory] = useState<PosterCategory>("poster");
  const [searchQuery, setSearchQuery] = useState("");
  const [showInfo, setShowInfo] = useState(false);
  const [showModeMenu, setShowModeMenu] = useState(false);
  const [activeSheet, setActiveSheet] = useState<"color" | "background" | "more" | null>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);

  const previewScrollRef = useRef<HTMLDivElement>(null);
  const previewCardRef = useRef<HTMLDivElement>(null);
  const [previewViewportW, setPreviewViewportW] = useState(0);
  const [previewCardH, setPreviewCardH] = useState(0);
  const [canScrollMore, setCanScrollMore] = useState(false);

  // Customization state (shared seamlessly with live preview & export)
  const [bgColor, setBgColor] = useState("transparent");
  const [filters, setFilters] = useState<ColorFilters>({ ...DEFAULT_FILTERS });
  const [pendingFilters, setPendingFilters] = useState<ColorFilters>({ ...DEFAULT_FILTERS });
  const [customBgImage, setCustomBgImage] = useState<string | null>(null);
  const [logos, setLogos] = useState<OverlayLogo[]>([]);
  const [selectedLogoId, setSelectedLogoId] = useState<string | null>(null);

  const dragRef = useRef<{
    logoId: string; startX: number; startY: number; logoStartX: number; logoStartY: number; scale: number;
  } | null>(null);
  const resizeRef = useRef<{
    logoId: string; startX: number; startY: number; startW: number; startH: number; scale: number;
  } | null>(null);

  // Theme filtering: when searching, search all themes; otherwise filter by active radio tab
  const trimmedSearch = searchQuery.trim().toLowerCase();
  const visibleThemes: StandingsTheme[] = (() => {
    if (trimmedSearch) {
      return standingsThemes.filter((t) =>
        t.name.toLowerCase().includes(trimmedSearch) ||
        t.layout.toLowerCase().includes(trimmedSearch) ||
        t.id.toLowerCase().includes(trimmedSearch)
      );
    }
    if (category === "poster") {
      return standingsThemes.filter((t) => t.layout === "poster");
    }
    if (category === "classic") {
      return standingsThemes.filter((t) => t.layout !== "poster");
    }
    // Custom tab: starts with Frost Tactical layout (with user's customBgImage / color applied)
    const posterThemes = standingsThemes.filter((t) => t.layout === "poster");
    return posterThemes.length > 0 ? posterThemes.slice(0, 2) : standingsThemes.slice(0, 2);
  })();

  const safeActiveIdx = Math.max(0, Math.min(activeIdx, Math.max(0, visibleThemes.length - 1)));
  const activeFilters = activeSheet === "color" ? pendingFilters : filters;
  const isDefaultFilter =
    activeFilters.hue === 0 &&
    activeFilters.saturate === 100 &&
    activeFilters.brightness === 100 &&
    activeFilters.contrast === 100;
  const filterString = isDefaultFilter
    ? "none"
    : `hue-rotate(${activeFilters.hue}deg) saturate(${activeFilters.saturate}%) brightness(${activeFilters.brightness}%) contrast(${activeFilters.contrast}%)`;

  const selectedLogo = logos.find((l) => l.id === selectedLogoId);
  const hasBgPadding = bgColor !== "transparent";

  // Responsive card width leaving room for peeking next card & all UI chrome
  const cardWidth =
    format === "poster"
      ? "min(300px, 74vw, 35dvh)"
      : format === "square"
        ? "min(320px, 76vw, 41dvh)"
        : "min(370px, 82vw)";

  const handleActiveCardTap = useCallback(() => {
    if (selectedLogoId) {
      setSelectedLogoId(null);
      return;
    }
    if (showModeMenu) {
      setShowModeMenu(false);
      return;
    }
    setIsPreviewOpen(true);
  }, [selectedLogoId, showModeMenu]);

  useEffect(() => {
    if (!isPreviewOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsPreviewOpen(false);
      else if (e.key === "ArrowLeft") setActiveIdx((i) => Math.max(0, i - 1));
      else if (e.key === "ArrowRight") {
        setActiveIdx((i) => Math.min(Math.max(0, visibleThemes.length - 1), i + 1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isPreviewOpen, visibleThemes.length]);

  const updateScrollHint = useCallback(() => {
    const el = previewScrollRef.current;
    if (!el) {
      setCanScrollMore(false);
      return;
    }
    const remaining = el.scrollHeight - el.scrollTop - el.clientHeight;
    setCanScrollMore(remaining > 12);
  }, []);

  useEffect(() => {
    if (!isPreviewOpen) {
      setCanScrollMore(false);
      return;
    }
    const el = previewScrollRef.current;
    if (el) el.scrollTop = 0;
  }, [isPreviewOpen, safeActiveIdx]);

  useLayoutEffect(() => {
    if (!isPreviewOpen) return;
    const scrollEl = previewScrollRef.current;
    const cardEl = previewCardRef.current;
    if (!scrollEl || !cardEl) return;

    const measure = () => {
      const vw = scrollEl.clientWidth;
      const ch = cardEl.offsetHeight;
      if (vw > 0) setPreviewViewportW((prev) => (prev === vw ? prev : vw));
      if (ch > 0) setPreviewCardH((prev) => (prev === ch ? prev : ch));
      updateScrollHint();
    };
    measure();
    const raf = requestAnimationFrame(updateScrollHint);
    scrollEl.addEventListener("scroll", updateScrollHint, { passive: true });
    if (typeof ResizeObserver === "undefined") {
      return () => {
        cancelAnimationFrame(raf);
        scrollEl.removeEventListener("scroll", updateScrollHint);
      };
    }
    const ro = new ResizeObserver(measure);
    ro.observe(scrollEl);
    ro.observe(cardEl);
    return () => {
      cancelAnimationFrame(raf);
      scrollEl.removeEventListener("scroll", updateScrollHint);
      ro.disconnect();
    };
  }, [isPreviewOpen, safeActiveIdx, format, hasBgPadding, updateScrollHint]);

  const handleCategoryChange = (next: PosterCategory) => {
    setCategory(next);
    setActiveIdx(0);
    setSearchQuery("");
    if (next === "poster" && format !== "poster") {
      onFormatChange("poster");
    } else if (next === "classic" && format === "poster") {
      onFormatChange("landscape");
    } else if (next === "custom") {
      if (format !== "poster") onFormatChange("poster");
      if (!customBgImage && bgColor === "transparent") {
        setActiveSheet("background");
      }
    }
  };

  const handleExport = useCallback(async (download: boolean) => {
    const el = captureRef.current;
    if (!el) {
      toast.error("Card not ready");
      return;
    }
    const prevSelected = selectedLogoId;
    setSelectedLogoId(null);

    const scaledParents: Array<{ node: HTMLElement; transform: string }> = [];
    const scrolledParents: Array<{ node: HTMLElement; top: number }> = [];
    let parent = el.parentElement;
    while (parent) {
      if (parent.dataset.previewScale === "1") {
        scaledParents.push({ node: parent, transform: parent.style.transform });
        parent.style.transform = "none";
      }
      if (parent.scrollTop > 0) {
        scrolledParents.push({ node: parent, top: parent.scrollTop });
        parent.scrollTop = 0;
      }
      parent = parent.parentElement;
    }

    await new Promise((r) => setTimeout(r, 50));
    try {
      await exportCardAsImage({
        element: el,
        fileName: exportFileName,
        shareTitle,
        download,
      });
    } finally {
      for (const item of scaledParents) {
        item.node.style.transform = item.transform;
      }
      for (const item of scrolledParents) {
        item.node.scrollTop = item.top;
      }
      setSelectedLogoId(prevSelected);
    }
  }, [exportFileName, shareTitle, selectedLogoId]);

  const handleLogoUpload = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const src = ev.target?.result as string;
      const img = new window.Image();
      img.onload = () => {
        const max = 68;
        const r = img.width / img.height;
        const w = r > 1 ? max : max * r;
        const h = r > 1 ? max / r : max;
        const logo: OverlayLogo = { id: Date.now().toString(), src, x: 24, y: 24, width: w, height: h, shape: "none" };
        setLogos((p) => [...p, logo]);
        setSelectedLogoId(logo.id);
        setActiveSheet(null);
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  }, []);

  const handleBgImageUpload = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => setCustomBgImage(ev.target?.result as string);
    reader.readAsDataURL(file);
    e.target.value = "";
  }, []);

  const getActivePreviewScale = () => {
    const cap = captureRef.current;
    if (!cap || cap.offsetWidth <= 0) return 1;
    const s = cap.getBoundingClientRect().width / cap.offsetWidth;
    return s > 0.1 ? s : 1;
  };

  const handleLogoPointerDown = useCallback((e: React.PointerEvent, logoId: string) => {
    e.preventDefault();
    e.stopPropagation();
    setSelectedLogoId(logoId);
    const logo = logos.find((l) => l.id === logoId);
    if (!logo) return;
    dragRef.current = {
      logoId,
      startX: e.clientX,
      startY: e.clientY,
      logoStartX: logo.x,
      logoStartY: logo.y,
      scale: getActivePreviewScale(),
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }, [logos]);

  const handleResizePointerDown = useCallback((e: React.PointerEvent, logoId: string) => {
    e.preventDefault();
    e.stopPropagation();
    const logo = logos.find((l) => l.id === logoId);
    if (!logo) return;
    resizeRef.current = {
      logoId,
      startX: e.clientX,
      startY: e.clientY,
      startW: logo.width,
      startH: logo.height,
      scale: getActivePreviewScale(),
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }, [logos]);

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    const d = dragRef.current;
    const r = resizeRef.current;
    if (d) {
      setLogos((p) =>
        p.map((l) =>
          l.id === d.logoId
            ? {
                ...l,
                x: d.logoStartX + (e.clientX - d.startX) / d.scale,
                y: d.logoStartY + (e.clientY - d.startY) / d.scale,
              }
            : l
        )
      );
    }
    if (r) {
      setLogos((p) =>
        p.map((l) =>
          l.id === r.logoId
            ? {
                ...l,
                width: Math.max(20, r.startW + (e.clientX - r.startX) / r.scale),
                height: Math.max(20, r.startH + (e.clientY - r.startY) / r.scale),
              }
            : l
        )
      );
    }
  }, []);

  const handlePointerUp = useCallback(() => {
    dragRef.current = null;
    resizeRef.current = null;
  }, []);

  const deleteLogo = useCallback((id: string) => {
    setLogos((p) => p.filter((l) => l.id !== id));
    setSelectedLogoId(null);
  }, []);

  const setLogoShape = useCallback((id: string, shape: LogoShape) => {
    setLogos((p) => p.map((l) => (l.id === id ? { ...l, shape } : l)));
  }, []);

  const renderCarouselCard = (theme: StandingsTheme, idx: number, isActive: boolean, cardWidthPx?: number) => {
    const effectiveTheme = customBgImage ? { ...theme, bgImage: customBgImage } : theme;
    const activeWrap = idx === safeActiveIdx && isActive;
    const resolvedWidth = cardWidthPx ? `${cardWidthPx}px` : cardWidth;

    return (
      <div
        ref={activeWrap ? captureRef : undefined}
        style={{
          width: resolvedWidth,
          position: "relative",
          borderRadius: hasBgPadding ? "12px" : "16px",
          overflow: "hidden",
          background: bgColor === "transparent" ? "transparent" : bgColor,
          padding: hasBgPadding ? "12px" : "0px",
          boxShadow: activeWrap ? "0 18px 44px rgba(0,0,0,0.65)" : "none",
        }}
      >
        <div
          style={{
            position: "relative",
            borderRadius: hasBgPadding ? "10px" : undefined,
            overflow: "hidden",
          }}
        >
          <div style={{ filter: filterString }}>
            {renderCard(effectiveTheme, { isActive: activeWrap, cardWidth })}
          </div>

          {/* Draggable custom sponsor logos */}
          {activeWrap && logos.map((logo) => {
            const sel = logo.id === selectedLogoId;
            const cp = SHAPE_CLIP[logo.shape];
            return (
              <div
                key={logo.id}
                style={{
                  position: "absolute",
                  left: logo.x,
                  top: logo.y,
                  width: logo.width,
                  height: logo.height,
                  zIndex: sel ? 30 : 20,
                  cursor: "move",
                  touchAction: "none",
                }}
                onPointerDown={(e) => handleLogoPointerDown(e, logo.id)}
                onClick={(e) => e.stopPropagation()}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={logo.src}
                  alt=""
                  crossOrigin={isRemoteImageUrl(logo.src) ? "anonymous" : undefined}
                  draggable={false}
                  style={{
                    width: "100%",
                    height: "100%",
                    objectFit: "cover",
                    clipPath: cp,
                    WebkitClipPath: cp,
                    pointerEvents: "none",
                  }}
                />
                {sel && (
                  <>
                    <div
                      style={{
                        position: "absolute",
                        inset: -2,
                        border: "2px dashed #c084fc",
                        borderRadius: "4px",
                        pointerEvents: "none",
                      }}
                    />
                    <div
                      style={{
                        position: "absolute",
                        right: -7,
                        bottom: -7,
                        width: 14,
                        height: 14,
                        background: "#c084fc",
                        borderRadius: "50%",
                        border: "2px solid white",
                        cursor: "se-resize",
                        touchAction: "none",
                      }}
                      onPointerDown={(e) => handleResizePointerDown(e, logo.id)}
                    />
                    <button
                      type="button"
                      style={{
                        position: "absolute",
                        top: -8,
                        right: -8,
                        width: 18,
                        height: 18,
                        background: "#ef4444",
                        borderRadius: "50%",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        border: "2px solid white",
                        cursor: "pointer",
                      }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        deleteLogo(logo.id);
                      }}
                    >
                      <X style={{ width: 9, height: 9, color: "white" }} />
                    </button>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-[55] flex flex-col select-none"
      style={{ background: "linear-gradient(180deg, #2b2234 0%, #17121e 110px, #040307 180px)" }}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
    >
      {/* Top atmospheric header */}
      <div className="shrink-0 flex items-center justify-between px-4 pt-3.5 pb-3">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="w-9 h-9 rounded-full flex items-center justify-center text-white/75 hover:text-white hover:bg-white/10 transition-colors active:scale-95"
        >
          <X className="h-5 w-5" />
        </button>

        <h1 className="text-[19px] font-medium tracking-tight text-white text-center">
          {title}
        </h1>

        <div className="min-w-9 flex justify-end">
          {headerRight}
        </div>
      </div>

      {/* Rounded-top dark sheet body */}
      <div className="flex-1 min-h-0 flex flex-col rounded-t-[28px] bg-[#040307] overflow-hidden">
        {/* Search pill */}
        <div className="shrink-0 px-4 pt-3.5 pb-2">
          <div className="flex items-center gap-2.5 rounded-full bg-[#181522] border border-white/[0.06] px-4 py-2.5">
            <Search className="h-4 w-4 text-white/55 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setActiveIdx(0);
              }}
              placeholder="Search"
              className="flex-1 min-w-0 bg-transparent text-sm text-white placeholder:text-white/45 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setActiveIdx(0);
                }}
                aria-label="Clear search"
                className="text-white/45 hover:text-white p-0.5"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowInfo((v) => !v)}
              aria-label="Template info"
              className="w-5 h-5 rounded-full bg-white text-[#181522] flex items-center justify-center shrink-0 active:scale-90 transition-transform"
            >
              <Info className="h-3.5 w-3.5" strokeWidth={2.5} />
            </button>
          </div>

          {showInfo && (
            <div className="mt-2 rounded-2xl bg-[#181522] border border-white/10 px-3.5 py-2.5 text-xs text-white/75 flex items-start justify-between gap-3">
              <span>
                Swipe cards to browse styles or tap the center poster to view full size. Use <strong className="text-white">Color</strong>, <strong className="text-white">Background</strong>, and <strong className="text-white">More</strong> above to customize, then save or share below.
              </span>
              <button type="button" onClick={() => setShowInfo(false)} className="text-white/45 hover:text-white shrink-0">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* 3 quick edit pills: Color · Background · More */}
        <div className="shrink-0 flex items-center justify-center gap-2.5 px-4 pb-2">
          <button
            type="button"
            onClick={() => {
              if (activeSheet !== "color") setPendingFilters({ ...filters });
              setActiveSheet(activeSheet === "color" ? null : "color");
            }}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border text-xs font-medium transition-all active:scale-95 ${
              activeSheet === "color" || !isDefaultFilter
                ? "bg-[#2a2138] border-[#c084fc]/50 text-[#e9d5ff]"
                : "bg-[#0e0c14] border-white/15 text-white/85 hover:border-white/30"
            }`}
          >
            <Palette className="h-3.5 w-3.5" />
            <span>Color</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSheet(activeSheet === "background" ? null : "background")}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border text-xs font-medium transition-all active:scale-95 ${
              activeSheet === "background" || customBgImage || hasBgPadding
                ? "bg-[#2a2138] border-[#c084fc]/50 text-[#e9d5ff]"
                : "bg-[#0e0c14] border-white/15 text-white/85 hover:border-white/30"
            }`}
          >
            <ImagePlus className="h-3.5 w-3.5" />
            <span>Background</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSheet(activeSheet === "more" ? null : "more")}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border text-xs font-medium transition-all active:scale-95 ${
              activeSheet === "more"
                ? "bg-[#2a2138] border-[#c084fc]/50 text-[#e9d5ff]"
                : "bg-[#0e0c14] border-white/15 text-white/85 hover:border-white/30"
            }`}
          >
            <Settings className="h-3.5 w-3.5" />
            <span>More</span>
          </button>
        </div>

        {/* Peeking Card Carousel */}
        <ThemeCarousel
          key={`${category}-${trimmedSearch ? "search" : "tab"}`}
          themes={visibleThemes}
          renderCard={renderCarouselCard}
          initialIndex={safeActiveIdx}
          peek
          format={format}
          cardWidth={cardWidth}
          showDots={false}
          onActiveIndexChange={setActiveIdx}
          onActiveCardClick={handleActiveCardTap}
        />

        {/* Selected sponsor logo shape toolbar */}
        {selectedLogo && (
          <div className="shrink-0 px-4 pb-1.5">
            <div className="flex items-center justify-center gap-1.5 bg-[#181522] border border-white/10 rounded-2xl px-3 py-1.5">
              <span className="text-[9px] text-white/45 font-bold tracking-widest mr-1">SHAPE</span>
              {(Object.keys(SHAPE_ICONS) as LogoShape[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setLogoShape(selectedLogo.id, s)}
                  className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs transition-all ${
                    selectedLogo.shape === s
                      ? "bg-purple-500 text-white"
                      : "bg-white/[0.06] text-white/55 hover:bg-white/10"
                  }`}
                >
                  {SHAPE_ICONS[s]}
                </button>
              ))}
              <div className="w-px h-4 bg-white/10 mx-0.5" />
              <button
                type="button"
                onClick={() => deleteLogo(selectedLogo.id)}
                className="w-7 h-7 rounded-lg flex items-center justify-center bg-red-500/15 text-red-400 hover:bg-red-500/25 transition-all"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Mode pill directly below card (e.g. ✓ Overall standings) */}
        <div className="shrink-0 py-2 flex justify-center relative">
          {showModeMenu && modeOptions && onModeChange && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setShowModeMenu(false)} />
              <div
                className="absolute bottom-full mb-1.5 z-30 rounded-2xl overflow-hidden min-w-[175px] shadow-2xl border border-white/10"
                style={{ background: "rgba(22, 18, 32, 0.96)", backdropFilter: "blur(20px)" }}
              >
                {modeOptions.map((opt, idx) => {
                  const selected = opt.key === modeValue;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => {
                        onModeChange(opt.key);
                        setShowModeMenu(false);
                      }}
                      className={`w-full flex items-center justify-between px-4 py-2.5 text-xs font-semibold transition-colors hover:bg-white/10 ${
                        idx < modeOptions.length - 1 ? "border-b border-white/[0.06]" : ""
                      }`}
                      style={{ color: selected ? "#e9d5ff" : "rgba(255,255,255,0.75)" }}
                    >
                      <span>{opt.label}</span>
                      {selected && <Check className="h-3.5 w-3.5 text-[#c084fc]" strokeWidth={2.5} />}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              if (modeOptions && modeOptions.length > 1) {
                setShowModeMenu((v) => !v);
              } else if (onModeToggle) {
                onModeToggle();
              }
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#282132] border border-white/[0.08] text-xs font-medium text-white/90 hover:bg-[#32293f] transition-colors active:scale-95"
          >
            <Check className="h-3.5 w-3.5 text-white/85" strokeWidth={2.2} />
            <span>{modeLabel}</span>
          </button>
        </div>

        {/* Bottom docked bar: Radio tabs + Export pill */}
        <div className="shrink-0 rounded-t-[24px] bg-[#14111b] border-t border-white/[0.06] px-4 pt-3 pb-4">
          {/* Category radio selector */}
          <div className="flex items-center justify-around mb-3">
            {([
              { key: "poster", label: "Poster" },
              { key: "classic", label: "Classic" },
              { key: "custom", label: "Custom" },
            ] as const).map((tab) => {
              const selected = category === tab.key && !trimmedSearch;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => handleCategoryChange(tab.key)}
                  className="flex items-center gap-2 py-1 px-2 text-[13px] font-medium transition-colors"
                  style={{ color: selected ? "#ffffff" : "rgba(255,255,255,0.72)" }}
                >
                  <span
                    className="w-[18px] h-[18px] rounded-full border-2 flex items-center justify-center transition-colors"
                    style={{
                      borderColor: selected ? "#c49bff" : "rgba(255,255,255,0.65)",
                    }}
                  >
                    {selected && (
                      <span className="w-2.5 h-2.5 rounded-full bg-[#c49bff]" />
                    )}
                  </span>
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Primary Save + Share action pills */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleExport(false)}
              className="px-5 py-3 rounded-full bg-[#241d31] hover:bg-[#302641] border border-white/10 text-[#e9d5ff] font-semibold text-sm flex items-center justify-center gap-1.5 transition-all active:scale-[0.98]"
            >
              <Share2 className="h-4 w-4" />
              <span>Share</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExport(true)}
              className="flex-1 py-3 rounded-full bg-[#e9d5ff] hover:bg-[#f3e8ff] text-[#1a1026] font-semibold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
            >
              <Download className="h-4 w-4" />
              <span>Save Image</span>
            </button>
          </div>
        </div>
      </div>

      {/* Hidden file inputs */}
      <input ref={logoInputRef} type="file" accept="image/*" className="hidden" onChange={handleLogoUpload} />
      <input ref={bgImageInputRef} type="file" accept="image/*" className="hidden" onChange={handleBgImageUpload} />

      {/* Backdrop for sheets */}
      {activeSheet && (
        <div
          className="fixed inset-0 z-30 bg-black/50"
          onClick={() => setActiveSheet(null)}
        />
      )}

      {/* Color Adjust Bottom Sheet */}
      {activeSheet === "color" && (
        <div
          className="fixed bottom-0 left-0 right-0 z-40 rounded-t-3xl px-5 py-4 max-h-[68vh] overflow-y-auto"
          style={{
            background: "rgba(20, 17, 29, 0.98)",
            backdropFilter: "blur(24px)",
            borderTop: "1px solid rgba(255,255,255,0.1)",
          }}
        >
          <div className="flex justify-center pb-3">
            <div className="w-10 h-1 bg-white/20 rounded-full" />
          </div>
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-white font-bold text-base">Color Adjust</h3>
            <button
              type="button"
              onClick={() => {
                setFilters({ ...pendingFilters });
                setActiveSheet(null);
              }}
              className="bg-[#e9d5ff] text-[#1a1026] font-bold text-xs px-5 py-2 rounded-full active:scale-95 transition-transform"
            >
              Apply
            </button>
          </div>

          {FILTER_DEFS.map(({ label, key, min, max }) => (
            <div key={key} className="mb-3.5">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-white/85 font-medium text-xs">{label}</span>
                <span className="text-white/40 text-xs font-mono tabular-nums">{pendingFilters[key]}</span>
              </div>
              <input
                type="range"
                min={min}
                max={max}
                value={pendingFilters[key]}
                onChange={(e) => setPendingFilters((p) => ({ ...p, [key]: parseInt(e.target.value, 10) }))}
                className="w-full h-1.5 rounded-full outline-none editor-slider"
                style={{ background: sliderBg(pendingFilters[key], min, max) }}
              />
            </div>
          ))}

          <button
            type="button"
            onClick={() => {
              setPendingFilters({ ...DEFAULT_FILTERS });
              setFilters({ ...DEFAULT_FILTERS });
            }}
            className="w-full mt-1 py-2.5 rounded-xl bg-white/[0.05] border border-white/10 text-white/60 text-xs font-semibold hover:bg-white/[0.08]"
          >
            Reset to Default
          </button>
        </div>
      )}

      {/* Background Bottom Sheet */}
      {activeSheet === "background" && (
        <div
          className="fixed bottom-0 left-0 right-0 z-40 rounded-t-3xl px-5 py-4 max-h-[60vh] overflow-y-auto"
          style={{
            background: "rgba(20, 17, 29, 0.98)",
            backdropFilter: "blur(24px)",
            borderTop: "1px solid rgba(255,255,255,0.1)",
          }}
        >
          <div className="flex justify-center pb-3">
            <div className="w-10 h-1 bg-white/20 rounded-full" />
          </div>
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-white font-bold text-base">Background</h3>
            <button
              type="button"
              onClick={() => setActiveSheet(null)}
              className="text-white/60 hover:text-white text-xs font-semibold px-3 py-1.5 rounded-full bg-white/10"
            >
              Done
            </button>
          </div>

          <p className="text-white/45 text-[10px] font-bold uppercase tracking-widest mb-2">Frame Color</p>
          <div className="flex flex-wrap gap-2 mb-4">
            {BG_PRESETS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setBgColor(c)}
                className={`w-8 h-8 rounded-xl transition-all ${
                  bgColor === c ? "ring-2 ring-[#c49bff] ring-offset-2 ring-offset-[#14111d] scale-105" : "border border-white/15"
                }`}
                style={{
                  background:
                    c === "transparent"
                      ? "repeating-conic-gradient(#555 0% 25%, #333 0% 50%) 50% / 10px 10px"
                      : c,
                }}
              />
            ))}
            <label className="w-8 h-8 rounded-xl border border-white/15 overflow-hidden relative cursor-pointer">
              <input
                type="color"
                value={bgColor === "transparent" ? "#061b3a" : bgColor}
                onChange={(e) => setBgColor(e.target.value)}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              />
              <div
                className="w-full h-full flex items-center justify-center"
                style={{ background: "conic-gradient(from 0deg, #ef4444, #eab308, #22c55e, #06b6d4, #3b82f6, #a855f7, #ef4444)" }}
              >
                <Plus className="h-3.5 w-3.5 text-white drop-shadow" />
              </div>
            </label>
          </div>

          <p className="text-white/45 text-[10px] font-bold uppercase tracking-widest mb-2">Card Background Image</p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => bgImageInputRef.current?.click()}
              className="flex items-center gap-2 bg-white/[0.06] border border-white/10 rounded-xl px-4 py-2.5 text-xs font-semibold text-white/85 hover:bg-white/10"
            >
              <ImagePlus className="h-4 w-4" />
              Upload Image
            </button>
            {customBgImage && (
              <button
                type="button"
                onClick={() => setCustomBgImage(null)}
                className="flex items-center gap-1.5 bg-red-500/15 border border-red-500/25 rounded-xl px-3 py-2.5 text-xs font-semibold text-red-300"
              >
                <X className="h-3.5 w-3.5" />
                Remove
              </button>
            )}
          </div>
        </div>
      )}

      {/* More Settings Bottom Sheet */}
      {activeSheet === "more" && (
        <div
          className="fixed bottom-0 left-0 right-0 z-40 rounded-t-3xl px-5 py-4 max-h-[75vh] overflow-y-auto space-y-4"
          style={{
            background: "rgba(20, 17, 29, 0.98)",
            backdropFilter: "blur(24px)",
            borderTop: "1px solid rgba(255,255,255,0.1)",
          }}
        >
          <div className="flex justify-center">
            <div className="w-10 h-1 bg-white/20 rounded-full" />
          </div>
          <div className="flex items-center justify-between">
            <h3 className="text-white font-bold text-base">More Options</h3>
            <button
              type="button"
              onClick={() => setActiveSheet(null)}
              className="text-white/75 hover:text-white text-xs font-semibold px-3.5 py-1.5 rounded-full bg-white/10"
            >
              Done
            </button>
          </div>

          {/* Aspect ratio + Team name mode + Logos */}
          <div className="space-y-2.5">
            <div>
              <p className="text-white/45 text-[10px] font-bold uppercase tracking-widest mb-1.5">Card Size</p>
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-white/[0.05]">
                {([
                  { key: "poster", label: "4:5 Poster" },
                  { key: "landscape", label: "16:9 Wide" },
                  { key: "square", label: "1:1 Square" },
                ] as const).map((f) => {
                  const active = format === f.key;
                  return (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => onFormatChange(f.key)}
                      className={`py-2 rounded-lg text-xs font-semibold transition-all ${
                        active ? "bg-[#e9d5ff] text-[#1a1026]" : "text-white/70 hover:text-white"
                      }`}
                    >
                      {f.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onToggleLogos}
                className={`flex items-center justify-between px-3 py-2.5 rounded-xl border text-xs font-semibold transition-colors ${
                  showLogos
                    ? "bg-[#2a2138] border-[#c084fc]/45 text-[#e9d5ff]"
                    : "bg-white/[0.04] border-white/10 text-white/70"
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <ImageIcon className="h-3.5 w-3.5" />
                  Team Logos
                </span>
                {showLogos && <Check className="h-3.5 w-3.5" />}
              </button>

              <button
                type="button"
                onClick={() => onNameModeChange(nameMode === "full" ? "tag" : "full")}
                className="flex items-center justify-between px-3 py-2.5 rounded-xl border bg-white/[0.04] border-white/10 text-xs font-semibold text-white/85"
              >
                <span className="flex items-center gap-1.5">
                  {nameMode === "tag" ? <Tag className="h-3.5 w-3.5" /> : <Type className="h-3.5 w-3.5" />}
                  Names: {nameMode === "tag" ? "Tag" : "Full"}
                </span>
              </button>
            </div>
          </div>

          {/* Slot / Modal specific extras */}
          {moreExtras && (
            <div className="space-y-2 pt-2 border-t border-white/10">
              {moreExtras}
            </div>
          )}

          {/* Poster text fields */}
          <div className="space-y-2 pt-2 border-t border-white/10">
            <p className="text-white/45 text-[10px] font-bold uppercase tracking-widest">Poster Labels</p>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] text-white/50 mb-1">Week / Day</label>
                <input
                  type="text"
                  value={posterMeta.weekDay}
                  onChange={(e) => onPosterMetaChange({ ...posterMeta, weekDay: e.target.value })}
                  placeholder="Week 01 Day 01"
                  className="w-full rounded-xl bg-white/[0.05] border border-white/10 px-3 py-2 text-xs text-white placeholder:text-white/30 focus:outline-none focus:border-[#c084fc]/50"
                />
              </div>
              <div>
                <label className="block text-[10px] text-white/50 mb-1">Organiser Name</label>
                <input
                  type="text"
                  value={posterMeta.organiser}
                  onChange={(e) => onPosterMetaChange({ ...posterMeta, organiser: e.target.value })}
                  placeholder="Organiser Name"
                  className="w-full rounded-xl bg-white/[0.05] border border-white/10 px-3 py-2 text-xs text-white placeholder:text-white/30 focus:outline-none focus:border-[#c084fc]/50"
                />
              </div>
            </div>
            <div>
              <label className="block text-[10px] text-white/50 mb-1">Bottom Badge (leave blank to hide)</label>
              <input
                type="text"
                value={posterMeta.gameLabel}
                onChange={(e) => onPosterMetaChange({ ...posterMeta, gameLabel: e.target.value })}
                placeholder="BATTLEGROUNDS MOBILE INDIA"
                className="w-full rounded-xl bg-white/[0.05] border border-white/10 px-3 py-2 text-xs text-white placeholder:text-white/30 focus:outline-none focus:border-[#c084fc]/50"
              />
            </div>
          </div>

          {/* Add sponsor / custom overlay logo */}
          <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => logoInputRef.current?.click()}
              className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-[#2a2138] border border-[#c084fc]/35 text-[#e9d5ff] py-2.5 text-xs font-semibold hover:bg-[#352a47]"
            >
              <ImagePlus className="h-4 w-4" />
              Add Sponsor Logo
            </button>
            {logos.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setLogos([]);
                  setSelectedLogoId(null);
                }}
                className="px-3 py-2.5 rounded-xl bg-red-500/15 border border-red-500/25 text-red-300 text-xs font-semibold"
              >
                Clear ({logos.length})
              </button>
            )}
          </div>
        </div>
      )}

      {/* Full-screen poster preview lightbox */}
      {isPreviewOpen && visibleThemes[safeActiveIdx] && (() => {
        const previewTheme = visibleThemes[safeActiveIdx];
        const effectiveTheme = customBgImage ? { ...previewTheme, bgImage: customBgImage } : previewTheme;
        const fallbackBaseW = format === "poster" ? 300 : format === "square" ? 320 : 370;
        const baseW = captureRef.current?.offsetWidth || fallbackBaseW;
        const targetDisplayW = previewViewportW > 0
          ? Math.min(520, Math.max(240, previewViewportW - (previewViewportW < 640 ? 20 : 64)))
          : Math.min(440, Math.round(baseW * 1.35));
        const lightboxScale = targetDisplayW / baseW;
        const scaledH = previewCardH > 0 ? Math.round(previewCardH * lightboxScale) : undefined;

        return (
          <div
            className="fixed inset-0 z-[70] flex flex-col bg-black/95 backdrop-blur-md"
            role="dialog"
            aria-modal="true"
            aria-label={`${previewTheme.name} full preview`}
          >
            {/* Top header bar */}
            <div className="shrink-0 flex items-center justify-between px-4 py-3 border-b border-white/10">
              <div className="min-w-0 flex items-center gap-2">
                <span className="text-sm font-bold text-white truncate">{previewTheme.name}</span>
                {visibleThemes.length > 1 && (
                  <span className="text-[11px] font-semibold text-white/50 tabular-nums shrink-0">
                    {safeActiveIdx + 1} / {visibleThemes.length}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setIsPreviewOpen(false)}
                aria-label="Close preview"
                className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors active:scale-95"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Scrollable enlarged poster */}
            <div className="relative flex-1 min-h-0 flex flex-col">
              <div
                ref={previewScrollRef}
                className="flex-1 min-h-0 overflow-y-auto px-2.5 py-4 flex justify-center"
                onClick={(e) => {
                  if (e.target === e.currentTarget) setIsPreviewOpen(false);
                }}
              >
                <div
                  style={{
                    margin: "auto",
                    width: `${Math.round(targetDisplayW)}px`,
                    height: scaledH ? `${scaledH}px` : undefined,
                    flexShrink: 0,
                  }}
                >
                  <div
                    ref={previewCardRef}
                    style={{
                      width: `${baseW}px`,
                      transform: `scale(${lightboxScale})`,
                      transformOrigin: "top left",
                      borderRadius: hasBgPadding ? "12px" : "16px",
                      overflow: "hidden",
                      background: bgColor === "transparent" ? "transparent" : bgColor,
                      padding: hasBgPadding ? "12px" : "0px",
                      boxShadow: "0 24px 60px rgba(0,0,0,0.75)",
                    }}
                  >
                    <div
                      style={{
                        position: "relative",
                        borderRadius: hasBgPadding ? "10px" : undefined,
                        overflow: "hidden",
                      }}
                    >
                      <div style={{ filter: filterString }}>
                        {renderCard(effectiveTheme, { isActive: true, cardWidth: `${baseW}px` })}
                      </div>
                      {logos.map((logo) => {
                        const cp = SHAPE_CLIP[logo.shape];
                        return (
                          <div
                            key={logo.id}
                            style={{
                              position: "absolute",
                              left: logo.x,
                              top: logo.y,
                              width: logo.width,
                              height: logo.height,
                              zIndex: 20,
                              pointerEvents: "none",
                            }}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={logo.src}
                              alt=""
                              crossOrigin={isRemoteImageUrl(logo.src) ? "anonymous" : undefined}
                              draggable={false}
                              style={{
                                width: "100%",
                                height: "100%",
                                objectFit: "cover",
                                clipPath: cp,
                                WebkitClipPath: cp,
                              }}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {/* Bottom fade + scroll hint when poster extends below fold */}
              <div
                aria-hidden={!canScrollMore}
                className={`pointer-events-none absolute inset-x-0 bottom-0 h-24 flex items-end justify-center pb-3 transition-opacity duration-200 ${
                  canScrollMore ? "opacity-100" : "opacity-0"
                }`}
                style={{
                  background:
                    "linear-gradient(180deg, rgba(4,3,7,0) 0%, rgba(4,3,7,0.68) 48%, rgba(4,3,7,0.96) 100%)",
                }}
              >
                <div className="inline-flex items-center gap-1.5 rounded-full bg-black/75 border border-white/15 px-3.5 py-1.5 text-[11px] font-medium text-white/90 shadow-lg backdrop-blur-md">
                  <ChevronDown className="h-3.5 w-3.5 text-[#c49bff] animate-bounce" />
                  <span>Scroll to see more</span>
                </div>
              </div>
            </div>

            {/* Bottom bar: Prev/Next + Share / Save */}
            <div className="shrink-0 border-t border-white/10 bg-[#0d0b14]/95 px-4 py-3 flex items-center gap-2">
              {visibleThemes.length > 1 && (
                <div className="flex items-center gap-1.5 mr-1">
                  <button
                    type="button"
                    disabled={safeActiveIdx <= 0}
                    onClick={() => setActiveIdx((i) => Math.max(0, i - 1))}
                    aria-label="Previous poster"
                    className="w-10 h-10 rounded-full bg-white/[0.07] border border-white/10 text-white disabled:opacity-30 flex items-center justify-center hover:bg-white/15 active:scale-95 transition-all"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={safeActiveIdx >= visibleThemes.length - 1}
                    onClick={() => setActiveIdx((i) => Math.min(visibleThemes.length - 1, i + 1))}
                    aria-label="Next poster"
                    className="w-10 h-10 rounded-full bg-white/[0.07] border border-white/10 text-white disabled:opacity-30 flex items-center justify-center hover:bg-white/15 active:scale-95 transition-all"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => void handleExport(false)}
                className="px-4 py-2.5 rounded-full bg-[#241d31] hover:bg-[#302641] border border-white/10 text-[#e9d5ff] font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-all active:scale-[0.98]"
              >
                <Share2 className="h-4 w-4" />
                <span>Share</span>
              </button>
              <button
                type="button"
                onClick={() => void handleExport(true)}
                className="flex-1 py-2.5 rounded-full bg-[#e9d5ff] hover:bg-[#f3e8ff] text-[#1a1026] font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
              >
                <Download className="h-4 w-4" />
                <span>Save Image</span>
              </button>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
