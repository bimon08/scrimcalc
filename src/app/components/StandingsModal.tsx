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
                        {renderOniBrushBadge(String(rank).padStart(2, "0"), rankW, tight ? "6.8px" : "7.8px", "10px")}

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
                      {renderOniBrushBadge(String(rank).padStart(2, "0"), "13px", "7.2px", "10px")}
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

          {/* Centered yellow brush ribbon + crimson panel */}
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
    const headerTitle = tournament.name || "Event Name";
    const titleSize = isWide
      ? headerTitle.length > 20 ? "12px" : "15px"
      : headerTitle.length > 20 ? "13px" : headerTitle.length > 14 ? "15px" : "17px";

    const totalItems =
      activeTab === "table"
        ? filteredStandings.length
        : activeTab === "warhead"
          ? Math.min(24, warheadData.length)
          : Math.min(24, topFraggers.length);
    const perColEst = Math.ceil(totalItems / 2);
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
      <div style={{ flexShrink: 0, marginTop: isWide ? "3px" : "6px", display: "flex", alignItems: "center", justifyContent: "center", gap: "6px", minHeight: "10px" }}>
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
    );

    const renderVoltPanel = () => {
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
        const tight = perCol > 10 || isWide;
        const rowFs = perCol > 12 ? "5px" : perCol > 9 ? "5.4px" : "5.9px";
        const rankW = tight ? "10px" : "12px";
        const logoPx = perCol > 11 ? 9 : 10;
        const statW = tight ? "10px" : "12px";
        const tpW = tight ? "12px" : "14px";

        return (
          <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
            {/* Shared yellow header strip */}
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
                  <span style={{ width: rankW, textAlign: "center" }}>#</span>
                  {showLogos && <span style={{ width: `${logoPx + 4}px`, textAlign: "center" }}>LOGO</span>}
                  <span style={{ flex: 1, paddingLeft: "3px" }}>TEAM NAME</span>
                  <span style={{ width: "3px" }} />
                  <span style={{ width: statW, textAlign: "center" }}>WIN</span>
                  <span style={{ width: statW, textAlign: "center" }}>PP</span>
                  <span style={{ width: statW, textAlign: "center" }}>KP</span>
                  <span style={{ width: tpW, textAlign: "center" }}>TP</span>
                </div>
              ))}
            </div>

            {/* Data columns */}
            <div style={{ flex: 1, minHeight: 0, display: "flex", gap: "5px" }}>
              {cols.map((col, ci) => (
                <div key={ci} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", minHeight: 0, gap: perCol > 10 ? "1.5px" : "2px" }}>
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
                          padding: "1px 3px 1px 2px",
                          borderRadius: "3px",
                          background: idx % 2 === 0 ? t.rowEven : t.rowOdd,
                          border: `1px solid ${t.rowBorder}`,
                        }}
                      >
                        <span style={{ width: rankW, textAlign: "center", fontSize: rowFs, fontWeight: 700, fontFamily: "monospace", color: "rgba(255,255,255,0.92)", flexShrink: 0 }}>
                          {String(rank).padStart(2, "0")}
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
                              <TeamLogoImg logo={logoMap.get(row.teamId)} fontSize={rowFs} sizePx={Math.max(7, logoPx - 2)} />
                            </span>
                          </span>
                        )}

                        <span style={{ flex: 1, minWidth: 0, paddingLeft: "3px", fontSize: rowFs, fontWeight: 700, color: "#ffffff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {getDisplayTeamName(row.teamId, row.teamName)}
                        </span>

                        <span style={{ width: "1px", height: "62%", background: "rgba(255,255,255,0.22)", margin: "0 1px", flexShrink: 0 }} />

                        <span style={{ width: statW, textAlign: "center", fontSize: rowFs, fontFamily: "monospace", color: row.chickenDinners > 0 ? "#facc15" : "rgba(255,255,255,0.88)" }}>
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
                  {col.length < perCol && <div style={{ flex: perCol - col.length, minHeight: 0 }} />}
                </div>
              ))}
            </div>
          </div>
        );
      }

      const items =
        activeTab === "warhead"
          ? warheadData.slice(0, 24).map((r) => ({
              id: r.teamId,
              label: getDisplayTeamName(r.teamId, r.teamName),
              kills: r.totalKills,
              logo: logoMap.get(r.teamId),
            }))
          : topFraggers.slice(0, 24).map((p, i) => ({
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
      const rowFs = perCol > 10 ? "5.4px" : "6px";
      const logoPx = 10;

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
                <span style={{ width: "12px", textAlign: "center" }}>#</span>
                {showItemLogo && <span style={{ width: `${logoPx + 4}px`, textAlign: "center" }}>LOGO</span>}
                <span style={{ flex: 1, paddingLeft: "3px" }}>{activeTab === "warhead" ? "TEAM NAME" : "PLAYER"}</span>
                <span style={{ width: "22px", textAlign: "center" }}>KILLS</span>
              </div>
            ))}
          </div>

          <div style={{ flex: 1, minHeight: 0, display: "flex", gap: "5px" }}>
            {cols.map((col, ci) => (
              <div key={ci} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", minHeight: 0, gap: "2px" }}>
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
                        padding: "1px 3px 1px 2px",
                        borderRadius: "3px",
                        background: idx % 2 === 0 ? t.rowEven : t.rowOdd,
                        border: `1px solid ${t.rowBorder}`,
                      }}
                    >
                      <span style={{ width: "12px", textAlign: "center", fontSize: rowFs, fontWeight: 700, fontFamily: "monospace", color: "rgba(255,255,255,0.92)", flexShrink: 0 }}>
                        {String(rank).padStart(2, "0")}
                      </span>
                      {showItemLogo && (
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
                            <TeamLogoImg logo={item.logo} fontSize={rowFs} sizePx={8} />
                          </span>
                        </span>
                      )}
                      <span style={{ flex: 1, minWidth: 0, paddingLeft: "3px", fontSize: rowFs, fontWeight: 700, color: "#ffffff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {item.label}
                      </span>
                      <span style={{ width: "1px", height: "62%", background: "rgba(255,255,255,0.22)", margin: "0 2px", flexShrink: 0 }} />
                      <span style={{ width: "22px", textAlign: "center", fontSize: rowFs, fontWeight: 900, fontFamily: "monospace", color: "#facc15" }}>
                        {String(item.kills).padStart(2, "0")}
                      </span>
                    </div>
                  );
                })}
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
    const modeSubLabel =
      activeTab === "table"
        ? "SCRIMS"
        : activeTab === "warhead"
          ? "SCRIMS · TEAM KILLS"
          : "SCRIMS · TOP FRAGGERS";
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
              letterSpacing: "0.24em",
              color: "#163b52",
              textTransform: "uppercase",
              lineHeight: 1.15,
              marginTop: "2px",
            }}
          >
            {modeSubLabel}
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
            justifyContent: "flex-end",
            padding: "0 7px",
          }}
        >
          <span style={{ fontSize: "5.5px", fontWeight: 700, letterSpacing: "0.08em", color: t.footerText }}>
            {APP_NAME}
          </span>
        </div>
      </div>
    );

    const renderGlacierBody = () => {
      if (activeTab === "table") {
        if (filteredStandings.length === 0) {
          return (
            <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "4px" }}>
              <span style={{ fontSize: "26px" }}>📊</span>
              <p style={{ color: "#0e3044", fontWeight: 700, fontSize: "11px" }}>No standings yet</p>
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
          ? (perColCount > 11 ? "5.6px" : "6.3px")
          : isTightSquare
            ? (rest.length > 18 ? "5.3px" : "6px")
            : (rest.length > 12 ? "6.6px" : "7.2px");
        const rowGap = twoCol || isTightSquare ? "1.5px" : "2px";
        const logoBox = twoCol ? 10 : isTightSquare ? 10 : (rest.length > 12 ? 11 : 12);
        const rankW = twoCol ? "13px" : "15px";
        const statW = twoCol ? "11px" : "14px";
        const totalW = twoCol ? "16px" : "20px";

        return (
          <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
            {/* Hero #1 row matching PointCalc Glacier style */}
            <div style={{ flexShrink: 0, display: "flex", alignItems: "stretch", gap: "3.5px", marginBottom: rest.length > 0 ? "3.5px" : "0px", height: isWide ? "24px" : "29px" }}>
              <div
                style={{
                  width: isWide ? "24px" : "29px",
                  borderRadius: "4.5px",
                  background: "linear-gradient(180deg, rgba(255,255,255,0.95) 0%, rgba(218,238,252,0.9) 100%)",
                  border: "1px solid rgba(255,255,255,0.98)",
                  boxShadow: "0 2px 6px rgba(12,45,62,0.16)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                  overflow: "hidden",
                  padding: "2px",
                }}
              >
                {showLogos ? (
                  <TeamLogoImg logo={logoMap.get(top.teamId)} fontSize="13px" sizePx={isWide ? 19 : 22} />
                ) : (
                  <span style={{ fontFamily: condFont, fontSize: isWide ? "13px" : "16px", fontWeight: 900, color: "#0c2d3e", lineHeight: 1 }}>
                    01
                  </span>
                )}
              </div>

              <div
                style={{
                  flex: 1,
                  minWidth: 0,
                  borderRadius: "4.5px",
                  background: "linear-gradient(180deg, #0b2d3e 0%, #15455d 55%, #0c3143 100%)",
                  border: "1px solid rgba(186,230,253,0.48)",
                  boxShadow: "inset 0 1px 0 rgba(255,255,255,0.15), 0 2px 6px rgba(8,28,40,0.24)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: "0 6px",
                }}
              >
                <span style={{ color: "#ffffff", fontSize: isWide ? "8px" : "9.5px", fontWeight: 800, letterSpacing: "0.02em", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {getDisplayTeamName(top.teamId, top.teamName)}
                </span>
              </div>

              <div style={{ width: isWide ? "56px" : "62px", display: "flex", flexDirection: "column", justifyContent: "space-between", flexShrink: 0 }}>
                <div style={{ display: "flex", gap: "1.5px", fontSize: "3.8px", fontWeight: 900, color: "#0c2d3e", lineHeight: 1, marginBottom: "1px" }}>
                  <span style={{ flex: 1, textAlign: "center" }}>WIN</span>
                  <span style={{ flex: 1, textAlign: "center" }}>PP</span>
                  <span style={{ flex: 1, textAlign: "center" }}>KP</span>
                </div>
                <div style={{ display: "flex", gap: "1.5px", flex: 1 }}>
                  {[top.chickenDinners, top.placementPoints, top.totalKills].map((val, vi) => (
                    <span
                      key={vi}
                      style={{
                        flex: 1,
                        borderRadius: "2.5px",
                        background: "rgba(255,255,255,0.94)",
                        border: "1px solid rgba(186,230,253,0.9)",
                        color: "#0e3044",
                        fontSize: isWide ? "5.8px" : "6.4px",
                        fontWeight: 900,
                        fontFamily: "monospace",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        lineHeight: 1,
                      }}
                    >
                      {String(val).padStart(2, "0")}
                    </span>
                  ))}
                </div>
                <div
                  style={{
                    marginTop: "1.5px",
                    flex: 1,
                    borderRadius: "2.5px",
                    background: "linear-gradient(180deg, #eef7fe 0%, #c8e5f9 100%)",
                    border: "1px solid rgba(148,195,224,0.9)",
                    color: "#0b2838",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "3px",
                    lineHeight: 1,
                  }}
                >
                  <span style={{ fontSize: "4px", fontWeight: 800, opacity: 0.72 }}>TP</span>
                  <span style={{ fontSize: isWide ? "6.6px" : "7.4px", fontWeight: 900, fontFamily: "monospace" }}>
                    {String(top.totalPoints).padStart(2, "0")}
                  </span>
                </div>
              </div>
            </div>

            {/* Rows 02..N */}
            {cols.length > 0 && (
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
                      <span style={{ width: rankW, textAlign: "center" }}>#</span>
                      {showLogos && <span style={{ width: `${logoBox + 3}px` }} />}
                      <span style={{ flex: 1, textAlign: "center" }}>TEAMNAME</span>
                      <span style={{ width: statW, textAlign: "center" }}>WIN</span>
                      <span style={{ width: statW, textAlign: "center" }}>PP</span>
                      <span style={{ width: statW, textAlign: "center" }}>KP</span>
                      <span style={{ width: totalW, textAlign: "center" }}>TP</span>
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
                              gap: "2px",
                              padding: "1px 2px",
                              borderRadius: "3px",
                              background: "rgba(224,240,252,0.74)",
                              border: "1px solid rgba(255,255,255,0.7)",
                            }}
                          >
                            <span
                              style={{
                                width: rankW,
                                height: "100%",
                                borderRadius: "2px",
                                background: "#ffffff",
                                color: "#0c2d3e",
                                fontSize: rowFs,
                                fontWeight: 900,
                                fontFamily: "monospace",
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                flexShrink: 0,
                              }}
                            >
                              {String(rank).padStart(2, "0")}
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
                                <TeamLogoImg logo={logoMap.get(row.teamId)} fontSize={rowFs} sizePx={Math.max(7, logoBox - 2)} />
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
                              <span style={{ fontSize: rowFs, fontWeight: 700, color: "#ffffff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {getDisplayTeamName(row.teamId, row.teamName)}
                              </span>
                            </span>

                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                height: "100%",
                                borderRadius: "2px",
                                background: "rgba(255,255,255,0.92)",
                                flexShrink: 0,
                              }}
                            >
                              <span style={{ width: statW, textAlign: "center", fontSize: rowFs, fontWeight: 700, fontFamily: "monospace", color: row.chickenDinners > 0 ? "#0369a1" : "#0e3044" }}>
                                {String(row.chickenDinners).padStart(2, "0")}
                              </span>
                              <span style={{ width: statW, textAlign: "center", fontSize: rowFs, fontWeight: 700, fontFamily: "monospace", color: "#0e3044" }}>
                                {String(row.placementPoints).padStart(2, "0")}
                              </span>
                              <span style={{ width: statW, textAlign: "center", fontSize: rowFs, fontWeight: 700, fontFamily: "monospace", color: "#0e3044" }}>
                                {String(row.totalKills).padStart(2, "0")}
                              </span>
                            </span>

                            <span
                              style={{
                                width: totalW,
                                height: "100%",
                                borderRadius: "2px",
                                background: "linear-gradient(180deg, #ffffff 0%, #d4ebfc 100%)",
                                border: "1px solid rgba(148,195,224,0.68)",
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                fontSize: rowFs,
                                fontWeight: 900,
                                fontFamily: "monospace",
                                color: "#0b2838",
                                flexShrink: 0,
                              }}
                            >
                              {String(row.totalPoints).padStart(2, "0")}
                            </span>
                          </div>
                        );
                      })}
                      {col.length < perColCount && <div style={{ flex: perColCount - col.length, minHeight: 0 }} />}
                    </div>
                  </div>
                ))}
              </div>
            )}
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
            <span style={{ fontSize: "26px" }}>{activeTab === "warhead" ? "💀" : "🔫"}</span>
            <p style={{ color: "#0e3044", fontWeight: 700, fontSize: "11px" }}>No data yet</p>
          </div>
        );
      }

      const top = items[0];
      const rest = items.slice(1);
      const twoCol = isWide && rest.length > 8;
      const perColCount = twoCol ? Math.ceil(rest.length / 2) : rest.length;
      const cols = twoCol
        ? [rest.slice(0, perColCount), rest.slice(perColCount)].filter((c) => c.length > 0)
        : rest.length > 0 ? [rest] : [];
      const showItemLogo = activeTab === "warhead" && showLogos;
      const rowFs = twoCol ? "6px" : rest.length > 13 ? "6.2px" : "6.8px";
      const logoBox = twoCol ? 10 : 12;

      return (
        <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
          <div style={{ flexShrink: 0, display: "flex", alignItems: "stretch", gap: "3.5px", marginBottom: rest.length > 0 ? "4px" : "0px", height: isWide ? "24px" : "29px" }}>
            <div
              style={{
                width: isWide ? "24px" : "29px",
                borderRadius: "4.5px",
                background: "linear-gradient(180deg, rgba(255,255,255,0.95) 0%, rgba(218,238,252,0.9) 100%)",
                border: "1px solid rgba(255,255,255,0.98)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
                overflow: "hidden",
                padding: "2px",
              }}
            >
              {showItemLogo ? (
                <TeamLogoImg logo={top.logo} fontSize="13px" sizePx={isWide ? 19 : 22} />
              ) : (
                <span style={{ fontFamily: condFont, fontSize: isWide ? "13px" : "16px", fontWeight: 900, color: "#0c2d3e", lineHeight: 1 }}>
                  01
                </span>
              )}
            </div>
            <div
              style={{
                flex: 1,
                minWidth: 0,
                borderRadius: "4.5px",
                background: "linear-gradient(180deg, #0b2d3e 0%, #15455d 55%, #0c3143 100%)",
                border: "1px solid rgba(186,230,253,0.48)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: "0 8px",
              }}
            >
              <span style={{ color: "#ffffff", fontSize: isWide ? "8px" : "9.5px", fontWeight: 800, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {top.label}
              </span>
            </div>
            <div
              style={{
                width: "34px",
                borderRadius: "4.5px",
                background: "linear-gradient(180deg, #ffffff 0%, #cae4f8 100%)",
                border: "1px solid rgba(148,195,224,0.9)",
                color: "#0b2838",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <span style={{ fontSize: "4px", fontWeight: 800, opacity: 0.72, lineHeight: 1 }}>KILLS</span>
              <span style={{ fontFamily: condFont, fontSize: isWide ? "12px" : "14px", fontWeight: 900, lineHeight: 0.95 }}>
                {String(top.kills).padStart(2, "0")}
              </span>
            </div>
          </div>

          {cols.length > 0 && (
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
                      color: t.headerText,
                      textTransform: "uppercase",
                    }}
                  >
                    <span style={{ width: "15px", textAlign: "center" }}>#</span>
                    {showItemLogo && <span style={{ width: `${logoBox + 3}px` }} />}
                    <span style={{ flex: 1, textAlign: "center" }}>{activeTab === "warhead" ? "TEAMNAME" : "PLAYER"}</span>
                    <span style={{ width: "24px", textAlign: "center" }}>KILLS</span>
                  </div>
                  <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: "2px" }}>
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
                            gap: "2px",
                            padding: "1px 2px",
                            borderRadius: "3px",
                            background: "rgba(224,240,252,0.74)",
                            border: "1px solid rgba(255,255,255,0.7)",
                          }}
                        >
                          <span
                            style={{
                              width: "15px",
                              height: "100%",
                              borderRadius: "2px",
                              background: "#ffffff",
                              color: "#0c2d3e",
                              fontSize: rowFs,
                              fontWeight: 900,
                              fontFamily: "monospace",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              flexShrink: 0,
                            }}
                          >
                            {String(rank).padStart(2, "0")}
                          </span>
                          {showItemLogo && (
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
                              <TeamLogoImg logo={item.logo} fontSize={rowFs} sizePx={Math.max(7, logoBox - 2)} />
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
                            <span style={{ fontSize: rowFs, fontWeight: 700, color: "#ffffff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {item.label}
                            </span>
                          </span>
                          <span
                            style={{
                              width: "24px",
                              height: "100%",
                              borderRadius: "2px",
                              background: "linear-gradient(180deg, #ffffff 0%, #d4ebfc 100%)",
                              border: "1px solid rgba(148,195,224,0.68)",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              fontSize: rowFs,
                              fontWeight: 900,
                              fontFamily: "monospace",
                              color: "#0b2838",
                              flexShrink: 0,
                            }}
                          >
                            {String(item.kills).padStart(2, "0")}
                          </span>
                        </div>
                      );
                    })}
                    {col.length < perColCount && <div style={{ flex: perColCount - col.length, minHeight: 0 }} />}
                  </div>
                </div>
              ))}
            </div>
          )}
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
    const pillLabel =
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
    const headerTitle = tournament.name || "Event Name";
    const titleSize = isWide
      ? headerTitle.length > 20 ? "12px" : "14px"
      : headerTitle.length > 20 ? "13px" : headerTitle.length > 14 ? "14.5px" : "16px";

    const totalItems =
      activeTab === "table"
        ? filteredStandings.length
        : activeTab === "warhead"
          ? Math.min(20, warheadData.length)
          : Math.min(20, topFraggers.length);
    const twoCol = isWide && totalItems > 8;
    const perColEst = twoCol ? Math.ceil(totalItems / 2) : totalItems;
    const cardAspect = (() => {
      if (isWide) return "16/9";
      if (format === "square") return "1/1";
      if (perColEst <= 12) return "4/5";
      const heightRatio = Math.min(2.35, 1.25 + (perColEst - 12) * 0.058);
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
        <span style={{ fontSize: "5.5px", fontWeight: 900, letterSpacing: "0.08em", color: "#111111", textTransform: "uppercase" }}>
          {APP_NAME}
        </span>
      </div>
    );

    const renderBoltPanel = () => {
      if (activeTab === "table") {
        if (filteredStandings.length === 0) {
          return (
            <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "4px" }}>
              <span style={{ fontSize: "24px" }}>📊</span>
              <p style={{ color: "#ffffff", fontWeight: 700, fontSize: "10px" }}>No standings yet</p>
            </div>
          );
        }

        const perCol = twoCol ? Math.ceil(filteredStandings.length / 2) : filteredStandings.length;
        const cols = twoCol
          ? [filteredStandings.slice(0, perCol), filteredStandings.slice(perCol)].filter((c) => c.length > 0)
          : [filteredStandings];
        const tight = twoCol || perCol > 13;
        const rowFs = twoCol ? "5.4px" : perCol > 14 ? "5.8px" : "6.4px";
        const rankW = twoCol ? "12px" : "15px";
        const logoColW = twoCol ? 11 : 14;
        const statW = twoCol ? "11px" : "14px";
        const totalW = twoCol ? "16px" : "20px";

        return (
          <div style={{ flex: 1, minHeight: 0, display: "flex", gap: "5px" }}>
            {cols.map((col, ci) => (
              <div key={ci} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", minHeight: 0 }}>
                <div style={{ display: "flex", alignItems: "center", padding: "0 2px 2px", flexShrink: 0, fontSize: "4.4px", fontWeight: 800, letterSpacing: "0.05em", color: t.headerText, textTransform: "uppercase" }}>
                  <span style={{ width: rankW, textAlign: "center" }}>POS</span>
                  {showLogos && <span style={{ width: `${logoColW}px` }} />}
                  <span style={{ flex: 1, paddingLeft: "4px" }}>TEAM NAME</span>
                  <span style={{ width: statW, textAlign: "center" }}>MP</span>
                  <span style={{ width: statW, textAlign: "center" }}>WIN</span>
                  <span style={{ width: statW, textAlign: "center" }}>PP</span>
                  <span style={{ width: statW, textAlign: "center" }}>KP</span>
                  <span style={{ width: totalW, textAlign: "center", color: "#fde047" }}>TOTAL</span>
                </div>

                <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: tight ? "1.5px" : "2.5px" }}>
                  {col.map((row, idx) => {
                    const rank = ci * perCol + idx + 1;
                    return (
                      <div
                        key={row.teamId}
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
                        <span style={{ position: "relative", zIndex: 1, width: rankW, textAlign: "center", fontSize: rowFs, fontWeight: 900, fontFamily: "monospace", color: "#111827", flexShrink: 0 }}>
                          {String(rank).padStart(2, "0")}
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
                            <TeamLogoImg logo={logoMap.get(row.teamId)} fontSize={rowFs} sizePx={Math.max(8, logoColW - 3)} />
                          </span>
                        )}

                        <span style={{ position: "relative", zIndex: 1, flex: 1, minWidth: 0, paddingLeft: "5px", fontSize: rowFs, fontWeight: 800, color: "#111827", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {getDisplayTeamName(row.teamId, row.teamName)}
                        </span>

                        <span style={{ position: "relative", zIndex: 1, width: statW, textAlign: "center", fontSize: rowFs, fontWeight: 700, fontFamily: "monospace", color: "#1f2937" }}>
                          {String(row.matchCount).padStart(2, "0")}
                        </span>
                        <span style={{ position: "relative", zIndex: 1, width: statW, textAlign: "center", fontSize: rowFs, fontWeight: 800, fontFamily: "monospace", color: row.chickenDinners > 0 ? "#b45309" : "#1f2937" }}>
                          {String(row.chickenDinners).padStart(2, "0")}
                        </span>
                        <span style={{ position: "relative", zIndex: 1, width: statW, textAlign: "center", fontSize: rowFs, fontWeight: 700, fontFamily: "monospace", color: "#1f2937" }}>
                          {String(row.placementPoints).padStart(2, "0")}
                        </span>
                        <span style={{ position: "relative", zIndex: 1, width: statW, textAlign: "center", fontSize: rowFs, fontWeight: 700, fontFamily: "monospace", color: "#1f2937" }}>
                          {String(row.totalKills).padStart(2, "0")}
                        </span>
                        <span
                          style={{
                            position: "relative",
                            zIndex: 1,
                            width: totalW,
                            height: "100%",
                            background: "linear-gradient(180deg, #dc2626 0%, #991b1b 100%)",
                            color: "#ffffff",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: rowFs,
                            fontWeight: 900,
                            fontFamily: "monospace",
                            flexShrink: 0,
                          }}
                        >
                          {String(row.totalPoints).padStart(2, "0")}
                        </span>
                      </div>
                    );
                  })}
                  {col.length < perCol && <div style={{ flex: perCol - col.length, minHeight: 0 }} />}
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

      const perCol = twoCol ? Math.ceil(items.length / 2) : items.length;
      const cols = twoCol
        ? [items.slice(0, perCol), items.slice(perCol)].filter((c) => c.length > 0)
        : [items];
      const showItemLogo = activeTab === "warhead" && showLogos;
      const rowFs = twoCol ? "5.8px" : perCol > 13 ? "6px" : "6.8px";
      const logoColW = twoCol ? 11 : 14;

      return (
        <div style={{ flex: 1, minHeight: 0, display: "flex", gap: "5px" }}>
          {cols.map((col, ci) => (
            <div key={ci} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", minHeight: 0 }}>
              <div style={{ display: "flex", alignItems: "center", padding: "0 2px 2px", flexShrink: 0, fontSize: "4.4px", fontWeight: 800, letterSpacing: "0.05em", color: t.headerText, textTransform: "uppercase" }}>
                <span style={{ width: "15px", textAlign: "center" }}>POS</span>
                {showItemLogo && <span style={{ width: `${logoColW}px` }} />}
                <span style={{ flex: 1, paddingLeft: "4px" }}>{activeTab === "warhead" ? "TEAM NAME" : "PLAYER"}</span>
                <span style={{ width: "24px", textAlign: "center", color: "#fde047" }}>KILLS</span>
              </div>
              <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: "2px" }}>
                {col.map((item, idx) => {
                  const rank = ci * perCol + idx + 1;
                  return (
                    <div
                      key={item.id}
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
                      <span style={{ position: "relative", zIndex: 1, width: "15px", textAlign: "center", fontSize: rowFs, fontWeight: 900, fontFamily: "monospace", color: "#111827", flexShrink: 0 }}>
                        {String(rank).padStart(2, "0")}
                      </span>
                      {showItemLogo && (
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
                          <TeamLogoImg logo={item.logo} fontSize={rowFs} sizePx={Math.max(8, logoColW - 3)} />
                        </span>
                      )}
                      <span style={{ position: "relative", zIndex: 1, flex: 1, minWidth: 0, paddingLeft: "5px", fontSize: rowFs, fontWeight: 800, color: "#111827", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {item.label}
                      </span>
                      <span
                        style={{
                          position: "relative",
                          zIndex: 1,
                          width: "24px",
                          height: "100%",
                          background: "linear-gradient(180deg, #dc2626 0%, #991b1b 100%)",
                          color: "#ffffff",
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontSize: rowFs,
                          fontWeight: 900,
                          fontFamily: "monospace",
                          flexShrink: 0,
                        }}
                      >
                        {String(item.kills).padStart(2, "0")}
                      </span>
                    </div>
                  );
                })}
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
