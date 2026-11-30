# Prime Spiral Observatory

An interactive WebGL / Three.js visualization explorer of the first **100,000 prime numbers** ($p_1 = 2$ through $p_{100,000} = 1,299,709$).

## Features

- **6 GPU-Morphed Spiral Geometries** (keys `1`–`6`):
  - **Polar** $(r = p,\; \theta = p\text{ rad})$ — 44-arm & 710-ray Dirichlet galaxies
  - **Compact Galactic Polar** $(r = \sqrt{p},\; \theta = p\text{ rad})$
  - **Sacks Archimedean Spiral** $(r = \sqrt{p},\; \theta = 2\pi\sqrt{p})$
  - **Ulam Square Lattice Spiral**
  - **Hexagonal Ulam Spiral** ($6k \pm 1$ symmetry)
  - **Golden-Angle Vogel Phyllotaxis Spiral**
- **5 3D Elevation Axes**: Flat 2D, Prime Gap Peaks ($\ln g_n$), Prime Number Theorem Residual ($\text{Li}(p) - \pi(p)$), Modulus Strata ($p \bmod m$), and Chronological Index Vortex.
- **10 Guided Mathematical Expeditions**: Including *Can Spirals Predict the Next Prime?* and *Why the 710 Rays Curve: $\pi$'s Irrational Drift* (with live morphing between True $\pi$, Rational $355/113$, and Rational $22/7$, plus horizon extrapolation to $30\text{M}$).
- **Prime Oracle / Next-Prime Predictor**: Visualizes wheel sieve elimination (up to Mod 2310), PNT + Lemke Oliver–Soundararajan last-digit biases, quadratic highway boosts, live reveal scoring, and a 1,000-prime backtest benchmark.
- **Live Analytics & Prime Inspector**: Click/hover any of the 100k primes for Fermat's two-square decomposition ($p = a^2 + b^2$), neighbor gaps, $\text{Li}(p)$ estimates, Prime Gap Spectrum, Chebyshev's Bias race, PNT error, and Last-Digit Transition Heatmap.
- **Smooth Navigation**: Pinch/scroll directly toward cursor (`zoomToCursor`), 2D Pan / 3D Orbit toggle (`P`), trackpad swipe pan, `WASD` pan, growth playback (`Space`), optional Web Audio sonification, Cinema mode (`H`), and PNG export.

## Quick Start

```bash
bun install
bun run start
```

Then open [http://localhost:4173](http://localhost:4173) in your browser.
