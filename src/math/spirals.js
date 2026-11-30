import {
  FLAG_EULER,
  FLAG_FERMAT,
  FLAG_MAX_GAP,
  FLAG_MERSENNE,
  FLAG_PALINDROME,
  FLAG_QUADRUPLET,
  FLAG_SOPHIE,
  FLAG_TWIN,
} from "./primes.js";

export const SPIRAL_MODES = [
  {
    id: "polar",
    name: "Polar (p, p rad)",
    short: "Polar",
    formula: "r = p,  θ = p rad",
    description:
      "3Blue1Brown prime galaxy: rational approximations of 2π (44/7 and 710/113) plus Dirichlet's theorem sculpt 20 spiraling arms and 280 sweeping rays.",
  },
  {
    id: "polarSqrt",
    name: "Compact Polar",
    short: "Galactic",
    formula: "r = √p,  θ = p rad",
    description:
      "Square-root radial scaling reveals the 44-arm and 710-ray Dirichlet structure with uniform stellar density from center to rim.",
  },
  {
    id: "sacks",
    name: "Sacks Spiral",
    short: "Sacks",
    formula: "r = √p,  θ = 2π√p",
    description:
      "Robert Sacks' Archimedean spiral aligns perfect squares along the +X axis, turning prime-rich quadratics like n²+n+41 into sweeping parabolas.",
  },
  {
    id: "ulam",
    name: "Ulam Square",
    short: "Ulam",
    formula: "Square integer lattice",
    description:
      "Stanislaw Ulam's 1963 doodle: plotting primes on a square integer spiral exposes mysterious diagonal streaks of quadratic polynomials.",
  },
  {
    id: "hex",
    name: "Hexagonal Ulam",
    short: "Hex",
    formula: "Hexagonal integer lattice",
    description:
      "Hexagonal lattice spiral where every prime > 3 obeys p = 6k ± 1, locking onto sharp 6-fold rays and crystalline diagonals.",
  },
  {
    id: "vogel",
    name: "Golden Vogel",
    short: "Vogel",
    formula: "r = √p,  θ = p · Φ",
    description:
      "Sunflower phyllotaxis using the golden angle Φ = π(3 − √5) ≈ 137.508°, revealing Fibonacci spiral interference modulated by prime gaps.",
  },
];

export const ELEVATION_MODES = [
  { id: "flat", name: "Flat 2D", desc: "Pure planar spiral (z = 0)" },
  { id: "gap", name: "Prime Gap Peaks", desc: "Height ∝ ln(gap after p) — deserts tower as peaks" },
  { id: "pnt", name: "Li(p) − π(p) Error", desc: "Prime Number Theorem residual linked to Riemann zeros" },
  { id: "mod", name: "Modulus Strata", desc: "Discrete 3D elevation layers by p mod m" },
  { id: "helix", name: "Index Vortex", desc: "Rising 3D chronological cone from p₁ to p₁₀₀,₀₀₀" },
];

export const COLOR_MODES = [
  { id: "modulus", name: "Modular Residue (p mod m)" },
  { id: "gap", name: "Prime Gap Magnitude" },
  { id: "gaussian", name: "Gaussian / Mod 4 (Fermat)" },
  { id: "family", name: "Special Prime Families" },
  { id: "lastDigit", name: "Base-10 Last Digit" },
  { id: "index", name: "Cosmic Prime Index" },
];

export const POLYNOMIAL_PRESETS = [
  { id: "none", label: "None", a: 0, b: 0, c: 0, desc: "No quadratic overlay" },
  { id: "euler41", label: "n² + n + 41 (Euler)", a: 1, b: 1, c: 41, desc: "40 consecutive primes from n = 0..39!" },
  { id: "ulam41", label: "4n² − 2n + 41", a: 4, b: -2, c: 41, desc: "Famous Ulam diagonal streak" },
  { id: "euler17", label: "n² + n + 17", a: 1, b: 1, c: 17, desc: "16 consecutive primes (Heegner d = 67)" },
  { id: "fung", label: "4n² + 4n + 59", a: 4, b: 4, c: 59, desc: "High-density Ulam prime diagonal" },
  { id: "quad29", label: "2n² + 29", a: 2, b: 0, c: 29, desc: "29 consecutive primes from n = 0..28" },
];

const TWO_PI = Math.PI * 2;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const SQRT3_OVER_2 = Math.sqrt(3) / 2;

const HEX_CORNERS = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
];
const HEX_DIRS = [
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
  [1, 0],
  [1, -1],
];

// O(1) Square Ulam coordinates for integer k >= 1
function ulamCoords(k) {
  if (k <= 1) return [0, 0];
  const m = Math.ceil((Math.sqrt(k) - 1) / 2);
  const t = 2 * m;
  const c = (2 * m + 1) * (2 * m + 1);
  if (k >= c - t) {
    return [m - (c - k), -m];
  } else if (k >= c - 2 * t) {
    return [-m, -m + (c - t - k)];
  } else if (k >= c - 3 * t) {
    return [-m + (c - 2 * t - k), m];
  } else {
    return [m, m - (c - 3 * t - k)];
  }
}

// O(1) Hexagonal Ulam coordinates for integer k >= 1
function hexCoords(k) {
  if (k <= 1) return [0, 0];
  const m = Math.ceil((Math.sqrt(12 * k - 3) - 3) / 6);
  const start = 2 + 3 * m * (m - 1);
  const offset = k - start;
  const side = (offset / m) | 0;
  const step = (offset % m) + 1;
  const q = HEX_CORNERS[side][0] * m + HEX_DIRS[side][0] * step;
  const r = HEX_CORNERS[side][1] * m + HEX_DIRS[side][1] * step;
  return [q + 0.5 * r, SQRT3_OVER_2 * r];
}

// Compute 3D positions into a Float32Array(count * 3)
export function computeSpiralPositions(
  dataset,
  spiralMode,
  elevationMode = "flat",
  elevationScale = 1.0,
  modulus = 6,
  out = null,
  piApprox = "true"
) {
  const { primes, count, maxPrime, gapAfter, liValues } = dataset;
  const positions = out || new Float32Array(count * 3);

  const sqrtMax = Math.sqrt(maxPrime);
  const ulamScale = 100 / Math.ceil((Math.sqrt(maxPrime) - 1) / 2);
  const hexScale = 100 / Math.ceil((Math.sqrt(12 * maxPrime - 3) - 3) / 6);
  const maxLogGap = Math.log(1 + dataset.maxGapSeen);
  const zHeight = 42 * elevationScale;
  const safeMod = Math.max(2, Math.min(2000, modulus | 0));

  for (let i = 0; i < count; i++) {
    const p = primes[i];
    let x = 0;
    let y = 0;

    switch (spiralMode) {
      case "polar": {
        const r = (p / maxPrime) * 100;
        let theta;
        if (piApprox === "355/113") {
          theta = (((p * 113) % 710) / 710) * TWO_PI;
        } else if (piApprox === "22/7") {
          theta = (((p * 7) % 44) / 44) * TWO_PI;
        } else {
          theta = p % TWO_PI;
        }
        x = r * Math.cos(theta);
        y = r * Math.sin(theta);
        break;
      }
      case "polarSqrt": {
        const r = (Math.sqrt(p) / sqrtMax) * 100;
        let theta;
        if (piApprox === "355/113") {
          theta = (((p * 113) % 710) / 710) * TWO_PI;
        } else if (piApprox === "22/7") {
          theta = (((p * 7) % 44) / 44) * TWO_PI;
        } else {
          theta = p % TWO_PI;
        }
        x = r * Math.cos(theta);
        y = r * Math.sin(theta);
        break;
      }
      case "sacks": {
        const s = Math.sqrt(p);
        const r = (s / sqrtMax) * 100;
        const theta = (s % 1) * TWO_PI;
        x = r * Math.cos(theta);
        y = r * Math.sin(theta);
        break;
      }
      case "ulam": {
        const [ux, uy] = ulamCoords(p);
        x = ux * ulamScale;
        y = uy * ulamScale;
        break;
      }
      case "hex": {
        const [hx, hy] = hexCoords(p);
        x = hx * hexScale;
        y = hy * hexScale;
        break;
      }
      case "vogel": {
        const r = (Math.sqrt(p) / sqrtMax) * 100;
        const theta = (p * GOLDEN_ANGLE) % TWO_PI;
        x = r * Math.cos(theta);
        y = r * Math.sin(theta);
        break;
      }
      default: {
        const r = (p / maxPrime) * 100;
        const theta = p % TWO_PI;
        x = r * Math.cos(theta);
        y = r * Math.sin(theta);
      }
    }

    let z = 0;
    switch (elevationMode) {
      case "gap": {
        const norm = Math.log(1 + gapAfter[i]) / maxLogGap;
        z = (norm - 0.25) * zHeight;
        break;
      }
      case "pnt": {
        // li(p) - pi(p), typically between -10 and +160 in first 100k primes
        const err = liValues[i] - (i + 1);
        z = (err / 155 - 0.35) * zHeight;
        break;
      }
      case "mod": {
        const rem = p % safeMod;
        z = (rem / (safeMod - 1) - 0.5) * zHeight;
        break;
      }
      case "helix": {
        z = (i / (count - 1) - 0.5) * zHeight * 1.4;
        break;
      }
      case "flat":
      default:
        z = 0;
        break;
    }

    const idx3 = i * 3;
    positions[idx3] = x;
    positions[idx3 + 1] = y;
    positions[idx3 + 2] = z;
  }

  return positions;
}

// Compute exact 3D spiral position for ANY integer k >= 1 (including composite or > p_100000)
export function computeIntegerSpiralPoint(
  dataset,
  k,
  spiralMode,
  elevationMode = "flat",
  elevationScale = 1.0,
  modulus = 6,
  anchorZ = 0
) {
  const { maxPrime } = dataset;
  const sqrtMax = Math.sqrt(maxPrime);
  const ulamScale = 100 / Math.ceil((Math.sqrt(maxPrime) - 1) / 2);
  const hexScale = 100 / Math.ceil((Math.sqrt(12 * maxPrime - 3) - 3) / 6);
  const zHeight = 42 * elevationScale;
  const safeMod = Math.max(2, Math.min(2000, modulus | 0));

  let x = 0;
  let y = 0;
  switch (spiralMode) {
    case "polar": {
      const r = (k / maxPrime) * 100;
      const theta = k % TWO_PI;
      x = r * Math.cos(theta);
      y = r * Math.sin(theta);
      break;
    }
    case "polarSqrt": {
      const r = (Math.sqrt(k) / sqrtMax) * 100;
      const theta = k % TWO_PI;
      x = r * Math.cos(theta);
      y = r * Math.sin(theta);
      break;
    }
    case "sacks": {
      const s = Math.sqrt(k);
      const r = (s / sqrtMax) * 100;
      const theta = (s % 1) * TWO_PI;
      x = r * Math.cos(theta);
      y = r * Math.sin(theta);
      break;
    }
    case "ulam": {
      const [ux, uy] = ulamCoords(k);
      x = ux * ulamScale;
      y = uy * ulamScale;
      break;
    }
    case "hex": {
      const [hx, hy] = hexCoords(k);
      x = hx * hexScale;
      y = hy * hexScale;
      break;
    }
    case "vogel": {
      const r = (Math.sqrt(k) / sqrtMax) * 100;
      const theta = (k * GOLDEN_ANGLE) % TWO_PI;
      x = r * Math.cos(theta);
      y = r * Math.sin(theta);
      break;
    }
    default: {
      const r = (k / maxPrime) * 100;
      const theta = k % TWO_PI;
      x = r * Math.cos(theta);
      y = r * Math.sin(theta);
    }
  }

  let z = 0;
  if (elevationMode === "mod") {
    const rem = k % safeMod;
    z = (rem / (safeMod - 1) - 0.5) * zHeight;
  } else if (elevationMode !== "flat") {
    z = anchorZ;
  }

  return [x, y, z];
}

// HSL -> RGB helper (h in [0,1], s in [0,1], l in [0,1])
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

function gcd(a, b) {
  while (b !== 0) {
    const t = b;
    b = a % b;
    a = t;
  }
  return a;
}

// Smooth Inferno/Plasma-like color stop interpolation for prime gaps
const GAP_STOPS = [
  [0.0, 0.22, 0.42, 0.96],   // gap 2: electric cobalt-blue
  [0.24, 0.08, 0.78, 0.88],  // gap 6: crisp cyan
  [0.48, 0.25, 0.92, 0.52],  // gap 14: emerald
  [0.70, 0.98, 0.82, 0.16],  // gap 30: solar gold
  [0.88, 0.99, 0.36, 0.18],  // gap 60: molten orange
  [1.0, 1.0, 0.18, 0.48],    // gap 114+: blazing crimson-magenta
];

function sampleGapColor(t) {
  t = Math.max(0, Math.min(1, t));
  for (let i = 0; i < GAP_STOPS.length - 1; i++) {
    const s0 = GAP_STOPS[i];
    const s1 = GAP_STOPS[i + 1];
    if (t >= s0[0] && t <= s1[0]) {
      const f = (t - s0[0]) / (s1[0] - s0[0]);
      return [
        s0[1] + (s1[1] - s0[1]) * f,
        s0[2] + (s1[2] - s0[2]) * f,
        s0[3] + (s1[3] - s0[3]) * f,
      ];
    }
  }
  const last = GAP_STOPS[GAP_STOPS.length - 1];
  return [last[1], last[2], last[3]];
}

// Compute colors, sizes, and alphas for all 100,000 primes
export function computeVisualAttributes(
  dataset,
  {
    colorMode = "modulus",
    modulus = 6,
    familyFlag = 0,
    polyIndexSet = null,
    colorsOut = null,
    sizesOut = null,
    alphasOut = null,
  }
) {
  const { primes, count, gapAfter, flags, maxGapSeen } = dataset;
  const colors = colorsOut || new Float32Array(count * 3);
  const sizes = sizesOut || new Float32Array(count);
  const alphas = alphasOut || new Float32Array(count);

  const safeMod = Math.max(2, Math.min(2000, modulus | 0));
  const maxLogGap = Math.log(1 + maxGapSeen);

  // Build crisp palette for coprime residue classes of modulus
  const modPalette = new Array(safeMod);
  const coprimes = [];
  for (let r = 0; r < safeMod; r++) {
    if (gcd(r, safeMod) === 1) coprimes.push(r);
  }
  const coprimeRank = new Int32Array(safeMod).fill(-1);
  for (let k = 0; k < coprimes.length; k++) {
    coprimeRank[coprimes[k]] = k;
  }

  for (let r = 0; r < safeMod; r++) {
    if (safeMod === 4) {
      if (r === 1) modPalette[r] = [0.99, 0.75, 0.18]; // Gold (sum of 2 squares)
      else if (r === 3) modPalette[r] = [0.14, 0.84, 0.96]; // Cyan (Chebyshev leader)
      else modPalette[r] = [1, 1, 1];
    } else if (safeMod === 6) {
      if (r === 1) modPalette[r] = [0.18, 0.85, 0.98]; // Cyan (6k+1)
      else if (r === 5) modPalette[r] = [0.98, 0.36, 0.56]; // Coral-magenta (6k-1)
      else modPalette[r] = [1, 0.94, 0.45]; // 2, 3
    } else if (safeMod === 10) {
      if (r === 1) modPalette[r] = [0.16, 0.86, 0.98];
      else if (r === 3) modPalette[r] = [0.99, 0.74, 0.16];
      else if (r === 7) modPalette[r] = [0.98, 0.34, 0.58];
      else if (r === 9) modPalette[r] = [0.66, 0.48, 0.99];
      else modPalette[r] = [1, 1, 1];
    } else {
      const rank = coprimeRank[r];
      if (rank !== -1) {
        const hue = (0.54 + (rank / Math.max(1, coprimes.length)) * 0.92) % 1;
        modPalette[r] = hslToRgb(hue, 0.88, 0.62);
      } else {
        modPalette[r] = [1.0, 0.95, 0.8];
      }
    }
  }

  const hasFilter = familyFlag !== 0;
  const hasPoly = polyIndexSet && polyIndexSet.size > 0;

  for (let i = 0; i < count; i++) {
    const p = primes[i];
    const f = flags[i];
    let r = 0.4,
      g = 0.85,
      b = 0.95;
    let size = 1.0;
    let alpha = 0.92;

    switch (colorMode) {
      case "modulus": {
        const c = modPalette[p % safeMod];
        r = c[0];
        g = c[1];
        b = c[2];
        break;
      }
      case "gap": {
        const t = Math.log(1 + gapAfter[i]) / maxLogGap;
        const c = sampleGapColor(t);
        r = c[0];
        g = c[1];
        b = c[2];
        size = 0.88 + t * 0.95;
        break;
      }
      case "gaussian": {
        if (p === 2) {
          r = 1;
          g = 1;
          b = 1;
          size = 1.8;
        } else if ((p & 3) === 1) {
          // Splits in Z[i]: p = a^2 + b^2
          r = 0.99;
          g = 0.76;
          b = 0.18;
        } else {
          // Inert Gaussian prime: p ≡ 3 mod 4
          r = 0.12;
          g = 0.82;
          b = 0.96;
        }
        break;
      }
      case "lastDigit": {
        const d = p % 10;
        if (d === 1) {
          r = 0.16;
          g = 0.86;
          b = 0.98;
        } else if (d === 3) {
          r = 0.99;
          g = 0.75;
          b = 0.18;
        } else if (d === 7) {
          r = 0.98;
          g = 0.34;
          b = 0.58;
        } else if (d === 9) {
          r = 0.65;
          g = 0.46;
          b = 1.0;
        } else {
          r = 1;
          g = 1;
          b = 1;
          size = 1.6;
        }
        break;
      }
      case "family": {
        if (f & FLAG_MERSENNE) {
          r = 1.0;
          g = 0.92;
          b = 0.22;
          size = 3.2;
        } else if (f & FLAG_FERMAT) {
          r = 0.2;
          g = 0.96;
          b = 0.6;
          size = 3.0;
        } else if (f & FLAG_MAX_GAP) {
          r = 1.0;
          g = 0.24;
          b = 0.24;
          size = 2.6;
        } else if (f & FLAG_QUADRUPLET) {
          r = 1.0;
          g = 0.3;
          b = 0.52;
          size = 1.9;
        } else if (f & FLAG_EULER) {
          r = 0.12;
          g = 0.92;
          b = 0.98;
          size = 1.85;
        } else if (f & FLAG_PALINDROME) {
          r = 0.78;
          g = 0.52;
          b = 1.0;
          size = 1.6;
        } else if (f & FLAG_SOPHIE) {
          r = 0.24;
          g = 0.72;
          b = 0.98;
          size = 1.15;
        } else if (f & FLAG_TWIN) {
          r = 0.98;
          g = 0.42;
          b = 0.62;
          size = 1.1;
        } else {
          r = 0.3;
          g = 0.42;
          b = 0.64;
          size = 0.82;
          alpha = 0.48;
        }
        break;
      }
      case "index":
      default: {
        const t = i / (count - 1);
        const hue = 0.08 + t * 0.64; // gold -> emerald -> cyan -> indigo -> violet
        const c = hslToRgb(hue, 0.88, 0.6);
        r = c[0];
        g = c[1];
        b = c[2];
        break;
      }
    }

    // Apply active family filter (illuminate matching primes, softly dim background)
    if (hasFilter) {
      if ((f & familyFlag) !== 0) {
        alpha = 1.0;
        // Rare families deserve extra star-like brilliance
        if (familyFlag & (FLAG_MERSENNE | FLAG_FERMAT | FLAG_MAX_GAP)) {
          size = Math.max(size, 3.4);
          r = Math.min(1, r * 1.15 + 0.15);
          g = Math.min(1, g * 1.15 + 0.15);
          b = Math.min(1, b * 1.15 + 0.15);
        } else if (familyFlag & (FLAG_QUADRUPLET | FLAG_PALINDROME | FLAG_EULER)) {
          size = Math.max(size, 2.25);
        } else {
          size = Math.max(size, 1.45);
        }
      } else {
        alpha = 0.075;
        size = 0.72;
      }
    }

    // Highlight active quadratic polynomial primes on top!
    if (hasPoly && polyIndexSet.has(i)) {
      r = 1.0;
      g = 0.94;
      b = 0.36;
      size = Math.max(size, 2.5);
      alpha = 1.0;
    } else if (hasPoly && !hasFilter) {
      alpha = Math.min(alpha, 0.28);
    }

    const idx3 = i * 3;
    colors[idx3] = r;
    colors[idx3 + 1] = g;
    colors[idx3 + 2] = b;
    sizes[i] = size;
    alphas[i] = alpha;
  }

  return { colors, sizes, alphas, coprimeCount: coprimes.length };
}
