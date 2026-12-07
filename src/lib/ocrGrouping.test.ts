import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { clusterLeftPanelVectors } from "./ocrGrouping";

function makeSolidVector(val: number, jitter = 0): Float32Array {
  const arr = new Float32Array(40 * 30);
  for (let i = 0; i < arr.length; i++) {
    arr[i] = val + (i % 2 === 0 ? jitter : -jitter);
  }
  return arr;
}

describe("ocrGrouping", () => {
  it("clusters sequential and shuffled matches cleanly when inter-cluster gap is clear", () => {
    const m1 = [makeSolidVector(10, 0.01), makeSolidVector(10, 0.02), makeSolidVector(10, 0.01)];
    const m2 = [makeSolidVector(15, 0.01), makeSolidVector(15, 0.02)];
    const m3 = [makeSolidVector(22, 0.01), makeSolidVector(22, 0.01)];

    const seq = clusterLeftPanelVectors([...m1, ...m2, ...m3]);
    assert.deepEqual(seq, [
      [0, 1, 2],
      [3, 4],
      [5, 6],
    ]);

    // Shuffled screenshots still group accurately by anchor
    const shuffled = clusterLeftPanelVectors([m1[0], m2[0], m1[1], m3[0], m2[1], m1[2], m3[1]]);
    assert.deepEqual(shuffled, [
      [0, 2, 5],
      [1, 4],
      [3, 6],
    ]);
  });

  it("returns null when clusters are ambiguous or every screenshot differs", () => {
    // Every image different (e.g. mismatched device aspect ratios)
    const allDistinct = [
      makeSolidVector(10),
      makeSolidVector(20),
      makeSolidVector(30),
      makeSolidVector(40),
    ];
    assert.equal(clusterLeftPanelVectors(allDistinct), null);

    // Inter-cluster diff too close to intra-cluster noise
    const noisy = [
      makeSolidVector(10, 0.25),
      makeSolidVector(10, 0.0),
      makeSolidVector(10.6, 0.0),
      makeSolidVector(10.6, 0.25),
    ];
    assert.equal(clusterLeftPanelVectors(noisy), null);
  });
});
