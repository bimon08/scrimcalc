"use client";
import { useState, useRef, useEffect } from "react";
import { Share2, Download, Tag, Type, Pencil } from "lucide-react";
import { TeamNameMode } from "@/lib/registrationValidation";

type Format = "square" | "landscape";

interface Props {
  onShare: () => void;
  onDownload: () => void;
  onEdit?: () => void;
  disabled?: boolean;
  format?: Format;
  onFormatChange?: (f: Format) => void;
  nameMode?: TeamNameMode;
  onNameModeChange?: (m: TeamNameMode) => void;
  children?: React.ReactNode;
}

const NAME_MODES: { key: TeamNameMode; label: string; icon: React.ReactNode }[] = [
  { key: "full", label: "Full", icon: <Type className="h-3 w-3 shrink-0" /> },
  { key: "tag", label: "Tag", icon: <Tag className="h-3 w-3 shrink-0" /> },
];

const FORMATS: { key: Format; label: string; icon: React.ReactNode }[] = [
  {
    key: "landscape",
    label: "16:9",
    icon: (
      <svg width="14" height="10" viewBox="0 0 14 10" fill="none">
        <rect x="1" y="1" width="12" height="8" rx="1.5" stroke="currentColor" strokeWidth="1.5"/>
      </svg>
    ),
  },
  {
    key: "square",
    label: "1:1",
    icon: (
      <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
        <rect x="1" y="1" width="9" height="9" rx="1.5" stroke="currentColor" strokeWidth="1.5"/>
      </svg>
    ),
  },
];

export default function ExportPopover({ onShare, onDownload, onEdit, disabled, format, onFormatChange, nameMode, onNameModeChange, children }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    document.addEventListener("touchstart", handler);
    return () => { document.removeEventListener("mousedown", handler); document.removeEventListener("touchstart", handler); };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      {/* Trigger — same glass pill as SlotsModal three-dot */}
      <button
        onClick={() => setOpen(!open)}
        disabled={disabled}
        className="p-2 rounded-xl bg-black/60 backdrop-blur border border-white/20 text-white/70 hover:text-white transition-all disabled:opacity-50"
      >
        <svg width="16" height="4" viewBox="0 0 16 4" fill="currentColor">
          <circle cx="2" cy="2" r="1.5"/><circle cx="8" cy="2" r="1.5"/><circle cx="14" cy="2" r="1.5"/>
        </svg>
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-10 z-20 w-44 rounded-2xl overflow-hidden shadow-2xl p-1.5 space-y-1.5"
            style={{ background: "rgba(0,0,0,0.86)", border: "1px solid rgba(255,255,255,0.14)", backdropFilter: "blur(20px)" }}>

            {/* Format selector — 16:9 | 1:1 with aspect ratio boxes on 1 row */}
            {format && onFormatChange && (
              <div className="grid grid-cols-2 gap-1 p-0.5 rounded-xl bg-white/[0.05]">
                {FORMATS.map((f) => {
                  const active = format === f.key;
                  return (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => onFormatChange(f.key)}
                      aria-pressed={active}
                      className="flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] font-bold transition-all active:scale-95"
                      style={{
                        background: active ? "rgba(245,158,11,0.18)" : "transparent",
                        color: active ? "#f59e0b" : "rgba(255,255,255,0.65)",
                      }}
                    >
                      {f.icon}
                      <span>{f.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Team Name display selector — Full | Tag on 1 row */}
            {nameMode && onNameModeChange && (
              <div className="grid grid-cols-2 gap-1 p-0.5 rounded-xl bg-white/[0.05]">
                {NAME_MODES.map((m) => {
                  const active = nameMode === m.key;
                  return (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => onNameModeChange(m.key)}
                      aria-pressed={active}
                      className="flex items-center justify-center gap-1 py-1.5 rounded-lg text-[11px] font-bold transition-all active:scale-95"
                      style={{
                        background: active ? "rgba(245,158,11,0.18)" : "transparent",
                        color: active ? "#f59e0b" : "rgba(255,255,255,0.65)",
                      }}
                    >
                      {m.icon}
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Custom actions (e.g. Logos / Roster, Start slot) */}
            {children}

            {/* Actions: Edit (optional) + Share | Save */}
            <div className="pt-1 border-t border-white/10 space-y-1">
              {onEdit && (
                <button
                  type="button"
                  onClick={() => { onEdit(); setOpen(false); }}
                  className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-semibold text-purple-300 bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/25 transition-colors active:scale-95"
                >
                  <Pencil className="h-3.5 w-3.5" /> Edit
                </button>
              )}
              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => { onShare(); setOpen(false); }}
                  className="flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-semibold text-white bg-white/[0.06] hover:bg-white/15 transition-colors active:scale-95"
                >
                  <Share2 className="h-3.5 w-3.5" /> Share
                </button>
                <button
                  type="button"
                  onClick={() => { onDownload(); setOpen(false); }}
                  className="flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-semibold text-white bg-white/[0.06] hover:bg-white/15 transition-colors active:scale-95"
                >
                  <Download className="h-3.5 w-3.5" /> Save
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
