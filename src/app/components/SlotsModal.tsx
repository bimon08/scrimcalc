"use client";
import { useState } from "react";
import { Check, Users } from "lucide-react";
import { Tournament } from "@/lib/types";
import { resolveTeamDisplayLabel } from "@/lib/registrationValidation";
import standingsThemes from "@/lib/standingsThemes";
import GroupFilterDropdown from "./GroupFilterDropdown";
import PosterModalShell, { PosterFormat, usePosterMetaPreference } from "./PosterModalShell";
import { TeamLogoImg, useShowTeamLogosPreference, useTeamNameModePreference } from "./TeamLogoImg";
import { CardBgImage } from "./CardBgImage";

const APP_NAME = "ScrimCalc";
type Theme = typeof standingsThemes[0];

interface Props {
  tournament: Tournament;
  groupFilter: string;
  setGroupFilter: (v: string) => void;
  onClose: () => void;
}

export default function SlotsModal({ tournament, groupFilter, setGroupFilter, onClose }: Props) {
  const [format, setFormat]             = useState<PosterFormat>("poster");
  const [startSlotStr, setStartSlotStr] = useState("3");
  const [showRoster, setShowRoster]     = useState(false);
  const [showLogos, toggleShowLogos]    = useShowTeamLogosPreference();
  const [nameMode, setNameMode]         = useTeamNameModePreference();
  const [posterMeta, setPosterMeta]     = usePosterMetaPreference();

  const getSlotTeamLabel = (row: (typeof tournament.teams)[number]) =>
    resolveTeamDisplayLabel(row, row.name, nameMode);

  const startSlot = Math.max(1, parseInt(startSlotStr) || 1);

  // ── Slot data ────────────────────────────────────────────────────────────

  const slotAssignments = tournament.teams
    .filter(t => !t.out && (!tournament.splitEnabled || groupFilter === "all" || t.group === groupFilter))
    .map((t, i) => ({ ...t, slot: startSlot + i }));

  const maxPlayers = Math.min(
    Math.max(...slotAssignments.map(s => (s.players ?? []).length), 0),
    6
  );
  const totalPlayers = slotAssignments.reduce((s, t) => s + (t.players ?? []).length, 0);

  // ── Landscape Content ───────────────────────────────────────────────────

  const renderSlotsLandscape = (t: Theme) => {
    if (slotAssignments.length === 0) {
      return (
        <div className="flex flex-col items-center justify-center py-6 gap-2 h-full">
          <span style={{ fontSize: "28px" }}>🎯</span>
          <p style={{ color: t.cellText, fontWeight: 700, fontSize: "12px" }}>No teams registered</p>
        </div>
      );
    }

    const total = slotAssignments.length;
    // When roster is off: 3 columns if total > 16, otherwise 2 columns
    const numCols = showRoster ? 1 : total > 16 ? 3 : 2;
    const perCol = Math.ceil(total / numCols);
    const cols: typeof slotAssignments[] = [];
    for (let c = 0; c < numCols; c++) {
      const s = slotAssignments.slice(c * perCol, (c + 1) * perCol);
      if (s.length > 0) cols.push(s);
    }

    const ac = t.accentColor;
    const isMinimal = t.layout === "minimal";
    const isBold = t.layout === "bold";

    // Proportional typography based on row count
    const fs = perCol > 14 ? "4.5px" : perCol > 11 ? "5.2px" : perCol > 8 ? "6.2px" : perCol > 5 ? "7.5px" : "8.5px";
    const slotFs = perCol > 14 ? "4px" : perCol > 11 ? "4.8px" : perCol > 8 ? "5.5px" : perCol > 5 ? "6.5px" : "7.5px";
    const slotW = perCol > 14 ? "12px" : perCol > 11 ? "13px" : perCol > 8 ? "15px" : "18px";
    const headerPad = perCol > 10 ? "1px 2px" : "1.5px 3px";
    const headerFs = perCol > 11 ? "4.5px" : perCol > 8 ? "5px" : "5.5px";
    const hTextColor = isMinimal ? t.legendText : t.headerText;

    if (showRoster) {
      const rFs = perCol > 14 ? "4.5px" : perCol > 10 ? "5px" : perCol > 7 ? "5.5px" : "6.5px";
      return (
        <div className="h-full overflow-hidden flex flex-col rounded-md" style={{ backgroundColor: isMinimal ? "transparent" : t.tableBg, border: isMinimal ? "none" : `1px solid ${t.tableBorder}` }}>
          <div style={{ flexShrink: 0, backgroundColor: isMinimal ? "transparent" : t.headerBg, borderBottom: `1px solid ${t.headerBorder}`, padding: headerPad, display: "flex", alignItems: "center" }}>
            <span style={{ width: slotW, fontSize: headerFs, fontWeight: 800, textAlign: "center", color: hTextColor }}>#</span>
            <span style={{ width: "68px", fontSize: headerFs, fontWeight: 800, textTransform: "uppercase", color: hTextColor, paddingLeft: "3px" }}>Team</span>
            {Array.from({ length: maxPlayers }, (_, i) => (
              <span key={i} style={{ flex: 1, fontSize: headerFs, fontWeight: 800, textAlign: "center", textTransform: "uppercase", color: hTextColor }}>P{i + 1}</span>
            ))}
          </div>
          <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
            {slotAssignments.map((row, idx) => {
              const players = (row.players ?? []).slice(0, maxPlayers);
              const padded = [...players, ...Array(maxPlayers - players.length).fill("")];
              return (
                <div key={row.id} style={{ flex: 1, display: "flex", alignItems: "center", padding: "0 2px", borderBottom: idx < slotAssignments.length - 1 ? `1px solid ${t.rowBorder}` : "none", background: idx % 2 === 0 ? t.rowEven : t.rowOdd, minHeight: 0 }}>
                  <span style={{ width: slotW, textAlign: "center", color: ac, fontSize: slotFs, fontWeight: 900, fontFamily: "monospace" }}>{row.slot}</span>
                  <span style={{ width: "68px", color: t.cellText, fontSize: rFs, fontWeight: 700, paddingLeft: "3px", display: "flex", alignItems: "center", gap: "3px", minWidth: 0 }}>
                    {showLogos && <TeamLogoImg logo={row.logo} fontSize={rFs} />}
                    <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{getSlotTeamLabel(row)}</span>
                  </span>
                  {padded.map((p, pi) => (
                    <span key={pi} style={{ flex: 1, textAlign: "center", color: p ? t.cellText : "rgba(255,255,255,0.2)", fontSize: rFs, whiteSpace: "nowrap", overflow: "hidden" }}>{p || "—"}</span>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    return (
      <div style={{ display: "flex", gap: "4px", height: "100%" }}>
        {cols.map((col, ci) => (
          <div key={ci} style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column", borderRadius: "5px", backgroundColor: isMinimal ? "transparent" : t.tableBg, border: isMinimal ? "none" : isBold ? `1.5px solid ${ac}40` : `1px solid ${t.tableBorder}` }}>
            <div style={{ flexShrink: 0, backgroundColor: isMinimal ? "transparent" : t.headerBg, borderBottom: `1px solid ${t.headerBorder}`, padding: headerPad, display: "flex", alignItems: "center" }}>
              <span style={{ width: slotW, fontSize: headerFs, fontWeight: 800, textAlign: "center", color: hTextColor }}>SLOT</span>
              <span style={{ flex: 1, fontSize: headerFs, fontWeight: 800, textTransform: "uppercase", color: hTextColor, paddingLeft: "4px" }}>TEAM</span>
            </div>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
              {col.map((row, idx) => (
                <div key={row.id} style={{ flex: 1, display: "flex", alignItems: "center", padding: "0 3px", borderBottom: idx < col.length - 1 ? `1px solid ${t.rowBorder}` : "none", background: idx % 2 === 0 ? t.rowEven : t.rowOdd, minHeight: 0 }}>
                  <span
                    className="inline-flex items-center justify-center font-black"
                    style={{
                      minWidth: slotW,
                      padding: "1px 2px",
                      height: "auto",
                      lineHeight: 1,
                      fontSize: slotFs,
                      background: `${ac}22`,
                      border: `1px solid ${ac}44`,
                      color: ac,
                      borderRadius: "2.5px",
                      flexShrink: 0,
                      fontFamily: "monospace"
                    }}
                  >
                    {row.slot}
                  </span>
                  <span style={{ flex: 1, minWidth: 0, color: t.cellText, fontSize: fs, fontWeight: 700, paddingLeft: "4px", display: "flex", alignItems: "center", gap: "3px" }}>
                    {showLogos && <TeamLogoImg logo={row.logo} fontSize={fs} />}
                    <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{getSlotTeamLabel(row)}</span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  };

  // ── Square Content ─────────────────────────────────────────────────────

  const renderSlotsSquare = (t: Theme) => {
    if (slotAssignments.length === 0) {
      return (
        <div className="flex flex-col items-center justify-center py-10 gap-2 h-full">
          <span style={{ fontSize: "36px" }}>🎯</span>
          <p style={{ color: t.cellText, fontWeight: 700, fontSize: "14px" }}>No teams registered</p>
        </div>
      );
    }

    const total = slotAssignments.length;
    const numCols = total > 10 ? 2 : 1;
    const perCol = Math.ceil(total / numCols);
    const cols: typeof slotAssignments[] = [];
    for (let c = 0; c < numCols; c++) {
      const s = slotAssignments.slice(c * perCol, (c + 1) * perCol);
      if (s.length > 0) cols.push(s);
    }

    const ac = t.accentColor;
    const isMinimal = t.layout === "minimal";
    const isBold = t.layout === "bold";

    // Dynamic sizing for Square
    const fs = numCols === 1
      ? (perCol > 8 ? "10px" : "12px")
      : (perCol > 14 ? "6.5px" : perCol > 11 ? "7.5px" : perCol > 8 ? "8.5px" : "9.5px");
    const slotFs = numCols === 1
      ? (perCol > 8 ? "9px" : "11px")
      : (perCol > 14 ? "6px" : perCol > 11 ? "7px" : perCol > 8 ? "8px" : "9px");
    const slotW = numCols === 1
      ? (perCol > 8 ? "20px" : "24px")
      : (perCol > 14 ? "13px" : perCol > 11 ? "15px" : "18px");
    const headerPad = numCols === 1 ? "3px 6px" : "2px 4px";
    const headerFs = numCols === 1 ? "8px" : "6.5px";
    const hTextColor = isMinimal ? t.legendText : t.headerText;

    return (
      <div style={{ display: "flex", gap: "5px", height: "100%" }}>
        {cols.map((col, ci) => (
          <div key={ci} style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column", borderRadius: "8px", backgroundColor: isMinimal ? "transparent" : t.tableBg, border: isMinimal ? "none" : isBold ? `2px solid ${ac}40` : `1px solid ${t.tableBorder}` }}>
            <div style={{ flexShrink: 0, backgroundColor: isMinimal ? "transparent" : t.headerBg, borderBottom: `1px solid ${t.headerBorder}`, padding: headerPad, display: "flex", alignItems: "center" }}>
              <span style={{ width: slotW, fontSize: headerFs, fontWeight: 800, textAlign: "center", color: hTextColor }}>SLOT</span>
              <span style={{ flex: 1, fontSize: headerFs, fontWeight: 800, textTransform: "uppercase", color: hTextColor, paddingLeft: "5px" }}>TEAM</span>
            </div>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
              {col.map((row, idx) => (
                <div key={row.id} style={{ flex: 1, display: "flex", alignItems: "center", padding: "0 4px", borderBottom: idx < col.length - 1 ? `1px solid ${t.rowBorder}` : "none", background: idx % 2 === 0 ? t.rowEven : t.rowOdd, minHeight: 0 }}>
                  <span
                    className="inline-flex items-center justify-center font-black"
                    style={{
                      minWidth: slotW,
                      padding: "1px 2px",
                      height: "auto",
                      lineHeight: 1,
                      fontSize: slotFs,
                      background: `${ac}25`,
                      border: `1px solid ${ac}50`,
                      color: ac,
                      borderRadius: "3px",
                      flexShrink: 0,
                      fontFamily: "monospace"
                    }}
                  >
                    {row.slot}
                  </span>
                  <span style={{ flex: 1, minWidth: 0, color: t.cellText, fontSize: fs, fontWeight: 700, paddingLeft: "5px", display: "flex", alignItems: "center", gap: "3px" }}>
                    {showLogos && <TeamLogoImg logo={row.logo} fontSize={fs} />}
                    <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{getSlotTeamLabel(row)}</span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  };

  // ── Footer ──────────────────────────────────────────────────────────────

  const renderFooter = (t: Theme) => {
    const isLandscape = format === "landscape";
    const fs = isLandscape ? "6px" : "7px";
    const appFs = isLandscape ? "6px" : "8px";
    const mt = isLandscape ? "mt-0.5" : "mt-1";
    if (t.layout === "banner") {
      return (
        <div className={`${mt} flex items-center ${showRoster ? "justify-between" : "justify-end"}`}>
          {showRoster && <span style={{ fontSize: fs, fontWeight: 600, color: t.badgeText }}>Total Players: {totalPlayers}</span>}
          <span style={{ fontSize: fs, fontWeight: 700, letterSpacing: "0.1em", color: t.footerText, opacity: 0.5 }}>By {APP_NAME}</span>
        </div>
      );
    }
    if (t.layout === "minimal") {
      return (
        <div className={`${mt} pt-0.5 flex items-center ${showRoster ? "justify-between" : "justify-center"}`} style={{ borderTop: `1px solid ${t.rowBorder}20` }}>
          {showRoster && <span style={{ fontSize: fs, fontWeight: 600, color: t.badgeText }}>Total Players: {totalPlayers}</span>}
          <span style={{ fontSize: fs, fontWeight: 500, color: t.footerText, opacity: 0.4 }}>{APP_NAME}</span>
        </div>
      );
    }
    return (
      <div className={`${mt} flex items-center ${showRoster ? "justify-between px-0.5" : "justify-center"}`}>
        {showRoster && <span style={{ fontSize: fs, fontWeight: 600, color: t.badgeText }}>Total Players: {totalPlayers}</span>}
        <div className="flex items-center gap-1">
          <div className="h-px w-4" style={{ background: `linear-gradient(to right,transparent,${t.footerAccent})` }} />
          <span style={{ fontSize: appFs, fontWeight: 500, color: t.footerText }}>{APP_NAME}</span>
          <div className="h-px w-4" style={{ background: `linear-gradient(to left,transparent,${t.footerAccent})` }} />
        </div>
      </div>
    );
  };

  // ── Card Renderer ───────────────────────────────────────────────────────

  const renderOniPosterCard = (t: Theme) => {
    const isWide = format === "landscape";
    const condFont = "'Barlow Condensed', 'Inter', sans-serif";
    const pillLabel = showRoster ? "TEAM ROSTER" : "SLOT LIST";
    const subTagline = showRoster ? "FULL PLAYER LINEUP" : "OFFICIAL SLOT LIST";
    const groupText =
      tournament.splitEnabled && groupFilter !== "all"
        ? groupFilter === "final"
          ? "FINAL"
          : `GROUP ${groupFilter}`
        : "";
    const headerTitle = (tournament.name || "SCRIMS").toUpperCase();
    const titleSize = isWide
      ? headerTitle.length > 20 ? "13px" : "16px"
      : headerTitle.length > 20 ? "14px" : headerTitle.length > 13 ? "16px" : "18px";

    const perColEst = showRoster ? slotAssignments.length : Math.ceil(slotAssignments.length / 2);
    const cardAspect = (() => {
      if (isWide) return "16/9";
      if (format === "square") return "1/1";
      if (perColEst <= 11) return "4/5";
      const heightRatio = Math.min(1.9, 1.25 + (perColEst - 11) * 0.08);
      return `4/${(4 * heightRatio).toFixed(2)}`;
    })();

    const renderOniBrushBadge = (label: string, width: string, fontSize: string, minHeight: string) => (
      <span
        style={{
          position: "relative",
          width,
          height: "84%",
          minHeight,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        }}
      >
        <svg
          viewBox="0 0 24 20"
          preserveAspectRatio="none"
          aria-hidden="true"
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block" }}
        >
          <path
            d="M1.2 3.4 L4.4 0.8 L22.4 1.2 L23.5 15.8 L19.8 19.3 L1.8 18.8 L0.6 14.0 Z"
            fill="#eab308"
          />
          <path
            d="M2.2 4.0 L4.9 1.6 L21.4 2.0 L22.3 15.0 L19.0 18.1 L2.7 17.7 L1.6 13.6 Z"
            fill="#fde047"
          />
          <path d="M5.0 2.3 L20.0 2.6 L18.2 4.5 L4.1 4.2 Z" fill="#fef08a" opacity="0.72" />
        </svg>
        <span
          style={{
            position: "relative",
            zIndex: 1,
            color: t.badgeText,
            fontFamily: condFont,
            fontSize,
            fontWeight: 900,
            lineHeight: 1,
          }}
        >
          {label}
        </span>
      </span>
    );

    const renderOniHeader = () => (
      <div style={{ flexShrink: 0, marginBottom: isWide ? "3px" : "5px" }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", minHeight: "12px", marginBottom: "1px" }}>
          <span style={{ fontSize: "5.8px", fontWeight: 600, color: "rgba(255,255,255,0.88)", minWidth: "44px" }}>
            {posterMeta.weekDay.trim()}
          </span>
          <div style={{ textAlign: "center", flex: 1, padding: "0 4px" }}>
            {posterMeta.organiser.trim() && (
              <>
                <div style={{ fontSize: "7.5px", fontWeight: 800, color: "#facc15", lineHeight: 1.05 }}>
                  {posterMeta.organiser.trim()}
                </div>
                <div style={{ fontSize: "4px", fontWeight: 700, letterSpacing: "0.28em", color: "rgba(255,255,255,0.78)", marginTop: "1px" }}>
                  PRESENTS
                </div>
              </>
            )}
          </div>
          <div style={{ minWidth: "44px", display: "flex", justifyContent: "flex-end" }}>
            {groupText && (
              <span
                style={{
                  position: "relative",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: "1.5px 6px",
                }}
              >
                <svg
                  viewBox="0 0 60 20"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                  style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block" }}
                >
                  <path d="M5 1.5 L57 1.2 L59 14.5 L53 18.8 L2 18.5 L0.8 6.5 Z" fill="#eab308" />
                  <path d="M6 2.5 L55 2.2 L56.8 14.0 L52 17.5 L3.4 17.2 L2.2 6.8 Z" fill="#fde047" />
                </svg>
                <span style={{ position: "relative", zIndex: 1, fontSize: "5.5px", fontWeight: 900, color: t.badgeText, letterSpacing: "0.06em", lineHeight: 1 }}>
                  {groupText}
                </span>
              </span>
            )}
          </div>
        </div>

        <div style={{ textAlign: "center" }}>
          <div
            style={{
              fontSize: titleSize,
              fontWeight: 900,
              color: "#ffffff",
              letterSpacing: "0.06em",
              lineHeight: 1.04,
              textShadow: t.titleShadow,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {headerTitle}
          </div>
          <div
            style={{
              fontSize: isWide ? "8px" : "9.5px",
              fontWeight: 900,
              color: "#fde047",
              letterSpacing: "0.1em",
              lineHeight: 1.1,
              marginTop: "1px",
            }}
          >
            SCRIMS
          </div>
          <div
            style={{
              fontSize: "4.6px",
              fontWeight: 700,
              letterSpacing: "0.24em",
              color: "rgba(255,228,230,0.74)",
              marginTop: "2px",
            }}
          >
            {subTagline}
          </div>
        </div>
      </div>
    );

    const renderOniFooter = () => (
      <div style={{ flexShrink: 0, marginTop: isWide ? "3px" : "6px", display: "flex", flexDirection: "column", alignItems: "center", gap: "3px" }}>
        <div style={{ fontSize: "5px", fontWeight: 700, letterSpacing: "0.24em", color: "rgba(255,255,255,0.9)", textAlign: "center" }}>
          BATTLE . SURVIVE . CONQUER!
        </div>
        <svg
          viewBox="0 0 240 14"
          preserveAspectRatio="none"
          aria-hidden="true"
          style={{ width: "62%", height: "6px", display: "block", flexShrink: 0 }}
        >
          <path
            d="M4 8.3 L18 6.5 L31 7.3 L48 5.2 L65 6.0 L86 4.7 L103 5.5 L124 3.6 L142 4.5 L161 3.9 L180 5.1 L197 4.8 L215 6.2 L236 7.4 L217 8.4 L199 8.0 L181 9.4 L159 8.6 L138 9.8 L116 8.8 L95 9.6 L73 8.4 L51 9.4 L32 8.7 L15 9.0 Z"
            fill="#eab308"
          />
          <path
            d="M18 7.8 L39 6.3 L62 6.0 L91 5.0 L121 4.2 L149 4.5 L178 5.4 L204 6.5 L224 7.4 L201 8.1 L172 8.6 L143 8.4 L112 8.7 L78 8.3 L44 8.5 Z"
            fill="#fde047"
          />
          <path
            d="M52 6.9 L88 6.0 L126 5.2 L162 5.7 L194 6.7 L172 7.4 L132 7.1 L90 7.4 Z"
            fill="#fef9c3"
            opacity="0.75"
          />
          <path d="M225 6.8 L239 7.3 L228 8.1 Z" fill="#fde047" opacity="0.88" />
          <circle cx="2" cy="8.3" r="1.1" fill="#facc15" opacity="0.75" />
        </svg>
        <div style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", minHeight: "10px" }}>
          <span style={{ width: "44px", fontSize: "5px", fontWeight: 700, color: "rgba(255,228,230,0.8)" }}>
            {showRoster ? `${totalPlayers} Players` : ""}
          </span>
          {posterMeta.gameLabel.trim() ? (
            <span
              style={{
                fontFamily: condFont,
                fontSize: "7px",
                fontWeight: 900,
                letterSpacing: "0.06em",
                color: "#ffffff",
                textTransform: "uppercase",
                lineHeight: 1,
                textAlign: "center",
              }}
            >
              {posterMeta.gameLabel.trim()}
            </span>
          ) : <span />}
          <span style={{ width: "44px", textAlign: "right", fontSize: "5.5px", fontWeight: 700, letterSpacing: "0.06em", color: t.footerText }}>
            {APP_NAME}
          </span>
        </div>
      </div>
    );

    const renderOniPanel = () => {
      if (slotAssignments.length === 0) {
        return (
          <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "4px" }}>
            <span style={{ fontSize: "24px" }}>🎯</span>
            <p style={{ color: "#ffffff", fontWeight: 700, fontSize: "10px" }}>No teams registered</p>
          </div>
        );
      }

      if (showRoster) {
        const playerSlots = Math.max(1, maxPlayers);
        const total = slotAssignments.length;
        const rFs = total > 16 ? "4.8px" : total > 12 ? "5.4px" : "6.2px";
        const slotW = total > 14 ? "13px" : "15px";
        const teamW = isWide ? "64px" : "52px";

        return (
          <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", alignItems: "center", padding: "0 3px 2px", flexShrink: 0, fontSize: "4.6px", fontWeight: 800, letterSpacing: "0.04em", color: t.headerText, textTransform: "uppercase" }}>
              <span style={{ width: slotW, textAlign: "center" }}>SLOT</span>
              <span style={{ width: teamW, paddingLeft: "3px" }}>TEAM</span>
              {Array.from({ length: playerSlots }, (_, i) => (
                <span key={i} style={{ flex: 1, textAlign: "center" }}>P{i + 1}</span>
              ))}
            </div>
            <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: "1.5px" }}>
              {slotAssignments.map((row, idx) => {
                const players = (row.players ?? []).slice(0, playerSlots);
                const padded = [...players, ...Array(playerSlots - players.length).fill("")];
                return (
                  <div
                    key={row.id}
                    style={{
                      flex: 1,
                      minHeight: 0,
                      display: "flex",
                      alignItems: "center",
                      padding: "1px 3px 1px 1.5px",
                      borderRadius: "3.5px",
                      background: idx % 2 === 0 ? t.rowEven : t.rowOdd,
                      border: `1px solid ${t.rowBorder}`,
                    }}
                  >
                    {renderOniBrushBadge(String(row.slot).padStart(2, "0"), slotW, "6.5px", "9px")}
                    <span style={{ width: teamW, paddingLeft: "3px", fontSize: rFs, fontWeight: 700, color: "#ffffff", display: "flex", alignItems: "center", gap: "2px", minWidth: 0 }}>
                      {showLogos && (
                        <span style={{ width: "9px", height: "9px", borderRadius: "2px", background: "#ffffff", display: "inline-flex", alignItems: "center", justifyContent: "center", overflow: "hidden", flexShrink: 0 }}>
                          <TeamLogoImg logo={row.logo} fontSize={rFs} sizePx={7} />
                        </span>
                      )}
                      <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {getSlotTeamLabel(row)}
                      </span>
                    </span>
                    {padded.map((p, pi) => (
                      <span key={pi} style={{ flex: 1, minWidth: 0, textAlign: "center", fontSize: rFs, fontWeight: 600, color: p ? "#ffffff" : "rgba(255,255,255,0.3)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", padding: "0 1px" }}>
                        {p || "—"}
                      </span>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        );
      }

      const numCols = isWide && slotAssignments.length > 18 ? 3 : 2;
      const perCol = Math.ceil(slotAssignments.length / numCols);
      const cols: typeof slotAssignments[] = [];
      for (let c = 0; c < numCols; c++) {
        const s = slotAssignments.slice(c * perCol, (c + 1) * perCol);
        if (s.length > 0) cols.push(s);
      }
      const fs = numCols === 3 ? "5.4px" : perCol > 11 ? "5.8px" : "6.6px";
      const slotW = numCols === 3 ? "13px" : "15px";
      const logoPx = numCols === 3 ? 9 : 11;

      return (
        <div style={{ flex: 1, minHeight: 0, display: "flex", gap: "4px" }}>
          {cols.map((col, ci) => (
            <div key={ci} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", minHeight: 0 }}>
              <div style={{ display: "flex", alignItems: "center", padding: "0 3px 2px", flexShrink: 0, fontSize: "4.6px", fontWeight: 800, letterSpacing: "0.04em", color: t.headerText, textTransform: "uppercase" }}>
                <span style={{ width: slotW, textAlign: "center" }}>SLOT</span>
                {showLogos && <span style={{ width: `${logoPx + 4}px` }} />}
                <span style={{ flex: 1, paddingLeft: "3px" }}>TEAMNAME</span>
              </div>
              <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: perCol > 10 ? "1.5px" : "2.5px" }}>
                {col.map((row, idx) => (
                  <div
                    key={row.id}
                    style={{
                      flex: 1,
                      minHeight: 0,
                      display: "flex",
                      alignItems: "center",
                      padding: "1px 3px 1px 1.5px",
                      borderRadius: "3.5px",
                      background: idx % 2 === 0 ? t.rowEven : t.rowOdd,
                      border: `1px solid ${t.rowBorder}`,
                      gap: "3px",
                    }}
                  >
                    {renderOniBrushBadge(String(row.slot).padStart(2, "0"), slotW, numCols === 3 ? "6.8px" : "7.8px", "10px")}

                    {showLogos && (
                      <span style={{ width: `${logoPx}px`, height: `${logoPx}px`, borderRadius: "2px", background: "#ffffff", display: "inline-flex", alignItems: "center", justifyContent: "center", overflow: "hidden", flexShrink: 0 }}>
                        <TeamLogoImg logo={row.logo} fontSize={fs} sizePx={Math.max(7, logoPx - 2)} />
                      </span>
                    )}

                    <span style={{ flex: 1, minWidth: 0, fontSize: fs, fontWeight: 700, color: "#ffffff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {getSlotTeamLabel(row)}
                    </span>

                    {tournament.splitEnabled && groupFilter === "all" && row.group && (
                      <span style={{ fontSize: "4.6px", fontWeight: 800, color: "#fde047", background: "rgba(255,255,255,0.08)", borderRadius: "2px", padding: "1px 2.5px", flexShrink: 0 }}>
                        {row.group === "final" ? "F" : row.group}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      );
    };

    return (
      <div
        className="relative overflow-hidden"
        style={{
          width: "100%",
          aspectRatio: cardAspect,
          background: t.bg,
          borderLeft: "4px solid #fb144e",
          borderRight: "4px solid #fb144e",
        }}
      >
        <CardBgImage src={t.bgImage} />
        {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}
        <div className="relative z-10 h-full flex flex-col" style={{ padding: isWide ? "6px 8px" : "8px 7px 6px" }}>
          {renderOniHeader()}

          <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", justifyContent: "center", marginBottom: "-5px", position: "relative", zIndex: 2, flexShrink: 0 }}>
              <span
                style={{
                  position: "relative",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: "2.5px 18px 2.5px",
                }}
              >
                <svg
                  viewBox="0 0 180 26"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                  style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block" }}
                >
                  <path
                    d="M15 3.2 L38 2.2 L72 3.0 L110 2.0 L146 2.9 L165 2.4 L177 14.5 L172 22.8 L156 24.0 L118 23.2 L74 24.2 L32 23.3 L12 24.0 L4 15.2 Z"
                    fill="#7c2d12"
                    opacity="0.45"
                  />
                  <path
                    d="M14 1.8 L42 1.0 L76 2.1 L114 0.9 L149 1.9 L166 1.2 L176 13.0 L170 21.2 L152 22.2 L114 21.4 L70 22.3 L29 21.4 L10 22.1 L3 13.4 Z"
                    fill="#eab308"
                  />
                  <path
                    d="M16 3.0 L45 2.0 L82 3.0 L118 1.9 L152 2.8 L164 2.4 L172 12.6 L166 19.6 L146 20.6 L108 19.8 L64 20.6 L28 19.8 L13 20.4 L7 13.0 Z"
                    fill="#fde047"
                  />
                  <path
                    d="M20 4.0 L58 3.2 L102 3.9 L148 3.2 L161 4.2 L154 6.2 L106 5.6 L56 6.2 L22 5.6 Z"
                    fill="#fef08a"
                    opacity="0.8"
                  />
                  <path d="M1 12.2 L7 10.6 L6 14.6 Z" fill="#facc15" opacity="0.85" />
                  <path d="M179 13.2 L173 10.8 L173 15.4 Z" fill="#facc15" opacity="0.85" />
                </svg>
                <span
                  style={{
                    position: "relative",
                    zIndex: 1,
                    color: "#1a0a06",
                    fontSize: "6px",
                    fontWeight: 900,
                    letterSpacing: "0.1em",
                    lineHeight: 1.05,
                  }}
                >
                  {pillLabel}
                </span>
              </span>
            </div>
            <div
              style={{
                position: "relative",
                flex: 1,
                minHeight: 0,
                display: "flex",
                flexDirection: "column",
                background: t.tableBg,
                border: `1px solid ${t.tableBorder}`,
                borderRadius: "7px",
                padding: "9px 5px 5px",
              }}
            >
              <svg viewBox="0 0 16 16" aria-hidden="true" style={{ position: "absolute", top: "-1px", left: "-1px", width: "11px", height: "11px", pointerEvents: "none" }}>
                <path d="M1 12 L1 3.6 L3.6 1 L12 1 L9.6 2.6 L4.2 2.6 L2.6 4.2 L2.6 9.6 Z" fill="#fde047" opacity="0.82" />
              </svg>
              <svg viewBox="0 0 16 16" aria-hidden="true" style={{ position: "absolute", top: "-1px", right: "-1px", width: "11px", height: "11px", pointerEvents: "none" }}>
                <path d="M4 1 L12.4 1 L15 3.6 L15 12 L13.4 9.6 L13.4 4.2 L11.8 2.6 L6.4 2.6 Z" fill="#fde047" opacity="0.82" />
              </svg>
              <svg viewBox="0 0 16 16" aria-hidden="true" style={{ position: "absolute", bottom: "-1px", left: "-1px", width: "11px", height: "11px", pointerEvents: "none" }}>
                <path d="M1 4 L1 12.4 L3.6 15 L12 15 L9.6 13.4 L4.2 13.4 L2.6 11.8 L2.6 6.4 Z" fill="#fde047" opacity="0.82" />
              </svg>
              <svg viewBox="0 0 16 16" aria-hidden="true" style={{ position: "absolute", bottom: "-1px", right: "-1px", width: "11px", height: "11px", pointerEvents: "none" }}>
                <path d="M15 4 L15 12.4 L12.4 15 L4 15 L6.4 13.4 L11.8 13.4 L13.4 11.8 L13.4 6.4 Z" fill="#fde047" opacity="0.82" />
              </svg>
              {renderOniPanel()}
            </div>
          </div>

          {renderOniFooter()}
        </div>
      </div>
    );
  };

  const renderVoltPosterCard = (t: Theme) => {
    const isWide = format === "landscape";
    const condFont = "'Barlow Condensed', 'Inter', sans-serif";
    const modeTitle = showRoster ? "TEAM ROSTER" : "OFFICIAL SLOT LIST";
    const groupText =
      tournament.splitEnabled && groupFilter !== "all"
        ? groupFilter === "final"
          ? "FINAL"
          : `GROUP ${groupFilter}`
        : "";
    const headerTitle = tournament.name || "Event Name";
    const titleSize = isWide
      ? headerTitle.length > 20 ? "12px" : "15px"
      : headerTitle.length > 20 ? "13px" : headerTitle.length > 14 ? "15px" : "17px";

    const perColEst = showRoster ? slotAssignments.length : Math.ceil(slotAssignments.length / 2);
    const cardAspect = (() => {
      if (isWide) return "16/9";
      if (format === "square") return "1/1";
      if (perColEst <= 12) return "4/5";
      const heightRatio = Math.min(1.92, 1.25 + (perColEst - 12) * 0.08);
      return `4/${(4 * heightRatio).toFixed(2)}`;
    })();

    const renderVoltHeader = () => (
      <div style={{ flexShrink: 0, marginBottom: isWide ? "3px" : "5px" }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", minHeight: "12px", marginBottom: "1px" }}>
          <div style={{ minWidth: "48px", display: "flex", justifyContent: "flex-start" }}>
            {groupText && (
              <span style={{ fontSize: "5.2px", fontWeight: 900, color: "#090a0e", background: "#facc15", borderRadius: "2px", padding: "1px 4px", letterSpacing: "0.06em" }}>
                {groupText}
              </span>
            )}
          </div>
          <div style={{ textAlign: "center", flex: 1, padding: "0 4px" }}>
            {posterMeta.organiser.trim() && (
              <>
                <div style={{ fontSize: "7.2px", fontWeight: 700, color: "#ffffff", lineHeight: 1.05 }}>
                  {posterMeta.organiser.trim()}
                </div>
                <div style={{ fontSize: "3.8px", fontWeight: 700, letterSpacing: "0.3em", color: "rgba(255,255,255,0.68)", marginTop: "1px" }}>
                  PRESENTS
                </div>
              </>
            )}
          </div>
          <span style={{ fontSize: "5.4px", fontWeight: 600, color: "rgba(255,255,255,0.86)", minWidth: "48px", textAlign: "right" }}>
            {posterMeta.weekDay.trim()}
          </span>
        </div>

        <div style={{ textAlign: "center", marginTop: "1px" }}>
          <div
            style={{
              fontFamily: condFont,
              fontSize: titleSize,
              fontWeight: 800,
              color: "#ffffff",
              letterSpacing: "0.02em",
              lineHeight: 0.96,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {headerTitle}
          </div>
          <div
            style={{
              fontFamily: condFont,
              fontSize: isWide ? "14px" : "18.5px",
              fontWeight: 900,
              color: "#facc15",
              letterSpacing: "0.04em",
              lineHeight: 0.9,
              marginTop: "1px",
            }}
          >
            SCRIMS
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "8px", marginTop: "4px" }}>
            <svg viewBox="0 0 10 6" aria-hidden="true" style={{ width: "8px", height: "5px", display: "block", flexShrink: 0 }}>
              <path d="M0 3 H7 M7 0.5 V5.5" stroke="#facc15" strokeWidth="1.2" fill="none" />
            </svg>
            <span
              style={{
                background: "#ffffff",
                color: "#090a0e",
                borderRadius: "2.5px",
                padding: "1.8px 12px",
                fontSize: "5.2px",
                fontWeight: 900,
                letterSpacing: "0.1em",
                lineHeight: 1.1,
                boxShadow: "0 2px 6px rgba(0,0,0,0.45)",
              }}
            >
              {modeTitle}
            </span>
            <svg viewBox="0 0 10 6" aria-hidden="true" style={{ width: "8px", height: "5px", display: "block", flexShrink: 0 }}>
              <path d="M3 0.5 V5.5 M3 3 H10" stroke="#facc15" strokeWidth="1.2" fill="none" />
            </svg>
          </div>
        </div>
      </div>
    );

    const renderVoltFooter = () => (
      <div style={{ flexShrink: 0, marginTop: isWide ? "3px" : "6px", display: "flex", alignItems: "center", justifyContent: "space-between", minHeight: "10px" }}>
        <span style={{ width: "44px", fontSize: "5px", fontWeight: 700, color: "rgba(255,255,255,0.72)" }}>
          {showRoster ? `${totalPlayers} Players` : ""}
        </span>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "6px" }}>
          {posterMeta.gameLabel.trim() && (
            <span
              style={{
                fontFamily: condFont,
                fontSize: "7.2px",
                fontWeight: 900,
                letterSpacing: "0.06em",
                color: "#ffffff",
                textTransform: "uppercase",
                lineHeight: 1,
              }}
            >
              {posterMeta.gameLabel.trim()}
            </span>
          )}
          {posterMeta.gameLabel.trim() && (
            <span style={{ width: "1px", height: "8px", background: "rgba(255,255,255,0.38)" }} />
          )}
          <span style={{ fontSize: "6px", fontWeight: 800, letterSpacing: "0.1em", color: "rgba(255,255,255,0.9)", textTransform: "uppercase" }}>
            {APP_NAME}
          </span>
        </div>
        <span style={{ width: "44px" }} />
      </div>
    );

    const renderVoltPanel = () => {
      if (slotAssignments.length === 0) {
        return (
          <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "4px" }}>
            <span style={{ fontSize: "24px" }}>🎯</span>
            <p style={{ color: "#ffffff", fontWeight: 700, fontSize: "10px" }}>No teams registered</p>
          </div>
        );
      }

      if (showRoster) {
        const playerSlots = Math.max(1, maxPlayers);
        const total = slotAssignments.length;
        const rFs = total > 16 ? "4.8px" : total > 12 ? "5.4px" : "6.2px";
        const slotW = total > 14 ? "12px" : "14px";
        const teamW = isWide ? "66px" : "54px";

        return (
          <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
            <div
              style={{
                background: t.headerBg,
                color: t.headerText,
                borderRadius: "3.5px",
                padding: "2px 4px",
                marginBottom: "2.5px",
                display: "flex",
                alignItems: "center",
                flexShrink: 0,
                fontSize: "4.4px",
                fontWeight: 900,
                letterSpacing: "0.04em",
                textTransform: "uppercase",
              }}
            >
              <span style={{ width: slotW, textAlign: "center" }}>#</span>
              <span style={{ width: teamW, paddingLeft: "3px" }}>TEAM NAME</span>
              {Array.from({ length: playerSlots }, (_, i) => (
                <span key={i} style={{ flex: 1, textAlign: "center" }}>P{i + 1}</span>
              ))}
            </div>

            <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: "1.5px" }}>
              {slotAssignments.map((row, idx) => {
                const players = (row.players ?? []).slice(0, playerSlots);
                const padded = [...players, ...Array(playerSlots - players.length).fill("")];
                return (
                  <div
                    key={row.id}
                    style={{
                      flex: 1,
                      minHeight: 0,
                      display: "flex",
                      alignItems: "center",
                      padding: "1px 3px 1px 2px",
                      borderRadius: "3px",
                      background: idx % 2 === 0 ? t.rowEven : t.rowOdd,
                      border: `1px solid ${t.rowBorder}`,
                    }}
                  >
                    <span style={{ width: slotW, textAlign: "center", fontSize: rFs, fontWeight: 700, fontFamily: "monospace", color: "rgba(255,255,255,0.92)", flexShrink: 0 }}>
                      {String(row.slot).padStart(2, "0")}
                    </span>
                    <span style={{ width: teamW, paddingLeft: "3px", fontSize: rFs, fontWeight: 700, color: "#ffffff", display: "flex", alignItems: "center", gap: "2.5px", minWidth: 0 }}>
                      {showLogos && (
                        <span
                          style={{
                            width: "9px",
                            height: "9px",
                            borderRadius: "2px",
                            background: "#facc15",
                            border: "1px solid #fde047",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            overflow: "hidden",
                            flexShrink: 0,
                          }}
                        >
                          <TeamLogoImg logo={row.logo} fontSize={rFs} sizePx={7} />
                        </span>
                      )}
                      <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {getSlotTeamLabel(row)}
                      </span>
                    </span>
                    <span style={{ width: "1px", height: "62%", background: "rgba(255,255,255,0.22)", margin: "0 2px", flexShrink: 0 }} />
                    {padded.map((p, pi) => (
                      <span key={pi} style={{ flex: 1, minWidth: 0, textAlign: "center", fontSize: rFs, fontWeight: 600, color: p ? "#ffffff" : "rgba(255,255,255,0.28)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", padding: "0 1px" }}>
                        {p || "—"}
                      </span>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        );
      }

      const numCols = isWide && slotAssignments.length > 20 ? 3 : 2;
      const perCol = Math.ceil(slotAssignments.length / numCols);
      const cols: typeof slotAssignments[] = [];
      for (let c = 0; c < numCols; c++) {
        const s = slotAssignments.slice(c * perCol, (c + 1) * perCol);
        if (s.length > 0) cols.push(s);
      }
      const fs = numCols === 3 ? "5.2px" : perCol > 12 ? "5.4px" : "6.2px";
      const slotW = numCols === 3 ? "11px" : "13px";
      const logoPx = numCols === 3 ? 9 : perCol > 12 ? 9 : 11;

      return (
        <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
          <div
            style={{
              background: t.headerBg,
              color: t.headerText,
              borderRadius: "3.5px",
              padding: "2px 3px",
              marginBottom: "2.5px",
              display: "flex",
              gap: "5px",
              flexShrink: 0,
            }}
          >
            {cols.map((_, ci) => (
              <div
                key={ci}
                style={{
                  flex: 1,
                  minWidth: 0,
                  display: "flex",
                  alignItems: "center",
                  padding: "0 2px",
                  fontSize: "4.4px",
                  fontWeight: 900,
                  letterSpacing: "0.04em",
                  textTransform: "uppercase",
                }}
              >
                <span style={{ width: slotW, textAlign: "center" }}>#</span>
                {showLogos && <span style={{ width: `${logoPx + 4}px`, textAlign: "center" }}>LOGO</span>}
                <span style={{ flex: 1, paddingLeft: "3px" }}>TEAM NAME</span>
              </div>
            ))}
          </div>

          <div style={{ flex: 1, minHeight: 0, display: "flex", gap: "5px" }}>
            {cols.map((col, ci) => (
              <div key={ci} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", minHeight: 0, gap: perCol > 10 ? "1.5px" : "2px" }}>
                {col.map((row, idx) => (
                  <div
                    key={row.id}
                    style={{
                      flex: 1,
                      minHeight: 0,
                      display: "flex",
                      alignItems: "center",
                      padding: "1px 3px 1px 2px",
                      borderRadius: "3px",
                      background: idx % 2 === 0 ? t.rowEven : t.rowOdd,
                      border: `1px solid ${t.rowBorder}`,
                      gap: "2.5px",
                    }}
                  >
                    <span style={{ width: slotW, textAlign: "center", fontSize: fs, fontWeight: 700, fontFamily: "monospace", color: "rgba(255,255,255,0.92)", flexShrink: 0 }}>
                      {String(row.slot).padStart(2, "0")}
                    </span>

                    {showLogos && (
                      <span style={{ width: `${logoPx + 4}px`, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                        <span
                          style={{
                            width: `${logoPx}px`,
                            height: `${logoPx}px`,
                            borderRadius: "2.5px",
                            background: "#facc15",
                            border: "1px solid #fde047",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            overflow: "hidden",
                          }}
                        >
                          <TeamLogoImg logo={row.logo} fontSize={fs} sizePx={Math.max(7, logoPx - 2)} />
                        </span>
                      </span>
                    )}

                    <span style={{ flex: 1, minWidth: 0, fontSize: fs, fontWeight: 700, color: "#ffffff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {getSlotTeamLabel(row)}
                    </span>

                    {tournament.splitEnabled && groupFilter === "all" && row.group && (
                      <span style={{ fontSize: "4.6px", fontWeight: 800, color: "#facc15", background: "rgba(255,255,255,0.08)", borderRadius: "2px", padding: "1px 2.5px", flexShrink: 0 }}>
                        {row.group === "final" ? "F" : row.group}
                      </span>
                    )}
                  </div>
                ))}
                {col.length < perCol && <div style={{ flex: perCol - col.length, minHeight: 0 }} />}
              </div>
            ))}
          </div>
        </div>
      );
    };

    return (
      <div
        className="relative overflow-hidden"
        style={{
          width: "100%",
          aspectRatio: cardAspect,
          background: t.bg,
        }}
      >
        <CardBgImage src={t.bgImage} />
        {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}

        {/* Yellow outer borders with angled cyber chevrons */}
        <svg viewBox="0 0 18 400" preserveAspectRatio="none" aria-hidden="true" style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: "9px", height: "100%", pointerEvents: "none", zIndex: 12 }}>
          <path d="M0 0 H15 V72 L8 82 V318 L15 328 V400 H0 Z" fill="#facc15" />
          <path d="M7 90 L14 82 V88 L7 96 Z" fill="#facc15" />
          <path d="M7 101 L14 93 V99 L7 107 Z" fill="#facc15" />
          <path d="M7 112 L14 104 V110 L7 118 Z" fill="#facc15" />
          <path d="M7 282 L14 290 V296 L7 288 Z" fill="#facc15" />
          <path d="M7 293 L14 301 V307 L7 299 Z" fill="#facc15" />
          <path d="M7 304 L14 312 V318 L7 310 Z" fill="#facc15" />
        </svg>
        <svg viewBox="0 0 18 400" preserveAspectRatio="none" aria-hidden="true" style={{ position: "absolute", top: 0, bottom: 0, right: 0, width: "9px", height: "100%", pointerEvents: "none", zIndex: 12 }}>
          <path d="M3 0 H18 V400 H3 V328 L10 318 V82 L3 72 Z" fill="#facc15" />
          <path d="M4 82 L11 90 V96 L4 88 Z" fill="#facc15" />
          <path d="M4 93 L11 101 V107 L4 99 Z" fill="#facc15" />
          <path d="M4 104 L11 112 V118 L4 110 Z" fill="#facc15" />
          <path d="M4 290 L11 282 V288 L4 296 Z" fill="#facc15" />
          <path d="M4 301 L11 293 V299 L4 307 Z" fill="#facc15" />
          <path d="M4 312 L11 304 V310 L4 318 Z" fill="#facc15" />
        </svg>

        <div className="relative z-10 h-full flex flex-col" style={{ padding: isWide ? "6px 14px" : "8px 13px 6px" }}>
          {renderVoltHeader()}
          <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
            {renderVoltPanel()}
          </div>
          {renderVoltFooter()}
        </div>
      </div>
    );
  };

  const renderGlacierPosterCard = (t: Theme) => {
    const isWide = format === "landscape";
    const condFont = "'Barlow Condensed', 'Inter', sans-serif";
    const modeTitle = showRoster ? "TEAM ROSTER" : "OFFICIAL SLOT LIST";
    const groupText =
      tournament.splitEnabled && groupFilter !== "all"
        ? groupFilter === "final"
          ? "FINAL"
          : `GROUP ${groupFilter}`
        : "";
    const headerTitle = tournament.name || "Event Name";
    const titleSize = isWide
      ? headerTitle.length > 20 ? "15px" : "18px"
      : headerTitle.length > 22 ? "15px" : headerTitle.length > 14 ? "18px" : "21px";

    const useTwoCols = !showRoster && slotAssignments.length > 12;
    const perColEst = showRoster
      ? slotAssignments.length
      : useTwoCols
        ? Math.ceil(slotAssignments.length / (isWide && slotAssignments.length > 20 ? 3 : 2))
        : slotAssignments.length;
    const cardAspect = (() => {
      if (isWide) return "16/9";
      if (format === "square") return "1/1";
      if (perColEst <= 13) return "4/5";
      const heightRatio = Math.min(2.2, 1.25 + (perColEst - 13) * 0.065);
      return `4/${(4 * heightRatio).toFixed(2)}`;
    })();

    const renderGlacierHeader = () => (
      <div style={{ flexShrink: 0, marginBottom: isWide ? "3px" : "5px" }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", minHeight: "11px", marginBottom: "1px" }}>
          <span style={{ fontSize: "5.4px", fontWeight: 700, color: "#102e42", minWidth: "48px" }}>
            {posterMeta.weekDay.trim()}
          </span>
          <div style={{ textAlign: "center", flex: 1, padding: "0 4px" }}>
            {posterMeta.organiser.trim() && (
              <>
                <div style={{ fontSize: "7.2px", fontWeight: 700, color: "#0e3044", lineHeight: 1.05 }}>
                  {posterMeta.organiser.trim()}
                </div>
                <div style={{ fontSize: "3.8px", fontWeight: 700, letterSpacing: "0.28em", color: "#1e455e", marginTop: "1px" }}>
                  PRESENTS
                </div>
              </>
            )}
          </div>
          <div style={{ minWidth: "48px", display: "flex", justifyContent: "flex-end" }}>
            {groupText && (
              <span style={{ fontSize: "5.2px", fontWeight: 800, color: "#ffffff", background: "#0c2d3e", borderRadius: "2.5px", padding: "1px 4px", letterSpacing: "0.06em" }}>
                {groupText}
              </span>
            )}
          </div>
        </div>

        <div style={{ textAlign: "center" }}>
          <div
            style={{
              fontFamily: condFont,
              fontSize: titleSize,
              fontWeight: 900,
              color: t.titleColor,
              textShadow: t.titleShadow,
              letterSpacing: "0.02em",
              lineHeight: 0.92,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {headerTitle}
          </div>
          <div
            style={{
              fontSize: isWide ? "6px" : "7.2px",
              fontWeight: 800,
              letterSpacing: "0.22em",
              color: "#163b52",
              textTransform: "uppercase",
              lineHeight: 1.15,
              marginTop: "2px",
            }}
          >
            {modeTitle}
          </div>
        </div>
      </div>
    );

    const renderGlacierFooter = () => (
      <div style={{ flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", marginTop: isWide ? "3px" : "5px", minHeight: "14px" }}>
        {posterMeta.gameLabel.trim() ? (
          <span
            style={{
              fontFamily: condFont,
              fontSize: "6.8px",
              fontWeight: 900,
              letterSpacing: "0.05em",
              color: "#ffffff",
              textTransform: "uppercase",
              lineHeight: 1,
            }}
          >
            {posterMeta.gameLabel.trim()}
          </span>
        ) : <span />}
        <div
          style={{
            flex: 1,
            maxWidth: "56%",
            height: "13px",
            borderRadius: "4px",
            background: "rgba(9,28,40,0.52)",
            border: "1px solid rgba(186,230,253,0.3)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "0 7px",
          }}
        >
          <span style={{ fontSize: "5px", fontWeight: 700, color: "rgba(224,242,254,0.78)" }}>
            {showRoster ? `${totalPlayers} Players` : ""}
          </span>
          <span style={{ fontSize: "5.5px", fontWeight: 700, letterSpacing: "0.08em", color: t.footerText }}>
            {APP_NAME}
          </span>
        </div>
      </div>
    );

    const renderGlacierBody = () => {
      if (slotAssignments.length === 0) {
        return (
          <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "4px" }}>
            <span style={{ fontSize: "26px" }}>🎯</span>
            <p style={{ color: "#0e3044", fontWeight: 700, fontSize: "11px" }}>No teams registered</p>
          </div>
        );
      }

      if (showRoster) {
        const playerSlots = Math.max(1, maxPlayers);
        const total = slotAssignments.length;
        const rFs = total > 16 ? "4.8px" : total > 12 ? "5.4px" : "6.2px";
        const slotW = total > 14 ? "12px" : "14px";
        const teamW = isWide ? "66px" : "54px";

        return (
          <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                padding: "1.5px 4px",
                marginBottom: "2px",
                borderRadius: "2.5px",
                background: t.headerBg,
                border: `1px solid ${t.headerBorder}`,
                flexShrink: 0,
                fontSize: "4.5px",
                fontWeight: 900,
                color: t.headerText,
                textTransform: "uppercase",
              }}
            >
              <span style={{ width: slotW, textAlign: "center" }}>SLOT</span>
              <span style={{ width: teamW, paddingLeft: "3px" }}>TEAM</span>
              {Array.from({ length: playerSlots }, (_, i) => (
                <span key={i} style={{ flex: 1, textAlign: "center" }}>P{i + 1}</span>
              ))}
            </div>
            <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: "1.5px" }}>
              {slotAssignments.map((row, idx) => {
                const players = (row.players ?? []).slice(0, playerSlots);
                const padded = [...players, ...Array(playerSlots - players.length).fill("")];
                return (
                  <div
                    key={row.id}
                    style={{
                      flex: 1,
                      minHeight: 0,
                      display: "flex",
                      alignItems: "center",
                      gap: "2px",
                      padding: "1px 2px",
                      borderRadius: "3px",
                      background: "rgba(224,240,252,0.74)",
                      border: "1px solid rgba(255,255,255,0.7)",
                    }}
                  >
                    <span
                      style={{
                        width: slotW,
                        height: "100%",
                        borderRadius: "2px",
                        background: "#ffffff",
                        color: "#0c2d3e",
                        fontSize: rFs,
                        fontWeight: 900,
                        fontFamily: "monospace",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                      }}
                    >
                      {String(row.slot).padStart(2, "0")}
                    </span>
                    <span
                      style={{
                        width: teamW,
                        height: "100%",
                        padding: "0 4px",
                        borderRadius: "2.5px",
                        background: idx % 2 === 0 ? t.rowEven : t.rowOdd,
                        border: `1px solid ${t.rowBorder}`,
                        display: "flex",
                        alignItems: "center",
                        gap: "2.5px",
                        minWidth: 0,
                      }}
                    >
                      {showLogos && (
                        <span style={{ width: "8px", height: "8px", borderRadius: "1.5px", background: "#ffffff", display: "inline-flex", alignItems: "center", justifyContent: "center", overflow: "hidden", flexShrink: 0 }}>
                          <TeamLogoImg logo={row.logo} fontSize={rFs} sizePx={6.5} />
                        </span>
                      )}
                      <span style={{ fontSize: rFs, fontWeight: 700, color: "#ffffff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {getSlotTeamLabel(row)}
                      </span>
                    </span>
                    {padded.map((p, pi) => (
                      <span
                        key={pi}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          height: "100%",
                          borderRadius: "2px",
                          background: "rgba(255,255,255,0.92)",
                          color: p ? "#0e3044" : "rgba(14,48,68,0.3)",
                          fontSize: rFs,
                          fontWeight: 700,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          padding: "0 2px",
                        }}
                      >
                        {p || "—"}
                      </span>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        );
      }

      const numCols = isWide && slotAssignments.length > 18 ? 3 : slotAssignments.length > 12 ? 2 : 1;
      const perCol = Math.ceil(slotAssignments.length / numCols);
      const cols: typeof slotAssignments[] = [];
      for (let c = 0; c < numCols; c++) {
        const s = slotAssignments.slice(c * perCol, (c + 1) * perCol);
        if (s.length > 0) cols.push(s);
      }
      const fs = numCols === 3 ? "5.2px" : numCols === 2 ? (perCol > 11 ? "5.8px" : "6.4px") : "7px";
      const slotW = numCols === 3 ? "13px" : "16px";
      const logoBox = numCols === 3 ? 9 : 11;

      return (
        <div style={{ flex: 1, minHeight: 0, display: "flex", gap: "4px" }}>
          {cols.map((col, ci) => (
            <div key={ci} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", minHeight: 0 }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  padding: "1.5px 3px",
                  marginBottom: "2px",
                  borderRadius: "2.5px",
                  background: t.headerBg,
                  border: `1px solid ${t.headerBorder}`,
                  flexShrink: 0,
                  fontSize: "4.5px",
                  fontWeight: 900,
                  letterSpacing: "0.04em",
                  color: t.headerText,
                  textTransform: "uppercase",
                }}
              >
                <span style={{ width: slotW, textAlign: "center" }}>SLOT</span>
                {showLogos && <span style={{ width: `${logoBox + 3}px` }} />}
                <span style={{ flex: 1, textAlign: "center" }}>TEAMNAME</span>
              </div>
              <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: perCol > 10 ? "1.5px" : "2px" }}>
                {col.map((row, idx) => (
                  <div
                    key={row.id}
                    style={{
                      flex: 1,
                      minHeight: 0,
                      display: "flex",
                      alignItems: "center",
                      gap: "2px",
                      padding: "1px 2px",
                      borderRadius: "3px",
                      background: "rgba(224,240,252,0.74)",
                      border: "1px solid rgba(255,255,255,0.7)",
                    }}
                  >
                    <span
                      style={{
                        width: slotW,
                        height: "100%",
                        borderRadius: "2px",
                        background: "#ffffff",
                        color: "#0c2d3e",
                        fontSize: fs,
                        fontWeight: 900,
                        fontFamily: "monospace",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                      }}
                    >
                      {String(row.slot).padStart(2, "0")}
                    </span>

                    {showLogos && (
                      <span
                        style={{
                          width: `${logoBox}px`,
                          height: `${logoBox}px`,
                          borderRadius: "2px",
                          background: "#ffffff",
                          border: "1px solid rgba(186,230,253,0.8)",
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          overflow: "hidden",
                          flexShrink: 0,
                        }}
                      >
                        <TeamLogoImg logo={row.logo} fontSize={fs} sizePx={Math.max(7, logoBox - 2)} />
                      </span>
                    )}

                    <span
                      style={{
                        flex: 1,
                        minWidth: 0,
                        height: "100%",
                        padding: "0 5px",
                        borderRadius: "2.5px",
                        background: idx % 2 === 0 ? t.rowEven : t.rowOdd,
                        border: `1px solid ${t.rowBorder}`,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <span style={{ fontSize: fs, fontWeight: 700, color: "#ffffff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {getSlotTeamLabel(row)}
                      </span>
                    </span>

                    {tournament.splitEnabled && groupFilter === "all" && row.group && (
                      <span
                        style={{
                          fontSize: "4.6px",
                          fontWeight: 800,
                          color: "#0c2d3e",
                          background: "#ffffff",
                          borderRadius: "2px",
                          padding: "1px 3px",
                          flexShrink: 0,
                        }}
                      >
                        {row.group === "final" ? "F" : row.group}
                      </span>
                    )}
                  </div>
                ))}
                {col.length < perCol && <div style={{ flex: perCol - col.length, minHeight: 0 }} />}
              </div>
            </div>
          ))}
        </div>
      );
    };

    return (
      <div
        className="relative overflow-hidden"
        style={{
          width: "100%",
          aspectRatio: cardAspect,
          background: t.bg,
          borderLeft: "6px solid #e6f1fb",
          borderRight: "6px solid #e6f1fb",
        }}
      >
        <CardBgImage src={t.bgImage} />
        {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}
        <div className="relative z-10 h-full flex flex-col" style={{ padding: isWide ? "6px 10px" : "8px 9px 6px" }}>
          {renderGlacierHeader()}
          <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
            {renderGlacierBody()}
          </div>
          {renderGlacierFooter()}
        </div>
      </div>
    );
  };

  const renderBoltPosterCard = (t: Theme) => {
    const isWide = format === "landscape";
    const condFont = "'Barlow Condensed', 'Inter', sans-serif";
    const pillLabel = showRoster ? "TEAM ROSTER" : "OFFICIAL SLOT LIST";
    const groupText =
      tournament.splitEnabled && groupFilter !== "all"
        ? groupFilter === "final"
          ? "FINAL"
          : `GROUP ${groupFilter}`
        : "";
    const headerTitle = tournament.name || "Event Name";
    const titleSize = isWide
      ? headerTitle.length > 20 ? "12px" : "14px"
      : headerTitle.length > 20 ? "13px" : headerTitle.length > 14 ? "14.5px" : "16px";

    const useTwoCols = !showRoster && slotAssignments.length > 12;
    const perColEst = showRoster
      ? slotAssignments.length
      : useTwoCols
        ? Math.ceil(slotAssignments.length / (isWide && slotAssignments.length > 20 ? 3 : 2))
        : slotAssignments.length;
    const cardAspect = (() => {
      if (isWide) return "16/9";
      if (format === "square") return "1/1";
      if (perColEst <= 12) return "4/5";
      const heightRatio = Math.min(2.2, 1.25 + (perColEst - 12) * 0.065);
      return `4/${(4 * heightRatio).toFixed(2)}`;
    })();

    const renderTornEdges = () => (
      <>
        <svg viewBox="0 0 200 4" preserveAspectRatio="none" aria-hidden="true" style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "2px", pointerEvents: "none", zIndex: 2 }}>
          <path d="M0 0 H200 V1.2 L188 2.8 L174 0.8 L158 2.6 L142 0.9 L126 3.0 L110 1.0 L94 2.7 L78 0.9 L62 2.9 L46 1.0 L30 2.7 L14 0.9 L0 2.0 Z" fill="#121012" />
        </svg>
        <svg viewBox="0 0 200 4" preserveAspectRatio="none" aria-hidden="true" style={{ position: "absolute", bottom: 0, left: 0, width: "100%", height: "2px", pointerEvents: "none", zIndex: 2 }}>
          <path d="M0 4 H200 V2.4 L184 1.0 L168 2.9 L152 1.2 L136 2.8 L120 0.9 L104 2.9 L88 1.1 L72 2.8 L56 1.0 L40 2.9 L24 1.2 L8 2.6 L0 1.8 Z" fill="#121012" />
        </svg>
      </>
    );

    const renderBoltHeader = () => (
      <div style={{ flexShrink: 0, marginBottom: isWide ? "2px" : "4px" }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", minHeight: "11px", marginBottom: "1px" }}>
          <span style={{ fontSize: "5.4px", fontWeight: 700, color: "rgba(255,255,255,0.88)", minWidth: "48px" }}>
            {posterMeta.weekDay.trim()}
          </span>
          <div style={{ textAlign: "center", flex: 1, padding: "0 4px" }}>
            {posterMeta.organiser.trim() && (
              <>
                <div style={{ fontSize: "7px", fontWeight: 700, color: "#ffffff", lineHeight: 1.05 }}>
                  {posterMeta.organiser.trim()}
                </div>
                <div style={{ fontSize: "3.8px", fontWeight: 700, letterSpacing: "0.28em", color: "rgba(255,255,255,0.72)", marginTop: "1px" }}>
                  PRESENTS
                </div>
              </>
            )}
          </div>
          <div style={{ minWidth: "48px", display: "flex", justifyContent: "flex-end" }}>
            {groupText && (
              <span style={{ fontSize: "5.2px", fontWeight: 900, color: "#111111", background: "#facc15", borderRadius: "2px", padding: "1px 4px", letterSpacing: "0.06em" }}>
                {groupText}
              </span>
            )}
          </div>
        </div>

        <div style={{ textAlign: "center", marginTop: "1px" }}>
          <div
            style={{
              fontFamily: condFont,
              fontSize: titleSize,
              fontWeight: 800,
              color: "#fde047",
              letterSpacing: "0.02em",
              lineHeight: 0.96,
              textShadow: "0 2px 8px rgba(0,0,0,0.6)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {headerTitle}
          </div>
          <div
            style={{
              fontFamily: condFont,
              fontSize: isWide ? "15px" : "20.5px",
              fontWeight: 900,
              color: "#ffffff",
              letterSpacing: "0.03em",
              lineHeight: 0.88,
              textShadow: t.titleShadow,
              marginTop: "1px",
            }}
          >
            SCRIMS
          </div>
        </div>
      </div>
    );

    const renderBoltFooter = () => (
      <div
        style={{
          flexShrink: 0,
          background: "linear-gradient(90deg, #facc15 0%, #fde047 50%, #facc15 100%)",
          padding: isWide ? "2.5px 10px" : "3px 10px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          minHeight: "14px",
        }}
      >
        {posterMeta.gameLabel.trim() ? (
          <span
            style={{
              fontFamily: condFont,
              fontSize: "7.4px",
              fontWeight: 900,
              fontStyle: "italic",
              letterSpacing: "0.04em",
              color: "#111111",
              textTransform: "uppercase",
              lineHeight: 1,
            }}
          >
            {posterMeta.gameLabel.trim()}
          </span>
        ) : <span />}
        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          {showRoster && (
            <span style={{ fontSize: "5px", fontWeight: 800, color: "rgba(17,17,17,0.72)" }}>
              {totalPlayers} Players
            </span>
          )}
          <span style={{ fontSize: "5.5px", fontWeight: 900, letterSpacing: "0.08em", color: "#111111", textTransform: "uppercase" }}>
            {APP_NAME}
          </span>
        </div>
      </div>
    );

    const renderBoltPanel = () => {
      if (slotAssignments.length === 0) {
        return (
          <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "4px" }}>
            <span style={{ fontSize: "24px" }}>🎯</span>
            <p style={{ color: "#ffffff", fontWeight: 700, fontSize: "10px" }}>No teams registered</p>
          </div>
        );
      }

      if (showRoster) {
        const playerSlots = Math.max(1, maxPlayers);
        const total = slotAssignments.length;
        const rFs = total > 16 ? "4.8px" : total > 12 ? "5.4px" : "6.2px";
        const slotW = total > 14 ? "12px" : "14px";
        const teamW = isWide ? "66px" : "54px";

        return (
          <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", alignItems: "center", padding: "0 2px 2px", flexShrink: 0, fontSize: "4.4px", fontWeight: 800, letterSpacing: "0.05em", color: t.headerText, textTransform: "uppercase" }}>
              <span style={{ width: slotW, textAlign: "center" }}>SLOT</span>
              {showLogos && <span style={{ width: "11px" }} />}
              <span style={{ width: teamW, paddingLeft: "4px" }}>TEAM NAME</span>
              {Array.from({ length: playerSlots }, (_, i) => (
                <span key={i} style={{ flex: 1, textAlign: "center" }}>P{i + 1}</span>
              ))}
            </div>
            <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: "1.5px" }}>
              {slotAssignments.map((row, idx) => {
                const players = (row.players ?? []).slice(0, playerSlots);
                const padded = [...players, ...Array(playerSlots - players.length).fill("")];
                return (
                  <div
                    key={row.id}
                    style={{
                      position: "relative",
                      flex: 1,
                      minHeight: 0,
                      display: "flex",
                      alignItems: "center",
                      background: idx % 2 === 0 ? t.rowEven : t.rowOdd,
                      borderRadius: "2px",
                      overflow: "hidden",
                    }}
                  >
                    {renderTornEdges()}
                    <span style={{ position: "relative", zIndex: 1, width: slotW, textAlign: "center", fontSize: rFs, fontWeight: 900, fontFamily: "monospace", color: "#111827", flexShrink: 0 }}>
                      {String(row.slot).padStart(2, "0")}
                    </span>
                    {showLogos && (
                      <span
                        style={{
                          position: "relative",
                          zIndex: 1,
                          width: "11px",
                          height: "100%",
                          background: "linear-gradient(180deg, #fde047 0%, #eab308 100%)",
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          overflow: "hidden",
                          flexShrink: 0,
                        }}
                      >
                        <TeamLogoImg logo={row.logo} fontSize={rFs} sizePx={8} />
                      </span>
                    )}
                    <span style={{ position: "relative", zIndex: 1, width: teamW, paddingLeft: "4px", fontSize: rFs, fontWeight: 800, color: "#111827", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {getSlotTeamLabel(row)}
                    </span>
                    {padded.map((p, pi) => (
                      <span key={pi} style={{ position: "relative", zIndex: 1, flex: 1, minWidth: 0, textAlign: "center", fontSize: rFs, fontWeight: 600, color: p ? "#1f2937" : "rgba(17,24,39,0.28)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", padding: "0 1px" }}>
                        {p || "—"}
                      </span>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        );
      }

      const numCols = isWide && slotAssignments.length > 18 ? 3 : slotAssignments.length > 12 ? 2 : 1;
      const perCol = Math.ceil(slotAssignments.length / numCols);
      const cols: typeof slotAssignments[] = [];
      for (let c = 0; c < numCols; c++) {
        const s = slotAssignments.slice(c * perCol, (c + 1) * perCol);
        if (s.length > 0) cols.push(s);
      }
      const fs = numCols === 3 ? "5.2px" : numCols === 2 ? (perCol > 11 ? "5.8px" : "6.4px") : "7px";
      const slotW = numCols === 3 ? "13px" : "16px";
      const logoColW = numCols === 3 ? 11 : numCols === 2 ? 13 : 15;

      return (
        <div style={{ flex: 1, minHeight: 0, display: "flex", gap: "5px" }}>
          {cols.map((col, ci) => (
            <div key={ci} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", minHeight: 0 }}>
              <div style={{ display: "flex", alignItems: "center", padding: "0 2px 2px", flexShrink: 0, fontSize: "4.4px", fontWeight: 800, letterSpacing: "0.05em", color: t.headerText, textTransform: "uppercase" }}>
                <span style={{ width: slotW, textAlign: "center" }}>SLOT</span>
                {showLogos && <span style={{ width: `${logoColW}px` }} />}
                <span style={{ flex: 1, paddingLeft: "4px" }}>TEAM NAME</span>
              </div>
              <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: perCol > 11 ? "1.5px" : "2.5px" }}>
                {col.map((row, idx) => (
                  <div
                    key={row.id}
                    style={{
                      position: "relative",
                      flex: 1,
                      minHeight: 0,
                      display: "flex",
                      alignItems: "center",
                      background: idx % 2 === 0 ? t.rowEven : t.rowOdd,
                      borderRadius: "2px",
                      overflow: "hidden",
                    }}
                  >
                    {renderTornEdges()}
                    <span style={{ position: "relative", zIndex: 1, width: slotW, textAlign: "center", fontSize: fs, fontWeight: 900, fontFamily: "monospace", color: "#111827", flexShrink: 0 }}>
                      {String(row.slot).padStart(2, "0")}
                    </span>

                    {showLogos && (
                      <span
                        style={{
                          position: "relative",
                          zIndex: 1,
                          width: `${logoColW}px`,
                          height: "100%",
                          background: "linear-gradient(180deg, #fde047 0%, #eab308 100%)",
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          overflow: "hidden",
                          flexShrink: 0,
                        }}
                      >
                        <TeamLogoImg logo={row.logo} fontSize={fs} sizePx={Math.max(8, logoColW - 3)} />
                      </span>
                    )}

                    <span style={{ position: "relative", zIndex: 1, flex: 1, minWidth: 0, paddingLeft: "5px", fontSize: fs, fontWeight: 800, color: "#111827", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {getSlotTeamLabel(row)}
                    </span>

                    <span
                      style={{
                        position: "relative",
                        zIndex: 1,
                        width: tournament.splitEnabled && groupFilter === "all" && row.group ? "18px" : "8px",
                        height: "100%",
                        background: "linear-gradient(180deg, #dc2626 0%, #991b1b 100%)",
                        color: "#ffffff",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: "4.8px",
                        fontWeight: 900,
                        flexShrink: 0,
                      }}
                    >
                      {tournament.splitEnabled && groupFilter === "all" && row.group
                        ? (row.group === "final" ? "F" : row.group)
                        : ""}
                    </span>
                  </div>
                ))}
                {col.length < perCol && <div style={{ flex: perCol - col.length, minHeight: 0 }} />}
              </div>
            </div>
          ))}
        </div>
      );
    };

    return (
      <div
        className="relative overflow-hidden flex flex-col"
        style={{
          width: "100%",
          aspectRatio: cardAspect,
          background: t.bg,
          borderLeft: "5px solid #facc15",
          borderRight: "5px solid #facc15",
          borderBottom: "3px solid #160406",
        }}
      >
        <CardBgImage src={t.bgImage} />
        {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}
        <div className="relative z-10 flex-1 min-h-0 flex flex-col" style={{ padding: isWide ? "5px 10px 4px" : "8px 10px 6px" }}>
          {renderBoltHeader()}

          <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", justifyContent: "center", marginBottom: "-5px", position: "relative", zIndex: 3, flexShrink: 0 }}>
              <span
                style={{
                  position: "relative",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: "2.5px 16px",
                }}
              >
                <svg viewBox="0 0 180 26" preserveAspectRatio="none" aria-hidden="true" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block" }}>
                  <path d="M12 2.2 L42 1.2 L82 2.4 L126 1.0 L164 2.0 L176 11.4 L168 23.0 L132 21.8 L86 23.4 L40 22.0 L12 23.2 L3 12.6 Z" fill="#eab308" />
                  <path d="M16 3.5 L50 2.5 L92 3.5 L136 2.2 L162 3.2 L171 11.8 L163 20.8 L124 20.0 L78 21.0 L38 20.0 L14 20.8 L7 12.6 Z" fill="#fde047" />
                  <path d="M1 11.6 L8 9.8 L7 14.2 Z" fill="#facc15" />
                  <path d="M179 12.6 L172 10.2 L172 14.8 Z" fill="#facc15" />
                </svg>
                <span style={{ position: "relative", zIndex: 1, color: "#111111", fontSize: "5.5px", fontWeight: 900, letterSpacing: "0.09em", lineHeight: 1.05 }}>
                  {pillLabel}
                </span>
              </span>
            </div>

            <div
              style={{
                flex: 1,
                minHeight: 0,
                display: "flex",
                flexDirection: "column",
                background: t.tableBg,
                border: `1.5px solid ${t.tableBorder}`,
                boxShadow: "0 0 0 1px rgba(0,0,0,0.6), 0 4px 16px rgba(0,0,0,0.65)",
                borderRadius: "4px",
                padding: "8px 5px 5px",
              }}
            >
              {renderBoltPanel()}
            </div>
          </div>
        </div>
        <div className="relative z-10">{renderBoltFooter()}</div>
      </div>
    );
  };

  const renderPosterCard = (t: Theme) => {
    if (t.posterVariant === "oni") return renderOniPosterCard(t);
    if (t.posterVariant === "volt") return renderVoltPosterCard(t);
    if (t.posterVariant === "glacier") return renderGlacierPosterCard(t);
    if (t.posterVariant === "bolt") return renderBoltPosterCard(t);
    const isWide = format === "landscape";
    const cardAspect = format === "poster" ? "4/5" : isWide ? "16/9" : "1/1";
    const condFont = "'Barlow Condensed', 'Inter', sans-serif";
    const modeTitle = showRoster ? "TEAM ROSTER" : "OFFICIAL SLOT LIST";
    const groupText =
      tournament.splitEnabled && groupFilter !== "all"
        ? groupFilter === "final"
          ? "FINAL"
          : `GROUP ${groupFilter}`
        : "";
    const headerTitle = (tournament.name || "SCRIMS").toUpperCase();
    const titleSize = isWide
      ? headerTitle.length > 20 ? "15px" : "18px"
      : headerTitle.length > 22 ? "16px" : headerTitle.length > 14 ? "19px" : "22px";

    const renderPosterHeader = () => (
      <div style={{ flexShrink: 0, marginBottom: isWide ? "4px" : "6px" }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", minHeight: "12px", marginBottom: isWide ? "1px" : "3px" }}>
          <span style={{ fontSize: "6px", fontWeight: 600, color: "rgba(255,255,255,0.88)", minWidth: "48px" }}>
            {posterMeta.weekDay.trim()}
          </span>
          <div style={{ textAlign: "center", flex: 1, padding: "0 4px" }}>
            {posterMeta.organiser.trim() && (
              <>
                <div style={{ fontSize: "7.5px", fontWeight: 700, color: "#ffffff", lineHeight: 1.05 }}>
                  {posterMeta.organiser.trim()}
                </div>
                <div style={{ fontSize: "4.5px", fontWeight: 700, letterSpacing: "0.28em", color: "rgba(224,242,254,0.75)", marginTop: "1px" }}>
                  PRESENTS
                </div>
              </>
            )}
          </div>
          <div style={{ minWidth: "48px", display: "flex", justifyContent: "flex-end" }}>
            {groupText && (
              <span style={{ fontSize: "5.5px", fontWeight: 800, color: t.badgeText, background: t.badgeBg, borderRadius: "3px", padding: "1px 4px", letterSpacing: "0.06em" }}>
                {groupText}
              </span>
            )}
          </div>
        </div>

        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: isWide ? "7px" : "8.5px", fontWeight: 800, letterSpacing: "0.16em", color: "rgba(224,242,254,0.92)", textTransform: "uppercase", lineHeight: 1.1 }}>
            {modeTitle}
          </div>
          <div
            style={{
              fontFamily: condFont,
              fontSize: titleSize,
              fontWeight: 900,
              color: t.titleColor,
              textShadow: t.titleShadow,
              letterSpacing: "0.02em",
              lineHeight: 0.94,
              marginTop: "1px",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {headerTitle}
          </div>
        </div>
      </div>
    );

    const renderPosterFooter = () => (
      <div style={{ flexShrink: 0, display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginTop: isWide ? "3px" : "5px", minHeight: "10px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          {posterMeta.gameLabel.trim() && (
            <span
              style={{
                fontFamily: condFont,
                fontSize: "7px",
                fontWeight: 900,
                letterSpacing: "0.05em",
                color: "#ffffff",
                textTransform: "uppercase",
                opacity: 0.92,
                lineHeight: 1,
              }}
            >
              {posterMeta.gameLabel.trim()}
            </span>
          )}
          {showRoster && (
            <span style={{ fontSize: "5.5px", fontWeight: 700, color: t.legendText }}>
              · {totalPlayers} Players
            </span>
          )}
        </div>
        <span style={{ fontSize: "6px", fontWeight: 700, letterSpacing: "0.08em", color: t.footerText }}>
          {APP_NAME}
        </span>
      </div>
    );

    const renderBody = () => {
      if (slotAssignments.length === 0) {
        return (
          <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "4px" }}>
            <span style={{ fontSize: "26px" }}>🎯</span>
            <p style={{ color: t.cellText, fontWeight: 700, fontSize: "11px" }}>No teams registered</p>
          </div>
        );
      }

      const total = slotAssignments.length;

      if (showRoster) {
        const playerSlots = Math.max(1, maxPlayers);
        const rFs = total > 16 ? "5px" : total > 12 ? "5.6px" : total > 8 ? "6.2px" : "7px";
        const rGap = total > 14 ? "1.5px" : "2px";
        const slotW = total > 14 ? "14px" : "17px";
        const teamW = isWide ? "66px" : "56px";

        return (
          <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", alignItems: "center", padding: "0 4px 2px", flexShrink: 0, fontSize: "5px", fontWeight: 700, letterSpacing: "0.06em", color: t.headerText, textTransform: "uppercase" }}>
              <span style={{ width: slotW, textAlign: "center" }}>SLOT</span>
              <span style={{ width: teamW, paddingLeft: "4px" }}>TEAM</span>
              {Array.from({ length: playerSlots }, (_, i) => (
                <span key={i} style={{ flex: 1, textAlign: "center" }}>P{i + 1}</span>
              ))}
            </div>
            <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: rGap }}>
              {slotAssignments.map((row, idx) => {
                const players = (row.players ?? []).slice(0, playerSlots);
                const padded = [...players, ...Array(playerSlots - players.length).fill("")];
                return (
                  <div
                    key={row.id}
                    style={{
                      flex: 1,
                      minHeight: 0,
                      display: "flex",
                      alignItems: "center",
                      padding: "0 4px",
                      borderRadius: "4px",
                      background: idx % 2 === 0 ? t.rowEven : t.rowOdd,
                      border: `1px solid ${t.rowBorder}`,
                    }}
                  >
                    <span
                      style={{
                        width: slotW,
                        height: "75%",
                        minHeight: "10px",
                        borderRadius: "2.5px",
                        background: t.badgeBg,
                        color: t.badgeText,
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontFamily: condFont,
                        fontSize: total > 14 ? "6.5px" : "8px",
                        fontWeight: 900,
                        flexShrink: 0,
                      }}
                    >
                      {String(row.slot).padStart(2, "0")}
                    </span>

                    <span style={{ width: teamW, paddingLeft: "4px", fontSize: rFs, fontWeight: 700, color: t.cellText, display: "flex", alignItems: "center", gap: "2px", minWidth: 0 }}>
                      {showLogos && (
                        <span style={{ width: "10px", height: "10px", borderRadius: "2px", background: "#ffffff", display: "inline-flex", alignItems: "center", justifyContent: "center", overflow: "hidden", flexShrink: 0 }}>
                          <TeamLogoImg logo={row.logo} fontSize={rFs} sizePx={8} />
                        </span>
                      )}
                      <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {getSlotTeamLabel(row)}
                      </span>
                    </span>

                    {padded.map((p, pi) => (
                      <span
                        key={pi}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          textAlign: "center",
                          fontSize: rFs,
                          fontWeight: 600,
                          color: p ? t.cellText : "rgba(255,255,255,0.28)",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          padding: "0 1px",
                        }}
                      >
                        {p || "—"}
                      </span>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        );
      }

      const numCols = isWide ? (total > 18 ? 3 : 2) : (total > 12 ? 2 : 1);
      const perCol = Math.ceil(total / numCols);
      const cols: typeof slotAssignments[] = [];
      for (let c = 0; c < numCols; c++) {
        const s = slotAssignments.slice(c * perCol, (c + 1) * perCol);
        if (s.length > 0) cols.push(s);
      }

      const fs = numCols === 1
        ? (perCol > 9 ? "7.8px" : "8.8px")
        : numCols === 2
          ? (perCol > 13 ? "5.8px" : perCol > 10 ? "6.6px" : "7.4px")
          : (perCol > 10 ? "5.2px" : "6px");
      const slotBadgeW = numCols === 1 ? "20px" : numCols === 2 ? "16px" : "14px";
      const slotFs = numCols === 1 ? "9.5px" : numCols === 2 ? "8px" : "7px";
      const logoBox = numCols === 1 ? 14 : numCols === 2 ? 12 : 10;
      const rowGap = perCol > 12 ? "1.5px" : "2.5px";
      const colHeadFs = numCols === 1 ? "5.5px" : "4.8px";

      return (
        <div style={{ flex: 1, minHeight: 0, display: "flex", gap: numCols === 3 ? "4px" : "6px" }}>
          {cols.map((col, ci) => (
            <div key={ci} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", minHeight: 0 }}>
              <div style={{ display: "flex", alignItems: "center", padding: "0 4px 2px", flexShrink: 0, fontSize: colHeadFs, fontWeight: 700, letterSpacing: "0.06em", color: t.headerText, textTransform: "uppercase" }}>
                <span style={{ width: slotBadgeW, textAlign: "center" }}>SLOT</span>
                {showLogos && <span style={{ width: `${logoBox + 5}px`, textAlign: "center" }}>LOGO</span>}
                <span style={{ flex: 1, paddingLeft: "4px" }}>TEAM</span>
              </div>

              <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: rowGap }}>
                {col.map((row, idx) => (
                  <div
                    key={row.id}
                    style={{
                      flex: 1,
                      minHeight: 0,
                      display: "flex",
                      alignItems: "center",
                      padding: "1px 4px",
                      borderRadius: "4.5px",
                      background: idx % 2 === 0 ? t.rowEven : t.rowOdd,
                      border: `1px solid ${t.rowBorder}`,
                      gap: "4px",
                    }}
                  >
                    <span
                      style={{
                        width: slotBadgeW,
                        height: "82%",
                        minHeight: "11px",
                        borderRadius: "3px",
                        background: t.badgeBg,
                        color: t.badgeText,
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontFamily: condFont,
                        fontSize: slotFs,
                        fontWeight: 900,
                        lineHeight: 1,
                        flexShrink: 0,
                      }}
                    >
                      {String(row.slot).padStart(2, "0")}
                    </span>

                    {showLogos && (
                      <span style={{ width: `${logoBox}px`, height: `${logoBox}px`, borderRadius: "2.5px", background: "#ffffff", display: "inline-flex", alignItems: "center", justifyContent: "center", overflow: "hidden", flexShrink: 0 }}>
                        <TeamLogoImg logo={row.logo} fontSize={fs} sizePx={Math.max(8, logoBox - 2)} />
                      </span>
                    )}

                    <span style={{ flex: 1, minWidth: 0, fontSize: fs, fontWeight: 700, color: t.cellText, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {getSlotTeamLabel(row)}
                    </span>

                    {tournament.splitEnabled && groupFilter === "all" && row.group && (
                      <span style={{ fontSize: "5px", fontWeight: 800, color: t.accentColor, background: "rgba(255,255,255,0.08)", borderRadius: "2.5px", padding: "1px 3px", flexShrink: 0 }}>
                        {row.group === "final" ? "F" : row.group}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      );
    };

    return (
      <div className="relative overflow-hidden" style={{ width: "100%", aspectRatio: cardAspect, background: t.bg }}>
        <CardBgImage src={t.bgImage} />
        {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}
        <div className="relative z-10 h-full flex flex-col" style={{ padding: isWide ? "6px 10px" : "9px 10px 7px" }}>
          {renderPosterHeader()}
          {renderBody()}
          {renderPosterFooter()}
        </div>
      </div>
    );
  };

  const renderCard = (t: Theme) => {
    if (t.layout === "poster") return renderPosterCard(t);

    const isLandscape = format === "landscape";
    const sqAspect = format === "poster" ? "4/5" : "1/1";
    const borderDecor = t.layout === "accent-bar" ? { borderLeft: `4px solid ${t.accentColor}` } : t.layout === "bold" ? { border: `2px solid ${t.accentColor}30` } : {};
    const ac = t.accentColor;
    const badgeLabel = tournament.splitEnabled && groupFilter !== "all" ? (groupFilter === "final" ? "Final" : `Group ${groupFilter}`) : "Slot List";
    const content = isLandscape || showRoster ? renderSlotsLandscape(t) : renderSlotsSquare(t);

    if (t.layout === "banner") {
      return (
        <div className="relative overflow-hidden" style={{ width: "100%", aspectRatio: isLandscape ? "16/9" : sqAspect, background: t.bg }}>
          <CardBgImage src={t.bgImage} />
          {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}
          <div className="relative z-10 h-full flex flex-col">
            <div style={{ background: `linear-gradient(90deg,${ac}55 0%,${ac}18 65%,transparent 100%)`, borderBottom: `2px solid ${ac}`, borderLeft: `4px solid ${ac}`, padding: isLandscape ? "3px 8px" : "8px 12px", flexShrink: 0 }}>
              <span style={{ fontSize: isLandscape ? "10px" : "14px", fontWeight: 900, color: t.titleColor, textShadow: t.titleShadow }}>{tournament.name}</span>
              <span style={{ fontSize: isLandscape ? "5.5px" : "7px", color: t.badgeText, fontWeight: 700, marginLeft: "6px", letterSpacing: "0.08em" }}>{badgeLabel}</span>
            </div>
            <div className="flex-1 px-1.5 py-1" style={{ overflow: "hidden", minHeight: 0 }}>
              {content}
            </div>
            <div className="px-1.5 pb-1">{renderFooter(t)}</div>
          </div>
        </div>
      );
    }

    if (t.layout === "split") {
      return (
        <div className="relative overflow-hidden" style={{ width: "100%", aspectRatio: isLandscape ? "16/9" : sqAspect, background: t.bg }}>
          <CardBgImage src={t.bgImage} />
          {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}
          <div className="relative z-10 h-full" style={{ display: "flex" }}>
            <div style={{ width: isLandscape ? "18px" : "26px", flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "center", padding: "4px 0", background: `${ac}25`, borderRight: `1.5px solid ${ac}50` }}>
              <div style={{ width: "1px", height: "8px", background: ac, flexShrink: 0 }} />
              <span style={{ writingMode: "vertical-rl", transform: "rotate(180deg)", color: t.titleColor, fontWeight: 900, fontSize: isLandscape ? "6.5px" : "9px", letterSpacing: "0.1em", flex: 1, display: "flex", alignItems: "center", justifyContent: "center", textTransform: "uppercase" }}>{tournament.name.slice(0, 16)}</span>
              <div style={{ width: "1px", height: "8px", background: ac, flexShrink: 0 }} />
            </div>
            <div className="flex-1 flex flex-col" style={{ padding: isLandscape ? "4px 6px" : "8px 10px", minWidth: 0 }}>
              <div style={{ fontSize: isLandscape ? "5.5px" : "7px", color: t.badgeText, marginBottom: "2px", flexShrink: 0 }}>{badgeLabel}</div>
              <div className="flex-1" style={{ overflow: "hidden", minHeight: 0 }}>
                {content}
              </div>
              {renderFooter(t)}
            </div>
          </div>
        </div>
      );
    }

    if (t.layout === "bold") {
      return (
        <div className="relative overflow-hidden" style={{ width: "100%", aspectRatio: isLandscape ? "16/9" : sqAspect, border: `2px solid ${ac}40`, background: t.bg }}>
          <CardBgImage src={t.bgImage} />
          {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}
          <div className="relative z-10 h-full flex flex-col" style={{ padding: isLandscape ? "4px 8px" : "10px 14px" }}>
            <div style={{ flexShrink: 0, textAlign: "center", marginBottom: isLandscape ? "2px" : "6px", borderBottom: `1px solid ${ac}50`, paddingBottom: "2px" }}>
              <span style={{ fontSize: isLandscape ? "11px" : "15px", fontWeight: 900, color: t.titleColor, textShadow: t.titleShadow, letterSpacing: "0.06em" }}>{tournament.name}</span>
              <span style={{ fontSize: isLandscape ? "5.5px" : "7px", color: ac, display: "block", fontWeight: 700, letterSpacing: "0.08em" }}>{badgeLabel}</span>
            </div>
            <div className="flex-1" style={{ overflow: "hidden", minHeight: 0 }}>
              {content}
            </div>
            {renderFooter(t)}
          </div>
        </div>
      );
    }

    if (t.layout === "minimal") {
      return (
        <div className="relative overflow-hidden" style={{ width: "100%", aspectRatio: isLandscape ? "16/9" : sqAspect, background: t.bg }}>
          <CardBgImage src={t.bgImage} />
          {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}
          <div className="relative z-10 h-full flex flex-col" style={{ padding: isLandscape ? "5px 8px" : "12px 14px" }}>
            <div style={{ flexShrink: 0, marginBottom: isLandscape ? "3px" : "5px" }}>
              <span style={{ fontSize: isLandscape ? "9.5px" : "12px", fontWeight: 700, color: t.titleColor, textTransform: "uppercase", letterSpacing: "0.06em", opacity: 0.85 }}>{tournament.name}</span>
              <div style={{ height: "0.5px", background: `${ac}60`, margin: "2px 0 1px" }} />
              <span style={{ fontSize: isLandscape ? "5.5px" : "7px", color: t.legendText }}>{badgeLabel}</span>
            </div>
            <div className="flex-1" style={{ overflow: "hidden", minHeight: 0 }}>
              {content}
            </div>
            {renderFooter(t)}
          </div>
        </div>
      );
    }

    if (t.layout === "accent-bar") {
      return (
        <div className="relative overflow-hidden" style={{ width: "100%", aspectRatio: isLandscape ? "16/9" : sqAspect, borderLeft: `4px solid ${ac}`, background: t.bg }}>
          <CardBgImage src={t.bgImage} />
          {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}
          <div className="absolute inset-0" style={{ background: `linear-gradient(90deg,${ac}18 0%,transparent 50%)` }} />
          <div className="relative z-10 h-full flex flex-col" style={{ padding: isLandscape ? "4px 8px" : "10px 12px" }}>
            <div style={{ flexShrink: 0, marginBottom: isLandscape ? "3px" : "5px", textAlign: "center" }}>
              <span style={{ display: "inline-block", background: ac, borderRadius: "5px", padding: isLandscape ? "1.5px 8px" : "3px 12px", fontSize: isLandscape ? "9.5px" : "12px", fontWeight: 900, color: "#000" }}>{tournament.name}</span>
              <span style={{ display: "block", fontSize: isLandscape ? "5.5px" : "7px", color: t.badgeText, marginTop: "1px" }}>{badgeLabel}</span>
            </div>
            <div className="flex-1" style={{ overflow: "hidden", minHeight: 0 }}>
              {content}
            </div>
            {renderFooter(t)}
          </div>
        </div>
      );
    }

    if (t.layout === "compact") {
      return (
        <div className="relative overflow-hidden" style={{ width: "100%", aspectRatio: isLandscape ? "16/9" : sqAspect, border: `1px solid ${ac}25`, background: t.bg }}>
          <CardBgImage src={t.bgImage} />
          {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}
          <div className="relative z-10 h-full flex flex-col" style={{ padding: isLandscape ? "4px 6px" : "8px 10px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: isLandscape ? "2px" : "4px", flexShrink: 0, borderBottom: `1px solid ${ac}30`, paddingBottom: "2px", fontFamily: "monospace" }}>
              <div>
                <span style={{ color: t.titleColor, fontWeight: 900, fontSize: isLandscape ? "8.5px" : "11px" }}>{tournament.name}</span>
                <span style={{ color: t.legendText, fontSize: isLandscape ? "5.5px" : "7px", marginLeft: "4px" }}>{badgeLabel}</span>
              </div>
              <span style={{ color: ac, fontSize: isLandscape ? "8.5px" : "11px", fontWeight: 900, border: `1px solid ${ac}50`, padding: "0.5px 4px", borderRadius: "3px" }}>{slotAssignments.length}</span>
            </div>
            <div className="flex-1" style={{ overflow: "hidden", minHeight: 0 }}>
              {content}
            </div>
            {renderFooter(t)}
          </div>
        </div>
      );
    }

    return (
      <div className="relative overflow-hidden" style={{ width: "100%", aspectRatio: isLandscape ? "16/9" : sqAspect, background: t.bg, ...borderDecor }}>
        <CardBgImage src={t.bgImage} />
        {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}
        <div className="relative z-10 h-full flex flex-col" style={{ padding: isLandscape ? "5px 8px" : "10px 12px" }}>
          <div className="flex items-center justify-between" style={{ marginBottom: isLandscape ? "3px" : "6px", flexShrink: 0 }}>
            <span style={{ fontSize: isLandscape ? "10.5px" : "14px", fontWeight: 900, color: t.titleColor, textShadow: t.titleShadow }}>{tournament.name}</span>
            <span style={{ fontSize: isLandscape ? "6px" : "8px", fontWeight: 700, color: t.badgeText, background: t.badgeBg, border: `1px solid ${t.badgeBorder}`, borderRadius: "3px", padding: "0.5px 4px", flexShrink: 0 }}>{badgeLabel}</span>
          </div>
          <div className="flex-1" style={{ overflow: "hidden", minHeight: 0 }}>
            {content}
          </div>
          {renderFooter(t)}
        </div>
      </div>
    );
  };

  return (
    <PosterModalShell
      title="Slot list"
      onClose={onClose}
      headerRight={
        tournament.splitEnabled ? (
          <GroupFilterDropdown
            value={groupFilter}
            onChange={setGroupFilter}
            groupCount={tournament.groupCount ?? 2}
            showFinal={tournament.teams.some((t) => t.group === "final")}
          />
        ) : undefined
      }
      format={format}
      onFormatChange={setFormat}
      nameMode={nameMode}
      onNameModeChange={setNameMode}
      showLogos={showLogos}
      onToggleLogos={toggleShowLogos}
      posterMeta={posterMeta}
      onPosterMetaChange={setPosterMeta}
      modeLabel={showRoster ? "Full roster" : "Slot list"}
      modeOptions={[
        { key: "slots", label: "Slot list" },
        { key: "roster", label: "Full roster" },
      ]}
      modeValue={showRoster ? "roster" : "slots"}
      onModeChange={(k) => setShowRoster(k === "roster")}
      moreExtras={
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={() => setShowRoster((v) => !v)}
            className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl border text-xs font-semibold transition-colors ${
              showRoster
                ? "bg-[#2a2138] border-[#c084fc]/45 text-[#e9d5ff]"
                : "bg-white/[0.04] border-white/10 text-white/75"
            }`}
          >
            <span className="flex items-center gap-2">
              <Users className="h-3.5 w-3.5" />
              Show Full Player Roster
            </span>
            {showRoster && <Check className="h-3.5 w-3.5" />}
          </button>

          <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10">
            <span className="text-xs font-semibold text-white/80">Start Slot Number</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const cur = parseInt(startSlotStr, 10) || 1;
                  setStartSlotStr(String(Math.max(1, cur - 1)));
                }}
                className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 active:scale-95 text-white text-sm font-bold flex items-center justify-center"
              >
                -
              </button>
              <input
                type="number"
                value={startSlotStr}
                onChange={(e) => setStartSlotStr(e.target.value)}
                onBlur={() => {
                  const num = parseInt(startSlotStr, 10);
                  if (!num || num < 1) setStartSlotStr("1");
                  else setStartSlotStr(String(num));
                }}
                className="w-10 bg-white/10 border border-white/15 rounded-lg text-xs font-bold text-white text-center focus:outline-none focus:border-[#c084fc]/60 py-1"
                min={1}
              />
              <button
                type="button"
                onClick={() => {
                  const cur = parseInt(startSlotStr, 10) || 1;
                  setStartSlotStr(String(cur + 1));
                }}
                className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 active:scale-95 text-white text-sm font-bold flex items-center justify-center"
              >
                +
              </button>
            </div>
          </div>
        </div>
      }
      exportFileName={`${tournament.name || "slots"}-${showRoster ? "roster" : "list"}.png`}
      shareTitle={tournament.name || "Slot List"}
      renderCard={(theme) => renderCard(theme)}
    />
  );
}
