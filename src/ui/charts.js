// Live Mathematical Analytics Charts (HiDPI Canvas 2D)

function prepCanvas(canvas, heightCss) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const wCss = Math.max(220, canvas.clientWidth || 276);
  canvas.width = Math.round(wCss * dpr);
  canvas.height = Math.round(heightCss * dpr);
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, wCss, heightCss);
  return { ctx, w: wCss, h: heightCss };
}

export function renderGapChart(canvas, dataset, visibleCount) {
  const { ctx, w, h } = prepCanvas(canvas, 128);
  const maxGapBin = 48; // gaps 2..48
  const numBins = maxGapBin / 2;
  const counts = new Uint32Array(numBins);

  const limit = Math.min(visibleCount, dataset.count);
  let maxVal = 1;
  for (let i = 1; i < limit; i++) {
    const g = dataset.gapAfter[i];
    if (g >= 2 && g <= maxGapBin && (g & 1) === 0) {
      const b = (g >> 1) - 1;
      counts[b]++;
      if (counts[b] > maxVal) maxVal = counts[b];
    }
  }

  const padL = 24;
  const padR = 8;
  const padT = 14;
  const padB = 22;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const barW = plotW / numBins;

  // Baseline
  ctx.strokeStyle = "rgba(148,163,184,0.22)";
  ctx.beginPath();
  ctx.moveTo(padL, padT + plotH);
  ctx.lineTo(w - padR, padT + plotH);
  ctx.stroke();

  for (let b = 0; b < numBins; b++) {
    const gap = (b + 1) * 2;
    const bh = (counts[b] / maxVal) * plotH;
    const x = padL + b * barW + 1;
    const y = padT + plotH - bh;
    const isMult6 = gap % 6 === 0;

    ctx.fillStyle = isMult6 ? "#38bdf8" : gap === 2 ? "#ff5c8a" : "rgba(148, 163, 184, 0.55)";
    ctx.fillRect(x, y, Math.max(2, barW - 2), bh);

    if (gap === 2 || gap % 6 === 0) {
      ctx.fillStyle = isMult6 ? "#7dd3fc" : "#fda4af";
      ctx.font = "10px ui-monospace, SFMono-Regular, monospace";
      ctx.textAlign = "center";
      ctx.fillText(String(gap), x + barW * 0.45, h - 6);
    }
  }

  // Max label
  ctx.fillStyle = "rgba(148,163,184,0.75)";
  ctx.font = "9px ui-monospace, SFMono-Regular, monospace";
  ctx.textAlign = "left";
  ctx.fillText(`peak ${maxVal.toLocaleString()}`, padL + 2, 10);
  ctx.textAlign = "right";
  ctx.fillStyle = "#7dd3fc";
  ctx.fillText("6k peaks highlighted", w - padR, 10);
}

export function renderChebyshevChart(canvas, dataset, visibleCount) {
  const { ctx, w, h } = prepCanvas(canvas, 118);
  const limit = Math.max(4, Math.min(visibleCount, dataset.count));
  const diff = dataset.chebyshevDiff;

  const samples = 140;
  const vals = new Float32Array(samples);
  let minV = 0;
  let maxV = 10;

  for (let s = 0; s < samples; s++) {
    const idx = Math.min(limit - 1, Math.floor((s / (samples - 1)) * (limit - 1)));
    const v = diff[idx];
    vals[s] = v;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }

  const padL = 30;
  const padR = 8;
  const padT = 14;
  const padB = 18;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const span = Math.max(1, maxV - minV);
  const toY = (v) => padT + plotH - ((v - minV) / span) * plotH;
  const zeroY = toY(0);

  // Zero line
  ctx.strokeStyle = "rgba(251, 191, 36, 0.45)";
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(padL, zeroY);
  ctx.lineTo(w - padR, zeroY);
  ctx.stroke();
  ctx.setLineDash([]);

  // Filled area under curve
  ctx.beginPath();
  ctx.moveTo(padL, zeroY);
  for (let s = 0; s < samples; s++) {
    const x = padL + (s / (samples - 1)) * plotW;
    ctx.lineTo(x, toY(vals[s]));
  }
  ctx.lineTo(w - padR, zeroY);
  ctx.closePath();
  const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
  grad.addColorStop(0, "rgba(34, 211, 238, 0.38)");
  grad.addColorStop(1, "rgba(34, 211, 238, 0.04)");
  ctx.fillStyle = grad;
  ctx.fill();

  // Line stroke
  ctx.strokeStyle = "#22d3ee";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let s = 0; s < samples; s++) {
    const x = padL + (s / (samples - 1)) * plotW;
    const y = toY(vals[s]);
    if (s === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Axis labels
  ctx.fillStyle = "rgba(148,163,184,0.8)";
  ctx.font = "9px ui-monospace, SFMono-Regular, monospace";
  ctx.textAlign = "right";
  ctx.fillText(`+${maxV}`, padL - 4, padT + 6);
  ctx.fillText("0", padL - 4, Math.min(h - 4, zeroY + 3));

  const latest = diff[limit - 1];
  ctx.textAlign = "left";
  ctx.fillStyle = latest >= 0 ? "#22d3ee" : "#fbbf24";
  ctx.fillText(
    `3 mod 4 leads by ${latest >= 0 ? "+" : ""}${latest}`,
    padL + 4,
    10
  );
}

export function renderPntChart(canvas, dataset, visibleCount) {
  const { ctx, w, h } = prepCanvas(canvas, 118);
  const limit = Math.max(10, Math.min(visibleCount, dataset.count));
  const { primes, liValues } = dataset;

  const samples = 130;
  const liErr = new Float32Array(samples);
  const xLogErr = new Float32Array(samples);
  let maxErr = 5;

  for (let s = 0; s < samples; s++) {
    const idx = Math.max(2, Math.min(limit - 1, Math.floor((s / (samples - 1)) * (limit - 1))));
    const p = primes[idx];
    const pi = idx + 1;
    const eLi = Math.abs(liValues[idx] - pi);
    const eXl = Math.abs(pi - p / Math.log(p));
    liErr[s] = eLi;
    xLogErr[s] = eXl;
    if (eLi > maxErr) maxErr = eLi;
    if (eXl > maxErr) maxErr = eXl;
  }

  const padL = 34;
  const padR = 8;
  const padT = 16;
  const padB = 16;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const toY = (v) => padT + plotH - (v / maxErr) * plotH;

  // Baseline
  ctx.strokeStyle = "rgba(148,163,184,0.2)";
  ctx.beginPath();
  ctx.moveTo(padL, padT + plotH);
  ctx.lineTo(w - padR, padT + plotH);
  ctx.stroke();

  // |pi(x) - x/ln(x)| curve (amber)
  ctx.strokeStyle = "#fb923c";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let s = 0; s < samples; s++) {
    const x = padL + (s / (samples - 1)) * plotW;
    const y = toY(xLogErr[s]);
    if (s === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // |li(x) - pi(x)| curve (emerald-cyan — vastly tighter!)
  ctx.strokeStyle = "#34d399";
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  for (let s = 0; s < samples; s++) {
    const x = padL + (s / (samples - 1)) * plotW;
    const y = toY(liErr[s]);
    if (s === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  ctx.font = "9px ui-monospace, SFMono-Regular, monospace";
  ctx.fillStyle = "rgba(148,163,184,0.8)";
  ctx.textAlign = "right";
  ctx.fillText(Math.round(maxErr).toLocaleString(), padL - 4, padT + 6);
  ctx.fillText("0", padL - 4, padT + plotH);

  ctx.textAlign = "left";
  ctx.fillStyle = "#fb923c";
  ctx.fillText("|π − x/ln x|", padL + 4, 10);
  ctx.fillStyle = "#34d399";
  ctx.fillText("|Li − π|", padL + 82, 10);
}

// Lemke Oliver–Soundararajan (2016) Last-Digit Transition Bias Heatmap
export function renderLastDigitMatrix(canvas, dataset, visibleCount) {
  const { ctx, w, h } = prepCanvas(canvas, 134);
  const digits = [1, 3, 7, 9];
  const mapD = { 1: 0, 3: 1, 7: 2, 9: 3 };
  const mat = [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ];
  const rowTotals = [0, 0, 0, 0];

  const { primes } = dataset;
  const limit = Math.min(visibleCount, dataset.count);
  for (let i = 3; i < limit - 1; i++) {
    const a = mapD[primes[i] % 10];
    const b = mapD[primes[i + 1] % 10];
    if (a !== undefined && b !== undefined) {
      mat[a][b]++;
      rowTotals[a]++;
    }
  }

  const padL = 34;
  const padT = 22;
  const cellW = Math.floor((w - padL - 10) / 4);
  const cellH = Math.floor((h - padT - 8) / 4);

  ctx.font = "10px ui-monospace, SFMono-Regular, monospace";
  ctx.fillStyle = "rgba(148,163,184,0.9)";
  ctx.textAlign = "center";

  // Column headers
  for (let c = 0; c < 4; c++) {
    ctx.fillText(`→${digits[c]}`, padL + c * cellW + cellW / 2, 14);
  }

  for (let r = 0; r < 4; r++) {
    ctx.fillStyle = "rgba(148,163,184,0.9)";
    ctx.textAlign = "right";
    ctx.fillText(`…${digits[r]}`, padL - 6, padT + r * cellH + cellH / 2 + 3);

    for (let c = 0; c < 4; c++) {
      const pct = rowTotals[r] > 0 ? (mat[r][c] / rowTotals[r]) * 100 : 25;
      const x = padL + c * cellW + 2;
      const y = padT + r * cellH + 2;

      // Color relative to 25% random expectation: blue/purple below 25%, warm coral/gold above
      const dev = (pct - 25) / 10; // roughly -0.9 to +0.9
      let bg;
      if (dev < 0) {
        const a = Math.min(0.85, 0.16 + Math.abs(dev) * 0.72);
        bg = `rgba(99, 102, 241, ${a.toFixed(2)})`;
      } else {
        const a = Math.min(0.85, 0.16 + dev * 0.72);
        bg = `rgba(20, 184, 166, ${a.toFixed(2)})`;
      }

      ctx.fillStyle = bg;
      ctx.fillRect(x, y, cellW - 4, cellH - 4);

      if (r === c) {
        ctx.strokeStyle = "rgba(244, 63, 94, 0.65)";
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, cellW - 5, cellH - 5);
      }

      ctx.fillStyle = "#f8fafc";
      ctx.textAlign = "center";
      ctx.fillText(`${pct.toFixed(1)}%`, x + (cellW - 4) / 2, y + (cellH - 4) / 2 + 3);
    }
  }
}

// 1,000-Prime Backtest Comparison Bar Chart (Avg Candidates Needed to Hit Next Prime)
export function renderBacktestChart(canvas, results, activeMod = 210) {
  const { ctx, w, h } = prepCanvas(canvas, 148);
  if (!results || results.length === 0) return;

  const padL = 62;
  const padR = 72;
  const padT = 10;
  const padB = 8;
  const plotW = Math.max(60, w - padL - padR);
  const rowH = (h - padT - padB) / results.length;
  const maxAvg = results[0].avgTests || 14;

  ctx.font = "10px ui-monospace, SFMono-Regular, monospace";

  results.forEach((r, idx) => {
    const y = padT + idx * rowH;
    const barH = Math.max(8, rowH - 8);
    const barY = y + (rowH - barH) / 2;
    const bw = (r.avgTests / maxAvg) * plotW;
    const isActive = r.mod === activeMod;

    // Label on left
    ctx.textAlign = "right";
    ctx.fillStyle = isActive ? "#fef08a" : "#94a3b8";
    ctx.fillText(r.short, padL - 7, barY + barH - 2);

    // Track background
    ctx.fillStyle = "rgba(148, 163, 184, 0.1)";
    ctx.fillRect(padL, barY, plotW, barH);

    // Value bar (shorter = fewer tests = better!)
    ctx.fillStyle = isActive
      ? "#fbbf24"
      : idx === 0
        ? "rgba(244, 63, 94, 0.65)"
        : "rgba(56, 189, 248, 0.72)";
    ctx.fillRect(padL, barY, Math.max(3, bw), barH);

    // Readout on right: avg tests + Top-3 %
    ctx.textAlign = "left";
    ctx.fillStyle = isActive ? "#fde68a" : "#cbd5e1";
    ctx.fillText(
      `${r.avgTests.toFixed(1)}t · ${r.top3Pct.toFixed(0)}%`,
      padL + plotW + 6,
      barY + barH - 2
    );
  });
}
