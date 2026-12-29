"use strict";
// Reads logos and scanned title blocks, which are pictures with no text inside. Tesseract (vendor/ocr) does the reading on this device: nothing is sent anywhere.
// It starts only when a drawing needs it, because the reader is about 7 MB. The company that made a drawing puts its logo above its own address, so that is where this looks.
const OCR_URL = new URL("vendor/ocr", location.href).href; let ocrWorker = null, ocrIdle = 0;
const startOcr = () => ocrWorker ||= import("./vendor/ocr/tesseract.js").then(m => m.default.createWorker("eng", 1, { workerPath: OCR_URL + "/worker.js", corePath: OCR_URL + "/core.js", langPath: OCR_URL, workerBlobURL: false, gzip: true, cacheMethod: "none", errorHandler() {} })).then(async w => { await w.setParameters({ tessedit_pageseg_mode: "11" }); return w; }).catch(e => { ocrWorker = null; throw e instanceof Error ? e : new Error(String(e)); });
function stopOcr() { clearTimeout(ocrIdle); ocrIdle = setTimeout(() => { const w = ocrWorker; ocrWorker = null; if (w) w.then(x => x.terminate()).catch(() => {}); }, 20000); }   // gives the memory back

const PLACE = /\b[A-Z]{2}[,.]? +\d{5}(-\d{4})?\b/, PHONE = /\(?\b\d{3}\)?[-. ]{1,2}\d{3}[-. ]\d{4}\b/, WEB = /\b(?:www\.)?([a-z][a-z0-9-]{3,})\.(?:com|net|org|us|energy|solar)\b/i, STREET = /^\d{2,6} +[\w.]+ .*\b(st|street|ave|avenue|blvd|boulevard|rd|road|dr|drive|ct|court|way|ln|lane|pkwy|parkway|hwy|highway|suite|ste|floor)\b/i, contact = s => PLACE.test(s) || PHONE.test(s) || WEB.test(s) || STREET.test(s);
const NOT_AUTHOR = /^(client|owner|customer|developer|prepared for|submitted to|contractor|(property |project |site )?(owner|address|location)|site|project|facility)\W*$/i;

async function cropUpright(src, n, [x0, y0, x1, y1], s, r) {   // part of a page, turned so its text reads left to right
  const c = document.createElement("canvas"); c.width = Math.max(1, Math.round((x1 - x0) * s)); c.height = Math.max(1, Math.round((y1 - y0) * s)); await src.draw(c, n, s, Math.round(x0 * s), Math.round(y0 * s)).promise; if (!r) return c;
  const q = document.createElement("canvas"); q.width = c.height; q.height = c.width; const g = q.getContext("2d"); if (r === -90) { g.translate(q.width, 0); g.rotate(Math.PI / 2); } else { g.translate(0, q.height); g.rotate(-Math.PI / 2); } g.drawImage(c, 0, 0); c.width = 0; return q;
}
async function ocrLines(canvas) {   // [{ s, x0, y0, x1, y1, c }], split where there is a wide gap
  const w = await startOcr(); clearTimeout(ocrIdle); const { data } = await w.recognize(canvas, {}, { blocks: true, text: false }), out = [];
  for (const b of data.blocks || []) for (const p of b.paragraphs) for (const l of p.lines) { let cur = null; for (const o of l.words) { const s = o.text.trim(); if (!s || o.confidence < 60) continue; const { x0, y0, x1, y1 } = o.bbox; if (cur && x0 - cur.x1 < 1.6 * (cur.y1 - cur.y0)) { cur.s += " " + s; cur.x1 = x1; cur.y0 = Math.min(cur.y0, y0); cur.y1 = Math.max(cur.y1, y1); cur.c = Math.min(cur.c, o.confidence); } else out.push(cur = { s, x0, y0, x1, y1, c: o.confidence }); } }
  return out;
}
async function ocrPhrases(src, n, W, H, side) {   // the right side both ways up, and the bottom, as if the page had text
  const s = 4600 / Math.max(W, H), items = [], add = (l, box, r) => { const h = (l.y1 - l.y0) / s / 0.74, u = l.x0 / s, v = l.y1 / s, width = (l.x1 - l.x0) / s; items.push({ str: l.s, width, transform: r === 0 ? [h, 0, 0, h, box[0] + u, box[1] + v] : r === -90 ? [0, -h, h, 0, box[0] + v, box[3] - u] : [0, h, -h, 0, box[2] - v, box[1] + u] }); };
  for (const [box, r] of [[[W * 0.84, 0, W, H], 0], [[W * 0.84, 0, W, H], side], [[0, H * 0.82, W * 0.84, H], 0]]) { const c = await cropUpright(src, n, box, s, r); for (const l of await ocrLines(c)) if (l.c > 65 || /^\W*[A-Z]{1,4}[-. ]?\d/.test(l.s)) add(l, box, r); c.width = 0; }
  return tbPhrases(items, [1, 0, 0, 1, 0, 0], W, H);
}
function authorBlocks(all) {   // address blocks in the title block that aren't the client's or the site's, the fullest first
  const seen = new Set(), out = [];
  for (const p of all) { if (seen.has(p) || !(p.x > 0.8 || p.y > 0.8) || p.s.length > 90 || !contact(p.s)) continue; const g = [p]; seen.add(p);
    for (let i = 0; i < g.length; i++) for (const q of all) if (!seen.has(q) && q.r === p.r && !q.lab && contact(q.s) && Math.abs(q.v - g[i].v) < 3.2 * p.h && q.u0 < g[i].u1 + 14 * p.h && q.u1 > g[i].u0 - 14 * p.h) { seen.add(q); g.push(q); }
    const b = { r: p.r, h: Math.max(...g.map(q => q.h)), u0: Math.min(...g.map(q => q.u0)), u1: Math.max(...g.map(q => q.u1)), v: Math.min(...g.map(q => q.v - q.h)), web: (g.map(q => WEB.exec(q.s)).find(Boolean) || [])[1] || "", n: [PLACE, PHONE, WEB, STREET].filter(x => g.some(q => x.test(q.s))).length, y: p.top };
    const above = all.filter(q => q.r === p.r && (q.lab || NOT_AUTHOR.test(q.s)) && q.v < b.v + b.h && q.v > b.v - 26 * b.h && q.u0 < b.u1 && q.u1 > b.u0 - 6 * b.h).sort((x, y) => y.v - x.v)[0]; if (!(above && NOT_AUTHOR.test(above.s)) && b.n > 1) out.push(b); }
  return out.sort((a, b) => b.n - a.n || a.y - b.y).slice(0, 3);
}
const letters = s => s.replace(/[^\p{L}]/gu, "").length, wordOk = s => { const n = letters(s); return n >= 3 && n / s.replace(/\s/g, "").length > 0.8 && /[aeiouy]/i.test(s); };
const GENERIC = /^(engineer(s|ing)?|consult(ants?|ing)|design|solar|energy|power|renewables?|services?|solutions?|group|professional|electric(al)?|civil|the|and|inc|llc|company)\W*$/i;
const STAMP = /\b(preliminary|not (for|to|released)|construction|confidential|proprietary|permit|issued|seal|stamp|draft|review|copyright|scale|north|vicinity|legend|sheet|drawing)\b/i;
const byWeb = (s, web) => s.replace(/\p{L}{5,}/gu, w => { const l = w.toLowerCase(); if (web.includes(l)) return w; for (let i = 0; i + l.length <= web.length; i++) { const t = web.slice(i, i + l.length); if ([...t].filter((c, k) => c !== l[k]).length === 1) return w === w.toUpperCase() ? t.toUpperCase() : t[0].toUpperCase() + t.slice(1); } return w; });   // one misread letter is put right from the company's own web address
function onlyColor(c) {   // white letters inside a colored logo turn black, and everything else turns white
  const w = c.width, h = c.height, g = c.getContext("2d"), i = g.getImageData(0, 0, w, h), a = i.data, col = new Uint8Array(w * h), L = new Int32Array(h).fill(w), R = new Int32Array(h).fill(-1), T = new Int32Array(w).fill(h), B = new Int32Array(w).fill(-1);
  for (let y = 0, k = 0; y < h; y++) for (let x = 0; x < w; x++, k += 4) if (Math.max(a[k], a[k + 1], a[k + 2]) - Math.min(a[k], a[k + 1], a[k + 2]) > 70) { col[y * w + x] = 1; if (x < L[y]) L[y] = x; R[y] = x; if (y < T[x]) T[x] = y; B[x] = y; }
  for (let y = 0, k = 0; y < h; y++) for (let x = 0; x < w; x++, k += 4) a[k] = a[k + 1] = a[k + 2] = !col[y * w + x] && x > L[y] && x < R[y] && y > T[x] && y < B[x] ? 0 : 255;
  g.putImageData(i, 0, 0);
}
async function readDrawingLogo(src, n, W, H, b, text, all) {
  const up = 15 * b.h, pad = 4 * b.h, u0 = b.u0 - pad, u1 = Math.max(b.u1, b.u0 + 22 * b.h) + pad, v0 = b.v - up, v1 = b.v + 0.2 * b.h, raw = b.r === 0 ? [u0, v0, u1, v1] : b.r === -90 ? [v0, -u1, v1, -u0] : b.r === 90 ? [-v1, u0, -v0, u1] : null; if (!raw) return "";
  const box = [Math.max(0, raw[0]), Math.max(0, raw[1]), Math.min(W, raw[2]), Math.min(H, raw[3])], web = b.web.toLowerCase(), left = b.r === 0 ? box[0] : b.r === -90 ? -box[3] : box[1], printed = new Set(all.filter(p => !COMPANY.test(p.s)).map(p => p.s.toLowerCase())); let got = [];
  if (box[2] - box[0] < 5 || box[3] - box[1] < 5) return "";
  for (const px of [1700, 1200, 800, -1500]) { const s = Math.min(8, Math.abs(px) / Math.max(box[2] - box[0], box[3] - box[1])), c = await cropUpright(src, n, box, s, b.r); if (px < 0) onlyColor(c);
    for (const x of await ocrLines(c)) { const l = { s: byWeb(x.s, web), c: x.c, x0: x.x0 / s, x1: x.x1 / s, y0: x.y0 / s, y1: x.y1 / s }, mid = left + (l.x0 + l.x1) / 2, h = l.y1 - l.y0;
      if (l.c < 70 || !wordOk(l.s) || contact(l.s) || STAMP.test(l.s) || (tbLabel(l.s) && !/^(engineering|consultants?|design)$/i.test(l.s)) || printed.has(l.s.toLowerCase()) || h < 0.5 * b.h || mid < b.u0 - 2 * b.h || mid > Math.max(b.u1, b.u0 + 14 * b.h) + 2 * b.h) continue;
      const same = got.filter(o => Math.min(o.x1, l.x1) - Math.max(o.x0, l.x0) > 0.3 * Math.min(o.x1 - o.x0, l.x1 - l.x0) && Math.min(o.y1, l.y1) - Math.max(o.y0, l.y0) > 0.4 * Math.min(o.y1 - o.y0, h)), good = o => letters(o.s) * o.c; if (same.some(o => good(o) >= good(l))) continue; got = got.filter(o => !same.includes(o)); got.push(l); }
    c.width = 0; }
  const top = Math.max(0, ...got.map(x => x.y1 - x.y0)), rows = []; for (const x of got.filter(x => x.y1 - x.y0 > 0.2 * top).sort((a, z) => a.y0 - z.y0)) { const r = rows.find(r => Math.min(r.y1, x.y1) - Math.max(r.y0, x.y0) > 0.5 * Math.min(r.y1 - r.y0, x.y1 - x.y0)); if (r) { r.l.push(x); r.y1 = Math.max(r.y1, x.y1); } else rows.push({ y0: x.y0, y1: x.y1, l: [x] }); }
  const lines = rows.map(r => r.l.sort((a, z) => a.x0 - z.x0).map(x => x.s).join(" ")), legal = lines.find(s => /\b(inc|llc|pllc|ltd|corp|p\.?c)\b\.?$/i.test(s)), name = (legal || lines.slice(0, 3).join(" ")).replace(/[^\p{L}\p{N}&.,' -]/gu, "").replace(/\s+/g, " ").trim(); if (letters(name) < 4 || !name.split(" ").some(w => letters(w) > 2 && !GENERIC.test(w))) return "";
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean), full = new RegExp(`\\b${words.slice(0, 4).join("[^A-Za-z0-9]+")}(?:[ ,]+[A-Z][A-Za-z]+){0,2}?,? +(?:inc|llc|pllc|ltd|corp|corporation|company|p\\.?c)\\b\\.?`, "i").exec(text);   // the full company name, when the notes spell it out
  if (!full && !legal && !words.some(w => w.length > 4 && web.includes(w.toLowerCase())) && !got.some(x => x.c >= 85)) return ""; return (full ? full[0].replace(/\s+/g, " ") : name).slice(0, 80);   // when it isn't sure, it says nothing
}

// ---------- filling in what the pictures say, in the background ----------
const PICS = new Map(), hasText = p => p.length > 14;
const readPictures = d => { if (!PICS.has(d.id)) PICS.set(d.id, pictureWork(d).finally(() => { PICS.delete(d.id); showRead(d); })); return PICS.get(d.id); };
async function pictureWork(d) {
  const sheets = d.sheets ||= {}, blank = k => k === "name" ? d.pages === 1 && d.name === d.file : !(d[k] || "").trim(), empty = n => !Object.keys(sheets[n] || {}).length, marked = Object.keys(d.marks).filter(k => d.marks[k].length && empty(k) && !(d.seen || []).includes(+k)).map(Number).slice(0, 5); if (d.logo && !marked.length) return;
  const known = Object.keys(sheets).map(Number).sort((a, b) => a - b), main = known.find(n => sheets[n].number || sheets[n].title) || known[0] || 1, src = await openSource(d.kind, await getFile(d.id)), found = {}; let logo = false;
  try { for (const n of new Set([...(d.logo ? [] : [main]), ...marked])) { const first = n === main && !d.logo, { W, H, m } = await src.size(n), items = src.text ? await src.text(n) : [], text = items.map(i => i.str).join(" "); let all = tbPhrases(items, m, W, H); if (hasText(all) && !(first && blank("engineer"))) continue;
      const scan = async () => { const p = await ocrPhrases(src, n, W, H, all.filter(p => p.r === 90).length > all.filter(p => p.r === -90).length ? 90 : -90); return p; }; let words = text;
      if (!hasText(all)) { all = await scan(); words = all.map(p => p.s).join(" "); sheets[n] = tbRead(all); if (!/\d[\d.-]*\d/.test(sheets[n].number || "")) delete sheets[n].number; if (first) Object.assign(found, sheets[n]); }
      if (first && !found.engineer) { let blocks = authorBlocks(all); if (!blocks.length && items.length) blocks = authorBlocks(await scan()); for (const b of blocks) { const s = await readDrawingLogo(src, n, W, H, b, words, all); if (s) { found.engineer = s; logo = true; break; } } } }
  } finally { src.close(); stopOcr(); }
  if (!DRAWINGS.includes(d)) return; d.auto ||= {}; d.seen = [...new Set([...(d.seen || []), ...marked])];
  if (!d.logo) for (const [k, from] of Object.entries(TB_KEYS)) if (found[from] && blank(k)) { d[k] = d.auto[k] = found[from]; if (k === "engineer" && logo) d.fromLogo = 1; }
  d.logo = 1; await saveDrawing(d); await siteFromDrawing(d);
}
function showRead(d) {   // puts new values on the screen without disturbing someone who is typing
  if (parts()[0] !== "drawing" || drawingAt() !== d) return; for (const k of Object.keys(TB_KEYS)) { const i = $(`#main [data-field=${k}]`); if (i && i !== document.activeElement && i.value !== d[k]) i.value = d[k] || ""; } const n = $("#readNote"); if (n) n.textContent = readNote(d);
}
