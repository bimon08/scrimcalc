import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Team } from "./types";
import { formatStoredPhone, isSamePhone, normalizePhoneKey, toWhatsAppNumber } from "./phone";
import {
  StoredTeamEntry,
  SyncRegistrationRecord,
  SyncRegistrationWithIds,
  applyRegistrationStatusChangeToStoredTeams,
  buildRegistrationUpdateFromTeam,
  dehydrateTeamForStorage,
  deterministicTeamIdForReg,
  hydrateTournamentTeams,
} from "./registrationTeamSync";

function makeReg(
  overrides: Partial<SyncRegistrationRecord> & { id: string; teamName: string },
): SyncRegistrationRecord {
  return {
    teamLogoUrl: null,
    iglName: "Leader",
    whatsapp: "9876543210",
    player2Ign: "P2",
    player3Ign: "P3",
    player4Ign: "P4",
    extraPlayers: null,
    status: "VERIFIED",
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  };
}

describe("phone helpers", () => {
  it("normalizes +91, trunk 0, spaces, and dashes to the same 10-digit key", () => {
    assert.equal(normalizePhoneKey("+91 98765 43210"), "9876543210");
    assert.equal(normalizePhoneKey(" 98765   43210 "), "9876543210");
    assert.equal(normalizePhoneKey("09876543210"), "9876543210");
    assert.equal(normalizePhoneKey("0091 98765 43210"), "9876543210");
    assert.equal(normalizePhoneKey("+91 098765 43210"), "9876543210");
    assert.equal(normalizePhoneKey("9198765-43210"), "9876543210");
    assert.equal(normalizePhoneKey(""), "");
    assert.equal(normalizePhoneKey("12345"), "");

    assert.equal(isSamePhone("+91 98765 43210", "98765 43210"), true);
    assert.equal(isSamePhone("098765 43210", "9876543210"), true);
    assert.equal(isSamePhone("0091-98765-43210", "+919876543210"), true);
    assert.equal(isSamePhone("", ""), false);

    assert.equal(formatStoredPhone("+91 98765 43210"), "9876543210");
    assert.equal(formatStoredPhone("0091 98765 43210"), "9876543210");
    assert.equal(formatStoredPhone("+91 098765 43210"), "9876543210");
    assert.equal(formatStoredPhone("09876543210"), "9876543210");
    assert.equal(formatStoredPhone("9101234567"), "9101234567");

    assert.equal(toWhatsAppNumber("9101234567"), "919101234567");
    assert.equal(toWhatsAppNumber("098765 43210"), "919876543210");
    assert.equal(toWhatsAppNumber("+91 98765 43210"), "919876543210");
  });
});

describe("single-storage registrationTeamSync", () => {
  it("dehydrates registration-linked teams to minimal link metadata while preserving manual teams", () => {
    const regTeam: Team = {
      id: "reg_r1",
      registrationId: "r1",
      name: "Team Alpha",
      captain: "AlphaIGL",
      phone: "9876543210",
      players: ["AlphaIGL", "P2", "P3", "P4"],
      logo: "https://cdn.example/alpha.png",
      group: "A",
      out: true,
      tags: ["alpha"],
      editedAt: "2026-12-01T12:00:00.000Z",
    };
    const manualTeam: Team = {
      id: "m1",
      name: "Manual Squad",
      phone: "9111111111",
      players: ["M1", "M2"],
    };

    assert.deepEqual(dehydrateTeamForStorage(regTeam), {
      id: "reg_r1",
      registrationId: "r1",
      out: true,
      group: "A",
      tags: ["alpha"],
    });
    assert.deepEqual(dehydrateTeamForStorage(manualTeam), {
      id: "m1",
      name: "Manual Squad",
      phone: "9111111111",
      players: ["M1", "M2"],
    });
  });

  it("hydrates teams on read from TournamentRegistration without duplicating stored fields", () => {
    const reg = makeReg({
      id: "reg-1",
      teamName: "Team Alpha",
      teamLogoUrl: "https://cdn.example/alpha.png",
      iglName: "AlphaIGL",
      whatsapp: "+91 98765 43210",
      player2Ign: "PlayerTwo",
      player3Ign: "alphaigl", // duplicate of IGL (case-insensitive)
      player4Ign: "PlayerFour",
      extraPlayers: [{ ign: "SubPlayer", id: "5001" }],
    });

    const stored: StoredTeamEntry[] = [
      { id: "slot-1", registrationId: "reg-1", group: "B", out: false },
    ];

    const hydrated = hydrateTournamentTeams(stored, [reg]);
    assert.equal(hydrated.length, 1);
    assert.deepEqual(hydrated[0], {
      id: "slot-1",
      name: "Team Alpha",
      captain: "AlphaIGL",
      phone: "9876543210",
      players: ["AlphaIGL", "PlayerTwo", "PlayerFour", "SubPlayer"],
      logo: "https://cdn.example/alpha.png",
      out: false,
      group: "B",
      registrationId: "reg-1",
    });
  });

  it("auto-appends verified registrations not yet linked in stored teams using deterministic IDs", () => {
    const reg = makeReg({
      id: "reg-auto",
      teamName: "Auto Included",
      iglName: "AutoIGL",
      whatsapp: "9876543210",
    });
    const hydrated = hydrateTournamentTeams([], [reg]);
    assert.equal(hydrated.length, 1);
    assert.equal(hydrated[0].id, deterministicTeamIdForReg("reg-auto"));
    assert.equal(hydrated[0].name, "Auto Included");
    assert.equal(hydrated[0].registrationId, "reg-auto");
  });

  it("resolves phone clashes on read to the latest VERIFIED registration and takes over manual slots", () => {
    const olderReg = makeReg({
      id: "reg-older",
      teamName: "Older Submission",
      iglName: "OldIGL",
      whatsapp: "9876543210",
      createdAt: "2026-12-01T10:00:00.000Z",
    });
    const newerReg = makeReg({
      id: "reg-newer",
      teamName: "Latest Submission",
      iglName: "NewIGL",
      whatsapp: "+91 98765 43210",
      createdAt: "2026-12-01T11:00:00.000Z",
    });
    const stored: StoredTeamEntry[] = [
      { id: "manual-1", name: "Old Cloned Team", phone: "09876543210", out: true, group: "A" },
      { id: "manual-2", name: "Other Squad", phone: "9111111111", players: ["X1"], out: false },
    ];

    const hydrated = hydrateTournamentTeams(stored, [olderReg, newerReg]);
    assert.equal(hydrated.length, 2);
    assert.equal(hydrated[0].id, "manual-1");
    assert.equal(hydrated[0].name, "Latest Submission");
    assert.equal(hydrated[0].registrationId, "reg-newer");
    assert.equal(hydrated[0].out, false);
    assert.equal(hydrated[0].group, "A");
    assert.equal(hydrated[1].id, "manual-2");
  });

  it("keeps the latest registration when verifying out of order and falls back on reject", () => {
    const olderReg = makeReg({
      id: "reg-older",
      teamName: "Older Submission",
      whatsapp: "9876543210",
      createdAt: "2026-12-01T10:00:00.000Z",
    });
    const newerReg = makeReg({
      id: "reg-newer",
      teamName: "Latest Submission",
      whatsapp: "+919876543210",
      createdAt: "2026-12-01T11:00:00.000Z",
    });

    // 1. Verify newer first
    const step1 = applyRegistrationStatusChangeToStoredTeams([], newerReg, [newerReg]);
    assert.equal(step1.action, "added");
    assert.deepEqual(step1.teams, [{ id: "reg_reg-newer", registrationId: "reg-newer" }]);

    // 2. Verify older second -> newer stays
    const step2 = applyRegistrationStatusChangeToStoredTeams(step1.teams, olderReg, [
      newerReg,
      olderReg,
    ]);
    assert.equal(step2.action, "kept_newer");
    assert.equal(step2.winningTeamName, "Latest Submission");
    assert.equal(step2.teams.length, 1);
    assert.equal(step2.teams[0].registrationId, "reg-newer");

    // 3. Reject newer -> falls back to older verified registration
    const rejectedNewer = { ...newerReg, status: "REJECTED" };
    const step3 = applyRegistrationStatusChangeToStoredTeams(step2.teams, rejectedNewer, [
      olderReg,
      rejectedNewer,
    ]);
    assert.equal(step3.action, "fallback_to_other");
    assert.equal(step3.winningTeamName, "Older Submission");
    assert.equal(step3.teams.length, 1);
    assert.equal(step3.teams[0].registrationId, "reg-older");
  });

  it("does not clash when whatsapp numbers are empty or invalid", () => {
    const regA = makeReg({ id: "reg-a", teamName: "NoPhone A", whatsapp: null });
    const regB = makeReg({
      id: "reg-b",
      teamName: "NoPhone B",
      whatsapp: "",
      createdAt: "2026-12-01T11:00:00.000Z",
    });

    const hydrated = hydrateTournamentTeams([], [regA, regB]);
    assert.equal(hydrated.length, 2);
  });

  it("removes only registration-owned link when moved to pending or rejected", () => {
    const manual: StoredTeamEntry = {
      id: "m1",
      name: "Manual",
      phone: "9000000001",
      out: false,
    };
    const reg = makeReg({ id: "reg-1", teamName: "Reg Team", whatsapp: "9876543210" });

    const verified = applyRegistrationStatusChangeToStoredTeams([manual], reg, [reg]);
    assert.equal(verified.teams.length, 2);

    const pendingReg = { ...reg, status: "PENDING" };
    const moved = applyRegistrationStatusChangeToStoredTeams(
      verified.teams,
      pendingReg,
      [pendingReg],
    );
    assert.equal(moved.action, "removed");
    assert.equal(moved.teams.length, 1);
    assert.equal(moved.teams[0].id, "m1");
  });

  it("maps edited team players back to registration while preserving player IDs", () => {
    const reg: SyncRegistrationWithIds = {
      ...makeReg({
        id: "reg-edit",
        teamName: "Team Alpha",
        whatsapp: "+91 98765 43210",
        iglName: "Alpha",
        player2Ign: "Bravo",
        player3Ign: "Charlie",
        player4Ign: "Delta",
        extraPlayers: [{ ign: "SubOne", id: "5555" }],
      }),
      iglId: "5111",
      player2Id: "5222",
      player3Id: "5333",
      player4Id: "5444",
    };

    const renamedTeam: Team = {
      id: "t1",
      name: "Team Alpha",
      phone: "9876543210",
      players: ["Alpha", "BravoRenamed", "Charlie", "Delta", "SubOne"],
      registrationId: "reg-edit",
    };
    const renamedUpdate = buildRegistrationUpdateFromTeam(renamedTeam, reg);
    assert.ok(renamedUpdate);
    assert.equal(renamedUpdate.player2Ign, "BravoRenamed");
    assert.equal(renamedUpdate.player2Id, "5222");
    assert.equal(renamedUpdate.whatsapp, "+91 98765 43210");

    const removedPlayerTeam: Team = {
      id: "t1",
      name: "Team Alpha",
      phone: "9876543210",
      players: ["Alpha", "Charlie", "Delta"],
      registrationId: "reg-edit",
    };
    const shiftedUpdate = buildRegistrationUpdateFromTeam(removedPlayerTeam, reg);
    assert.ok(shiftedUpdate);
    assert.equal(shiftedUpdate.player2Ign, "Charlie");
    assert.equal(shiftedUpdate.player2Id, "5333");
    assert.equal(shiftedUpdate.player3Ign, "Delta");
    assert.equal(shiftedUpdate.player3Id, "5444");
    assert.equal(shiftedUpdate.player4Ign, null);
    assert.equal(shiftedUpdate.player4Id, null);
    assert.deepEqual(shiftedUpdate.extraPlayers, []);
  });

  it("preserves substitute basicInfoUrl when syncing team edits", () => {
    const reg: SyncRegistrationWithIds = {
      ...makeReg({
        id: "reg-sub-ss",
        teamName: "Team Alpha",
        whatsapp: "+91 98765 43210",
        iglName: "Alpha",
        player2Ign: "Bravo",
        player3Ign: "Charlie",
        player4Ign: "Delta",
        extraPlayers: [{ ign: "SubOne", id: "5555", basicInfoUrl: "https://cdn.example/sub.jpg" }],
      }),
      iglId: "5111",
      player2Id: "5222",
      player3Id: "5333",
      player4Id: "5444",
    };

    const renamedTeam: Team = {
      id: "t1",
      name: "Team Alpha Renamed",
      phone: "9876543210",
      players: ["Alpha", "Bravo", "Charlie", "Delta", "SubOne"],
      registrationId: "reg-sub-ss",
    };
    const update = buildRegistrationUpdateFromTeam(renamedTeam, reg);
    assert.ok(update);
    assert.deepEqual(update.extraPlayers, [
      { ign: "SubOne", id: "5555", basicInfoUrl: "https://cdn.example/sub.jpg" },
    ]);
  });

  it("hydrates registration teamTag into team.tags and syncs teamTag edits back", () => {
    const reg: SyncRegistrationWithIds = {
      ...makeReg({
        id: "reg-tag-1",
        teamName: "GodLike Esports",
        teamTag: "godl",
        whatsapp: "+91 98765 43210",
        iglName: "Jonny",
      }),
      iglId: "5111",
      player2Id: null,
      player3Id: null,
      player4Id: null,
    };

    const [hydrated] = hydrateTournamentTeams([], [reg]);
    assert.deepEqual(hydrated.tags, ["GODL"]);

    const editedUpdate = buildRegistrationUpdateFromTeam(
      { ...hydrated, tags: ["gl99"] },
      reg,
    );
    assert.ok(editedUpdate);
    assert.equal(editedUpdate.teamTag, "GL99");
  });
});
