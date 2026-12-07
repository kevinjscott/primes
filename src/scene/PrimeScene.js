import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  computeIntegerSpiralPoint,
  computeSpiralPositions,
  computeVisualAttributes,
} from "../math/spirals.js";
import { getDeepScaleDataset, getVoidGhostDataset } from "../math/deepScale.js";
import {
  BASICS_FRAGMENT_SHADER,
  BASICS_VERTEX_SHADER,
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
    this._initBasicsOverlay();
    this._initRadiansOverlay();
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

  _initBasicsOverlay() {
    this.basicsGroup = new THREE.Group();
    this.basicsGroup.visible = false;
    this.basicsActive = false;
    this.basicsPrimePositions = null;
    this.basicsPrimeCount = 0;
    this.basicsPointsMat = null;
    this._labelTexCache = new Map();
    this._savedGuidesVisible = true;
    this.scene.add(this.basicsGroup);
  }

  _makeTextSprite(
    text,
    {
      color = "#e2e8f0",
      bg = null,
      border = null,
      fontSize = 30,
      worldHeight = 4.6,
      bold = true,
    } = {}
  ) {
    const key = `${text}|${color}|${bg || ""}|${border || ""}|${fontSize}|${bold ? 1 : 0}`;
    let entry = this._labelTexCache.get(key);
    if (!entry) {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      const font = `${bold ? "700" : "500"} ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
      ctx.font = font;
      const metrics = ctx.measureText(text);
      const padX = bg ? Math.round(fontSize * 0.45) : Math.round(fontSize * 0.18);
      const padY = bg ? Math.round(fontSize * 0.28) : Math.round(fontSize * 0.16);
      const w = Math.ceil(metrics.width + padX * 2);
      const h = Math.ceil(fontSize * 1.24 + padY * 2);
      canvas.width = Math.max(4, w);
      canvas.height = Math.max(4, h);

      ctx.font = font;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      if (bg) {
        const r = Math.min(h * 0.42, 12);
        ctx.beginPath();
        ctx.roundRect(1.5, 1.5, w - 3, h - 3, r);
        ctx.fillStyle = bg;
        ctx.fill();
        if (border) {
          ctx.strokeStyle = border;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      } else {
        ctx.shadowColor = "rgba(3, 7, 18, 0.92)";
        ctx.shadowBlur = 7;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 1;
      }

      ctx.fillStyle = color;
      ctx.fillText(text, w / 2, h / 2 + 1);

      const texture = new THREE.CanvasTexture(canvas);
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.generateMipmaps = false;
      entry = { texture, aspect: w / h };
      this._labelTexCache.set(key, entry);
    }

    const mat = new THREE.SpriteMaterial({
      map: entry.texture,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(worldHeight * entry.aspect, worldHeight, 1);
    return sprite;
  }

  // Spiral Basics Coordinate-System Explorer: 1D number line -> sweep & drop first 6 primes -> full spiral
  setBasicsMode({
    active = false,
    primeCount = 6,
    showComposites = true,
    showGuides = true,
    intro = null,
  } = {}) {
    if (!active) {
      if (this.basicsActive) {
        this.basicsActive = false;
        this.basicsGroup.visible = false;
        this.basicsPrimePositions = null;
        this.basicsPrimeCount = 0;
        this.basicsPointsMat = null;
        if (!this.radiansActive && (!this.deepScalePoints || !this.deepScalePoints.visible)) {
          this.points.visible = true;
        }
        if (!this.radiansActive) {
          this.guideGroup.visible = this._savedGuidesVisible;
        }
      }
      return;
    }

    if (!this.basicsActive) {
      this._savedGuidesVisible = this.guideGroup.visible;
    }
    this.basicsActive = true;
    this.points.visible = false;
    this.guideGroup.visible = false;

    // Dispose transient geometries & materials (cached label textures stay alive)
    while (this.basicsGroup.children.length > 0) {
      const child = this.basicsGroup.children.pop();
      if (child.geometry) child.geometry.dispose();
      if (child.material) child.material.dispose();
    }
    this.basicsPointsMat = null;

    const isIntro = Boolean(intro && (intro.phase === "axis" || intro.phase === "sweep"));
    const count = Math.max(1, Math.min(1000, Math.round(primeCount)));
    const { primes, isComposite } = this.dataset;
    const lastPrime = isIntro ? 13 : primes[count - 1];
    // Lock initial coordinate scale at maxCoord=14 while working with the first 6 primes (2..13)
    const maxCoord = lastPrime <= 13 ? 14 : Math.ceil(lastPrime * 1.08);
    const R_DISK = 80;
    const TWO_PI = Math.PI * 2;
    const toR = (val) => (val / maxCoord) * R_DISK;

    // 1. Concentric Distance Rings (r = const) + Numeric Scale along +X Polar Axis
    let ringStep = 2;
    if (maxCoord > 3600) ringStep = 1000;
    else if (maxCoord > 1800) ringStep = 500;
    else if (maxCoord > 700) ringStep = 250;
    else if (maxCoord > 350) ringStep = 100;
    else if (maxCoord > 160) ringStep = 50;
    else if (maxCoord > 70) ringStep = 25;
    else if (maxCoord > 35) ringStep = 10;
    else if (maxCoord > 16) ringStep = 5;

    const ringMat = new THREE.LineBasicMaterial({
      color: 0x264068,
      transparent: true,
      opacity: isIntro && intro.phase === "axis" ? 0.34 : 0.54,
      depthWrite: false,
    });
    const segs = 128;
    for (let rVal = ringStep; rVal < maxCoord; rVal += ringStep) {
      const rad = toR(rVal);
      if (rad > R_DISK - 1.5) break;
      const pts = [];
      for (let s = 0; s <= segs; s++) {
        const a = (s / segs) * TWO_PI;
        pts.push(new THREE.Vector3(Math.cos(a) * rad, Math.sin(a) * rad, -0.06));
      }
      this.basicsGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), ringMat.clone()));

      // Crisp distance tick label below the +X polar axis (hidden during 1D axis/sweep so 1..13 axis labels stay clean)
      if (!isIntro && rad >= 7.5 && rad <= R_DISK - 4) {
        const lbl = this._makeTextSprite(rVal.toLocaleString(), {
          color: "#93c5fd",
          fontSize: 38,
          worldHeight: 5.0,
          bold: true,
        });
        lbl.position.set(rad, -4.6, 0.1);
        this.basicsGroup.add(lbl);
      }
    }
    ringMat.dispose();

    // Outer Protractor Rim Circle
    {
      const rimPts = [];
      for (let s = 0; s <= segs; s++) {
        const a = (s / segs) * TWO_PI;
        rimPts.push(new THREE.Vector3(Math.cos(a) * R_DISK, Math.sin(a) * R_DISK, -0.05));
      }
      const rimMat = new THREE.LineBasicMaterial({
        color: 0x456b9c,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      });
      this.basicsGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(rimPts), rimMat));
    }

    // 2. Polar Axes & 1..6 Radian Spoke Lines + Rim Angle Labels
    // Subtle Cartesian crosshairs (-X, +Y, -Y)
    {
      const crossMat = new THREE.LineBasicMaterial({
        color: 0x1d3152,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      });
      const crossVerts = [
        -R_DISK, 0, -0.06, 0, 0, -0.06,
        0, -R_DISK, -0.06, 0, R_DISK, -0.06,
      ];
      const crossGeom = new THREE.BufferGeometry();
      crossGeom.setAttribute("position", new THREE.Float32BufferAttribute(crossVerts, 3));
      this.basicsGroup.add(new THREE.LineSegments(crossGeom, crossMat));
    }

    // Bright +X Polar Axis (θ = 0 rad) + Arrowhead
    {
      const axisMat = new THREE.LineBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.86,
        depthWrite: false,
      });
      const axPts = [
        new THREE.Vector3(0, 0, -0.02),
        new THREE.Vector3(R_DISK + 3.2, 0, -0.02),
      ];
      this.basicsGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(axPts), axisMat));

      const arrowPts = [
        new THREE.Vector3(R_DISK + 0.6, 1.5, -0.02),
        new THREE.Vector3(R_DISK + 3.4, 0, -0.02),
        new THREE.Vector3(R_DISK + 0.6, -1.5, -0.02),
      ];
      this.basicsGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(arrowPts), axisMat.clone()));

      // "r = p →" hint near outer bottom-right of polar axis
      const rAxisLbl = this._makeTextSprite(`r = p (0..${maxCoord.toLocaleString()})`, {
        color: "#67e8f9",
        fontSize: 36,
        worldHeight: 4.8,
        bold: true,
      });
      rAxisLbl.position.set(R_DISK * 0.54, -10.8, 0.12);
      this.basicsGroup.add(rAxisLbl);
    }

    // Subtle π/2, π, 3π/2 protractor ticks
    {
      const qTickVerts = [];
      for (const a of [Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
        qTickVerts.push(
          Math.cos(a) * (R_DISK - 1.4),
          Math.sin(a) * (R_DISK - 1.4),
          -0.04,
          Math.cos(a) * (R_DISK + 1.4),
          Math.sin(a) * (R_DISK + 1.4),
          -0.04
        );
      }
      const qGeom = new THREE.BufferGeometry();
      qGeom.setAttribute("position", new THREE.Float32BufferAttribute(qTickVerts, 3));
      this.basicsGroup.add(
        new THREE.LineSegments(
          qGeom,
          new THREE.LineBasicMaterial({ color: 0x3b5984, transparent: true, opacity: 0.7 })
        )
      );
    }

    // Dashed radian spokes (1..6 rad) + rim ticks + angle labels (0..6 rad)
    const RAD_LABELS = [
      { rad: 0, text: "0 rad (0°)", color: "#7dd3fc", dy: 5.5, dx: 11.5 },
      { rad: 1, text: "1 rad (57°)", color: "#e2e8f0", dy: 2.5, dx: 4.5 },
      { rad: 2, text: "2 rad (115°)", color: "#e2e8f0", dy: 2.5, dx: -5.0 },
      { rad: 3, text: "3 rad (172°)", color: "#e2e8f0", dy: 0.8, dx: -12.0 },
      { rad: 4, text: "4 rad (229°)", color: "#e2e8f0", dy: -2.4, dx: -7.5 },
      { rad: 5, text: "5 rad (286°)", color: "#e2e8f0", dy: -2.6, dx: 4.5 },
      { rad: 6, text: "6 rad (344°)", color: "#e2e8f0", dy: -4.5, dx: 12.0 },
    ];

    for (const item of RAD_LABELS) {
      const a = item.rad;
      const ca = Math.cos(a);
      const sa = Math.sin(a);

      // Spoke line (skip 0 rad since bright +X polar axis is already drawn)
      if (a > 0) {
        const spokeGeom = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(0, 0, -0.05),
          new THREE.Vector3(ca * R_DISK, sa * R_DISK, -0.05),
        ]);
        const spokeMat = new THREE.LineDashedMaterial({
          color: 0x324d78,
          dashSize: 2.4,
          gapSize: 2.4,
          transparent: true,
          opacity: 0.52,
          depthWrite: false,
        });
        const spoke = new THREE.Line(spokeGeom, spokeMat);
        spoke.computeLineDistances();
        this.basicsGroup.add(spoke);
      }

      // Outer rim tick mark
      const tickGeom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(ca * (R_DISK - 1.8), sa * (R_DISK - 1.8), -0.02),
        new THREE.Vector3(ca * (R_DISK + 2.2), sa * (R_DISK + 2.2), -0.02),
      ]);
      this.basicsGroup.add(
        new THREE.Line(
          tickGeom,
          new THREE.LineBasicMaterial({
            color: a === 0 ? 0x38bdf8 : 0x64748b,
            transparent: true,
            opacity: a === 0 ? 0.95 : 0.85,
          })
        )
      );

      // Angle label around perimeter
      const lbl = this._makeTextSprite(item.text, {
        color: item.color,
        bg: a === 0 ? "rgba(8, 28, 52, 0.92)" : "rgba(7, 13, 28, 0.84)",
        border: a === 0 ? "rgba(56, 189, 248, 0.72)" : "rgba(148, 163, 184, 0.42)",
        fontSize: 40,
        worldHeight: a === 0 ? 5.8 : 5.2,
        bold: true,
      });
      lbl.position.set(ca * (R_DISK + 7.2) + item.dx, sa * (R_DISK + 7.2) + item.dy, 0.14);
      this.basicsGroup.add(lbl);
    }

    // Origin "(0,0)" label only when it won't crowd the inner primes
    if (!isIntro && count > 5 && count <= 25) {
      const oLbl = this._makeTextSprite("(0, 0)", {
        color: "#67e8f9",
        fontSize: 34,
        worldHeight: 4.2,
        bold: true,
      });
      oLbl.position.set(-7.6, -5.0, 0.12);
      this.basicsGroup.add(oLbl);
    }

    // --- INTRO PHASES: 1D Number Line Build & Circular Sweep-and-Drop of First 6 Primes ---
    if (isIntro) {
      const FIRST_SIX = [2, 3, 5, 7, 11, 13];
      const COMPOSITE_OWNER = { 1: 0, 4: 2, 6: 3, 8: 4, 9: 4, 10: 4, 12: 5 };
      const CRIMSON_X = [0.95, 0.28, 0.38];

      // Emphasize the 1D horizontal +X Number Line with crisp integer ticks 1..13
      const tickVerts = [];
      for (let n = 1; n <= 13; n++) {
        const x = toR(n);
        tickVerts.push(x, -1.6, 0.02, x, 1.6, 0.02);
      }
      const tickGeom = new THREE.BufferGeometry();
      tickGeom.setAttribute("position", new THREE.Float32BufferAttribute(tickVerts, 3));
      this.basicsGroup.add(
        new THREE.LineSegments(
          tickGeom,
          new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.72 })
        )
      );

      const positions = [];
      const colors = [];
      const sizes = [];
      const kinds = [];
      const pushPt = (x, y, z, col, sz, kind) => {
        positions.push(x, y, z);
        colors.push(col[0], col[1], col[2]);
        sizes.push(sz);
        kinds.push(kind);
      };

      // Origin marker
      pushPt(0, 0, 0.1, [0.35, 0.82, 1.0], 8.5, 3.0);

      if (intro.phase === "axis") {
        const maxInt = Math.max(1, Math.min(13, Math.round(intro.maxInt ?? 13)));
        const shownPrimes = [];

        // Subtle "1D Number Line (θ = 0)" callout above the axis
        const axisHeader = this._makeTextSprite("1D Number Line (θ = 0)", {
          color: "#bae6fd",
          bg: "rgba(7, 25, 48, 0.9)",
          border: "rgba(56, 189, 248, 0.7)",
          fontSize: 34,
          worldHeight: 4.8,
          bold: true,
        });
        axisHeader.position.set(R_DISK * 0.52, 14.5, 0.22);
        this.basicsGroup.add(axisHeader);

        for (let n = 1; n <= maxInt; n++) {
          const x = toR(n);
          const isPrime = n >= 2 && isComposite[n] === 0;
          const isNewest = n === maxInt;

          if (isPrime) {
            shownPrimes.push([x, 0, 0.18]);
            pushPt(x, 0, isNewest ? 0.2 : 0.16, [1.0, 0.82, 0.24], isNewest ? 24.0 : 18.0, isNewest ? 2.0 : 1.0);
            const pLbl = this._makeTextSprite(String(n), {
              color: "#fef08a",
              bg: isNewest ? "rgba(42, 27, 4, 0.92)" : null,
              border: isNewest ? "rgba(251, 191, 36, 0.85)" : null,
              fontSize: 40,
              worldHeight: isNewest ? 5.6 : 5.0,
              bold: true,
            });
            pLbl.position.set(x, 6.2, 0.24);
            this.basicsGroup.add(pLbl);
          } else if (showComposites) {
            pushPt(x, 0, 0.12, CRIMSON_X, isNewest ? 17.5 : 14.5, 0.0);
            const cLbl = this._makeTextSprite(String(n), {
              color: "#fb7185",
              fontSize: 30,
              worldHeight: 3.9,
              bold: false,
            });
            cLbl.position.set(x, -5.4, 0.16);
            this.basicsGroup.add(cLbl);
          }
        }

        this.basicsPrimeCount = shownPrimes.length;
        this.basicsPrimePositions = new Float32Array(shownPrimes.length * 3);
        shownPrimes.forEach((pt, idx) => {
          this.basicsPrimePositions[idx * 3] = pt[0];
          this.basicsPrimePositions[idx * 3 + 1] = pt[1];
          this.basicsPrimePositions[idx * 3 + 2] = pt[2];
        });
      } else {
        // intro.phase === "sweep": sweep & drop first 6 primes (and their composites) from 1D axis onto polar spiral!
        const droppedCount = Math.max(0, Math.min(6, intro.droppedCount ?? 0));
        const activeIdx = intro.activeIdx ?? -1;
        const sweepFrac = Math.max(0, Math.min(1, intro.sweepFrac ?? 0));

        this.basicsPrimeCount = 6;
        this.basicsPrimePositions = new Float32Array(6 * 3);

        // Draw faint continuous spiral guide up to the latest dropped prime once at least 2 primes have dropped
        if (showGuides && droppedCount >= 2) {
          const uptoP = FIRST_SIX[droppedCount - 1];
          const curvePts = [];
          const steps = Math.ceil(uptoP * 26);
          for (let s = 0; s <= steps; s++) {
            const t = (s / steps) * uptoP;
            const r = toR(t);
            curvePts.push(new THREE.Vector3(r * Math.cos(t), r * Math.sin(t), 0.01));
          }
          this.basicsGroup.add(
            new THREE.Line(
              new THREE.BufferGeometry().setFromPoints(curvePts),
              new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.34, depthWrite: false })
            )
          );
        }

        // 1. Place Composites (1, 4, 6, 8, 9, 10, 12) as crisp crimson red X marks
        if (showComposites) {
          for (const [nStr, ownerIdx] of Object.entries(COMPOSITE_OWNER)) {
            const n = Number(nStr);
            const r = toR(n);
            if (ownerIdx < droppedCount) {
              // Dropped at polar position (r = n, θ = n rad)
              const x = r * Math.cos(n);
              const y = r * Math.sin(n);
              pushPt(x, y, 0.1, CRIMSON_X, 14.5, 0.0);
              const cLbl = this._makeTextSprite(String(n), {
                color: "#fb7185",
                fontSize: 30,
                worldHeight: 3.8,
                bold: false,
              });
              cLbl.position.set(Math.cos(n) * (r + 4.8), Math.sin(n) * (r + 4.8), 0.16);
              this.basicsGroup.add(cLbl);
            } else if (ownerIdx === activeIdx) {
              // Sweeping smoothly along circle r = n from 0 -> n rad
              const curA = sweepFrac * n;
              const x = r * Math.cos(curA);
              const y = r * Math.sin(curA);
              pushPt(x, y, 0.12, CRIMSON_X, 15.0, 0.0);
              if (showGuides && curA > 0.04) {
                const arcPts = [];
                const arcSegs = Math.max(16, Math.ceil(curA * 18));
                for (let s = 0; s <= arcSegs; s++) {
                  const a = (s / arcSegs) * curA;
                  arcPts.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0.03));
                }
                this.basicsGroup.add(
                  new THREE.Line(
                    new THREE.BufferGeometry().setFromPoints(arcPts),
                    new THREE.LineBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.34, depthWrite: false })
                  )
                );
              }
            } else {
              // Waiting on the 1D +X axis
              pushPt(r, 0, 0.1, CRIMSON_X, 14.0, 0.0);
              const cLbl = this._makeTextSprite(String(n), {
                color: "#fb7185",
                fontSize: 28,
                worldHeight: 3.6,
                bold: false,
              });
              cLbl.position.set(r, -5.2, 0.15);
              this.basicsGroup.add(cLbl);
            }
          }
        }

        // 2. Place the First 6 Primes (dropped / actively sweeping / waiting on 1D axis)
        for (let i = 0; i < 6; i++) {
          const p = FIRST_SIX[i];
          const r = toR(p);

          if (i < droppedCount) {
            // Dropped at (r = p, θ = p rad)
            const x = r * Math.cos(p);
            const y = r * Math.sin(p);
            this.basicsPrimePositions[i * 3] = x;
            this.basicsPrimePositions[i * 3 + 1] = y;
            this.basicsPrimePositions[i * 3 + 2] = 0.16;

            const isJustDropped = activeIdx === -1 && i === droppedCount - 1;
            pushPt(x, y, isJustDropped ? 0.2 : 0.16, [1.0, 0.82, 0.24], isJustDropped ? 24.5 : 18.0, isJustDropped ? 2.0 : 1.0);

            const outDist = r + (isJustDropped ? 9.5 : 6.8);
            const pLbl = this._makeTextSprite(isJustDropped ? `p${i + 1} = ${p} (${p} rad)` : String(p), {
              color: "#fef08a",
              bg: isJustDropped ? "rgba(38, 25, 4, 0.94)" : null,
              border: isJustDropped ? "rgba(251, 191, 36, 0.9)" : null,
              fontSize: isJustDropped ? 38 : 40,
              worldHeight: isJustDropped ? 5.6 : 5.4,
              bold: true,
            });
            pLbl.position.set(Math.cos(p) * outDist, Math.sin(p) * outDist, 0.28);
            this.basicsGroup.add(pLbl);
          } else if (i === activeIdx) {
            // Actively sweeping counterclockwise along circle r = p from 0 -> p rad!
            const curA = sweepFrac * p;
            const x = r * Math.cos(curA);
            const y = r * Math.sin(curA);
            this.basicsPrimePositions[i * 3] = x;
            this.basicsPrimePositions[i * 3 + 1] = y;
            this.basicsPrimePositions[i * 3 + 2] = 0.2;

            // Lift-off ghost marker on the 1D +X axis
            pushPt(r, 0, 0.08, [1.0, 0.85, 0.35], 15.0, 4.0);

            // Glowing circular sweep trail along ring r = p from 0 to curA
            if (curA > 0.02) {
              const trailPts = [];
              const trailSegs = Math.max(24, Math.ceil(curA * 28));
              for (let s = 0; s <= trailSegs; s++) {
                const a = (s / trailSegs) * curA;
                trailPts.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0.09));
              }
              this.basicsGroup.add(
                new THREE.Line(
                  new THREE.BufferGeometry().setFromPoints(trailPts),
                  new THREE.LineBasicMaterial({ color: 0xff4d8d, transparent: true, opacity: 0.95, depthWrite: false })
                )
              );
            }

            // Rotating cyan radius vector from origin to the sweeping prime
            this.basicsGroup.add(
              new THREE.Line(
                new THREE.BufferGeometry().setFromPoints([
                  new THREE.Vector3(0, 0, 0.1),
                  new THREE.Vector3(x, y, 0.1),
                ]),
                new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.95, depthWrite: false })
              )
            );

            // Pulsing sweeping star + single clean non-overlapping live badge
            pushPt(x, y, 0.22, [1.0, 0.9, 0.32], 26.0, 2.0);
            const badgeText =
              sweepFrac >= 0.98
                ? `p${i + 1} = ${p} (${p} rad)`
                : `p = ${p} · ${curA.toFixed(1)} rad`;
            const outDist = r + 10.5;
            const sLbl = this._makeTextSprite(badgeText, {
              color: "#fef08a",
              bg: "rgba(38, 25, 4, 0.94)",
              border: "rgba(251, 191, 36, 0.92)",
              fontSize: 38,
              worldHeight: 5.6,
              bold: true,
            });
            sLbl.position.set(Math.cos(curA) * outDist, Math.sin(curA) * outDist, 0.32);
            this.basicsGroup.add(sLbl);
          } else {
            // Waiting patiently on the 1D +X axis
            this.basicsPrimePositions[i * 3] = r;
            this.basicsPrimePositions[i * 3 + 1] = 0;
            this.basicsPrimePositions[i * 3 + 2] = 0.16;
            pushPt(r, 0, 0.16, [1.0, 0.78, 0.22], 17.0, 1.0);
            const wLbl = this._makeTextSprite(String(p), {
              color: "#fde68a",
              fontSize: 38,
              worldHeight: 4.8,
              bold: true,
            });
            wLbl.position.set(r, 6.0, 0.22);
            this.basicsGroup.add(wLbl);
          }
        }
      }

      const ptGeom = new THREE.BufferGeometry();
      ptGeom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      ptGeom.setAttribute("aColor", new THREE.Float32BufferAttribute(colors, 3));
      ptGeom.setAttribute("aSize", new THREE.Float32BufferAttribute(sizes, 1));
      ptGeom.setAttribute("aKind", new THREE.Float32BufferAttribute(kinds, 1));

      this.basicsPointsMat = new THREE.ShaderMaterial({
        vertexShader: BASICS_VERTEX_SHADER,
        fragmentShader: BASICS_FRAGMENT_SHADER,
        uniforms: {
          uPixelRatio: { value: this.pixelRatio },
          uTime: { value: performance.now() * 0.001 },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.NormalBlending,
      });

      const ptsMesh = new THREE.Points(ptGeom, this.basicsPointsMat);
      ptsMesh.frustumCulled = false;
      this.basicsGroup.add(ptsMesh);
      this.basicsGroup.visible = true;
      return;
    }

    // 3. Continuous Polar Spiral Curve (r = t, θ = t)
    if (showGuides && maxCoord <= 480) {
      const curvePts = [];
      const steps = Math.min(2000, Math.max(120, Math.ceil(lastPrime * 26)));
      for (let s = 0; s <= steps; s++) {
        const t = (s / steps) * lastPrime;
        const r = toR(t);
        curvePts.push(new THREE.Vector3(r * Math.cos(t), r * Math.sin(t), 0.01));
      }
      const fadeOpacity =
        maxCoord <= 50
          ? 0.42
          : Math.max(0.08, 0.42 * (1 - (maxCoord - 50) / 450));
      const curveMat = new THREE.LineBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: fadeOpacity,
        depthWrite: false,
      });
      this.basicsGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(curvePts), curveMat));
    }

    // 4. Active Prime (r = p, θ = p rad) Geometric Vector & Angle Arc Callout
    const compactCallout = toR(lastPrime) < 34;
    if (showGuides && count <= 60) {
      const pR = toR(lastPrime);
      const px = pR * Math.cos(lastPrime);
      const py = pR * Math.sin(lastPrime);

      // Glowing cyan radius vector from origin to latest prime
      const vecGeom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0.08),
        new THREE.Vector3(px, py, 0.08),
      ]);
      const vecMat = new THREE.LineBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.94,
        depthWrite: false,
      });
      this.basicsGroup.add(new THREE.Line(vecGeom, vecMat));

      // Separate "r = p" pill only when there is ample radial room (avoids crowding on p = 2, 3, 5!)
      if (!compactCallout) {
        const ux = px / pR;
        const uy = py / pR;
        const nx = -uy;
        const ny = ux;
        const rLbl = this._makeTextSprite(`r = ${lastPrime}`, {
          color: "#bae6fd",
          bg: "rgba(7, 25, 48, 0.94)",
          border: "rgba(56, 189, 248, 0.8)",
          fontSize: 38,
          worldHeight: 5.6,
          bold: true,
        });
        rLbl.position.set(px * 0.56 + nx * 6.8, py * 0.56 + ny * 6.8, 0.25);
        this.basicsGroup.add(rLbl);
      }

      // Vivid magenta angle sweep arc from 0 rad to θ = p rad
      const arcPts = [];
      const isMultiTurn = lastPrime <= 19;
      const sweepEnd = isMultiTurn ? lastPrime : lastPrime % TWO_PI;
      const arcSegs = Math.max(24, Math.ceil(sweepEnd * 22));
      const rStart = Math.min(7.0, pR * 0.34);
      const rEnd = isMultiTurn
        ? Math.min(18, Math.max(rStart + 2.5, pR * 0.42))
        : Math.min(16, Math.max(8, pR * 0.32));

      for (let s = 0; s <= arcSegs; s++) {
        const frac = s / arcSegs;
        const a = frac * sweepEnd;
        const rad = isMultiTurn ? rStart + (rEnd - rStart) * frac : rEnd;
        arcPts.push(new THREE.Vector3(Math.cos(a) * rad, Math.sin(a) * rad, 0.11));
      }
      const arcMat = new THREE.LineBasicMaterial({
        color: 0xff4d8d,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      });
      this.basicsGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(arcPts), arcMat));

      // Small arrowhead at end of angle arc
      if (arcPts.length >= 2) {
        const tip = arcPts[arcPts.length - 1];
        const prev = arcPts[arcPts.length - 2];
        const tx = tip.x - prev.x;
        const ty = tip.y - prev.y;
        const tLen = Math.hypot(tx, ty) || 1;
        const ux = tx / tLen;
        const uy = ty / tLen;
        const ah = 2.0;
        const aw = 1.0;
        const headPts = [
          new THREE.Vector3(tip.x - ux * ah + uy * aw, tip.y - uy * ah - ux * aw, 0.12),
          tip.clone(),
          new THREE.Vector3(tip.x - ux * ah - uy * aw, tip.y - uy * ah + ux * aw, 0.12),
        ];
        this.basicsGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(headPts), arcMat.clone()));
      }

      // Separate "θ = p rad" pill only when there is ample radial room (avoids overlapping p2=3 & r=3!)
      if (!compactCallout) {
        const lblAngle = isMultiTurn ? lastPrime + 0.45 : sweepEnd * 0.5;
        const lblRad = rEnd + 8.5;
        const thetaLbl = this._makeTextSprite(`θ = ${lastPrime} rad`, {
          color: "#fda4af",
          bg: "rgba(42, 10, 26, 0.94)",
          border: "rgba(255, 77, 141, 0.8)",
          fontSize: 38,
          worldHeight: 5.6,
          bold: true,
        });
        thetaLbl.position.set(Math.cos(lblAngle) * lblRad, Math.sin(lblAngle) * lblRad, 0.26);
        this.basicsGroup.add(thetaLbl);
      }
    }

    // 5. Points Layer: Origin + Composites (Crimson Red X Marks) + Primes
    const positions = [];
    const colors = [];
    const sizes = [];
    const kinds = [];

    const pushPt = (x, y, z, col, sz, kind) => {
      positions.push(x, y, z);
      colors.push(col[0], col[1], col[2]);
      sizes.push(sz);
      kinds.push(kind);
    };

    // Origin marker
    pushPt(0, 0, 0.1, [0.35, 0.82, 1.0], 7.5, 3.0);

    // Composites (1..lastPrime) rendered as crisp crimson red X marks
    if (showComposites) {
      const compSize =
        count <= 10 ? 14.5 : count <= 25 ? 10.5 : count <= 80 ? 7.2 : count <= 300 ? 4.8 : 3.2;
      for (let n = 1; n <= lastPrime; n++) {
        if (n >= 2 && isComposite[n] === 0) continue; // Prime — plotted separately
        const r = toR(n);
        const x = r * Math.cos(n);
        const y = r * Math.sin(n);
        pushPt(x, y, 0.04, [0.95, 0.28, 0.38], compSize, 0.0);

        if (count <= 10) {
          const outR = r + 4.8;
          const cLbl = this._makeTextSprite(String(n), {
            color: "#fb7185",
            fontSize: 30,
            worldHeight: 3.9,
            bold: false,
          });
          cLbl.position.set(Math.cos(n) * outR, Math.sin(n) * outR, 0.15);
          this.basicsGroup.add(cLbl);
        }
      }
    }

    // Precompute crisp mod-44 palette for smooth 20-arm emergence once count > 35
    const coprime44 = [];
    for (let r = 1; r < 44; r++) {
      if (r % 2 !== 0 && r % 11 !== 0) coprime44.push(r);
    }
    const rank44 = new Int32Array(44).fill(-1);
    coprime44.forEach((r, idx) => (rank44[r] = idx));
    const hsl2rgb = (h, s, l) => {
      h = ((h % 1) + 1) % 1;
      const c = (1 - Math.abs(2 * l - 1)) * s;
      const x = c * (1 - Math.abs(((h * 6) % 2) - 1));
      const m = l - c / 2;
      const sec = (h * 6) | 0;
      const rgb =
        sec === 0 ? [c, x, 0] :
        sec === 1 ? [x, c, 0] :
        sec === 2 ? [0, c, x] :
        sec === 3 ? [0, x, c] :
        sec === 4 ? [x, 0, c] : [c, 0, x];
      return [rgb[0] + m, rgb[1] + m, rgb[2] + m];
    };

    // Primes (p_1 .. p_count)
    this.basicsPrimePositions = new Float32Array(count * 3);
    this.basicsPrimeCount = count;

    const basePrimeSize =
      count <= 10 ? 17.5 : count <= 25 ? 13.0 : count <= 60 ? 9.5 : count <= 250 ? 6.4 : 4.5;

    for (let i = 0; i < count; i++) {
      const p = primes[i];
      const r = toR(p);
      const x = r * Math.cos(p);
      const y = r * Math.sin(p);
      this.basicsPrimePositions[i * 3] = x;
      this.basicsPrimePositions[i * 3 + 1] = y;
      this.basicsPrimePositions[i * 3 + 2] = 0.14;

      const isLatest = i === count - 1 && count <= 120;
      let col;
      if (isLatest) {
        col = [1.0, 0.88, 0.28];
      } else if (count <= 35) {
        col = [1.0, 0.78, 0.22];
      } else {
        const rk = rank44[p % 44];
        col = rk >= 0 ? hsl2rgb(0.54 + (rk / 20) * 0.92, 0.88, 0.62) : [1.0, 0.92, 0.55];
      }

      pushPt(x, y, isLatest ? 0.18 : 0.14, col, isLatest ? basePrimeSize * 1.48 : basePrimeSize, isLatest ? 2.0 : 1.0);

      // Crisp number badges on the first handful of primes (single combined pill when compact so zero overlap!)
      if (count <= 25 || isLatest) {
        if (isLatest && count <= 35) {
          const outDist = r + (compactCallout ? 13.0 : count <= 10 ? 9.0 : 7.4);
          const badgeText = compactCallout ? `p${count} = ${p} (r=${p}, θ=${p} rad)` : `p${count} = ${p}`;
          const pLbl = this._makeTextSprite(badgeText, {
            color: "#fef08a",
            bg: "rgba(38, 25, 4, 0.94)",
            border: "rgba(251, 191, 36, 0.92)",
            fontSize: compactCallout ? 36 : 42,
            worldHeight: compactCallout ? 5.6 : 6.2,
            bold: true,
          });
          pLbl.position.set(Math.cos(p) * outDist, Math.sin(p) * outDist, 0.3);
          this.basicsGroup.add(pLbl);
        } else if (count <= 25) {
          const outDist = r + (count <= 10 ? 6.8 : 5.4);
          const pLbl = this._makeTextSprite(String(p), {
            color: "#fde68a",
            fontSize: count <= 10 ? 42 : 34,
            worldHeight: count <= 10 ? 5.8 : 4.5,
            bold: true,
          });
          pLbl.position.set(Math.cos(p) * outDist, Math.sin(p) * outDist, 0.22);
          this.basicsGroup.add(pLbl);
        }
      }
    }

    const ptGeom = new THREE.BufferGeometry();
    ptGeom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    ptGeom.setAttribute("aColor", new THREE.Float32BufferAttribute(colors, 3));
    ptGeom.setAttribute("aSize", new THREE.Float32BufferAttribute(sizes, 1));
    ptGeom.setAttribute("aKind", new THREE.Float32BufferAttribute(kinds, 1));

    this.basicsPointsMat = new THREE.ShaderMaterial({
      vertexShader: BASICS_VERTEX_SHADER,
      fragmentShader: BASICS_FRAGMENT_SHADER,
      uniforms: {
        uPixelRatio: { value: this.pixelRatio },
        uTime: { value: performance.now() * 0.001 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    const ptsMesh = new THREE.Points(ptGeom, this.basicsPointsMat);
    ptsMesh.frustumCulled = false;
    this.basicsGroup.add(ptsMesh);
    this.basicsGroup.visible = true;
  }

  _initRadiansOverlay() {
    this.radiansGroup = new THREE.Group();
    this.radiansGroup.visible = false;
    this.radiansActive = false;
    this.radiansPointsMat = null;
    this.scene.add(this.radiansGroup);
  }

  // Interactive "What Is a Radian?" Unit Circle Visualizer (arc length = θ · r)
  setRadiansMode({ active = false, theta = 1.0 } = {}) {
    if (!active) {
      if (this.radiansActive) {
        this.radiansActive = false;
        this.radiansGroup.visible = false;
        this.radiansPointsMat = null;
        if (!this.basicsActive && (!this.deepScalePoints || !this.deepScalePoints.visible)) {
          this.points.visible = true;
        }
        if (!this.basicsActive) {
          this.guideGroup.visible = this._savedGuidesVisible;
        }
      }
      return;
    }

    if (!this.radiansActive && !this.basicsActive) {
      this._savedGuidesVisible = this.guideGroup.visible;
    }
    this.radiansActive = true;
    this.points.visible = false;
    this.guideGroup.visible = false;

    while (this.radiansGroup.children.length > 0) {
      const child = this.radiansGroup.children.pop();
      if (child.geometry) child.geometry.dispose();
      if (child.material) child.material.dispose();
    }
    this.radiansPointsMat = null;

    const TWO_PI = Math.PI * 2;
    const t = Math.max(0.01, Math.min(TWO_PI, theta));
    const R = 74;

    // Helper: create a crisp 2D annular arc ribbon mesh
    const addArcRibbon = (a0, a1, rIn, rOut, colorHex, opacity, z = 0.08) => {
      const span = Math.max(0, a1 - a0);
      if (span < 0.002) return;
      const segs = Math.max(8, Math.ceil(span * 40));
      const verts = [];
      const indices = [];
      for (let s = 0; s <= segs; s++) {
        const a = a0 + (s / segs) * span;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        verts.push(ca * rIn, sa * rIn, z);
        verts.push(ca * rOut, sa * rOut, z);
        if (s < segs) {
          const b = s * 2;
          indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }
      }
      const geom = new THREE.BufferGeometry();
      geom.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
      geom.setIndex(indices);
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.radiansGroup.add(new THREE.Mesh(geom, mat));
    };

    // Helper: create a crisp thick 2D bar between two points
    const addBar = (x0, y0, x1, y1, halfW, colorHex, opacity, z = 0.09) => {
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy) || 1;
      const nx = (-dy / len) * halfW;
      const ny = (dx / len) * halfW;
      const verts = [
        x0 + nx, y0 + ny, z,
        x0 - nx, y0 - ny, z,
        x1 + nx, y1 + ny, z,
        x1 - nx, y1 - ny, z,
      ];
      const geom = new THREE.BufferGeometry();
      geom.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
      geom.setIndex([0, 1, 2, 1, 3, 2]);
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.radiansGroup.add(new THREE.Mesh(geom, mat));
    };

    // 1. Subtle Background Circle Grid (R/2 inner ring + main unit circle rim + crosshairs)
    const segs = 144;
    for (const [rad, col, op] of [
      [R * 0.5, 0x1c3152, 0.42],
      [R, 0x456b9c, 0.88],
    ]) {
      const pts = [];
      for (let s = 0; s <= segs; s++) {
        const a = (s / segs) * TWO_PI;
        pts.push(new THREE.Vector3(Math.cos(a) * rad, Math.sin(a) * rad, -0.05));
      }
      this.radiansGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: op, depthWrite: false })
        )
      );
    }

    // Crosshair axes
    {
      const crossVerts = [
        -R - 5, 0, -0.06, R + 5, 0, -0.06,
        0, -R - 5, -0.06, 0, R + 5, -0.06,
      ];
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(crossVerts, 3));
      this.radiansGroup.add(
        new THREE.LineSegments(
          g,
          new THREE.LineBasicMaterial({ color: 0x22385c, transparent: true, opacity: 0.65, depthWrite: false })
        )
      );
    }

    // 2. Shaded Pie Wedge from 0 to θ
    {
      const wSegs = Math.max(12, Math.ceil(t * 28));
      const verts = [0, 0, -0.02];
      const indices = [];
      for (let s = 0; s <= wSegs; s++) {
        const a = (s / wSegs) * t;
        verts.push(Math.cos(a) * R, Math.sin(a) * R, -0.02);
        if (s < wSegs) {
          indices.push(0, s + 1, s + 2);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
      g.setIndex(indices);
      this.radiansGroup.add(
        new THREE.Mesh(
          g,
          new THREE.MeshBasicMaterial({
            color: 0xfbbf24,
            transparent: true,
            opacity: 0.13,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
        )
      );
    }

    // 3. Dashed 1..6 rad reference spokes + perimeter tick marks + labels
    const RIM_MARKS = [
      { rad: 0, text: "0 rad (0°)", color: "#7dd3fc", dx: 12.0, dy: 5.5, highlight: true },
      { rad: 1, text: "1 rad (57.3°)", color: "#fde68a", dx: 6.0, dy: 2.5 },
      { rad: 2, text: "2 rad (114.6°)", color: "#cbd5e1", dx: -6.5, dy: 2.5 },
      { rad: Math.PI, text: "π ≈ 3.14 (180°)", color: "#f9a8d4", dx: -14.5, dy: 0.0, isPi: true },
      { rad: 4, text: "4 rad (229°)", color: "#cbd5e1", dx: -8.0, dy: -2.4 },
      { rad: 5, text: "5 rad (286°)", color: "#cbd5e1", dx: 5.0, dy: -2.6 },
      { rad: 6, text: "6 rad (343.8°)", color: "#fda4af", dx: 13.5, dy: -4.8 },
    ];

    // Also tick mark at 3 rad (without colliding with π label)
    for (let rIdx = 1; rIdx <= 6; rIdx++) {
      const ca = Math.cos(rIdx);
      const sa = Math.sin(rIdx);
      const spokeGeom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, -0.04),
        new THREE.Vector3(ca * R, sa * R, -0.04),
      ]);
      const spokeMat = new THREE.LineDashedMaterial({
        color: rIdx === 1 ? 0x5273a8 : 0x2c456e,
        dashSize: 2.4,
        gapSize: 2.4,
        transparent: true,
        opacity: rIdx <= t + 0.02 ? 0.62 : 0.32,
        depthWrite: false,
      });
      const spoke = new THREE.Line(spokeGeom, spokeMat);
      spoke.computeLineDistances();
      this.radiansGroup.add(spoke);

      const tickGeom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(ca * (R - 2.6), sa * (R - 2.6), 0.14),
        new THREE.Vector3(ca * (R + 2.8), sa * (R + 2.8), 0.14),
      ]);
      this.radiansGroup.add(
        new THREE.Line(
          tickGeom,
          new THREE.LineBasicMaterial({
            color: rIdx <= t + 0.01 ? 0xfef08a : 0x64748b,
            transparent: true,
            opacity: 0.9,
          })
        )
      );
    }

    for (const item of RIM_MARKS) {
      const a = item.rad;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const reached = a === 0 || t >= a - 0.03;

      if (item.isPi) {
        const piTick = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(ca * (R - 3.2), sa * (R - 3.2), 0.15),
          new THREE.Vector3(ca * (R + 3.2), sa * (R + 3.2), 0.15),
        ]);
        this.radiansGroup.add(
          new THREE.Line(
            piTick,
            new THREE.LineBasicMaterial({ color: 0xf472b6, transparent: true, opacity: 0.95 })
          )
        );
      }

      const lbl = this._makeTextSprite(item.text, {
        color: reached ? item.color : "#64748b",
        bg: item.highlight
          ? "rgba(8, 28, 52, 0.92)"
          : reached
            ? "rgba(10, 18, 36, 0.88)"
            : "rgba(7, 13, 28, 0.65)",
        border: item.highlight
          ? "rgba(56, 189, 248, 0.72)"
          : item.isPi && reached
            ? "rgba(244, 114, 182, 0.65)"
            : reached
              ? "rgba(148, 163, 184, 0.45)"
              : "rgba(71, 85, 105, 0.25)",
        fontSize: 38,
        worldHeight: item.highlight || item.isPi ? 5.6 : 5.0,
        bold: true,
      });
      lbl.position.set(ca * (R + 7.5) + item.dx, sa * (R + 7.5) + item.dy, 0.18);
      this.radiansGroup.add(lbl);
    }

    // 4. Wrapped Arc Along Circumference: Color-coded 1-radian radius lengths!
    const SEG_COLORS = [
      0xfbbf24, // 0 -> 1 rad: solar gold
      0x38bdf8, // 1 -> 2 rad: electric cyan
      0x34d399, // 2 -> 3 rad: emerald
      0xa78bfa, // 3 -> 4 rad: violet
      0xfb923c, // 4 -> 5 rad: warm orange
      0x22d3ee, // 5 -> 6 rad: bright teal
      0xff4d8d, // 6 -> 2π (0.283 rad remainder!): vivid coral-magenta
    ];

    const fullRads = Math.floor(t);
    for (let k = 0; k < fullRads && k < 6; k++) {
      // Tiny 0.014 rad seam gap between consecutive 1r chunks so each radius length is visibly countable!
      const a0 = k + (k > 0 ? 0.012 : 0);
      const a1 = k + 1 - 0.012;
      addArcRibbon(a0, a1, R - 1.5, R + 1.5, SEG_COLORS[k], 0.95, 0.09);

      // Show "1r", "2r", ... badge along each completed 1-radian arc when θ > 1.35
      if (t > 1.35) {
        const midA = k + 0.5;
        const segLbl = this._makeTextSprite(`${k + 1}r`, {
          color: "#fefce8",
          bg: "rgba(9, 15, 30, 0.86)",
          border: "rgba(254, 240, 138, 0.45)",
          fontSize: 32,
          worldHeight: 4.3,
          bold: true,
        });
        segLbl.position.set(Math.cos(midA) * (R - 7.5), Math.sin(midA) * (R - 7.5), 0.22);
        this.radiansGroup.add(segLbl);
      }
    }

    // Fractional remainder arc (e.g., 0..t if t < 1, or 3..π = +0.14r, or 6..2π = +0.283r)
    const fracStart = Math.min(fullRads, 6);
    if (t - fracStart > 0.008) {
      const col = fracStart === 6 ? 0xff4d8d : SEG_COLORS[Math.min(fracStart, 6)];
      addArcRibbon(
        fracStart + (fracStart > 0 ? 0.012 : 0),
        t,
        R - 1.5,
        R + 1.5,
        col,
        0.96,
        0.1
      );
    }

    // When θ is right around 1 rad (0.85..1.35), highlight "arc length = r" cleanly on the arc!
    if (t >= 0.75 && t <= 1.35) {
      const midA = t * 0.5;
      const arcLbl = this._makeTextSprite(
        Math.abs(t - 1.0) < 0.03 ? "arc length = r" : `arc = ${t.toFixed(2)}·r`,
        {
          color: "#fef08a",
          bg: "rgba(42, 27, 4, 0.94)",
          border: "rgba(251, 191, 36, 0.88)",
          fontSize: 40,
          worldHeight: 5.8,
          bold: true,
        }
      );
      arcLbl.position.set(Math.cos(midA) * (R + 13.5), Math.sin(midA) * (R + 13.5), 0.26);
      this.radiansGroup.add(arcLbl);
    }

    // Highlight the leftover 0.283 rad gap between 6 rad and 2π when θ ≈ 6 rad!
    const showGapCallout = t >= 5.85 && t < TWO_PI - 0.05;
    if (showGapCallout) {
      addArcRibbon(Math.max(t, 6.0), TWO_PI, R - 1.4, R + 1.4, 0xff4d8d, 0.55, 0.08);
      const gapA = 6.14;
      const gapLbl = this._makeTextSprite("0.283 rad gap!", {
        color: "#fda4af",
        bg: "rgba(48, 10, 28, 0.94)",
        border: "rgba(255, 77, 141, 0.85)",
        fontSize: 34,
        worldHeight: 4.8,
        bold: true,
      });
      gapLbl.position.set(Math.cos(gapA) * (R * 0.62), Math.sin(gapA) * (R * 0.62) - 2.0, 0.28);
      this.radiansGroup.add(gapLbl);
    }

    // 5. Base Radius Bar (0 rad, +X axis) & Rotating Terminal Radius Bar (θ)
    addBar(0, 0, R, 0, 1.15, 0x38bdf8, 0.95, 0.11);
    const tipX = Math.cos(t) * R;
    const tipY = Math.sin(t) * R;
    addBar(0, 0, tipX, tipY, 1.15, 0xfde047, 0.95, 0.12);

    // "radius = r" pill along the +X radius bar (above axis when 6-rad gap badge is below)
    {
      const rLbl = this._makeTextSprite("radius = r", {
        color: "#bae6fd",
        bg: "rgba(7, 25, 48, 0.94)",
        border: "rgba(56, 189, 248, 0.8)",
        fontSize: 38,
        worldHeight: 5.4,
        bold: true,
      });
      rLbl.position.set(R * 0.54, showGapCallout ? 7.2 : -7.2, 0.24);
      this.radiansGroup.add(rLbl);
    }

    // 6. Inner Angle Sweep Arc at r = 22 + Angle Badge inside the wedge
    {
      const innerR = 22;
      addArcRibbon(0, t, innerR - 0.75, innerR + 0.75, 0xff4d8d, 0.95, 0.13);

      const deg = ((t * 180) / Math.PI).toFixed(1);
      const angleText =
        Math.abs(t - Math.PI) < 0.015
          ? "θ = π rad (180°)"
          : Math.abs(t - TWO_PI) < 0.02
            ? "θ = 2π rad (360°)"
            : `θ = ${t.toFixed(2)} rad (${deg}°)`;
      const badgeA = t > 4.2 ? 2.25 : Math.max(0.42, t * 0.5);
      const badgeR = t < 0.6 ? 38 : 34;
      const aLbl = this._makeTextSprite(angleText, {
        color: "#fda4af",
        bg: "rgba(42, 10, 26, 0.94)",
        border: "rgba(255, 77, 141, 0.82)",
        fontSize: 38,
        worldHeight: 5.5,
        bold: true,
      });
      aLbl.position.set(Math.cos(badgeA) * badgeR, Math.sin(badgeA) * badgeR, 0.27);
      this.radiansGroup.add(aLbl);
    }

    // 7. Crisp Glowing Control Points: Origin, Start Point (R, 0), and Active Tip (R cos θ, R sin θ)
    {
      const ptGeom = new THREE.BufferGeometry();
      ptGeom.setAttribute(
        "position",
        new THREE.Float32BufferAttribute([0, 0, 0.2, R, 0, 0.2, tipX, tipY, 0.22], 3)
      );
      ptGeom.setAttribute(
        "aColor",
        new THREE.Float32BufferAttribute([0.35, 0.85, 1.0, 0.25, 0.85, 1.0, 1.0, 0.88, 0.28], 3)
      );
      ptGeom.setAttribute("aSize", new THREE.Float32BufferAttribute([10.5, 12.0, 24.0], 1));
      ptGeom.setAttribute("aKind", new THREE.Float32BufferAttribute([3.0, 1.0, 2.0], 1));

      this.radiansPointsMat = new THREE.ShaderMaterial({
        vertexShader: BASICS_VERTEX_SHADER,
        fragmentShader: BASICS_FRAGMENT_SHADER,
        uniforms: {
          uPixelRatio: { value: this.pixelRatio },
          uTime: { value: performance.now() * 0.001 },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.NormalBlending,
      });

      const pts = new THREE.Points(ptGeom, this.radiansPointsMat);
      pts.frustumCulled = false;
      this.radiansGroup.add(pts);
    }

    this.radiansGroup.visible = true;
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
    this._savedGuidesVisible = visible;
    this.guideGroup.visible = this.basicsActive || this.radiansActive ? false : visible;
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

    if (this.radiansActive) {
      return -1;
    }

    if (this.basicsActive && this.basicsPrimePositions && this.basicsPrimeCount > 0) {
      const bPos = this.basicsPrimePositions;
      const maxAngleSq = 0.00055;
      let bestIdx = -1;
      let bestScore = maxAngleSq;
      for (let i = 0; i < this.basicsPrimeCount; i++) {
        const i3 = i * 3;
        const vx = bPos[i3] - ox;
        const vy = bPos[i3 + 1] - oy;
        const vz = bPos[i3 + 2] - oz;
        const t = vx * dx + vy * dy + vz * dz;
        if (t <= 0.1) continue;
        const cx = vx - dx * t;
        const cy = vy - dy * t;
        const cz = vz - dz * t;
        const score = (cx * cx + cy * cy + cz * cz) / (t * t);
        if (score < bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
      return bestIdx;
    }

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
      if (this.basicsPointsMat) {
        this.basicsPointsMat.uniforms.uTime.value = now * 0.001;
      }
      if (this.radiansPointsMat) {
        this.radiansPointsMat.uniforms.uTime.value = now * 0.001;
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
