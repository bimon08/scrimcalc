"use client";
import { useState, useRef, useEffect, useCallback } from "react";
import { toast } from "sonner";
import { Tournament } from "@/lib/types";
import { syncPastTeamsFromTournaments } from "@/lib/storage";
import type { PastTeam } from "@/lib/storage";
import { authFetch } from "@/lib/authFetch";
import { hasTeamSyncFieldsChanged } from "@/lib/registrationTeamSync";

const CACHE_KEY = "bgmi-tournaments-cache";

/** Read-only cache — used only for instant initial render while API loads */
function readCache(): Tournament[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as Tournament[]) : [];
  } catch { return []; }
}

/** Write cache — persists tournaments locally so they survive page refresh */
function writeCache(tournaments: Tournament[]): void {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(tournaments)); } catch { /* quota exceeded, ignore */ }
}

interface SyncResult {
  tournaments: Tournament[];
  setTournaments: React.Dispatch<React.SetStateAction<Tournament[]>>;
  tournament: Tournament | null;
  setTournament: React.Dispatch<React.SetStateAction<Tournament | null>>;
  pastTeams: PastTeam[];
  setPastTeams: React.Dispatch<React.SetStateAction<PastTeam[]>>;
  pageLoaded: boolean;
  save: (t: Tournament) => void;
  applyServerTournament: (t: Tournament) => void;
  flushSync: () => Promise<void>;
  getLatestTournament: (id: string) => Tournament | undefined;
}

export function useCloudSync(): SyncResult {
  const [tournaments, _setTournaments] = useState<Tournament[]>([]);
  const [tournament, setTournament] = useState<Tournament | null>(null);
  const [pastTeams, setPastTeams] = useState<PastTeam[]>([]);
  const [pageLoaded, setPageLoaded] = useState(false);
  const pushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pushInProgress = useRef(false);
  const pushPromiseRef = useRef<Promise<void> | null>(null);
  const dirtyRef = useRef(false);
  const lastRefreshAtRef = useRef(0);

  // ── Ref that always mirrors the tournaments state ──
  // React 18 automatic batching can prevent functional-update state reads
  // from working synchronously when another setState has already dirtied
  // the fiber's lanes. A ref is immune to this and always readable.
  const tournamentsRef = useRef<Tournament[]>([]);

  // Wrapped setTournaments that keeps the ref in sync
  const setTournaments: React.Dispatch<React.SetStateAction<Tournament[]>> = useCallback(
    (action: React.SetStateAction<Tournament[]>) => {
      if (typeof action !== 'function') {
        tournamentsRef.current = action;
        _setTournaments(action);
        return;
      }
      _setTournaments(prev => {
        const next = action(prev);
        tournamentsRef.current = next;
        return next;
      });
    },
    [],
  );

  // ── Push to API ──
  // Sends the current in-memory tournaments to the server.
  // Called on a debounce after every save().
  const pushToServer = useCallback(async () => {
    if (!navigator.onLine) return;
    if (pushInProgress.current) {
      await pushPromiseRef.current;
      return;
    }
    pushInProgress.current = true;
    dirtyRef.current = false;
    const run = (async () => {
      try {
        // Read latest in-memory state from the ref (always up-to-date)
        const latest = tournamentsRef.current;
        const sentEditedAtByTeamId = new Map<string, string>();
        for (const tour of latest) {
          for (const tm of tour.teams ?? []) {
            if (tm.editedAt) sentEditedAtByTeamId.set(tm.id, tm.editedAt);
          }
        }

        const owned = latest.filter(t => !t.sharedFrom);
        const sharedCodes = latest
          .filter(t => t.sharedFrom)
          .map(t => t.sharedFrom!)
          .filter((v, i, a) => a.indexOf(v) === i);

        if (owned.length > 0 || sharedCodes.length > 0) {
          const res = await authFetch("/api/tournaments", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ tournaments: owned, sharedCodes }),
          });
          if (!res.ok && res.status !== 401) throw new Error("Push failed");
        }

        // Clear transient editedAt stamps that were acknowledged by this push
        if (sentEditedAtByTeamId.size > 0) {
          const cleaned = tournamentsRef.current.map(tour => ({
            ...tour,
            teams: (tour.teams ?? []).map(tm => {
              if (!tm.editedAt || sentEditedAtByTeamId.get(tm.id) !== tm.editedAt) return tm;
              const { editedAt: _cleared, ...rest } = tm;
              return rest;
            }),
          }));
          tournamentsRef.current = cleaned;
          _setTournaments(cleaned);
          writeCache(cleaned);
          setTournament(prev => {
            if (!prev) return prev;
            return cleaned.find(x => x.id === prev.id) ?? prev;
          });
        } else {
          writeCache(latest);
        }
      } catch {
        dirtyRef.current = true;
        // Retry in 5s on failure
        if (pushTimer.current) clearTimeout(pushTimer.current);
        pushTimer.current = setTimeout(() => pushToServer(), 5000);
      } finally {
        pushInProgress.current = false;
        pushPromiseRef.current = null;
      }
    })();
    pushPromiseRef.current = run;
    await run;
  }, []);

  // Debounced push — called after every save()
  const scheduleSyncDebounce = useCallback(() => {
    if (pushTimer.current) clearTimeout(pushTimer.current);
    pushTimer.current = setTimeout(() => pushToServer(), 500);
  }, [pushToServer]);

  // ── Save ──
  // Updates in-memory state + local cache immediately, then pushes to cloud via debounce.
  const save = useCallback((t: Tournament) => {
    const nowIso = new Date().toISOString();
    const prev = tournamentsRef.current;
    const prevTour = prev.find(x => x.id === t.id);
    const prevTeamsById = new Map((prevTour?.teams ?? []).map(tm => [tm.id, tm]));

    const stampedTeams = (t.teams ?? []).map(tm => {
      const prevTeam = prevTeamsById.get(tm.id);
      if (prevTeam && hasTeamSyncFieldsChanged(prevTeam, tm)) {
        return { ...tm, editedAt: nowIso };
      }
      if (!prevTeam && tm.registrationId) {
        return { ...tm, editedAt: nowIso };
      }
      return tm;
    });

    const updated = { ...t, teams: stampedTeams, updatedAt: nowIso };
    const idx = prev.findIndex(x => x.id === updated.id);
    const next = idx >= 0
      ? prev.map(x => x.id === updated.id ? updated : x)
      : [...prev, updated];
    dirtyRef.current = true;
    tournamentsRef.current = next;
    writeCache(next);
    setTournament(updated);
    _setTournaments(next);
    scheduleSyncDebounce();
  }, [scheduleSyncDebounce]);

  const flushSync = useCallback(async () => {
    if (pushTimer.current) {
      clearTimeout(pushTimer.current);
      pushTimer.current = null;
    }
    if (pushPromiseRef.current) {
      await pushPromiseRef.current;
    }
    if (dirtyRef.current) {
      await pushToServer();
    }
  }, [pushToServer]);

  const getLatestTournament = useCallback((id: string) => {
    return tournamentsRef.current.find(t => t.id === id);
  }, []);

  // ── Apply Server Update ──
  // Updates local state, cache, and pastTeams from an authoritative server response
  // without scheduling a redundant PUT back to the server.
  const applyServerTournament = useCallback((serverTournament: Tournament) => {
    setTournament(prev => (prev?.id === serverTournament.id ? serverTournament : prev));
    const prev = tournamentsRef.current;
    const idx = prev.findIndex(x => x.id === serverTournament.id);
    const next = idx >= 0
      ? prev.map(x => x.id === serverTournament.id ? serverTournament : x)
      : [...prev, serverTournament];
    setTournaments(next);
    writeCache(next);
    setPastTeams(syncPastTeamsFromTournaments(next));
  }, [setTournaments]);

  // ── Initial load — cloud-first, cache fallback ──
  useEffect(() => {
    // Show cached data immediately for fast initial render
    const cached = readCache();
    if (cached.length > 0) {
      setTournaments(cached);
      setPastTeams(syncPastTeamsFromTournaments(cached));
    }

    // Fetch from server (source of truth)
    authFetch("/api/tournaments")
      .then(r => r.ok ? r.json() : null)
      .then(async (json) => {
        if (!json?.tournaments) {
          // API failed — keep cached data
          setPageLoaded(true);
          return;
        }

        const remote: Tournament[] = json.tournaments;
        const serverSharedCodes: string[] = json.sharedCodes ?? [];

        // Pull shared tournaments
        const sharedTournaments: Tournament[] = [];
        for (const code of serverSharedCodes) {
          try {
            const sRes = await fetch(`/api/share/${code}`);
            if (!sRes.ok) continue;
            const { tournament: t } = await sRes.json() as { tournament: Tournament };
            if (t && !remote.some(r => r.id === t.id)) {
              sharedTournaments.push({ ...t, sharedFrom: code });
            }
          } catch { /* skip */ }
        }

        const merged = [...remote, ...sharedTournaments];
        setTournaments(merged);
        setPastTeams(syncPastTeamsFromTournaments(merged));
        writeCache(merged);
        setPageLoaded(true);
      })
      .catch(() => {
        // Offline or error — use cache
        setPageLoaded(true);
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Refresh from server when tab regains focus (if no unsaved local changes) ──
  useEffect(() => {
    const refreshIfClean = async () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (!navigator.onLine || dirtyRef.current || pushInProgress.current || pushTimer.current) return;
      const now = Date.now();
      if (now - lastRefreshAtRef.current < 3000) return;
      lastRefreshAtRef.current = now;

      try {
        const res = await authFetch("/api/tournaments");
        if (!res.ok) return;
        const json = await res.json();
        if (!Array.isArray(json?.tournaments)) return;
        if (dirtyRef.current || pushInProgress.current || pushTimer.current) return;

        const remoteList = json.tournaments as Tournament[];
        const remoteById = new Map(remoteList.map(r => [r.id, r]));
        const local = tournamentsRef.current;
        let anyNewer = false;

        const next = local.map(loc => {
          if (loc.sharedFrom) return loc;
          const rem = remoteById.get(loc.id);
          if (!rem) return loc;
          const remTs = rem.updatedAt ? Date.parse(rem.updatedAt) : 0;
          const locTs = loc.updatedAt ? Date.parse(loc.updatedAt) : 0;
          if (remTs > locTs) {
            anyNewer = true;
            return rem;
          }
          return loc;
        });

        if (anyNewer) {
          tournamentsRef.current = next;
          _setTournaments(next);
          writeCache(next);
          setPastTeams(syncPastTeamsFromTournaments(next));
          setTournament(prev => {
            if (!prev) return prev;
            const updated = next.find(t => t.id === prev.id);
            return updated ?? prev;
          });
        }
      } catch { /* silent */ }
    };

    const onFocus = () => { void refreshIfClean(); };
    const onVisibility = () => {
      if (document.visibilityState === "visible") void refreshIfClean();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  // ── Push pending data on page close (safety net) ──
  useEffect(() => {
    const onBeforeUnload = () => {
      if (pushTimer.current) {
        clearTimeout(pushTimer.current);
        pushTimer.current = null;
      }
      // Always try to push unsaved changes via sendBeacon
      const latest = tournamentsRef.current;
      const owned = latest.filter(t => !t.sharedFrom);
      if (owned.length > 0) {
        navigator.sendBeacon(
          "/api/tournaments",
          new Blob([JSON.stringify({ tournaments: owned })], { type: "application/json" }),
        );
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  return {
    tournaments, setTournaments,
    tournament, setTournament,
    pastTeams, setPastTeams,
    pageLoaded,
    save,
    applyServerTournament,
    flushSync,
    getLatestTournament,
  };
}
