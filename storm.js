// Storm sky background, shared with ODEX.
(function storm() {
  const R = Math.random, reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const FLASH_MS = 900;
  // flash curve: a bright first stroke, a dimmer return stroke, a fade (never more than three flashes a second)
  const flashLevel = ms => ms < 0 ? 0 : ms < 60 ? 1 : ms < 140 ? 0.25 : ms < 210 ? 0.85 : ms < FLASH_MS ? 0.85 * (1 - (ms - 210) / (FLASH_MS - 210)) : 0;
  // jagged channel: bend the midpoint of each segment again and again, with side forks
  function bolt(aspect) {
    let pts = [[0.25 + R() * 0.55, -0.02], [0.2 + R() * 0.6, 0.55 + R() * 0.3]];
    let off = 0.12;
    for (let d = 0; d < 6; d++) { const n = [pts[0]]; for (let i = 1; i < pts.length; i++) { const [a, b] = [pts[i - 1], pts[i]];
      n.push([(a[0] + b[0]) / 2 + (R() - 0.5) * off, (a[1] + b[1]) / 2 + (R() - 0.5) * off * 0.4]); n.push(b); } pts = n; off *= 0.55; }
    const forks = [];
    for (let k = 0; k < 2 + Math.floor(R() * 3); k++) { const i = 4 + Math.floor(R() * (pts.length - 8)); let [x, y] = pts[i]; const f = [[x, y]];
      const dir = R() < 0.5 ? -1 : 1; for (let j = 0; j < 6; j++) { x += dir * (0.01 + R() * 0.025); y += 0.012 + R() * 0.02; f.push([x, y]); } forks.push(f); }
    return { pts, forks };
  }
  const start = () => {
    const sc = document.getElementById("scroll"); if (!sc || document.getElementById("storm")) return;
    const cv = document.createElement("canvas"); cv.id = "storm"; sc.prepend(cv);
    const cx = cv.getContext("2d");
    let W = 0, H = 0, layers = [];
    const cloudLayer = (n, ry, alpha, speed, col) => ({ speed, alpha, col, puffs: Array.from({ length: n }, () => ({ x: R(), y: ry[0] + R() * (ry[1] - ry[0]), r: 0.12 + R() * 0.22 })) });
    const size = () => { W = cv.width = Math.round(innerWidth / 2); H = cv.height = Math.round(innerHeight / 2);   // half resolution: soft clouds, far less work
      layers = [cloudLayer(9, [0.0, 0.35], 0.55, 0.000004, "200,178,134"), cloudLayer(8, [0.15, 0.6], 0.45, 0.000007, "146,123,84"), cloudLayer(7, [0.45, 1.0], 0.5, 0.000011, "160,137,97")]; };
    const stars = Array.from({ length: 170 }, () => ({ x: R(), y: R(), r: 0.4 + R() ** 3 * 1.3, p: R() * 6.3, v: 0.4 + R() }));
    // galaxy: stars and a ringed planet. wizard: stars, a crescent moon and gold sparks drifting up
    const night = (now, K) => { const t = reduce ? 0 : now / 1000, u = Math.min(W, H);
      for (const s of stars) { const a = 0.35 + 0.5 * Math.abs(Math.sin(t * s.v * 0.6 + s.p)); cx.fillStyle = `rgba(${K.star},${a})`; cx.beginPath(); cx.arc(s.x * W, s.y * H, s.r, 0, 7); cx.fill(); }
      if (K.kind === "galaxy") { const x = W * 0.8, y = H * 0.24, r = u * 0.09, g = cx.createRadialGradient(x - r * 0.4, y - r * 0.4, 0, x, y, r * 1.1); g.addColorStop(0, "#C9A8FF"); g.addColorStop(0.5, "#7A3FD0"); g.addColorStop(1, "#1D1050"); const ring = (a, b) => { cx.beginPath(); cx.ellipse(x, y, r * 1.9, r * 0.5, -0.4, a, b); cx.lineWidth = r * 0.16; cx.strokeStyle = "rgba(127,212,255,.6)"; cx.stroke(); };
        ring(Math.PI, 2 * Math.PI); cx.fillStyle = g; cx.beginPath(); cx.arc(x, y, r, 0, 7); cx.fill(); ring(0, Math.PI); }
      if (K.kind === "wizard") { const x = W * 0.8, y = H * 0.22, r = u * 0.1, g = cx.createRadialGradient(x, y, r * 0.5, x, y, r * 2.6); g.addColorStop(0, `rgba(${K.glow},.28)`); g.addColorStop(1, `rgba(${K.glow},0)`); cx.fillStyle = g; cx.fillRect(x - r * 3, y - r * 3, r * 6, r * 6);
        cx.fillStyle = `rgb(${K.glow})`; cx.beginPath(); cx.arc(x, y, r, 0.6, 5.1); cx.arc(x + r * 0.42, y - r * 0.12, r * 0.86, 4.75, 0.95, true); cx.fill();
        for (const s of stars.slice(0, 36)) { const k = (t * 0.02 * s.v + s.p) % 1, y2 = (1 - k) * H, x2 = (s.x + Math.sin(t * 0.3 + s.p) * 0.02) * W, z = 2.2 + s.r; cx.fillStyle = `rgba(${K.glow},${0.75 * Math.sin(k * Math.PI)})`; cx.beginPath(); cx.moveTo(x2, y2 - z); cx.lineTo(x2 + z * 0.3, y2); cx.lineTo(x2, y2 + z); cx.lineTo(x2 - z * 0.3, y2); cx.fill(); cx.beginPath(); cx.moveTo(x2 - z, y2); cx.lineTo(x2, y2 + z * 0.3); cx.lineTo(x2 + z, y2); cx.lineTo(x2, y2 - z * 0.3); cx.fill(); } } };
    size(); addEventListener("resize", size);
    let strike = null, nextAt = performance.now() + 2500 + R() * 4000;
    let lastDraw = 0;
    const draw = now => {
      // like Gadget: drifting clouds don't need every frame (about 15 a second); a strike draws every frame
      const busy = strike && now - strike.at < FLASH_MS;
      if (!busy && now - lastDraw < 66 && !(now > nextAt)) { requestAnimationFrame(draw); return; }
      lastDraw = now;
      if (SKY && !SKY.kind) { cx.fillStyle = SKY.mid; cx.fillRect(0, 0, W, H); strike = null; setTimeout(() => requestAnimationFrame(draw), 250); return; }   // plain color, no motion
      const sky = cx.createLinearGradient(0, 0, 0, H); const K = SKY; sky.addColorStop(0, K ? K.top : "#BFA67A"); sky.addColorStop(0.55, K ? K.mid : "#AE966E"); sky.addColorStop(1, K ? K.low : "#A68D63");
      cx.fillStyle = sky; cx.fillRect(0, 0, W, H);
      if (!reduce && now > nextAt && (!SKY || SKY.kind === "storm")) { strike = { at: now, shape: R() < 0.25 ? null : bolt(W / H) }; nextAt = now + 3500 + R() * 7000; }
      const flash = strike ? flashLevel(now - strike.at) : 0;
      layers.forEach((L, i) => { L.now = K ? K.clouds[i] : L.col; }); const starry = K && K.kind !== "storm"; if (starry) night(now, K);
      for (const L of layers) for (const p of L.puffs) {   // drifting clouds, lit from inside during a flash
        const x = (((p.x + now * L.speed) % 1.4) - 0.2) * W, y = p.y * H, r = p.r * Math.max(W, H);
        const g = cx.createRadialGradient(x, y, 0, x, y, r);
        const q = starry ? L.alpha * 0.5 : L.alpha; g.addColorStop(0, `rgba(${L.now},${q})`); g.addColorStop(1, `rgba(${L.now},0)`);
        cx.fillStyle = g; cx.fillRect(x - r, y - r, 2 * r, 2 * r);
        if (flash > 0) { const l = cx.createRadialGradient(x, y, 0, x, y, r); l.addColorStop(0, `rgba(${K ? K.bolt : "227,197,131"},${0.22 * flash})`); l.addColorStop(1, `rgba(${K ? K.bolt : "227,197,131"},0)`); cx.fillStyle = l; cx.fillRect(x - r, y - r, 2 * r, 2 * r); }
      }
      if (flash > 0) {
        cx.fillStyle = `rgba(${K ? K.bolt : "255,240,205"},${flash * (strike.shape ? 0.26 : 0.14)})`; cx.fillRect(0, 0, W, H);
        const s = strike.shape;
        if (s) { const lv = Math.min(1, flash * 1.5), P = pts => { cx.beginPath(); pts.forEach(([a, b], i) => i ? cx.lineTo(a * W, b * H) : cx.moveTo(a * W, b * H)); };
          const [gx, gy] = s.pts[0]; const glow = cx.createRadialGradient(gx * W, gy * H, 0, gx * W, gy * H, W * 0.55);   // the cloud the bolt leaves from lights up
          glow.addColorStop(0, `rgba(${K ? K.bolt : "255,236,170"},${lv * 0.55})`); glow.addColorStop(1, `rgba(${K ? K.bolt : "255,236,170"},0)`); cx.fillStyle = glow; cx.fillRect(0, 0, W, H);
          cx.lineCap = cx.lineJoin = "round";
          for (const f of s.forks) { P(f); cx.strokeStyle = `rgba(${K ? K.bolt : "255,214,10"},${lv * 0.22})`; cx.lineWidth = 6; cx.stroke(); cx.strokeStyle = `rgba(${K ? "255,255,255" : "255,244,200"},${lv * 0.8})`; cx.lineWidth = 1.2; cx.stroke(); }
          P(s.pts); cx.strokeStyle = `rgba(${K ? K.bolt : "255,214,10"},${lv * 0.18})`; cx.lineWidth = 23; cx.stroke(); cx.strokeStyle = `rgba(${K ? K.bolt : "255,226,120"},${lv * 0.4})`; cx.lineWidth = 8; cx.stroke();
          cx.strokeStyle = `rgba(255,255,255,${lv})`; cx.lineWidth = 2.4; cx.stroke(); }
      }
      requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else setTimeout(start, 0);
  addEventListener("hashchange", () => setTimeout(start, 50));
})();
