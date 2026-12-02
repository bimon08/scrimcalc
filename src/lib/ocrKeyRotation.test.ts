import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  KEY_COOLDOWN_MS,
  LAST_USED_KEY_TTL_MS,
  mergeKeyRotationStates,
  planOcrKeyOrder,
  pruneKeyRotationState,
  recordKeyCooldownState,
  recordKeySuccessState,
  selectCandidateKeyPool,
  type OcrKeyEntry,
  type PersistedKeyRotationState,
} from "./ocrKeyRotation";

const TWO_KEYS: OcrKeyEntry[] = [
  { key: "k1", keyIndex: 1, rawKeyIndex: 0, keyHint: "...1111" },
  { key: "k2", keyIndex: 2, rawKeyIndex: 1, keyHint: "...2222" },
];

const THREE_KEYS: OcrKeyEntry[] = [
  ...TWO_KEYS,
  { key: "k3", keyIndex: 3, rawKeyIndex: 2, keyHint: "...3333" },
];

describe("ocrKeyRotation", () => {
  it("alternates strictly away from last used key on back-to-back scans", () => {
    const t0 = 1_000_000;
    const afterKey1 = recordKeySuccessState({ cooldowns: {} }, 1, t0);
    const planA = planOcrKeyOrder(TWO_KEYS, 0, afterKey1, t0 + 10_000);
    assert.deepEqual(
      planA.orderedKeys.map((k) => k.keyIndex),
      [2, 1],
    );
    assert.equal(planA.healthyCount, 2);
    assert.equal(planA.selectionReason, "rotated_from_last");

    const afterKey2 = recordKeySuccessState(afterKey1, 2, t0 + 40_000);
    const planB = planOcrKeyOrder(TWO_KEYS, 1, afterKey2, t0 + 50_000);
    assert.deepEqual(
      planB.orderedKeys.map((k) => k.keyIndex),
      [1, 2],
    );
    assert.equal(planB.selectionReason, "rotated_from_last");

    const plan3 = planOcrKeyOrder(THREE_KEYS, 0, afterKey2, t0 + 50_000);
    assert.deepEqual(
      plan3.orderedKeys.map((k) => k.keyIndex),
      [3, 1, 2],
    );
  });

  it("skips a key in cooldown even when it would otherwise be next in rotation", () => {
    const t0 = 2_000_000;
    // Key 1 timed out and backup succeeded on Key 2
    let state: PersistedKeyRotationState = { cooldowns: {} };
    state = recordKeyCooldownState(state, 1, t0);
    state = recordKeySuccessState(state, 2, t0 + 15_000);

    // Even though lastUsed is 2 (and server happened to pick 0), Key 2 starts directly
    const plan = planOcrKeyOrder(TWO_KEYS, 0, state, t0 + 30_000);
    assert.deepEqual(
      plan.orderedKeys.map((k) => k.keyIndex),
      [2, 1],
    );
    assert.equal(plan.healthyCount, 1);
    assert.deepEqual(plan.cooledKeyIndices, [1]);
    assert.equal(plan.selectionReason, "skipped_cooldown");

    // Once cooldown expires (> 3m), Key 1 returns cleanly to head of rotation
    const expiredPlan = planOcrKeyOrder(TWO_KEYS, 1, state, t0 + KEY_COOLDOWN_MS + 1);
    assert.deepEqual(
      expiredPlan.orderedKeys.map((k) => k.keyIndex),
      [1, 2],
    );
    assert.equal(expiredPlan.healthyCount, 2);
    assert.equal(expiredPlan.selectionReason, "rotated_from_last");
  });

  it("falls back to oldest-cooled key first when all keys are on cooldown", () => {
    const t0 = 3_000_000;
    let state: PersistedKeyRotationState = { cooldowns: {} };
    state = recordKeyCooldownState(state, 2, t0);
    state = recordKeyCooldownState(state, 1, t0 + 20_000);

    const plan = planOcrKeyOrder(TWO_KEYS, 0, state, t0 + 40_000);
    assert.deepEqual(
      plan.orderedKeys.map((k) => k.keyIndex),
      [2, 1],
    );
    assert.equal(plan.healthyCount, 0);
    assert.equal(plan.selectionReason, "oldest_cooldown_fallback");
  });

  it("respects server default when idle past TTL and merges multi-tab state", () => {
    const t0 = 4_000_000;
    const stale = recordKeySuccessState({ cooldowns: {} }, 1, t0);
    const afterTtl = pruneKeyRotationState(stale, t0 + LAST_USED_KEY_TTL_MS + 5);
    assert.equal(afterTtl.lastUsedKeyIndex, undefined);

    const plan = planOcrKeyOrder(TWO_KEYS, 1, afterTtl, t0 + LAST_USED_KEY_TTL_MS + 5);
    assert.deepEqual(
      plan.orderedKeys.map((k) => k.keyIndex),
      [2, 1],
    );
    assert.equal(plan.selectionReason, "server_default");

    const merged = mergeKeyRotationStates(
      { lastUsedKeyIndex: 1, lastUsedAt: t0, cooldowns: { "1": t0 } },
      { lastUsedKeyIndex: 2, lastUsedAt: t0 + 5_000, cooldowns: {} },
      t0 + 10_000,
    );
    assert.equal(merged.lastUsedKeyIndex, 2);
    assert.equal(merged.cooldowns["1"], t0);

    // If a key later succeeded after an earlier cooldown, merging clears that stale cooldown
    const recovered = mergeKeyRotationStates(
      { lastUsedKeyIndex: 2, lastUsedAt: t0, cooldowns: { "1": t0 + 1_000 } },
      { lastUsedKeyIndex: 1, lastUsedAt: t0 + 8_000, cooldowns: {} },
      t0 + 10_000,
    );
    assert.equal(recovered.lastUsedKeyIndex, 1);
    assert.equal(recovered.cooldowns["1"], undefined);
  });

  it("prioritizes non-bad, non-cooled keys inside retries", () => {
    assert.deepEqual(
      selectCandidateKeyPool(TWO_KEYS, new Set(), new Set([1])).map((k) => k.keyIndex),
      [2],
    );
    // Falls back to cooled key if healthy keys also fail transiently
    assert.deepEqual(
      selectCandidateKeyPool(TWO_KEYS, new Set(), new Set([1, 2])).map((k) => k.keyIndex),
      [1, 2],
    );
    // Excludes invalid keys before cooled keys
    assert.deepEqual(
      selectCandidateKeyPool(THREE_KEYS, new Set([1]), new Set([2, 3])).map((k) => k.keyIndex),
      [2, 3],
    );
  });
});
