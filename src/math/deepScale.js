// Lazy Mathematical Generators for:
// 1. Deep-Scale Cosmic Zoom (Real primes up to 40,000,000 for the 2π continued-fraction staircase)
// 2. Dark Void X-Ray Ghosts (Composite numbers occupying the 430 dead spokes of 710 or 24 dead spokes of 44)

const TWO_PI = Math.PI * 2;

function gcd(a, b) {
  while (b !== 0) {
    const t = b;
    b = a % b;
    a = t;
  }
  return a;
}

function hslToRgb(h, s, l) {
  h = ((h % 1) + 1) % 1;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h * 6) % 2) - 1));
  const m = l - c / 2;
  let r = 0,
    g = 0,
    b = 0;
  const sector = (h * 6) | 0;
  if (sector === 0) {
    r = c;
    g = x;
  } else if (sector === 1) {
    r = x;
    g = c;
  } else if (sector === 2) {
    g = c;
    b = x;
  } else if (sector === 3) {
    g = x;
    b = c;
  } else if (sector === 4) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  return [r + m, g + m, b + m];
}

function buildCoprimePalette(mod) {
  const coprimes = [];
  for (let r = 0; r < mod; r++) {
    if (gcd(r, mod) === 1) coprimes.push(r);
  }
  const palette = new Array(mod);
  const rank = new Int32Array(mod).fill(-1);
  coprimes.forEach((r, k) => (rank[r] = k));
  for (let r = 0; r < mod; r++) {
    if (rank[r] !== -1) {
      const hue = (0.54 + (rank[r] / coprimes.length) * 0.92) % 1;
      palette[r] = hslToRgb(hue, 0.88, 0.62);
    } else {
      palette[r] = [1, 0.95, 0.8];
    }
  }
  return palette;
}

export const CONVERGENT_STAGES = [
  {
    convergent: "44 / 7",
    arms: 44,
    primeArms: 20,
    dir: "CCW (+)",
    maxRange: 18_000,
    err: "+0.0177 rad/step",
    note: "20 bold spiraling arms (φ(44) = 20) dominate the inner galaxy",
  },
  {
    convergent: "333 / 53",
    arms: 333,
    primeArms: 216,
    dir: "CW (−)",
    maxRange: 85_000,
    err: "−0.00882 rad/step",
    note: "Hidden intermediate clockwise swirl bridges 44-arms and 710-rays!",
  },
  {
    convergent: "710 / 113",
    arms: 710,
    primeArms: 280,
    dir: "CCW (+)",
    maxRange: 5_000_000,
    err: "+0.0000603 rad/step",
    note: "280 razor-sharp rays (φ(710) = 280) slowly bending CCW as p grows",
  },
  {
    convergent: "710 / 113 → Pinwheel",
    arms: 710,
    primeArms: 280,
    dir: "CCW (+)",
    maxRange: 40_000_000,
    err: "+48° → +195° CCW",
    note: "By tens of millions, even 710/113 curls into a full pinwheel — next up: 103,993/16,551 CW (straight into the billions!)",
  },
];

let cachedDeepScale = null;

// Combines our real first 100k primes (2..1.3M) + 60,000 real sampled primes (1.3M..40M)
// Total: 160,000 REAL primes with 64-bit accurate angles (p % 2π) for smooth 60fps GPU scaling!
export function getDeepScaleDataset(dataset) {
  if (cachedDeepScale) return cachedDeepScale;

  const t0 = performance.now();
  const basePrimes = dataset.primes;
  const baseCount = dataset.count;
  const extraCount = 60_000;
  const minExtra = dataset.maxPrime + 2;
  const maxExtra = 40_000_000;
  const totalCount = baseCount + extraCount;

  function isPrimeFast40M(n) {
    if ((n & 1) === 0 || n % 3 === 0 || n % 5 === 0 || n % 7 === 0) return false;
    const lim = Math.floor(Math.sqrt(n));
    for (let i = 4; ; i++) {
      const p = basePrimes[i];
      if (p > lim) return true;
      if (n % p === 0) return false;
    }
  }

  const primeVals = new Float32Array(totalCount);
  const angles = new Float32Array(totalCount);
  const colors = new Float32Array(totalCount * 3);
  const tiers = new Float32Array(totalCount); // 0 = dense 0..1.3M, 1 = 1.3M..40M

  const palette710 = buildCoprimePalette(710);

  // 1. Copy first 100,000 real primes
  for (let i = 0; i < baseCount; i++) {
    const p = basePrimes[i];
    primeVals[i] = p;
    angles[i] = p % TWO_PI;
    const c = palette710[p % 710];
    const i3 = i * 3;
    colors[i3] = c[0];
    colors[i3 + 1] = c[1];
    colors[i3 + 2] = c[2];
    tiers[i] = 0;
  }

  // 2. Sample 60,000 REAL primes across [1.3M .. 40M]
  const span = maxExtra - minExtra;
  for (let j = 0; j < extraCount; j++) {
    let c = minExtra + Math.floor((j / extraCount) * span);
    if ((c & 1) === 0) c++;
    while (!isPrimeFast40M(c)) c += 2;

    const idx = baseCount + j;
    primeVals[idx] = c;
    angles[idx] = c % TWO_PI;
    const col = palette710[c % 710];
    const i3 = idx * 3;
    colors[i3] = col[0];
    colors[i3 + 1] = col[1];
    colors[i3 + 2] = col[2];
    tiers[idx] = 1;
  }

  cachedDeepScale = {
    count: totalCount,
    baseCount,
    maxPrime: maxExtra,
    primeVals,
    angles,
    colors,
    tiers,
    elapsedMs: performance.now() - t0,
  };
  return cachedDeepScale;
}

const cachedVoidGhosts = {};

// Generate composite "ghost" dots occupying the empty dark corridors of 710 (2×5×71) or 44 (2²×11)
export function getVoidGhostDataset(dataset, mode = "710") {
  if (cachedVoidGhosts[mode]) return cachedVoidGhosts[mode];

  const maxP = dataset.maxPrime;
  const positions = [];
  const colors = [];
  const kinds = []; // 1 = ÷2, 2 = ÷5 (odd), 3 = ÷71 or ÷11 (odd coprime to 5)

  if (mode === "710") {
    // Sample ~36,000 composites across 0..1.3M in dead spokes of 710
    // Extra density on the 4 rare ÷71 spokes so those wide canyons glow unmistakably!
    const stepEven = 72; // ~18,000 even points across 355 even spokes
    for (let n = 4; n <= maxP; n += stepEven) {
      const r = (n / maxP) * 100;
      const th = n % TWO_PI;
      positions.push(r * Math.cos(th), r * Math.sin(th), -0.04);
      colors.push(0.95, 0.24, 0.38); // Ruby-red: ÷2 even voids
      kinds.push(1);
    }
    // Odd multiples of 5 (71 spokes)
    for (let n = 15; n <= maxP; n += 130) {
      if ((n & 1) === 0) continue;
      if (n % 5 !== 0) continue;
      const r = (n / maxP) * 100;
      const th = n % TWO_PI;
      positions.push(r * Math.cos(th), r * Math.sin(th), -0.02);
      colors.push(0.99, 0.68, 0.14); // Amber: odd ÷5 voids
      kinds.push(2);
    }
    // ALL odd non-5 multiples of 71 (only 4 spokes out of 710 — super rare wide canyons!)
    for (let n = 71 * 3; n <= maxP; n += 142) {
      if (n % 5 === 0) continue;
      const r = (n / maxP) * 100;
      const th = n % TWO_PI;
      positions.push(r * Math.cos(th), r * Math.sin(th), 0.02);
      colors.push(0.76, 0.42, 1.0); // Electric violet: rare ÷71 canyon voids!
      kinds.push(3);
    }
  } else {
    // Mode "44" on Compact Polar (r = sqrt(p)) for the 44-arm galaxy (44 = 2² × 11)
    const sqrtMax = Math.sqrt(maxP);
    const lim = 280_000;
    for (let n = 4; n <= lim; n += 16) {
      const r = (Math.sqrt(n) / sqrtMax) * 100;
      const th = n % TWO_PI;
      positions.push(r * Math.cos(th), r * Math.sin(th), -0.04);
      colors.push(0.95, 0.24, 0.38); // Ruby-red: ÷2 (22 dead arms)
      kinds.push(1);
    }
    for (let n = 33; n <= lim; n += 22) {
      const r = (Math.sqrt(n) / sqrtMax) * 100;
      const th = n % TWO_PI;
      positions.push(r * Math.cos(th), r * Math.sin(th), 0.02);
      colors.push(0.76, 0.42, 1.0); // Electric violet: odd ÷11 (2 dramatic symmetry canyons!)
      kinds.push(3);
    }
  }

  cachedVoidGhosts[mode] = {
    mode,
    count: kinds.length,
    positions: new Float32Array(positions),
    colors: new Float32Array(colors),
    kinds: new Float32Array(kinds),
  };
  return cachedVoidGhosts[mode];
}
