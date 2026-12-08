export const BEARING_PRESETS = {
  "SKF 6205-2RS": { nb: 9, bd: 7.94, pd: 39.04, phiDeg: 0 },
  "SKF 6203": { nb: 8, bd: 6.747, pd: 28.5, phiDeg: 0 },
  "SKF 6308": { nb: 8, bd: 15.08, pd: 65.0, phiDeg: 0 }
};

export function computeBearingFrequencies({ rpm = 1797, nb = 9, bd = 7.94, pd = 39.04, phiDeg = 0 }) {
  const fr = rpm / 60;
  const ratio = (bd / pd) * Math.cos((phiDeg * Math.PI) / 180);
  const ftf = 0.5 * fr * (1 - ratio);
  const bpfo = 0.5 * nb * fr * (1 - ratio);
  const bpfi = 0.5 * nb * fr * (1 + ratio);
  const bsf = (pd / (2 * bd)) * fr * (1 - ratio * ratio);
  return {
    fr: Number(fr.toFixed(3)),
    ftf: Number(ftf.toFixed(3)),
    bpfo: Number(bpfo.toFixed(3)),
    bpfi: Number(bpfi.toFixed(3)),
    bsf: Number(bsf.toFixed(3))
  };
}

function pseudoRandomNormal(seed) {
  let s = (seed >>> 0) || 1;
  const nextU = () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return Math.max(1e-7, s / 4294967296);
  };
  return () => Math.sqrt(-2 * Math.log(nextU())) * Math.cos(2 * Math.PI * nextU());
}

export function generateBearingSignal({
  bearing = BEARING_PRESETS["SKF 6205-2RS"],
  rpm = 1797,
  faultType = "bpfo", // "healthy" | "bpfo" | "bpfi" | "bsf" | "ftf"
  fs = 12000,
  n = 4096,
  snrDb = 8,
  resonanceHz = 3200
} = {}) {
  const freqs = computeBearingFrequencies({ rpm, ...bearing });
  const randn = pseudoRandomNormal(1337);
  const signal = new Float64Array(n);

  const faultFreqMap = {
    bpfo: freqs.bpfo,
    bpfi: freqs.bpfi,
    bsf: freqs.bsf,
    ftf: freqs.ftf
  };
  const faultHz = faultFreqMap[faultType] || 0;
  const period = faultHz > 0 ? 1 / faultHz : 0;

  for (let i = 0; i < n; i++) {
    const t = i / fs;
    // Shaft unbalance + 2x misalignment baseline
    let val = 0.18 * Math.sin(2 * Math.PI * freqs.fr * t) + 0.08 * Math.sin(2 * Math.PI * 2 * freqs.fr * t);

    if (faultHz > 0) {
      const phaseTime = t % period;
      // Modulate amplitude with shaft frequency for inner race (load zone)
      const mod = faultType === "bpfi" ? 0.55 + 0.45 * Math.cos(2 * Math.PI * freqs.fr * t) : 1.0;
      const impulse = mod * 1.45 * Math.exp(-380 * phaseTime) * Math.sin(2 * Math.PI * resonanceHz * phaseTime);
      val += impulse;
    }
    signal[i] = val;
  }

  // Add white Gaussian noise according to SNR
  let sigPower = 0;
  for (let i = 0; i < n; i++) sigPower += signal[i] * signal[i];
  sigPower /= n;
  const noiseStd = Math.sqrt(Math.max(1e-6, sigPower) / Math.pow(10, snrDb / 10));
  for (let i = 0; i < n; i++) {
    signal[i] += randn() * noiseStd;
  }

  return { signal: Array.from(signal), fs, freqs };
}

export function fftRadix2(reInput, imInput = null, inverse = false) {
  const n = reInput.length;
  if (!Number.isSafeInteger(n) || n < 1 || n >= 2 ** 30 || (n & (n - 1)) !== 0) {
    throw new RangeError("FFT radix-2 requer comprimento positivo que seja potência de dois.");
  }
  if (imInput !== null && imInput.length !== n) {
    throw new RangeError("Componentes real e imaginária devem ter o mesmo comprimento.");
  }
  const re = Float64Array.from(reInput);
  const im = imInput ? Float64Array.from(imInput) : new Float64Array(n);

  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }

  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (sign * 2 * Math.PI) / len;
    const wlenRe = Math.cos(ang);
    const wlenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < len / 2; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + len / 2] * wRe - im[i + j + len / 2] * wIm;
        const vIm = re[i + j + len / 2] * wIm + im[i + j + len / 2] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + len / 2] = uRe - vRe;
        im[i + j + len / 2] = uIm - vIm;
        const nextWRe = wRe * wlenRe - wIm * wlenIm;
        wIm = wRe * wlenIm + wIm * wlenRe;
        wRe = nextWRe;
      }
    }
  }

  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
  return { re, im };
}

export function analyzeBearingSignal(rawSamples, { fs = 12000, bandLowHz = 1800, bandHighHz = 5000, freqs } = {}) {
  let n = 1;
  while (n * 2 <= rawSamples.length && n < 8192) n *= 2;
  const x = new Float64Array(n);
  let mean = 0;
  for (let i = 0; i < n; i++) mean += rawSamples[i];
  mean /= n;
  for (let i = 0; i < n; i++) x[i] = rawSamples[i] - mean;

  // Time-domain metrics
  let sumSq = 0;
  let sum4 = 0;
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const v = x[i];
    const sq = v * v;
    sumSq += sq;
    sum4 += sq * sq;
    if (Math.abs(v) > peak) peak = Math.abs(v);
  }
  const rms = Math.sqrt(sumSq / n);
  const kurtosis = sum4 / n / Math.max(1e-12, (sumSq / n) ** 2);
  const crestFactor = peak / Math.max(1e-9, rms);

  // Raw FFT spectrum (Hann-windowed for cleaner peaks)
  const winX = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
    winX[i] = x[i] * w;
  }
  const rawSpec = fftRadix2(winX);
  const rawFreqs = [];
  const rawAmps = [];
  const half = n / 2;
  for (let k = 1; k < half; k++) {
    rawFreqs.push(Number(((k * fs) / n).toFixed(1)));
    rawAmps.push((4 * Math.hypot(rawSpec.re[k], rawSpec.im[k])) / n);
  }

  // Band-pass + Hilbert analytic signal in frequency domain
  const spec = fftRadix2(x);
  const reA = new Float64Array(n);
  const imA = new Float64Array(n);
  for (let k = 1; k < half; k++) {
    const f = (k * fs) / n;
    if (f >= bandLowHz && f <= bandHighHz) {
      reA[k] = 2 * spec.re[k];
      imA[k] = 2 * spec.im[k];
    }
  }
  const analytic = fftRadix2(reA, imA, true);
  const envelope = new Float64Array(n);
  let envMean = 0;
  for (let i = 0; i < n; i++) {
    const e = Math.hypot(analytic.re[i], analytic.im[i]);
    envelope[i] = e;
    envMean += e;
  }
  envMean /= n;
  const envAc = new Float64Array(n);
  for (let i = 0; i < n; i++) envAc[i] = envelope[i] - envMean;

  // Envelope spectrum
  const envSpec = fftRadix2(envAc);
  const envFreqs = [];
  const envAmps = [];
  const maxEnvHz = Math.min(fs / 2, Math.max(600, (freqs?.bpfi || 200) * 4));
  for (let k = 1; k < half; k++) {
    const f = (k * fs) / n;
    if (f > maxEnvHz) break;
    envFreqs.push(Number(f.toFixed(2)));
    envAmps.push((2 * Math.hypot(envSpec.re[k], envSpec.im[k])) / n);
  }

  // Automatic fault scoring from envelope harmonics (1x, 2x, 3x)
  let diagnosis = { fault: "healthy", label: "Saudável / Sem pico característico dominante", confidenceRatio: 0, scores: {} };
  if (freqs && envAmps.length > 10) {
    const sorted = [...envAmps].sort((a, b) => a - b);
    const noiseFloor = Math.max(1e-6, sorted[Math.floor(sorted.length * 0.5)]);
    const candidates = [
      { key: "bpfo", label: "Falha provável na Pista Externa (BPFO)", f: freqs.bpfo },
      { key: "bpfi", label: "Falha provável na Pista Interna (BPFI)", f: freqs.bpfi },
      { key: "bsf", label: "Falha provável nos Elementos Rolantes (BSF)", f: freqs.bsf },
      { key: "ftf", label: "Falha provável na Gaiola (FTF)", f: freqs.ftf }
    ];
    let best = null;
    for (const c of candidates) {
      let harmSum = 0;
      for (const h of [1, 2, 3]) {
        const target = c.f * h;
        const tol = Math.max(2.5, target * 0.03);
        let peakInBand = 0;
        for (let i = 0; i < envFreqs.length; i++) {
          if (Math.abs(envFreqs[i] - target) <= tol && envAmps[i] > peakInBand) {
            peakInBand = envAmps[i];
          }
        }
        harmSum += peakInBand;
      }
      const ratio = harmSum / (3 * noiseFloor);
      diagnosis.scores[c.key] = Number(ratio.toFixed(2));
      if (!best || ratio > best.ratio) {
        best = { ...c, ratio };
      }
    }
    if (best && best.ratio >= 4.2) {
      diagnosis = {
        fault: best.key,
        label: best.label,
        confidenceRatio: Number(best.ratio.toFixed(2)),
        scores: diagnosis.scores
      };
    }
  }

  return {
    n,
    fs,
    metrics: {
      rms: Number(rms.toFixed(4)),
      kurtosis: Number(kurtosis.toFixed(2)),
      crestFactor: Number(crestFactor.toFixed(2))
    },
    timeSeries: Array.from(x.slice(0, 600)).map((v, i) => ({ tMs: Number(((i / fs) * 1000).toFixed(2)), x: Number(v.toFixed(4)), env: Number(envelope[i].toFixed(4)) })),
    rawSpectrum: { freqs: rawFreqs, amps: rawAmps },
    envelopeSpectrum: { freqs: envFreqs, amps: envAmps },
    diagnosis
  };
}
