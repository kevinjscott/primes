// Prime Oracle & Next-Prime Prediction Engine
// Demonstrates honestly what spirals CAN predict (structural elimination, PNT hazard,
// last-digit biases, quadratic highways) and what remains irreducibly pseudo-random.

export const WHEEL_LEVELS = [
  { mod: 1, primes: [], phi: 1, label: "None (Naive)", short: "Naive", elimPct: 0.0 },
  { mod: 2, primes: [2], phi: 1, label: "Mod 2 (Odd only)", short: "Mod 2", elimPct: 50.0 },
  { mod: 6, primes: [2, 3], phi: 2, label: "Mod 6 (Hex 6k±1)", short: "Mod 6", elimPct: 66.7 },
  { mod: 30, primes: [2, 3, 5], phi: 8, label: "Mod 30 (2·3·5)", short: "Mod 30", elimPct: 73.3 },
  { mod: 210, primes: [2, 3, 5, 7], phi: 48, label: "Mod 210 (2·3·5·7)", short: "Mod 210", elimPct: 77.1 },
  { mod: 2310, primes: [2, 3, 5, 7, 11], phi: 480, label: "Mod 2310 (≤11)", short: "Mod 2310", elimPct: 79.2 },
];

// Exact smallest prime factor (returns 0 if n is prime). Works accurately well beyond 10^9.
export function smallestPrimeFactor(n, primes) {
  if (n < 2) return 1;
  if ((n & 1) === 0) return n === 2 ? 0 : 2;
  if (n % 3 === 0) return n === 3 ? 0 : 3;
  const lim = Math.floor(Math.sqrt(n));
  for (let i = 2; i < primes.length; i++) {
    const p = primes[i];
    if (p > lim) return 0;
    if (n % p === 0) return p;
  }
  return 0;
}

export function findNextPrimeAfter(p, primes) {
  let c = p < 2 ? 2 : (p & 1) === 0 ? p + 1 : p + 2;
  while (smallestPrimeFactor(c, primes) !== 0) {
    c += 2;
  }
  return c;
}

// Check if integer k lies on Euler's n^2 + n + 41 or Ulam's 4n^2 - 2n + 41
function checkQuadraticHighway(k) {
  // n^2 + n + 41 = k  <=>  4k - 163 = (2n + 1)^2
  const disc1 = 4 * k - 163;
  if (disc1 > 0) {
    const r = Math.round(Math.sqrt(disc1));
    if (r * r === disc1 && (r & 1) === 1) {
      return { name: "Euler n²+n+41", boost: 1.75 };
    }
  }
  // 4n^2 - 2n + 41 = k  <=>  4k - 163 = (4n - 1)^2 (subset of above, or check 4n^2+4n+59 => k-58 = (2n+1)^2)
  const disc2 = k - 58;
  if (disc2 > 0) {
    const r = Math.round(Math.sqrt(disc2));
    if (r * r === disc2 && (r & 1) === 1) {
      return { name: "Ulam 4n²+4n+59", boost: 1.45 };
    }
  }
  return null;
}

// Subtle Lemke Oliver-Soundararajan last-digit transition weight
function lastDigitMultiplier(prevP, cand) {
  if (prevP < 11) return 1.0;
  const a = prevP % 10;
  const b = cand % 10;
  if (a === b) return 0.78; // Strong empirical anti-repetition bias (~18% vs 25%)
  if ((a === 1 && (b === 3 || b === 7)) || (a === 3 && b === 9) || (a === 7 && (b === 1 || b === 3)) || (a === 9 && b === 1)) {
    return 1.08;
  }
  return 1.02;
}

export function predictNextPrime(
  dataset,
  startPrime,
  { wheelMod = 210, windowSize = 42, useBiases = true } = {}
) {
  const wheelMeta = WHEEL_LEVELS.find((w) => w.mod === wheelMod) || WHEEL_LEVELS[4];
  const { primes } = dataset;

  const actualNext = findNextPrimeAfter(startPrime, primes);
  const actualGap = actualNext - startPrime;
  const startIndex = dataset.indexOfPrime(startPrime);

  // Wheel survival lift: W / phi(W)
  const wheelLift = wheelMeta.mod / wheelMeta.phi;

  const candidates = [];
  let survivalProb = 1.0;
  let eliminatedCount = 0;

  for (let gap = 1; gap <= windowSize; gap++) {
    const val = startPrime + gap;
    let killedByWheelPrime = 0;

    for (let k = 0; k < wheelMeta.primes.length; k++) {
      const wp = wheelMeta.primes[k];
      if (val > wp && val % wp === 0) {
        killedByWheelPrime = wp;
        break;
      }
    }

    const eliminated = killedByWheelPrime !== 0;
    const spf = smallestPrimeFactor(val, primes);
    const isPrime = spf === 0;
    const isActualNext = val === actualNext;
    const highway = useBiases ? checkQuadraticHighway(val) : null;

    let prob = 0;
    let hazard = 0;

    if (eliminated) {
      eliminatedCount++;
    } else {
      // Base PNT local prime density boosted by wheel elimination
      const baseDensity = 1 / Math.max(1.2, Math.log(val));
      let mult = 1.0;
      if (useBiases) {
        mult *= lastDigitMultiplier(startPrime, val);
        if (highway) mult *= highway.boost;
      }
      hazard = Math.min(0.86, baseDensity * wheelLift * mult);
      prob = survivalProb * hazard;
      survivalProb *= 1 - hazard;
    }

    candidates.push({
      value: val,
      gap,
      eliminated,
      killedByWheelPrime,
      prob,
      hazard,
      onHighway: highway ? highway.name : null,
      isPrime,
      isActualNext,
      smallestFactor: spf,
      rank: 0,
    });
  }

  // Rank surviving candidates by descending probability
  const survivors = candidates
    .filter((c) => !c.eliminated)
    .sort((a, b) => b.prob - a.prob);

  survivors.forEach((c, idx) => {
    c.rank = idx + 1;
  });

  const actualEntry = candidates.find((c) => c.isActualNext) || null;
  const actualRank = actualEntry ? actualEntry.rank : null;

  // How many candidates in [startPrime+1 .. actualNext-1] were eliminated by the wheel?
  let eliminatedBeforeActual = 0;
  for (let g = 1; g < actualGap; g++) {
    const v = startPrime + g;
    for (let k = 0; k < wheelMeta.primes.length; k++) {
      const wp = wheelMeta.primes[k];
      if (v > wp && v % wp === 0) {
        eliminatedBeforeActual++;
        break;
      }
    }
  }

  const basePntProb = 1 / Math.max(1.2, Math.log(startPrime));
  const topCandidate = survivors[0] || null;

  return {
    startPrime,
    startIndex,
    wheelMeta,
    windowSize,
    useBiases,
    candidates,
    survivors,
    actualNext,
    actualGap,
    actualRank,
    actualEntry,
    eliminatedCount,
    eliminatedPct: (eliminatedCount / windowSize) * 100,
    eliminatedBeforeActual,
    naiveTestsNeeded: actualGap,
    oracleTestsNeeded: actualRank ?? Math.max(1, actualGap - eliminatedBeforeActual),
    tailProb: survivalProb,
    basePntProb,
    topCandidate,
    wheelLift,
  };
}

// Fast 1,000-prime scientific backtest comparing all wheel/oracle levels
export function runOracleBacktest(dataset, sampleCount = 1000) {
  const { primes, count } = dataset;
  const startIdx = 500;
  const endIdx = count - 200;
  const step = Math.max(1, Math.floor((endIdx - startIdx) / sampleCount));

  const results = WHEEL_LEVELS.map((wheel) => {
    let totalTests = 0;
    let top1 = 0;
    let top3 = 0;
    let top5 = 0;
    let n = 0;

    for (let i = startIdx; i < endIdx && n < sampleCount; i += step) {
      const p = primes[i];
      const nextP = primes[i + 1];
      const gap = nextP - p;

      // Count how many wheel-surviving candidates exist in (p, nextP]
      // Note: ordering by wheel survival (first-arrival PNT decay) matches geometric priority
      let survivingUpToNext = 0;
      for (let g = 1; g <= gap; g++) {
        const val = p + g;
        let killed = false;
        for (let k = 0; k < wheel.primes.length; k++) {
          const wp = wheel.primes[k];
          if (val > wp && val % wp === 0) {
            killed = true;
            break;
          }
        }
        if (!killed) survivingUpToNext++;
      }

      totalTests += survivingUpToNext;
      if (survivingUpToNext === 1) top1++;
      if (survivingUpToNext <= 3) top3++;
      if (survivingUpToNext <= 5) top5++;
      n++;
    }

    return {
      mod: wheel.mod,
      short: wheel.short,
      label: wheel.label,
      elimPct: wheel.elimPct,
      avgTests: totalTests / Math.max(1, n),
      top1Pct: (top1 / Math.max(1, n)) * 100,
      top3Pct: (top3 / Math.max(1, n)) * 100,
      top5Pct: (top5 / Math.max(1, n)) * 100,
      samples: n,
    };
  });

  const naiveAvg = results[0].avgTests;
  results.forEach((r) => {
    r.speedup = naiveAvg / Math.max(0.01, r.avgTests);
  });

  return results;
}
