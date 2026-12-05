import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  AUTO_SCAN_STRICT_AT,
  BILLING_CYCLES,
  canUseAutoScanAccess,
  formatPlanTierLabel,
  getStrictCutoffCountdown,
  getTierPricingPlans,
  isAutoScanStrictlyGated,
  normalizePlanTier,
} from "./pricing";

describe("pricing and plan tier access helpers", () => {
  const before2027 = new Date("2026-12-02T14:30:00+05:30").getTime();
  const after2027 = new Date("2027-01-01T00:00:00+05:30").getTime();

  it("normalizes unknown or null plan tiers to AUTO for existing subscribers", () => {
    assert.equal(normalizePlanTier(undefined), "AUTO");
    assert.equal(normalizePlanTier(null), "AUTO");
    assert.equal(normalizePlanTier("AUTO"), "AUTO");
    assert.equal(normalizePlanTier("NORMAL"), "NORMAL");
    assert.equal(normalizePlanTier("normal"), "NORMAL");
    assert.equal(formatPlanTierLabel("AUTO"), "Auto Scan");
    assert.equal(formatPlanTierLabel("NORMAL"), "Normal");
  });

  it("offers 50% OFF Auto Scan only on weekly (₹100 -> ₹50) while 1m/1y stay 25% OFF during 2026", () => {
    const [autoW, normalW] = getTierPricingPlans("1w", before2027);
    assert.equal(autoW.tier, "AUTO");
    assert.equal(autoW.recommended, true);
    assert.equal(autoW.price, "₹50");
    assert.equal(autoW.originalPrice, "₹100");
    assert.equal(autoW.discount, "50% OFF");
    assert.equal(normalW.price, "₹50");
    assert.equal(normalW.originalPrice, "₹65");

    const [autoM, normalM] = getTierPricingPlans("1m", before2027);
    assert.equal(autoM.price, "₹225");
    assert.equal(autoM.originalPrice, "₹300");
    assert.equal(autoM.discount, "25% OFF");
    assert.equal(normalM.price, "₹150");

    const [autoY, normalY] = getTierPricingPlans("1y", before2027);
    assert.equal(autoY.price, "₹2,250");
    assert.equal(autoY.originalPrice, "₹3,000");
    assert.equal(autoY.discount, "25% OFF");
    assert.equal(normalY.price, "₹1,500");
  });

  it("switches Auto Scan to 25% OFF (₹100 -> ₹75) and Normal at ₹50 starting Jan 1, 2027", () => {
    const [autoW, normalW] = getTierPricingPlans("1w", after2027);
    assert.equal(autoW.price, "₹75");
    assert.equal(autoW.originalPrice, "₹100");
    assert.equal(autoW.discount, "25% OFF");
    assert.equal(normalW.price, "₹50");
    assert.equal(normalW.originalPrice, "₹65");

    const [autoM, normalM] = getTierPricingPlans("1m", after2027);
    assert.equal(autoM.price, "₹225");
    assert.equal(autoM.originalPrice, "₹300");
    assert.equal(autoM.discount, "25% OFF");
    assert.equal(normalM.price, "₹150");

    const [autoY, normalY] = getTierPricingPlans("1y", after2027);
    assert.equal(autoY.price, "₹2,250");
    assert.equal(autoY.originalPrice, "₹3,000");
    assert.equal(normalY.price, "₹1,500");
    assert.equal(BILLING_CYCLES.length, 3);
  });

  it("blocks Free (inactive) users regardless of date", () => {
    const resBefore = canUseAutoScanAccess({ isAdmin: false, isActive: false, planTier: "AUTO" }, before2027);
    const resAfter = canUseAutoScanAccess({ isAdmin: false, isActive: false, planTier: "AUTO" }, after2027);
    assert.equal(resBefore.allowed, false);
    assert.equal(resBefore.reason, "inactive");
    assert.equal(resAfter.allowed, false);
    assert.equal(resAfter.reason, "inactive");
  });

  it("allows Normal plan to use Auto Scan in 2026 preview and blocks starting Jan 1, 2027", () => {
    assert.equal(isAutoScanStrictlyGated(before2027), false);
    assert.equal(isAutoScanStrictlyGated(AUTO_SCAN_STRICT_AT), true);

    const preview = canUseAutoScanAccess(
      { isAdmin: false, isActive: true, planTier: "NORMAL", isTrial: false },
      before2027,
    );
    assert.equal(preview.allowed, true);
    assert.equal(preview.isGracePreview, true);
    assert.equal(preview.reason, "normal_grace_2026");

    const locked = canUseAutoScanAccess(
      { isAdmin: false, isActive: true, planTier: "NORMAL", isTrial: false },
      after2027,
    );
    assert.equal(locked.allowed, false);
    assert.equal(locked.isGracePreview, false);
    assert.equal(locked.reason, "normal_tier_locked");

    // In 2027 pricing features, Auto Scan stops showing free Auto Scan bonus on Normal
    const [, normal2027] = getTierPricingPlans("1w", after2027);
    assert.equal(normal2027.features[0]?.included, false);
  });

  it("always allows Admin, Trial, and Auto Scan plan users", () => {
    assert.equal(canUseAutoScanAccess({ isAdmin: true, isActive: false, planTier: "NORMAL" }, after2027).allowed, true);
    assert.equal(canUseAutoScanAccess({ isAdmin: false, isActive: true, planTier: "AUTO" }, after2027).allowed, true);
    assert.equal(canUseAutoScanAccess({ isAdmin: false, isActive: true, planTier: "NORMAL", isTrial: true }, after2027).allowed, true);
  });

  it("computes strict cutoff countdown accurately", () => {
    const countdown = getStrictCutoffCountdown(before2027);
    assert.equal(countdown.active, true);
    assert.ok(countdown.days >= 28 && countdown.days <= 30);

    const ended = getStrictCutoffCountdown(after2027);
    assert.equal(ended.active, false);
    assert.equal(ended.days, 0);
  });
});
