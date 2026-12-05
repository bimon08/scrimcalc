import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_TEAM_LOGO,
  computeSmartLogoLayout,
  computeSteppedDimensions,
  findTrimmedLogoBounds,
  hasCustomTeamLogo,
  hasRecognizedImageBytes,
  inferImageMimeType,
  isRemoteImageUrl,
  resolveSafeImageExtension,
  resolveTeamLogo,
  shouldUseCoverForAspect,
} from "./teamLogo";

describe("teamLogo helpers", () => {
  it("falls back to the default crest when no custom logo is set", () => {
    assert.equal(resolveTeamLogo(undefined), DEFAULT_TEAM_LOGO);
    assert.equal(resolveTeamLogo(null), DEFAULT_TEAM_LOGO);
    assert.equal(resolveTeamLogo("   "), DEFAULT_TEAM_LOGO);
    assert.equal(hasCustomTeamLogo(undefined), false);
    assert.equal(hasCustomTeamLogo(""), false);
    assert.equal(hasCustomTeamLogo(DEFAULT_TEAM_LOGO), false);
  });

  it("preserves uploaded registration URLs and data URLs", () => {
    const cdnUrl = "https://example.supabase.co/storage/v1/object/public/tournament-assets/logos/t1.png";
    const dataUrl = "data:image/webp;base64,AAAA";
    assert.equal(resolveTeamLogo(`  ${cdnUrl}  `), cdnUrl);
    assert.equal(resolveTeamLogo(dataUrl), dataUrl);
    assert.equal(hasCustomTeamLogo(cdnUrl), true);
    assert.equal(hasCustomTeamLogo(dataUrl), true);
    assert.equal(isRemoteImageUrl(cdnUrl), true);
    assert.equal(isRemoteImageUrl(dataUrl), false);
    assert.equal(isRemoteImageUrl(DEFAULT_TEAM_LOGO), false);
  });

  it("flags only extreme tall or wide ratios for cover fallback", () => {
    assert.equal(shouldUseCoverForAspect(512, 512), false);
    assert.equal(shouldUseCoverForAspect(400, 300), false);
    assert.equal(shouldUseCoverForAspect(300, 400), false);
    assert.equal(shouldUseCoverForAspect(1080, 2340), true); // tall phone screenshot
    assert.equal(shouldUseCoverForAspect(1200, 300), true);  // ultra-wide banner
  });

  it("trims uniform black letterbox margins off a tall screenshot", () => {
    const w = 100;
    const h = 200;
    const rgba = new Uint8ClampedArray(w * h * 4);
    // Fill black opaque background
    for (let i = 0; i < w * h; i++) {
      rgba[i * 4 + 3] = 255;
    }
    // Draw bright gold square logo in middle y=50..149, x=10..89
    for (let y = 50; y < 150; y++) {
      for (let x = 10; x < 90; x++) {
        const o = (y * w + x) * 4;
        rgba[o] = 240;
        rgba[o + 1] = 180;
        rgba[o + 2] = 40;
      }
    }

    const trimmed = findTrimmedLogoBounds(rgba, w, h);
    assert.equal(trimmed.sx, 10);
    assert.equal(trimmed.sy, 50);
    assert.equal(trimmed.sw, 80);
    assert.equal(trimmed.sh, 100);
  });

  it("clamps extreme tall and wide bounds into balanced centered square layouts", () => {
    const tall = computeSmartLogoLayout({ sx: 0, sy: 0, sw: 300, sh: 1200 }, 512);
    assert.equal(tall.sw, 300);
    assert.ok(tall.sh < 1200 && tall.sh === Math.round(300 / 0.62));
    assert.equal(tall.dh, 512);
    assert.ok(tall.dw >= 315); // fills >60% width instead of tiny 25% sliver

    const wide = computeSmartLogoLayout({ sx: 0, sy: 0, sw: 1200, sh: 300 }, 512);
    assert.equal(wide.sh, 300);
    assert.ok(wide.sw < 1200 && wide.sw === Math.round(300 * 1.62));
    assert.equal(wide.dw, 512);
    assert.ok(wide.dh >= 315);

    const crest = computeSmartLogoLayout({ sx: 0, sy: 0, sw: 480, sh: 500 }, 512);
    assert.equal(crest.sw, 480);
    assert.equal(crest.sh, 500); // not cropped
    assert.equal(crest.dh, 512);
  });

  it("computes progressive half-step mipmap sizes preserving aspect ratio", () => {
    const plan = computeSteppedDimensions(512, 512, 96);
    assert.deepEqual(plan.steps, [
      { w: 256, h: 256 },
      { w: 128, h: 128 },
      { w: 96, h: 96 },
    ]);

    const wide = computeSteppedDimensions(600, 200, 96);
    assert.equal(wide.targetW, 96);
    assert.equal(wide.targetH, 32);
    assert.equal(wide.steps[wide.steps.length - 1].w, 96);
    assert.equal(wide.steps[wide.steps.length - 1].h, 32);

    const small = computeSteppedDimensions(64, 64, 96);
    assert.deepEqual(small.steps, []);
  });

  it("infers mobile image MIME types, extensions, and header signatures safely", () => {
    assert.equal(inferImageMimeType("IMG_7669.png", ""), "image/png");
    assert.equal(inferImageMimeType("photo.HEIC", "image/heic"), "image/heic");
    assert.equal(inferImageMimeType("shot.jpg", "image/jpg"), "image/jpeg");
    assert.equal(inferImageMimeType("doc.pdf", "application/pdf"), "");
    assert.equal(resolveSafeImageExtension("shot.PNG", ""), "png");
    assert.equal(resolveSafeImageExtension("pic", "image/webp"), "webp");

    assert.equal(hasRecognizedImageBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])), true);
    assert.equal(hasRecognizedImageBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), true);
    assert.equal(
      hasRecognizedImageBytes(new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63])),
      true,
    );
    assert.equal(hasRecognizedImageBytes(new Uint8Array([0x00, 0x01, 0x02, 0x03])), false);
  });
});
