import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_FIELD_CONFIG,
  REGISTRATION_STEP_FIELDS,
  extractSavedSquadProfile,
  normalizeFieldConfig,
  registrationStorageKey,
  resolveSavedStateForTournament,
  sanitizeExtraPlayers,
  validateRegistrationFields,
} from "./registrationValidation";

describe("registrationValidation", () => {
  it("normalizes fieldConfig including legacy squad key fallback", () => {
    const fc = normalizeFieldConfig({ squad: "hidden", utrNumber: "optional" });
    assert.equal(fc.squadNames, "hidden");
    assert.equal(fc.utrNumber, "optional");
    assert.equal(fc.teamName, "required");
  });

  it("validates create mode with UTR while allowing edit mode without re-sending UTR", () => {
    const baseInput = {
      state: "Assam",
      teamName: "Team Alpha",
      iglName: "AlphaIGL",
      iglId: "5123456789",
      whatsapp: "9876543210",
      email: "alpha@example.com",
      player2Ign: "P2",
      player2Id: "5111111111",
      player3Ign: "P3",
      player3Id: "5222222222",
      player4Ign: "P4",
      player4Id: "5333333333",
    };

    const missingUtr = validateRegistrationFields(baseInput, DEFAULT_FIELD_CONFIG, "create");
    assert.equal(missingUtr.ok, false);

    const validCreate = validateRegistrationFields(
      { ...baseInput, utrNumber: "123456789012" },
      DEFAULT_FIELD_CONFIG,
      "create",
    );
    assert.equal(validCreate.ok, true);

    const validEdit = validateRegistrationFields(baseInput, DEFAULT_FIELD_CONFIG, "edit");
    assert.equal(validEdit.ok, true);
  });

  it("sanitizes optional substitute players and builds stable localStorage keys", () => {
    assert.deepEqual(
      sanitizeExtraPlayers([
        { ign: "  SubOne  ", id: " 5999 " },
        { ign: "SecondIgnored", id: "5888" },
      ]),
      [{ ign: "SubOne", id: "5999" }],
    );
    assert.deepEqual(sanitizeExtraPlayers([{ ign: " ", id: " " }]), []);
    assert.equal(registrationStorageKey("est-scrim-dec"), "scrimcalc:reg:est-scrim-dec");
  });

  it("extracts reusable squad profile without payment secrets and checks allowed state", () => {
    const profile = extractSavedSquadProfile({
      state: "Assam",
      teamName: "  Team Omega  ",
      teamLogoUrl: "https://cdn.example/logo.png",
      iglName: "OmegaIGL",
      iglId: "5100",
      whatsapp: "9876543210",
      email: "omega@example.com",
      player2Ign: "P2",
      player2Id: "5200",
      extraPlayers: [{ ign: "Sub", id: "5500" }],
    });

    assert.equal(profile.teamName, "Team Omega");
    assert.equal(profile.state, "Assam");
    assert.equal("utrNumber" in profile, false);
    assert.equal(resolveSavedStateForTournament(profile.state, ["Assam", "Manipur"]), "Assam");
    assert.equal(resolveSavedStateForTournament(profile.state, ["Delhi", "Punjab"]), "");
    assert.equal(resolveSavedStateForTournament("", ["Assam", "Manipur"]), "");
  });

  it("keeps REGISTRATION_STEP_FIELDS aligned with all keys of DEFAULT_FIELD_CONFIG", () => {
    const keys = REGISTRATION_STEP_FIELDS.flatMap((g) => g.fields.map((f) => f.key));
    assert.equal(keys.length, Object.keys(DEFAULT_FIELD_CONFIG).length);
    assert.deepEqual(new Set(keys), new Set(Object.keys(DEFAULT_FIELD_CONFIG)));
  });

  it("validates WhatsApp numbers by digit count ignoring +91 and spaces", () => {
    const base = {
      state: "Assam",
      teamName: "Team Alpha",
      iglName: "AlphaIGL",
      iglId: "5123456789",
      email: "alpha@example.com",
      player2Ign: "P2",
      player2Id: "5111111111",
      player3Ign: "P3",
      player3Id: "5222222222",
      player4Ign: "P4",
      player4Id: "5333333333",
      utrNumber: "123456789012",
    };

    const withSpacesAndPrefix = validateRegistrationFields(
      { ...base, whatsapp: "+91 98765 43210" },
      DEFAULT_FIELD_CONFIG,
      "create",
    );
    assert.equal(withSpacesAndPrefix.ok, true);

    const nineDigitsWithSpace = validateRegistrationFields(
      { ...base, whatsapp: "98765 4321" },
      DEFAULT_FIELD_CONFIG,
      "create",
    );
    assert.equal(nineDigitsWithSpace.ok, false);
  });

  it("enforces required teamLogo when configured", () => {
    const fc = normalizeFieldConfig({ teamLogo: "required" });
    const base = {
      state: "Assam",
      teamName: "Team Alpha",
      iglName: "AlphaIGL",
      iglId: "5123456789",
      whatsapp: "9876543210",
      email: "alpha@example.com",
      player2Ign: "P2",
      player2Id: "5111111111",
      player3Ign: "P3",
      player3Id: "5222222222",
      player4Ign: "P4",
      player4Id: "5333333333",
      utrNumber: "123456789012",
    };

    assert.equal(validateRegistrationFields(base, fc, "create").ok, false);
    assert.equal(
      validateRegistrationFields({ ...base, teamLogoUrl: "https://cdn.example/logo.webp" }, fc, "create").ok,
      true,
    );
    assert.equal(validateRegistrationFields(base, fc, "edit").ok, false);
  });
});
