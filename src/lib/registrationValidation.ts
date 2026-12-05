import { normalizePhoneKey } from "./phone";

export type FieldVisibility = "required" | "optional" | "hidden";

export interface FieldConfig {
  state: FieldVisibility;
  teamName: FieldVisibility;
  teamLogo: FieldVisibility;
  iglName: FieldVisibility;
  iglId: FieldVisibility;
  whatsapp: FieldVisibility;
  email: FieldVisibility;
  squadNames: FieldVisibility;
  squadIds: FieldVisibility;
  utrNumber: FieldVisibility;
  paymentProof: FieldVisibility;
}

export interface ExtraPlayer {
  ign: string;
  id: string;
}

export interface SavedRegistrationSummary {
  id: string;
  status: string;
  editToken: string;
  canEdit: boolean;
  state: string | null;
  teamName: string;
  teamLogoUrl: string | null;
  iglName: string;
  iglId: string | null;
  whatsapp: string | null;
  email: string | null;
  player2Ign: string | null;
  player2Id: string | null;
  player3Ign: string | null;
  player3Id: string | null;
  player4Ign: string | null;
  player4Id: string | null;
  extraPlayers: ExtraPlayer[];
  utrNumber: string | null;
  paymentProofUrl: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export const DEFAULT_FIELD_CONFIG: FieldConfig = {
  state: "required",
  teamName: "required",
  teamLogo: "optional",
  iglName: "required",
  iglId: "required",
  whatsapp: "required",
  email: "required",
  squadNames: "required",
  squadIds: "required",
  utrNumber: "required",
  paymentProof: "required",
};

export interface RegistrationStepFieldGroup {
  step: number;
  label: string;
  emoji: string;
  fields: readonly { key: keyof FieldConfig; label: string }[];
}

export const REGISTRATION_STEP_FIELDS: readonly RegistrationStepFieldGroup[] = [
  {
    step: 0,
    label: "Step 1 — Team",
    emoji: "🏷️",
    fields: [
      { key: "state", label: "State / Region" },
      { key: "teamName", label: "Team Name" },
      { key: "teamLogo", label: "Team Logo" },
    ],
  },
  {
    step: 1,
    label: "Step 2 — Leader",
    emoji: "👑",
    fields: [
      { key: "iglName", label: "In-Game Name (IGN)" },
      { key: "iglId", label: "Player ID" },
      { key: "whatsapp", label: "WhatsApp Number" },
      { key: "email", label: "Email Address" },
    ],
  },
  {
    step: 2,
    label: "Step 3 — Squad",
    emoji: "👥",
    fields: [
      { key: "squadNames", label: "Member Names" },
      { key: "squadIds", label: "Member IDs" },
    ],
  },
  {
    step: 3,
    label: "Step 4 — Payment",
    emoji: "💳",
    fields: [
      { key: "utrNumber", label: "UTR Number" },
      { key: "paymentProof", label: "Payment Screenshot" },
    ],
  },
];

/** Normalize arbitrary persisted fieldConfig JSON into a complete FieldConfig. */
export function normalizeFieldConfig(
  raw: Record<string, string> | null | undefined,
): FieldConfig {
  if (!raw) return { ...DEFAULT_FIELD_CONFIG };
  const result = { ...DEFAULT_FIELD_CONFIG };
  for (const key of Object.keys(DEFAULT_FIELD_CONFIG) as (keyof FieldConfig)[]) {
    const fallbackOld = key === "squadNames" ? raw.squad : undefined;
    const val = raw[key] || fallbackOld;
    if (val === "required" || val === "optional" || val === "hidden") {
      result[key] = val;
    }
  }
  return result;
}

export function isFieldVisible(fc: FieldConfig, key: keyof FieldConfig): boolean {
  return fc[key] !== "hidden";
}

export function isFieldRequired(fc: FieldConfig, key: keyof FieldConfig): boolean {
  return fc[key] === "required";
}

/** Deterministic localStorage key per tournament slug to prevent duplicate registrations. */
export function registrationStorageKey(slug: string): string {
  return `scrimcalc:reg:${slug}`;
}

export const SQUAD_PROFILE_STORAGE_KEY = "scrimcalc:squad-profile";

export interface SavedSquadProfile {
  state: string;
  teamName: string;
  teamLogoUrl: string | null;
  iglName: string;
  iglId: string;
  whatsapp: string;
  email: string;
  player2Ign: string;
  player2Id: string;
  player3Ign: string;
  player3Id: string;
  player4Ign: string;
  player4Id: string;
  extraPlayers: ExtraPlayer[];
  updatedAt: number;
}

/**
 * Extract a reusable cross-tournament squad profile (excludes tournament-specific
 * payment fields like UTR and paymentProofUrl).
 */
export function extractSavedSquadProfile(input: {
  state?: string | null;
  teamName?: string | null;
  teamLogoUrl?: string | null;
  iglName?: string | null;
  iglId?: string | null;
  whatsapp?: string | null;
  email?: string | null;
  player2Ign?: string | null;
  player2Id?: string | null;
  player3Ign?: string | null;
  player3Id?: string | null;
  player4Ign?: string | null;
  player4Id?: string | null;
  extraPlayers?: unknown;
}): SavedSquadProfile {
  return {
    state: cleanStr(input.state),
    teamName: cleanStr(input.teamName),
    teamLogoUrl:
      typeof input.teamLogoUrl === "string" && input.teamLogoUrl.trim()
        ? input.teamLogoUrl.trim()
        : null,
    iglName: cleanStr(input.iglName),
    iglId: cleanStr(input.iglId),
    whatsapp: cleanStr(input.whatsapp),
    email: cleanStr(input.email),
    player2Ign: cleanStr(input.player2Ign),
    player2Id: cleanStr(input.player2Id),
    player3Ign: cleanStr(input.player3Ign),
    player3Id: cleanStr(input.player3Id),
    player4Ign: cleanStr(input.player4Ign),
    player4Id: cleanStr(input.player4Id),
    extraPlayers: sanitizeExtraPlayers(input.extraPlayers),
    updatedAt: Date.now(),
  };
}

/** Reuse saved state only if valid for the target tournament's state list. */
export function resolveSavedStateForTournament(
  savedState: string | null | undefined,
  allowedStates: readonly string[],
): string {
  const s = cleanStr(savedState);
  if (!s) return "";
  return allowedStates.includes(s) ? s : "";
}

/** Filter and normalize optional extra substitute players (currently max 1 sub). */
export function sanitizeExtraPlayers(raw: unknown): ExtraPlayer[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: ExtraPlayer[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as { ign?: unknown; id?: unknown };
    const ign = typeof obj.ign === "string" ? obj.ign.trim() : "";
    const id = typeof obj.id === "string" ? obj.id.trim() : "";
    if (ign || id) {
      cleaned.push({ ign, id });
    }
    if (cleaned.length >= 1) break;
  }
  return cleaned;
}

export interface RegistrationPayloadInput {
  state?: string | null;
  teamName?: string | null;
  teamLogoUrl?: string | null;
  iglName?: string | null;
  iglId?: string | null;
  whatsapp?: string | null;
  email?: string | null;
  player2Ign?: string | null;
  player2Id?: string | null;
  player3Ign?: string | null;
  player3Id?: string | null;
  player4Ign?: string | null;
  player4Id?: string | null;
  utrNumber?: string | null;
}

function cleanStr(val: string | null | undefined): string {
  return typeof val === "string" ? val.trim() : "";
}

/**
 * Validate tournament registration fields for both initial submission ("create")
 * and subsequent roster updates ("edit"). Payment fields are only required on "create".
 */
export function validateRegistrationFields(
  input: RegistrationPayloadInput,
  fc: FieldConfig,
  mode: "create" | "edit",
): { ok: boolean; error?: string } {
  const teamName = cleanStr(input.teamName);
  const iglName = cleanStr(input.iglName);
  if (!teamName || !iglName) {
    return { ok: false, error: "Team name and IGL name are required" };
  }
  if (isFieldRequired(fc, "teamName") && teamName.length < 2) {
    return { ok: false, error: "Team name must be at least 2 characters" };
  }
  if (isFieldRequired(fc, "teamLogo") && !cleanStr(input.teamLogoUrl)) {
    return { ok: false, error: "Team logo is required" };
  }
  if (isFieldRequired(fc, "state") && !cleanStr(input.state)) {
    return { ok: false, error: "State is required" };
  }
  if (isFieldRequired(fc, "iglId") && !cleanStr(input.iglId)) {
    return { ok: false, error: "BGMI Player ID is required" };
  }
  if (isFieldRequired(fc, "whatsapp") && normalizePhoneKey(input.whatsapp).length < 10) {
    return { ok: false, error: "WhatsApp number is required" };
  }
  if (isFieldRequired(fc, "email") && !cleanStr(input.email).includes("@")) {
    return { ok: false, error: "Valid email is required" };
  }
  if (isFieldRequired(fc, "squadNames")) {
    if (!cleanStr(input.player2Ign) || !cleanStr(input.player3Ign) || !cleanStr(input.player4Ign)) {
      return { ok: false, error: "All squad member names are required" };
    }
  }
  if (isFieldRequired(fc, "squadIds")) {
    if (!cleanStr(input.player2Id) || !cleanStr(input.player3Id) || !cleanStr(input.player4Id)) {
      return { ok: false, error: "All squad member IDs are required" };
    }
  }
  if (mode === "create" && isFieldRequired(fc, "utrNumber")) {
    if (!/^\d{12}$/.test(cleanStr(input.utrNumber))) {
      return { ok: false, error: "Valid 12-digit UTR required" };
    }
  }
  return { ok: true };
}
