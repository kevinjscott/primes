import * as THREE from "three";
import {
  FAMILY_META,
  generatePrimeDataset,
  getPrimeBadges,
  twoSquareDecomposition,
} from "./math/primes.js";
import {
  COLOR_MODES,
  ELEVATION_MODES,
  POLYNOMIAL_PRESETS,
  SPIRAL_MODES,
} from "./math/spirals.js";
import { PrimeScene } from "./scene/PrimeScene.js";
import { PrimeSonifier } from "./audio/sonifier.js";
import {
  renderBacktestChart,
  renderChebyshevChart,
  renderGapChart,
  renderLastDigitMatrix,
  renderPntChart,
} from "./ui/charts.js";
import {
  predictNextPrime,
  runOracleBacktest,
  WHEEL_LEVELS,
} from "./math/predictor.js";
import { CONCEPTS_GUIDE, EXPEDITIONS } from "./ui/tours.js";
import { CONVERGENT_STAGES } from "./math/deepScale.js";

// 1. Compute the first 100,000 primes + all mathematical properties
const dataset = generatePrimeDataset();
const sonifier = new PrimeSonifier();

// App state
const state = {
  spiralMode: "polar",
  elevationMode: "flat",
  elevationScale: 1.0,
  colorMode: "modulus",
  modulus: 44,
  familyId: "all",
  polyId: "none",
  polyA: 0,
  polyB: 0,
  polyC: 0,
  visibleCount: dataset.count,
  pointSize: 2.25,
  glowMode: true,
  guidesVisible: true,
  autoRotate: false,
  pinnedIndex: dataset.indexOfPrime(41),
  activeTab: "inspector",
  activeExpedition: -1,
  isPlaying: false,
  playSpeedIdx: 1, // 1x, 2x, 5x, 12x
  predict: {
    anchorPrime: dataset.maxPrime, // Default: predict p_100,001 right beyond our 100k dataset!
    wheelMod: 210,
    windowSize: 42,
    useBiases: true,
    overlayVisible: false,
    revealed: false,
    hoveredValue: null,
    prediction: null,
    backtest: null,
  },
  drift: {
    active: false,
    piApprox: "true",
    horizonM: 1.3,
    animRaf: 0,
  },
  voids: {
    active: false,
    mode: "710", // "710" or "44"
    preset: "none", // "none" | "div2" | "div5" | "div71" | "all"
  },
  deepScale: {
    active: false,
    maxP: 12_000_000,
    animRaf: 0,
  },
  basics: {
    active: false,
    primeCount: 6,
    showComposites: true,
    showGuides: true,
    intro: null,
    animRaf: 0,
  },
  radians: {
    active: false,
    theta: 1.0,
    animRaf: 0,
  },
};

const PLAY_SPEEDS = [1, 2, 5, 12];
const MODULUS_PRESETS = [4, 6, 10, 12, 30, 44, 710];

// DOM refs
const $ = (id) => document.getElementById(id);
const canvasContainer = $("canvas-container");
const statusSub = $("status-sub");
const computeBadge = $("compute-badge");
const hoverPill = $("hover-pill");

// 2. Initialize Three.js WebGL Prime Scene
const scene = new PrimeScene(canvasContainer, dataset, {
  onHover(idx) {
    if (idx === -1) {
      hoverPill.classList.remove("visible");
      renderInspector(state.pinnedIndex);
      return;
    }
    const p = dataset.primes[idx];
    const gAfter = dataset.gapAfter[idx];
    hoverPill.innerHTML = `<strong>p<sub>${(idx + 1).toLocaleString()}</sub> = ${p.toLocaleString()}</strong> · gap +${gAfter} · mod 6 = ${p % 6} · mod 4 = ${p & 3}`;
    hoverPill.classList.add("visible");
    renderInspector(idx);
    sonifier.playPrime(p, gAfter, true);
  },
  onSelect(idx) {
    state.pinnedIndex = idx;
    renderInspector(idx);
    sonifier.playPrime(dataset.primes[idx], dataset.gapAfter[idx], false);
  },
});

// Helper: Ordinal suffix
function ordinal(n) {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n.toLocaleString() + (s[(v - 20) % 10] || s[v] || s[0]);
}

function getFamilyFlag(familyId) {
  const m = FAMILY_META.find((f) => f.id === familyId);
  return m ? m.flag : 0;
}

// 3. Build Controls UI
function buildControls() {
  computeBadge.textContent = `100k in ${dataset.elapsedMs.toFixed(0)}ms`;

  // Spiral Geometry cards
  const spiralGrid = $("spiral-grid");
  SPIRAL_MODES.forEach((mode, idx) => {
    const btn = document.createElement("button");
    btn.className = "spiral-card";
    btn.dataset.mode = mode.id;
    btn.innerHTML = `
      <span class="spiral-card-name">${idx + 1}. ${mode.short}</span>
      <span class="spiral-card-formula">${mode.formula}</span>
    `;
    btn.addEventListener("click", () => {
      if (state.radians.active) clearRadiansMode();
      if (state.basics.active) clearBasicsMode();
      if (state.deepScale.active) clearDeepScaleMode();
      state.spiralMode = mode.id;
      applyGeometry(true);
      syncUI();
    });
    spiralGrid.appendChild(btn);
  });

  // Elevation select
  const elevSelect = $("elevation-select");
  ELEVATION_MODES.forEach((m) => {
    const opt = document.createElement("option");
    opt.value = m.id;
    opt.textContent = m.name;
    elevSelect.appendChild(opt);
  });
  elevSelect.addEventListener("change", () => {
    const wasFlat = state.elevationMode === "flat";
    state.elevationMode = elevSelect.value;
    applyGeometry(true);
    if (wasFlat && state.elevationMode !== "flat") {
      setDragMode("orbit");
      scene.resetCamera(true);
    } else if (!wasFlat && state.elevationMode === "flat") {
      setDragMode("pan");
      scene.resetCamera(false);
    }
    syncUI();
  });

  // Elevation scale slider
  $("elevation-scale").addEventListener("input", (e) => {
    state.elevationScale = parseFloat(e.target.value);
    $("elevation-scale-val").textContent = `${state.elevationScale.toFixed(2)}×`;
    applyGeometry(false);
  });

  // Color select
  const colorSelect = $("color-select");
  COLOR_MODES.forEach((m) => {
    const opt = document.createElement("option");
    opt.value = m.id;
    opt.textContent = m.name;
    colorSelect.appendChild(opt);
  });
  colorSelect.addEventListener("change", () => {
    state.colorMode = colorSelect.value;
    applyVisuals();
    syncUI();
  });

  // Modulus preset chips
  const modPresets = $("modulus-presets");
  MODULUS_PRESETS.forEach((m) => {
    const chip = document.createElement("button");
    chip.className = "chip";
    chip.dataset.mod = String(m);
    chip.textContent = `m=${m}`;
    chip.addEventListener("click", () => {
      setModulus(m);
    });
    modPresets.appendChild(chip);
  });

  const applyCustomMod = () => {
    const v = parseInt($("modulus-custom").value, 10);
    if (!Number.isNaN(v) && v >= 2 && v <= 2000) {
      setModulus(v);
    }
  };
  $("modulus-apply").addEventListener("click", applyCustomMod);
  $("modulus-custom").addEventListener("keydown", (e) => {
    if (e.key === "Enter") applyCustomMod();
  });

  // Family highlight chips
  const famChips = $("family-chips");
  FAMILY_META.forEach((fam) => {
    if (fam.id === "all") return;
    const chip = document.createElement("button");
    chip.className = "chip";
    chip.dataset.family = fam.id;
    const cnt = dataset.familyCounts[fam.id] || 0;
    chip.innerHTML = `
      <span class="chip-dot" style="background:${fam.color}"></span>
      <span>${fam.label}</span>
      <span class="chip-count">${cnt.toLocaleString()}</span>
    `;
    chip.addEventListener("click", () => {
      state.familyId = state.familyId === fam.id ? "all" : fam.id;
      applyVisuals();
      syncUI();
    });
    famChips.appendChild(chip);
  });

  $("family-clear").addEventListener("click", () => {
    state.familyId = "all";
    applyVisuals();
    syncUI();
  });

  // Quadratic polynomial presets
  const polySelect = $("poly-select");
  POLYNOMIAL_PRESETS.forEach((p) => {
    const opt = document.createElement("option");
    opt.value = p.id;
    opt.textContent = p.label;
    polySelect.appendChild(opt);
  });
  polySelect.addEventListener("change", () => {
    const preset = POLYNOMIAL_PRESETS.find((p) => p.id === polySelect.value);
    if (!preset) return;
    state.polyId = preset.id;
    state.polyA = preset.a;
    state.polyB = preset.b;
    state.polyC = preset.c;
    $("poly-a").value = preset.a;
    $("poly-b").value = preset.b;
    $("poly-c").value = preset.c;
    applyVisuals();
    syncUI();
  });

  const onCustomPoly = () => {
    state.polyA = parseInt($("poly-a").value, 10) || 0;
    state.polyB = parseInt($("poly-b").value, 10) || 0;
    state.polyC = parseInt($("poly-c").value, 10) || 0;
    const match = POLYNOMIAL_PRESETS.find(
      (p) => p.a === state.polyA && p.b === state.polyB && p.c === state.polyC
    );
    state.polyId = match ? match.id : "custom";
    if (!match) {
      // Ensure custom option exists
      if (!polySelect.querySelector('option[value="custom"]')) {
        const opt = document.createElement("option");
        opt.value = "custom";
        opt.textContent = "Custom Quadratic";
        polySelect.appendChild(opt);
      }
      polySelect.value = "custom";
    } else {
      polySelect.value = match.id;
    }
    applyVisuals();
  };
  ["poly-a", "poly-b", "poly-c"].forEach((id) => {
    $(id).addEventListener("change", onCustomPoly);
  });

  // Visual tuning
  $("point-size").addEventListener("input", (e) => {
    state.pointSize = parseFloat(e.target.value);
    $("point-size-val").textContent = state.pointSize.toFixed(2);
    scene.setPointSize(state.pointSize);
  });

  $("btn-glow").addEventListener("click", () => {
    state.glowMode = !state.glowMode;
    scene.setGlowMode(state.glowMode);
    syncUI();
  });

  $("btn-guides").addEventListener("click", () => {
    state.guidesVisible = !state.guidesVisible;
    scene.setGuidesVisible(state.guidesVisible);
    syncUI();
  });

  $("btn-autorotate").addEventListener("click", () => {
    state.autoRotate = !state.autoRotate;
    scene.setAutoRotate(state.autoRotate);
    syncUI();
  });

  // Notable milestones in Inspector
  const recordPeak = dataset.recordGaps[dataset.recordGaps.length - 1];
  const milestones = [
    { label: "41 (Euler)", prime: 41 },
    { label: "7,919 (#1k)", prime: 7919 },
    { label: "65,537 (Fermat)", prime: 65537 },
    { label: "131,071 (Mersenne)", prime: 131071 },
    { label: `${recordPeak.prime.toLocaleString()} (Gap ${recordPeak.gap})`, prime: recordPeak.prime },
    { label: "524,287 (Mersenne)", prime: 524287 },
    { label: "1,299,709 (#100k)", prime: dataset.maxPrime },
  ];
  const mContainer = $("milestone-chips");
  milestones.forEach((ms) => {
    const chip = document.createElement("button");
    chip.className = "chip";
    chip.textContent = ms.label;
    chip.addEventListener("click", () => jumpToPrimeValue(ms.prime));
    mContainer.appendChild(chip);
  });

  // Concepts Guide tab
  const cList = $("concepts-list");
  CONCEPTS_GUIDE.forEach((c) => {
    const card = document.createElement("div");
    card.className = "concept-card";
    card.innerHTML = `
      <div class="concept-head">
        <span class="concept-title">${c.title}</span>
        <span class="concept-badge">${c.badge}</span>
      </div>
      <div class="concept-body">${c.body}</div>
      <div>
        <button class="btn btn-sm primary">Show in Spiral →</button>
      </div>
    `;
    card.querySelector("button").addEventListener("click", () => {
      launchExpedition(c.tourIndex);
    });
    cList.appendChild(card);
  });

  // Tabs
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      switchTab(btn.dataset.tab);
    });
  });

  // Prime Oracle / Predict Controls
  const wheelContainer = $("pred-wheel-chips");
  WHEEL_LEVELS.forEach((w) => {
    const chip = document.createElement("button");
    chip.className = "chip";
    chip.dataset.wheel = String(w.mod);
    chip.textContent = w.short;
    chip.title = `${w.label} — eliminates ${w.elimPct}% of integers`;
    chip.addEventListener("click", () => {
      state.predict.wheelMod = w.mod;
      updatePrediction();
    });
    wheelContainer.appendChild(chip);
  });

  $("btn-predict-mode").addEventListener("click", () => {
    if (state.predict.overlayVisible) {
      clearPredictOverlay();
      if (state.activeTab === "predict") switchTab("inspector");
      return;
    }
    if (state.activeExpedition !== -1 && !EXPEDITIONS[state.activeExpedition]?.predictMode) {
      closeExpedition();
    }
    openPredictLab(state.predict.anchorPrime, true);
  });

  $("insp-predict-btn").addEventListener("click", () => {
    const p = dataset.primes[state.pinnedIndex];
    openPredictLab(p, true);
  });

  $("pred-focus-btn").addEventListener("click", () => {
    state.predict.overlayVisible = true;
    updatePrediction();
    scene.flyToForecast();
  });

  $("pred-use-100k").addEventListener("click", () => {
    state.predict.anchorPrime = dataset.maxPrime;
    state.predict.revealed = false;
    state.predict.overlayVisible = true;
    updatePrediction();
    scene.flyToForecast();
  });

  $("pred-use-pinned").addEventListener("click", () => {
    state.predict.anchorPrime = dataset.primes[state.pinnedIndex];
    state.predict.revealed = false;
    state.predict.overlayVisible = true;
    updatePrediction();
    scene.flyToForecast();
  });

  $("pred-random").addEventListener("click", () => {
    const randIdx = 1200 + Math.floor(Math.random() * (dataset.count - 2500));
    state.predict.anchorPrime = dataset.primes[randIdx];
    state.predict.revealed = false;
    state.predict.overlayVisible = true;
    // Optionally hide primes after randIdx so you genuinely test the spiral without peeking!
    setVisibleCount(randIdx + 1);
    updatePrediction();
    scene.flyToForecast();
  });

  $("pred-overlay-toggle").addEventListener("click", () => {
    state.predict.overlayVisible = !state.predict.overlayVisible;
    updatePrediction();
  });

  $("pred-biases-toggle").addEventListener("click", () => {
    state.predict.useBiases = !state.predict.useBiases;
    updatePrediction();
  });

  $("pred-reveal-btn").addEventListener("click", () => {
    state.predict.revealed = !state.predict.revealed;
    state.predict.overlayVisible = true;
    if (state.predict.revealed && state.predict.prediction) {
      const nextIdx = dataset.indexOfPrime(state.predict.prediction.actualNext);
      if (nextIdx !== -1 && nextIdx >= state.visibleCount) {
        setVisibleCount(nextIdx + 1);
      }
      sonifier.playPrime(state.predict.prediction.actualNext, state.predict.prediction.actualGap, false);
    }
    updatePrediction();
  });

  $("pred-step-btn").addEventListener("click", () => {
    if (!state.predict.prediction) updatePrediction();
    const nextP = state.predict.prediction.actualNext;
    state.predict.anchorPrime = nextP;
    state.predict.revealed = false;
    state.predict.overlayVisible = true;
    const nextIdx = dataset.indexOfPrime(nextP);
    if (nextIdx !== -1 && nextIdx >= state.visibleCount) {
      setVisibleCount(nextIdx + 1);
    }
    updatePrediction();
    scene.flyToForecast();
  });

  // Topbar actions
  $("btn-toggle-left").addEventListener("click", () => {
    const el = $("sidebar-left");
    el.classList.toggle("collapsed");
    $("btn-toggle-left").classList.toggle("active", !el.classList.contains("collapsed"));
  });

  $("btn-toggle-right").addEventListener("click", () => {
    const el = $("sidebar-right");
    el.classList.toggle("collapsed");
    $("btn-toggle-right").classList.toggle("active", !el.classList.contains("collapsed"));
  });

  $("btn-drag-mode").addEventListener("click", () => {
    setDragMode(scene.interactionMode === "pan" ? "orbit" : "pan");
  });

  $("btn-cam-3d").addEventListener("click", () => {
    if (state.elevationMode === "flat") {
      state.elevationMode = "gap";
      applyGeometry(true);
      setDragMode("orbit");
      syncUI();
      scene.resetCamera(true);
    } else {
      setDragMode("orbit");
      scene.resetCamera(true);
    }
  });

  $("btn-reset-cam").addEventListener("click", () => {
    if (state.radians.active || state.basics.active) {
      flyToBasics(750);
    } else {
      scene.resetCamera(state.elevationMode !== "flat");
    }
  });

  $("btn-audio").addEventListener("click", () => {
    const next = !sonifier.enabled;
    sonifier.setEnabled(next);
    $("btn-audio").textContent = next ? "Audio On" : "Audio Off";
    $("btn-audio").classList.toggle("active", next);
    if (next) sonifier.playPrime(dataset.primes[state.pinnedIndex], 6, false);
  });

  $("btn-screenshot").addEventListener("click", () => {
    const dataUrl = scene.captureScreenshot();
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `prime-spiral-${state.spiralMode}-${state.visibleCount}.png`;
    a.click();
  });

  const toggleHud = () => document.body.classList.toggle("hud-hidden");
  $("btn-hide-hud").addEventListener("click", toggleHud);
  $("hud-restore-btn").addEventListener("click", toggleHud);

  // Search / Jump
  const runSearch = () => {
    const raw = $("prime-search").value.trim().replace(/,/g, "");
    if (!raw) return;
    if (raw.startsWith("#")) {
      const idx = parseInt(raw.slice(1), 10) - 1;
      if (!Number.isNaN(idx) && idx >= 0 && idx < dataset.count) {
        jumpToPrimeIndex(idx);
      }
    } else {
      const val = parseInt(raw, 10);
      if (!Number.isNaN(val)) {
        const idx = dataset.nearestPrimeIndex(val);
        jumpToPrimeIndex(idx);
      }
    }
  };
  $("prime-search-go").addEventListener("click", runSearch);
  $("prime-search").addEventListener("keydown", (e) => {
    if (e.key === "Enter") runSearch();
  });

  $("insp-fly-btn").addEventListener("click", () => {
    if (state.pinnedIndex >= 0) {
      if (state.pinnedIndex >= state.visibleCount) {
        setVisibleCount(Math.min(dataset.count, state.pinnedIndex + 500));
      }
      scene.flyToPrime(state.pinnedIndex, 22);
    }
  });

  // Build clickable 1..12 Expedition Chapter Strip
  const chContainer = $("exp-chapters");
  EXPEDITIONS.forEach((exp, idx) => {
    const pill = document.createElement("button");
    pill.className = "exp-pill";
    pill.dataset.expIdx = String(idx);
    pill.textContent = String(idx + 1);
    pill.title = exp.title;
    pill.addEventListener("click", () => {
      $("exp-next").classList.remove("exp-next-pulse");
      launchExpedition(idx);
    });
    chContainer.appendChild(pill);
  });

  // Expeditions
  $("btn-expeditions").addEventListener("click", () => {
    if (state.activeExpedition === -1) {
      launchExpedition(0);
    } else {
      closeExpedition();
    }
  });
  $("exp-prev").addEventListener("click", () => {
    $("exp-next").classList.remove("exp-next-pulse");
    const prev = (state.activeExpedition - 1 + EXPEDITIONS.length) % EXPEDITIONS.length;
    launchExpedition(prev);
  });
  $("exp-next").addEventListener("click", () => {
    $("exp-next").classList.remove("exp-next-pulse");
    const next = (state.activeExpedition + 1) % EXPEDITIONS.length;
    launchExpedition(next);
  });
  $("exp-close").addEventListener("click", closeExpedition);

  // Expedition 1: What Is a Radian? Controls
  document.querySelectorAll("#exp-radians-controls [data-rad]").forEach((btn) => {
    btn.addEventListener("click", () => {
      stopRadiansAnim();
      state.radians.theta = parseFloat(btn.dataset.rad);
      updateRadiansView();
    });
  });

  $("radians-slider").addEventListener("input", (e) => {
    stopRadiansAnim();
    state.radians.theta = parseFloat(e.target.value);
    updateRadiansView();
  });

  $("radians-animate-btn").addEventListener("click", () => {
    if (state.radians.animRaf) {
      stopRadiansAnim();
      return;
    }
    const TWO_PI = Math.PI * 2;
    if (state.radians.theta >= TWO_PI - 0.08 || Math.abs(state.radians.theta - 1.0) < 0.05) {
      state.radians.theta = 0.05;
      updateRadiansView();
    }
    $("radians-animate-btn").textContent = "❚❚ Pause";

    // Brief cinematic dwell pauses at 1 rad, π, and 6 rad so the key landmarks sink in
    const landmarks = [
      { val: 1.0, done: state.radians.theta > 1.02 },
      { val: Math.PI, done: state.radians.theta > Math.PI + 0.02 },
      { val: 6.0, done: state.radians.theta > 6.02 },
    ];
    let holdUntil = 0;
    let lastT = performance.now();

    const step = (now) => {
      const dt = Math.min(0.05, (now - lastT) / 1000);
      lastT = now;

      if (now < holdUntil) {
        state.radians.animRaf = requestAnimationFrame(step);
        return;
      }

      const prev = state.radians.theta;
      let next = Math.min(TWO_PI, prev + dt * 0.56);

      for (const lm of landmarks) {
        if (!lm.done && prev < lm.val && next >= lm.val) {
          lm.done = true;
          next = lm.val;
          holdUntil = now + 950;
          break;
        }
      }

      state.radians.theta = next;
      updateRadiansView();

      if (next >= TWO_PI) {
        stopRadiansAnim();
        return;
      }
      state.radians.animRaf = requestAnimationFrame(step);
    };
    state.radians.animRaf = requestAnimationFrame(step);
  });

  // Expedition 2: Spiral Basics & Polar Coordinate System Controls
  $("basics-1d-btn").addEventListener("click", () => {
    stopBasicsAnim();
    state.basics.intro = { phase: "axis", maxInt: 13 };
    state.basics.primeCount = 6;
    updateBasicsView(false);
  });

  $("basics-step-prev").addEventListener("click", () => {
    stopBasicsAnim();
    const intro = state.basics.intro;
    if (intro && intro.phase === "axis") {
      return;
    }
    if (intro && intro.phase === "sweep") {
      const nextDrop = Math.max(0, (intro.droppedCount || 0) - 1);
      if (nextDrop === 0) {
        state.basics.intro = { phase: "axis", maxInt: 13 };
        updateBasicsView(false);
      } else {
        state.basics.intro = { phase: "sweep", droppedCount: nextDrop, activeIdx: -1, sweepFrac: 1 };
        state.basics.primeCount = nextDrop;
        updateBasicsView(true);
      }
      return;
    }
    if (state.basics.primeCount === 6) {
      state.basics.intro = { phase: "sweep", droppedCount: 5, activeIdx: -1, sweepFrac: 1 };
      state.basics.primeCount = 5;
      updateBasicsView(true);
      return;
    }
    if (state.basics.primeCount > 1) {
      state.basics.primeCount -= 1;
      updateBasicsView(true);
    } else {
      state.basics.intro = { phase: "axis", maxInt: 13 };
      updateBasicsView(false);
    }
  });

  $("basics-step-next").addEventListener("click", () => {
    stopBasicsAnim();
    const intro = state.basics.intro;
    if (intro && intro.phase === "axis") {
      animateSingleBasicsSweep(0);
      return;
    }
    if (intro && intro.phase === "sweep") {
      const nextIdx = intro.activeIdx >= 0 ? intro.activeIdx : intro.droppedCount;
      if (nextIdx < 6) {
        animateSingleBasicsSweep(nextIdx);
        return;
      }
      state.basics.intro = null;
      state.basics.primeCount = 6;
      updateBasicsView(true);
      return;
    }
    if (state.basics.primeCount < 1000) {
      state.basics.primeCount += 1;
      updateBasicsView(true);
    }
  });

  document.querySelectorAll("#exp-basics-controls [data-basics-n]").forEach((btn) => {
    btn.addEventListener("click", () => {
      stopBasicsAnim();
      state.basics.intro = null;
      state.basics.primeCount = Number(btn.dataset.basicsN);
      updateBasicsView(true);
    });
  });

  $("basics-count-slider").addEventListener("input", (e) => {
    stopBasicsAnim();
    state.basics.intro = null;
    state.basics.primeCount = sliderToBasicsCount(Number(e.target.value));
    updateBasicsView(false);
  });

  $("basics-toggle-comp").addEventListener("click", () => {
    state.basics.showComposites = !state.basics.showComposites;
    updateBasicsView(false);
  });

  $("basics-toggle-guides").addEventListener("click", () => {
    state.basics.showGuides = !state.basics.showGuides;
    updateBasicsView(false);
  });

  $("basics-animate-btn").addEventListener("click", () => {
    if (state.basics.animRaf) {
      stopBasicsAnim();
      return;
    }
    const startFromBeginning =
      Boolean(state.basics.intro) ||
      state.basics.primeCount <= 6 ||
      state.basics.primeCount >= 495;
    if (startFromBeginning) {
      startBasicsChoreography({ continueTo500: true });
    } else {
      startBasicsGrowthTo500();
    }
  });

  // Expedition 4: Dark Voids X-Ray Controls
  document.querySelectorAll("#exp-void-controls [data-void-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.voids.preset = btn.dataset.voidPreset;
      updateVoidOverlay();
    });
  });

  $("void-scale-710").addEventListener("click", () => {
    state.voids.mode = "710";
    state.spiralMode = "polar";
    state.modulus = 710;
    state.visibleCount = dataset.count;
    applyGeometry(true);
    applyVisuals();
    setVisibleCount(dataset.count);
    scene.flyTo(new THREE.Vector3(-3, 52, 138), new THREE.Vector3(-3, 52, 0), 850);
    updateVoidOverlay();
    syncUI();
  });

  $("void-scale-44").addEventListener("click", () => {
    state.voids.mode = "44";
    state.spiralMode = "polarSqrt";
    state.modulus = 44;
    applyGeometry(true);
    applyVisuals();
    setVisibleCount(25_000);
    scene.flyTo(new THREE.Vector3(0, 0, 146), new THREE.Vector3(0, -4, 0), 850);
    updateVoidOverlay();
    syncUI();
  });

  // Expedition 5: Deep-Scale 40M Cosmic Zoom Controls
  document.querySelectorAll("#exp-deep-controls [data-deep-p]").forEach((btn) => {
    btn.addEventListener("click", () => {
      stopDeepScaleAnim();
      state.deepScale.maxP = Number(btn.dataset.deepP);
      updateDeepScale();
    });
  });

  $("deep-zoom-slider").addEventListener("input", (e) => {
    stopDeepScaleAnim();
    const logVal = parseFloat(e.target.value);
    state.deepScale.maxP = Math.round(Math.pow(10, logVal));
    updateDeepScale();
  });

  $("deep-animate-btn").addEventListener("click", () => {
    if (state.deepScale.animRaf) {
      stopDeepScaleAnim();
      return;
    }
    const minLog = 3.4; // ~2,500
    const maxLog = Math.log10(40_000_000); // ~7.602
    let curLog = Math.log10(Math.max(2500, state.deepScale.maxP));
    if (curLog >= maxLog - 0.05) curLog = minLog;

    $("deep-animate-btn").textContent = "❚❚ Pause Zoom";
    let lastT = performance.now();
    const step = (now) => {
      const dt = Math.min(0.05, (now - lastT) / 1000);
      lastT = now;
      curLog = Math.min(maxLog, curLog + dt * 0.34);
      state.deepScale.maxP = Math.round(Math.pow(10, curLog));
      updateDeepScale();
      if (curLog >= maxLog) {
        stopDeepScaleAnim();
        return;
      }
      state.deepScale.animRaf = requestAnimationFrame(step);
    };
    state.deepScale.animRaf = requestAnimationFrame(step);
  });

  // Expedition 10: Irrational π Drift interactive controls
  document.querySelectorAll("#exp-drift-controls [data-pi]").forEach((btn) => {
    btn.addEventListener("click", () => {
      stopDriftAnimation();
      state.drift.piApprox = btn.dataset.pi;
      if (state.drift.piApprox === "22/7") {
        state.modulus = 44;
      } else {
        state.modulus = 710;
      }
      applyGeometry(true);
      applyVisuals();
      updateDriftOverlay();
      syncUI();
    });
  });

  $("drift-horizon-slider").addEventListener("input", (e) => {
    stopDriftAnimation();
    state.drift.horizonM = parseFloat(e.target.value);
    if (state.drift.piApprox !== "true") {
      state.drift.piApprox = "true";
      state.modulus = 710;
      applyGeometry(true);
      applyVisuals();
    }
    updateDriftOverlay();
  });

  $("drift-cam-rim").addEventListener("click", () => {
    scene.flyTo(new THREE.Vector3(-4, 56, 132), new THREE.Vector3(-4, 56, 0), 850);
  });

  $("drift-cam-full").addEventListener("click", () => {
    scene.flyTo(new THREE.Vector3(0, 0, 272), new THREE.Vector3(0, -8, 0), 850);
  });

  $("drift-animate-btn").addEventListener("click", () => {
    if (state.drift.animRaf) {
      stopDriftAnimation();
      return;
    }
    if (state.drift.piApprox !== "true") {
      state.drift.piApprox = "true";
      state.modulus = 710;
      applyGeometry(true);
      applyVisuals();
    }
    if (state.drift.horizonM >= 29.5) {
      state.drift.horizonM = 1.3;
    }
    // Zoom smoothly to Full Disk so the pinwheel curl is visible in full 360°
    scene.flyTo(new THREE.Vector3(0, 0, 272), new THREE.Vector3(0, -8, 0), 900);
    $("drift-animate-btn").textContent = "❚❚ Stop Curl";
    let lastT = performance.now();
    const step = (now) => {
      const dt = Math.min(0.05, (now - lastT) / 1000);
      lastT = now;
      state.drift.horizonM = Math.min(30, state.drift.horizonM + dt * 5.2);
      updateDriftOverlay();
      if (state.drift.horizonM >= 30) {
        stopDriftAnimation();
        return;
      }
      state.drift.animRaf = requestAnimationFrame(step);
    };
    state.drift.animRaf = requestAnimationFrame(step);
  });

  // Growth Playback Bar
  $("range-slider").addEventListener("input", (e) => {
    if (state.radians.active) clearRadiansMode();
    if (state.basics.active) clearBasicsMode();
    if (state.deepScale.active) clearDeepScaleMode();
    setVisibleCount(parseInt(e.target.value, 10));
  });
  $("btn-range-full").addEventListener("click", () => {
    if (state.radians.active) clearRadiansMode();
    if (state.basics.active) clearBasicsMode();
    if (state.deepScale.active) clearDeepScaleMode();
    stopPlayback();
    setVisibleCount(dataset.count);
  });
  $("btn-play").addEventListener("click", () => {
    if (state.radians.active) clearRadiansMode();
    if (state.basics.active) clearBasicsMode();
    if (state.deepScale.active) clearDeepScaleMode();
    togglePlayback();
  });
  $("btn-speed").addEventListener("click", () => {
    state.playSpeedIdx = (state.playSpeedIdx + 1) % PLAY_SPEEDS.length;
    $("btn-speed").textContent = `${PLAY_SPEEDS[state.playSpeedIdx]}×`;
  });

  // Keyboard shortcuts
  window.addEventListener("keydown", (e) => {
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "SELECT")) return;
    if (e.key >= "1" && e.key <= "6") {
      const idx = parseInt(e.key, 10) - 1;
      if (SPIRAL_MODES[idx]) {
        if (state.radians.active) clearRadiansMode();
        if (state.basics.active) clearBasicsMode();
        if (state.deepScale.active) clearDeepScaleMode();
        state.spiralMode = SPIRAL_MODES[idx].id;
        applyGeometry(true);
        syncUI();
      }
    } else if (e.code === "Space") {
      e.preventDefault();
      if (state.radians.active) {
        $("radians-animate-btn").click();
      } else if (state.basics.active) {
        $("basics-animate-btn").click();
      } else {
        togglePlayback();
      }
    } else if (e.key === "p" || e.key === "P") {
      setDragMode(scene.interactionMode === "pan" ? "orbit" : "pan");
    } else if (e.key === "w" || e.key === "W") {
      scene.panByScreenDelta(0, -65);
    } else if (e.key === "s" || e.key === "S") {
      scene.panByScreenDelta(0, 65);
    } else if (e.key === "a" || e.key === "A") {
      scene.panByScreenDelta(-65, 0);
    } else if (e.key === "d" || e.key === "D") {
      scene.panByScreenDelta(65, 0);
    } else if (e.key === "r" || e.key === "R") {
      if (state.radians.active || state.basics.active) {
        flyToBasics(750);
      } else {
        scene.resetCamera(state.elevationMode !== "flat");
      }
    } else if (e.key === "h" || e.key === "H") {
      toggleHud();
    } else if (e.key === "Escape") {
      if (state.predict.overlayVisible) {
        clearPredictOverlay();
      } else if (state.activeExpedition !== -1) {
        closeExpedition();
      }
    } else if (e.key === "ArrowRight" && state.activeExpedition !== -1) {
      launchExpedition((state.activeExpedition + 1) % EXPEDITIONS.length);
    } else if (e.key === "ArrowLeft" && state.activeExpedition !== -1) {
      launchExpedition((state.activeExpedition - 1 + EXPEDITIONS.length) % EXPEDITIONS.length);
    }
  });

  // Re-center framed coordinate views cleanly when window resizes
  let resizeFitTimer = 0;
  window.addEventListener("resize", () => {
    if (!state.radians.active && !state.basics.active) return;
    clearTimeout(resizeFitTimer);
    resizeFitTimer = setTimeout(() => {
      if (state.radians.active || state.basics.active) {
        flyToBasics(300);
      }
    }, 80);
  });
}

function setDragMode(mode) {
  scene.setInteractionMode(mode);
  const btn = $("btn-drag-mode");
  if (btn) {
    btn.textContent = mode === "pan" ? "Drag: Pan" : "Drag: Orbit";
    btn.classList.toggle("active", mode === "pan");
  }
}

function setModulus(m) {
  state.modulus = Math.max(2, Math.min(2000, m | 0));
  $("modulus-custom").value = state.modulus;
  if (state.elevationMode === "mod") {
    applyGeometry(true);
  }
  applyVisuals();
  syncUI();
}

function applyGeometry(animate = true) {
  if (state.deepScale.active && state.spiralMode !== "polar") {
    clearDeepScaleMode();
  }
  scene.setGeometryLayout(
    {
      spiralMode: state.spiralMode,
      elevationMode: state.elevationMode,
      elevationScale: state.elevationScale,
      modulus: state.modulus,
      piApprox: state.drift.active ? state.drift.piApprox : "true",
    },
    animate
  );
}

function applyVisuals() {
  const hasPoly = state.polyA !== 0 || state.polyB !== 0 || state.polyC !== 0;
  let polyRes = null;
  if (hasPoly) {
    polyRes = dataset.evaluatePolynomial(
      state.polyA,
      state.polyB,
      state.polyC,
      dataset.count
    );
  }

  const res = scene.setVisualStyle({
    colorMode: state.colorMode,
    modulus: state.modulus,
    familyFlag: getFamilyFlag(state.familyId),
    polyPoints: polyRes ? polyRes.points : [],
  });

  $("modulus-phi-val").textContent = `φ(${state.modulus}) = ${res.coprimeCount}`;

  const polyStatsEl = $("poly-stats");
  if (polyRes && polyRes.totalTested > 0) {
    polyStatsEl.style.display = "block";
    const pct = (polyRes.hitRate * 100).toFixed(1);
    polyStatsEl.innerHTML =
      `Matches: <strong>${polyRes.primeCount.toLocaleString()}</strong> / ${polyRes.totalTested.toLocaleString()} (${pct}% prime)<br>` +
      `Longest consecutive prime streak: <strong>${polyRes.longestStreak}</strong>`;
  } else {
    polyStatsEl.style.display = "none";
  }

  renderColorLegend();
}

function renderColorLegend() {
  const el = $("color-legend");
  if (state.colorMode === "gaussian") {
    el.innerHTML = `
      <span class="legend-item"><span class="chip-dot" style="background:#fbbf24"></span>1 mod 4 (a²+b²)</span>
      <span class="legend-item"><span class="chip-dot" style="background:#22d3ee"></span>3 mod 4 (Inert)</span>
    `;
  } else if (state.colorMode === "gap") {
    el.innerHTML = `
      <span class="legend-item"><span class="chip-dot" style="background:#386bf5"></span>Gap 2</span>
      <span class="legend-item"><span class="chip-dot" style="background:#14c7e0"></span>Gap 6</span>
      <span class="legend-item"><span class="chip-dot" style="background:#facc15"></span>Gap 30</span>
      <span class="legend-item"><span class="chip-dot" style="background:#ff2e7a"></span>Gap 114</span>
    `;
  } else if (state.colorMode === "lastDigit") {
    el.innerHTML = `
      <span class="legend-item"><span class="chip-dot" style="background:#29dbfa"></span>…1</span>
      <span class="legend-item"><span class="chip-dot" style="background:#fcbd2e"></span>…3</span>
      <span class="legend-item"><span class="chip-dot" style="background:#fa5794"></span>…7</span>
      <span class="legend-item"><span class="chip-dot" style="background:#a675ff"></span>…9</span>
    `;
  } else if (state.colorMode === "modulus" && state.modulus === 6) {
    el.innerHTML = `
      <span class="legend-item"><span class="chip-dot" style="background:#2ed9fa"></span>6k + 1</span>
      <span class="legend-item"><span class="chip-dot" style="background:#fa5c8f"></span>6k − 1</span>
    `;
  } else if (state.colorMode === "modulus" && state.modulus === 4) {
    el.innerHTML = `
      <span class="legend-item"><span class="chip-dot" style="background:#fcbf2e"></span>4k + 1</span>
      <span class="legend-item"><span class="chip-dot" style="background:#24d6f5"></span>4k + 3</span>
    `;
  } else if (state.colorMode === "family") {
    el.innerHTML = `
      <span class="legend-item"><span class="chip-dot" style="background:#ffeb38"></span>Mersenne</span>
      <span class="legend-item"><span class="chip-dot" style="background:#33f599"></span>Fermat</span>
      <span class="legend-item"><span class="chip-dot" style="background:#ff3d3d"></span>Max Gap</span>
      <span class="legend-item"><span class="chip-dot" style="background:#ff4d85"></span>Quad</span>
      <span class="legend-item"><span class="chip-dot" style="background:#1febfa"></span>Euler</span>
    `;
  } else {
    el.innerHTML = "";
  }
}

function syncUI() {
  // Spiral cards
  document.querySelectorAll(".spiral-card").forEach((el) => {
    el.classList.toggle("active", el.dataset.mode === state.spiralMode);
  });
  const sm = SPIRAL_MODES.find((m) => m.id === state.spiralMode);
  $("spiral-desc").textContent = sm ? sm.description : "";

  // Elevation
  $("elevation-select").value = state.elevationMode;
  const em = ELEVATION_MODES.find((m) => m.id === state.elevationMode);
  $("elevation-desc").textContent = em ? em.desc : "";
  $("elevation-scale-wrap").style.display = state.elevationMode === "flat" ? "none" : "flex";
  $("elevation-scale").value = state.elevationScale;
  $("elevation-scale-val").textContent = `${state.elevationScale.toFixed(2)}×`;

  // Color & Modulus
  $("color-select").value = state.colorMode;
  const showMod = state.colorMode === "modulus" || state.elevationMode === "mod";
  $("modulus-controls").style.display = showMod ? "flex" : "none";
  $("modulus-custom").value = state.modulus;
  document.querySelectorAll("#modulus-presets .chip").forEach((el) => {
    el.classList.toggle("active", Number(el.dataset.mod) === state.modulus);
  });

  // Family chips
  document.querySelectorAll("#family-chips .chip").forEach((el) => {
    el.classList.toggle("active", el.dataset.family === state.familyId);
  });
  const fm = FAMILY_META.find((f) => f.id === state.familyId);
  $("family-desc").textContent = fm ? fm.desc : "";

  // Poly select
  if (state.polyId !== "custom") {
    $("poly-select").value = state.polyId;
  }
  $("poly-a").value = state.polyA;
  $("poly-b").value = state.polyB;
  $("poly-c").value = state.polyC;

  // Optics
  $("point-size").value = state.pointSize;
  $("point-size-val").textContent = state.pointSize.toFixed(2);
  $("btn-glow").classList.toggle("active", state.glowMode);
  $("btn-guides").classList.toggle("active", state.guidesVisible);
  $("btn-autorotate").classList.toggle("active", state.autoRotate);

  // Range labels
  updateRangeLabels();
}

function updateRangeLabels() {
  const n = state.visibleCount;
  const maxP = dataset.primes[n - 1];
  $("range-slider").value = n;
  $("range-count-label").textContent = `${n.toLocaleString()} primes`;
  $("range-maxp-label").textContent = `max p = ${maxP.toLocaleString()}`;
  if (!state.radians.active && !state.basics.active && !state.deepScale.active) {
    statusSub.textContent = `${n.toLocaleString()} / 100,000 primes · p ≤ ${maxP.toLocaleString()}`;
  }
}

let analyticsTimer = 0;
function setVisibleCount(n) {
  state.visibleCount = Math.max(100, Math.min(dataset.count, Math.round(n)));
  scene.setVisibleCount(state.visibleCount);
  updateRangeLabels();
  if (state.activeTab === "analytics") {
    const now = performance.now();
    if (now - analyticsTimer > 120) {
      analyticsTimer = now;
      renderAnalytics();
    }
  }
}

// 4. Prime Inspector Rendering
function renderInspector(idx) {
  if (idx < 0 || idx >= dataset.count) return;
  const p = dataset.primes[idx];
  const gBefore = dataset.gapBefore[idx];
  const gAfter = dataset.gapAfter[idx];
  const li = dataset.liValues[idx];
  const xOverLn = p > 2 ? p / Math.log(p) : 1;
  const twoSq = twoSquareDecomposition(p);
  const badges = getPrimeBadges(dataset, idx);

  $("insp-prime").textContent = p.toLocaleString();
  $("insp-ordinal").textContent = `${ordinal(idx + 1)} prime · π(${p.toLocaleString()}) = ${(idx + 1).toLocaleString()}`;

  const bEl = $("insp-badges");
  if (badges.length === 0) {
    bEl.innerHTML = `<span class="badge" style="color:#94a3b8;border-color:rgba(148,163,184,0.35);">Standard Prime</span>`;
  } else {
    bEl.innerHTML = badges
      .map(
        (b) =>
          `<span class="badge" style="color:${b.color};border-color:${b.color}66;">${b.label}</span>`
      )
      .join("");
  }

  // Neighbor ribbon
  const prevP = idx > 0 ? dataset.primes[idx - 1] : null;
  const nextP = idx < dataset.count - 1 ? dataset.primes[idx + 1] : null;
  const nEl = $("insp-neighbors");
  nEl.innerHTML = `
    <span class="neighbor-node" id="nav-prev">${prevP ? prevP.toLocaleString() : "—"}</span>
    <span class="neighbor-gap">${prevP ? `+${gBefore}` : ""}</span>
    <span class="neighbor-node current">${p.toLocaleString()}</span>
    <span class="neighbor-gap">+${gAfter}</span>
    <span class="neighbor-node" id="nav-next">${nextP ? nextP.toLocaleString() : (p + gAfter).toLocaleString()}</span>
  `;
  if (prevP) {
    $("nav-prev").addEventListener("click", () => jumpToPrimeIndex(idx - 1));
  }
  if (nextP) {
    $("nav-next").addEventListener("click", () => jumpToPrimeIndex(idx + 1));
  }

  // Rich mathematical properties grid
  const mod4Text = p === 2 ? "2 (even)" : `${p & 3} mod 4`;
  const mod6Text = p <= 3 ? `${p}` : p % 6 === 1 ? "6k + 1" : "6k − 1";
  const twoSqText = twoSq
    ? `${twoSq[0]}² + ${twoSq[1]}²`
    : "Inert in ℤ[i]";
  const liDelta = li - (idx + 1);

  $("insp-kv").innerHTML = `
    <div class="kv-card">
      <div class="kv-label">Fermat Two-Squares</div>
      <div class="kv-val ${twoSq ? "gold" : "cyan"}">${twoSqText}</div>
    </div>
    <div class="kv-card">
      <div class="kv-label">Residues (mod 4 / 6)</div>
      <div class="kv-val">${mod4Text} · ${mod6Text}</div>
    </div>
    <div class="kv-card">
      <div class="kv-label">Gap Before / After</div>
      <div class="kv-val">${gBefore} / ${gAfter}</div>
    </div>
    <div class="kv-card">
      <div class="kv-label">Local Avg Gap ln(p)</div>
      <div class="kv-val">${Math.log(p).toFixed(2)}</div>
    </div>
    <div class="kv-card">
      <div class="kv-label">Li(p) Estimate</div>
      <div class="kv-val">${li.toFixed(1)} (${liDelta >= 0 ? "+" : ""}${liDelta.toFixed(1)})</div>
    </div>
    <div class="kv-card">
      <div class="kv-label">p / ln(p) Estimate</div>
      <div class="kv-val">${xOverLn.toFixed(1)}</div>
    </div>
  `;
}

function jumpToPrimeIndex(idx) {
  if (idx < 0 || idx >= dataset.count) return;
  if (idx >= state.visibleCount) {
    setVisibleCount(Math.min(dataset.count, idx + 500));
  }
  state.pinnedIndex = idx;
  scene.setSelectedIndex(idx);
  scene.flyToPrime(idx, 20);
  renderInspector(idx);
  sonifier.playPrime(dataset.primes[idx], dataset.gapAfter[idx], false);
}

function jumpToPrimeValue(val) {
  const idx = dataset.nearestPrimeIndex(val);
  jumpToPrimeIndex(idx);
}

// 5. Analytics Tab Rendering
function renderAnalytics() {
  const n = state.visibleCount;
  const maxP = dataset.primes[n - 1];
  const avgGap = (maxP - 2) / Math.max(1, n - 1);
  const density = (n / maxP) * 100;
  const cheb = dataset.chebyshevDiff[n - 1];

  // Max gap within visible range
  let localMaxGap = 0;
  let localMaxGapPrime = 2;
  for (let i = 0; i < n; i++) {
    if (dataset.gapAfter[i] > localMaxGap) {
      localMaxGap = dataset.gapAfter[i];
      localMaxGapPrime = dataset.primes[i];
    }
  }

  $("analytics-kpis").innerHTML = `
    <div class="kv-card">
      <div class="kv-label">Prime Density</div>
      <div class="kv-val cyan">${density.toFixed(2)}%</div>
    </div>
    <div class="kv-card">
      <div class="kv-label">Mean Prime Gap</div>
      <div class="kv-val">${avgGap.toFixed(2)} (ln p ≈ ${Math.log(maxP).toFixed(1)})</div>
    </div>
    <div class="kv-card">
      <div class="kv-label">Max Prime Desert</div>
      <div class="kv-val gold">${localMaxGap} after ${localMaxGapPrime.toLocaleString()}</div>
    </div>
    <div class="kv-card">
      <div class="kv-label">Chebyshev 3−1 Lead</div>
      <div class="kv-val ${cheb >= 0 ? "cyan" : "gold"}">${cheb >= 0 ? "+" : ""}${cheb}</div>
    </div>
  `;

  renderGapChart($("chart-gaps"), dataset, n);
  renderChebyshevChart($("chart-chebyshev"), dataset, n);
  renderPntChart($("chart-pnt"), dataset, n);
  renderLastDigitMatrix($("chart-lastdigit"), dataset, n);
}

// 6. Curated Mathematical Expeditions
function launchExpedition(index) {
  stopPlayback();
  state.activeExpedition = index;
  const exp = EXPEDITIONS[index];
  const c = exp.config;

  state.spiralMode = c.spiralMode;
  state.elevationMode = c.elevationMode;
  state.elevationScale = c.elevationScale;
  state.colorMode = c.colorMode;
  state.modulus = c.modulus;
  state.familyId = c.familyId;
  state.polyId = c.polyId;

  const preset = POLYNOMIAL_PRESETS.find((p) => p.id === c.polyId) || POLYNOMIAL_PRESETS[0];
  state.polyA = preset.a;
  state.polyB = preset.b;
  state.polyC = preset.c;

  state.pointSize = c.pointSize;
  state.glowMode = c.glowMode;
  state.autoRotate = c.autoRotate;

  scene.setPointSize(state.pointSize);
  scene.setGlowMode(state.glowMode);
  scene.setAutoRotate(state.autoRotate);
  setDragMode(state.elevationMode === "flat" ? "pan" : "orbit");

  applyGeometry(true);
  applyVisuals();
  setVisibleCount(c.visibleCount);

  scene.flyTo(
    new THREE.Vector3(...c.cameraPos),
    new THREE.Vector3(...c.cameraTarget),
    1050
  );

  $("exp-title").textContent = exp.title;
  $("exp-tag").textContent = exp.tag;
  $("exp-body").textContent = exp.summary;
  $("exp-counter").textContent = `${index + 1} / ${EXPEDITIONS.length}`;
  $("expedition-card").classList.add("visible");
  $("btn-expeditions").classList.add("active");

  document.querySelectorAll("#exp-chapters .exp-pill").forEach((pill) => {
    pill.classList.toggle("active", Number(pill.dataset.expIdx) === index);
  });

  if (exp.predictMode) {
    openPredictLab(dataset.maxPrime, true);
  } else if (state.predict.overlayVisible) {
    clearPredictOverlay();
  }

  if (exp.voidMode) {
    state.voids.active = true;
    state.voids.mode = "710";
    state.voids.preset = "none";
    $("exp-void-controls").style.display = "flex";
    updateVoidOverlay();
  } else if (state.voids.active) {
    clearVoidMode();
  }

  if (exp.driftMode) {
    state.drift.active = true;
    state.drift.piApprox = "true";
    state.drift.horizonM = 1.3;
    $("exp-drift-controls").style.display = "flex";
    updateDriftOverlay();
  } else if (state.drift.active) {
    clearDriftMode(false);
  }

  if (exp.deepScaleMode) {
    state.deepScale.active = true;
    state.deepScale.maxP = 18_000_000; // Land immediately on dramatic 18M curving pinwheel!
    $("exp-deep-controls").style.display = "flex";
    updateDeepScale();
  } else if (state.deepScale.active) {
    clearDeepScaleMode();
  }

  if (!exp.radiansMode && state.radians.active) {
    clearRadiansMode();
  }
  if (!exp.basicsMode && state.basics.active) {
    clearBasicsMode();
  }

  if (exp.radiansMode) {
    state.radians.active = true;
    state.radians.theta = 1.0;
    $("exp-radians-controls").style.display = "flex";
    syncUI();
    updateRadiansView();
    requestAnimationFrame(() => flyToBasics(850));
    return;
  }

  if (exp.basicsMode) {
    state.basics.active = true;
    state.basics.primeCount = 6;
    state.basics.showComposites = true;
    state.basics.showGuides = true;
    state.basics.intro = { phase: "axis", maxInt: 1 };
    $("exp-basics-controls").style.display = "flex";
    syncUI();
    updateBasicsView(false, false);
    requestAnimationFrame(() => {
      flyToBasics(850);
      startBasicsChoreography({ continueTo500: false });
    });
    return;
  }

  syncUI();
}

function stopRadiansAnim() {
  if (state.radians.animRaf) {
    cancelAnimationFrame(state.radians.animRaf);
    state.radians.animRaf = 0;
  }
  const btn = $("radians-animate-btn");
  if (btn) btn.textContent = "▶ Wrap Around Circle";
}

function updateRadiansView() {
  const { active, theta } = state.radians;
  scene.setRadiansMode({ active, theta });

  const TWO_PI = Math.PI * 2;
  const deg = ((theta * 180) / Math.PI).toFixed(1);
  $("radians-slider").value = theta.toFixed(2);
  $("radians-angle-label").textContent =
    Math.abs(theta - Math.PI) < 0.015
      ? `π ≈ 3.14 rad (180.0°)`
      : Math.abs(theta - TWO_PI) < 0.02
        ? `2π ≈ 6.28 rad (360.0°)`
        : `${theta.toFixed(2)} rad (${deg}°)`;
  $("radians-arc-label").textContent = `Arc = ${theta.toFixed(2)}·r`;

  document.querySelectorAll("#exp-radians-controls [data-rad]").forEach((btn) => {
    const target = parseFloat(btn.dataset.rad);
    const on = Math.abs(target - theta) < 0.04;
    btn.classList.toggle("active", on);
    btn.classList.toggle("primary", on);
  });

  const statusEl = $("radians-status-line");
  if (theta < 0.85) {
    statusEl.textContent = `${theta.toFixed(2)} rad (${deg}°) — arc length is ${(theta * 100).toFixed(0)}% of one radius (r)`;
  } else if (theta <= 1.15) {
    statusEl.textContent = `1 radian ≈ 57.3° — the exact angle where arc length along the rim equals 1 radius (r)`;
  } else if (Math.abs(theta - 2.0) < 0.12) {
    statusEl.textContent = `2 rad ≈ 114.6° — two radius-lengths along the rim (where the first prime p = 2 lands next!)`;
  } else if (Math.abs(theta - 3.0) < 0.09) {
    statusEl.textContent = `3 rad ≈ 171.9° — three radius-lengths, just 0.14 rad (8.1°) shy of a half-circle`;
  } else if (Math.abs(theta - Math.PI) < 0.08) {
    statusEl.textContent = `π ≈ 3.1416 rad = 180° — it takes π radius-lengths to wrap halfway around ANY circle`;
  } else if (theta >= 5.85 && theta < TWO_PI - 0.05) {
    statusEl.textContent = `6 rad ≈ 343.8° — leaves a 0.283 rad (16.2°) gap that twists integer steps into spiral arms!`;
  } else if (theta >= TWO_PI - 0.05) {
    statusEl.textContent = `2π ≈ 6.283 rad = 360° — one full circle! Click Next → to plot primes at (r = p, θ = p rad)`;
  } else {
    statusEl.textContent = `${theta.toFixed(2)} rad (${deg}°) — ${theta.toFixed(2)} radius-lengths wrapped counterclockwise from 0 rad (+X)`;
  }

  statusSub.textContent = `What Is a Radian? · θ = ${theta.toFixed(2)} rad (${deg}°) · Arc Length = ${theta.toFixed(2)}·r`;
}

function clearRadiansMode() {
  stopRadiansAnim();
  state.radians.active = false;
  $("exp-radians-controls").style.display = "none";
  scene.setRadiansMode({ active: false });
  updateRangeLabels();
}

function flyToBasics(durationMs = 800) {
  const canvasRect = canvasContainer.getBoundingClientRect();
  const W = Math.max(1, canvasRect.width);
  const H = Math.max(1, canvasRect.height);

  const topBar = document.querySelector(".top-bar");
  const expCard = $("expedition-card");
  const leftSb = $("sidebar-left");
  const rightSb = $("sidebar-right");

  const topPx = (topBar ? topBar.getBoundingClientRect().bottom : 56) + 10;
  const bottomPx =
    expCard && expCard.classList.contains("visible")
      ? expCard.getBoundingClientRect().top - 10
      : H - 72;
  const leftPx =
    leftSb && !leftSb.classList.contains("collapsed")
      ? leftSb.getBoundingClientRect().right + 12
      : 16;
  const rightPx =
    rightSb && !rightSb.classList.contains("collapsed")
      ? rightSb.getBoundingClientRect().left - 12
      : W - 16;

  const availW = Math.max(220, rightPx - leftPx);
  const availH = Math.max(180, bottomPx - topPx);
  const cxPx = (leftPx + rightPx) * 0.5;
  const cyPx = (topPx + bottomPx) * 0.5;

  const ndcX = (cxPx / W) * 2 - 1;
  const ndcY = 1 - (cyPx / H) * 2;

  const tanHalfFov = Math.tan(((scene.camera.fov * Math.PI) / 180) * 0.5);
  const R_FIT_H = 100; // Disk (80) + top/bottom radian labels
  const R_FIT_W = 114; // Disk (80) + wider left/right radian labels ("0 rad (0°)", "3 rad (172°)")

  const fracH = (availH * 0.92) / H;
  const fracW = (availW * 0.92) / W;

  const zForH = R_FIT_H / (tanHalfFov * Math.max(0.18, fracH));
  const zForW = R_FIT_W / (tanHalfFov * (W / H) * Math.max(0.18, fracW));
  const Z = Math.max(210, Math.min(680, Math.max(zForH, zForW)));

  const worldHalfH = Z * tanHalfFov;
  const worldHalfW = worldHalfH * (W / H);
  const targetX = -ndcX * worldHalfW;
  const targetY = -ndcY * worldHalfH;

  scene.flyTo(
    new THREE.Vector3(targetX, targetY, Z),
    new THREE.Vector3(targetX, targetY, 0),
    durationMs
  );
}

function sliderToBasicsCount(v) {
  if (v <= 350) {
    return Math.max(1, Math.min(30, Math.round(1 + (v / 350) * 29)));
  }
  return Math.max(30, Math.min(1000, Math.round(30 * Math.pow(1000 / 30, (v - 350) / 650))));
}

function basicsCountToSlider(n) {
  if (n <= 30) {
    return Math.round(((n - 1) / 29) * 350);
  }
  return Math.round(350 + (Math.log(n / 30) / Math.log(1000 / 30)) * 650);
}

function stopBasicsAnim() {
  if (state.basics.animRaf) {
    cancelAnimationFrame(state.basics.animRaf);
    state.basics.animRaf = 0;
  }
  const btn = $("basics-animate-btn");
  if (btn) btn.textContent = "▶ Watch Spiral Form";
}

function easeInOutQuad(t) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function animateSingleBasicsSweep(targetIdx) {
  stopBasicsAnim();
  const duration = 900 + targetIdx * 170;
  const startT = performance.now();
  $("basics-animate-btn").textContent = "❚❚ Pause";

  const step = (now) => {
    const raw = Math.min(1, (now - startT) / duration);
    const frac = easeInOutQuad(raw);
    state.basics.intro = {
      phase: "sweep",
      droppedCount: targetIdx,
      activeIdx: targetIdx,
      sweepFrac: frac,
    };
    state.basics.primeCount = targetIdx + 1;
    updateBasicsView(false, false);

    if (raw >= 1) {
      if (targetIdx === 5) {
        state.basics.intro = null;
        state.basics.primeCount = 6;
      } else {
        state.basics.intro = {
          phase: "sweep",
          droppedCount: targetIdx + 1,
          activeIdx: -1,
          sweepFrac: 1,
        };
        state.basics.primeCount = targetIdx + 1;
      }
      stopBasicsAnim();
      updateBasicsView(true, true);
      return;
    }
    state.basics.animRaf = requestAnimationFrame(step);
  };
  state.basics.animRaf = requestAnimationFrame(step);
}

function startBasicsGrowthTo500() {
  stopBasicsAnim();
  const targetCount = 500;
  state.basics.intro = null;
  $("basics-animate-btn").textContent = "❚❚ Pause";
  let floatCount = state.basics.primeCount;
  let lastShown = state.basics.primeCount;
  let lastT = performance.now();

  const step = (now) => {
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;

    let rate;
    if (floatCount < 12) {
      rate = 0.95; // ~1.05s per prime for 17..37
    } else if (floatCount < 25) {
      const t = (floatCount - 12) / 13;
      rate = 1.8 + t * 3.0;
    } else if (floatCount < 70) {
      const t = (floatCount - 25) / 45;
      rate = 5.5 + t * 14.5;
    } else {
      rate = Math.max(22, floatCount * 0.62);
    }

    floatCount = Math.min(targetCount, floatCount + rate * dt);
    const nextN = Math.max(1, Math.floor(floatCount));
    if (nextN !== lastShown) {
      lastShown = nextN;
      state.basics.primeCount = nextN;
      updateBasicsView(nextN <= 20, nextN <= 20);
    }
    if (floatCount >= targetCount) {
      state.basics.primeCount = targetCount;
      updateBasicsView(false, false);
      stopBasicsAnim();
      return;
    }
    state.basics.animRaf = requestAnimationFrame(step);
  };
  state.basics.animRaf = requestAnimationFrame(step);
}

function startBasicsChoreography({ continueTo500 = false } = {}) {
  stopBasicsAnim();
  $("basics-animate-btn").textContent = "❚❚ Pause";

  // Stage 1: Build integers 1..13 along the 1D +X axis (~175ms each + 700ms pause)
  // Stage 2: Sweep & drop primes 2, 3, 5, 7, 11, 13 one by one around the circle
  const AXIS_STEP_MS = 175;
  const AXIS_BUILD_END = 13 * AXIS_STEP_MS;
  const AXIS_HOLD_END = AXIS_BUILD_END + 750;
  const SWEEP_DURS = [950, 1100, 1300, 1480, 1680, 1850];
  const LAND_PAUSE_MS = 380;

  const sweepWindows = [];
  let cursor = AXIS_HOLD_END;
  for (let i = 0; i < 6; i++) {
    sweepWindows.push({
      idx: i,
      start: cursor,
      end: cursor + SWEEP_DURS[i],
      pauseEnd: cursor + SWEEP_DURS[i] + LAND_PAUSE_MS,
    });
    cursor += SWEEP_DURS[i] + LAND_PAUSE_MS;
  }

  let lastAxisInt = 0;
  let lastDroppedSound = -1;
  const startT = performance.now();

  const step = (now) => {
    const elapsed = now - startT;

    if (elapsed < AXIS_HOLD_END) {
      const maxInt = Math.max(1, Math.min(13, 1 + Math.floor(elapsed / AXIS_STEP_MS)));
      if (maxInt !== lastAxisInt) {
        lastAxisInt = maxInt;
        state.basics.intro = { phase: "axis", maxInt };
        updateBasicsView(false, false);
      }
      state.basics.animRaf = requestAnimationFrame(step);
      return;
    }

    for (const w of sweepWindows) {
      if (elapsed < w.end) {
        const frac = easeInOutQuad((elapsed - w.start) / (w.end - w.start));
        state.basics.intro = {
          phase: "sweep",
          droppedCount: w.idx,
          activeIdx: w.idx,
          sweepFrac: frac,
        };
        state.basics.primeCount = w.idx + 1;
        updateBasicsView(false, false);
        state.basics.animRaf = requestAnimationFrame(step);
        return;
      }
      if (elapsed < w.pauseEnd) {
        const newlyLanded = lastDroppedSound < w.idx;
        if (newlyLanded) lastDroppedSound = w.idx;
        state.basics.intro = {
          phase: "sweep",
          droppedCount: w.idx + 1,
          activeIdx: -1,
          sweepFrac: 1,
        };
        state.basics.primeCount = w.idx + 1;
        updateBasicsView(newlyLanded, newlyLanded);
        state.basics.animRaf = requestAnimationFrame(step);
        return;
      }
    }

    // All 6 primes dropped! Settle onto First 6 or continue growing to 500
    state.basics.intro = null;
    state.basics.primeCount = 6;
    updateBasicsView(true, false);
    if (continueTo500) {
      startBasicsGrowthTo500();
    } else {
      stopBasicsAnim();
    }
  };

  state.basics.animRaf = requestAnimationFrame(step);
}

function updateBasicsView(inspectLatest = false, playAudio = true) {
  const { active, primeCount, showComposites, showGuides, intro } = state.basics;
  scene.setBasicsMode({ active, primeCount, showComposites, showGuides, intro });

  const isAxis = Boolean(intro && intro.phase === "axis");
  const isSweep = Boolean(intro && intro.phase === "sweep");
  const idx = Math.max(0, primeCount - 1);
  const p = dataset.primes[idx];
  const turns = (p / (Math.PI * 2)).toFixed(2);
  const deg = (((p % (Math.PI * 2)) * 180) / Math.PI).toFixed(1);
  const pct = ((primeCount / p) * 100).toFixed(1);

  $("basics-1d-btn").classList.toggle("active", isAxis);
  $("basics-1d-btn").classList.toggle("primary", isAxis);

  $("basics-toggle-comp").classList.toggle("active", showComposites);
  $("basics-toggle-comp").classList.toggle("primary", showComposites);
  $("basics-toggle-guides").classList.toggle("active", showGuides);
  $("basics-toggle-guides").classList.toggle("primary", showGuides);

  document.querySelectorAll("#exp-basics-controls [data-basics-n]").forEach((btn) => {
    const on = !intro && Number(btn.dataset.basicsN) === primeCount;
    btn.classList.toggle("active", on);
    btn.classList.toggle("primary", on);
  });

  const statusEl = $("basics-status-line");

  if (isAxis) {
    const maxInt = intro.maxInt ?? 13;
    const primesOnAxis = [2, 3, 5, 7, 11, 13].filter((v) => v <= maxInt).length;
    $("basics-count-slider").value = 0;
    $("basics-count-label").textContent = `1D Axis (1..${maxInt}, ${primesOnAxis} primes)`;
    $("basics-step-prev").disabled = true;
    $("basics-step-next").disabled = false;
    statusEl.textContent = `1D axis: primes (2, 3, 5, 7, 11, 13) glow gold · composites marked with red × — sweep next!`;
    statusSub.textContent = `Spiral Basics · 1D Number Line (1..${maxInt}) · Red × = composites`;
    return;
  }

  if (isSweep) {
    const FIRST_SIX = [2, 3, 5, 7, 11, 13];
    const activeIdx = intro.activeIdx ?? -1;
    const dropped = intro.droppedCount ?? 0;
    $("basics-count-slider").value = basicsCountToSlider(Math.max(1, dropped));
    $("basics-step-prev").disabled = false;
    $("basics-step-next").disabled = false;

    if (activeIdx >= 0) {
      const sp = FIRST_SIX[activeIdx];
      const curA = (intro.sweepFrac || 0) * sp;
      $("basics-count-label").textContent = `Sweeping p${activeIdx + 1} = ${sp} (${curA.toFixed(1)} rad)`;
      statusEl.textContent = `Sweeping p${activeIdx + 1} = ${sp} along circle r = ${sp} to θ = ${sp} rad (${(sp / (Math.PI * 2)).toFixed(2)} turns) · red × = composites`;
      statusSub.textContent = `Spiral Basics · Sweeping p = ${sp} to ${sp} rad (${curA.toFixed(1)} / ${sp} rad)`;
    } else {
      const lp = FIRST_SIX[Math.max(0, dropped - 1)];
      $("basics-count-label").textContent = `${dropped} of 6 dropped (p${dropped} = ${lp})`;
      statusEl.textContent = `Dropped p${dropped} = ${lp} at (r = ${lp}, θ = ${lp} rad) · ${6 - dropped} left on 1D axis · red × = composites`;
      statusSub.textContent = `Spiral Basics · Dropped ${dropped} / 6 primes · p = ${lp} at ${lp} rad`;
    }

    if (inspectLatest && dropped > 0) {
      const dIdx = dropped - 1;
      state.pinnedIndex = dIdx;
      scene.setSelectedIndex(dIdx);
      renderInspector(dIdx);
      if (playAudio) {
        sonifier.playPrime(dataset.primes[dIdx], dataset.gapAfter[dIdx], true);
      }
    }
    return;
  }

  $("basics-count-slider").value = basicsCountToSlider(primeCount);
  $("basics-count-label").textContent =
    `${primeCount.toLocaleString()} ${primeCount === 1 ? "prime" : "primes"} (p${primeCount} = ${p.toLocaleString()})`;

  $("basics-step-prev").disabled = false;
  $("basics-step-next").disabled = primeCount >= 1000;

  if (primeCount === 1) {
    statusEl.textContent = `p1 = 2 → Polar (r = 2, θ = 2 rad = 114.6°): distance 2 from (0,0), angle 2 rad CCW`;
  } else if (primeCount <= 6) {
    statusEl.textContent = `p${primeCount} = ${p} → r = ${p}, θ = ${p} rad (${turns} turns, ${deg}°) · +1 turns 57.3°; composites = red ×`;
  } else if (primeCount <= 18) {
    statusEl.textContent = `p${primeCount} = ${p} → r = ${p}, θ = ${p} rad (${turns} turns, ${deg}°) · 6 rad ≈ 344° forms 6 loose arms`;
  } else if (primeCount <= 45) {
    statusEl.textContent = `p${primeCount} = ${p} · ${primeCount}/${p} prime (${pct}%) · Even & ÷3 red × lanes empty as 44 ≈ 7×2π aligns`;
  } else if (primeCount <= 180) {
    statusEl.textContent = `p${primeCount} = ${p} · ${primeCount}/${p} prime (${pct}%) · 44/7 ≈ 2π locks in: 20 prime arms curving CCW`;
  } else {
    statusEl.textContent = `p${primeCount} = ${p.toLocaleString()} · ${primeCount.toLocaleString()} primes (${pct}%) · 20 prime arms clear — Next → for 100k`;
  }

  statusSub.textContent = `Spiral Basics · First ${primeCount.toLocaleString()} ${primeCount === 1 ? "prime" : "primes"} (p = ${p.toLocaleString()}) · Polar (r = p, θ = p rad)`;

  if (inspectLatest) {
    state.pinnedIndex = idx;
    scene.setSelectedIndex(idx);
    renderInspector(idx);
    if (playAudio) {
      sonifier.playPrime(p, dataset.gapAfter[idx], true);
    }
  }
}

function clearBasicsMode() {
  stopBasicsAnim();
  state.basics.active = false;
  state.basics.intro = null;
  $("exp-basics-controls").style.display = "none";
  scene.setBasicsMode({ active: false });
  updateRangeLabels();
}

function updateVoidOverlay() {
  const { active, mode, preset } = state.voids;
  const is710 = mode === "710";
  let mask = [0, 0, 0];
  if (preset === "div2") mask = [1, 0, 0];
  else if (preset === "div5") mask = [0, is710 ? 1 : 0, 0];
  else if (preset === "div71") mask = [0, 0, 1];
  else if (preset === "all") mask = [1, is710 ? 1 : 0, 1];

  scene.setVoidGhostOverlay({
    visible: active && preset !== "none",
    mode,
    mask,
  });

  $("void-scale-710").classList.toggle("active", is710);
  $("void-scale-710").classList.toggle("primary", is710);
  $("void-scale-44").classList.toggle("active", !is710);
  $("void-scale-44").classList.toggle("primary", !is710);

  // Update button labels for 710 vs 44 factorizations
  const btnDiv2 = document.querySelector('[data-void-preset="div2"]');
  const btnDiv5 = document.querySelector('[data-void-preset="div5"]');
  const btnDiv71 = document.querySelector('[data-void-preset="div71"]');
  const btnAll = document.querySelector('[data-void-preset="all"]');
  if (is710) {
    btnDiv2.textContent = "+ ÷2 Even (355)";
    btnDiv5.style.display = "inline-flex";
    btnDiv71.textContent = "+ ÷71 Canyon (4)";
    btnAll.textContent = "Fill All 430";
  } else {
    btnDiv2.textContent = "+ ÷2 Even (22)";
    btnDiv5.style.display = "none";
    btnDiv71.textContent = "+ ÷11 Canyon (2)";
    btnAll.textContent = "Fill All 24";
  }

  document.querySelectorAll("#exp-void-controls [data-void-preset]").forEach((btn) => {
    const on = btn.dataset.voidPreset === preset;
    btn.classList.toggle("active", on);
    if (btn.dataset.voidPreset !== "all") btn.classList.toggle("primary", on);
  });

  const statusEl = $("void-status-line");
  if (is710) {
    const msgs = {
      none: "280 prime spokes · 430 composite spokes hidden as pitch-black corridors (60.6% empty space)",
      div2: "Ruby ghosts: 355 even spokes (÷2) — 50.0% of the entire Polar disk is forbidden to odd primes!",
      div5: "Amber ghosts: 71 odd multiples of 5 (÷5) — carving secondary dark lanes alongside the even voids",
      div71: "Violet ghosts: the 4 rare odd non-5 spokes divisible by 71 — creating the widest dark canyons!",
      all: "All 430 dead spokes revealed (355 ÷2 + 71 ÷5 + 4 ÷71) — every single dark corridor is explained!",
    };
    statusEl.textContent = msgs[preset] || msgs.none;
  } else {
    const msgs = {
      none: "44-arm inner core (44 = 2² × 11): 20 prime arms · 24 dead arms (54.5% empty space)",
      div2: "Ruby ghosts: 22 even arms (÷2) fill half the 44-arm galaxy",
      div71: "Violet ghosts: 2 dramatic odd ÷11 symmetry canyons slicing right through the 44-arm spiral!",
      all: "All 24 dead arms filled (22 ÷2 + 2 ÷11) — zero unexplained dark lanes left!",
    };
    statusEl.textContent = msgs[preset] || msgs.none;
  }
}

function clearVoidMode() {
  state.voids.active = false;
  state.voids.preset = "none";
  $("exp-void-controls").style.display = "none";
  scene.setVoidGhostOverlay({ visible: false });
}

function stopDeepScaleAnim() {
  if (state.deepScale.animRaf) {
    cancelAnimationFrame(state.deepScale.animRaf);
    state.deepScale.animRaf = 0;
  }
  const btn = $("deep-animate-btn");
  if (btn) btn.textContent = "▶ Zoom 2K → 40M";
}

function updateDeepScale() {
  const { active, maxP } = state.deepScale;
  scene.setDeepScaleMode({ active, maxP });

  const logV = Math.log10(Math.max(2500, Math.min(40_000_000, maxP)));
  $("deep-zoom-slider").value = logV;
  $("deep-maxp-label").textContent = maxP.toLocaleString();

  // Compute exact 710-ray CCW bend at this maxP
  const delta710 = 710 - 113 * Math.PI * 2;
  const bend710Deg = (((delta710 / 710) * maxP) * 180) / Math.PI;

  const stage =
    CONVERGENT_STAGES.find((s) => maxP <= s.maxRange) ||
    CONVERGENT_STAGES[CONVERGENT_STAGES.length - 1];
  $("deep-stage-badge").textContent =
    maxP >= 500_000
      ? `${stage.convergent} · +${bend710Deg.toFixed(1)}° CCW`
      : `${stage.convergent} (${stage.dir})`;

  document.querySelectorAll("#exp-deep-controls [data-deep-p]").forEach((btn) => {
    const target = Number(btn.dataset.deepP);
    const close = Math.abs(Math.log10(target) - logV) < 0.18;
    btn.classList.toggle("active", close);
    btn.classList.toggle("primary", close);
  });

  statusSub.textContent = `Cosmic Zoom · p ≤ ${maxP.toLocaleString()} (${stage.convergent.split(" ")[0]})`;
}

function clearDeepScaleMode() {
  stopDeepScaleAnim();
  state.deepScale.active = false;
  $("exp-deep-controls").style.display = "none";
  scene.setDeepScaleMode({ active: false });
  updateRangeLabels();
}

function stopDriftAnimation() {
  if (state.drift.animRaf) {
    cancelAnimationFrame(state.drift.animRaf);
    state.drift.animRaf = 0;
  }
  const btn = $("drift-animate-btn");
  if (btn) btn.textContent = "▶ Curl to 30M";
}

function updateDriftOverlay() {
  const { active, piApprox, horizonM } = state.drift;
  const horizonP = Math.round(horizonM * 1_000_000);
  const delta710 = 710 - 113 * Math.PI * 2;
  const degDrift =
    piApprox === "true"
      ? (((delta710 / 710) * horizonP) * 180) / Math.PI
      : 0;

  scene.setDriftOverlay({
    visible: active,
    horizonMaxP: horizonM <= 1.31 ? dataset.maxPrime : horizonP,
    piApprox,
  });

  $("drift-horizon-slider").value = horizonM;
  $("drift-horizon-label").textContent =
    horizonM <= 1.31 ? "1.30M (100k real)" : `${horizonM.toFixed(1)}M (extrapolated)`;
  $("drift-angle-label").textContent =
    piApprox === "true" ? `+${degDrift.toFixed(2)}° CCW` : "0.00° (Exact Straight!)";

  document.querySelectorAll("#exp-drift-controls [data-pi]").forEach((btn) => {
    const on = btn.dataset.pi === piApprox;
    btn.classList.toggle("active", on);
    btn.classList.toggle("primary", on);
  });
}

function clearDriftMode(reapplyGeom = true) {
  stopDriftAnimation();
  const wasNonTruePi = state.drift.piApprox !== "true";
  state.drift.active = false;
  state.drift.piApprox = "true";
  state.drift.horizonM = 1.3;
  $("exp-drift-controls").style.display = "none";
  scene.setDriftOverlay({ visible: false });
  if (reapplyGeom && wasNonTruePi) {
    applyGeometry(true);
  }
}

function clearPredictOverlay() {
  state.predict.overlayVisible = false;
  state.predict.hoveredValue = null;
  scene.setForecastState(null);
  const topBtn = $("btn-predict-mode");
  if (topBtn) {
    topBtn.classList.remove("active");
    topBtn.textContent = "◎ Predict";
  }
  const ovBtn = $("pred-overlay-toggle");
  if (ovBtn) {
    ovBtn.classList.remove("active", "emerald");
    ovBtn.textContent = "Overlay: Off";
  }
}

function switchTab(tab) {
  state.activeTab = tab;
  document.querySelectorAll(".tab-btn").forEach((b) =>
    b.classList.toggle("active", b.dataset.tab === tab)
  );
  document.querySelectorAll(".tab-pane").forEach((p) =>
    p.classList.toggle("active", p.id === `tab-${tab}`)
  );
  // Ensure right drawer is visible when switching tabs
  const rightEl = $("sidebar-right");
  if (rightEl.classList.contains("collapsed")) {
    rightEl.classList.remove("collapsed");
    $("btn-toggle-right").classList.add("active");
  }
  if (tab === "analytics") renderAnalytics();
  if (tab === "predict") {
    state.predict.overlayVisible = true;
    updatePrediction();
  } else if (state.predict.overlayVisible) {
    clearPredictOverlay();
  }
}

function openPredictLab(anchorPrime, focusCamera = true) {
  state.predict.anchorPrime = anchorPrime || dataset.maxPrime;
  state.predict.revealed = false;
  state.predict.overlayVisible = true;
  switchTab("predict");
  if (focusCamera) {
    setTimeout(() => scene.flyToForecast(), 80);
  }
}

function updatePrediction() {
  const pr = state.predict;
  const pred = predictNextPrime(dataset, pr.anchorPrime, {
    wheelMod: pr.wheelMod,
    windowSize: pr.windowSize,
    useBiases: pr.useBiases,
  });
  pr.prediction = pred;

  if (!pr.backtest) {
    pr.backtest = runOracleBacktest(dataset, 1000);
  }

  // Sync 3D Forecast Overlay
  if (pr.overlayVisible) {
    scene.setForecastState({
      prediction: pred,
      revealed: pr.revealed,
      hoveredValue: pr.hoveredValue,
    });
  } else {
    scene.setForecastState(null);
  }

  // Update Predict UI controls
  const topBtn = $("btn-predict-mode");
  topBtn.classList.toggle("active", pr.overlayVisible);
  topBtn.textContent = pr.overlayVisible ? "✕ Predict On" : "◎ Predict";

  const ovBtn = $("pred-overlay-toggle");
  ovBtn.classList.toggle("active", pr.overlayVisible);
  ovBtn.classList.toggle("emerald", pr.overlayVisible);
  ovBtn.textContent = pr.overlayVisible ? "Overlay: On" : "Overlay: Off";

  $("pred-biases-toggle").classList.toggle("active", pr.useBiases);

  $("pred-anchor-prime").textContent = pred.startPrime.toLocaleString();
  if (pred.startIndex === dataset.count - 1) {
    $("pred-anchor-sub").textContent = "p₁₀₀,₀₀₀ · Forecasting beyond 100k dataset!";
  } else if (pred.startIndex >= 0) {
    $("pred-anchor-sub").textContent = `${ordinal(pred.startIndex + 1)} prime · Mod 6 = ${pred.startPrime % 6}`;
  } else {
    $("pred-anchor-sub").textContent = `Beyond p₁₀₀,₀₀₀ · Mod 6 = ${pred.startPrime % 6}`;
  }

  $("pred-elim-badge").textContent = `${pred.eliminatedPct.toFixed(1)}% dead`;
  document.querySelectorAll("#pred-wheel-chips .chip").forEach((el) => {
    el.classList.toggle("active", Number(el.dataset.wheel) === pr.wheelMod);
  });

  $("pred-reveal-btn").textContent = pr.revealed
    ? "↺ Hide Actual Next Prime"
    : "✦ Reveal Actual Next Prime";

  const revBanner = $("pred-reveal-banner");
  if (pr.revealed) {
    revBanner.style.display = "flex";
    const rankStr = pred.actualRank
      ? `Predicted Rank #${pred.actualRank} of ${pred.survivors.length} survivors`
      : `Gap +${pred.actualGap} (beyond +${pred.windowSize} window)`;
    const speedup = (pred.naiveTestsNeeded / Math.max(1, pred.oracleTestsNeeded)).toFixed(1);
    $("pred-reveal-title").textContent = `Actual Next Prime: ${pred.actualNext.toLocaleString()} (+${pred.actualGap})`;
    const higherMissed = pred.survivors.filter((c) => c.rank < (pred.actualRank || 999));
    const factorNote =
      higherMissed.length > 0
        ? ` Top miss ${higherMissed[0].value.toLocaleString()} was killed by hidden factor ÷${higherMissed[0].smallestFactor}.`
        : " Exact #1 Top Pick hit!";
    $("pred-reveal-sub").textContent = `${rankStr} (${speedup}× fewer tests than naive).${factorNote}`;
  } else {
    revBanner.style.display = "none";
  }

  // KPIs
  const topProb = pred.topCandidate ? (pred.topCandidate.prob * 100).toFixed(1) : "0.0";
  const naiveProb = (pred.basePntProb * 100).toFixed(1);
  $("pred-kpis").innerHTML = `
    <div class="kv-card">
      <div class="kv-label">Eliminated in +${pred.windowSize}</div>
      <div class="kv-val gold">${pred.eliminatedCount} / ${pred.windowSize} (${pred.eliminatedPct.toFixed(0)}%)</div>
    </div>
    <div class="kv-card">
      <div class="kv-label">Surviving Beacons</div>
      <div class="kv-val cyan">${pred.survivors.length} candidates (${pred.wheelLift.toFixed(1)}× lift)</div>
    </div>
    <div class="kv-card">
      <div class="kv-label">#1 Candidate Odds</div>
      <div class="kv-val">${topProb}% (vs ${naiveProb}% naive)</div>
    </div>
    <div class="kv-card">
      <div class="kv-label">P(gap ≤ ${pred.windowSize})</div>
      <div class="kv-val">${((1 - pred.tailProb) * 100).toFixed(1)}%</div>
    </div>
  `;

  // Ranked Candidate Rows
  const listEl = $("pred-cand-list");
  const maxP = Math.max(0.05, pred.topCandidate ? pred.topCandidate.prob : 0.2);
  listEl.innerHTML = "";
  pred.survivors.slice(0, 12).forEach((cand) => {
    const row = document.createElement("div");
    const isHit = pr.revealed && cand.isActualNext;
    row.className = `cand-row${isHit ? " actual-hit" : ""}`;
    const barPct = Math.round((cand.prob / maxP) * 100);

    let tagHtml = "";
    if (isHit) {
      tagHtml = `<span class="cand-tag hit">PRIME!</span>`;
    } else if (pr.revealed && cand.smallestFactor > 0) {
      tagHtml = `<span class="cand-tag killed">÷${cand.smallestFactor}</span>`;
    } else if (cand.onHighway) {
      tagHtml = `<span class="cand-tag">Highway</span>`;
    }

    row.innerHTML = `
      <span class="cand-rank">#${cand.rank}</span>
      <div class="cand-bar-wrap">
        <div class="cand-val-line">
          <span>${cand.value.toLocaleString()}</span>
          <span style="color:var(--text-muted)">+${cand.gap}</span>
          ${tagHtml}
        </div>
        <div class="cand-bar-track">
          <div class="cand-bar-fill" style="width:${barPct}%"></div>
        </div>
      </div>
      <span style="color:${isHit ? "#6ee7b7" : "#fde68a"}">${(cand.prob * 100).toFixed(1)}%</span>
    `;

    row.addEventListener("mouseenter", () => {
      pr.hoveredValue = cand.value;
      if (pr.overlayVisible) {
        scene.setForecastState({
          prediction: pred,
          revealed: pr.revealed,
          hoveredValue: cand.value,
        });
      }
    });
    row.addEventListener("mouseleave", () => {
      pr.hoveredValue = null;
      if (pr.overlayVisible) {
        scene.setForecastState({
          prediction: pred,
          revealed: pr.revealed,
          hoveredValue: null,
        });
      }
    });

    listEl.appendChild(row);
  });

  // Backtest chart
  renderBacktestChart($("chart-backtest"), pr.backtest, pr.wheelMod);
  const activeRow = pr.backtest.find((r) => r.mod === pr.wheelMod);
  if (activeRow) {
    $("pred-backtest-sub").textContent =
      `${activeRow.label}: avg ${activeRow.avgTests.toFixed(2)} tests (${activeRow.speedup.toFixed(1)}× faster than naive 12.5), Top-1 ${activeRow.top1Pct.toFixed(1)}%, Top-3 ${activeRow.top3Pct.toFixed(1)}%, Top-5 ${activeRow.top5Pct.toFixed(1)}%.`;
  }
}

function closeExpedition() {
  state.activeExpedition = -1;
  $("expedition-card").classList.remove("visible");
  $("btn-expeditions").classList.remove("active");
  if (state.radians.active) clearRadiansMode();
  if (state.basics.active) clearBasicsMode();
  if (state.voids.active) clearVoidMode();
  if (state.drift.active) clearDriftMode(true);
  if (state.deepScale.active) clearDeepScaleMode();
}

// 7. Growth Playback Animation
let playRaf = 0;
let playLastTime = 0;

function togglePlayback() {
  if (state.isPlaying) {
    stopPlayback();
  } else {
    if (state.visibleCount >= dataset.count - 50) {
      setVisibleCount(100);
    }
    state.isPlaying = true;
    $("btn-play").textContent = "❚❚ Pause";
    playLastTime = performance.now();
    playRaf = requestAnimationFrame(stepPlayback);
  }
}

function stopPlayback() {
  state.isPlaying = false;
  $("btn-play").textContent = "▶ Grow";
  if (playRaf) cancelAnimationFrame(playRaf);
  playRaf = 0;
}

function stepPlayback(now) {
  if (!state.isPlaying) return;
  const dt = Math.min(0.05, (now - playLastTime) / 1000);
  playLastTime = now;

  // Adaptive non-linear growth rate: slower at small N so early patterns breathe, faster toward 100k!
  const speed = PLAY_SPEEDS[state.playSpeedIdx];
  const baseRate = Math.max(220, state.visibleCount * 0.42);
  const nextCount = state.visibleCount + baseRate * speed * dt;

  if (nextCount >= dataset.count) {
    setVisibleCount(dataset.count);
    stopPlayback();
    return;
  }

  setVisibleCount(nextCount);
  if (sonifier.enabled) {
    const idx = state.visibleCount - 1;
    sonifier.playPrime(dataset.primes[idx], dataset.gapAfter[idx], true);
  }
  playRaf = requestAnimationFrame(stepPlayback);
}

// 8. Boot Application
buildControls();
scene.setSelectedIndex(state.pinnedIndex);
renderInspector(state.pinnedIndex);
launchExpedition(0);
