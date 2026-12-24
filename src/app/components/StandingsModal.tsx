"use client";
import { useState, useEffect } from "react";
import { Tournament, StandingRow } from "@/lib/types";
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
  standings: StandingRow[];
  standingsTab: "table" | "warhead" | "fraggers";
  groupFilter: string;
  setGroupFilter: (v: string) => void;
  onClose: () => void;
}

export default function StandingsModal({ tournament, standings, standingsTab, groupFilter, setGroupFilter, onClose }: Props) {
  const [activeTab, setActiveTab] = useState<"table" | "warhead" | "fraggers">(standingsTab);
  const [format, setFormat] = useState<PosterFormat>("poster");
  const [showLogos, toggleShowLogos] = useShowTeamLogosPreference();
  const [nameMode, setNameMode] = useTeamNameModePreference();
  const [posterMeta, setPosterMeta] = usePosterMetaPreference();

  useEffect(() => {
    setActiveTab(standingsTab);
  }, [standingsTab]);

  // Group-aware filtering & fallback to registered teams if no matches/pasted data yet
  const activeTeams = tournament.teams.filter(
    (t) => !t.out && (!tournament.splitEnabled || groupFilter === "all" || t.group === groupFilter)
  );

  const rawFilteredStandings = tournament.splitEnabled && groupFilter !== "all"
    ? standings.filter(row => { const team = tournament.teams.find(t => t.id === row.teamId); return team?.group === groupFilter; })
    : standings;

  const filteredStandings: StandingRow[] = rawFilteredStandings.length > 0
    ? rawFilteredStandings
    : activeTeams.map((team) => ({
        teamId: team.id,
        teamName: team.name,
        group: team.group || "—",
        players: team.players ?? [],
        totalPoints: 0,
        chickenDinners: 0,
        placementPoints: 0,
        totalKills: 0,
        lastMatchPosition: 0,
        positions: [],
        matchCount: 0,
      }));

  // Logo + team tag lookup by teamId
  const teamMap = new Map(tournament.teams.map(t => [t.id, t]));
  const logoMap = new Map<string, string>();
  tournament.teams.forEach(t => { if (t.logo) logoMap.set(t.id, t.logo); });
  const getDisplayTeamName = (teamId: string | undefined, fallbackName: string, sliceFallback = false): string => {
    const resolved = resolveTeamDisplayLabel(teamId ? teamMap.get(teamId) : undefined, fallbackName, nameMode);
    return sliceFallback && nameMode === "full" ? resolved.slice(0, 7) : resolved;
  };
  const teamLogo = (teamId: string | undefined, size: string) => {
    if (!showLogos) return null;
    return <TeamLogoImg logo={teamId ? logoMap.get(teamId) : undefined} fontSize={size} />;
  };
  const warheadData = [...filteredStandings].sort((a, b) => b.totalKills - a.totalKills);

  const filteredTeamIds = tournament.splitEnabled && groupFilter !== "all"
    ? new Set(tournament.teams.filter(t => t.group === groupFilter).map(t => t.id))
    : null;

  const killMap = new Map<string, number>();
  tournament.geminiData?.groups.forEach((group) => {
    if (filteredTeamIds) {
      const assignedTeamId = tournament.assignments?.[group.group];
      if (assignedTeamId && !filteredTeamIds.has(assignedTeamId)) return;
    }
    group.matches.forEach((match) => Object.entries(match.playerKills).forEach(([p, k]) => killMap.set(p, (killMap.get(p) || 0) + k)));
  });
  let topFraggers = [...killMap.entries()].map(([name, kills]) => ({ name, kills })).sort((a, b) => b.kills - a.kills).slice(0, 20);
  if (topFraggers.length === 0) {
    const playerList: { name: string; kills: number }[] = [];
    activeTeams.forEach((t) => {
      (t.players ?? []).forEach((p) => {
        if (p && p.trim()) playerList.push({ name: p.trim(), kills: 0 });
      });
    });
    topFraggers = playerList.length > 0
      ? playerList.slice(0, 20)
      : activeTeams.map(t => ({ name: t.name, kills: 0 })).slice(0, 20);
  }

  // Helpers
  const groupSuffix = tournament.splitEnabled && groupFilter !== "all" ? ` · ${groupFilter === "final" ? "Final" : `Group ${groupFilter}`}` : "";
  const badgeLabel = (activeTab === "table" ? "🏆 Overall Rankings" : activeTab === "warhead" ? "💀 Team Kills" : "🔫 Top Fraggers") + groupSuffix;

  const renderTitle = (t: Theme) => {
    const titleProps = { name: tournament.name, badge: badgeLabel, count: filteredStandings.length };
    switch (t.layout) {
      case "banner": return <div className="mb-2"><div style={{ borderLeft: `4px solid ${t.accentColor}`, paddingLeft: "12px" }}><h2 className="text-lg font-black tracking-wider uppercase" style={{ color: t.titleColor, textShadow: t.titleShadow }}>{titleProps.name}</h2><span className="text-[9px] font-bold uppercase tracking-widest" style={{ color: t.accentColor }}>{titleProps.badge}</span></div></div>;
      case "bold": return <div className="text-center mb-2"><h2 className="text-xl font-black tracking-widest uppercase" style={{ color: t.titleColor, textShadow: t.titleShadow, letterSpacing: "0.15em" }}>{titleProps.name}</h2><div className="mt-1 flex items-center justify-center gap-3"><div className="h-0.5 w-8" style={{ background: t.accentColor }} /><span className="text-[9px] font-black uppercase tracking-widest" style={{ color: t.accentColor }}>{titleProps.badge}</span><div className="h-0.5 w-8" style={{ background: t.accentColor }} /></div></div>;
      case "minimal": return <div className="mb-2"><h2 className="text-sm font-bold tracking-wider uppercase" style={{ color: t.titleColor, opacity: 0.7 }}>{titleProps.name}</h2><span className="text-[8px] font-medium uppercase tracking-widest" style={{ color: t.legendText }}>{titleProps.badge}</span></div>;
      case "accent-bar": return <div className="text-center mb-2"><div className="inline-block px-4 py-1.5 rounded-lg mb-1" style={{ background: t.accentColor }}><h2 className="text-sm font-black tracking-wide" style={{ color: "#000", textShadow: "none" }}>{titleProps.name}</h2></div><div><span className="text-[9px] font-semibold" style={{ color: t.badgeText }}>{titleProps.badge}</span></div></div>;
      case "compact": return <div className="flex items-center justify-between mb-2"><div><h2 className="text-sm font-bold" style={{ color: t.titleColor, textShadow: t.titleShadow }}>{titleProps.name}</h2><span className="text-[7px] font-semibold uppercase tracking-wider" style={{ color: t.legendText }}>{titleProps.badge}</span></div><div className="px-2 py-1 rounded-md" style={{ background: t.badgeBg, border: `1px solid ${t.badgeBorder}` }}><span className="text-[10px] font-black" style={{ color: t.accentColor }}>{titleProps.count}</span></div></div>;
      case "split": return <div className="text-center mb-2"><h2 className="text-base font-bold italic tracking-wide" style={{ color: t.titleColor, textShadow: t.titleShadow }}>{titleProps.name}</h2><div className="mt-1 inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full" style={{ background: t.badgeBg, border: `1px solid ${t.badgeBorder}` }}><span className="text-[9px] font-semibold" style={{ color: t.badgeText }}>{titleProps.badge}</span></div></div>;
      default: return <div className="text-center mb-2"><h2 className="text-base font-bold tracking-wide" style={{ color: t.titleColor, textShadow: t.titleShadow }}>{titleProps.name}</h2><div className="mt-1 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full" style={{ background: t.badgeBg, border: `1px solid ${t.badgeBorder}` }}><span className="text-[9px] font-semibold" style={{ color: t.badgeText }}>{titleProps.badge}</span></div></div>;
    }
  };

  // ── SQUARE: 7 fully distinct layout styles ───────────────────────────
  const renderTableSquare = (t: Theme) => {
    if (filteredStandings.length === 0) return <div className="flex flex-col items-center justify-center py-12 gap-2"><span style={{ fontSize: "36px" }}>📊</span><p style={{ color: t.cellText, fontWeight: 700, fontSize: "14px" }}>No standings yet</p></div>;
    const total = filteredStandings.length;
    const perCol = Math.ceil(total / 2);
    const cols: typeof filteredStandings[] = [];
    for (let c = 0; c < 2; c++) { const s = filteredStandings.slice(c * perCol, (c + 1) * perCol); if (s.length > 0) cols.push(s); }

    const ac = t.accentColor;
    const isBoldLyt = t.layout === "bold";
    // Font/size scaling (same logic as before — unchanged)
    const fs       = perCol > 12 ? "7px"   : perCol > 9 ? "7.5px" : perCol > 7 ? "8px"   : "9px";
    const scoreFs  = perCol > 12 ? "7.5px" : perCol > 9 ? "8px"   : perCol > 7 ? "9px"   : "10px";
    const rankSize = perCol > 12 ? "11px"  : perCol > 9 ? "12px"  : perCol > 7 ? "14px"  : isBoldLyt ? "20px" : "16px";
    const rankFs   = perCol > 12 ? "5.5px" : perCol > 9 ? "6px"   : perCol > 7 ? "7px"   : isBoldLyt ? "9px"  : "8px";
    const hPad     = perCol > 12 ? "1px 2px" : perCol > 9 ? "2px 3px" : "3px 4px";
    const hFs      = perCol > 12 ? "5px"   : perCol > 9 ? "5.5px" : "6px";
    const rowPad   = perCol > 12 ? "1px 2px" : perCol > 9 ? "1px 3px" : perCol > 7 ? "2px 3px" : "3px 4px";
    const getRankBg   = (_r: number) => t.rankDefault;
    const getRankText = (_r: number) => t.rankDefaultText;
    const dinCol      = (n: number) => n > 0 ? "#facc15" : "rgba(255,255,255,0.15)";
    const maxScore    = filteredStandings[0]?.totalPoints || 1;
    const maxPtsDigits = Math.max(1, ...filteredStandings.map(r => String(r.totalPoints).length));
    const tColWidth    = maxPtsDigits >= 3 ? "20px" : maxPtsDigits === 2 ? "15px" : "12px";

    // ── banner: HUD/radar overlay — gradient rows, left stripe, plain rank number ──
    if (t.layout === "banner") return (
      <div style={{ display: "flex", gap: "4px", height: "100%", flex: 1, minHeight: 0 }}>
        {cols.map((col, ci) => (
          <div key={ci} style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", alignItems: "center", padding: hPad, borderBottom: `1px solid ${ac}50`, marginBottom: "1px", fontFamily: "monospace", flexShrink: 0 }}>
              <span style={{ width: "16px", fontSize: hFs, fontWeight: 800, textAlign: "center", color: ac }}>#</span>
              <span style={{ flex: 1, fontSize: hFs, fontWeight: 700, letterSpacing: "0.08em", color: t.headerText }}>TEAM</span>
              <span style={{ width: "14px", fontSize: hFs, textAlign: "center", color: t.headerText }}>🍗</span>
              <span style={{ width: "16px", fontSize: hFs, textAlign: "center", color: t.headerText }}>PP</span>
              <span style={{ width: "16px", fontSize: hFs, textAlign: "center", color: t.headerText }}>MP</span>
              <span style={{ width: "16px", fontSize: hFs, textAlign: "center", color: t.headerText }}>K</span>
              <span style={{ width: tColWidth, fontSize: hFs, textAlign: "center", color: ac, fontWeight: 800 }}>T</span>
            </div>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
              {col.map((row, idx) => { const rank = ci * perCol + idx + 1; return (
                <div key={row.teamId} style={{ flex: 1, display: "flex", alignItems: "center", padding: rowPad, borderBottom: idx < col.length - 1 ? `1px solid ${t.rowBorder}` : "none", background: `linear-gradient(90deg,${ac}0c 0%,transparent 72%)`, position: "relative", minHeight: 0 }}>
                  <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: "2px", background: `${ac}28`, borderRadius: "0 1px 1px 0" }} />
                  <span style={{ width: "16px", textAlign: "center", color: t.rankDefaultText, fontSize: scoreFs, fontWeight: 900, fontFamily: "monospace" }}>{rank}</span>
                  <span style={{ flex: 1, minWidth: 0, color: t.cellText, fontSize: fs, fontWeight: 700, paddingLeft: "3px", display: "flex", alignItems: "center", gap: "3px" }}>{teamLogo(row.teamId, fs)}<span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{getDisplayTeamName(row.teamId, row.teamName, true)}</span></span>
                  <span style={{ width: "14px", textAlign: "center", fontSize: fs, fontFamily: "monospace", color: dinCol(row.chickenDinners) }}>{row.chickenDinners}</span>
                  <span style={{ width: "16px", textAlign: "center", color: t.cellText, fontSize: fs, fontFamily: "monospace" }}>{row.placementPoints}</span>
                  <span style={{ width: "16px", textAlign: "center", color: t.cellText, fontSize: fs, fontFamily: "monospace", opacity: 0.7 }}>{row.matchCount}</span>
                  <span style={{ width: "16px", textAlign: "center", color: t.cellText, fontSize: fs, fontFamily: "monospace" }}>{row.totalKills}</span>
                  <span style={{ color: ac, fontSize: scoreFs, fontWeight: 900, fontFamily: "monospace", width: tColWidth, textAlign: "center" }}>{row.totalPoints}</span>
                </div>
              ); })}
            </div>
          </div>
        ))}
      </div>
    );

    // ── split: pill-card rows — each row is its own rounded card ──
    if (t.layout === "split") return (
      <div style={{ display: "flex", gap: "4px", height: "100%", flex: 1, minHeight: 0 }}>
        {cols.map((col, ci) => (
          <div key={ci} style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", alignItems: "center", padding: hPad, marginBottom: "2px", flexShrink: 0 }}>
              <span style={{ width: "16px", fontSize: hFs, fontWeight: 800, textAlign: "center", color: t.headerText }}>#</span>
              <span style={{ flex: 1, fontSize: hFs, fontWeight: 800, color: t.headerText }}>Team</span>
              <span style={{ width: "14px", fontSize: hFs, textAlign: "center", color: t.headerText }}>🍗</span>
              <span style={{ width: "16px", fontSize: hFs, textAlign: "center", color: t.headerText }}>PP</span>
              <span style={{ width: "16px", fontSize: hFs, textAlign: "center", color: t.headerText }}>MP</span>
              <span style={{ width: "16px", fontSize: hFs, textAlign: "center", color: t.headerText }}>K</span>
              <span style={{ width: tColWidth, fontSize: hFs, textAlign: "center", color: ac }}>T</span>
            </div>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "2px", minHeight: 0 }}>
              {col.map((row, idx) => { const rank = ci * perCol + idx + 1; return (
                <div key={row.teamId} style={{ flex: 1, display: "flex", alignItems: "center", padding: rowPad, background: t.tableBg, borderRadius: "5px", border: `1px solid ${t.tableBorder}`, minHeight: 0 }}>
                  <span className="inline-flex items-center justify-center font-black" style={{ width: rankSize, height: rankSize, fontSize: rankFs, background: getRankBg(rank), color: getRankText(rank), borderRadius: "50%", flexShrink: 0, marginRight: "3px" }}>{rank}</span>
                  <span style={{ flex: 1, minWidth: 0, color: t.cellText, fontSize: fs, fontWeight: 700, display: "flex", alignItems: "center", gap: "3px" }}>{teamLogo(row.teamId, fs)}<span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{getDisplayTeamName(row.teamId, row.teamName, true)}</span></span>
                  <span style={{ width: "14px", textAlign: "center", fontSize: fs, fontFamily: "monospace", color: dinCol(row.chickenDinners) }}>{row.chickenDinners}</span>
                  <span style={{ width: "16px", textAlign: "center", color: t.cellText, fontSize: fs, fontFamily: "monospace" }}>{row.placementPoints}</span>
                  <span style={{ width: "16px", textAlign: "center", color: t.cellText, fontSize: fs, fontFamily: "monospace", opacity: 0.7 }}>{row.matchCount}</span>
                  <span style={{ width: "16px", textAlign: "center", color: t.cellText, fontSize: fs, fontFamily: "monospace" }}>{row.totalKills}</span>
                  <span style={{ color: ac, fontSize: scoreFs, fontWeight: 900, fontFamily: "monospace", width: tColWidth, textAlign: "center" }}>{row.totalPoints}</span>
                </div>
              ); })}
            </div>
          </div>
        ))}
      </div>
    );

    // ── bold: brutalist — circle badges, top-3 left border, uniform rows ──
    if (t.layout === "bold") return (
      <div style={{ display: "flex", gap: "6px", height: "100%", flex: 1, minHeight: 0 }}>
        {cols.map((col, ci) => (
          <div key={ci} className="flex-1 overflow-hidden" style={{ borderRadius: "12px", backgroundColor: t.tableBg, border: `2px solid ${ac}38`, display: "flex", flexDirection: "column" }}>
            <div style={{ background: `linear-gradient(135deg,${ac}25,${ac}08)`, borderBottom: `2px solid ${ac}60`, padding: hPad, display: "flex", alignItems: "center", flexShrink: 0 }}>
              <span style={{ width: rankSize, fontSize: hFs, fontWeight: 900, textAlign: "center", color: ac }}>★</span>
              <span style={{ flex: 1, fontSize: hFs, fontWeight: 900, textTransform: "uppercase", letterSpacing: "0.08em", color: t.headerText }}>Team</span>
              <span style={{ width: "14px", fontSize: hFs, textAlign: "center", color: t.headerText }}>🍗</span>
              <span style={{ width: "16px", fontSize: hFs, textAlign: "center", color: t.headerText }}>PP</span>
              <span style={{ width: "16px", fontSize: hFs, textAlign: "center", color: t.headerText }}>MP</span>
              <span style={{ width: "16px", fontSize: hFs, textAlign: "center", color: t.headerText }}>K</span>
              <span style={{ width: tColWidth, fontSize: hFs, textAlign: "center", color: ac, fontWeight: 900 }}>T</span>
            </div>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
              {col.map((row, idx) => { const rank = ci * perCol + idx + 1; return (
                <div key={row.teamId} style={{ flex: 1, display: "flex", alignItems: "center", padding: rowPad, borderBottom: idx < col.length - 1 ? `1px solid ${t.rowBorder}` : "none", background: t.rowEven, minHeight: 0 }}>
                  <span className="inline-flex items-center justify-center font-black" style={{ width: rankSize, height: rankSize, fontSize: rankFs, background: getRankBg(rank), color: getRankText(rank), borderRadius: "50%", flexShrink: 0, marginRight: "3px" }}>{rank}</span>
                  <span style={{ flex: 1, minWidth: 0, color: t.cellText, fontSize: fs, fontWeight: 700, display: "flex", alignItems: "center", gap: "3px" }}>{teamLogo(row.teamId, fs)}<span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{getDisplayTeamName(row.teamId, row.teamName, true)}</span></span>
                  <span style={{ width: "14px", textAlign: "center", fontSize: fs, fontFamily: "monospace", color: dinCol(row.chickenDinners) }}>{row.chickenDinners}</span>
                  <span style={{ width: "16px", textAlign: "center", color: t.cellText, fontSize: fs, fontFamily: "monospace" }}>{row.placementPoints}</span>
                  <span style={{ width: "16px", textAlign: "center", color: t.cellText, fontSize: fs, fontFamily: "monospace", opacity: 0.7 }}>{row.matchCount}</span>
                  <span style={{ width: "16px", textAlign: "center", color: t.cellText, fontSize: fs, fontFamily: "monospace" }}>{row.totalKills}</span>
                  <span style={{ color: ac, fontSize: scoreFs, fontWeight: 900, fontFamily: "monospace", width: tColWidth, textAlign: "center" }}>{row.totalPoints}</span>
                </div>
              ); })}
            </div>
          </div>
        ))}
      </div>
    );

    // ── minimal: terminal clean — 01. numbering, no box, hairline dividers ──
    if (t.layout === "minimal") return (
      <div style={{ display: "flex", gap: "8px", height: "100%", flex: 1, minHeight: 0 }}>
        {cols.map((col, ci) => (
          <div key={ci} style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", alignItems: "center", padding: hPad, borderBottom: `0.5px solid ${ac}55`, marginBottom: "1px", flexShrink: 0 }}>
              <span style={{ width: "20px", fontSize: hFs, color: t.legendText, fontFamily: "monospace" }}>#</span>
              <span style={{ flex: 1, fontSize: hFs, color: t.legendText, letterSpacing: "0.06em" }}>TEAM</span>
              <span style={{ width: "14px", fontSize: hFs, textAlign: "center", color: t.legendText }}>🍗</span>
              <span style={{ width: "16px", fontSize: hFs, textAlign: "center", color: t.legendText, fontFamily: "monospace" }}>PP</span>
              <span style={{ width: "16px", fontSize: hFs, textAlign: "center", color: t.legendText, fontFamily: "monospace" }}>MP</span>
              <span style={{ width: "16px", fontSize: hFs, textAlign: "center", color: t.legendText, fontFamily: "monospace" }}>K</span>
              <span style={{ width: tColWidth, fontSize: hFs, textAlign: "center", color: ac, fontFamily: "monospace" }}>T</span>
            </div>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
              {col.map((row, idx) => { const rank = ci * perCol + idx + 1; return (
                <div key={row.teamId} style={{ flex: 1, display: "flex", alignItems: "center", padding: rowPad, borderBottom: idx < col.length - 1 ? `0.5px solid ${t.rowBorder}22` : "none", background: "transparent", minHeight: 0 }}>
                  <span style={{ width: "20px", textAlign: "left", color: t.legendText, fontSize: fs, fontWeight: 900, fontFamily: "monospace" }}>{String(rank).padStart(2, "0")}.</span>
                  <span style={{ flex: 1, minWidth: 0, color: t.cellText, fontSize: fs, fontWeight: 500, display: "flex", alignItems: "center", gap: "3px" }}>{teamLogo(row.teamId, fs)}<span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{getDisplayTeamName(row.teamId, row.teamName, true)}</span></span>
                  <span style={{ width: "14px", textAlign: "center", fontSize: fs, fontFamily: "monospace", color: dinCol(row.chickenDinners) }}>{row.chickenDinners}</span>
                  <span style={{ width: "16px", textAlign: "center", color: t.cellText, fontSize: fs, fontFamily: "monospace" }}>{row.placementPoints}</span>
                  <span style={{ width: "16px", textAlign: "center", color: t.cellText, fontSize: fs, fontFamily: "monospace", opacity: 0.55 }}>{row.matchCount}</span>
                  <span style={{ width: "16px", textAlign: "center", color: t.cellText, fontSize: fs, fontFamily: "monospace" }}>{row.totalKills}</span>
                  <span style={{ color: t.cellText, fontSize: scoreFs, fontWeight: 900, fontFamily: "monospace", width: tColWidth, textAlign: "center" }}>{row.totalPoints}</span>
                </div>
              ); })}
            </div>
          </div>
        ))}
      </div>
    );

    // ── accent-bar: leaderboard — score bar behind each row ──
    if (t.layout === "accent-bar") return (
      <div style={{ display: "flex", gap: "6px", height: "100%", flex: 1, minHeight: 0 }}>
        {cols.map((col, ci) => (
          <div key={ci} className="flex-1 overflow-hidden" style={{ borderRadius: "8px", backgroundColor: t.tableBg, border: `1px solid ${t.tableBorder}`, display: "flex", flexDirection: "column" }}>
            <div style={{ backgroundColor: t.headerBg, borderBottom: `1px solid ${t.headerBorder}`, padding: hPad, display: "flex", alignItems: "center", flexShrink: 0 }}>
              <span style={{ width: "18px", fontSize: hFs, fontWeight: 800, textAlign: "center", color: t.headerText }}>#</span>
              <span style={{ flex: 1, fontSize: hFs, fontWeight: 800, color: t.headerText }}>Team</span>
              <span style={{ width: "14px", fontSize: hFs, textAlign: "center", color: t.headerText }}>🍗</span>
              <span style={{ width: "16px", fontSize: hFs, textAlign: "center", color: t.headerText }}>PP</span>
              <span style={{ width: "16px", fontSize: hFs, textAlign: "center", color: t.headerText }}>MP</span>
              <span style={{ width: "16px", fontSize: hFs, textAlign: "center", color: t.headerText }}>K</span>
              <span style={{ width: tColWidth, fontSize: hFs, textAlign: "center", color: ac }}>T</span>
            </div>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
              {col.map((row, idx) => { const rank = ci * perCol + idx + 1; const barPct = Math.round((row.totalPoints / maxScore) * 100); return (
                <div key={row.teamId} style={{ flex: 1, display: "flex", alignItems: "center", padding: rowPad, borderBottom: idx < col.length - 1 ? `1px solid ${t.rowBorder}` : "none", background: idx % 2 === 0 ? t.rowEven : t.rowOdd, position: "relative", overflow: "hidden", minHeight: 0 }}>
                  {/* Score progress bar */}
                  <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${barPct}%`, background: `linear-gradient(90deg,${ac}1c 0%,${ac}06 100%)`, pointerEvents: "none" }} />
                  {/* Left accent stripe */}
                  <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: "3px", background: "transparent" }} />
                  <span className="inline-flex items-center justify-center rounded font-black" style={{ width: rankSize, height: rankSize, fontSize: rankFs, background: getRankBg(rank), color: getRankText(rank), flexShrink: 0, marginRight: "3px", marginLeft: "5px", position: "relative" }}>{rank}</span>
                  <span style={{ flex: 1, minWidth: 0, color: t.cellText, fontSize: fs, fontWeight: 700, position: "relative", display: "flex", alignItems: "center", gap: "3px" }}>{teamLogo(row.teamId, fs)}<span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{getDisplayTeamName(row.teamId, row.teamName, true)}</span></span>
                  <span style={{ width: "14px", textAlign: "center", fontSize: fs, fontFamily: "monospace", color: dinCol(row.chickenDinners), position: "relative" }}>{row.chickenDinners}</span>
                  <span style={{ width: "16px", textAlign: "center", color: t.cellText, fontSize: fs, fontFamily: "monospace", position: "relative" }}>{row.placementPoints}</span>
                  <span style={{ width: "16px", textAlign: "center", color: t.cellText, fontSize: fs, fontFamily: "monospace", opacity: 0.7, position: "relative" }}>{row.matchCount}</span>
                  <span style={{ width: "16px", textAlign: "center", color: t.cellText, fontSize: fs, fontFamily: "monospace", position: "relative" }}>{row.totalKills}</span>
                  <span style={{ color: ac, fontSize: scoreFs, fontWeight: 900, fontFamily: "monospace", width: tColWidth, textAlign: "center", position: "relative" }}>{row.totalPoints}</span>
                </div>
              ); })}
            </div>
          </div>
        ))}
      </div>
    );

    // ── compact: military terminal — [01] rank, monospace grid, accent header ──
    if (t.layout === "compact") return (
      <div style={{ display: "flex", gap: "4px", height: "100%", flex: 1, minHeight: 0 }}>
        {cols.map((col, ci) => (
          <div key={ci} className="flex-1 overflow-hidden" style={{ backgroundColor: t.tableBg, border: `1px solid ${t.tableBorder}`, borderRadius: "4px", display: "flex", flexDirection: "column" }}>
            <div style={{ background: `${ac}28`, borderBottom: `1px solid ${ac}`, padding: hPad, display: "flex", alignItems: "center", fontFamily: "monospace", flexShrink: 0 }}>
              <span style={{ width: "24px", fontSize: hFs, fontWeight: 900, textAlign: "center", color: ac }}>RK</span>
              <span style={{ flex: 1, fontSize: hFs, fontWeight: 800, color: t.headerText }}>SQUAD</span>
              <span style={{ width: "14px", fontSize: hFs, textAlign: "center", color: t.headerText }}>🍗</span>
              <span style={{ width: "16px", fontSize: hFs, textAlign: "center", color: t.headerText }}>PP</span>
              <span style={{ width: "16px", fontSize: hFs, textAlign: "center", color: t.headerText }}>MP</span>
              <span style={{ width: "16px", fontSize: hFs, textAlign: "center", color: t.headerText }}>EL</span>
              <span style={{ width: tColWidth, fontSize: hFs, textAlign: "center", color: ac, fontWeight: 900 }}>PTS</span>
            </div>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
              {col.map((row, idx) => { const rank = ci * perCol + idx + 1; return (
                <div key={row.teamId} style={{ flex: 1, display: "flex", alignItems: "center", padding: rowPad, borderBottom: idx < col.length - 1 ? `1px solid ${t.rowBorder}` : "none", background: idx % 2 === 0 ? t.rowEven : t.rowOdd, fontFamily: "monospace", minHeight: 0 }}>
                  <span style={{ width: "24px", textAlign: "center", color: t.rankDefaultText, fontSize: fs, fontWeight: 700 }}>[{String(rank).padStart(2, "0")}]</span>
                  <span style={{ flex: 1, minWidth: 0, color: t.cellText, fontSize: fs, fontWeight: 600, display: "flex", alignItems: "center", gap: "3px" }}>{teamLogo(row.teamId, fs)}<span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{getDisplayTeamName(row.teamId, row.teamName, true)}</span></span>
                  <span style={{ width: "14px", textAlign: "center", fontSize: fs, color: dinCol(row.chickenDinners) }}>{row.chickenDinners}</span>
                  <span style={{ width: "16px", textAlign: "center", color: t.cellText, fontSize: fs }}>{row.placementPoints}</span>
                  <span style={{ width: "16px", textAlign: "center", color: t.cellText, fontSize: fs, opacity: 0.7 }}>{row.matchCount}</span>
                  <span style={{ width: "16px", textAlign: "center", color: t.cellText, fontSize: fs }}>{row.totalKills}</span>
                  <span style={{ color: t.cellText, fontSize: scoreFs, fontWeight: 900, width: tColWidth, textAlign: "center" }}>{row.totalPoints}</span>
                </div>
              ); })}
            </div>
          </div>
        ))}
      </div>
    );

    // ── default: classic glass card — alternating rows, square rank badge ──
    return (
      <div style={{ display: "flex", gap: "6px", height: "100%" }}>
        {cols.map((col, ci) => (
          <div key={ci} className="flex-1 overflow-hidden" style={{ borderRadius: "8px", backgroundColor: t.tableBg, border: `1px solid ${t.tableBorder}`, display: "flex", flexDirection: "column" }}>
            <div style={{ backgroundColor: t.headerBg, borderBottom: `1px solid ${t.headerBorder}`, padding: hPad, display: "flex", alignItems: "center", flexShrink: 0 }}>
              <span style={{ width: "18px", fontSize: hFs, fontWeight: 800, textTransform: "uppercase", textAlign: "center", color: t.headerText }}>#</span>
              <span style={{ flex: 1, fontSize: hFs, fontWeight: 800, textTransform: "uppercase", color: t.headerText }}>Team</span>
              <span style={{ width: "14px", fontSize: hFs, fontWeight: 800, textAlign: "center", color: t.headerText }}>🍗</span>
              <span style={{ width: "16px", fontSize: hFs, fontWeight: 800, textTransform: "uppercase", textAlign: "center", color: t.headerText }}>PP</span>
              <span style={{ width: "16px", fontSize: hFs, fontWeight: 800, textTransform: "uppercase", textAlign: "center", color: t.headerText }}>MP</span>
              <span style={{ width: "16px", fontSize: hFs, fontWeight: 800, textTransform: "uppercase", textAlign: "center", color: t.headerText }}>K</span>
              <span style={{ width: tColWidth, fontSize: hFs, fontWeight: 800, textTransform: "uppercase", textAlign: "center", color: ac }}>T</span>
            </div>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
              {col.map((row, idx) => { const rank = ci * perCol + idx + 1; return (
                <div key={row.teamId} style={{ flex: 1, display: "flex", alignItems: "center", padding: "0 2px", borderBottom: idx < col.length - 1 ? `1px solid ${t.rowBorder}` : "none", background: idx % 2 === 0 ? t.rowEven : t.rowOdd, minHeight: 0 }}>
                  <span className="inline-flex items-center justify-center rounded font-black" style={{ width: rankSize, height: rankSize, fontSize: rankFs, background: getRankBg(rank), color: getRankText(rank), flexShrink: 0, marginRight: "3px" }}>{rank}</span>
                  <span style={{ flex: 1, minWidth: 0, color: t.cellText, fontSize: fs, fontWeight: 700, display: "flex", alignItems: "center", gap: "3px" }}>{teamLogo(row.teamId, fs)}<span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{getDisplayTeamName(row.teamId, row.teamName, true)}</span></span>
                  <span style={{ width: "14px", textAlign: "center", fontSize: fs, fontWeight: 700, fontFamily: "monospace", color: dinCol(row.chickenDinners) }}>{row.chickenDinners}</span>
                  <span style={{ width: "16px", textAlign: "center", color: t.cellText, fontSize: fs, fontWeight: 600, fontFamily: "monospace" }}>{row.placementPoints}</span>
                  <span style={{ width: "16px", textAlign: "center", color: t.cellText, fontSize: fs, fontWeight: 600, fontFamily: "monospace", opacity: 0.7 }}>{row.matchCount}</span>
                  <span style={{ width: "16px", textAlign: "center", color: t.cellText, fontSize: fs, fontWeight: 600, fontFamily: "monospace" }}>{row.totalKills}</span>
                  <span style={{ color: ac, fontSize: scoreFs, fontWeight: 900, fontFamily: "monospace", width: tColWidth, textAlign: "center" }}>{row.totalPoints}</span>
                </div>
              ); })}
            </div>
          </div>
        ))}
      </div>
    );
  };

  // ── LANDSCAPE: full names, dynamic cols, tight sizing ────────────────
  const renderTableLandscape = (t: Theme) => {
    if (filteredStandings.length === 0) return <div className="flex flex-col items-center justify-center py-12 gap-2"><span style={{ fontSize: "36px" }}>📊</span><p style={{ color: t.cellText, fontWeight: 700, fontSize: "14px" }}>No standings yet</p></div>;
    const total = filteredStandings.length;
    const numCols = 2;
    const perCol = Math.ceil(total / numCols);
    const cols: typeof filteredStandings[] = [];
    for (let c = 0; c < numCols; c++) { const s = filteredStandings.slice(c * perCol, (c + 1) * perCol); if (s.length > 0) cols.push(s); }
    const isBold = t.layout === "bold", isMinimal = t.layout === "minimal", isAccentBar = t.layout === "accent-bar";
    const fs       = perCol > 14 ? "5px"   : perCol > 11 ? "5.5px" : perCol > 8 ? "6.2px" : perCol > 5 ? "7px"   : "8px";
    const scoreFs  = perCol > 14 ? "5.2px" : perCol > 11 ? "6px"   : perCol > 8 ? "6.8px" : perCol > 5 ? "7.5px" : "8.5px";
    const rankSize = perCol > 14 ? "9px"   : perCol > 11 ? "10px"  : perCol > 8 ? "11px"  : perCol > 5 ? "13px"  : "15px";
    const rankFs   = perCol > 14 ? "4.5px" : perCol > 11 ? "5px"   : perCol > 8 ? "5.5px" : perCol > 5 ? "6.5px" : "7.5px";
    const headerPad = perCol > 11 ? "1px 2px" : "1.5px 3px";
    const headerFs  = perCol > 11 ? "5px" : "6px";
    const show3cols = false;
    const maxPtsDigits = Math.max(1, ...filteredStandings.map(r => String(r.totalPoints).length));
    const tColWidth    = maxPtsDigits >= 3 ? "16px" : maxPtsDigits === 2 ? "13px" : "11px";
    const getRankBg = (_r: number) => t.rankDefault;
    const getRankText = (_r: number) => t.rankDefaultText;
    const hTextColor = isMinimal ? t.legendText : t.headerText;
    return (
      <div style={{ display: "flex", gap: "3px", height: "100%", flex: 1, minHeight: 0 }}>
        {cols.map((col, ci) => (
          <div key={ci} style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column", borderRadius: "6px", backgroundColor: isMinimal ? "transparent" : t.tableBg, border: isMinimal ? "none" : isBold ? `2px solid ${t.accentColor}` : `1px solid ${t.tableBorder}` }}>
            <div style={{ flexShrink: 0, backgroundColor: isMinimal ? "transparent" : t.headerBg, borderBottom: `1px solid ${t.headerBorder}`, padding: headerPad, display: "flex", alignItems: "center" }}>
              <span style={{ width: rankSize, fontSize: headerFs, fontWeight: 800, textAlign: "center", color: hTextColor }}>#</span>
              <span style={{ flex: 1, fontSize: headerFs, fontWeight: 800, textTransform: "uppercase", color: hTextColor }}>Team</span>
              {!show3cols && <span style={{ width: "13px", fontSize: headerFs, fontWeight: 800, textAlign: "center", color: hTextColor }}>🍗</span>}
              <span style={{ width: "14px", fontSize: headerFs, fontWeight: 800, textAlign: "center", color: hTextColor }}>PP</span>
              {!show3cols && <span style={{ width: "13px", fontSize: headerFs, fontWeight: 800, textAlign: "center", color: hTextColor }}>K</span>}
              <span style={{ width: tColWidth, fontSize: headerFs, fontWeight: 800, textAlign: "center", color: t.accentColor }}>T</span>
            </div>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
              {col.map((row, idx) => {
                const rank = ci * perCol + idx + 1;
                return (
                  <div key={row.teamId} style={{ flex: 1, display: "flex", alignItems: "center", padding: "0 2px", borderBottom: idx < col.length - 1 ? `1px solid ${t.rowBorder}` : "none", background: idx % 2 === 0 ? t.rowEven : t.rowOdd, minHeight: 0 }}>
                    {isAccentBar && <div style={{ width: "2px", alignSelf: "stretch", background: "transparent", marginRight: "2px" }} />}
                    {isMinimal
                      ? <span style={{ width: rankSize, textAlign: "center", color: t.legendText, fontSize: fs, fontWeight: 900, fontFamily: "monospace" }}>{rank}</span>
                      : <span className="inline-flex items-center justify-center rounded font-black" style={{ width: rankSize, height: rankSize, fontSize: rankFs, background: getRankBg(rank), color: getRankText(rank), flexShrink: 0, marginRight: "2px" }}>{rank}</span>
                    }
                    <span style={{ flex: 1, minWidth: 0, color: t.cellText, fontSize: fs, fontWeight: 700, display: "flex", alignItems: "center", gap: "3px" }}>{teamLogo(row.teamId, fs)}<span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{getDisplayTeamName(row.teamId, row.teamName)}</span></span>
                    {!show3cols && <span style={{ width: "13px", textAlign: "center", fontSize: fs, fontFamily: "monospace", color: row.chickenDinners > 0 ? "#facc15" : "rgba(255,255,255,0.15)" }}>{row.chickenDinners}</span>}
                    <span style={{ width: "14px", textAlign: "center", color: t.cellText, fontSize: fs, fontWeight: 600, fontFamily: "monospace" }}>{row.placementPoints}</span>
                    {!show3cols && <span style={{ width: "13px", textAlign: "center", color: t.cellText, fontSize: fs, fontFamily: "monospace" }}>{row.totalKills}</span>}
                    <span style={{ width: tColWidth, textAlign: "center", color: t.accentColor, fontSize: scoreFs, fontWeight: 900, fontFamily: "monospace" }}>{row.totalPoints}</span>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    );
  };



  const renderList = (t: Theme, data: Array<{ teamId?: string; teamName?: string; name?: string; totalKills?: number; kills?: number }>, type: "warhead" | "fraggers") => {
    const medalStyle = (_r: number) => ({ bg: t.rankDefault, color: t.rankDefaultText });
    const icon = type === "warhead" ? "💀" : "🔫";
    if (t.layout === "minimal") {
      return <div>{data.map((item, idx) => { const label = type === "warhead" ? getDisplayTeamName(item.teamId, item.teamName ?? "") : item.name; const val = type === "warhead" ? item.totalKills : item.kills; return <div key={item.teamId ?? label} className="flex items-center" style={{ padding: "5px 8px", borderBottom: `1px solid ${t.rowBorder}20` }}><span style={{ width: "18px", textAlign: "center", color: t.legendText, fontSize: "10px", fontWeight: 900, marginRight: "8px" }}>{idx + 1}</span><span style={{ flex: 1, minWidth: 0, color: t.cellText, fontSize: "11px", fontWeight: 600, display: "flex", alignItems: "center", gap: "5px" }}>{type === "warhead" && teamLogo(item.teamId, "10px")}<span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span></span><span style={{ color: t.cellText, fontSize: "13px", fontWeight: 900, fontFamily: "monospace" }}>{val}</span></div>; })}</div>;
    }
    return (
      <div className="overflow-hidden rounded-xl" style={{ backgroundColor: t.tableBg, border: `1px solid ${t.tableBorder}` }}>
        <div style={{ background: `linear-gradient(90deg,${t.headerBg},transparent)`, padding: "7px 12px", borderBottom: `1px solid ${t.rowBorder}` }}><div style={{ display: "flex", justifyContent: "space-between", fontSize: "8px", fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.08em", color: t.headerText }}><span>Rank · {type === "warhead" ? "Team" : "Player"}</span><span>Kills</span></div></div>
        {data.map((item, idx) => { const m = medalStyle(idx + 1); const label = type === "warhead" ? getDisplayTeamName(item.teamId, item.teamName ?? "") : item.name; const val = type === "warhead" ? item.totalKills : item.kills; return <div key={item.teamId ?? label} style={{ display: "flex", alignItems: "center", gap: "8px", padding: "7px 12px", borderBottom: `1px solid ${t.rowBorder}`, background: idx % 2 === 0 ? t.rowEven : t.rowOdd }}><span style={{ background: m.bg, color: m.color, borderRadius: "6px", width: "22px", height: "22px", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "10px", fontWeight: 900, flexShrink: 0 }}>{idx + 1}</span><span style={{ flex: 1, minWidth: 0, color: t.cellText, fontSize: "12px", fontWeight: 700, display: "flex", alignItems: "center", gap: "6px" }}>{type === "warhead" && teamLogo(item.teamId, "11px")}<span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span></span><span style={{ color: t.cellText, fontSize: "14px", fontWeight: 900, fontFamily: "monospace" }}>{val}</span><span style={{ color: t.legendText, fontSize: "9px" }}>{icon}</span></div>; })}
      </div>
    );
  };

  const renderFooter = (t: Theme) => {
    if (t.layout === "banner") return <div className="mt-1 text-right"><span className="text-[8px] font-bold tracking-widest" style={{ color: t.footerText, opacity: 0.5 }}>By {APP_NAME}</span></div>;
    if (t.layout === "minimal") return <div className="mt-2 pt-1" style={{ borderTop: `1px solid ${t.rowBorder}20` }}><span className="text-[8px] font-medium" style={{ color: t.footerText, opacity: 0.4 }}>{APP_NAME}</span></div>;
    return <div className="mt-2 flex items-center justify-center gap-2 text-[9px]"><div className="h-px w-6" style={{ background: `linear-gradient(to right,transparent,${t.footerAccent})` }} /><span className="font-medium" style={{ color: t.footerText }}>{APP_NAME}</span><div className="h-px w-6" style={{ background: `linear-gradient(to left,transparent,${t.footerAccent})` }} /></div>;
  };

  const renderOniPosterCard = (t: Theme) => {
    const isWide = format === "landscape";
    const condFont = "'Barlow Condensed', 'Inter', sans-serif";
    const pillLabel =
      activeTab === "table"
        ? "POINT TABLE"
        : activeTab === "warhead"
          ? "TEAM KILLS"
          : "TOP FRAGGERS";
    const subTagline =
      activeTab === "table"
        ? "OVERALL STANDINGS"
        : activeTab === "warhead"
          ? "ELIMINATION LEADERS"
          : "PLAYER FRAGGER BOARD";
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

    const totalItems =
      activeTab === "table"
        ? filteredStandings.length
        : activeTab === "warhead"
          ? Math.min(20, warheadData.length)
          : Math.min(20, topFraggers.length);
    const perColEst = Math.ceil(totalItems / 2);
    const cardAspect = (() => {
      if (isWide) return "16/9";
      if (format === "square") return "1/1";
      if (perColEst <= 10) return "4/5";
      const heightRatio = Math.min(1.85, 1.25 + (perColEst - 10) * 0.08);
      return `4/${(4 * heightRatio).toFixed(2)}`;
    })();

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
              <span style={{ fontSize: "5.5px", fontWeight: 900, color: t.badgeText, background: t.badgeBg, borderRadius: "3px", padding: "1px 4px", letterSpacing: "0.06em" }}>
                {groupText}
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
        <div style={{ width: "56%", height: "1.5px", background: "linear-gradient(90deg, transparent, #facc15, transparent)" }} />
        <div style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", minHeight: "10px" }}>
          <span style={{ width: "36px" }} />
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
          <span style={{ width: "36px", textAlign: "right", fontSize: "5.5px", fontWeight: 700, letterSpacing: "0.06em", color: t.footerText }}>
            {APP_NAME}
          </span>
        </div>
      </div>
    );

    const renderOniPanel = () => {
      if (activeTab === "table") {
        if (filteredStandings.length === 0) {
          return (
            <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "4px" }}>
              <span style={{ fontSize: "24px" }}>📊</span>
              <p style={{ color: "#ffffff", fontWeight: 700, fontSize: "10px" }}>No standings yet</p>
            </div>
          );
        }

        const perCol = Math.ceil(filteredStandings.length / 2);
        const cols = [filteredStandings.slice(0, perCol), filteredStandings.slice(perCol)].filter((c) => c.length > 0);
        const tight = perCol > 9 || isWide;
        const rowFs = perCol > 11 ? "5.2px" : perCol > 8 ? "5.6px" : "6px";
        const rankW = tight ? "12px" : "14px";
        const statW = tight ? "11px" : "13px";
        const tpW = tight ? "14px" : "16px";
        const logoPx = perCol > 10 ? 9 : 10;

        return (
          <div style={{ flex: 1, minHeight: 0, display: "flex", gap: "4px" }}>
            {cols.map((col, ci) => (
              <div key={ci} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", minHeight: 0 }}>
                <div style={{ display: "flex", alignItems: "center", padding: "0 3px 2px", flexShrink: 0, fontSize: "4.6px", fontWeight: 800, letterSpacing: "0.04em", color: t.headerText, textTransform: "uppercase" }}>
                  <span style={{ width: rankW }} />
                  {showLogos && <span style={{ width: `${logoPx + 3}px` }} />}
                  <span style={{ flex: 1, paddingLeft: "3px" }}>TEAMNAME</span>
                  <span style={{ width: statW, textAlign: "center" }}>🏆</span>
                  <span style={{ width: statW, textAlign: "center" }}>PP</span>
                  <span style={{ width: statW, textAlign: "center" }}>KP</span>
                  <span style={{ width: tpW, textAlign: "center", color: "#fde047" }}>TP</span>
                </div>

                <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: perCol > 9 ? "1.5px" : "2.5px" }}>
                  {col.map((row, idx) => {
                    const rank = ci * perCol + idx + 1;
                    return (
                      <div
                        key={row.teamId}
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
                        <span
                          style={{
                            width: rankW,
                            height: "84%",
                            minHeight: "10px",
                            borderRadius: "2.5px",
                            background: t.badgeBg,
                            color: t.badgeText,
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontFamily: condFont,
                            fontSize: tight ? "6.8px" : "7.8px",
                            fontWeight: 900,
                            lineHeight: 1,
                            flexShrink: 0,
                          }}
                        >
                          {String(rank).padStart(2, "0")}
                        </span>

                        {showLogos && (
                          <span style={{ width: `${logoPx + 3}px`, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                            <span style={{ width: `${logoPx}px`, height: `${logoPx}px`, borderRadius: "2px", background: "#ffffff", display: "inline-flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
                              <TeamLogoImg logo={logoMap.get(row.teamId)} fontSize={rowFs} sizePx={Math.max(7, logoPx - 2)} />
                            </span>
                          </span>
                        )}

                        <span style={{ flex: 1, minWidth: 0, paddingLeft: "3px", fontSize: rowFs, fontWeight: 700, color: "#ffffff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {getDisplayTeamName(row.teamId, row.teamName)}
                        </span>

                        <span style={{ width: statW, textAlign: "center", fontSize: rowFs, fontFamily: "monospace", color: row.chickenDinners > 0 ? "#fde047" : "rgba(255,255,255,0.86)" }}>
                          {String(row.chickenDinners).padStart(2, "0")}
                        </span>
                        <span style={{ width: statW, textAlign: "center", fontSize: rowFs, fontFamily: "monospace", color: "rgba(255,255,255,0.88)" }}>
                          {String(row.placementPoints).padStart(2, "0")}
                        </span>
                        <span style={{ width: statW, textAlign: "center", fontSize: rowFs, fontFamily: "monospace", color: "rgba(255,255,255,0.88)" }}>
                          {String(row.totalKills).padStart(2, "0")}
                        </span>
                        <span style={{ width: tpW, textAlign: "center", fontSize: rowFs, fontWeight: 900, fontFamily: "monospace", color: "#ffffff" }}>
                          {String(row.totalPoints).padStart(2, "0")}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        );
      }

      const items =
        activeTab === "warhead"
          ? warheadData.slice(0, 20).map((r) => ({
              id: r.teamId,
              label: getDisplayTeamName(r.teamId, r.teamName),
              kills: r.totalKills,
              logo: logoMap.get(r.teamId),
            }))
          : topFraggers.slice(0, 20).map((p, i) => ({
              id: `${p.name}-${i}`,
              label: p.name,
              kills: p.kills,
              logo: undefined as string | undefined,
            }));

      if (items.length === 0) {
        return (
          <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "4px" }}>
            <span style={{ fontSize: "24px" }}>{activeTab === "warhead" ? "💀" : "🔫"}</span>
            <p style={{ color: "#ffffff", fontWeight: 700, fontSize: "10px" }}>No data yet</p>
          </div>
        );
      }

      const perCol = Math.ceil(items.length / 2);
      const cols = [items.slice(0, perCol), items.slice(perCol)].filter((c) => c.length > 0);
      const showItemLogo = activeTab === "warhead" && showLogos;
      const rowFs = perCol > 8 ? "5.8px" : "6.4px";
      const logoPx = 10;

      return (
        <div style={{ flex: 1, minHeight: 0, display: "flex", gap: "4px" }}>
          {cols.map((col, ci) => (
            <div key={ci} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", minHeight: 0 }}>
              <div style={{ display: "flex", alignItems: "center", padding: "0 3px 2px", flexShrink: 0, fontSize: "4.6px", fontWeight: 800, letterSpacing: "0.04em", color: t.headerText, textTransform: "uppercase" }}>
                <span style={{ width: "13px" }} />
                {showItemLogo && <span style={{ width: `${logoPx + 3}px` }} />}
                <span style={{ flex: 1, paddingLeft: "3px" }}>{activeTab === "warhead" ? "TEAMNAME" : "PLAYER"}</span>
                <span style={{ width: "22px", textAlign: "center", color: "#fde047" }}>KILLS</span>
              </div>
              <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: "2px" }}>
                {col.map((item, idx) => {
                  const rank = ci * perCol + idx + 1;
                  return (
                    <div
                      key={item.id}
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
                      <span
                        style={{
                          width: "13px",
                          height: "84%",
                          minHeight: "10px",
                          borderRadius: "2.5px",
                          background: t.badgeBg,
                          color: t.badgeText,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontFamily: condFont,
                          fontSize: "7.2px",
                          fontWeight: 900,
                          lineHeight: 1,
                          flexShrink: 0,
                        }}
                      >
                        {String(rank).padStart(2, "0")}
                      </span>
                      {showItemLogo && (
                        <span style={{ width: `${logoPx + 3}px`, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                          <span style={{ width: `${logoPx}px`, height: `${logoPx}px`, borderRadius: "2px", background: "#ffffff", display: "inline-flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
                            <TeamLogoImg logo={item.logo} fontSize={rowFs} sizePx={8} />
                          </span>
                        </span>
                      )}
                      <span style={{ flex: 1, minWidth: 0, paddingLeft: "3px", fontSize: rowFs, fontWeight: 700, color: "#ffffff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {item.label}
                      </span>
                      <span style={{ width: "22px", textAlign: "center", fontSize: rowFs, fontWeight: 900, fontFamily: "monospace", color: "#ffffff" }}>
                        {String(item.kills).padStart(2, "0")}
                      </span>
                    </div>
                  );
                })}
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

          {/* Centered yellow badge + crimson panel */}
          <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", justifyContent: "center", marginBottom: "-5px", position: "relative", zIndex: 2, flexShrink: 0 }}>
              <span
                style={{
                  background: "linear-gradient(180deg, #fde047 0%, #eab308 100%)",
                  color: "#1a0a06",
                  borderRadius: "4px",
                  padding: "2px 12px",
                  fontSize: "6px",
                  fontWeight: 900,
                  letterSpacing: "0.1em",
                  boxShadow: "0 2px 8px rgba(0,0,0,0.45)",
                }}
              >
                {pillLabel}
              </span>
            </div>
            <div
              style={{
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
              {renderOniPanel()}
            </div>
          </div>

          {renderOniFooter()}
        </div>
      </div>
    );
  };

  const renderPosterCard = (t: Theme) => {
    if (t.posterVariant === "oni") return renderOniPosterCard(t);
    const isWide = format === "landscape";
    const activeRestCount =
      activeTab === "table"
        ? Math.max(0, filteredStandings.length - 1)
        : activeTab === "warhead"
          ? Math.max(0, Math.min(19, warheadData.length - 1))
          : Math.max(0, Math.min(19, topFraggers.length - 1));
    const cardAspect = (() => {
      if (isWide) return "16/9";
      if (format === "square") return "1/1";
      if (activeRestCount <= 12) return "4/5";
      const heightRatio = Math.min(2.35, 1.25 + (activeRestCount - 12) * 0.058);
      return `4/${(4 * heightRatio).toFixed(2)}`;
    })();
    const condFont = "'Barlow Condensed', 'Inter', sans-serif";
    const modeTitle =
      activeTab === "table"
        ? "OVERALL STANDINGS"
        : activeTab === "warhead"
          ? "TEAM KILLS"
          : "TOP FRAGGERS";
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
        {posterMeta.gameLabel.trim() ? (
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
        ) : <span />}
        <span style={{ fontSize: "6px", fontWeight: 700, letterSpacing: "0.08em", color: t.footerText }}>
          {APP_NAME}
        </span>
      </div>
    );

    const renderBody = () => {
      if (activeTab === "table") {
        if (filteredStandings.length === 0) {
          return (
            <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "4px" }}>
              <span style={{ fontSize: "26px" }}>📊</span>
              <p style={{ color: t.cellText, fontWeight: 700, fontSize: "11px" }}>No standings yet</p>
            </div>
          );
        }

        const top = filteredStandings[0];
        const rest = filteredStandings.slice(1);
        const twoCol = isWide;
        const perColCount = twoCol ? Math.ceil(rest.length / 2) : rest.length;
        const cols = twoCol
          ? [rest.slice(0, perColCount), rest.slice(perColCount)].filter((c) => c.length > 0)
          : rest.length > 0 ? [rest] : [];

        const isTightSquare = format === "square" && rest.length > 14;
        const rowFs = twoCol
          ? (perColCount > 11 ? "6px" : "6.8px")
          : isTightSquare
            ? (rest.length > 18 ? "5.6px" : "6.3px")
            : (rest.length > 12 ? "7.1px" : "7.5px");
        const rowGap = twoCol || isTightSquare ? "1.5px" : "2.5px";
        const logoBox = twoCol ? 10 : isTightSquare ? 10 : (rest.length > 12 ? 12 : 13);
        const statW = twoCol ? "12px" : "17px";
        const totalW = twoCol ? "17px" : "23px";
        const rankW = twoCol ? "15px" : "20px";
        const colHeadFs = twoCol ? "4.5px" : "5.2px";

        return (
          <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
            {/* Hero #1 row */}
            <div style={{ flexShrink: 0, display: "flex", alignItems: "stretch", gap: "4px", marginBottom: rest.length > 0 ? "4px" : "0px", height: isWide ? "26px" : "32px" }}>
              <div
                style={{
                  width: isWide ? "26px" : "31px",
                  background: t.badgeBg,
                  color: t.badgeText,
                  borderRadius: "5px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontFamily: condFont,
                  fontSize: isWide ? "15px" : "18px",
                  fontWeight: 900,
                  lineHeight: 1,
                  flexShrink: 0,
                }}
              >
                01
              </div>

              {showLogos && (
                <div
                  style={{
                    width: isWide ? "26px" : "31px",
                    background: "#ffffff",
                    borderRadius: "5px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                    overflow: "hidden",
                    padding: "2px",
                  }}
                >
                  <TeamLogoImg logo={logoMap.get(top.teamId)} fontSize="14px" sizePx={isWide ? 20 : 23} />
                </div>
              )}

              <div
                style={{
                  flex: 1,
                  minWidth: 0,
                  background: t.tableBg,
                  border: `1px solid ${t.tableBorder}`,
                  borderRadius: "5px",
                  display: "flex",
                  alignItems: "stretch",
                  overflow: "hidden",
                }}
              >
                <div style={{ flex: 1, minWidth: 0, padding: isWide ? "2px 6px" : "3px 6px", display: "flex", flexDirection: "column", justifyContent: "center" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "3px", minWidth: 0 }}>
                    <span style={{ color: t.accentColor, fontSize: "7.5px", lineHeight: 1, flexShrink: 0 }}>★</span>
                    <span style={{ color: "#ffffff", fontSize: isWide ? "8px" : "9.5px", fontWeight: 800, letterSpacing: "0.02em", textTransform: "uppercase", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {getDisplayTeamName(top.teamId, top.teamName)}
                    </span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px", marginTop: "2px", fontSize: isWide ? "5px" : "5.8px", fontFamily: "monospace" }}>
                    <span style={{ color: "rgba(224,242,254,0.6)" }}>MP <strong style={{ color: "#ffffff" }}>{String(top.matchCount).padStart(2, "0")}</strong></span>
                    <span style={{ color: "rgba(224,242,254,0.6)" }}>WIN <strong style={{ color: "#ffffff" }}>{String(top.chickenDinners).padStart(2, "0")}</strong></span>
                    <span style={{ color: "rgba(224,242,254,0.6)" }}>PP <strong style={{ color: "#ffffff" }}>{String(top.placementPoints).padStart(2, "0")}</strong></span>
                    <span style={{ color: "rgba(224,242,254,0.6)" }}>KP <strong style={{ color: "#ffffff" }}>{String(top.totalKills).padStart(2, "0")}</strong></span>
                  </div>
                </div>

                <div
                  style={{
                    width: isWide ? "28px" : "32px",
                    background: t.badgeBg,
                    color: t.badgeText,
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  <span style={{ fontSize: "4.5px", fontWeight: 800, letterSpacing: "0.06em", opacity: 0.72, lineHeight: 1 }}>TOTAL</span>
                  <span style={{ fontFamily: condFont, fontSize: isWide ? "13px" : "15px", fontWeight: 900, lineHeight: 0.95 }}>
                    {String(top.totalPoints).padStart(2, "0")}
                  </span>
                </div>
              </div>
            </div>

            {/* Rows 02..N */}
            {cols.length > 0 && (
              <div style={{ flex: 1, minHeight: 0, display: "flex", gap: "5px" }}>
                {cols.map((col, ci) => (
                  <div key={ci} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", minHeight: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", padding: "0 4px 2px", flexShrink: 0, fontSize: colHeadFs, fontWeight: 700, letterSpacing: "0.06em", color: t.headerText, textTransform: "uppercase" }}>
                      <span style={{ width: rankW, textAlign: "center" }}>RANK</span>
                      {showLogos && <span style={{ width: `${logoBox + 4}px`, textAlign: "center" }}>LOGO</span>}
                      <span style={{ flex: 1, paddingLeft: "4px" }}>TEAM</span>
                      <span style={{ width: statW, textAlign: "center" }}>MP</span>
                      <span style={{ width: statW, textAlign: "center" }}>WIN</span>
                      <span style={{ width: statW, textAlign: "center" }}>PP</span>
                      <span style={{ width: statW, textAlign: "center" }}>KP</span>
                      <span style={{ width: totalW, textAlign: "center", color: "#ffffff" }}>TOTAL</span>
                    </div>

                    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: rowGap }}>
                      {col.map((row, idx) => {
                        const rank = 2 + ci * perColCount + idx;
                        return (
                          <div
                            key={row.teamId}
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
                                width: rankW,
                                textAlign: "center",
                                fontSize: rowFs,
                                fontWeight: 800,
                                fontFamily: "monospace",
                                color: t.rankDefaultText,
                                borderRight: "1px solid rgba(255,255,255,0.14)",
                                paddingRight: "2px",
                              }}
                            >
                              {String(rank).padStart(2, "0")}
                            </span>

                            {showLogos && (
                              <span style={{ width: `${logoBox + 4}px`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                                <span style={{ width: `${logoBox}px`, height: `${logoBox}px`, borderRadius: "2.5px", background: "#ffffff", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
                                  <TeamLogoImg logo={logoMap.get(row.teamId)} fontSize={rowFs} sizePx={Math.max(8, logoBox - 2)} />
                                </span>
                              </span>
                            )}

                            <span style={{ flex: 1, minWidth: 0, paddingLeft: "4px", fontSize: rowFs, fontWeight: 700, color: t.cellText, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {getDisplayTeamName(row.teamId, row.teamName)}
                            </span>

                            <span style={{ width: statW, textAlign: "center", fontSize: rowFs, fontFamily: "monospace", color: t.cellText, opacity: 0.9 }}>
                              {String(row.matchCount).padStart(2, "0")}
                            </span>
                            <span style={{ width: statW, textAlign: "center", fontSize: rowFs, fontFamily: "monospace", color: row.chickenDinners > 0 ? "#fde047" : t.cellText, opacity: row.chickenDinners > 0 ? 1 : 0.85 }}>
                              {String(row.chickenDinners).padStart(2, "0")}
                            </span>
                            <span style={{ width: statW, textAlign: "center", fontSize: rowFs, fontFamily: "monospace", color: t.cellText, opacity: 0.9 }}>
                              {String(row.placementPoints).padStart(2, "0")}
                            </span>
                            <span style={{ width: statW, textAlign: "center", fontSize: rowFs, fontFamily: "monospace", color: t.cellText, opacity: 0.9 }}>
                              {String(row.totalKills).padStart(2, "0")}
                            </span>
                            <span style={{ width: totalW, textAlign: "center", fontSize: rowFs, fontWeight: 900, fontFamily: "monospace", color: "#ffffff" }}>
                              {String(row.totalPoints).padStart(2, "0")}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      }

      // Team Kills (warhead) or Top Fraggers in identical poster style
      const items =
        activeTab === "warhead"
          ? warheadData.map((r) => ({
              id: r.teamId,
              label: getDisplayTeamName(r.teamId, r.teamName),
              kills: r.totalKills,
              logo: logoMap.get(r.teamId),
            }))
          : topFraggers.map((p, i) => ({
              id: `${p.name}-${i}`,
              label: p.name,
              kills: p.kills,
              logo: undefined as string | undefined,
            }));

      if (items.length === 0) {
        return (
          <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "4px" }}>
            <span style={{ fontSize: "26px" }}>{activeTab === "warhead" ? "💀" : "🔫"}</span>
            <p style={{ color: t.cellText, fontWeight: 700, fontSize: "11px" }}>No data yet</p>
          </div>
        );
      }

      const top = items[0];
      const rest = items.slice(1, 20);
      const showItemLogo = activeTab === "warhead" && showLogos;
      const twoCol = isWide;
      const perColCount = twoCol ? Math.ceil(rest.length / 2) : rest.length;
      const cols = twoCol
        ? [rest.slice(0, perColCount), rest.slice(perColCount)].filter((c) => c.length > 0)
        : rest.length > 0 ? [rest] : [];
      const isTightSquare = format === "square" && rest.length > 14;
      const rowFs = twoCol || isTightSquare ? "6.6px" : "7.5px";
      const rowGap = twoCol || isTightSquare ? "1.6px" : "2.5px";
      const logoBox = twoCol || isTightSquare ? 11 : 13;

      return (
        <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
          <div style={{ flexShrink: 0, display: "flex", alignItems: "stretch", gap: "4px", marginBottom: rest.length > 0 ? "4px" : "0px", height: isWide ? "26px" : "32px" }}>
            <div
              style={{
                width: isWide ? "26px" : "31px",
                background: t.badgeBg,
                color: t.badgeText,
                borderRadius: "5px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontFamily: condFont,
                fontSize: isWide ? "15px" : "18px",
                fontWeight: 900,
                lineHeight: 1,
                flexShrink: 0,
              }}
            >
              01
            </div>

            {showItemLogo && (
              <div
                style={{
                  width: isWide ? "26px" : "31px",
                  background: "#ffffff",
                  borderRadius: "5px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                  overflow: "hidden",
                  padding: "2px",
                }}
              >
                <TeamLogoImg logo={top.logo} fontSize="14px" sizePx={isWide ? 20 : 23} />
              </div>
            )}

            <div
              style={{
                flex: 1,
                minWidth: 0,
                background: t.tableBg,
                border: `1px solid ${t.tableBorder}`,
                borderRadius: "5px",
                display: "flex",
                alignItems: "stretch",
                overflow: "hidden",
              }}
            >
              <div style={{ flex: 1, minWidth: 0, padding: "0 8px", display: "flex", alignItems: "center", gap: "4px" }}>
                <span style={{ color: t.accentColor, fontSize: "8px", flexShrink: 0 }}>★</span>
                <span style={{ color: "#ffffff", fontSize: isWide ? "8.5px" : "10px", fontWeight: 800, textTransform: "uppercase", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {top.label}
                </span>
              </div>
              <div
                style={{
                  width: isWide ? "30px" : "34px",
                  background: t.badgeBg,
                  color: t.badgeText,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                <span style={{ fontSize: "4.5px", fontWeight: 800, letterSpacing: "0.06em", opacity: 0.72, lineHeight: 1 }}>KILLS</span>
                <span style={{ fontFamily: condFont, fontSize: isWide ? "13px" : "15px", fontWeight: 900, lineHeight: 0.95 }}>
                  {String(top.kills).padStart(2, "0")}
                </span>
              </div>
            </div>
          </div>

          {cols.length > 0 && (
            <div style={{ flex: 1, minHeight: 0, display: "flex", gap: "5px" }}>
              {cols.map((col, ci) => (
                <div key={ci} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", minHeight: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", padding: "0 4px 2px", flexShrink: 0, fontSize: "5px", fontWeight: 700, letterSpacing: "0.06em", color: t.headerText, textTransform: "uppercase" }}>
                    <span style={{ width: "18px", textAlign: "center" }}>RANK</span>
                    {showItemLogo && <span style={{ width: `${logoBox + 4}px`, textAlign: "center" }}>LOGO</span>}
                    <span style={{ flex: 1, paddingLeft: "4px" }}>{activeTab === "warhead" ? "TEAM" : "PLAYER"}</span>
                    <span style={{ width: "26px", textAlign: "center", color: "#ffffff" }}>KILLS</span>
                  </div>
                  <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: rowGap }}>
                    {col.map((item, idx) => {
                      const rank = 2 + ci * perColCount + idx;
                      return (
                        <div
                          key={item.id}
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
                          <span style={{ width: "18px", textAlign: "center", fontSize: rowFs, fontWeight: 800, fontFamily: "monospace", color: t.rankDefaultText, borderRight: "1px solid rgba(255,255,255,0.14)", paddingRight: "2px" }}>
                            {String(rank).padStart(2, "0")}
                          </span>
                          {showItemLogo && (
                            <span style={{ width: `${logoBox + 4}px`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                              <span style={{ width: `${logoBox}px`, height: `${logoBox}px`, borderRadius: "2.5px", background: "#ffffff", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
                                <TeamLogoImg logo={item.logo} fontSize={rowFs} sizePx={Math.max(8, logoBox - 2)} />
                              </span>
                            </span>
                          )}
                          <span style={{ flex: 1, minWidth: 0, paddingLeft: "4px", fontSize: rowFs, fontWeight: 700, color: t.cellText, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {item.label}
                          </span>
                          <span style={{ width: "26px", textAlign: "center", fontSize: rowFs, fontWeight: 900, fontFamily: "monospace", color: "#ffffff" }}>
                            {String(item.kills).padStart(2, "0")}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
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
    const sqAspect    = format === "poster" ? "4/5" : "1/1";
    const borderDecor = t.layout === "accent-bar" ? { borderLeft: `5px solid ${t.accentColor}` } : t.layout === "bold" ? { border: `3px solid ${t.accentColor}30` } : {};

    // ── SQUARE / POSTER: per-layout card structure ──
    if (!isLandscape) {
      const ac = t.accentColor;
      const tableContent = (
        <div style={{ flex: 1, overflow: "hidden", minHeight: 0, height: "100%", display: "flex", flexDirection: "column" }}>
          {activeTab === "table" && renderTableSquare(t)}
          {activeTab === "warhead" && renderList(t, warheadData, "warhead")}
          {activeTab === "fraggers" && renderList(t, topFraggers, "fraggers")}
        </div>
      );

      if (t.layout === "banner") return (
        <div className="relative overflow-hidden" style={{ width: "100%", aspectRatio: sqAspect, background: t.bg }}>
          <CardBgImage src={t.bgImage} />
          {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}
          <div className="relative z-10 h-full flex flex-col">
            <div style={{ background: `linear-gradient(90deg,${ac}60 0%,${ac}25 60%,transparent 100%)`, borderBottom: `3px solid ${ac}`, padding: "10px 12px", flexShrink: 0, borderLeft: `6px solid ${ac}` }}>
              <h2 style={{ color: t.titleColor, fontWeight: 900, fontSize: "15px", textShadow: t.titleShadow, letterSpacing: "0.04em", lineHeight: 1.1 }}>{tournament.name}</h2>
              <span style={{ fontSize: "7px", color: t.badgeText, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase" }}>{badgeLabel}</span>
            </div>
            <div className="flex-1 px-3 py-2" style={{ minHeight: 0 }}>{tableContent}</div>
            <div className="px-3 pb-2">{renderFooter(t)}</div>
          </div>
        </div>
      );

      if (t.layout === "split") return (
        <div className="relative overflow-hidden" style={{ width: "100%", aspectRatio: sqAspect, background: t.bg }}>
          <CardBgImage src={t.bgImage} />
          {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}
          <div className="relative z-10 h-full" style={{ display: "flex" }}>
            <div style={{ width: "28px", flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "center", padding: "10px 0", background: `linear-gradient(to bottom,${ac}35,${ac}10)`, borderRight: `2px solid ${ac}50` }}>
              <div style={{ width: "2px", height: "20px", background: ac, borderRadius: "1px", flexShrink: 0 }} />
              <span style={{ writingMode: "vertical-rl", transform: "rotate(180deg)", color: t.titleColor, fontWeight: 900, fontSize: "9px", letterSpacing: "0.12em", textShadow: t.titleShadow, flex: 1, display: "flex", alignItems: "center", justifyContent: "center", textTransform: "uppercase" }}>
                {tournament.name.slice(0, 16)}
              </span>
              <div style={{ width: "2px", height: "20px", background: ac, borderRadius: "1px", flexShrink: 0 }} />
            </div>
            <div className="flex-1 flex flex-col" style={{ padding: "8px 10px 8px 8px", minWidth: 0 }}>
              <div style={{ fontSize: "7px", color: t.badgeText, background: t.badgeBg, border: `1px solid ${t.badgeBorder}`, borderRadius: "4px", padding: "2px 6px", alignSelf: "flex-start", marginBottom: "5px", flexShrink: 0 }}>{badgeLabel}</div>
              <div className="flex-1" style={{ minHeight: 0 }}>{tableContent}</div>
              {renderFooter(t)}
            </div>
          </div>
        </div>
      );

      if (t.layout === "bold") return (
        <div className="relative overflow-hidden" style={{ width: "100%", aspectRatio: sqAspect, background: t.bg, border: `3px solid ${ac}40` }}>
          <CardBgImage src={t.bgImage} />
          {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}
          <div className="relative z-10 h-full flex flex-col px-4">
            <div style={{ flexShrink: 0, textAlign: "center", paddingTop: "14px", paddingBottom: "8px", borderBottom: `2px solid ${ac}50`, marginBottom: "6px" }}>
              <h2 style={{ color: t.titleColor, fontWeight: 900, fontSize: "18px", textShadow: t.titleShadow, letterSpacing: "0.06em", lineHeight: 1.1 }}>{tournament.name}</h2>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "8px", marginTop: "5px" }}>
                <div style={{ height: "2px", flex: 1, background: `linear-gradient(to right,transparent,${ac})` }} />
                <span style={{ fontSize: "7.5px", fontWeight: 800, color: ac, letterSpacing: "0.1em", textTransform: "uppercase", whiteSpace: "nowrap" }}>{badgeLabel}</span>
                <div style={{ height: "2px", flex: 1, background: `linear-gradient(to left,transparent,${ac})` }} />
              </div>
            </div>
            <div className="flex-1" style={{ minHeight: 0 }}>{tableContent}</div>
            <div className="py-2">{renderFooter(t)}</div>
          </div>
        </div>
      );

      if (t.layout === "minimal") return (
        <div className="relative overflow-hidden" style={{ width: "100%", aspectRatio: sqAspect, background: t.bg }}>
          <CardBgImage src={t.bgImage} />
          {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}
          <div className="relative z-10 h-full flex flex-col" style={{ padding: "12px 12px 8px" }}>
            <div style={{ flexShrink: 0, marginBottom: "6px" }}>
              <h2 style={{ color: t.titleColor, fontWeight: 700, fontSize: "12px", letterSpacing: "0.06em", textTransform: "uppercase", opacity: 0.85 }}>{tournament.name}</h2>
              <div style={{ height: "1px", background: `${ac}60`, marginTop: "4px" }} />
              <span style={{ fontSize: "7px", color: t.legendText, fontWeight: 500, letterSpacing: "0.08em" }}>{badgeLabel}</span>
            </div>
            <div className="flex-1" style={{ minHeight: 0 }}>{tableContent}</div>
            {renderFooter(t)}
          </div>
        </div>
      );

      if (t.layout === "accent-bar") return (
        <div className="relative overflow-hidden" style={{ width: "100%", aspectRatio: sqAspect, background: t.bg, borderLeft: `6px solid ${ac}` }}>
          <CardBgImage src={t.bgImage} />
          {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}
          <div className="absolute inset-0" style={{ background: `linear-gradient(90deg,${ac}20 0%,${ac}06 40%,transparent 100%)` }} />
          <div className="relative z-10 h-full flex flex-col px-3 py-2.5">
            <div style={{ flexShrink: 0, marginBottom: "6px", textAlign: "center" }}>
              <div style={{ display: "inline-block", background: ac, borderRadius: "8px", padding: "3px 12px", marginBottom: "2px" }}>
                <h2 style={{ color: "#000", fontWeight: 900, fontSize: "11px", letterSpacing: "0.04em" }}>{tournament.name}</h2>
              </div>
              <div><span style={{ fontSize: "7px", color: t.badgeText, fontWeight: 600 }}>{badgeLabel}</span></div>
            </div>
            <div className="flex-1" style={{ minHeight: 0 }}>{tableContent}</div>
            {renderFooter(t)}
          </div>
        </div>
      );

      if (t.layout === "compact") return (
        <div className="relative overflow-hidden" style={{ width: "100%", aspectRatio: sqAspect, background: t.bg, border: `1px solid ${ac}25` }}>
          <CardBgImage src={t.bgImage} />
          {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}
          <div className="relative z-10 h-full flex flex-col" style={{ padding: "8px 10px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "5px", flexShrink: 0, borderBottom: `1px solid ${ac}30`, paddingBottom: "4px" }}>
              <div>
                <span style={{ color: t.titleColor, fontWeight: 900, fontSize: "11px", letterSpacing: "0.02em" }}>{tournament.name}</span>
                <span style={{ color: t.legendText, fontSize: "7px", marginLeft: "6px" }}>{badgeLabel}</span>
              </div>
              <div style={{ background: `${ac}20`, border: `1px solid ${ac}50`, borderRadius: "4px", padding: "2px 6px" }}>
                <span style={{ color: ac, fontSize: "11px", fontWeight: 900, fontFamily: "monospace" }}>{filteredStandings.length}</span>
              </div>
            </div>
            <div className="flex-1" style={{ minHeight: 0 }}>{tableContent}</div>
            {renderFooter(t)}
          </div>
        </div>
      );

      return (
        <div className="relative overflow-hidden" style={{ width: "100%", aspectRatio: sqAspect, background: t.bg }}>
          <CardBgImage src={t.bgImage} />
          {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}
          <div className="relative z-10 px-3 py-2.5 h-full flex flex-col">
            {renderTitle(t)}
            <div className="flex-1" style={{ minHeight: 0 }}>{tableContent}</div>
            {activeTab === "table" && <div style={{ textAlign: "center", marginTop: "2px", fontSize: "6px", color: t.legendText }}>🍗 Dinners · M Matches · P Placement · E Eliminations · T Total</div>}
            {renderFooter(t)}
          </div>
        </div>
      );
    }

    const ac = t.accentColor;
    const lsContent = (
      <div style={{ flex: 1, overflow: "hidden", minHeight: 0, height: "100%", display: "flex", flexDirection: "column" }}>
        {activeTab === "table" && renderTableLandscape(t)}
        {activeTab === "warhead" && renderList(t, warheadData, "warhead")}
        {activeTab === "fraggers" && renderList(t, topFraggers, "fraggers")}
      </div>
    );

    if (t.layout === "banner") return (
      <div className="relative overflow-hidden" style={{ width: "100%", aspectRatio: "16/9", background: t.bg }}>
        <CardBgImage src={t.bgImage} />
        {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}
        <div className="relative z-10 h-full flex flex-col">
          <div style={{ background: `linear-gradient(90deg,${ac}55 0%,${ac}18 65%,transparent 100%)`, borderBottom: `2px solid ${ac}`, borderLeft: `5px solid ${ac}`, padding: "5px 10px", flexShrink: 0 }}>
            <span style={{ fontSize: "11px", fontWeight: 900, color: t.titleColor, textShadow: t.titleShadow }}>{tournament.name}</span>
            <span style={{ fontSize: "6px", color: t.badgeText, fontWeight: 700, marginLeft: "8px", letterSpacing: "0.1em" }}>{badgeLabel}</span>
          </div>
          <div className="flex-1 px-2 py-1" style={{ overflow: "hidden", minHeight: 0 }}>{lsContent}</div>
          <div className="px-2 pb-1">{renderFooter(t)}</div>
        </div>
      </div>
    );

    if (t.layout === "split") return (
      <div className="relative overflow-hidden" style={{ width: "100%", aspectRatio: "16/9", background: t.bg }}>
        <CardBgImage src={t.bgImage} />
        {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}
        <div className="relative z-10 h-full" style={{ display: "flex" }}>
          <div style={{ width: "22px", flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "center", padding: "6px 0", background: `${ac}25`, borderRight: `2px solid ${ac}50` }}>
            <div style={{ width: "1px", height: "12px", background: ac, flexShrink: 0 }} />
            <span style={{ writingMode: "vertical-rl", transform: "rotate(180deg)", color: t.titleColor, fontWeight: 900, fontSize: "7px", letterSpacing: "0.1em", flex: 1, display: "flex", alignItems: "center", justifyContent: "center", textTransform: "uppercase" }}>{tournament.name.slice(0, 16)}</span>
            <div style={{ width: "1px", height: "12px", background: ac, flexShrink: 0 }} />
          </div>
          <div className="flex-1 flex flex-col" style={{ padding: "6px 8px", minWidth: 0 }}>
            <div style={{ fontSize: "6px", color: t.badgeText, marginBottom: "4px", flexShrink: 0 }}>{badgeLabel}</div>
            {lsContent}
            {renderFooter(t)}
          </div>
        </div>
      </div>
    );

    if (t.layout === "bold") return (
      <div className="relative overflow-hidden" style={{ width: "100%", aspectRatio: "16/9", border: `2px solid ${ac}40`, background: t.bg }}>
        <CardBgImage src={t.bgImage} />
        {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}
        <div className="relative z-10 h-full flex flex-col" style={{ padding: "6px 12px" }}>
          <div style={{ flexShrink: 0, textAlign: "center", marginBottom: "4px", borderBottom: `1px solid ${ac}50`, paddingBottom: "4px" }}>
            <span style={{ fontSize: "13px", fontWeight: 900, color: t.titleColor, textShadow: t.titleShadow, letterSpacing: "0.06em" }}>{tournament.name}</span>
            <span style={{ fontSize: "6px", color: ac, display: "block", fontWeight: 700, letterSpacing: "0.1em" }}>{badgeLabel}</span>
          </div>
          {lsContent}
          {renderFooter(t)}
        </div>
      </div>
    );

    if (t.layout === "minimal") return (
      <div className="relative overflow-hidden" style={{ width: "100%", aspectRatio: "16/9", background: t.bg }}>
        <CardBgImage src={t.bgImage} />
        {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}
        <div className="relative z-10 h-full flex flex-col" style={{ padding: "8px 12px" }}>
          <div style={{ flexShrink: 0, marginBottom: "5px" }}>
            <span style={{ fontSize: "10px", fontWeight: 700, color: t.titleColor, textTransform: "uppercase", letterSpacing: "0.06em", opacity: 0.85 }}>{tournament.name}</span>
            <div style={{ height: "0.5px", background: `${ac}60`, margin: "3px 0 1px" }} />
            <span style={{ fontSize: "6px", color: t.legendText }}>{badgeLabel}</span>
          </div>
          {lsContent}
          {renderFooter(t)}
        </div>
      </div>
    );

    if (t.layout === "accent-bar") return (
      <div className="relative overflow-hidden" style={{ width: "100%", aspectRatio: "16/9", borderLeft: `5px solid ${ac}`, background: t.bg }}>
        <CardBgImage src={t.bgImage} />
        {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}
        <div className="absolute inset-0" style={{ background: `linear-gradient(90deg,${ac}18 0%,transparent 50%)` }} />
        <div className="relative z-10 h-full flex flex-col" style={{ padding: "7px 10px" }}>
          <div style={{ flexShrink: 0, marginBottom: "5px", textAlign: "center" }}>
            <span style={{ display: "inline-block", background: ac, borderRadius: "6px", padding: "2px 10px", fontSize: "10px", fontWeight: 900, color: "#000" }}>{tournament.name}</span>
            <span style={{ display: "block", fontSize: "6px", color: t.badgeText, marginTop: "2px" }}>{badgeLabel}</span>
          </div>
          {lsContent}
          {renderFooter(t)}
        </div>
      </div>
    );

    if (t.layout === "compact") return (
      <div className="relative overflow-hidden" style={{ width: "100%", aspectRatio: "16/9", border: `1px solid ${ac}25`, background: t.bg }}>
        <CardBgImage src={t.bgImage} />
        {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}
        <div className="relative z-10 h-full flex flex-col" style={{ padding: "6px 8px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "4px", flexShrink: 0, borderBottom: `1px solid ${ac}30`, paddingBottom: "4px", fontFamily: "monospace" }}>
            <div>
              <span style={{ color: t.titleColor, fontWeight: 900, fontSize: "9px" }}>{tournament.name}</span>
              <span style={{ color: t.legendText, fontSize: "6px", marginLeft: "5px" }}>{badgeLabel}</span>
            </div>
            <span style={{ color: ac, fontSize: "9px", fontWeight: 900, border: `1px solid ${ac}50`, padding: "1px 5px", borderRadius: "3px" }}>{filteredStandings.length}</span>
          </div>
          {lsContent}
          {renderFooter(t)}
        </div>
      </div>
    );

    return (
      <div className="relative overflow-hidden" style={{ width: "100%", aspectRatio: "16/9", background: t.bg, ...borderDecor }}>
        <CardBgImage src={t.bgImage} />
        {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}
        <div className="relative z-10 h-full flex flex-col" style={{ padding: "10px 12px" }}>
          <div className="flex items-center justify-between" style={{ marginBottom: "6px", flexShrink: 0 }}>
            <span style={{ fontSize: "12px", fontWeight: 900, color: t.titleColor, textShadow: t.titleShadow }}>{tournament.name}</span>
            <span style={{ fontSize: "7px", fontWeight: 700, color: t.badgeText, background: t.badgeBg, border: `1px solid ${t.badgeBorder}`, borderRadius: "4px", padding: "1px 5px", flexShrink: 0 }}>{badgeLabel}</span>
          </div>
          {lsContent}
          {renderFooter(t)}
        </div>
      </div>
    );
  };

  return (
    <PosterModalShell
      title="Standing tables"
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
      modeLabel={
        activeTab === "table"
          ? "Overall standings"
          : activeTab === "warhead"
            ? "Team kills"
            : "Top fraggers"
      }
      modeOptions={[
        { key: "table", label: "Overall standings" },
        { key: "warhead", label: "Team kills" },
        { key: "fraggers", label: "Top fraggers" },
      ]}
      modeValue={activeTab}
      onModeChange={(k) => setActiveTab(k as "table" | "warhead" | "fraggers")}
      exportFileName={`${tournament.name || "standings"}-${activeTab}.png`}
      shareTitle={tournament.name || "Standings"}
      renderCard={(theme) => renderCard(theme)}
    />
  );
}
