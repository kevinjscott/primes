export const PRIME_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aPosFrom;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aAlpha;
  attribute float aIndex;

  uniform float uMorph;
  uniform float uPointSize;
  uniform float uPixelRatio;
  uniform float uVisibleCount;
  uniform float uHoverIndex;
  uniform float uSelectedIndex;
  uniform float uTime;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vHighlight;
  varying float vPointSize;

  void main() {
    if (aIndex >= uVisibleCount) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      vAlpha = 0.0;
      vColor = vec3(0.0);
      vHighlight = 0.0;
      vPointSize = 0.0;
      return;
    }

    // Smooth GPU morphing between previous and target spiral geometry
    vec3 pos = mix(aPosFrom, position, uMorph);

    float isSelected = step(abs(aIndex - uSelectedIndex), 0.25);
    float isHovered = step(abs(aIndex - uHoverIndex), 0.25);
    float highlight = max(isSelected, isHovered * 0.85);
    vHighlight = highlight;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    // Gentle fade-in right at the leading growth frontier
    float edgeFade = smoothstep(uVisibleCount, max(0.0, uVisibleCount - 120.0), aIndex);

    float dist = max(1.0, -mvPosition.z);
    // Sub-linear zoom scaling: stays crisp and separated even when deeply zoomed in
    float zoomScale = pow(220.0 / dist, 0.52);
    float basePx = uPointSize * aSize * zoomScale * uPixelRatio;
    float maxPx = (aSize > 1.8 ? 14.0 : 10.5) * uPixelRatio;
    float clampedPx = clamp(basePx, 1.35 * uPixelRatio, maxPx);

    if (highlight > 0.1) {
      float pulse = 1.0 + 0.12 * sin(uTime * 5.2);
      clampedPx = clamp(clampedPx * 2.0, 14.0 * uPixelRatio, 24.0 * uPixelRatio) * pulse;
    }

    gl_PointSize = clampedPx;
    vPointSize = clampedPx;

    vec3 col = aColor;
    if (highlight > 0.1) {
      col = mix(col, vec3(1.0, 0.98, 0.86), 0.82);
    }
    vColor = col;
    vAlpha = highlight > 0.1 ? 1.0 : (aAlpha * edgeFade);
  }
`;

export const PRIME_FRAGMENT_SHADER = /* glsl */ `
  uniform float uGlow;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vHighlight;
  varying float vPointSize;

  void main() {
    if (vAlpha <= 0.004) discard;

    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    // Exact ~1.2px anti-aliasing edge width regardless of zoom level
    float aa = clamp(1.25 / max(vPointSize, 2.0), 0.015, 0.14);

    if (vHighlight > 0.1) {
      // Crisp bright star core + razor-sharp target reticle ring
      float core = 1.0 - smoothstep(0.18 - aa, 0.18 + aa, d);
      float ring = smoothstep(0.35 - aa, 0.35 + aa, d) * (1.0 - smoothstep(0.43 - aa, 0.43 + aa, d));
      float halo = exp(-d * d * 18.0) * 0.32;
      float alpha = clamp(core + ring * 0.95 + halo, 0.0, 1.0);
      vec3 col = mix(vColor, vec3(1.0), core * 0.78 + ring * 0.45);
      gl_FragColor = vec4(col, alpha);
      return;
    }

    // Razor-sharp vector-crisp disc + zoom-attenuated subtle nebula glow
    float radius = mix(0.42, 0.36, clamp(uGlow, 0.0, 1.0));
    float disc = 1.0 - smoothstep(radius - aa, radius + aa, d);
    // Attenuate outer halo on close zoom so individual primes stay crisp, never fuzzy
    float zoomCrisp = clamp(7.5 / max(vPointSize, 1.0), 0.06, 1.0);
    float halo = exp(-d * d * 20.0) * uGlow * zoomCrisp * 0.55;
    float alpha = clamp(disc * 0.96 + halo, 0.0, 1.0) * vAlpha;

    // Crisp specular center highlight without blowing out edges
    vec3 col = vColor + vec3(0.16) * (1.0 - smoothstep(0.0, 0.28, d)) * uGlow * zoomCrisp;
    gl_FragColor = vec4(col, alpha);
  }
`;

export const FORECAST_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aKind;

  uniform float uPixelRatio;
  uniform float uTime;

  varying vec3 vColor;
  varying float vKind;

  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float pulse = 1.0;
    if (aKind >= 1.5 && aKind < 2.5) {
      pulse = 1.0 + 0.1 * sin(uTime * 4.0);
    } else if (aKind >= 2.5 && aKind < 3.5) {
      pulse = 1.0 + 0.16 * sin(uTime * 6.0);
    } else if (aKind >= 3.5) {
      pulse = 1.0 + 0.14 * sin(uTime * 7.5);
    } else if (aKind >= 0.5 && aKind < 1.5) {
      pulse = 1.0 + 0.07 * sin(uTime * 3.5 + position.x * 0.4);
    }

    gl_PointSize = aSize * uPixelRatio * pulse;
    vColor = aColor;
    vKind = aKind;
  }
`;

export const FORECAST_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vKind;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    // Kind 0: Eliminated composite — crisp crimson X mark
    if (vKind < 0.5) {
      float diag1 = abs(uv.x - uv.y);
      float diag2 = abs(uv.x + uv.y);
      float arm = min(diag1, diag2);
      float mask = (1.0 - smoothstep(0.055, 0.095, arm)) * (1.0 - smoothstep(0.28, 0.36, d));
      if (mask < 0.05) discard;
      gl_FragColor = vec4(vColor, mask * 0.78);
      return;
    }

    // Kind 1: Surviving candidate — crisp luminous probability jewel + outer ring
    if (vKind < 1.5) {
      float core = 1.0 - smoothstep(0.16, 0.23, d);
      float ring = smoothstep(0.34, 0.37, d) * (1.0 - smoothstep(0.41, 0.45, d));
      float halo = exp(-d * d * 20.0) * 0.35;
      float alpha = clamp(core * 0.96 + ring * 0.9 + halo, 0.0, 1.0);
      vec3 col = mix(vColor, vec3(1.0, 0.98, 0.85), core * 0.62);
      gl_FragColor = vec4(col, alpha);
      return;
    }

    // Kind 2: Anchor prime p_n — cyan double ring
    if (vKind < 2.5) {
      float core = 1.0 - smoothstep(0.0, 0.16, d);
      float ring1 = smoothstep(0.28, 0.33, d) * (1.0 - smoothstep(0.37, 0.42, d));
      float halo = exp(-d * d * 10.0) * 0.5;
      float alpha = clamp(core + ring1 + halo, 0.0, 1.0);
      vec3 col = mix(vColor, vec3(1.0), core * 0.75);
      gl_FragColor = vec4(col, alpha);
      return;
    }

    // Kind 3: Revealed true next prime — radiant emerald-white supernova burst
    if (vKind < 3.5) {
      float core = 1.0 - smoothstep(0.0, 0.24, d);
      float ring = smoothstep(0.34, 0.39, d) * (1.0 - smoothstep(0.43, 0.48, d));
      float cross = (1.0 - smoothstep(0.025, 0.055, min(abs(uv.x), abs(uv.y)))) * (1.0 - smoothstep(0.15, 0.46, d));
      float halo = exp(-d * d * 9.0) * 0.75;
      float alpha = clamp(core + ring * 0.95 + cross * 0.85 + halo, 0.0, 1.0);
      vec3 col = mix(vColor, vec3(1.0), clamp(core * 0.85 + cross * 0.5, 0.0, 1.0));
      gl_FragColor = vec4(col, alpha);
      return;
    }

    // Kind 4: Hovered candidate lock-on reticle
    float core = 1.0 - smoothstep(0.0, 0.18, d);
    float ring = smoothstep(0.35, 0.39, d) * (1.0 - smoothstep(0.43, 0.47, d));
    float alpha = clamp(core + ring, 0.0, 1.0);
    gl_FragColor = vec4(vec3(1.0, 0.98, 0.9), alpha);
  }
`;

// GPU Cosmic Zoom Shader (2,500 -> 40,000,000 REAL primes in real time)
export const DEEP_SCALE_VERTEX_SHADER = /* glsl */ `
  attribute float aPrime;
  attribute float aAngle;
  attribute vec3 aColor;
  attribute float aTier;
  attribute float aIdx;

  uniform float uMaxP;
  uniform float uPointSize;
  uniform float uPixelRatio;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vHighlight;
  varying float vPointSize;

  void main() {
    if (aPrime > uMaxP) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      vAlpha = 0.0;
      vColor = vec3(0.0);
      vHighlight = 0.0;
      vPointSize = 0.0;
      return;
    }

    // Thin dense inner tier smoothly when zoomed out beyond 2M so center stays razor-sharp
    if (aTier < 0.5 && uMaxP > 2000000.0) {
      float stride = floor(clamp(uMaxP / 1200000.0, 1.0, 32.0));
      if (mod(aIdx, stride) > 0.5) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        gl_PointSize = 0.0;
        vAlpha = 0.0;
        vColor = vec3(0.0);
        vHighlight = 0.0;
        vPointSize = 0.0;
        return;
      }
    }

    float r = (aPrime / uMaxP) * 100.0;
    vec3 pos = vec3(r * cos(aAngle), r * sin(aAngle), 0.0);

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float dist = max(1.0, -mvPosition.z);
    float zoomScale = pow(220.0 / dist, 0.52);
    // Slightly larger dots when zoomed in tightly to small N (e.g. 2,500 primes)
    float densityBoost = uMaxP < 40000.0 ? 1.55 : (uMaxP < 300000.0 ? 1.2 : 1.0);
    float px = clamp(uPointSize * densityBoost * zoomScale * uPixelRatio, 1.45 * uPixelRatio, 10.5 * uPixelRatio);

    gl_PointSize = px;
    vPointSize = px;
    vColor = aColor;
    vAlpha = 0.94;
    vHighlight = 0.0;
  }
`;

// Dark Void X-Ray Composite Ghosts Shader
export const VOID_GHOST_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aColor;
  attribute float aKind;

  uniform vec3 uShowMask; // x = div2, y = div5, z = div71/div11
  uniform float uPixelRatio;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vPointSize;

  void main() {
    float vis = 0.0;
    float sz = 2.0;
    if (aKind < 1.5) {
      vis = uShowMask.x;
      sz = 2.0;
    } else if (aKind < 2.5) {
      vis = uShowMask.y;
      sz = 2.5;
    } else {
      vis = uShowMask.z;
      sz = 3.4;
    }

    if (vis < 0.05) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      vAlpha = 0.0;
      vColor = vec3(0.0);
      vPointSize = 0.0;
      return;
    }

    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float dist = max(1.0, -mvPosition.z);
    float zoomScale = pow(220.0 / dist, 0.5);
    float px = clamp(sz * zoomScale * uPixelRatio, 1.5 * uPixelRatio, 9.0 * uPixelRatio);

    gl_PointSize = px;
    vPointSize = px;
    vColor = aColor;
    vAlpha = vis * (aKind > 2.5 ? 0.95 : 0.72);
  }
`;

export const VOID_GHOST_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vPointSize;

  void main() {
    if (vAlpha <= 0.01) discard;
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    float aa = clamp(1.25 / max(vPointSize, 2.0), 0.02, 0.14);
    float disc = 1.0 - smoothstep(0.36 - aa, 0.36 + aa, d);
    gl_FragColor = vec4(vColor, disc * vAlpha);
  }
`;

// Spiral Basics Coordinate-System Explorer Shader (composites, primes, active spotlight, origin)
export const BASICS_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aKind;

  uniform float uPixelRatio;
  uniform float uTime;

  varying vec3 vColor;
  varying float vKind;
  varying float vPointSize;

  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float dist = max(1.0, -mvPosition.z);
    float zoomScale = pow(245.0 / dist, 0.55);
    float pulse = 1.0;
    if (aKind >= 1.5 && aKind < 2.5) {
      pulse = 1.0 + 0.12 * sin(uTime * 5.0);
    }

    float px = clamp(aSize * zoomScale * uPixelRatio * pulse, 2.0 * uPixelRatio, 36.0 * uPixelRatio);
    gl_PointSize = px;
    vPointSize = px;
    vColor = aColor;
    vKind = aKind;
  }
`;

export const BASICS_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vKind;
  varying float vPointSize;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    float aa = clamp(1.3 / max(vPointSize, 2.5), 0.02, 0.14);

    // Kind 0: Composite integer — crisp crimson red X mark (matching Prime Oracle)
    if (vKind < 0.5) {
      if (vPointSize > 5.5) {
        float diag1 = abs(uv.x - uv.y);
        float diag2 = abs(uv.x + uv.y);
        float arm = min(diag1, diag2);
        float halfW = vPointSize > 11.0 ? 0.058 : 0.082;
        float mask = (1.0 - smoothstep(halfW, halfW + 0.042, arm)) * (1.0 - smoothstep(0.28, 0.37, d));
        if (mask < 0.04) discard;
        float alpha = vPointSize > 11.0 ? 0.88 : 0.64;
        gl_FragColor = vec4(vColor, mask * alpha);
      } else {
        float disc = 1.0 - smoothstep(0.36 - aa, 0.36 + aa, d);
        gl_FragColor = vec4(vColor, disc * 0.40);
      }
      return;
    }

    // Kind 1: Prime star — bright vector-crisp disc + luminous core + subtle halo
    if (vKind < 1.5) {
      float disc = 1.0 - smoothstep(0.34 - aa, 0.34 + aa, d);
      float core = 1.0 - smoothstep(0.0, 0.20, d);
      float halo = exp(-d * d * 18.0) * 0.42;
      float alpha = clamp(disc * 0.96 + halo, 0.0, 1.0);
      vec3 col = mix(vColor, vec3(1.0, 0.99, 0.92), core * 0.55);
      gl_FragColor = vec4(col, alpha);
      return;
    }

    // Kind 2: Latest spotlight prime — pulsing radiant star + crisp outer target ring
    if (vKind < 2.5) {
      float core = 1.0 - smoothstep(0.20 - aa, 0.20 + aa, d);
      float ring = smoothstep(0.35 - aa, 0.35 + aa, d) * (1.0 - smoothstep(0.43 - aa, 0.43 + aa, d));
      float halo = exp(-d * d * 12.0) * 0.58;
      float alpha = clamp(core + ring * 0.95 + halo, 0.0, 1.0);
      vec3 col = mix(vColor, vec3(1.0, 1.0, 0.95), core * 0.78 + ring * 0.35);
      gl_FragColor = vec4(col, alpha);
      return;
    }

    // Kind 3: Origin (0,0) marker — crisp cyan dot
    if (vKind < 3.5) {
      float disc = 1.0 - smoothstep(0.36 - aa, 0.36 + aa, d);
      gl_FragColor = vec4(vColor, disc * 0.95);
      return;
    }

    // Kind 4: Lift-off ghost ring on the 1D axis
    float outer = 1.0 - smoothstep(0.38 - aa, 0.38 + aa, d);
    float inner = 1.0 - smoothstep(0.23 - aa, 0.23 + aa, d);
    gl_FragColor = vec4(vColor, max(0.0, outer - inner) * 0.55);
  }
`;
