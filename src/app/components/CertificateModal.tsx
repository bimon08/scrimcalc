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
  groupFilter: string;
  setGroupFilter: (v: string) => void;
  onClose: () => void;
}

function getDefaultAwardTitle(rank: number): string {
  if (rank === 1) return "CHAMPIONS";
  if (rank === 2) return "1ST RUNNER UP";
  if (rank === 3) return "2ND RUNNER UP";
  return `#${String(rank).padStart(2, "0")} PLACE`;
}

function formatTodayDate(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, "0");
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const yyyy = now.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

export default function CertificateModal({
  tournament,
  standings,
  groupFilter,
  setGroupFilter,
  onClose,
}: Props) {
  const [format, setFormat] = useState<PosterFormat>("poster");
  const [showLogos, toggleShowLogos] = useShowTeamLogosPreference();
  const [nameMode, setNameMode] = useTeamNameModePreference();
  const [posterMeta, setPosterMeta] = usePosterMetaPreference();

  const [selectedTeamId, setSelectedTeamId] = useState<string>("");
  const [customAwardTitle, setCustomAwardTitle] = useState<string>("");
  const [signatureText, setSignatureText] = useState<string>("");
  const [certDate, setCertDate] = useState<string>(() => formatTodayDate());

  const activeTeams = tournament.teams.filter(
    (t) => !t.out && (!tournament.splitEnabled || groupFilter === "all" || t.group === groupFilter)
  );

  const rawFilteredStandings =
    tournament.splitEnabled && groupFilter !== "all"
      ? standings.filter((row) => {
          const team = tournament.teams.find((t) => t.id === row.teamId);
          return team?.group === groupFilter;
        })
      : standings;

  const filteredStandings: StandingRow[] =
    rawFilteredStandings.length > 0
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

  const teamMap = new Map(tournament.teams.map((t) => [t.id, t]));
  const logoMap = new Map<string, string>();
  tournament.teams.forEach((t) => {
    if (t.logo) logoMap.set(t.id, t.logo);
  });

  const getDisplayTeamName = (teamId: string | undefined, fallbackName: string): string => {
    return resolveTeamDisplayLabel(teamId ? teamMap.get(teamId) : undefined, fallbackName, nameMode);
  };

  useEffect(() => {
    if (filteredStandings.length === 0) {
      setSelectedTeamId("");
      return;
    }
    if (!selectedTeamId || !filteredStandings.some((r) => r.teamId === selectedTeamId)) {
      setSelectedTeamId(filteredStandings[0].teamId);
    }
  }, [filteredStandings, selectedTeamId]);

  const selectedIdx = Math.max(
    0,
    filteredStandings.findIndex((r) => r.teamId === selectedTeamId)
  );
  const selectedRow: StandingRow = filteredStandings[selectedIdx] ?? {
    teamId: "placeholder",
    teamName: "Team Name",
    group: "—",
    players: [],
    totalPoints: 0,
    chickenDinners: 0,
    placementPoints: 0,
    totalKills: 0,
    lastMatchPosition: 0,
    positions: [],
    matchCount: 0,
  };
  const selectedRank = filteredStandings.length > 0 ? selectedIdx + 1 : 1;
  const displayTeamName = getDisplayTeamName(selectedRow.teamId, selectedRow.teamName);
  const awardTitle = (customAwardTitle.trim() || getDefaultAwardTitle(selectedRank)).toUpperCase();
  const displaySig = signatureText.trim() || posterMeta.organiser.trim() || "Organiser";
  const displayDate = certDate.trim() || formatTodayDate();

  const groupText =
    tournament.splitEnabled && groupFilter !== "all"
      ? groupFilter === "final"
        ? "FINAL"
        : `GROUP ${groupFilter}`
      : "";

  const modeOptions = filteredStandings.map((row, idx) => {
    const rank = idx + 1;
    const name = getDisplayTeamName(row.teamId, row.teamName);
    const shortAward = rank === 1 ? "Champions" : rank === 2 ? "1st Runner Up" : rank === 3 ? "2nd Runner Up" : `#${rank}`;
    return {
      key: row.teamId,
      label: `#${String(rank).padStart(2, "0")} · ${name} (${shortAward})`,
    };
  });

  const activeModeLabel =
    filteredStandings.length > 0
      ? `#${String(selectedRank).padStart(2, "0")} · ${displayTeamName}`
      : "No teams yet";

  // ── Poster 1: Frost Tactical Certificate (matches PointCalc reference) ──
  const renderFrostCertificate = (t: Theme) => {
    const isWide = format === "landscape";
    const cardAspect = format === "poster" ? "4/5" : isWide ? "16/9" : "1/1";
    const condFont = "'Barlow Condensed', 'Inter', sans-serif";
    const eventTitle = tournament.name || "Event Name";
    const logoBoxSize = isWide ? 42 : format === "square" ? 54 : 68;
    const awardFs =
      awardTitle.length > 13
        ? isWide ? "13px" : "16px"
        : isWide ? "16px" : "21px";

    return (
      <div
        className="relative overflow-hidden"
        style={{ width: "100%", aspectRatio: cardAspect, background: t.bg }}
      >
        <CardBgImage src={t.bgImage} />
        {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}

        <div className="relative z-10 h-full flex flex-col" style={{ padding: isWide ? "6px 10px" : "9px 10px 7px" }}>
          {/* Top metadata + Organiser */}
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", minHeight: "12px", flexShrink: 0 }}>
            <span style={{ fontSize: "5.2px", fontWeight: 600, color: "rgba(224,242,254,0.85)", minWidth: "44px" }}>
              {posterMeta.weekDay.trim()}
            </span>
            <div style={{ textAlign: "center", flex: 1 }}>
              {posterMeta.organiser.trim() && (
                <>
                  <div style={{ fontSize: "7.2px", fontWeight: 700, color: "#ffffff", lineHeight: 1.05 }}>
                    {posterMeta.organiser.trim()}
                  </div>
                  <div style={{ fontSize: "4px", fontWeight: 700, letterSpacing: "0.28em", color: "rgba(224,242,254,0.75)", marginTop: "1px" }}>
                    PRESENTS
                  </div>
                </>
              )}
            </div>
            <div style={{ minWidth: "44px", display: "flex", justifyContent: "flex-end" }}>
              {groupText && (
                <span style={{ fontSize: "5.2px", fontWeight: 800, color: t.badgeText, background: t.badgeBg, borderRadius: "3px", padding: "1px 4px", letterSpacing: "0.06em" }}>
                  {groupText}
                </span>
              )}
            </div>
          </div>

          {/* Title: CERTIFICATE OF APPRECIATION + Event Name pill */}
          <div style={{ textAlign: "center", flexShrink: 0, marginTop: isWide ? "2px" : "5px" }}>
            <div style={{ fontSize: isWide ? "6.2px" : "7.5px", fontWeight: 800, letterSpacing: "0.18em", color: "rgba(224,242,254,0.92)", lineHeight: 1.1 }}>
              CERTIFICATE OF
            </div>
            <div
              style={{
                fontFamily: condFont,
                fontSize: isWide ? "17px" : "22px",
                fontWeight: 900,
                color: "#ffffff",
                letterSpacing: "0.04em",
                lineHeight: 0.92,
                textShadow: t.titleShadow,
                marginTop: "1px",
              }}
            >
              APPRECIATION
            </div>

            <div style={{ display: "flex", justifyContent: "center", marginTop: isWide ? "3px" : "4px" }}>
              <span
                style={{
                  background: "linear-gradient(180deg, #ffffff 0%, #dbeafe 100%)",
                  color: "#06214c",
                  borderRadius: "4px",
                  padding: "2px 18px",
                  fontSize: "6.8px",
                  fontWeight: 800,
                  letterSpacing: "0.03em",
                  boxShadow: "0 2px 8px rgba(0,0,0,0.28)",
                  maxWidth: "78%",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {eventTitle}
              </span>
            </div>
          </div>

          {/* Inner framed certificate card */}
          <div
            style={{
              position: "relative",
              flex: 1,
              minHeight: 0,
              marginTop: isWide ? "-5px" : "-6px",
              borderRadius: "8px",
              border: "1px solid rgba(125,211,252,0.58)",
              background: "linear-gradient(180deg, rgba(6,28,66,0.34) 0%, rgba(4,20,52,0.56) 100%)",
              padding: isWide ? "8px 10px 6px" : "10px 10px 8px",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <div style={{ fontSize: "5.2px", fontWeight: 800, letterSpacing: "0.24em", color: "rgba(224,242,254,0.88)", marginTop: "2px" }}>
              SCRIMS
            </div>

            {/* Center rounded logo card */}
            {showLogos ? (
              <div
                style={{
                  width: `${logoBoxSize}px`,
                  height: `${logoBoxSize}px`,
                  borderRadius: "10px",
                  background: "linear-gradient(180deg, #e0f2fe 0%, #bae6fd 100%)",
                  border: "1.5px solid rgba(255,255,255,0.88)",
                  boxShadow: "0 8px 22px rgba(2,12,32,0.45)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  overflow: "hidden",
                  padding: "4px",
                  flexShrink: 0,
                }}
              >
                <TeamLogoImg logo={logoMap.get(selectedRow.teamId)} fontSize="18px" sizePx={logoBoxSize - 10} />
              </div>
            ) : (
              <div
                style={{
                  padding: "5px 14px",
                  borderRadius: "8px",
                  background: "rgba(224,242,254,0.16)",
                  border: "1px solid rgba(186,230,253,0.45)",
                  fontFamily: condFont,
                  fontSize: "18px",
                  fontWeight: 900,
                  color: "#ffffff",
                }}
              >
                #{String(selectedRank).padStart(2, "0")}
              </div>
            )}

            {/* Team Name + CHAMPIONS + Stats */}
            <div style={{ textAlign: "center", width: "100%", flexShrink: 0 }}>
              <div style={{ fontSize: isWide ? "7.5px" : "8.8px", fontWeight: 700, color: "#e0f2fe", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", padding: "0 12px" }}>
                {displayTeamName}
              </div>
              <div
                style={{
                  fontFamily: condFont,
                  fontSize: awardFs,
                  fontWeight: 900,
                  color: "#ffffff",
                  letterSpacing: "0.04em",
                  lineHeight: 0.94,
                  textShadow: "0 2px 12px rgba(56,189,248,0.45)",
                  marginTop: "1px",
                }}
              >
                {awardTitle}
              </div>

              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: isWide ? "12px" : "14px", marginTop: isWide ? "3px" : "6px" }}>
                {[
                  { label: "POS.P", val: selectedRow.placementPoints },
                  { label: "TOTAL", val: selectedRow.totalPoints, highlight: true },
                  { label: "FIN.P", val: selectedRow.totalKills },
                ].map((stat) => (
                  <div key={stat.label} style={{ textAlign: "center", minWidth: "24px" }}>
                    <div style={{ fontSize: "4.4px", fontWeight: 700, letterSpacing: "0.08em", color: "rgba(186,230,253,0.8)" }}>
                      {stat.label}
                    </div>
                    <div
                      style={{
                        fontFamily: condFont,
                        fontSize: stat.highlight ? (isWide ? "11px" : "13px") : (isWide ? "9.5px" : "11px"),
                        fontWeight: 900,
                        color: stat.highlight ? "#ffffff" : "rgba(255,255,255,0.92)",
                        lineHeight: 1,
                      }}
                    >
                      {String(stat.val).padStart(2, "0")}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Bottom-right Signature + Date card */}
            <div
              style={{
                position: "absolute",
                right: "6px",
                bottom: "-10px",
                width: isWide ? "44px" : "48px",
                borderRadius: "6px",
                background: "linear-gradient(180deg, #e0f2fe 0%, #bae6fd 100%)",
                border: "1px solid rgba(255,255,255,0.9)",
                boxShadow: "0 4px 12px rgba(2,12,32,0.4)",
                padding: "4px 4px 3px",
                textAlign: "center",
                color: "#06214c",
              }}
            >
              <div style={{ fontSize: "4.6px", fontWeight: 800, fontStyle: "italic", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", lineHeight: 1.1 }}>
                {displaySig}
              </div>
              <div style={{ height: "1px", background: "rgba(6,33,76,0.28)", margin: "2px 4px 1px" }} />
              <div style={{ fontSize: "3.3px", fontWeight: 800, letterSpacing: "0.08em", opacity: 0.72 }}>
                SIGNATURE
              </div>
              <div style={{ fontSize: "3.3px", fontWeight: 700, opacity: 0.65, marginTop: "3px" }}>
                DATE
              </div>
              <div style={{ fontFamily: condFont, fontSize: "5.8px", fontWeight: 900, lineHeight: 1 }}>
                {displayDate}
              </div>
            </div>
          </div>

          {/* Bottom footer: game label left, ScrimCalc center/left */}
          <div style={{ flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: isWide ? "4px" : "7px", paddingRight: "54px", minHeight: "10px" }}>
            {posterMeta.gameLabel.trim() ? (
              <span style={{ fontFamily: condFont, fontSize: "6.5px", fontWeight: 900, letterSpacing: "0.05em", color: "#ffffff", textTransform: "uppercase", lineHeight: 1 }}>
                {posterMeta.gameLabel.trim()}
              </span>
            ) : <span />}
            <span style={{ fontSize: "5.5px", fontWeight: 700, letterSpacing: "0.08em", color: t.footerText }}>
              {APP_NAME}
            </span>
          </div>
        </div>
      </div>
    );
  };

  // ── Poster 2: Crimson Oni Certificate ────────────────────────────────────
  const renderOniCertificate = (t: Theme) => {
    const isWide = format === "landscape";
    const cardAspect = format === "poster" ? "4/5" : isWide ? "16/9" : "1/1";
    const condFont = "'Barlow Condensed', 'Inter', sans-serif";
    const eventTitle = (tournament.name || "EVENT NAME").toUpperCase();
    const logoBoxSize = isWide ? 40 : format === "square" ? 50 : 62;
    const awardFs =
      awardTitle.length > 13
        ? isWide ? "12px" : "15px"
        : isWide ? "15px" : "19px";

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

        <div className="relative z-10 h-full flex flex-col" style={{ padding: isWide ? "6px 8px" : "8px 8px 6px" }}>
          {/* Header */}
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", minHeight: "11px", flexShrink: 0 }}>
            <span style={{ fontSize: "5.4px", fontWeight: 600, color: "rgba(255,255,255,0.88)", minWidth: "42px" }}>
              {posterMeta.weekDay.trim()}
            </span>
            <div style={{ textAlign: "center", flex: 1 }}>
              {posterMeta.organiser.trim() && (
                <>
                  <div style={{ fontSize: "7.2px", fontWeight: 800, color: "#facc15", lineHeight: 1.05 }}>
                    {posterMeta.organiser.trim()}
                  </div>
                  <div style={{ fontSize: "3.8px", fontWeight: 700, letterSpacing: "0.28em", color: "rgba(255,255,255,0.78)", marginTop: "1px" }}>
                    PRESENTS
                  </div>
                </>
              )}
            </div>
            <div style={{ minWidth: "42px", display: "flex", justifyContent: "flex-end" }}>
              {groupText && (
                <span style={{ fontSize: "5px", fontWeight: 900, color: t.badgeText, background: "#fde047", borderRadius: "2.5px", padding: "1px 4px" }}>
                  {groupText}
                </span>
              )}
            </div>
          </div>

          <div style={{ textAlign: "center", flexShrink: 0, marginTop: "2px" }}>
            <div style={{ fontSize: "5.5px", fontWeight: 800, letterSpacing: "0.2em", color: "#fde047" }}>
              CERTIFICATE OF
            </div>
            <div style={{ fontFamily: condFont, fontSize: isWide ? "16px" : "20px", fontWeight: 900, color: "#ffffff", letterSpacing: "0.05em", lineHeight: 0.94, textShadow: t.titleShadow }}>
              APPRECIATION
            </div>
          </div>

          {/* Yellow brush ribbon + Crimson panel */}
          <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", marginTop: "3px" }}>
            <div style={{ display: "flex", justifyContent: "center", marginBottom: "-5px", position: "relative", zIndex: 2, flexShrink: 0 }}>
              <span style={{ position: "relative", display: "inline-flex", alignItems: "center", justifyContent: "center", padding: "2.5px 16px" }}>
                <svg viewBox="0 0 180 26" preserveAspectRatio="none" aria-hidden="true" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block" }}>
                  <path d="M14 1.8 L42 1.0 L76 2.1 L114 0.9 L149 1.9 L166 1.2 L176 13.0 L170 21.2 L152 22.2 L114 21.4 L70 22.3 L29 21.4 L10 22.1 L3 13.4 Z" fill="#eab308" />
                  <path d="M16 3.0 L45 2.0 L82 3.0 L118 1.9 L152 2.8 L164 2.4 L172 12.6 L166 19.6 L146 20.6 L108 19.8 L64 20.6 L28 19.8 L13 20.4 L7 13.0 Z" fill="#fde047" />
                </svg>
                <span style={{ position: "relative", zIndex: 1, color: "#1a0a06", fontSize: "6px", fontWeight: 900, letterSpacing: "0.08em", lineHeight: 1.05, maxWidth: "160px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {eventTitle}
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
                alignItems: "center",
                justifyContent: "space-between",
                background: t.tableBg,
                border: `1px solid ${t.tableBorder}`,
                borderRadius: "7px",
                padding: isWide ? "8px 8px 5px" : "10px 8px 7px",
              }}
            >
              <svg viewBox="0 0 16 16" aria-hidden="true" style={{ position: "absolute", top: "-1px", left: "-1px", width: "11px", height: "11px", pointerEvents: "none" }}>
                <path d="M1 12 L1 3.6 L3.6 1 L12 1 L9.6 2.6 L4.2 2.6 L2.6 4.2 L2.6 9.6 Z" fill="#fde047" opacity="0.85" />
              </svg>
              <svg viewBox="0 0 16 16" aria-hidden="true" style={{ position: "absolute", top: "-1px", right: "-1px", width: "11px", height: "11px", pointerEvents: "none" }}>
                <path d="M4 1 L12.4 1 L15 3.6 L15 12 L13.4 9.6 L13.4 4.2 L11.8 2.6 L6.4 2.6 Z" fill="#fde047" opacity="0.85" />
              </svg>
              <svg viewBox="0 0 16 16" aria-hidden="true" style={{ position: "absolute", bottom: "-1px", left: "-1px", width: "11px", height: "11px", pointerEvents: "none" }}>
                <path d="M1 4 L1 12.4 L3.6 15 L12 15 L9.6 13.4 L4.2 13.4 L2.6 11.8 L2.6 6.4 Z" fill="#fde047" opacity="0.85" />
              </svg>
              <svg viewBox="0 0 16 16" aria-hidden="true" style={{ position: "absolute", bottom: "-1px", right: "-1px", width: "11px", height: "11px", pointerEvents: "none" }}>
                <path d="M15 4 L15 12.4 L12.4 15 L4 15 L6.4 13.4 L11.8 13.4 L13.4 11.8 L13.4 6.4 Z" fill="#fde047" opacity="0.85" />
              </svg>

              <div style={{ fontSize: "4.6px", fontWeight: 700, letterSpacing: "0.24em", color: "rgba(255,228,230,0.85)" }}>
                SCRIMS
              </div>

              {showLogos ? (
                <div
                  style={{
                    width: `${logoBoxSize}px`,
                    height: `${logoBoxSize}px`,
                    borderRadius: "9px",
                    background: "linear-gradient(180deg, #ffffff 0%, #fef08a 100%)",
                    border: "2px solid #facc15",
                    boxShadow: "0 8px 20px rgba(0,0,0,0.45)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    overflow: "hidden",
                    padding: "4px",
                  }}
                >
                  <TeamLogoImg logo={logoMap.get(selectedRow.teamId)} fontSize="16px" sizePx={logoBoxSize - 10} />
                </div>
              ) : (
                <div style={{ background: "#fde047", color: "#1a0a06", borderRadius: "6px", padding: "4px 12px", fontFamily: condFont, fontSize: "16px", fontWeight: 900 }}>
                  #{String(selectedRank).padStart(2, "0")}
                </div>
              )}

              <div style={{ textAlign: "center", width: "100%" }}>
                <div style={{ fontSize: isWide ? "7px" : "8.2px", fontWeight: 700, color: "#fef9c3", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", padding: "0 10px" }}>
                  {displayTeamName}
                </div>
                <div style={{ fontFamily: condFont, fontSize: awardFs, fontWeight: 900, color: "#ffffff", letterSpacing: "0.04em", lineHeight: 0.94 }}>
                  {awardTitle}
                </div>

                <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "8px", marginTop: isWide ? "3px" : "5px" }}>
                  {[
                    { label: "POS.P", val: selectedRow.placementPoints },
                    { label: "TOTAL", val: selectedRow.totalPoints, highlight: true },
                    { label: "FIN.P", val: selectedRow.totalKills },
                  ].map((stat) => (
                    <div
                      key={stat.label}
                      style={{
                        background: "rgba(16,5,9,0.88)",
                        border: `1px solid ${stat.highlight ? "rgba(250,204,21,0.65)" : "rgba(255,255,255,0.12)"}`,
                        borderRadius: "4px",
                        padding: "2px 7px",
                        minWidth: "28px",
                        textAlign: "center",
                      }}
                    >
                      <div style={{ fontSize: "4px", fontWeight: 700, color: stat.highlight ? "#fde047" : "rgba(255,228,230,0.75)" }}>
                        {stat.label}
                      </div>
                      <div style={{ fontFamily: condFont, fontSize: stat.highlight ? "11px" : "9.5px", fontWeight: 900, color: "#ffffff", lineHeight: 1 }}>
                        {String(stat.val).padStart(2, "0")}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div style={{ width: "100%", display: "flex", alignItems: "flex-end", justifyContent: "space-between", padding: "2px 4px 0", borderTop: "1px solid rgba(255,255,255,0.12)" }}>
                <div style={{ textAlign: "left" }}>
                  <div style={{ fontSize: "3.5px", fontWeight: 700, color: "rgba(255,228,230,0.7)" }}>DATE</div>
                  <div style={{ fontFamily: condFont, fontSize: "6px", fontWeight: 800, color: "#fde047" }}>{displayDate}</div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: "4.6px", fontWeight: 700, fontStyle: "italic", color: "#ffffff" }}>{displaySig}</div>
                  <div style={{ fontSize: "3.4px", fontWeight: 700, color: "rgba(255,228,230,0.7)", letterSpacing: "0.08em" }}>SIGNATURE</div>
                </div>
              </div>
            </div>
          </div>

          {/* Wavy brush footer */}
          <div style={{ flexShrink: 0, marginTop: isWide ? "3px" : "5px", display: "flex", flexDirection: "column", alignItems: "center", gap: "2px" }}>
            <svg viewBox="0 0 240 14" preserveAspectRatio="none" aria-hidden="true" style={{ width: "62%", height: "5px", display: "block" }}>
              <path d="M4 8.3 L18 6.5 L31 7.3 L48 5.2 L65 6.0 L86 4.7 L103 5.5 L124 3.6 L142 4.5 L161 3.9 L180 5.1 L197 4.8 L215 6.2 L236 7.4 L217 8.4 L199 8.0 L181 9.4 L159 8.6 L138 9.8 L116 8.8 L95 9.6 L73 8.4 L51 9.4 L32 8.7 L15 9.0 Z" fill="#eab308" />
              <path d="M18 7.8 L39 6.3 L62 6.0 L91 5.0 L121 4.2 L149 4.5 L178 5.4 L204 6.5 L224 7.4 L201 8.1 L172 8.6 L143 8.4 L112 8.7 L78 8.3 L44 8.5 Z" fill="#fde047" />
            </svg>
            <div style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", minHeight: "9px" }}>
              <span style={{ width: "36px" }} />
              {posterMeta.gameLabel.trim() ? (
                <span style={{ fontFamily: condFont, fontSize: "6.5px", fontWeight: 900, letterSpacing: "0.06em", color: "#ffffff", textTransform: "uppercase", lineHeight: 1 }}>
                  {posterMeta.gameLabel.trim()}
                </span>
              ) : <span />}
              <span style={{ width: "36px", textAlign: "right", fontSize: "5.2px", fontWeight: 700, color: t.footerText }}>
                {APP_NAME}
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  };

  // ── Poster 3: Cyber Volt Certificate ─────────────────────────────────────
  const renderVoltCertificate = (t: Theme) => {
    const isWide = format === "landscape";
    const cardAspect = format === "poster" ? "4/5" : isWide ? "16/9" : "1/1";
    const condFont = "'Barlow Condensed', 'Inter', sans-serif";
    const eventTitle = tournament.name || "Event Name";
    const logoBoxSize = isWide ? 40 : format === "square" ? 50 : 62;
    const awardFs =
      awardTitle.length > 13
        ? isWide ? "13px" : "16px"
        : isWide ? "16px" : "20px";

    return (
      <div
        className="relative overflow-hidden"
        style={{ width: "100%", aspectRatio: cardAspect, background: t.bg }}
      >
        <CardBgImage src={t.bgImage} />
        {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}

        {/* Yellow outer chevron side rails */}
        <svg viewBox="0 0 18 400" preserveAspectRatio="none" aria-hidden="true" style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: "9px", height: "100%", pointerEvents: "none", zIndex: 12 }}>
          <path d="M0 0 H15 V72 L8 82 V318 L15 328 V400 H0 Z" fill="#facc15" />
          <path d="M7 90 L14 82 V88 L7 96 Z" fill="#facc15" />
          <path d="M7 101 L14 93 V99 L7 107 Z" fill="#facc15" />
          <path d="M7 293 L14 301 V307 L7 299 Z" fill="#facc15" />
          <path d="M7 304 L14 312 V318 L7 310 Z" fill="#facc15" />
        </svg>
        <svg viewBox="0 0 18 400" preserveAspectRatio="none" aria-hidden="true" style={{ position: "absolute", top: 0, bottom: 0, right: 0, width: "9px", height: "100%", pointerEvents: "none", zIndex: 12 }}>
          <path d="M3 0 H18 V400 H3 V328 L10 318 V82 L3 72 Z" fill="#facc15" />
          <path d="M4 82 L11 90 V96 L4 88 Z" fill="#facc15" />
          <path d="M4 93 L11 101 V107 L4 99 Z" fill="#facc15" />
          <path d="M4 301 L11 293 V299 L4 307 Z" fill="#facc15" />
          <path d="M4 312 L11 304 V310 L4 318 Z" fill="#facc15" />
        </svg>

        <div className="relative z-10 h-full flex flex-col" style={{ padding: isWide ? "6px 14px" : "8px 14px 6px" }}>
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", minHeight: "11px", flexShrink: 0 }}>
            <div style={{ minWidth: "44px" }}>
              {groupText && (
                <span style={{ fontSize: "5px", fontWeight: 900, color: "#090a0e", background: "#facc15", borderRadius: "2px", padding: "1px 4px" }}>
                  {groupText}
                </span>
              )}
            </div>
            <div style={{ textAlign: "center", flex: 1 }}>
              {posterMeta.organiser.trim() && (
                <>
                  <div style={{ fontSize: "7px", fontWeight: 700, color: "#ffffff", lineHeight: 1.05 }}>{posterMeta.organiser.trim()}</div>
                  <div style={{ fontSize: "3.8px", fontWeight: 700, letterSpacing: "0.28em", color: "rgba(255,255,255,0.68)", marginTop: "1px" }}>PRESENTS</div>
                </>
              )}
            </div>
            <span style={{ fontSize: "5.2px", fontWeight: 600, color: "rgba(255,255,255,0.85)", minWidth: "44px", textAlign: "right" }}>
              {posterMeta.weekDay.trim()}
            </span>
          </div>

          <div style={{ textAlign: "center", flexShrink: 0, marginTop: "2px" }}>
            <div style={{ fontSize: "5.2px", fontWeight: 800, letterSpacing: "0.2em", color: "rgba(255,255,255,0.86)" }}>
              CERTIFICATE OF APPRECIATION
            </div>
            <div style={{ fontFamily: condFont, fontSize: isWide ? "14px" : "17px", fontWeight: 900, color: "#facc15", letterSpacing: "0.04em", lineHeight: 0.94, marginTop: "1px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {eventTitle}
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "6px", marginTop: "3px" }}>
              <span style={{ width: "10px", height: "1.5px", background: "#facc15" }} />
              <span style={{ background: "#ffffff", color: "#090a0e", borderRadius: "2px", padding: "1.5px 10px", fontSize: "5px", fontWeight: 900, letterSpacing: "0.14em" }}>
                SCRIMS
              </span>
              <span style={{ width: "10px", height: "1.5px", background: "#facc15" }} />
            </div>
          </div>

          {/* Center dark carbon award card */}
          <div
            style={{
              flex: 1,
              minHeight: 0,
              marginTop: "6px",
              borderRadius: "6px",
              background: "rgba(15,17,24,0.88)",
              border: "1px solid rgba(250,204,21,0.34)",
              padding: isWide ? "6px 10px" : "10px 10px 8px",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            {showLogos ? (
              <div
                style={{
                  width: `${logoBoxSize}px`,
                  height: `${logoBoxSize}px`,
                  borderRadius: "8px",
                  background: "#facc15",
                  border: "2px solid #fde047",
                  boxShadow: "0 8px 20px rgba(0,0,0,0.5)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  overflow: "hidden",
                  padding: "4px",
                }}
              >
                <TeamLogoImg logo={logoMap.get(selectedRow.teamId)} fontSize="16px" sizePx={logoBoxSize - 10} />
              </div>
            ) : (
              <div style={{ background: "#facc15", color: "#090a0e", borderRadius: "5px", padding: "4px 12px", fontFamily: condFont, fontSize: "16px", fontWeight: 900 }}>
                #{String(selectedRank).padStart(2, "0")}
              </div>
            )}

            <div style={{ textAlign: "center", width: "100%" }}>
              <div style={{ fontSize: isWide ? "7.2px" : "8.5px", fontWeight: 700, color: "#e5e7eb", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {displayTeamName}
              </div>
              <div style={{ fontFamily: condFont, fontSize: awardFs, fontWeight: 900, color: "#facc15", letterSpacing: "0.05em", lineHeight: 0.94 }}>
                {awardTitle}
              </div>

              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "10px", marginTop: isWide ? "3px" : "6px" }}>
                {[
                  { label: "POS.P", val: selectedRow.placementPoints },
                  { label: "TOTAL", val: selectedRow.totalPoints, highlight: true },
                  { label: "FIN.P", val: selectedRow.totalKills },
                ].map((stat, si) => (
                  <div key={stat.label} style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    {si > 0 && <span style={{ width: "1px", height: "14px", background: "rgba(255,255,255,0.2)" }} />}
                    <div style={{ textAlign: "center" }}>
                      <div style={{ fontSize: "4.2px", fontWeight: 800, color: stat.highlight ? "#facc15" : "rgba(255,255,255,0.65)" }}>{stat.label}</div>
                      <div style={{ fontFamily: condFont, fontSize: stat.highlight ? "11.5px" : "10px", fontWeight: 900, color: "#ffffff", lineHeight: 1 }}>
                        {String(stat.val).padStart(2, "0")}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ width: "100%", display: "flex", alignItems: "flex-end", justifyContent: "space-between", paddingTop: "3px", borderTop: "1px solid rgba(255,255,255,0.12)" }}>
              <div>
                <div style={{ fontSize: "3.5px", fontWeight: 700, color: "rgba(255,255,255,0.55)" }}>DATE</div>
                <div style={{ fontFamily: condFont, fontSize: "6px", fontWeight: 800, color: "#facc15" }}>{displayDate}</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: "4.6px", fontWeight: 700, fontStyle: "italic", color: "#ffffff" }}>{displaySig}</div>
                <div style={{ fontSize: "3.4px", fontWeight: 700, color: "rgba(255,255,255,0.55)", letterSpacing: "0.08em" }}>SIGNATURE</div>
              </div>
            </div>
          </div>

          <div style={{ flexShrink: 0, marginTop: isWide ? "3px" : "5px", display: "flex", alignItems: "center", justifyContent: "center", gap: "6px", minHeight: "10px" }}>
            {posterMeta.gameLabel.trim() && (
              <span style={{ fontFamily: condFont, fontSize: "6.8px", fontWeight: 900, letterSpacing: "0.06em", color: "#ffffff", textTransform: "uppercase", lineHeight: 1 }}>
                {posterMeta.gameLabel.trim()}
              </span>
            )}
            {posterMeta.gameLabel.trim() && <span style={{ width: "1px", height: "8px", background: "rgba(255,255,255,0.38)" }} />}
            <span style={{ fontSize: "5.5px", fontWeight: 800, letterSpacing: "0.1em", color: "rgba(255,255,255,0.9)", textTransform: "uppercase" }}>
              {APP_NAME}
            </span>
          </div>
        </div>
      </div>
    );
  };

  // ── Poster 4: Glacier Frost Certificate ──────────────────────────────────
  const renderGlacierCertificate = (t: Theme) => {
    const isWide = format === "landscape";
    const cardAspect = format === "poster" ? "4/5" : isWide ? "16/9" : "1/1";
    const condFont = "'Barlow Condensed', 'Inter', sans-serif";
    const eventTitle = tournament.name || "Event Name";
    const logoBoxSize = isWide ? 40 : format === "square" ? 50 : 62;
    const awardFs =
      awardTitle.length > 13
        ? isWide ? "12px" : "15px"
        : isWide ? "15px" : "19px";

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

        <div className="relative z-10 h-full flex flex-col" style={{ padding: isWide ? "6px 10px" : "8px 10px 6px" }}>
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", minHeight: "11px", flexShrink: 0 }}>
            <span style={{ fontSize: "5.2px", fontWeight: 700, color: "#102e42", minWidth: "44px" }}>{posterMeta.weekDay.trim()}</span>
            <div style={{ textAlign: "center", flex: 1 }}>
              {posterMeta.organiser.trim() && (
                <>
                  <div style={{ fontSize: "7px", fontWeight: 700, color: "#0e3044", lineHeight: 1.05 }}>{posterMeta.organiser.trim()}</div>
                  <div style={{ fontSize: "3.8px", fontWeight: 700, letterSpacing: "0.28em", color: "#1e455e", marginTop: "1px" }}>PRESENTS</div>
                </>
              )}
            </div>
            <div style={{ minWidth: "44px", display: "flex", justifyContent: "flex-end" }}>
              {groupText && (
                <span style={{ fontSize: "5px", fontWeight: 800, color: "#ffffff", background: "#0c2d3e", borderRadius: "2.5px", padding: "1px 4px" }}>
                  {groupText}
                </span>
              )}
            </div>
          </div>

          <div style={{ textAlign: "center", flexShrink: 0, marginTop: "2px" }}>
            <div style={{ fontSize: "5.4px", fontWeight: 800, letterSpacing: "0.2em", color: "#163b52" }}>
              CERTIFICATE OF APPRECIATION
            </div>
            <div style={{ fontFamily: condFont, fontSize: isWide ? "15px" : "19px", fontWeight: 900, color: t.titleColor, textShadow: t.titleShadow, lineHeight: 0.94, marginTop: "1px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {eventTitle}
            </div>
          </div>

          <div
            style={{
              flex: 1,
              minHeight: 0,
              marginTop: "5px",
              borderRadius: "7px",
              background: "rgba(224,240,252,0.78)",
              border: "1px solid rgba(255,255,255,0.88)",
              padding: isWide ? "6px 10px" : "9px 10px 7px",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <span style={{ fontSize: "4.6px", fontWeight: 800, letterSpacing: "0.22em", color: "#0c2d3e" }}>SCRIMS</span>

            {showLogos ? (
              <div
                style={{
                  width: `${logoBoxSize}px`,
                  height: `${logoBoxSize}px`,
                  borderRadius: "9px",
                  background: "#ffffff",
                  border: "1.5px solid rgba(148,195,224,0.9)",
                  boxShadow: "0 6px 16px rgba(12,45,62,0.18)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  overflow: "hidden",
                  padding: "4px",
                }}
              >
                <TeamLogoImg logo={logoMap.get(selectedRow.teamId)} fontSize="16px" sizePx={logoBoxSize - 10} />
              </div>
            ) : (
              <div style={{ background: "#0c2d3e", color: "#ffffff", borderRadius: "5px", padding: "4px 12px", fontFamily: condFont, fontSize: "16px", fontWeight: 900 }}>
                #{String(selectedRank).padStart(2, "0")}
              </div>
            )}

            <div style={{ width: "100%", textAlign: "center" }}>
              <div
                style={{
                  background: "linear-gradient(180deg, #0b2d3e 0%, #15455d 55%, #0c3143 100%)",
                  borderRadius: "4px",
                  padding: "3px 10px",
                  margin: "0 6px",
                }}
              >
                <div style={{ fontSize: isWide ? "6.8px" : "7.8px", fontWeight: 700, color: "#bae6fd", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {displayTeamName}
                </div>
                <div style={{ fontFamily: condFont, fontSize: awardFs, fontWeight: 900, color: "#ffffff", letterSpacing: "0.04em", lineHeight: 0.94 }}>
                  {awardTitle}
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "6px", marginTop: isWide ? "3px" : "5px" }}>
                {[
                  { label: "POS.P", val: selectedRow.placementPoints },
                  { label: "TOTAL", val: selectedRow.totalPoints, highlight: true },
                  { label: "FIN.P", val: selectedRow.totalKills },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    style={{
                      background: stat.highlight ? "linear-gradient(180deg, #ffffff 0%, #cae4f8 100%)" : "rgba(255,255,255,0.92)",
                      border: "1px solid rgba(148,195,224,0.8)",
                      borderRadius: "3.5px",
                      padding: "2px 8px",
                      minWidth: "28px",
                      color: "#0b2838",
                    }}
                  >
                    <div style={{ fontSize: "4px", fontWeight: 800, opacity: 0.72 }}>{stat.label}</div>
                    <div style={{ fontFamily: condFont, fontSize: stat.highlight ? "11px" : "9.5px", fontWeight: 900, lineHeight: 1 }}>
                      {String(stat.val).padStart(2, "0")}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ width: "100%", display: "flex", alignItems: "flex-end", justifyContent: "space-between", paddingTop: "3px", borderTop: "1px solid rgba(12,45,62,0.16)" }}>
              <div>
                <div style={{ fontSize: "3.5px", fontWeight: 800, color: "rgba(12,45,62,0.68)" }}>DATE</div>
                <div style={{ fontFamily: condFont, fontSize: "6px", fontWeight: 900, color: "#0c2d3e" }}>{displayDate}</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: "4.6px", fontWeight: 700, fontStyle: "italic", color: "#0c2d3e" }}>{displaySig}</div>
                <div style={{ fontSize: "3.4px", fontWeight: 800, color: "rgba(12,45,62,0.68)", letterSpacing: "0.08em" }}>SIGNATURE</div>
              </div>
            </div>
          </div>

          <div style={{ flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", marginTop: isWide ? "3px" : "5px", minHeight: "14px" }}>
            {posterMeta.gameLabel.trim() ? (
              <span style={{ fontFamily: condFont, fontSize: "6.5px", fontWeight: 900, letterSpacing: "0.05em", color: "#ffffff", textTransform: "uppercase", lineHeight: 1 }}>
                {posterMeta.gameLabel.trim()}
              </span>
            ) : <span />}
            <div style={{ flex: 1, maxWidth: "52%", height: "12px", borderRadius: "4px", background: "rgba(9,28,40,0.52)", border: "1px solid rgba(186,230,253,0.3)", display: "flex", alignItems: "center", justifyContent: "flex-end", padding: "0 7px" }}>
              <span style={{ fontSize: "5.2px", fontWeight: 700, color: t.footerText }}>{APP_NAME}</span>
            </div>
          </div>
        </div>
      </div>
    );
  };

  // ── Poster 5: Crimson Bolt Certificate ───────────────────────────────────
  const renderBoltCertificate = (t: Theme) => {
    const isWide = format === "landscape";
    const cardAspect = format === "poster" ? "4/5" : isWide ? "16/9" : "1/1";
    const condFont = "'Barlow Condensed', 'Inter', sans-serif";
    const eventTitle = tournament.name || "Event Name";
    const logoBoxSize = isWide ? 38 : format === "square" ? 48 : 58;
    const awardFs =
      awardTitle.length > 13
        ? isWide ? "12px" : "15px"
        : isWide ? "15px" : "19px";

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
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", minHeight: "11px", flexShrink: 0 }}>
            <span style={{ fontSize: "5.2px", fontWeight: 700, color: "rgba(255,255,255,0.88)", minWidth: "44px" }}>{posterMeta.weekDay.trim()}</span>
            <div style={{ textAlign: "center", flex: 1 }}>
              {posterMeta.organiser.trim() && (
                <>
                  <div style={{ fontSize: "7px", fontWeight: 700, color: "#ffffff", lineHeight: 1.05 }}>{posterMeta.organiser.trim()}</div>
                  <div style={{ fontSize: "3.8px", fontWeight: 700, letterSpacing: "0.28em", color: "rgba(255,255,255,0.72)", marginTop: "1px" }}>PRESENTS</div>
                </>
              )}
            </div>
            <div style={{ minWidth: "44px", display: "flex", justifyContent: "flex-end" }}>
              {groupText && (
                <span style={{ fontSize: "5px", fontWeight: 900, color: "#111111", background: "#facc15", borderRadius: "2px", padding: "1px 4px" }}>
                  {groupText}
                </span>
              )}
            </div>
          </div>

          <div style={{ textAlign: "center", flexShrink: 0, marginTop: "1px" }}>
            <div style={{ fontFamily: condFont, fontSize: isWide ? "11.5px" : "13.5px", fontWeight: 800, color: "#fde047", lineHeight: 0.96, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {eventTitle}
            </div>
            <div style={{ fontFamily: condFont, fontSize: isWide ? "14px" : "18px", fontWeight: 900, color: "#ffffff", letterSpacing: "0.03em", lineHeight: 0.9, textShadow: t.titleShadow }}>
              CERTIFICATE
            </div>
          </div>

          <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", marginTop: "3px" }}>
            <div style={{ display: "flex", justifyContent: "center", marginBottom: "-5px", position: "relative", zIndex: 3, flexShrink: 0 }}>
              <span style={{ position: "relative", display: "inline-flex", alignItems: "center", justifyContent: "center", padding: "2.5px 15px" }}>
                <svg viewBox="0 0 180 26" preserveAspectRatio="none" aria-hidden="true" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block" }}>
                  <path d="M12 2.2 L42 1.2 L82 2.4 L126 1.0 L164 2.0 L176 11.4 L168 23.0 L132 21.8 L86 23.4 L40 22.0 L12 23.2 L3 12.6 Z" fill="#eab308" />
                  <path d="M16 3.5 L50 2.5 L92 3.5 L136 2.2 L162 3.2 L171 11.8 L163 20.8 L124 20.0 L78 21.0 L38 20.0 L14 20.8 L7 12.6 Z" fill="#fde047" />
                </svg>
                <span style={{ position: "relative", zIndex: 1, color: "#111111", fontSize: "5.2px", fontWeight: 900, letterSpacing: "0.1em", lineHeight: 1.05 }}>
                  APPRECIATION
                </span>
              </span>
            </div>

            <div
              style={{
                flex: 1,
                minHeight: 0,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "space-between",
                background: t.tableBg,
                border: `1.5px solid ${t.tableBorder}`,
                boxShadow: "0 0 0 1px rgba(0,0,0,0.6), 0 4px 16px rgba(0,0,0,0.65)",
                borderRadius: "4px",
                padding: isWide ? "7px 8px 5px" : "10px 8px 7px",
              }}
            >
              <span style={{ fontSize: "4.6px", fontWeight: 800, letterSpacing: "0.22em", color: "rgba(255,255,255,0.72)" }}>SCRIMS</span>

              {showLogos ? (
                <div
                  style={{
                    width: `${logoBoxSize}px`,
                    height: `${logoBoxSize}px`,
                    borderRadius: "8px",
                    background: "linear-gradient(180deg, #fde047 0%, #eab308 100%)",
                    border: "2px solid #ffffff",
                    boxShadow: "0 8px 18px rgba(0,0,0,0.5)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    overflow: "hidden",
                    padding: "4px",
                  }}
                >
                  <TeamLogoImg logo={logoMap.get(selectedRow.teamId)} fontSize="15px" sizePx={logoBoxSize - 10} />
                </div>
              ) : (
                <div style={{ background: "#facc15", color: "#111111", borderRadius: "4px", padding: "3px 12px", fontFamily: condFont, fontSize: "15px", fontWeight: 900 }}>
                  #{String(selectedRank).padStart(2, "0")}
                </div>
              )}

              {/* White torn-paper award banner */}
              <div style={{ width: "100%", background: "#ffffff", borderRadius: "3px", padding: "4px 6px", textAlign: "center", boxShadow: "0 2px 8px rgba(0,0,0,0.4)" }}>
                <div style={{ fontSize: isWide ? "6.8px" : "7.8px", fontWeight: 800, color: "#111827", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {displayTeamName}
                </div>
                <div style={{ fontFamily: condFont, fontSize: awardFs, fontWeight: 900, color: "#991b1b", letterSpacing: "0.04em", lineHeight: 0.94 }}>
                  {awardTitle}
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "6px" }}>
                {[
                  { label: "POS.P", val: selectedRow.placementPoints },
                  { label: "TOTAL", val: selectedRow.totalPoints, highlight: true },
                  { label: "FIN.P", val: selectedRow.totalKills },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    style={{
                      background: stat.highlight ? "linear-gradient(180deg, #dc2626 0%, #991b1b 100%)" : "#ffffff",
                      color: stat.highlight ? "#ffffff" : "#111827",
                      borderRadius: "3px",
                      padding: "2px 8px",
                      minWidth: "28px",
                      textAlign: "center",
                    }}
                  >
                    <div style={{ fontSize: "4px", fontWeight: 800, opacity: 0.8 }}>{stat.label}</div>
                    <div style={{ fontFamily: condFont, fontSize: stat.highlight ? "11px" : "9.5px", fontWeight: 900, lineHeight: 1 }}>
                      {String(stat.val).padStart(2, "0")}
                    </div>
                  </div>
                ))}
              </div>

              <div style={{ width: "100%", display: "flex", alignItems: "flex-end", justifyContent: "space-between", paddingTop: "3px", borderTop: "1px solid rgba(255,255,255,0.14)" }}>
                <div>
                  <div style={{ fontSize: "3.5px", fontWeight: 700, color: "rgba(255,255,255,0.6)" }}>DATE</div>
                  <div style={{ fontFamily: condFont, fontSize: "6px", fontWeight: 800, color: "#fde047" }}>{displayDate}</div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: "4.6px", fontWeight: 700, fontStyle: "italic", color: "#ffffff" }}>{displaySig}</div>
                  <div style={{ fontSize: "3.4px", fontWeight: 700, color: "rgba(255,255,255,0.6)", letterSpacing: "0.08em" }}>SIGNATURE</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div
          className="relative z-10"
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
            <span style={{ fontFamily: condFont, fontSize: "7.2px", fontWeight: 900, fontStyle: "italic", letterSpacing: "0.04em", color: "#111111", textTransform: "uppercase", lineHeight: 1 }}>
              {posterMeta.gameLabel.trim()}
            </span>
          ) : <span />}
          <span style={{ fontSize: "5.2px", fontWeight: 900, letterSpacing: "0.08em", color: "#111111", textTransform: "uppercase" }}>
            {APP_NAME}
          </span>
        </div>
      </div>
    );
  };

  // ── Classic / Custom Certificate ─────────────────────────────────────────
  const renderClassicCertificate = (t: Theme) => {
    const isWide = format === "landscape";
    const cardAspect = format === "poster" ? "4/5" : isWide ? "16/9" : "1/1";
    const condFont = "'Barlow Condensed', 'Inter', sans-serif";
    const logoBoxSize = isWide ? 40 : 54;

    return (
      <div
        className="relative overflow-hidden"
        style={{ width: "100%", aspectRatio: cardAspect, background: t.bg }}
      >
        <CardBgImage src={t.bgImage} />
        {t.overlay !== "none" && <div className="absolute inset-0" style={{ background: t.overlay }} />}

        <div className="relative z-10 h-full flex flex-col justify-between p-4" style={{ border: `1px solid ${t.tableBorder}` }}>
          <div className="text-center">
            {posterMeta.organiser.trim() && (
              <div className="text-[8px] font-bold tracking-widest uppercase" style={{ color: t.accentColor }}>
                {posterMeta.organiser.trim()} PRESENTS
              </div>
            )}
            <div className="text-[9px] font-bold tracking-[0.2em] uppercase mt-1" style={{ color: t.cellText, opacity: 0.85 }}>
              CERTIFICATE OF APPRECIATION
            </div>
            <div className="text-sm font-black uppercase tracking-wide mt-0.5" style={{ color: t.titleColor, textShadow: t.titleShadow }}>
              {tournament.name || "Event Name"}
            </div>
          </div>

          <div
            className="rounded-xl p-3 flex flex-col items-center justify-center gap-2 text-center"
            style={{ background: t.tableBg, border: `1px solid ${t.tableBorder}` }}
          >
            {showLogos && (
              <div
                style={{
                  width: `${logoBoxSize}px`,
                  height: `${logoBoxSize}px`,
                  borderRadius: "10px",
                  background: "#ffffff",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  overflow: "hidden",
                  padding: "4px",
                }}
              >
                <TeamLogoImg logo={logoMap.get(selectedRow.teamId)} fontSize="16px" sizePx={logoBoxSize - 8} />
              </div>
            )}

            <div>
              <div className="text-xs font-bold" style={{ color: t.cellText }}>
                {displayTeamName}
              </div>
              <div style={{ fontFamily: condFont, fontSize: "20px", fontWeight: 900, color: t.accentColor, lineHeight: 0.95 }}>
                {awardTitle}
              </div>
            </div>

            <div className="flex items-center justify-center gap-4 pt-1">
              {[
                { label: "POS.P", val: selectedRow.placementPoints },
                { label: "TOTAL", val: selectedRow.totalPoints },
                { label: "FIN.P", val: selectedRow.totalKills },
              ].map((s) => (
                <div key={s.label} className="text-center">
                  <div className="text-[7px] font-bold opacity-70" style={{ color: t.cellText }}>{s.label}</div>
                  <div className="text-xs font-black font-mono" style={{ color: t.cellText }}>{String(s.val).padStart(2, "0")}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-end justify-between text-[8px]">
            <div>
              <div className="opacity-65" style={{ color: t.footerText }}>DATE</div>
              <div className="font-bold" style={{ color: t.cellText }}>{displayDate}</div>
            </div>
            <div className="text-center font-bold opacity-80" style={{ color: t.footerText }}>
              {posterMeta.gameLabel.trim() || APP_NAME}
            </div>
            <div className="text-right">
              <div className="italic font-bold" style={{ color: t.cellText }}>{displaySig}</div>
              <div className="opacity-65" style={{ color: t.footerText }}>SIGNATURE</div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderCard = (t: Theme) => {
    if (t.layout === "poster") {
      if (t.posterVariant === "oni") return renderOniCertificate(t);
      if (t.posterVariant === "volt") return renderVoltCertificate(t);
      if (t.posterVariant === "glacier") return renderGlacierCertificate(t);
      if (t.posterVariant === "bolt") return renderBoltCertificate(t);
      return renderFrostCertificate(t);
    }
    return renderClassicCertificate(t);
  };

  return (
    <PosterModalShell
      title="Certificate"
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
      modeLabel={activeModeLabel}
      modeOptions={modeOptions.length > 0 ? modeOptions : undefined}
      modeValue={selectedRow.teamId}
      onModeChange={(teamId) => setSelectedTeamId(teamId)}
      moreExtras={
        <div className="space-y-2">
          <p className="text-white/45 text-[10px] font-bold uppercase tracking-widest">Certificate Details</p>
          <div>
            <label className="block text-[10px] text-white/50 mb-1">Award Title (leave blank for auto)</label>
            <input
              type="text"
              value={customAwardTitle}
              onChange={(e) => setCustomAwardTitle(e.target.value)}
              placeholder={getDefaultAwardTitle(selectedRank)}
              className="w-full rounded-xl bg-white/[0.05] border border-white/10 px-3 py-2 text-xs text-white placeholder:text-white/30 focus:outline-none focus:border-[#c084fc]/50"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] text-white/50 mb-1">Signature</label>
              <input
                type="text"
                value={signatureText}
                onChange={(e) => setSignatureText(e.target.value)}
                placeholder={posterMeta.organiser.trim() || "Organiser"}
                className="w-full rounded-xl bg-white/[0.05] border border-white/10 px-3 py-2 text-xs text-white placeholder:text-white/30 focus:outline-none focus:border-[#c084fc]/50"
              />
            </div>
            <div>
              <label className="block text-[10px] text-white/50 mb-1">Date</label>
              <input
                type="text"
                value={certDate}
                onChange={(e) => setCertDate(e.target.value)}
                placeholder={formatTodayDate()}
                className="w-full rounded-xl bg-white/[0.05] border border-white/10 px-3 py-2 text-xs text-white placeholder:text-white/30 focus:outline-none focus:border-[#c084fc]/50"
              />
            </div>
          </div>
        </div>
      }
      exportFileName={`${tournament.name}-certificate-${displayTeamName}`}
      shareTitle={`${tournament.name} Certificate — ${displayTeamName}`}
      renderCard={(t) => renderCard(t)}
    />
  );
}
