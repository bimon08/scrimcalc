"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Tag, Image as ImageIcon } from "lucide-react";
import { TeamNameMode } from "@/lib/registrationValidation";
import {
  handleTeamLogoImgError,
  isRemoteImageUrl,
  mipmapDownscaleImageElement,
  resolveTeamLogo,
  shouldUseCoverForAspect,
} from "@/lib/teamLogo";

const SHOW_LOGOS_STORAGE_KEY = "scrimcalc:show-logos";

export function useShowTeamLogosPreference(): [boolean, () => void] {
  const [showLogos, setShowLogos] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    try {
      const saved = localStorage.getItem(SHOW_LOGOS_STORAGE_KEY);
      return saved === null ? true : saved !== "0";
    } catch {
      return true;
    }
  });

  const toggleShowLogos = useCallback(() => {
    setShowLogos((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SHOW_LOGOS_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  }, []);

  return [showLogos, toggleShowLogos];
}

export function LogoTogglePill({
  showLogos,
  onToggle,
}: {
  showLogos: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={showLogos}
      title={showLogos ? "Hide team logos" : "Show team logos"}
      className={`flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-[11px] font-semibold border transition-all active:scale-95 ${
        showLogos
          ? "bg-amber-500/15 border-amber-500/40 text-amber-300"
          : "bg-white/5 border-white/10 text-white/45 hover:text-white/75"
      }`}
    >
      <ImageIcon className="h-3.5 w-3.5 shrink-0" />
      <span>Logos</span>
    </button>
  );
}

const TEAM_NAME_MODE_STORAGE_KEY = "scrimcalc:team-name-mode";

export function useTeamNameModePreference(): [TeamNameMode, (mode: TeamNameMode) => void] {
  const [mode, setMode] = useState<TeamNameMode>(() => {
    if (typeof window === "undefined") return "full";
    try {
      return localStorage.getItem(TEAM_NAME_MODE_STORAGE_KEY) === "tag" ? "tag" : "full";
    } catch {
      return "full";
    }
  });

  const updateMode = useCallback((next: TeamNameMode) => {
    setMode(next);
    try {
      localStorage.setItem(TEAM_NAME_MODE_STORAGE_KEY, next);
    } catch {
      // ignore storage quota errors
    }
  }, []);

  return [mode, updateMode];
}

export function NameModeTogglePill({
  nameMode,
  onChange,
}: {
  nameMode: TeamNameMode;
  onChange: (mode: TeamNameMode) => void;
}) {
  const isTag = nameMode === "tag";
  return (
    <button
      type="button"
      onClick={() => onChange(isTag ? "full" : "tag")}
      aria-pressed={isTag}
      title={isTag ? "Showing Team Tag — tap for Full Name" : "Showing Full Name — tap for Team Tag"}
      className={`flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-[11px] font-semibold border transition-all active:scale-95 ${
        isTag
          ? "bg-amber-500/15 border-amber-500/40 text-amber-300"
          : "bg-white/5 border-white/10 text-white/45 hover:text-white/75"
      }`}
    >
      <Tag className="h-3.5 w-3.5 shrink-0" />
      <span>{isTag ? "Tag" : "Full"}</span>
    </button>
  );
}

export function TeamLogoImg({
  logo,
  fontSize,
  sizePx,
}: {
  logo?: string | null;
  fontSize: string;
  sizePx?: number;
}) {
  const src = resolveTeamLogo(logo);
  const px = sizePx ?? Math.min(14, Math.max(6.8, Number((parseFloat(fontSize) * 1.25).toFixed(1))));
  const [useCover, setUseCover] = useState(false);
  const [mipSrc, setMipSrc] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);

  const syncLoadedLogo = useCallback(
    (img: HTMLImageElement) => {
      const { naturalWidth, naturalHeight } = img;
      if (!naturalWidth || !naturalHeight) return;
      const next = shouldUseCoverForAspect(naturalWidth, naturalHeight);
      setUseCover((prev) => (prev === next ? prev : next));
      const clean = mipmapDownscaleImageElement(img, src, 96);
      if (clean) {
        setMipSrc((prev) => (prev === clean ? prev : clean));
      }
    },
    [src],
  );

  useEffect(() => {
    setMipSrc(null);
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
      syncLoadedLogo(img);
    } else {
      setUseCover(false);
    }
  }, [src, syncLoadedLogo]);

  const effectiveSrc = mipSrc ?? src;

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={imgRef}
      src={effectiveSrc}
      alt=""
      data-team-logo="1"
      crossOrigin={!mipSrc && isRemoteImageUrl(src) ? "anonymous" : undefined}
      onLoad={(e) => {
        if (mipSrc) return;
        syncLoadedLogo(e.currentTarget);
      }}
      onError={(e) => {
        setUseCover(false);
        setMipSrc(null);
        handleTeamLogoImgError(e);
      }}
      style={{
        display: "block",
        width: `${px}px`,
        height: `${px}px`,
        borderRadius: useCover ? "3px" : "2px",
        objectFit: useCover ? "cover" : "contain",
        objectPosition: "center",
        flexShrink: 0,
      }}
    />
  );
}
