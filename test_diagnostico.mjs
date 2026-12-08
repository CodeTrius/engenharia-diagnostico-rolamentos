import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzeBearingSignal,
  BEARING_PRESETS,
  computeBearingFrequencies,
  generateBearingSignal
} from "./diagnostico.js";

test("SKF 6205-2RS characteristic frequencies at 1797 RPM match CWRU values", () => {
  const f = computeBearingFrequencies({ rpm: 1797, ...BEARING_PRESETS["SKF 6205-2RS"] });
  assert.ok(Math.abs(f.fr - 29.95) < 0.05);
  assert.ok(Math.abs(f.bpfo - 107.36) < 0.25, `BPFO=${f.bpfo}`);
  assert.ok(Math.abs(f.bpfi - 162.19) < 0.25, `BPFI=${f.bpfi}`);
  assert.ok(Math.abs(f.bsf - 70.58) < 0.3, `BSF=${f.bsf}`);
  assert.ok(Math.abs(f.ftf - 11.93) < 0.1, `FTF=${f.ftf}`);
});

test("Envelope spectrum detects BPFO and BPFI faults accurately", () => {
  const sBpfo = generateBearingSignal({ faultType: "bpfo", snrDb: 6 });
  const aBpfo = analyzeBearingSignal(sBpfo.signal, { fs: sBpfo.fs, freqs: sBpfo.freqs });
  assert.equal(aBpfo.diagnosis.fault, "bpfo", `Expected bpfo, got ${JSON.stringify(aBpfo.diagnosis)}`);

  const sBpfi = generateBearingSignal({ faultType: "bpfi", snrDb: 6 });
  const aBpfi = analyzeBearingSignal(sBpfi.signal, { fs: sBpfi.fs, freqs: sBpfi.freqs });
  assert.equal(aBpfi.diagnosis.fault, "bpfi", `Expected bpfi, got ${JSON.stringify(aBpfi.diagnosis)}`);

  const sHealthy = generateBearingSignal({ faultType: "healthy", snrDb: 8 });
  const aHealthy = analyzeBearingSignal(sHealthy.signal, { fs: sHealthy.fs, freqs: sHealthy.freqs });
  assert.equal(aHealthy.diagnosis.fault, "healthy", `Expected healthy, got ${JSON.stringify(aHealthy.diagnosis)}`);
});

test("FFT radix-2 rejects invalid lengths and mismatched components", async () => {
  const {fftRadix2} = await import("./diagnostico.js");
  assert.throws(()=>fftRadix2([1,2,3]), RangeError);
  assert.throws(()=>fftRadix2([]), RangeError);
  assert.throws(()=>fftRadix2([1,2],[0]), RangeError);
  const {re,im}=fftRadix2([1,0,0,0]);
  assert.deepEqual(Array.from(re),[1,1,1,1]);
  assert.deepEqual(Array.from(im),[0,0,0,0]);
});
