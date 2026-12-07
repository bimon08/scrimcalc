import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  deletePastTeam,
  deletePastTeams,
  getDeletedPastTeamKeys,
  loadPastTeams,
  syncPastTeamsFromTournaments,
  updatePastTeamEntry,
  upsertPastTeam,
} from "./storage";
import type { Tournament } from "./types";

function createStorageMock() {
  const store = new Map<string, string>();
  return {
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
}

const storageMock = createStorageMock();
Object.defineProperty(globalThis, "window", { value: globalThis, configurable: true });
Object.defineProperty(globalThis, "localStorage", { value: storageMock, configurable: true });

describe("past teams pool & deletion persistence", () => {
  beforeEach(() => {
    storageMock.clear();
  });

  const makeTournament = (overrides: Partial<Tournament> = {}): Tournament => ({
    id: "t1",
    name: "Scrim 1",
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    teams: [],
    ...overrides,
  });

  it("keeps a deleted past team deleted across subsequent tournament syncs", () => {
    const t1 = makeTournament({
      id: "t1",
      teams: [
        { id: "a", name: "Team Alpha", phone: "9876543210", players: ["P1", "P2"] },
        { id: "b", name: "Team Beta", phone: "9876543211", players: ["P3", "P4"] },
      ],
    });

    const initial = syncPastTeamsFromTournaments([t1]);
    assert.deepEqual(initial.map((t) => t.name), ["Team Alpha", "Team Beta"]);

    const afterDelete = deletePastTeam("  team alpha ");
    assert.deepEqual(afterDelete.map((t) => t.name), ["Team Beta"]);
    assert.equal(getDeletedPastTeamKeys().has("team alpha"), true);

    // Subsequent syncs (reload, focus refresh, server push) still hold t1 with Team Alpha
    const afterResync = syncPastTeamsFromTournaments([
      { ...t1, updatedAt: "2026-12-07T10:00:00.000Z" },
    ]);
    assert.deepEqual(afterResync.map((t) => t.name), ["Team Beta"]);
    assert.deepEqual(loadPastTeams().map((t) => t.name), ["Team Beta"]);
  });

  it("re-allows a team in past teams if explicitly re-added via upsertPastTeam", () => {
    const oldTour = makeTournament({
      id: "old",
      createdAt: "2026-12-01T10:00:00.000Z",
      updatedAt: "2026-12-01T10:00:00.000Z",
      teams: [{ id: "a", name: "Team Alpha", phone: "1111111111", players: ["Old1", "Old2"] }],
    });

    syncPastTeamsFromTournaments([oldTour]);
    deletePastTeam("Team Alpha");
    assert.equal(loadPastTeams().length, 0);

    const newTour = makeTournament({
      id: "new",
      createdAt: "2026-12-07T10:00:00.000Z",
      updatedAt: "2026-12-07T10:00:00.000Z",
      teams: [{ id: "a2", name: "Team Alpha", phone: "9999999999", players: ["New1", "New2"] }],
    });

    const afterUpsert = upsertPastTeam(newTour.teams[0]);
    assert.equal(getDeletedPastTeamKeys().has("team alpha"), false);
    assert.deepEqual(afterUpsert, [
      { name: "Team Alpha", phone: "9999999999", players: ["New1", "New2"] },
    ]);

    // API returns tournaments newest-first; newer tournament data should still win
    const afterResync = syncPastTeamsFromTournaments([newTour, oldTour]);
    assert.deepEqual(afterResync, [
      { name: "Team Alpha", phone: "9999999999", players: ["New1", "New2"] },
    ]);
  });

  it("updates an existing past team synchronously without reviving deleted ones", () => {
    const t1 = makeTournament({
      teams: [
        { id: "a", name: "Team Alpha", players: ["P1"] },
        { id: "b", name: "Team Beta", players: ["P2"] },
      ],
    });
    syncPastTeamsFromTournaments([t1]);
    deletePastTeam("Team Alpha");

    const updated = updatePastTeamEntry({ name: "Team Beta", players: ["P2", "P3"] });
    assert.deepEqual(updated, [{ name: "Team Beta", players: ["P2", "P3"] }]);
    assert.deepEqual(loadPastTeams(), [{ name: "Team Beta", players: ["P2", "P3"] }]);
  });

  it("bulk deletes selected or all past teams and keeps them deleted across resyncs", () => {
    const t1 = makeTournament({
      teams: [
        { id: "a", name: "Team Alpha", players: ["P1"] },
        { id: "b", name: "Team Beta", players: ["P2"] },
        { id: "c", name: "Team Gamma", players: ["P3"] },
      ],
    });
    syncPastTeamsFromTournaments([t1]);

    const afterSelectedDelete = deletePastTeams(["  team alpha ", "TEAM GAMMA"]);
    assert.deepEqual(afterSelectedDelete.map((t) => t.name), ["Team Beta"]);
    assert.equal(getDeletedPastTeamKeys().has("team alpha"), true);
    assert.equal(getDeletedPastTeamKeys().has("team gamma"), true);

    assert.deepEqual(
      syncPastTeamsFromTournaments([t1]).map((t) => t.name),
      ["Team Beta"],
    );

    const afterDeleteAll = deletePastTeams(["Team Beta"]);
    assert.deepEqual(afterDeleteAll, []);
    assert.deepEqual(syncPastTeamsFromTournaments([t1]), []);
  });
});
