export interface OcrKeyEntry {
  key: string;
  keyIndex: number;
  rawKeyIndex: number;
  keyHint: string;
}

export const KEY_COOLDOWN_MS = 180_000;
export const LAST_USED_KEY_TTL_MS = 10 * 60_000;
export const KEY_ROTATION_STORAGE_KEY = "scrimcalc-ocr-key-state";

export interface PersistedKeyRotationState {
  lastUsedKeyIndex?: number;
  lastUsedAt?: number;
  cooldowns: Record<string, number>;
}

export type KeySelectionReason =
  | "rotated_from_last"
  | "skipped_cooldown"
  | "oldest_cooldown_fallback"
  | "server_default"
  | "single_key";

export interface KeyPlanResult {
  orderedKeys: OcrKeyEntry[];
  healthyCount: number;
  cooledKeyIndices: number[];
  selectionReason: KeySelectionReason;
}

/** Drop expired key cooldowns and stale last-used metadata. */
export function pruneKeyRotationState(
  state: PersistedKeyRotationState | null | undefined,
  nowMs = Date.now(),
): PersistedKeyRotationState {
  const cooldowns: Record<string, number> = {};
  if (state?.cooldowns && typeof state.cooldowns === "object") {
    for (const [k, ts] of Object.entries(state.cooldowns)) {
      if (typeof ts === "number" && Number.isFinite(ts) && nowMs - ts < KEY_COOLDOWN_MS) {
        cooldowns[k] = ts;
      }
    }
  }

  const hasFreshLastUsed =
    typeof state?.lastUsedKeyIndex === "number" &&
    Number.isFinite(state.lastUsedKeyIndex) &&
    typeof state?.lastUsedAt === "number" &&
    Number.isFinite(state.lastUsedAt) &&
    nowMs - state.lastUsedAt < LAST_USED_KEY_TTL_MS;

  return {
    ...(hasFreshLastUsed
      ? { lastUsedKeyIndex: state!.lastUsedKeyIndex, lastUsedAt: state!.lastUsedAt }
      : {}),
    cooldowns,
  };
}

/** Merge two key-rotation snapshots, preserving newest timestamps for each key. */
export function mergeKeyRotationStates(
  base: PersistedKeyRotationState,
  incoming: PersistedKeyRotationState,
  nowMs = Date.now(),
): PersistedKeyRotationState {
  const mergedCooldowns: Record<string, number> = { ...base.cooldowns };
  for (const [k, ts] of Object.entries(incoming.cooldowns)) {
    if (typeof ts === "number" && Number.isFinite(ts)) {
      mergedCooldowns[k] = Math.max(mergedCooldowns[k] ?? -Infinity, ts);
    }
  }

  const baseAt = base.lastUsedAt ?? -Infinity;
  const incomingAt = incoming.lastUsedAt ?? -Infinity;
  const useIncomingLast = incomingAt >= baseAt && incoming.lastUsedKeyIndex !== undefined;
  const finalLastIdx = useIncomingLast ? incoming.lastUsedKeyIndex : base.lastUsedKeyIndex;
  const finalLastAt = useIncomingLast ? incoming.lastUsedAt : base.lastUsedAt;

  if (finalLastIdx !== undefined && finalLastAt !== undefined) {
    const prevCool = mergedCooldowns[String(finalLastIdx)];
    if (prevCool !== undefined && prevCool <= finalLastAt) {
      delete mergedCooldowns[String(finalLastIdx)];
    }
  }

  return pruneKeyRotationState(
    {
      lastUsedKeyIndex: finalLastIdx,
      lastUsedAt: finalLastAt,
      cooldowns: mergedCooldowns,
    },
    nowMs,
  );
}

/** Mark a key as recently used and clear any prior cooldown on it. */
export function recordKeySuccessState(
  state: PersistedKeyRotationState,
  keyIndex: number,
  nowMs = Date.now(),
): PersistedKeyRotationState {
  const next = pruneKeyRotationState(state, nowMs);
  delete next.cooldowns[String(keyIndex)];
  next.lastUsedKeyIndex = keyIndex;
  next.lastUsedAt = nowMs;
  return next;
}

/** Put a key into temporary cooldown (e.g. after TIMEOUT, 429, or hedge stall). */
export function recordKeyCooldownState(
  state: PersistedKeyRotationState,
  keyIndex: number,
  nowMs = Date.now(),
): PersistedKeyRotationState {
  const next = pruneKeyRotationState(state, nowMs);
  next.cooldowns[String(keyIndex)] = nowMs;
  return next;
}

/**
 * Order API keys for a new scan so back-to-back scans strictly rotate away from the
 * previous key and skip keys currently in cooldown without forcing any user wait.
 */
export function planOcrKeyOrder(
  keyPool: OcrKeyEntry[],
  preferredRawKeyIndex: number | undefined,
  state: PersistedKeyRotationState,
  nowMs = Date.now(),
): KeyPlanResult {
  if (keyPool.length === 0) {
    return {
      orderedKeys: [],
      healthyCount: 0,
      cooledKeyIndices: [],
      selectionReason: "server_default",
    };
  }

  const pruned = pruneKeyRotationState(state, nowMs);
  const isCooled = (k: OcrKeyEntry) => pruned.cooldowns[String(k.keyIndex)] !== undefined;

  const cooled = keyPool
    .filter(isCooled)
    .sort((a, b) => {
      const diff = (pruned.cooldowns[String(a.keyIndex)] ?? 0) - (pruned.cooldowns[String(b.keyIndex)] ?? 0);
      return diff !== 0 ? diff : a.rawKeyIndex - b.rawKeyIndex;
    });
  const cooledKeyIndices = cooled.map((k) => k.keyIndex);

  if (keyPool.length === 1) {
    return {
      orderedKeys: [keyPool[0]],
      healthyCount: isCooled(keyPool[0]) ? 0 : 1,
      cooledKeyIndices,
      selectionReason: "single_key",
    };
  }

  const healthyCount = keyPool.length - cooled.length;
  if (healthyCount === 0) {
    return {
      orderedKeys: cooled,
      healthyCount: 0,
      cooledKeyIndices,
      selectionReason: "oldest_cooldown_fallback",
    };
  }

  const lastIdx =
    pruned.lastUsedKeyIndex !== undefined
      ? keyPool.findIndex((k) => k.keyIndex === pruned.lastUsedKeyIndex)
      : -1;

  if (lastIdx >= 0) {
    const rotatedPool = [...keyPool.slice(lastIdx + 1), ...keyPool.slice(0, lastIdx + 1)];
    const orderedHealthy = rotatedPool.filter((k) => !isCooled(k));
    return {
      orderedKeys: [...orderedHealthy, ...cooled],
      healthyCount: orderedHealthy.length,
      cooledKeyIndices,
      selectionReason: cooled.length > 0 ? "skipped_cooldown" : "rotated_from_last",
    };
  }

  const prefIdx =
    preferredRawKeyIndex !== undefined
      ? keyPool.findIndex((k) => k.rawKeyIndex === preferredRawKeyIndex)
      : -1;
  const startIdx = prefIdx >= 0 ? prefIdx : 0;
  const rotatedFromPref = [...keyPool.slice(startIdx), ...keyPool.slice(0, startIdx)];
  const orderedHealthy = rotatedFromPref.filter((k) => !isCooled(k));

  return {
    orderedKeys: [...orderedHealthy, ...cooled],
    healthyCount: orderedHealthy.length,
    cooledKeyIndices,
    selectionReason: cooled.length > 0 ? "skipped_cooldown" : "server_default",
  };
}

/** Pick candidate keys for an in-flight retry attempt, preferring non-bad, non-cooled keys. */
export function selectCandidateKeyPool(
  keyPool: OcrKeyEntry[],
  badKeyIndices: ReadonlySet<number>,
  cooledKeyIndices: ReadonlySet<number>,
): OcrKeyEntry[] {
  const healthy = keyPool.filter(
    (k) => !badKeyIndices.has(k.keyIndex) && !cooledKeyIndices.has(k.keyIndex),
  );
  if (healthy.length > 0) return healthy;
  const nonBad = keyPool.filter((k) => !badKeyIndices.has(k.keyIndex));
  return nonBad.length > 0 ? nonBad : keyPool;
}

/** Read persisted key rotation/cooldown state from localStorage safely. */
export function loadKeyRotationState(nowMs = Date.now()): PersistedKeyRotationState {
  if (typeof window === "undefined") return { cooldowns: {} };
  try {
    const raw = window.localStorage.getItem(KEY_ROTATION_STORAGE_KEY);
    if (!raw) return { cooldowns: {} };
    return pruneKeyRotationState(JSON.parse(raw) as PersistedKeyRotationState, nowMs);
  } catch {
    return { cooldowns: {} };
  }
}

/** Write key rotation/cooldown state to localStorage safely. */
export function saveKeyRotationState(state: PersistedKeyRotationState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KEY_ROTATION_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}
