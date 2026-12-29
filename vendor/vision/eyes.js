// Looks at a photo on this device: DINOv2-small turns it into numbers, and a small trainable layer names the problem and finds where it is.
// The layer is trained here from starter.js plus the photos this person has confirmed or corrected. Nothing is sent anywhere.
import * as ort from "./ort.js";
import { STARTER } from "./starter.js";
const S = 224, G = 16, D = 384, here = new URL("./", import.meta.url).href, MEAN = [.485, .456, .406], SD = [.229, .224, .225];
ort.env.wasm.numThreads = 1; ort.env.wasm.wasmPaths = { wasm: here + "ort.wasm" };
let session = null, cls = [], W = [];
const unpack = s => { const b = atob(s), v = new Float32Array(b.length); for (let i = 0; i < b.length; i++) v[i] = (b.charCodeAt(i) << 24 >> 24) / 512; return v; };   // one signed byte per number
const packed = v => { let s = ""; for (const x of v) s += String.fromCharCode(Math.max(-127, Math.min(127, Math.round(x * 512))) & 255); return btoa(s); };
const unit = (v, a, b) => { let n = 0; for (let j = a; j < b; j++) n += v[j] ** 2; n = Math.sqrt(n) || 1; for (let j = a; j < b; j++) v[j] /= n; };
const isOk = c => c.startsWith("ok");
function odds(x) { const s = W.map(w => { let t = w[2 * D]; for (let j = 0; j < 2 * D; j++) t += w[j] * x[j]; return t; }), m = Math.max(...s), e = s.map(v => Math.exp(v - m)), t = e.reduce((a, b) => a + b, 0); return e.map(v => v / t); }
function fit(extra) {   // rows: [numbers, name, weight]. Rebuilt from scratch each time, so removing a photo also removes what it taught.
  const rows = [...STARTER.map(([c, s]) => [unpack(s), c, 1]), ...extra.map(([c, s]) => [unpack(s), c, 2])].filter(r => r[0].length === 2 * D); cls = [...new Set(rows.map(r => r[1]))];
  const count = cls.map(c => rows.reduce((n, r) => n + (r[1] === c ? r[2] : 0), 0)), y = rows.map(r => cls.indexOf(r[1])), order = rows.map((_, i) => i); W = cls.map(() => new Float32Array(2 * D + 1)); let seed = 7;
  const passes = rows.length > 900 ? 18 : 40;
  for (let e = 0; e < passes; e++) { for (let i = order.length - 1; i > 0; i--) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; const j = seed % (i + 1); [order[i], order[j]] = [order[j], order[i]]; }
    for (const i of order) { const [x, , k] = rows[i], p = odds(x), g = 1.5 / (1 + e * .03) * Math.min(1.5, 10 / count[y[i]]) * k; for (let c = 0; c < cls.length; c++) { const d = ((c === y[i] ? 1 : 0) - p[c]) * g, w = W[c]; if (Math.abs(d) < 1e-5) continue; for (let j = 0; j < 2 * D; j++) w[j] += d * x[j]; w[2 * D] += d * .1; } } }
}
async function see(rgba, done) {   // done: the numbers, when the Android app already ran the model
  let h = done; if (!h) { session ||= await ort.InferenceSession.create(here + "dinov2-small.onnx", { executionProviders: ["wasm"] });
  const a = new Float32Array(3 * S * S); for (let i = 0; i < S * S; i++) for (let c = 0; c < 3; c++) a[c * S * S + i] = (rgba[i * 4 + c] / 255 - MEAN[c]) / SD[c];
  const out = await session.run({ [session.inputNames[0]]: new ort.Tensor("float32", a, [1, 3, S, S]) }); h = out[session.outputNames.find(n => n === "last_hidden_state") || session.outputNames[0]].data; } const x = new Float32Array(2 * D);
  for (let j = 0; j < D; j++) { x[j] = h[j]; let s = 0; for (let i = 1; i <= G * G; i++) s += h[i * D + j]; x[D + j] = s / (G * G); } unit(x, 0, D); unit(x, D, 2 * D); return [x, h];
}
function spot(h, k) {   // which part of the photo speaks for this problem: the strongest patch and the ones joined to it. Returned as fractions of the photo.
  const w = W[k], fine = cls.map((c, i) => isOk(c) ? i : -1).filter(i => i >= 0), says = new Float32Array(G * G), odd = new Float32Array(G * G), raw = new Float32Array(G * G), heat = new Float32Array(G * G), P = h.slice(D, (G * G + 1) * D), mid = new Float32Array(D);
  for (let i = 0; i < G * G; i++) { unit(P, i * D, (i + 1) * D); for (let j = 0; j < D; j++) mid[j] += P[i * D + j]; } unit(mid, 0, D);
  for (let i = 0; i < G * G; i++) { let s = 0, m = 0; for (let j = 0; j < D; j++) { let f = 0; for (const o of fine) f += W[o][D + j]; const v = P[i * D + j]; s += (w[D + j] - f / (fine.length || 1)) * v; m += mid[j] * v; } says[i] = s; odd[i] = 1 - m; }
  const even = a => { let m = 0, d = 0; for (const v of a) m += v / a.length; for (const v of a) d += (v - m) ** 2 / a.length; d = Math.sqrt(d) || 1; return a.map(v => (v - m) / d); }, A = even(says), B = even(odd);   // what looks like the problem, and what stands out from the rest of the photo
  for (let i = 0; i < G * G; i++) { const r = (i / G | 0) - 7.5, c = i % G - 7.5; raw[i] = A[i] + B[i] * .8 - (r * r + c * c) / 112 * .8; }   // people aim at the problem, so the edges count a little less
  for (let r = 0; r < G; r++) for (let c = 0; c < G; c++) { let s = 0, n = 0; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const y = r + a, x = c + b; if (y < 0 || x < 0 || y >= G || x >= G) continue; const q = a || b ? 1 : 3; s += raw[y * G + x] * q; n += q; } heat[r * G + c] = s / n; }
  let top = 0, sum = 0; heat.forEach((v, i) => { sum += v; if (v > heat[top]) top = i; }); const avg = sum / heat.length, cut = avg + (heat[top] - avg) * .5, seen = new Set([top]), go = [top]; let sx = 0, sy = 0, t = 0;
  while (go.length) { const i = go.pop(), r = i / G | 0, c = i % G, v = heat[i] - avg; sx += (c + .5) * v; sy += (r + .5) * v; t += v; for (const [a, b] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) { const y = r + a, x = c + b, n = y * G + x; if (y >= 0 && x >= 0 && y < G && x < G && !seen.has(n) && heat[n] >= cut) { seen.add(n); go.push(n); } } }
  const cx = sx / (t || 1), cy = sy / (t || 1); let dx = 0, dy = 0; for (const i of seen) { dx += Math.abs(i % G + .5 - cx); dy += Math.abs((i / G | 0) + .5 - cy); } return { x: cx / G, y: cy / G, w: Math.max(1.2, dx / seen.size * 2 + .5) / G, h: Math.max(1.2, dy / seen.size * 2 + .5) / G };   // half width and half height
}
onmessage = async ({ data: { id, act, arg } }) => {
  try {
    let r = true; if (act === "fit") { fit(arg.rows); if (arg.model) session ||= await ort.InferenceSession.create(here + "dinov2-small.onnx", { executionProviders: ["wasm"] }); }
    if (act === "look") {
      if (!W.length) fit([]);
      const [x, h] = await see(arg.d, arg.seen), p = odds(x), sum = {}; let fine = 0; p.forEach((v, i) => { if (isOk(cls[i])) fine += v; else sum[cls[i]] = v; });
      const list = Object.entries(sum).sort((a, b) => b[1] - a[1]).slice(0, 4); r = { list: list.map(([c, v]) => ({ c, p: v, at: spot(h, cls.indexOf(c)) })), fine, code: packed(x) };
    }
    postMessage({ id, r });
  } catch (e) { postMessage({ id, bad: String(e && e.message || e) }); }
};
