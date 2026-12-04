import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Team } from "./types";
import { formatStoredPhone, isSamePhone, normalizePhoneKey, toWhatsAppNumber } from "./phone";
import {
  SyncRegistrationRecord,
  syncAllVerifiedRegistrationsToTeams,
  syncVerifiedRegistrationToTeams,
} from "./registrationTeamSync";

let seq = 0;
const nextId = () => `gen-${++seq}`;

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

describe("registrationTeamSync", () => {
  it("adds a verified registration to the tournament team list with roster and logo", () => {
    seq = 0;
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

    const res = syncVerifiedRegistrationToTeams([], reg, [reg], { generateId: nextId });
    assert.equal(res.changed, true);
    assert.equal(res.action, "added");
    assert.equal(res.teams.length, 1);
    assert.deepEqual(res.teams[0], {
      id: "gen-1",
      name: "Team Alpha",
      captain: "AlphaIGL",
      phone: "9876543210",
      players: ["AlphaIGL", "PlayerTwo", "PlayerFour", "SubPlayer"],
      logo: "https://cdn.example/alpha.png",
      out: false,
      registrationId: "reg-1",
    });
  });

  it("replaces an existing manual or cloned team when phone numbers clash", () => {
    const existing: Team[] = [
      {
        id: "manual-1",
        name: "Old Cloned Team",
        phone: "+91 98765-43210",
        players: ["Old1", "Old2"],
        out: true,
        group: "A",
        tags: ["legacy"],
        logo: "data:image/png;base64,old",
      },
      {
        id: "manual-2",
        name: "Other Squad",
        phone: "9111111111",
        players: ["X1"],
        out: false,
      },
    ];

    const reg = makeReg({
      id: "reg-new",
      teamName: "Fresh Squad",
      iglName: "FreshIGL",
      whatsapp: "9876543210",
      player2Ign: "F2",
      player3Ign: "F3",
      player4Ign: "F4",
    });

    const res = syncVerifiedRegistrationToTeams(existing, reg, [reg], { generateId: nextId });
    assert.equal(res.changed, true);
    assert.equal(res.action, "replaced");
    assert.equal(res.replacedTeamName, "Old Cloned Team");
    assert.equal(res.teams.length, 2);
    assert.deepEqual(res.teams[0], {
      id: "manual-1",
      name: "Fresh Squad",
      captain: "FreshIGL",
      phone: "9876543210",
      players: ["FreshIGL", "F2", "F3", "F4"],
      out: false,
      group: "A",
      registrationId: "reg-new",
    });
    assert.equal(res.teams[1].id, "manual-2");
  });

  it("keeps the latest registration when phone clashes regardless of verification order", () => {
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
      whatsapp: "+919876543210",
      createdAt: "2026-12-01T11:00:00.000Z",
    });

    // 1. Verify newer first -> added
    const step1 = syncVerifiedRegistrationToTeams([], newerReg, [newerReg], {
      generateId: nextId,
    });
    assert.equal(step1.action, "added");
    assert.equal(step1.teams.length, 1);
    assert.equal(step1.teams[0].name, "Latest Submission");

    // 2. Verify older second -> newer MUST stay in team list
    const step2 = syncVerifiedRegistrationToTeams(
      step1.teams,
      olderReg,
      [newerReg, olderReg],
      { generateId: nextId },
    );
    assert.equal(step2.action, "kept_newer");
    assert.equal(step2.winningTeamName, "Latest Submission");
    assert.equal(step2.changed, false);
    assert.equal(step2.teams.length, 1);
    assert.equal(step2.teams[0].registrationId, "reg-newer");

    // 3. Rejecting newer falls back to older verified registration
    const rejectedNewer = { ...newerReg, status: "REJECTED" };
    const step3 = syncVerifiedRegistrationToTeams(
      step2.teams,
      rejectedNewer,
      [olderReg],
      { generateId: nextId },
    );
    assert.equal(step3.action, "fallback_to_other");
    assert.equal(step3.winningTeamName, "Older Submission");
    assert.equal(step3.teams.length, 1);
    assert.equal(step3.teams[0].name, "Older Submission");
    assert.equal(step3.teams[0].registrationId, "reg-older");
  });

  it("replaces older verified registration when newer registration is verified afterwards", () => {
    const olderReg = makeReg({
      id: "reg-1",
      teamName: "Attempt 1",
      whatsapp: "9876543210",
      createdAt: "2026-12-01T10:00:00.000Z",
    });
    const newerReg = makeReg({
      id: "reg-2",
      teamName: "Attempt 2",
      whatsapp: "09876543210",
      createdAt: "2026-12-01T11:00:00.000Z",
    });

    const step1 = syncVerifiedRegistrationToTeams([], olderReg, [olderReg], {
      generateId: nextId,
    });
    const step2 = syncVerifiedRegistrationToTeams(
      step1.teams,
      newerReg,
      [olderReg, newerReg],
      { generateId: nextId },
    );
    assert.equal(step2.action, "replaced");
    assert.equal(step2.replacedTeamName, "Attempt 1");
    assert.equal(step2.teams.length, 1);
    assert.equal(step2.teams[0].name, "Attempt 2");
    assert.equal(step2.teams[0].registrationId, "reg-2");
  });

  it("does not clash when whatsapp numbers are empty or invalid", () => {
    const regA = makeReg({ id: "reg-a", teamName: "NoPhone A", whatsapp: null });
    const regB = makeReg({
      id: "reg-b",
      teamName: "NoPhone B",
      whatsapp: "",
      createdAt: "2026-12-01T11:00:00.000Z",
    });

    const step1 = syncVerifiedRegistrationToTeams([], regA, [regA], { generateId: nextId });
    const step2 = syncVerifiedRegistrationToTeams(step1.teams, regB, [regA, regB], {
      generateId: nextId,
    });
    assert.equal(step2.teams.length, 2);
  });

  it("removes only registration-owned team when moved to pending or rejected", () => {
    const manualTeam: Team = { id: "m1", name: "Manual", phone: "9000000001", out: false };
    const reg = makeReg({ id: "reg-1", teamName: "Reg Team", whatsapp: "9876543210" });

    const verified = syncVerifiedRegistrationToTeams([manualTeam], reg, [reg], {
      generateId: nextId,
    });
    assert.equal(verified.teams.length, 2);

    const movedToPending = syncVerifiedRegistrationToTeams(
      verified.teams,
      { ...reg, status: "PENDING" },
      [],
      { generateId: nextId },
    );
    assert.equal(movedToPending.action, "removed");
    assert.equal(movedToPending.teams.length, 1);
    assert.equal(movedToPending.teams[0].id, "m1");
  });

  it("bulk-syncs verified registrations picking latest per phone", () => {
    seq = 0;
    const oldClash = makeReg({
      id: "r1",
      teamName: "Old Clash",
      whatsapp: "9876543210",
      createdAt: "2026-12-01T09:00:00.000Z",
    });
    const newClash = makeReg({
      id: "r2",
      teamName: "New Clash",
      whatsapp: "+919876543210",
      createdAt: "2026-12-01T10:00:00.000Z",
    });
    const uniqueTeam = makeReg({
      id: "r3",
      teamName: "Unique Team",
      whatsapp: "9999988888",
      createdAt: "2026-12-01T11:00:00.000Z",
    });

    const existing: Team[] = [
      { id: "manual-clash", name: "Pre-existing", phone: "9876543210", out: true },
    ];
    const res = syncAllVerifiedRegistrationsToTeams(
      existing,
      [newClash, oldClash, uniqueTeam],
      nextId,
    );

    assert.equal(res.changed, true);
    assert.equal(res.teams.length, 2);
    assert.equal(res.teams[0].name, "New Clash");
    assert.equal(res.teams[0].out, false);
    assert.equal(res.teams[1].name, "Unique Team");
  });
});
