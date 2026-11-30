import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  computeIntegerSpiralPoint,
  computeSpiralPositions,
  computeVisualAttributes,
} from "../math/spirals.js";
import { getDeepScaleDataset, getVoidGhostDataset } from "../math/deepScale.js";
import {
  DEEP_SCALE_VERTEX_SHADER,
  FORECAST_FRAGMENT_SHADER,
  FORECAST_VERTEX_SHADER,
  PRIME_FRAGMENT_SHADER,
  PRIME_VERTEX_SHADER,
  VOID_GHOST_FRAGMENT_SHADER,
  VOID_GHOST_VERTEX_SHADER,
} from "./shaders.js";

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export class PrimeScene {
  constructor(container, dataset, callbacks = {}) {
    this.container = container;
    this.dataset = dataset;
    this.callbacks = callbacks;

    this.count = dataset.count;
    this.visibleCount = dataset.count;
    this.spiralMode = "polar";
    this.elevationMode = "flat";
    this.elevationScale = 1.0;
    this.colorMode = "modulus";
    this.modulus = 6;
    this.piApprox = "true";
    this.familyFlag = 0;
    this.polyPoints = [];
    this.polyIndexSet = null;
    this.glowMode = true;
    this.autoRotate = false;
    this.hoverIndex = -1;
    this.selectedIndex = -1;

    // Morph animation state
    this.morphProgress = 1.0;
    this.morphStartTime = 0;
    this.morphDuration = 850;

    // Camera fly-to animation state
    this.cameraAnim = null;

    // Picking helpers
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerDownPos = { x: 0, y: 0 };
    this.lastHoverCheck = 0;

    this._initRenderer();
    this._initScene();
    this._initGuides();
    this._initPoints();
    this._initPolyOverlay();
    this._initForecastOverlay();
    this._initDriftOverlay();
    this._bindEvents();
    this._startLoop();
  }

  _initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true,
    });
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
    this.renderer.setClearColor(0x05070e, 1);
    this.container.appendChild(this.renderer.domElement);
  }

  _initScene() {
    this.scene = new THREE.Scene();

    const aspect = this.container.clientWidth / Math.max(1, this.container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(48, aspect, 0.05, 4000);
    this.camera.position.set(0, 0, 268);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.065;
    this.controls.rotateSpeed = 0.72;
    this.controls.zoomSpeed = 1.15;
    this.controls.panSpeed = 1.0;
    this.controls.screenSpacePanning = true;
    this.controls.zoomToCursor = true;
    this.controls.minDistance = 0.8;
    this.controls.maxDistance = 900;
    this.controls.target.set(0, 0, 0);

    // Default to 2D Pan mode when starting flat; switches automatically on 3D elevation or toggle
    this.interactionMode = "pan";
    this.setInteractionMode("pan");

    // Cancel scripted camera fly-to the instant the user interacts
    this.controls.addEventListener("start", () => {
      this.cameraAnim = null;
    });
  }

  setInteractionMode(mode) {
    this.interactionMode = mode === "orbit" ? "orbit" : "pan";
    if (this.interactionMode === "pan") {
      this.controls.mouseButtons = {
        LEFT: THREE.MOUSE.PAN,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: THREE.MOUSE.ROTATE,
      };
      this.controls.touches = {
        ONE: THREE.TOUCH.PAN,
        TWO: THREE.TOUCH.DOLLY_PAN,
      };
    } else {
      this.controls.mouseButtons = {
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: THREE.MOUSE.PAN,
      };
      this.controls.touches = {
        ONE: THREE.TOUCH.ROTATE,
        TWO: THREE.TOUCH.DOLLY_PAN,
      };
    }
  }

  panByScreenDelta(deltaX, deltaY) {
    this.cameraAnim = null;
    const dom = this.renderer.domElement;
    const h = Math.max(1, dom.clientHeight);
    const offset = this.camera.position.clone().sub(this.controls.target);
    const targetDist = offset.length() * Math.tan(((this.camera.fov / 2) * Math.PI) / 180);

    const panX = (2 * deltaX * targetDist) / h;
    const panY = (2 * deltaY * targetDist) / h;

    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 1);

    const move = right.multiplyScalar(panX).add(up.multiplyScalar(-panY));
    this.camera.position.add(move);
    this.controls.target.add(move);
  }

  _initGuides() {
    this.guideGroup = new THREE.Group();
    const ringMat = new THREE.LineBasicMaterial({
      color: 0x1e2d4a,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });

    // Concentric subtle reference circles at r = 25, 50, 75, 100
    for (const radius of [25, 50, 75, 100]) {
      const segs = 128;
      const pts = [];
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * radius, Math.sin(a) * radius, -0.05));
      }
      const geom = new THREE.BufferGeometry().setFromPoints(pts);
      this.guideGroup.add(new THREE.Line(geom, ringMat));
    }

    // Subtle XY crosshair axes
    const axisMat = new THREE.LineBasicMaterial({
      color: 0x263a5e,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    });
    const xGeom = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-108, 0, -0.05),
      new THREE.Vector3(108, 0, -0.05),
    ]);
    const yGeom = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, -108, -0.05),
      new THREE.Vector3(0, 108, -0.05),
    ]);
    this.guideGroup.add(new THREE.Line(xGeom, axisMat));
    this.guideGroup.add(new THREE.Line(yGeom, axisMat));

    this.scene.add(this.guideGroup);
  }

  _initPoints() {
    this.posTo = computeSpiralPositions(
      this.dataset,
      this.spiralMode,
      this.elevationMode,
      this.elevationScale,
      this.modulus
    );
    this.posFrom = new Float32Array(this.posTo);

    const visual = computeVisualAttributes(this.dataset, {
      colorMode: this.colorMode,
      modulus: this.modulus,
      familyFlag: this.familyFlag,
      polyIndexSet: this.polyIndexSet,
    });
    this.colors = visual.colors;
    this.sizes = visual.sizes;
    this.alphas = visual.alphas;

    const indices = new Float32Array(this.count);
    for (let i = 0; i < this.count; i++) indices[i] = i;

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute("position", new THREE.BufferAttribute(this.posTo, 3));
    this.geometry.setAttribute("aPosFrom", new THREE.BufferAttribute(this.posFrom, 3));
    this.geometry.setAttribute("aColor", new THREE.BufferAttribute(this.colors, 3));
    this.geometry.setAttribute("aSize", new THREE.BufferAttribute(this.sizes, 1));
    this.geometry.setAttribute("aAlpha", new THREE.BufferAttribute(this.alphas, 1));
    this.geometry.setAttribute("aIndex", new THREE.BufferAttribute(indices, 1));

    // Set generous bounding sphere so frustum culling never clips morphed 3D points
    this.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 220);

    this.material = new THREE.ShaderMaterial({
      vertexShader: PRIME_VERTEX_SHADER,
      fragmentShader: PRIME_FRAGMENT_SHADER,
      uniforms: {
        uMorph: { value: 1.0 },
        uPointSize: { value: 2.35 },
        uPixelRatio: { value: this.pixelRatio },
        uVisibleCount: { value: this.visibleCount },
        uHoverIndex: { value: -1.0 },
        uSelectedIndex: { value: -1.0 },
        uTime: { value: 0.0 },
        uGlow: { value: 0.52 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.scene.add(this.points);
  }

  _initPolyOverlay() {
    this.polyLineGeom = new THREE.BufferGeometry();
    this.polyLineMat = new THREE.LineBasicMaterial({
      color: 0xffe066,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.polyLine = new THREE.Line(this.polyLineGeom, this.polyLineMat);
    this.polyLine.visible = false;
    this.polyLine.frustumCulled = false;
    this.scene.add(this.polyLine);
  }

  _initForecastOverlay() {
    this.forecastState = null; // { prediction, revealed, hoveredValue }
    this.forecastGroup = new THREE.Group();
    this.forecastGroup.visible = false;

    // 1. Candidate sequential integer path (for lattice / Sacks spirals)
    this.forecastPathGeom = new THREE.BufferGeometry();
    this.forecastPathMat = new THREE.LineBasicMaterial({
      color: 0x64748b,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    this.forecastPathLine = new THREE.Line(this.forecastPathGeom, this.forecastPathMat);
    this.forecastPathLine.frustumCulled = false;
    this.forecastGroup.add(this.forecastPathLine);

    // 2. Radar rays from anchor to Top-5 predicted candidates
    this.forecastRaysGeom = new THREE.BufferGeometry();
    this.forecastRaysMat = new THREE.LineBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.forecastRays = new THREE.LineSegments(this.forecastRaysGeom, this.forecastRaysMat);
    this.forecastRays.frustumCulled = false;
    this.forecastGroup.add(this.forecastRays);

    // 3. Emerald reveal vector from anchor -> true next prime
    this.forecastRevealGeom = new THREE.BufferGeometry();
    this.forecastRevealMat = new THREE.LineBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.forecastRevealLine = new THREE.Line(this.forecastRevealGeom, this.forecastRevealMat);
    this.forecastRevealLine.frustumCulled = false;
    this.forecastGroup.add(this.forecastRevealLine);

    // 4. Forecast beacons (eliminated X marks, probability beacons, anchor ring, reveal burst)
    this.forecastPointsGeom = new THREE.BufferGeometry();
    this.forecastPointsMat = new THREE.ShaderMaterial({
      vertexShader: FORECAST_VERTEX_SHADER,
      fragmentShader: FORECAST_FRAGMENT_SHADER,
      uniforms: {
        uPixelRatio: { value: this.pixelRatio },
        uTime: { value: 0.0 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    this.forecastPoints = new THREE.Points(this.forecastPointsGeom, this.forecastPointsMat);
    this.forecastPoints.frustumCulled = false;
    this.forecastPoints.renderOrder = 20;
    this.forecastGroup.add(this.forecastPoints);

    this.scene.add(this.forecastGroup);
  }

  setForecastState(forecastState) {
    this.forecastState = forecastState;
    this._rebuildForecastOverlay();
  }

  _getIntegerPos(k, anchorZ = 0) {
    // Use exact prime position if inside dataset, otherwise compute exact integer spiral coord
    const idx = this.dataset.indexOfPrime(k);
    if (idx !== -1) {
      const i3 = idx * 3;
      return [this.posTo[i3], this.posTo[i3 + 1], this.posTo[i3 + 2]];
    }
    return computeIntegerSpiralPoint(
      this.dataset,
      k,
      this.spiralMode,
      this.elevationMode,
      this.elevationScale,
      this.modulus,
      anchorZ
    );
  }

  _rebuildForecastOverlay() {
    if (!this.forecastState || !this.forecastState.prediction) {
      this.forecastGroup.visible = false;
      return;
    }

    const { prediction, revealed, hoveredValue } = this.forecastState;
    const anchorPos = this._getIntegerPos(prediction.startPrime, 0);
    const anchorZ = anchorPos[2];

    const positions = [];
    const colors = [];
    const sizes = [];
    const kinds = [];

    const pushMarker = (pos, col, size, kind) => {
      positions.push(pos[0], pos[1], pos[2] + 0.14);
      colors.push(col[0], col[1], col[2]);
      sizes.push(size);
      kinds.push(kind);
    };

    const maxProb = Math.max(0.05, prediction.topCandidate ? prediction.topCandidate.prob : 0.2);

    const pathVerts = [anchorPos[0], anchorPos[1], anchorPos[2] + 0.09];
    const rayVerts = [];
    let actualPos = null;

    // 1. Plot eliminated candidates first (underneath), then surviving candidates
    for (const cand of prediction.candidates) {
      const cPos = this._getIntegerPos(cand.value, anchorZ);
      pathVerts.push(cPos[0], cPos[1], cPos[2] + 0.09);

      if (cand.isActualNext) {
        actualPos = cPos;
      }

      if (cand.eliminated) {
        // Dark-crimson X mark showing dead / forbidden corridor
        pushMarker(cPos, [0.95, 0.28, 0.38], 10.5, 0.0);
      }
    }

    // Surviving probability beacons
    for (const cand of prediction.candidates) {
      if (cand.eliminated) continue;
      const cPos = this._getIntegerPos(cand.value, anchorZ);
      const normP = Math.min(1, cand.prob / maxProb);
      const isTop = cand.rank <= 5;

      // Golden-amber for top picks, warm cyan-gold for lower survivors
      const col = cand.onHighway
        ? [0.22, 0.96, 1.0]
        : cand.rank === 1
          ? [1.0, 0.88, 0.25]
          : [0.99, 0.64 + normP * 0.26, 0.18 + normP * 0.2];
      const sz = 11.5 + normP * 15.0;
      pushMarker(cPos, col, sz, 1.0);

      if (isTop) {
        rayVerts.push(
          anchorPos[0],
          anchorPos[1],
          anchorPos[2] + 0.1,
          cPos[0],
          cPos[1],
          cPos[2] + 0.1
        );
      }

      if (hoveredValue && cand.value === hoveredValue) {
        pushMarker(cPos, [1.0, 1.0, 1.0], 30.0, 4.0);
      }
    }

    // Hovered eliminated candidate also gets lock-on reticle
    if (hoveredValue) {
      const hc = prediction.candidates.find((c) => c.value === hoveredValue && c.eliminated);
      if (hc) {
        const cPos = this._getIntegerPos(hc.value, anchorZ);
        pushMarker(cPos, [1.0, 0.7, 0.7], 26.0, 4.0);
      }
    }

    // Anchor prime p_n cyan ring
    pushMarker(anchorPos, [0.22, 0.88, 1.0], 25.0, 2.0);

    // Revealed actual next prime supernova burst
    if (revealed) {
      if (!actualPos) {
        actualPos = this._getIntegerPos(prediction.actualNext, anchorZ);
      }
      pushMarker(actualPos, [0.22, 0.98, 0.66], 34.0, 3.0);
      this.forecastRevealGeom.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(
          [
            anchorPos[0],
            anchorPos[1],
            anchorPos[2] + 0.15,
            actualPos[0],
            actualPos[1],
            actualPos[2] + 0.15,
          ],
          3
        )
      );
      this.forecastRevealLine.visible = true;
    } else {
      this.forecastRevealLine.visible = false;
    }

    // Show sequential integer path only on lattice & Sacks spirals where consecutive integers are adjacent
    const isContiguousSpiral =
      this.spiralMode === "ulam" || this.spiralMode === "hex" || this.spiralMode === "sacks";
    if (isContiguousSpiral && pathVerts.length >= 6) {
      this.forecastPathGeom.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(pathVerts, 3)
      );
      this.forecastPathLine.visible = true;
    } else {
      this.forecastPathLine.visible = false;
    }

    if (rayVerts.length >= 6) {
      this.forecastRaysGeom.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(rayVerts, 3)
      );
      this.forecastRays.visible = true;
    } else {
      this.forecastRays.visible = false;
    }

    this.forecastPointsGeom.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(positions, 3)
    );
    this.forecastPointsGeom.setAttribute(
      "aColor",
      new THREE.Float32BufferAttribute(colors, 3)
    );
    this.forecastPointsGeom.setAttribute(
      "aSize",
      new THREE.Float32BufferAttribute(sizes, 1)
    );
    this.forecastPointsGeom.setAttribute(
      "aKind",
      new THREE.Float32BufferAttribute(kinds, 1)
    );

    this.forecastGroup.visible = true;
  }

  flyToForecast() {
    if (!this.forecastState || !this.forecastState.prediction) return;
    const { prediction } = this.forecastState;
    const anchorPos = this._getIntegerPos(prediction.startPrime, 0);

    const isContiguous =
      this.spiralMode === "ulam" || this.spiralMode === "hex" || this.spiralMode === "sacks";

    if (isContiguous) {
      // Frame the tight local neighborhood around anchor + candidates
      const center = new THREE.Vector3(anchorPos[0], anchorPos[1], anchorPos[2]);
      let maxDist = 2.0;
      for (const c of prediction.candidates) {
        const cp = this._getIntegerPos(c.value, anchorPos[2]);
        const d = Math.hypot(cp[0] - anchorPos[0], cp[1] - anchorPos[1]);
        if (d > maxDist) maxDist = d;
      }
      const camDist = Math.max(12, Math.min(48, maxDist * 2.9));
      const offset =
        this.elevationMode === "flat"
          ? new THREE.Vector3(0, 0, camDist)
          : new THREE.Vector3(0, -camDist * 0.62, camDist * 0.85);
      this.flyTo(center.clone().add(offset), center, 900);
    } else {
      // On Polar / Galactic / Vogel, candidates sit around the ring of radius r
      const r = Math.hypot(anchorPos[0], anchorPos[1]);
      const camDist = Math.max(38, Math.min(265, r * 2.55));
      const target = new THREE.Vector3(0, 0, anchorPos[2]);
      const offset =
        this.elevationMode === "flat"
          ? new THREE.Vector3(0, 0, camDist)
          : new THREE.Vector3(0, -camDist * 0.6, camDist * 0.82);
      this.flyTo(target.clone().add(offset), target, 900);
    }
  }

  _initDriftOverlay() {
    this.driftGroup = new THREE.Group();
    this.driftGroup.visible = false;
    this.scene.add(this.driftGroup);
  }

  // Visualize why the 710-rays curve: straight rational ray (π=355/113) vs true irrational π drift
  setDriftOverlay({ visible = false, horizonMaxP = this.dataset.maxPrime, piApprox = "true" } = {}) {
    // Clear previous geometries cleanly
    while (this.driftGroup.children.length > 0) {
      const child = this.driftGroup.children.pop();
      if (child.geometry) child.geometry.dispose();
      if (child.material) child.material.dispose();
    }

    if (!visible) {
      this.driftGroup.visible = false;
      return;
    }

    const TWO_PI = Math.PI * 2;
    const DELTA_710 = 710 - 113 * TWO_PI; // +0.000060292... rad per 710 step
    const DRIFT_PER_UNIT_P = piApprox === "true" ? DELTA_710 / 710 : 0;

    // Primary ray: residue 33 mod 710 starts almost straight up (90.76 deg)
    const thetaPrimary =
      piApprox === "22/7"
        ? (((33 * 7) % 44) / 44) * TWO_PI
        : piApprox === "355/113"
          ? (((33 * 113) % 710) / 710) * TWO_PI
          : 33 % TWO_PI;
    const rayAngles = [];
    for (let k = 0; k < 8; k++) {
      rayAngles.push(thetaPrimary + (k * TWO_PI) / 8);
    }

    const segs = 120;
    const zLine = 0.16;

    rayAngles.forEach((theta0, idx) => {
      const isPrimary = idx === 0;

      // 1. Straight rational reference ray (dashed white-cyan)
      const straightGeom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, zLine),
        new THREE.Vector3(Math.cos(theta0) * 102, Math.sin(theta0) * 102, zLine),
      ]);
      const straightMat = new THREE.LineDashedMaterial({
        color: isPrimary ? 0xe0f2fe : 0x64748b,
        dashSize: isPrimary ? 2.2 : 1.8,
        gapSize: isPrimary ? 1.5 : 2.2,
        transparent: true,
        opacity: isPrimary ? 0.92 : 0.35,
        depthWrite: false,
      });
      const straightLine = new THREE.Line(straightGeom, straightMat);
      straightLine.computeLineDistances();
      this.driftGroup.add(straightLine);

      // 2. Curved Archimedean spiral ray under true π (or snapped straight under rational 355/113!)
      const curvePts = [];
      for (let s = 0; s <= segs; s++) {
        const frac = s / segs;
        const r = frac * 100;
        const pVal = frac * horizonMaxP;
        const theta = theta0 + DRIFT_PER_UNIT_P * pVal;
        curvePts.push(new THREE.Vector3(Math.cos(theta) * r, Math.sin(theta) * r, zLine + 0.04));
      }
      const curveGeom = new THREE.BufferGeometry().setFromPoints(curvePts);
      const curveMat = new THREE.LineBasicMaterial({
        color: isPrimary ? 0xfde047 : 0xfbbf24,
        transparent: true,
        opacity: isPrimary ? 0.96 : 0.44,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.driftGroup.add(new THREE.Line(curveGeom, curveMat));
    });

    // 3. Angular drift arcs at r = 100 and r = 50 on the primary top ray
    const totalDelta = DRIFT_PER_UNIT_P * horizonMaxP;
    if (Math.abs(totalDelta) > 0.002) {
      for (const [radius, opacity] of [
        [100, 0.95],
        [50, 0.55],
      ]) {
        const arcPts = [];
        const arcSegs = Math.max(16, Math.ceil(Math.abs(totalDelta) * 45));
        const maxArc = Math.sign(totalDelta) * Math.min(Math.abs(totalDelta), TWO_PI);
        const rFrac = radius / 100;
        for (let s = 0; s <= arcSegs; s++) {
          const a = thetaPrimary + (s / arcSegs) * maxArc * rFrac;
          arcPts.push(new THREE.Vector3(Math.cos(a) * radius, Math.sin(a) * radius, zLine + 0.08));
        }
        const arcGeom = new THREE.BufferGeometry().setFromPoints(arcPts);
        const arcMat = new THREE.LineBasicMaterial({
          color: 0xff4d8d,
          transparent: true,
          opacity,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        this.driftGroup.add(new THREE.Line(arcGeom, arcMat));
      }
    }

    this.driftGroup.visible = true;
  }

  // Deep-Scale Cosmic Zoom Layer (160,000 REAL primes from p=2 up to p=40,000,000!)
  setDeepScaleMode({ active = false, maxP = 1_300_000 } = {}) {
    if (!active) {
      if (this.deepScalePoints) this.deepScalePoints.visible = false;
      this.points.visible = true;
      return;
    }

    if (!this.deepScalePoints) {
      const ds = getDeepScaleDataset(this.dataset);
      const geom = new THREE.BufferGeometry();
      // Dummy position attribute required by Three.js Points draw count
      geom.setAttribute("position", new THREE.BufferAttribute(new Float32Array(ds.count * 3), 3));
      geom.setAttribute("aPrime", new THREE.BufferAttribute(ds.primeVals, 1));
      geom.setAttribute("aAngle", new THREE.BufferAttribute(ds.angles, 1));
      geom.setAttribute("aColor", new THREE.BufferAttribute(ds.colors, 3));
      geom.setAttribute("aTier", new THREE.BufferAttribute(ds.tiers, 1));
      const idxArr = new Float32Array(ds.count);
      for (let i = 0; i < ds.count; i++) idxArr[i] = i;
      geom.setAttribute("aIdx", new THREE.BufferAttribute(idxArr, 1));
      geom.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 180);

      this.deepScaleMat = new THREE.ShaderMaterial({
        vertexShader: DEEP_SCALE_VERTEX_SHADER,
        fragmentShader: PRIME_FRAGMENT_SHADER,
        uniforms: {
          uMaxP: { value: maxP },
          uPointSize: { value: 2.3 },
          uPixelRatio: { value: this.pixelRatio },
          uGlow: { value: 0.45 },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });

      this.deepScalePoints = new THREE.Points(geom, this.deepScaleMat);
      this.deepScalePoints.frustumCulled = false;
      this.scene.add(this.deepScalePoints);
    }

    this.deepScaleMat.uniforms.uMaxP.value = Math.max(2000, Math.min(40_000_000, maxP));
    this.deepScalePoints.visible = true;
    this.points.visible = false;
  }

  // Dark Void X-Ray Composite Ghost Layer (reveals ÷2, ÷5, ÷71 or ÷11 composites filling the dark voids)
  setVoidGhostOverlay({ visible = false, mode = "710", mask = [0, 0, 0] } = {}) {
    if (!this.voidGhostMeshes) this.voidGhostMeshes = {};

    // Hide all existing void ghost meshes first
    Object.values(this.voidGhostMeshes).forEach((m) => (m.visible = false));

    if (!visible) return;

    if (!this.voidGhostMeshes[mode]) {
      const vg = getVoidGhostDataset(this.dataset, mode);
      const geom = new THREE.BufferGeometry();
      geom.setAttribute("position", new THREE.BufferAttribute(vg.positions, 3));
      geom.setAttribute("aColor", new THREE.BufferAttribute(vg.colors, 3));
      geom.setAttribute("aKind", new THREE.BufferAttribute(vg.kinds, 1));
      geom.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 180);

      const mat = new THREE.ShaderMaterial({
        vertexShader: VOID_GHOST_VERTEX_SHADER,
        fragmentShader: VOID_GHOST_FRAGMENT_SHADER,
        uniforms: {
          uShowMask: { value: new THREE.Vector3(0, 0, 0) },
          uPixelRatio: { value: this.pixelRatio },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });

      const pts = new THREE.Points(geom, mat);
      pts.frustumCulled = false;
      this.scene.add(pts);
      this.voidGhostMeshes[mode] = pts;
    }

    const mesh = this.voidGhostMeshes[mode];
    mesh.material.uniforms.uShowMask.value.set(mask[0] || 0, mask[1] || 0, mask[2] || 0);
    mesh.visible = true;
  }

  _updatePolyLineGeometry() {
    if (!this.polyPoints || this.polyPoints.length < 2) {
      this.polyLine.visible = false;
      return;
    }
    const visiblePts = [];
    const m = this.morphProgress;
    for (let k = 0; k < this.polyPoints.length; k++) {
      const idx = this.polyPoints[k].index;
      if (idx >= this.visibleCount) continue;
      const i3 = idx * 3;
      const x = this.posFrom[i3] + (this.posTo[i3] - this.posFrom[i3]) * m;
      const y = this.posFrom[i3 + 1] + (this.posTo[i3 + 1] - this.posFrom[i3 + 1]) * m;
      const z = this.posFrom[i3 + 2] + (this.posTo[i3 + 2] - this.posFrom[i3 + 2]) * m;
      visiblePts.push(x, y, z + 0.08);
    }
    if (visiblePts.length < 6) {
      this.polyLine.visible = false;
      return;
    }
    this.polyLineGeom.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(visiblePts, 3)
    );
    this.polyLineGeom.computeBoundingSphere();
    this.polyLine.visible = true;
  }

  _snapshotCurrentPosToFrom() {
    const m = this.morphProgress;
    if (m >= 0.999) {
      this.posFrom.set(this.posTo);
    } else {
      const len = this.posTo.length;
      for (let i = 0; i < len; i++) {
        this.posFrom[i] = this.posFrom[i] + (this.posTo[i] - this.posFrom[i]) * m;
      }
    }
    this.geometry.attributes.aPosFrom.needsUpdate = true;
  }

  setGeometryLayout(
    { spiralMode, elevationMode, elevationScale, modulus, piApprox },
    animate = true
  ) {
    if (spiralMode !== undefined) this.spiralMode = spiralMode;
    if (elevationMode !== undefined) this.elevationMode = elevationMode;
    if (elevationScale !== undefined) this.elevationScale = elevationScale;
    if (modulus !== undefined) this.modulus = modulus;
    if (piApprox !== undefined) this.piApprox = piApprox;

    this._snapshotCurrentPosToFrom();

    computeSpiralPositions(
      this.dataset,
      this.spiralMode,
      this.elevationMode,
      this.elevationScale,
      this.modulus,
      this.posTo,
      this.piApprox
    );
    this.geometry.attributes.position.needsUpdate = true;

    if (animate) {
      this.morphProgress = 0.0;
      this.morphStartTime = performance.now();
      this.material.uniforms.uMorph.value = 0.0;
    } else {
      this.posFrom.set(this.posTo);
      this.geometry.attributes.aPosFrom.needsUpdate = true;
      this.morphProgress = 1.0;
      this.material.uniforms.uMorph.value = 1.0;
    }

    this._updatePolyLineGeometry();
    this._rebuildForecastOverlay();
  }

  setVisualStyle({ colorMode, modulus, familyFlag, polyPoints }) {
    if (colorMode !== undefined) this.colorMode = colorMode;
    if (modulus !== undefined) this.modulus = modulus;
    if (familyFlag !== undefined) this.familyFlag = familyFlag;
    if (polyPoints !== undefined) {
      this.polyPoints = polyPoints || [];
      this.polyIndexSet =
        this.polyPoints.length > 0
          ? new Set(this.polyPoints.map((pt) => pt.index))
          : null;
    }

    const res = computeVisualAttributes(this.dataset, {
      colorMode: this.colorMode,
      modulus: this.modulus,
      familyFlag: this.familyFlag,
      polyIndexSet: this.polyIndexSet,
      colorsOut: this.colors,
      sizesOut: this.sizes,
      alphasOut: this.alphas,
    });

    this.geometry.attributes.aColor.needsUpdate = true;
    this.geometry.attributes.aSize.needsUpdate = true;
    this.geometry.attributes.aAlpha.needsUpdate = true;
    this._updatePolyLineGeometry();
    return res;
  }

  setVisibleCount(n) {
    this.visibleCount = Math.max(1, Math.min(this.count, Math.round(n)));
    this.material.uniforms.uVisibleCount.value = this.visibleCount;
    if (this.polyPoints.length > 0) this._updatePolyLineGeometry();
  }

  setPointSize(val) {
    this.material.uniforms.uPointSize.value = val;
  }

  setGlowMode(enabled) {
    this.glowMode = enabled;
    this.material.uniforms.uGlow.value = enabled ? 0.52 : 0.08;
    this.material.blending = enabled ? THREE.AdditiveBlending : THREE.NormalBlending;
    this.material.needsUpdate = true;
  }

  setGuidesVisible(visible) {
    this.guideGroup.visible = visible;
  }

  setAutoRotate(enabled) {
    this.autoRotate = enabled;
    this.controls.autoRotate = enabled;
    this.controls.autoRotateSpeed = 0.65;
  }

  setSelectedIndex(idx) {
    this.selectedIndex = idx;
    this.material.uniforms.uSelectedIndex.value = idx;
  }

  getPrimeWorldPosition(idx) {
    if (idx < 0 || idx >= this.count) return new THREE.Vector3(0, 0, 0);
    const i3 = idx * 3;
    const m = this.morphProgress;
    return new THREE.Vector3(
      this.posFrom[i3] + (this.posTo[i3] - this.posFrom[i3]) * m,
      this.posFrom[i3 + 1] + (this.posTo[i3 + 1] - this.posFrom[i3 + 1]) * m,
      this.posFrom[i3 + 2] + (this.posTo[i3 + 2] - this.posFrom[i3 + 2]) * m
    );
  }

  flyTo(positionVec, targetVec = new THREE.Vector3(0, 0, 0), durationMs = 950) {
    this.cameraAnim = {
      startTime: performance.now(),
      duration: durationMs,
      fromPos: this.camera.position.clone(),
      toPos: positionVec.clone(),
      fromTarget: this.controls.target.clone(),
      toTarget: targetVec.clone(),
    };
  }

  flyToPrime(idx, zoomDistance = 24) {
    if (idx < 0 || idx >= this.count) return;
    const target = this.getPrimeWorldPosition(idx);
    // Approach along current camera viewing direction (or clean Z offset if flat)
    const dir = this.camera.position.clone().sub(this.controls.target);
    if (dir.lengthSq() < 0.01) dir.set(0, 0, 1);
    dir.normalize();
    const toPos = target.clone().addScaledVector(dir, zoomDistance);
    this.flyTo(toPos, target, 850);
  }

  resetCamera(is3D = false) {
    if (is3D) {
      this.flyTo(new THREE.Vector3(0, -172, 145), new THREE.Vector3(0, 0, 0), 900);
    } else {
      this.flyTo(new THREE.Vector3(0, 0, 268), new THREE.Vector3(0, -6, 0), 900);
    }
  }

  captureScreenshot() {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL("image/png");
  }

  _pickPrimeAtClient(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointer, this.camera);
    const ray = this.raycaster.ray;
    const ox = ray.origin.x;
    const oy = ray.origin.y;
    const oz = ray.origin.z;
    const dx = ray.direction.x;
    const dy = ray.direction.y;
    const dz = ray.direction.z;

    const m = this.morphProgress;
    const posFrom = this.posFrom;
    const posTo = this.posTo;
    const alphas = this.alphas;
    const limit = this.visibleCount;
    const hasFilter = this.familyFlag !== 0 || (this.polyIndexSet && this.polyIndexSet.size > 0);

    // Angular radius squared threshold in radians^2 (corresponds to ~13px pick cone)
    const maxAngleSq = 0.00024;
    let bestIdx = -1;
    let bestScore = maxAngleSq;

    for (let i = 0; i < limit; i++) {
      const i3 = i * 3;
      const px = m >= 0.999 ? posTo[i3] : posFrom[i3] + (posTo[i3] - posFrom[i3]) * m;
      const py = m >= 0.999 ? posTo[i3 + 1] : posFrom[i3 + 1] + (posTo[i3 + 1] - posFrom[i3 + 1]) * m;
      const pz = m >= 0.999 ? posTo[i3 + 2] : posFrom[i3 + 2] + (posTo[i3 + 2] - posFrom[i3 + 2]) * m;

      const vx = px - ox;
      const vy = py - oy;
      const vz = pz - oz;

      const t = vx * dx + vy * dy + vz * dz;
      if (t <= 0.1) continue;

      const cx = vx - dx * t;
      const cy = vy - dy * t;
      const cz = vz - dz * t;
      const perpSq = cx * cx + cy * cy + cz * cz;
      let score = perpSq / (t * t);

      // Strongly prioritize illuminated stars when a filter or polynomial is active
      if (hasFilter && alphas[i] < 0.4) {
        score *= 9.0;
      }

      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    return bestIdx;
  }

  _bindEvents() {
    const dom = this.renderer.domElement;

    // Two-finger horizontal/diagonal trackpad swipe -> smooth screen-space pan;
    // pinch (ctrlKey) and vertical scroll -> zoom directly toward cursor via OrbitControls!
    dom.addEventListener(
      "wheel",
      (e) => {
        if (!e.ctrlKey && Math.abs(e.deltaX) > 0 && Math.abs(e.deltaX) >= Math.abs(e.deltaY) * 0.35) {
          e.preventDefault();
          e.stopImmediatePropagation();
          this.panByScreenDelta(e.deltaX * 0.95, e.deltaY * 0.95);
        }
      },
      { passive: false, capture: true }
    );

    dom.addEventListener("pointerdown", (e) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
    });

    dom.addEventListener("pointermove", (e) => {
      const now = performance.now();
      if (now - this.lastHoverCheck < 28) return;
      this.lastHoverCheck = now;

      // Skip hover raycast while actively dragging
      if (e.buttons !== 0) return;

      const idx = this._pickPrimeAtClient(e.clientX, e.clientY);
      if (idx !== this.hoverIndex) {
        this.hoverIndex = idx;
        this.material.uniforms.uHoverIndex.value = idx;
        dom.style.cursor = idx !== -1 ? "pointer" : "grab";
        if (this.callbacks.onHover) this.callbacks.onHover(idx);
      }
    });

    dom.addEventListener("pointerup", (e) => {
      const moveDist = Math.hypot(
        e.clientX - this.pointerDownPos.x,
        e.clientY - this.pointerDownPos.y
      );
      if (moveDist > 5) return; // Was an orbit/pan drag, not a click

      const idx = this._pickPrimeAtClient(e.clientX, e.clientY);
      if (idx !== -1) {
        this.setSelectedIndex(idx);
        if (this.callbacks.onSelect) this.callbacks.onSelect(idx);
      }
    });

    dom.addEventListener("dblclick", (e) => {
      const idx = this._pickPrimeAtClient(e.clientX, e.clientY);
      if (idx !== -1) {
        this.setSelectedIndex(idx);
        this.flyToPrime(idx, 18);
        if (this.callbacks.onSelect) this.callbacks.onSelect(idx);
      }
    });

    this._onResize = () => {
      const w = this.container.clientWidth;
      const h = Math.max(1, this.container.clientHeight);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    };
    window.addEventListener("resize", this._onResize);
  }

  _startLoop() {
    const animate = (now) => {
      requestAnimationFrame(animate);

      this.material.uniforms.uTime.value = now * 0.001;
      if (this.forecastPointsMat) {
        this.forecastPointsMat.uniforms.uTime.value = now * 0.001;
      }

      // Update GPU geometry morph
      if (this.morphProgress < 1.0) {
        const raw = Math.min(1, (now - this.morphStartTime) / this.morphDuration);
        this.morphProgress = easeInOutCubic(raw);
        this.material.uniforms.uMorph.value = this.morphProgress;
        if (this.polyPoints.length > 0) this._updatePolyLineGeometry();
      }

      // Update camera fly-to
      if (this.cameraAnim) {
        const raw = Math.min(
          1,
          (now - this.cameraAnim.startTime) / this.cameraAnim.duration
        );
        const eased = easeInOutCubic(raw);
        this.camera.position.lerpVectors(
          this.cameraAnim.fromPos,
          this.cameraAnim.toPos,
          eased
        );
        this.controls.target.lerpVectors(
          this.cameraAnim.fromTarget,
          this.cameraAnim.toTarget,
          eased
        );
        if (raw >= 1) this.cameraAnim = null;
      }

      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    };

    requestAnimationFrame(animate);
  }
}
