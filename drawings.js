"use strict";
// Drawings: upload a PDF or picture, redline it, save a marked-up PDF. The uploaded file is never changed.
// Redlines are stored beside it in page units (points from the top left of the page as displayed), so they stay editable.
let DRAWINGS = [], ED = null;   // ED is the open editor
const INK = { red: "#E00000", blue: "#1257D6", purple: "#7A34C2", yellow: "#FFD600", green: "#0B8A2A" };   // green is no longer offered, but redlines already saved in it still open
const TOOLS = [["select", "Select"], ["pen", "Pen"], ["line", "Line"], ["arrow", "Arrow"], ["rect", "Rectangle"], ["oval", "Ellipse"], ["cloud", "Revision cloud"], ["hl", "Highlighter"], ["text", "Text"]];
const GLYPH = {   // one line-icon set for the editor, 20 x 20
  select: "M5 3l10.5 7.2-4.7.9 2.6 4.8-1.9 1-2.6-4.8L5 15.500z", pen: "M3.500 16.500l.9-3.700L13.600 3.600l2.800 2.800-9.200 9.200zM11.800 5.400l2.800 2.800", line: "M4 16L16 4", arrow: "M4 16L15.500 4.500M9 4.500h6.500V11", rect: "M3.500 5h13v10h-13z", oval: "M10 4.500c4 0 7 2.400 7 5.500s-3 5.500-7 5.500-7-2.400-7-5.500 3-5.500 7-5.500z",
  cloud: "M5 6a2.500 2.500 0 0 1 5-.6A2.500 2.500 0 0 1 15 6a2.300 2.300 0 0 1 0 4.200A2.300 2.300 0 0 1 14.800 14.500a2.500 2.500 0 0 1-4.800.4 2.500 2.500 0 0 1-4.800-.4A2.300 2.300 0 0 1 5 10.200 2.300 2.300 0 0 1 5 6z", hl: "M7 12.500V9l5.500-6 4 3.500L11 12.500zM7 12.500l-1.500 2.500h4l1.500-2.500M3 17.500h14", text: "M4.500 6V4h11v2M10 4v12M7.800 16h4.400",
  full: "M11.500 3.500h5v5M16.500 3.500l-5.500 5.500M8.500 16.500h-5v-5M3.500 16.500l5.500-5.500", unfull: "M16.500 8.500h-5v-5M11.500 8.500l5-5M3.500 11.500h5v5M8.500 11.500l-5 5",
  undo: "M7.500 4L4 7.500 7.500 11M4 7.500h7.500a4.200 4.200 0 0 1 0 8.500H8", redo: "M12.500 4L16 7.500 12.500 11M16 7.500H8.500a4.200 4.200 0 0 0 0 8.500H12", pdf: "M10 3v9M6.500 8.800L10 12.300l3.500-3.500M4 13.500V16.500h12v-3", in: "M10 4.500v11M4.500 10h11", out: "M4.500 10h11", fit: "M3.500 7V3.500H7M13 3.500h3.500V7M16.500 13v3.500H13M7 16.500H3.500V13", prev: "M12 5l-5 5 5 5", next: "M8 5l5 5-5 5", edit: "M3.500 16.500l.9-3.700L13.600 3.600l2.800 2.800-9.200 9.200z", del: "M4 6h12M8 6V4h4v2M5.500 6l.7 10.500h7.600L14.500 6M8.500 9v4.500M11.500 9v4.500", done: "M12 5l-5 5 5 5"
};
const glyph = k => `<svg class="dw-i" viewBox="0 0 20 20" aria-hidden="true"><path d="${GLYPH[k]}"/></svg>`;
const WIDTHS = [["Thin", 1.2, 11], ["Medium", 2.4, 17], ["Thick", 4.8, 27]];   // line width, text size, per 1/1200 of the page's long side
const MAX_FILE = 100 * 1024 * 1024, MAX_MARKS = 2000, FREE = ["pen", "hl"], BOXY = ["line", "arrow", "rect", "oval", "cloud"], SHAPES = ["rect", "oval", "cloud"];   // SHAPES get a note
const dTitle = d => [d.number, d.name].filter(Boolean).join(" · ") || "Untitled drawing";
const markCount = d => Object.values(d.marks).reduce((n, a) => n + a.length, 0);
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
async function saveDrawing(d) { d.updated = Date.now(); try { await run("drawings", "readwrite", s => s.put(d)); await logDrawing(d); } catch (e) { logError(e); toast("Not saved: this browser's storage is full or blocked"); } }
const putDrawing = (d, blob) => commit([["drawings", record(s => s.put(d))], ["files", record(s => s.put({ id: d.id, blob }))]], "readwrite");
const getFile = async id => { const f = await run("files", "readonly", s => s.get(id)); if (!f) throw new Error("The drawing file is missing"); return f.blob; };

// ---------- PDF libraries, loaded only when a drawing is used ----------
let pdfjs, pdfLib;
const loadPdfjs = () => pdfjs ||= import("./vendor/pdf.js").then(m => { m.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.js"; return m; }).catch(e => { pdfjs = null; throw e; });
const loadPdfLib = () => pdfLib ||= new Promise((ok, no) => { const s = document.createElement("script"); s.src = "vendor/pdf-lib.js"; s.onload = () => ok(PDFLib); s.onerror = () => { pdfLib = null; no(new Error("PDF tools could not be loaded")); }; document.head.append(s); });

// One way to read pages from either kind of file: size(n), draw(canvas, n, scale, x, y), close()
async function openSource(kind, blob) {
  if (kind === "image") {
    const b = await createImageBitmap(blob), u = 1224 / Math.max(b.width, b.height), W = b.width * u, H = b.height * u;
    return { pages: 1, size: async () => ({ W, H, m: [1, 0, 0, -1, 0, H] }), close: () => b.close(),
      draw: (c, n, scale, x, y) => { const cx = c.getContext("2d"); cx.imageSmoothingQuality = "high"; cx.drawImage(b, -x, -y, W * scale, H * scale); return { promise: Promise.resolve(), cancel() {} }; } };
  }
  const lib = await loadPdfjs(), task = lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false, enableXfa: false, useWasm: false, wasmUrl: new URL("vendor/", location.href).href }), pdf = await task.promise;
  return { pages: pdf.numPages, close: () => { task.destroy().catch(() => {}); },
    text: async n => (await (await pdf.getPage(n)).getTextContent()).items,
    size: async n => { const v = (await pdf.getPage(n)).getViewport({ scale: 1 }); return { W: v.width, H: v.height, m: v.transform }; },
    draw: (c, n, scale, x, y) => { let t = null, off = false; return { cancel() { off = true; if (t) t.cancel(); }, promise: pdf.getPage(n).then(p => { if (off) throw new Error("cancelled"); t = p.render({ canvas: c, viewport: p.getViewport({ scale, offsetX: -x, offsetY: -y }) }); return t.promise; }) }; } };
}

// ---------- adding a drawing ----------
async function flatImage(file) {   // redrawn as a JPG, which drops hidden data such as GPS position
  const b = await createImageBitmap(file, { imageOrientation: "from-image" }), k = Math.min(1, 5000 / Math.max(b.width, b.height), Math.sqrt(16e6 / (b.width * b.height))), c = document.createElement("canvas");
  c.width = Math.max(1, Math.floor(b.width * k)); c.height = Math.max(1, Math.floor(b.height * k)); const cx = c.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, c.width, c.height); cx.imageSmoothingQuality = "high"; cx.drawImage(b, 0, 0, c.width, c.height); b.close(); return canvasJpg(c, 0.92);
}
const canvasJpg = (c, q) => new Promise((ok, no) => c.toBlob(x => x ? ok(x) : no(new Error("Picture could not be saved")), "image/jpeg", q));
async function addDrawing(file, site, insp = "") {
  if (file.size > MAX_FILE) throw new Error("over 100 MB. Split it into smaller files");
  const isPdf = (await file.slice(0, 1024).text()).includes("%PDF-"); let blob, src;
  if (!isPdf && /\.(dwg|dxf|dgn|rvt)$/i.test(file.name)) throw new Error("a CAD file. Save it as a PDF first");
  try { blob = isPdf ? new Blob([file], { type: "application/pdf" }) : await flatImage(file); src = await openSource(isPdf ? "pdf" : "image", blob); }
  catch (e) { logError(e); throw new Error(e && e.name === "PasswordException" ? "password protected. Save a copy without the password first" : "not a PDF or picture this app can open"); }
  const base = file.name.replace(/\.[^.]+$/, "").slice(0, 200), d = { id: uid(), kind: isPdf ? "pdf" : "image", name: base, file: base, number: "", rev: "", site: site || "", set: "", engineer: "", insp, pages: src.pages, marks: {}, created: Date.now(), updated: Date.now() };
  try { await fillFromTitle(d, src); } catch (e) { logError(e); }
  src.close(); await putDrawing(d, blob); DRAWINGS.push(d); await logDrawing(d); await siteFromDrawing(d); readPictures(d).catch(logError); return d;
}

// ---------- shapes: one outline used on screen and in the PDF ----------
function outline(m) {
  const p = m.p, out = [], [a, b, c, d] = p, x0 = Math.min(a, c), x1 = Math.max(a, c), y0 = Math.min(b, d), y1 = Math.max(b, d);
  if (FREE.includes(m.t)) { out.push(["M", a, b]); for (let i = 2; i < p.length; i += 2) out.push(["L", p[i], p[i + 1]]); }
  if (m.t === "line") out.push(["M", a, b], ["L", c, d]);
  if (m.t === "arrow") { const L = Math.hypot(c - a, d - b) || 1, h = Math.min(m.w * 5.5, L * 0.6), ux = (c - a) / L, uy = (d - b) / L, X = c - h * ux, Y = d - h * uy, s = h * 0.32; out.push(["M", a, b], ["L", X, Y], ["M", c, d], ["L", X - uy * s, Y + ux * s], ["L", X + uy * s, Y - ux * s], ["Z"]); }   // solid head
  if (m.t === "rect") out.push(["M", x0, y0], ["L", x1, y0], ["L", x1, y1], ["L", x0, y1], ["Z"]);
  if (m.t === "oval") { const X = (x0 + x1) / 2, Y = (y0 + y1) / 2, r = (x1 - x0) / 2, q = (y1 - y0) / 2, k = 0.5523; out.push(["M", X + r, Y], ["C", X + r, Y + q * k, X + r * k, Y + q, X, Y + q], ["C", X - r * k, Y + q, X - r, Y + q * k, X - r, Y], ["C", X - r, Y - q * k, X - r * k, Y - q, X, Y - q], ["C", X + r * k, Y - q, X + r, Y - q * k, X + r, Y], ["Z"]); }
  if (m.t === "cloud") {
    const step = Math.max(m.w * 8, (x1 - x0 + y1 - y0) / 24), q = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]; out.push(["M", x0, y0]);
    for (let i = 0; i < 4; i++) { const [X, Y] = q[i], [U, V] = q[i + 1], L = Math.hypot(U - X, V - Y); if (!L) continue; const n = Math.max(1, Math.round(L / step)), dx = (U - X) / n, dy = (V - Y) / n;
      for (let j = 0; j < n; j++) { const sx = X + dx * j, sy = Y + dy * j; out.push(["C", sx + dy * 0.65, sy - dx * 0.65, sx + dx + dy * 0.65, sy + dy - dx * 0.65, sx + dx, sy + dy]); } }
    out.push(["Z"]);
  }
  return out;
}
const pathD = m => outline(m).map(o => o[0] + o.slice(1).map(v => v.toFixed(2)).join(" ")).join("");
const FACES = { arial: ["Arial", "Arial, Helvetica, sans-serif", "Helvetica"], times: ["Times", '"Times New Roman", Times, "Noto Serif", serif', "TimesRoman"], courier: ["Courier", '"Courier New", Courier, monospace', "Courier"] };   // label, on screen, in the PDF
const SIZES = [8, 10, 12, 14, 17, 20, 24, 28, 36, 48, 72, 96], face = m => FACES[m.f] || FACES.arial;   // text sizes, per 1/1200 of the page's long side
const measure = document.createElement("canvas").getContext("2d");
function wrap(text, size, max, m) {   // long lines break at spaces; a word that is too long by itself breaks anywhere
  const out = [], wide = s => measure.measureText(s).width * size / 100; measure.font = `100px ${face(m)[1]}`;
  for (const l of text.split("\n")) { let cur = "", first = true; for (let word of l.split(" ")) { const next = first ? word : cur + " " + word; if (!first && wide(next) > max) { out.push(cur); cur = word; } else cur = next; first = false; while (cur.length > 1 && wide(cur) > max) { let k = cur.length - 1; while (k > 1 && wide(cur.slice(0, k)) > max) k--; out.push(cur.slice(0, k)); cur = cur.slice(k); } } out.push(cur); }
  return out;
}
const longest = (text, m) => { measure.font = `100px ${face(m)[1]}`; return Math.max(...text.split(/\s+/).map(s => measure.measureText(s).width)) / 100; };   // widest word at text size 1
function textBox(m) { const pad = m.w * 0.3, max = m.bw ? m.bw - pad * 2 : m.max, lines = max ? wrap(m.text, m.w, max + 0.01, m) : m.text.split("\n"), lh = m.w * 1.25; measure.font = `100px ${face(m)[1]}`; const w = Math.max(...lines.map(l => measure.measureText(l).width)) * m.w / 100; return { lines, pad, lh, x: m.p[0], y: m.p[1], w: m.bw || w + pad * 2, h: Math.max(m.bh || 0, lines.length * lh + pad * 2), base: i => m.p[1] + pad + lh * i + m.w * 0.95 }; }
function bounds(m) { if (m.t === "text") { const b = textBox(m); return [b.x, b.y, b.x + b.w, b.y + b.h]; } const X = m.p.filter((_, i) => !(i % 2)), Y = m.p.filter((_, i) => i % 2), lo = a => a.reduce((x, y) => Math.min(x, y)), hi = a => a.reduce((x, y) => Math.max(x, y)); return [lo(X), lo(Y), hi(X), hi(Y)]; }

// A shape can carry a note: m.note = { x, y, w: text size, text }. It is a white box with red text and border, tied to the shape by a line worked out from where both are now.
function noteMark(m) {
  const n = m.note; return { t: "text", c: "red", w: n.w, p: [n.x, n.y], text: n.text || "Tap to add text", solid: true, max: n.w * 24, bw: n.bw, bh: n.bh, f: n.f };   // bw and bh are set once a corner has been dragged
}
function leader(m) {   // from the edge of the note to the nearest point of the shape on the way to its middle; none when they overlap
  const [a, b, c, e] = bounds(noteMark(m)), [x0, y0, x1, y1] = bounds(m), X = (a + c) / 2, Y = (b + e) / 2, dx = (x0 + x1) / 2 - X, dy = (y0 + y1) / 2 - Y, from = Math.min((c - a) / 2 / Math.abs(dx), (e - b) / 2 / Math.abs(dy)); let hit = Infinity, px = 0, py = 0, sx = 0, sy = 0;
  const seg = (qx, qy) => { const ux = qx - px, uy = qy - py, k = dx * uy - dy * ux; if (k) { const t = ((px - X) * uy - (py - Y) * ux) / k, s = ((px - X) * dy - (py - Y) * dx) / k; if (t >= 0 && t <= 1 && s >= 0 && s <= 1) hit = Math.min(hit, t); } px = qx; py = qy; };
  for (const [o, ...v] of outline(m)) {
    if (o === "M") { [px, py] = [sx, sy] = v; } else if (o === "L") seg(...v); else if (o === "Z") seg(sx, sy);
    else { const ox = px, oy = py; for (let i = 1; i <= 8; i++) { const t = i / 8, r = 1 - t, f = j => r * r * r * [ox, oy][j] + 3 * r * r * t * v[j] + 3 * r * t * t * v[2 + j] + t * t * t * v[4 + j]; seg(f(0), f(1)); } }
  }
  return hit <= 1 && from < hit ? { t: "line", c: "red", w: m.note.w * 0.09, p: [X + dx * from, Y + dy * from, X + dx * hit, Y + dy * hit] } : null;
}
const withNote = m => m.note && m.note.text ? [leader(m), m, noteMark(m)].filter(Boolean) : [m];   // an empty note is left out of the PDF

// ---------- marked-up PDF: the original pages with the redlines drawn on top ----------
const flip = ([a, b, c, d, e, f]) => { const q = a * d - b * c; return [d / q, -b / q, -c / q, a / q, (c * f - d * e) / q, (b * e - a * f) / q]; };
async function drawOnPage(L, out, page, marks, m, fontFor) {   // m turns PDF positions into on-screen ones; undoing it lets everything be drawn in page units
  const rgb = c => [1, 3, 5].map(i => parseInt(INK[c].slice(i, i + 2), 16) / 255), ops = [L.pushGraphicsState(), L.concatTransformationMatrix(...flip(m))];
  const gs = (key, v) => { const k = L.PDFName.of(key); page.node.setExtGState(k, out.context.obj({ Type: "ExtGState", ca: v, CA: v })); return L.setGraphicsState(k); };
  for (const x of marks) {
    ops.push(L.pushGraphicsState());
    if (x.t === "text") {
      const b = textBox(x), font = await fontFor(x); let enc = null, size = x.w; try { enc = b.lines.map(l => font.encodeText(l)); const wide = Math.max(...b.lines.map(l => font.widthOfTextAtSize(l, x.w))); if (!x.bw) b.w = wide + b.pad * 2; else if (wide > b.w - b.pad * 2) size *= (b.w - b.pad * 2) / wide; } catch { /* a symbol the built-in font lacks, such as Ω: drawn as a picture instead */ }
      ops.push(L.pushGraphicsState(), x.solid ? gs("NSpecNote", 1) : gs("NSpecBox", 0.85), L.setFillingRgbColor(1, 1, 1), L.moveTo(b.x, b.y), L.lineTo(b.x + b.w, b.y), L.lineTo(b.x + b.w, b.y + b.h), L.lineTo(b.x, b.y + b.h), L.closePath(), L.setStrokingRgbColor(...rgb(x.c)), L.setLineWidth(x.w * 0.06), L.fillAndStroke(), L.popGraphicsState());
      if (enc) { const key = L.PDFName.of("NSpecFont" + face(x)[2]); page.node.setFontDictionary(key, font.ref); ops.push(L.beginText(), L.setFillingRgbColor(...rgb(x.c)), L.setFontAndSize(key, size)); enc.forEach((t, i) => ops.push(L.setTextMatrix(1, 0, 0, -1, b.x + b.pad, b.base(i)), L.showText(t))); ops.push(L.endText()); }
      else { const c = document.createElement("canvas"), k = Math.min(60 / x.w, 4000 / b.w, 4000 / b.h); c.width = Math.ceil(b.w * k); c.height = Math.ceil(b.h * k); const cx = c.getContext("2d"); cx.scale(k, k); cx.font = `${x.w}px ${face(x)[1]}`; cx.fillStyle = INK[x.c]; b.lines.forEach((l, i) => cx.fillText(l, b.pad, b.base(i) - b.y));
        const img = await out.embedPng(c.toDataURL("image/png")), key = L.PDFName.of("NSpecText" + img.ref.objectNumber); page.node.setXObject(key, img.ref); ops.push(L.concatTransformationMatrix(b.w, 0, 0, -b.h, b.x, b.y + b.h), L.drawObject(key)); }
    } else {
      if (x.t === "hl") ops.push(gs("NSpecHl", 0.4));
      ops.push(L.setStrokingRgbColor(...rgb(x.c)), L.setFillingRgbColor(...rgb(x.c)), L.setLineWidth(x.w), L.setLineCap(1), L.setLineJoin(1));
      for (const [o, ...v] of outline(x)) ops.push(o === "M" ? L.moveTo(...v) : o === "L" ? L.lineTo(...v) : o === "C" ? L.appendBezierCurve(...v) : L.closePath());
      ops.push(x.t === "arrow" ? L.fillAndStroke() : L.stroke());
    }
    ops.push(L.popGraphicsState());
  }
  ops.push(L.popGraphicsState()); page.pushOperators(...ops);
}
async function markedPdf(d) {   // returns { blob, flat }: flat means the pages had to be saved as pictures
  const L = await loadPdfLib(), blob = await getFile(d.id), src = await openSource(d.kind, blob); let out = null, flat = false;
  try {
    if (d.kind === "pdf") try { out = await L.PDFDocument.load(await blob.arrayBuffer(), { updateMetadata: false }); if (out.getPageCount() !== src.pages) out = null; } catch (e) { logError(e); out = null; }   // locked against editing, or damaged
    if (!out) { out = await L.PDFDocument.create(); flat = d.kind === "pdf";
      for (let n = 1; n <= src.pages; n++) { const { W, H } = await src.size(n), page = out.addPage([W, H]); let jpg = blob;
        if (flat) { const k = Math.min(200 / 72, Math.sqrt(16e6 / (W * H))), c = document.createElement("canvas"); c.width = Math.floor(W * k); c.height = Math.floor(H * k); await src.draw(c, n, k, 0, 0).promise; jpg = await canvasJpg(c, 0.88); c.width = 0; }
        page.drawImage(await out.embedJpg(await jpg.arrayBuffer()), { x: 0, y: 0, width: W, height: H }); } }
    const fonts = {}, fontFor = async x => fonts[face(x)[2]] ||= await out.embedFont(L.StandardFonts[face(x)[2]]), pages = out.getPages();
    for (const [n, marks] of Object.entries(d.marks)) if (marks.length) { const s = await src.size(+n); await drawOnPage(L, out, pages[n - 1], marks.flatMap(withNote), flat ? [1, 0, 0, -1, 0, s.H] : s.m, fontFor); }
    return { blob: new Blob([await out.save()], { type: "application/pdf" }), flat };
  } finally { src.close(); }
}

// ---------- which inspection a drawing belongs to ----------
// d.insp is the inspection's id, "none" when the user chose none, or "" when not known yet. It is set at upload from the inspection on screen, or the current one.
// Otherwise it is matched by site, only when a single inspection has that site and it is still open. If it isn't clear, the user is asked: a wrong guess would put redlines in the wrong report.
const sameSite = (a, b) => { const k = s => (s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim(); return !!k(a) && k(a) === k(b); };
const inspectionOf = d => ALL.find(r => r.id === d.insp);
function linkDrawings() { for (const d of DRAWINGS) if (!d.insp) { const fit = ALL.filter(r => sameSite(r.site, d.site)); if (fit.length === 1 && !fit[0].done) { d.insp = fit[0].id; saveDrawing(d); } } }
const inspectionDrawings = r => DRAWINGS.filter(d => d.insp === r.id).sort((a, b) => a.created - b.created);
const unlinkedFor = r => DRAWINGS.filter(d => d.insp !== "none" && !inspectionOf(d) && sameSite(d.site, r.site));
function drawingRows(r) {
  const line = d => { const miss = [["number", "drawing number"], ["set", "drawing set"], ["rev", "revision"], ["engineer", "engineer"]].filter(([k]) => !(d[k] || "").trim()).map(k => k[1]); return [plural(markCount(d), "redline"), d.site && r.site && !sameSite(d.site, r.site) && "Different site: " + d.site, miss.length && "Missing " + miss.join(", ")].filter(Boolean).join(" · "); };
  return inspectionDrawings(r).map(d => row(dTitle(d), line(d), "architecture", "go", "drawing/" + d.id)).join("") + (r.done ? "" : unlinkedFor(r).map(d => row(dTitle(d), "Same site, but not in this report. Tap to choose its inspection.", "link_off", "go", "drawing/" + d.id)).join(""));
}

// ---------- drawings in the inspection report: references, then a close-up of every redline ----------
function closeUps(marks, W, H) {   // areas of the page to show. Each note or text gets its own; other redlines join one they sit in, or are grouped with their neighbors
  const u = Math.max(W, H) / 1200, join = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])], over = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  const room = ([a, b, c, e]) => { const w = Math.min(W, Math.max(c - a + 140 * u, 420 * u)), h = Math.min(H, Math.max(e - b + 140 * u, 260 * u)), x = clamp((a + c - w) / 2, 0, W - w), y = clamp((b + e - h) / 2, 0, H - h); return [x, y, x + w, y + h]; };
  const said = m => m.t === "text" ? m.text : m.note ? m.note.text : "", all = marks.map(m => ({ box: withNote(m).map(bounds).reduce(join), text: said(m), n: 1 })), own = all.filter(a => a.text), groups = [];
  for (const a of all.filter(x => !x.text)) {
    const x = (a.box[0] + a.box[2]) / 2, y = (a.box[1] + a.box[3]) / 2, home = own.find(o => { const [l, t, r, b] = room(o.box); return x > l && x < r && y > t && y < b; }); if (home) { home.box = join(home.box, a.box); home.n++; continue; }
    let g = a; for (let i = groups.length - 1; i >= 0; i--) if (over(room(groups[i].box), room(g.box))) { g = { box: join(g.box, groups[i].box), text: "", n: g.n + groups[i].n }; groups.splice(i, 1); i = groups.length; } groups.push(g);
  }
  return [...own, ...groups].map(g => ({ ...g, box: room(g.box) })).sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0]);
}
function paintMark(cx, m) {
  cx.save(); cx.strokeStyle = cx.fillStyle = INK[m.c]; cx.lineCap = cx.lineJoin = "round";
  if (m.t === "text") { const b = textBox(m); cx.save(); cx.globalAlpha = m.solid ? 1 : 0.85; cx.fillStyle = "#fff"; cx.lineWidth = m.w * 0.06; cx.fillRect(b.x, b.y, b.w, b.h); cx.strokeRect(b.x, b.y, b.w, b.h); cx.restore(); cx.font = `${m.w}px ${face(m)[1]}`; b.lines.forEach((l, i) => cx.fillText(l, b.x + b.pad, b.base(i))); }
  else { const path = new Path2D(pathD(m)); cx.lineWidth = m.w; if (m.t === "hl") cx.globalAlpha = 0.4; if (m.t === "arrow") cx.fill(path); cx.stroke(path); }
  cx.restore();
}
async function drawingReport(r, made) {   // made collects the picture addresses to free after printing
  linkDrawings(); const list = inspectionDrawings(r).filter(markCount); if (!list.length) return ""; await fillDrawings(list); let html = "", num = 0; const kv = (k, v) => `<tr><th>${k}</th><td>${esc((v || "").trim() || "Not entered")}</td></tr>`;
  for (const d of list) {
    const pages = Object.keys(d.marks).map(Number).sort((a, b) => a - b); let shots = "", src = null;
    try {
      src = await openSource(d.kind, await getFile(d.id));
      for (const n of pages) {
        const { W, H } = await src.size(n), k = Math.min(6, Math.sqrt(16e6 / (W * H))), full = document.createElement("canvas"); full.width = Math.floor(W * k); full.height = Math.floor(H * k); await src.draw(full, n, k, 0, 0).promise;
        for (const s of closeUps(d.marks[n], W, H)) {
          const [a, b, c, e] = s.box, z = Math.min(k, 2000 / (c - a), 2000 / (e - b)), pic = document.createElement("canvas"); pic.width = Math.max(1, Math.round((c - a) * z)); pic.height = Math.max(1, Math.round((e - b) * z)); const cx = pic.getContext("2d");
          cx.fillStyle = "#fff"; cx.fillRect(0, 0, pic.width, pic.height); cx.imageSmoothingQuality = "high"; cx.drawImage(full, a * k, b * k, (c - a) * k, (e - b) * k, 0, 0, pic.width, pic.height); cx.setTransform(z, 0, 0, z, -a * z, -b * z); d.marks[n].flatMap(withNote).forEach(m => paintMark(cx, m));
          const url = URL.createObjectURL(await canvasJpg(pic, 0.9)); pic.width = 0; made.push(url);
          shots += `<div class="ds"><b>Markup ${++num} · ${esc([sheetRefs(d, [n], "number"), d.pages > 1 && ((d.sheets || {})[n] || {}).title, `Page ${n} of ${d.pages}`, sheetRefs(d, [n], "rev") && "Rev " + sheetRefs(d, [n], "rev")].filter(Boolean).join(" · "))}</b>${s.text ? `<div class="dn">${esc(s.text)}</div>` : ""}<img src="${url}" alt=""></div>`;
        }
        full.width = 0;
      }
    } catch (e) { logError(e); shots += `<div class="ds"><b>This drawing's markups could not be shown. Open the drawing in N-Spec to check it.</b></div>`; } finally { if (src) src.close(); }
    html += `<h3>${esc(dTitle({ ...d, number: sheetRefs(d, pages, "number") }))}</h3><table>${kv("Drawing title", d.name)}${kv("Drawing number", sheetRefs(d, pages, "number"))}${kv("Drawing set", d.set)}${kv("Revision", sheetRefs(d, pages, "rev"))}${kv("Site", d.site || r.site)}${kv("Engineer", d.engineer)}${kv(pages.length === 1 ? "Page" : "Pages", `${pages.join(", ")} of ${d.pages}`)}</table>${shots}`;
  }
  return `<h2>Drawing markups (${num})</h2>${html}`;
}

// ---------- the redline editor ----------
async function openDrawing(d, startPage) {
  const el = document.createElement("div"); el.className = "mk dw"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Redline drawing");
  const ib = (a, l) => `<button class="dw-b" data-d="${a}" title="${l}" aria-label="${l}">${glyph(a)}</button>`, sep = '<span class="dw-sep"></span>';
  el.innerHTML = `<div class="dw-top"><button class="dw-b dw-lab" data-d="done" title="Back to drawing details">${glyph("done")}Done</button>${sep}<div class="dw-title"><b>${esc(dTitle(d))}</b><span>${esc([d.rev && "Rev " + d.rev, d.site].filter(Boolean).join(" · "))}</span></div>${ib("undo", "Undo")}${ib("redo", "Redo")}${sep}<button class="dw-b dw-lab" data-d="pdf" title="Save marked-up PDF">${glyph("pdf")}Export PDF</button></div>
    <div class="dw-props"><span class="dw-cap">Color</span>${Object.entries(INK).filter(([k]) => k !== "green").map(([k, v]) => `<button class="dw-ink" data-ink="${k}" title="${k[0].toUpperCase() + k.slice(1)}" aria-label="Color ${k}"><i style="background:${v}"></i></button>`).join("")}${sep}<span class="dw-cap dw-wt">Weight</span>${WIDTHS.map(([l], i) => `<button class="dw-w" data-w="${i}" title="${l}" aria-label="${l}"><i style="height:${[1, 2, 4][i]}px"></i></button>`).join("")}<button class="dw-b dw-fs" data-d="font" title="Font and text size" aria-expanded="false" hidden></button><span class="grow"></span>
      <button class="dw-b dw-lab" data-d="edit" hidden>${glyph("edit")}<span>Edit</span></button><button class="dw-b dw-lab" data-d="del" hidden>${glyph("del")}Delete</button></div>
    <div class="dw-tools" role="group" aria-label="Tools">${TOOLS.map(([k, l]) => `<button class="dw-tool" data-tool="${k}" title="${l}" aria-label="${l}">${glyph(k)}</button>`).join("")}</div>
    <div class="dw-view" tabindex="0" aria-label="Drawing. Two fingers or the mouse wheel zoom."><svg class="dw-ov"><g><g class="dw-marks"></g><g class="dw-sel"></g></g></svg></div>
    <div class="dw-font" role="group" aria-label="Font and text size" hidden><span class="dw-cap">Font</span><div>${Object.entries(FACES).map(([k, [l, css]]) => `<button class="dw-b" data-font="${k}" style='font-family:${css}'>${l}</button>`).join("")}</div><span class="dw-cap">Size</span><div>${SIZES.map(s => `<button class="dw-b" data-size="${s}" aria-label="Size ${s}">${s}</button>`).join("")}</div></div>
    <div class="dw-stat"><div class="mk-hint one" role="status">Opening...</div><span class="dw-pages">${ib("prev", "Previous sheet")}<span class="dw-cap">Sheet</span><span class="dw-n"></span>${ib("next", "Next sheet")}</span>${sep}${ib("out", "Zoom out")}<span class="dw-z"></span>${ib("in", "Zoom in")}${ib("fit", "Fit sheet")}${ib("full", "Full screen")}</div>`;
  const view = $(".dw-view", el), svg = $(".dw-ov", el), world = $(".dw-ov > g", el), gMarks = $(".dw-marks", el), gSel = $(".dw-sel", el), hint = $(".mk-hint", el), NS = "http://www.w3.org/2000/svg";
  const mk = (n, a, kids = []) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); e.append(...kids); return e; };
  let src = null, page = 0, W = 1, H = 1, z = 1, x = 0, y = 0, fitted = true, base = null, baseK = 1, detail = null, job = null, timer = 0, turn = 0, tool = "select", ink = "red", hlInk = "yellow", wi = 1, ts = 0, tf = "", sel = -1, onNote = false, draft = null, act = null, stylus = false, closed = false, busy = false; const undo = [], redo = [], down = new Map();
  const marks = () => d.marks[page] || [], unit = () => Math.max(W, H) / 1200, widthFor = t => unit() * (t === "text" ? ts || WIDTHS[wi][2] : WIDTHS[wi][1] * (t === "hl" ? 7 : 1));
  const close = () => { if (closed) return; closed = true; ED = null; clearTimeout(timer); if (job) job.cancel(); watch.disconnect(); document.removeEventListener("keydown", keys); document.removeEventListener("fullscreenchange", fullEnd); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); $("#app").inert = false; el.remove(); if (src) src.close(); };
  const dpr = () => Math.min(3, devicePixelRatio || 1);

  // full screen: the title bar goes away and undo and redo move under the tools. Where the browser can't go full screen (iPhone), the drawing still gets the extra room.
  function setFull(on) { const u = $("[data-d=undo]", el), r = $("[data-d=redo]", el), b = $("[data-d=full]", el), l = on ? "Exit full screen" : "Full screen"; el.classList.toggle("full", on); if (on) $(".dw-tools", el).append(u, r); else $(".dw-title", el).after(u, r); b.innerHTML = glyph(on ? "unfull" : "full"); b.title = l; b.setAttribute("aria-label", l); }
  const fullEnd = () => { if (!document.fullscreenElement) setFull(false); };
  async function toggleFull() { const on = !el.classList.contains("full"); setFull(on); try { if (on) await document.documentElement.requestFullscreen({ navigationUI: "hide" }); else if (document.fullscreenElement) await document.exitFullscreen(); } catch { /* not allowed here: the larger layout is enough */ } }

  // changes: each one keeps the page's earlier marks, so undo and redo swap them back
  function edit(change) { const n = page, before = JSON.stringify(marks()); const list = structuredClone(marks()); change(list); commit(n, before, list); }
  function commit(n, before, list) { if (list.length) d.marks[n] = list; else delete d.marks[n]; undo.push([n, before]); if (undo.length > 100) undo.shift(); redo.length = 0; paint(); saveDrawing(d); }
  async function swap(from, to) { const s = from.pop(); if (!s) return; const [n, old] = s; to.push([n, JSON.stringify(d.marks[n] || [])]); const list = JSON.parse(old); if (list.length) d.marks[n] = list; else delete d.marks[n]; sel = -1; if (n !== page) await show(n); paint(); saveDrawing(d); }

  function draw(m, i) {
    if (m.t === "text") { const b = textBox(m), t = mk("text", { "font-family": face(m)[1], "font-size": m.w, fill: INK[m.c], "xml:space": "preserve" }, b.lines.map((l, j) => { const s = mk("tspan", { x: b.x + b.pad, y: b.base(j) }); s.textContent = l; return s; })); return mk("g", { "data-i": i }, [mk("rect", { x: b.x, y: b.y, width: b.w, height: b.h, fill: "#fff", "fill-opacity": m.solid ? 1 : 0.85, stroke: INK[m.c], "stroke-width": m.w * 0.06, "stroke-opacity": m.solid ? 1 : 0.85 }), t]); }
    const p = { d: pathD(m), fill: "none", "stroke-linecap": "round", "stroke-linejoin": "round" };
    return mk("g", { "data-i": i }, [mk("path", { ...p, fill: m.t === "arrow" ? INK[m.c] : "none", stroke: INK[m.c], "stroke-width": m.w, "stroke-opacity": m.t === "hl" ? 0.4 : 1 }), mk("path", { ...p, class: "dw-hit", stroke: "transparent", "stroke-width": 26, "vector-effect": "non-scaling-stroke" })]);
  }
  function drawAll(m, i) {
    if (!m.note) return draw(m, i); const l = leader(m), box = mk("g", { "data-note": i }, [draw(noteMark(m), i)]); if (!m.note.text) box.setAttribute("opacity", 0.6);
    return mk("g", {}, [...(l ? [mk("path", { d: pathD(l), class: "dw-lead", stroke: INK.red, "stroke-width": l.w, "stroke-linecap": "round", "pointer-events": "none" })] : []), draw(m, i), box]);
  }
  function place(m) {   // the first free spot beside the shape
    const [x0, y0, x1, y1] = bounds(m), g = 45 * unit(), taken = marks().flatMap(o => o === m ? [bounds(o)] : o.note ? [bounds(o), bounds(noteMark(o))] : [bounds(o)]); m.note.x = m.note.y = 0; const [, , w, h] = bounds(noteMark(m));
    const up = y0 - h - g * 0.4, low = y1 + g * 0.4, mid = (y0 + y1 - h) / 2, cx = (x0 + x1 - w) / 2, spots = [[x1 + g, up], [x0 - g - w, up], [x1 + g, low], [x0 - g - w, low], [x1 + g, mid], [x0 - g - w, mid], [cx, y0 - g - h], [cx, y1 + g]], fits = ([a, b]) => a >= 0 && b >= 0 && a + w <= W && b + h <= H;
    const s = spots.find(([a, b]) => fits([a, b]) && !taken.some(t => a < t[2] && a + w > t[0] && b < t[3] && b + h > t[1])) || spots.find(fits) || spots[0]; m.note.x = s[0]; m.note.y = s[1]; keepOn(m);
  }
  const within = (m, q) => { const [a, b, c, e] = bounds(m); return q[0] >= a && q[0] <= c && q[1] >= b && q[1] <= e; };
  function cornerAt([a, b, c, e], q, sides) {   // which corner, or side of a text box, a touch is close to, if any
    const rx = Math.min(24 / z, (c - a) / 3), ry = Math.min(24 / z, (e - b) / 3), x = Math.abs(q[0] - a) < rx ? 0 : Math.abs(q[0] - c) < rx ? 1 : -1, y = Math.abs(q[1] - b) <= ry ? 0 : Math.abs(q[1] - e) <= ry ? 1 : -1; return x < 0 ? "" : y >= 0 ? `c${x}${y}` : sides ? `s${x}` : "";
  }
  function stretch(m, a, X, Y) {   // drag a handle to X, Y; the opposite corner stays where it was
    const [x0, y0, x1, y1] = a.box, right = a.grip[1] === "1", low = a.grip[2] === "1", w = right ? X - x0 : x1 - X, h = low ? Y - y0 : y1 - Y;
    if (a.grip[0] === "e") { const j = +a.grip[1]; m.p[j] = X; m.p[j + 1] = Y; }
    else if (onNote || m.t === "text") {
      const o = onNote ? m.note : m, put = (x, y, w, h) => { x = clamp(x, 0, Math.max(0, W - w)); y = clamp(y, 0, Math.max(0, H - h)); if (onNote) { o.x = x; o.y = y; } else o.p = [x, y]; }, s = a.size, u = unit(), wide = x1 - x0, high = y1 - y0;
      if (a.grip[0] === "s") { const t = onNote ? noteMark(m) : m; o.bw = Math.min(W, Math.max(w, longest(t.text, t) * o.w + o.w * 0.6)); o.bh = 1; put(right ? x0 : x1 - o.bw, y0, o.bw, high); if (onNote) keepOn(m); }   // a side changes the width only: the words stack and the height follows
      else { const k = clamp((w * wide + h * high) / (wide * wide + high * high), Math.min(1, 6 * u / s.w), Math.max(1, Math.min(200 * u / s.w, W / wide, H / high))); o.w = s.w * k; if (s.bw) { o.bw = s.bw * k; o.bh = s.bh * k; } put(right ? x0 : x1 - wide * k, low ? y0 : y1 - high * k, wide * k, high * k); } }   // a corner scales box and text together
    else if (SHAPES.includes(m.t)) m.p = [right ? x0 : x1, low ? y0 : y1, X, Y];
    else { const kx = x1 - x0 > 1 ? Math.max(0.05, w / (x1 - x0)) : 1, ky = y1 - y0 > 1 ? Math.max(0.05, h / (y1 - y0)) : 1, fx = right ? x0 : x1, fy = low ? y0 : y1; m.p = a.from.map((v, i) => i % 2 ? fy + (v - fy) * ky : fx + (v - fx) * kx); }
  }
  function keepOn(m) { const [a, b, c, e] = bounds(noteMark(m)); m.note.x = clamp(a, 0, W - c + a); m.note.y = clamp(b, 0, H - e + b); }
  async function fill(i, fresh) {   // type the note of shape i; fresh means the shape was just drawn, so both are one undo step
    const n = page, had = marks()[i].note; busy = true; const t = await askText(had ? had.text : "", "Markup note", fresh ? "No note" : "Cancel"); busy = false; if (closed || (t === null && !fresh)) return;
    if (fresh) { const m = marks()[i]; if (t) { m.note.text = t; place(m); } else delete m.note; sel = i; onNote = !!t; paint(); saveDrawing(d); return; }
    if (!t) { if (had) edit(l => { delete l[i].note; }); onNote = false; paint(); return; }
    edit(l => { const m = l[i], empty = !m.note || !m.note.text; m.note = { ...(m.note || { x: 0, y: 0, w: widthFor("text"), ...(tf && { f: tf }) }), text: t }; if (empty) place(m); else keepOn(m); }); sel = i; onNote = true; paint();
  }
  function paint() {
    gMarks.replaceChildren(...marks().map(drawAll), ...(draft ? [draw(draft, -1)] : [])); gSel.replaceChildren(); const m = marks()[sel]; if (!m || !m.note) onNote = false;
    if (m) { const [a, b, c, e] = bounds(onNote ? noteMark(m) : m), o = 6 / z; gSel.append(mk("rect", { x: a - o, y: b - o, width: c - a + o * 2, height: e - b + o * 2, fill: "none", stroke: "#1257D6", "stroke-width": 1.5, "stroke-dasharray": "6 4", "vector-effect": "non-scaling-stroke", "pointer-events": "none" }));
      const [l, t, r, u] = bounds(onNote ? noteMark(m) : m), big = clamp(Math.min(r - l, u - t) * z / 3, 13, 22) / z, dot = (k, cx, cy, rad) => gSel.append(mk("circle", { cx, cy, r: 5 / z, fill: "#fff", stroke: "#1257D6", "stroke-width": 1.5 / z }), mk("circle", { cx, cy, r: rad, fill: "transparent", "data-grip": k }));
      if (m.t === "line" || m.t === "arrow") { dot("e0", m.p[0], m.p[1], 22 / z); dot("e2", m.p[2], m.p[3], 22 / z); } else { dot("c00", l - o, t - o, big); dot("c10", r + o, t - o, big); dot("c01", l - o, u + o, big); dot("c11", r + o, u + o, big); if (onNote || m.t === "text") { const s = (u - t) * z < 60 ? 22 / z : o, mid = (t + u) / 2; dot("s0", l - s, mid, 13 / z); dot("s1", r + s, mid, 13 / z); } } }
    const shown = m ? m.c : tool === "hl" ? hlInk : ink;
    el.querySelectorAll("[data-tool]").forEach(b => b.setAttribute("aria-pressed", b.dataset.tool === tool)); el.querySelectorAll("[data-ink]").forEach(b => b.setAttribute("aria-pressed", b.dataset.ink === shown)); el.querySelectorAll("[data-w]").forEach(b => b.setAttribute("aria-pressed", +b.dataset.w === wi));
    $("[data-d=undo]", el).disabled = !undo.length; $("[data-d=redo]", el).disabled = !redo.length; $("[data-d=del]", el).hidden = !m; $("[data-d=edit]", el).hidden = !m || (m.t !== "text" && !SHAPES.includes(m.t)); $("[data-d=edit] span", el).textContent = m && m.t !== "text" ? (m.note ? "Edit note" : "Add note") : "Edit";
    $(".dw-pages", el).hidden = d.pages < 2; $(".dw-n", el).textContent = `${page} / ${d.pages}`; $("[data-d=prev]", el).disabled = page < 2; $("[data-d=next]", el).disabled = page >= d.pages; view.classList.toggle("selecting", tool === "select");
    const txt = m ? (onNote ? m.note : m.t === "text" ? m : null) : tool === "text" ? { w: widthFor("text"), f: tf } : null, fs = $("[data-d=font]", el), pick = $(".dw-font", el), size = txt && Math.round(txt.w / unit()); if (!txt) pick.hidden = true;   // text gets the font button in place of line weights
    fs.hidden = !txt; el.querySelectorAll(".dw-w, .dw-wt").forEach(b => { b.hidden = !!txt; }); fs.setAttribute("aria-expanded", !pick.hidden);
    if (txt) { fs.textContent = `${face(txt)[0]} ${size}`; el.querySelectorAll("[data-font]").forEach(b => b.setAttribute("aria-pressed", b.dataset.font === (txt.f || "arial"))); el.querySelectorAll("[data-size]").forEach(b => b.setAttribute("aria-pressed", +b.dataset.size === size)); }
    if (src) hint.textContent = onNote ? "Corner: size. Side: width. Middle: move. Tap: edit" : m ? "Hold the middle to move, a corner to resize" : tool === "select" ? `Double-tap to circle and note, ${d.pages > 1 ? "swipe to change page" : "or drag to pan"}` : tool === "text" ? "Tap to place text" : TOOLS.find(k => k[0] === tool)[1];
  }

  // the page is drawn once as a whole, then the visible part is redrawn sharp after zooming or panning stops
  function layout() {
    const vw = view.clientWidth, vh = view.clientHeight; if (!vw || !vh) return; const fit = Math.min(vw / W, vh / H) * 0.97; if (fitted) z = fit;
    z = clamp(z, fit * 0.6, Math.max(fit * 4, 10)); const keep = 0.35; if (fitted) { x = (vw - W * z) / 2; y = (vh - H * z) / 2; } x = clamp(x, vw * keep - W * z, vw * (1 - keep)); y = clamp(y, vh * keep - H * z, vh * (1 - keep));
    const put = (c, l, t, w, h) => { c.style.left = x + l * z + "px"; c.style.top = y + t * z + "px"; c.style.width = w * z + "px"; c.style.height = h * z + "px"; };
    if (base) put(base, 0, 0, W, H); if (detail) put(detail.c, ...detail.at); world.setAttribute("transform", `translate(${x} ${y}) scale(${z})`); $(".dw-z", el).textContent = Math.round(z * 75) + "%"; clearTimeout(timer); timer = setTimeout(sharpen, 180);
  }
  async function sharpen() {
    if (!base || closed || down.size) return; const k = z * dpr(); if (k <= baseK * 1.05 && k > baseK * 0.9) { if (detail) { detail.c.remove(); detail = null; } return; }
    const l = Math.max(0, -x / z), t = Math.max(0, -y / z), r = Math.min(W, (view.clientWidth - x) / z), b = Math.min(H, (view.clientHeight - y) / z); if (r <= l || b <= t) return;
    const c = document.createElement("canvas"); c.width = Math.ceil((r - l) * k); c.height = Math.ceil((b - t) * k); c.className = "dw-page"; if (job) job.cancel(); const mine = job = src.draw(c, page, k, l * k, t * k);
    try { await mine.promise; } catch (e) { if (job === mine) logError(e); return; } if (job !== mine || closed) return; job = null; if (detail) detail.c.remove(); detail = { c, at: [l, t, c.width / k, c.height / k] }; base.after(c); layout(); clearTimeout(timer);
  }
  async function show(n) {
    const mine = ++turn; if (job) { job.cancel(); job = null; } clearTimeout(timer); hint.textContent = "Opening..."; const s = await src.size(n), c = document.createElement("canvas"), k = Math.min(2, Math.sqrt(4e6 / (s.W * s.H)));
    c.width = Math.ceil(s.W * k); c.height = Math.ceil(s.H * k); c.className = "dw-page"; await src.draw(c, n, k, 0, 0).promise; if (mine !== turn || closed) return;
    if (base) base.remove(); if (detail) { detail.c.remove(); detail = null; } base = c; baseK = k; W = s.W; H = s.H; page = n; sel = -1; draft = act = null; fitted = true; view.prepend(c); layout(); paint();
  }
  const zoomAt = (f, cx, cy) => { const old = z, fit = Math.min(view.clientWidth / W, view.clientHeight / H) * 0.97; fitted = false; z = clamp(z * f, fit * 0.6, Math.max(fit * 4, 10)); x = cx - (cx - x) * z / old; y = cy - (cy - y) * z / old; layout(); paint(); };

  // one finger draws, or pans with Select; two fingers always pan and zoom. Once a stylus is used, fingers only pan.
  const at = e => { const b = view.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; }, onPage = ([a, b]) => [clamp((a - x) / z, 0, W), clamp((b - y) / z, 0, H)];
  const pair = () => { const [a, b] = [...down.values()]; return { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 }; };
  const dropAct = () => { if (act && act.before) { const l = JSON.parse(act.before); if (l.length) d.marks[page] = l; } draft = act = null; };
  // double tap on an empty spot: a circle there with its text box, ready to fill in and adjust. Pen and highlighter are left out (a tap is a dot), and Text (a tap places text).
  let lastTap = null, start = null;
  function addShape(m) { m.note = { x: 0, y: 0, w: widthFor("text"), ...(tf && { f: tf }), text: "" }; place(m); edit(s => { s.push(m); }); fill(marks().length - 1, true); }
  function doubleTap(e, a, p) {
    const [X, Y] = [(p[0] - x) / z, (p[1] - y) / z], free = a && a.hit === -1 && ((a.k === "pan" && !a.moved) || (a.k === "draw" && !FREE.includes(tool) && Math.hypot(p[0] - a.p[0], p[1] - a.p[1]) <= 6)) && X >= 0 && Y >= 0 && X <= W && Y <= H;
    const was = lastTap; lastTap = free && e.type === "pointerup" ? { t: e.timeStamp, p } : null; if (!lastTap || !was || e.timeStamp - was.t > 400 || Math.hypot(p[0] - was.p[0], p[1] - was.p[1]) > 30) return false; lastTap = null;
    if (marks().length >= MAX_MARKS) { toast("This page has the most redlines it can hold"); return false; }
    const r = Math.min(120 / z, 225 * unit(), W / 2, H / 2), cx = clamp(X, r, W - r), cy = clamp(Y, r, H - r); draft = act = null; addShape({ t: "oval", c: ink, w: widthFor("oval"), p: [cx - r, cy - r, cx + r, cy + r] }); return true;
  }
  function swipe(p) {   // the page a sideways swipe leads to, or 0. Only while the whole width is in view; zoomed in, a drag just pans
    const dx = p[0] - start.p[0], dy = p[1] - start.p[1], vw = view.clientWidth, n = page + (dx < 0 ? 1 : -1); if (d.pages < 2 || W * z > vw + 1 || Math.abs(dx) < Math.min(70, vw * 0.2) || Math.abs(dx) < Math.abs(dy) * 1.5) return 0;
    if (n < 1 || n > d.pages) { ({ x, y, fitted } = start); return 0; } return n;   // first or last page: slide back
  }
  view.onpointerdown = e => {
    if (!base || busy || e.target.closest("button")) return; e.preventDefault(); view.focus({ preventScroll: true }); if (e.pointerType === "pen") stylus = true; const p = at(e); down.set(e.pointerId, p); start = { p, x, y, fitted }; $(".dw-font", el).hidden = true; try { view.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    if (down.size === 2) { dropAct(); act = { k: "pinch", ...pair() }; paint(); return; } if (down.size > 2) return;
    const q = onPage(p); if (e.button === 1 || (stylus && e.pointerType === "touch")) { act = { k: "pan", p }; return; }
    const nt = e.target.closest("[data-note]"), g = nt || e.target.closest("[data-i]"); let i = g ? +(nt ? g.dataset.note : g.dataset.i) : -1; const now = () => JSON.stringify(marks()), old = marks()[sel], grip = e.target.dataset.grip;
    const hold = (m, k, more) => { const box = bounds(onNote ? noteMark(m) : m), end = k[0] === "e" ? m.p.slice(+k[1], +k[1] + 2) : [box[k[1] === "1" ? 2 : 0], box[k[2] === "1" ? 3 : 1]]; act = { k: "grip", grip: k, box, q, off: [end[0] - q[0], end[1] - q[1]], from: [...m.p], size: { ...(onNote ? m.note : m) }, before: now(), ...more }; };
    if (grip && old) { hold(old, grip); return; }
    const body = i < 0 && old && SHAPES.includes(old.t) && within(old, q); if (body) { i = sel; onNote = false; }   // the middle of a selected shape
    // whatever the tool, an item that is already selected can be dragged, and so can any text box; a tap on anything else selects it (see onpointerup)
    const again = i >= 0 && sel === i && onNote === !!nt; if (i >= 0 && (tool === "select" || again || ((nt || marks()[i].t === "text") && !FREE.includes(tool)))) {
      const m = marks()[i]; sel = i; onNote = !!nt; const boxed = nt || m.t === "text", near = boxed || SHAPES.includes(m.t) ? cornerAt(bounds(nt ? noteMark(m) : m), q, boxed) : "";
      if (near) { hold(m, near, nt && { note: m.note, again }); paint(); return; }   // toward a corner or side resizes, the middle moves
      act = nt ? { k: "note", q, from: m.note, again, before: now() } : { k: "move", q, from: [...m.p], note: m.note, before: now() }; paint(); return; }
    if (i < 0 && !FREE.includes(tool) && tool !== "text") i = marks().map((m, j) => [m, j]).filter(([m]) => SHAPES.includes(m.t) && within(m, q)).sort(([a], [b]) => { const s = m => Math.abs((m.p[2] - m.p[0]) * (m.p[3] - m.p[1])); return s(a) - s(b); }).map(([, j]) => j)[0] ?? -1;   // a tap inside a shape selects the smallest one there
    const tap = { hit: i, hitNote: !!nt, had: sel >= 0 }; sel = -1; onNote = false; if (tool === "select") { act = { k: "pan", p, at: p, ...tap }; paint(); return; }
    if (tool === "text") { act = { k: "text", q, p, ...tap }; paint(); return; } if (marks().length >= MAX_MARKS) toast("This page has the most redlines it can hold"); draft = { t: tool, c: tool === "hl" ? hlInk : ink, w: widthFor(tool), p: [...q, ...q] }; act = { k: "draw", p, ...tap }; paint();
  };
  view.onpointermove = e => {
    if (!down.has(e.pointerId)) return; const p = at(e), q = onPage(p); down.set(e.pointerId, p); if (!act) return;
    if (act.k === "pinch" && down.size === 2) { const n = pair(), old = act; act = { k: "pinch", ...n }; x += n.x - old.x; y += n.y - old.y; zoomAt(n.d / old.d, n.x, n.y); }
    if (act.k === "pan") { fitted = false; x += p[0] - act.p[0]; y += p[1] - act.p[1]; act.p = p; if (act.at && Math.hypot(p[0] - act.at[0], p[1] - act.at[1]) > 6) act.moved = true; layout(); }
    if (act.k === "draw") {
      if (FREE.includes(draft.t)) { const more = e.getCoalescedEvents ? e.getCoalescedEvents() : []; for (const c of more.length ? more : [e]) { const [a, b] = onPage(at(c)), l = draft.p; if (Math.hypot(a - l[l.length - 2], b - l[l.length - 1]) * z >= 1.5 && l.length < 20000) l.push(a, b); } }
      else { draft.p[2] = q[0]; draft.p[3] = q[1]; } paint(); }
    if (act.k === "move") { const m = marks()[sel], b = bounds({ ...m, p: act.from }), dx = clamp(q[0] - act.q[0], -b[0], W - b[2]), dy = clamp(q[1] - act.q[1], -b[1], H - b[3]); if (Math.hypot(dx, dy) * z > 3) act.moved = true; if (act.moved) { m.p = act.from.map((v, i) => v + (i % 2 ? dy : dx)); if (act.note) { m.note = { ...act.note, x: act.note.x + dx, y: act.note.y + dy }; keepOn(m); } paint(); } }
    if (act.k === "note") { const m = marks()[sel], dx = q[0] - act.q[0], dy = q[1] - act.q[1]; if (Math.hypot(dx, dy) * z > 3) act.moved = true; if (act.moved) { m.note = { ...act.from, x: act.from.x + dx, y: act.from.y + dy }; keepOn(m); paint(); } }
    if (act.k === "grip") { if (Math.hypot(q[0] - act.q[0], q[1] - act.q[1]) * z > 3) act.moved = true; if (act.moved) { stretch(marks()[sel], act, clamp(q[0] + act.off[0], 0, W), clamp(q[1] + act.off[1], 0, H)); paint(); } }
  };
  view.onpointerup = view.onpointercancel = e => {
    if (!down.delete(e.pointerId)) return; const a = act; if (doubleTap(e, a, at(e))) { layout(); return; } if (!a) { if (!down.size) layout(); return; }
    if (e.type === "pointercancel") dropAct(); else if (a.k === "draw") {
      const m = draft, free = FREE.includes(m.t), [l, t, r, b] = bounds(m), tiny = Math.hypot(r - l, b - t) * z <= (free ? 4 : 6); draft = null;
      if (tiny && a.hit >= 0) { sel = a.hit; onNote = a.hitNote; }   // a tap on something selects it
      else if ((free ? !(tiny && a.had) : !tiny) && marks().length < MAX_MARKS) { if (SHAPES.includes(m.t)) addShape(m); else edit(s => { s.push(m); }); } }
    else if ((a.k === "text" || (a.k === "pan" && !a.moved)) && a.hit >= 0) { sel = a.hit; onNote = a.hitNote; }
    else if (a.k === "text" && marks().length >= MAX_MARKS) toast("This page has the most redlines it can hold");
    else if (a.before && a.moved) commit(page, a.before, marks()); else if (a.k === "text") write(a.q); else if ((a.k === "note" && (a.again || !a.from.text)) || (a.k === "grip" && a.note && (a.again || !a.note.text))) fill(sel);
    const to = a.k === "pan" && e.type === "pointerup" ? swipe(at(e)) : 0; act = null; paint(); layout(); if (to) guard(() => show(to));   // after a pinch, a finger left down does nothing until it is lifted
  };
  view.onwheel = e => { if (!base) return; e.preventDefault(); zoomAt(Math.exp(-clamp(e.deltaY, -200, 200) * (e.deltaMode ? 0.05 : 0.002)), ...at(e)); }; view.oncontextmenu = e => e.preventDefault();

  async function write(q, i = -1) {   // new text at q, or edit mark i
    busy = true; const t = await askText(i < 0 ? "" : marks()[i].text); busy = false; if (t === null || closed) return;
    if (!t) { if (i >= 0) { edit(l => { l.splice(i, 1); }); sel = -1; paint(); } return; } if (i >= 0) { edit(l => { l[i].text = t; }); return; }
    const m = { t: "text", c: ink, w: widthFor("text"), ...(tf && { f: tf }), p: q, text: t }, b = textBox(m); m.p = [clamp(q[0], 0, W - b.w), clamp(q[1] - b.h / 2, 0, H - b.h)]; edit(l => { l.push(m); }); sel = marks().length - 1; tool = "select"; paint();
  }
  function setFont(change) {   // font or size for the selected text, and for text added after it. A resized box keeps its width and closes up around the text
    if (change.f !== undefined) tf = change.f; if (change.size) ts = change.size; if (sel < 0) { paint(); return; }
    edit(l => { const m = l[sel], o = onNote ? m.note : m; if (change.size) o.w = change.size * unit(); if (change.f) o.f = change.f; else if (change.f === "") delete o.f;
      if (o.bw) { o.bw = Math.min(W, Math.max(o.bw, longest(o.text, o) * o.w + o.w * 0.6)); o.bh = 1; } if (onNote) keepOn(m); else { const b = textBox(m); m.p = [clamp(b.x, 0, W - b.w), clamp(b.y, 0, H - b.h)]; } });
  }
  const remove = () => { if (sel < 0) return; const i = sel; if (onNote) { onNote = false; edit(l => { delete l[i].note; }); return; } sel = -1; edit(l => { l.splice(i, 1); }); };
  const act1 = { done: () => go("drawing/" + d.id), undo: () => swap(undo, redo), redo: () => swap(redo, undo), in: () => zoomAt(1.5, view.clientWidth / 2, view.clientHeight / 2), out: () => zoomAt(1 / 1.5, view.clientWidth / 2, view.clientHeight / 2), fit: () => { fitted = true; layout(); paint(); }, prev: () => page > 1 && show(page - 1), next: () => page < d.pages && show(page + 1), del: remove, full: toggleFull, font: () => { const p = $(".dw-font", el); p.hidden = !p.hidden; paint(); }, edit: () => marks()[sel].t === "text" ? write(null, sel) : fill(sel), pdf: () => savePdf(d) };
  const guard = async f => { if (busy || !src || down.size) return; try { await f(); } catch (e) { logError(e); toast("Something went wrong. It's logged under More."); paint(); } };
  el.onclick = e => {
    const b = e.target.closest("button"); if (!b) return; const s = b.dataset, m = marks()[sel]; if (s.d === "done") { act1.done(); return; } if (busy || !src || down.size) return; if (s.d) { guard(act1[s.d]); return; }
    if (s.font) { setFont({ f: s.font === "arial" ? "" : s.font }); return; } if (s.size) { setFont({ size: +s.size }); return; }
    if (s.tool) { $(".dw-font", el).hidden = true; tool = s.tool; sel = -1; } if (s.ink) { if (m) edit(l => { l[sel].c = s.ink; }); else if (tool === "hl") hlInk = s.ink; else ink = s.ink; }
    if (s.w) { wi = +s.w; if (m) edit(l => { if (onNote) { l[sel].note.w = widthFor("text"); keepOn(l[sel]); } else l[sel].w = widthFor(m.t); }); } paint();
  };
  function keys(e) {
    if ($(".dialog-bg, .sheet-bg")) return; const k = e.key.toLowerCase(), c = e.ctrlKey || e.metaKey;
    const f = c && k === "z" ? (e.shiftKey ? act1.redo : act1.undo) : c && k === "y" ? act1.redo : k === "delete" || k === "backspace" ? act1.del : k === "escape" ? () => { sel = -1; paint(); } : k === "pageup" ? act1.prev : k === "pagedown" ? act1.next : k === "+" || k === "=" ? act1.in : k === "-" ? act1.out : null; if (f && !(c && "+-=".includes(k))) { e.preventDefault(); guard(f); }
  }
  const watch = new ResizeObserver(() => { layout(); });
  document.body.append(el); $("#app").inert = true; ED = { d, close }; document.addEventListener("keydown", keys); document.addEventListener("fullscreenchange", fullEnd); watch.observe(view); paint();
  try { const s = await openSource(d.kind, await getFile(d.id)); if (closed) { s.close(); return; } src = s; await show(clamp(startPage || 1, 1, d.pages)); }
  catch (e) { logError(e); if (!closed) { close(); toast("That drawing couldn't be opened"); go("drawing/" + d.id); } }
}
function askText(old, title = "Redline text", no = "Cancel") {
  return new Promise(done => {
    const d = document.createElement("div"); d.className = "dialog-bg"; d.innerHTML = `<form class="dialog" role="dialog" aria-modal="true" aria-label="${title}"><h2>${title}</h2><textarea class="dw-text" rows="4" maxlength="1000" aria-label="Text"></textarea><div class="actions"><button type="button" class="btn text">${no}</button><button type="submit" class="btn filled">${old ? "Save" : "Add"}</button></div></form>`;
    const t = $("textarea", d), end = v => { d.remove(); done(v); }; t.value = old; $("[type=button]", d).onclick = () => end(null); d.onkeydown = e => { if (e.key === "Escape") end(null); }; $("form", d).addEventListener("submit", e => { e.preventDefault(); end(t.value.replace(/\r/g, "").replace(/\t/g, "  ").trim()); }); document.body.append(d); t.focus();
  });
}
let saving = false;
async function savePdf(d) {
  if (saving) return; saving = true; toast("Making the PDF...");
  try { const { blob, flat } = await markedPdf(d); download(`${dTitle(d)}${d.rev ? " rev " + d.rev : ""} redlines.pdf`.replace(/[\\/:*?"<>|·]/g, " ").replace(/ +/g, " "), blob); toast(flat ? "Saved to your downloads. This file is locked, so its pages were saved as pictures." : "Marked-up PDF saved to your downloads"); }
  catch (e) { logError(e); toast("The PDF couldn't be made. It's logged under More."); } finally { saving = false; }
}

// ---------- backup ----------
const drawingsBackup = async () => { const out = []; for (const d of DRAWINGS) out.push({ ...d, file: await toData(await getFile(d.id)) }); return out; };
const boxSize = o => ({ ...([o.bw, o.bh].every(v => Number.isFinite(v) && v > 0 && v <= 50000) ? { bw: o.bw, bh: o.bh } : {}), ...(o.f === "times" || o.f === "courier" ? { f: o.f } : {}) });
function cleanMark(m) {   // a restored file is untrusted
  if (!m || !TOOLS.some(t => t[0] === m.t && t[0] !== "select") || !Object.hasOwn(INK, m.c) || !(m.w > 0 && m.w < 2000) || !Array.isArray(m.p) || m.p.length % 2 || m.p.length > 20002 || !m.p.every(v => Number.isFinite(v) && v >= 0 && v <= 50000)) return null;
  if (m.t === "text") return m.p.length === 2 && str(m.text, 1000).trim() ? { t: m.t, c: m.c, w: m.w, p: [...m.p], text: str(m.text, 1000), ...boxSize(m) } : null; if (FREE.includes(m.t) ? m.p.length < 4 : m.p.length !== 4) return null; const o = { t: m.t, c: m.c, w: m.w, p: [...m.p] }, n = m.note, okN = v => Number.isFinite(v) && v >= 0 && v <= 50000; if (n && SHAPES.includes(m.t) && okN(n.x) && okN(n.y) && n.w > 0 && n.w < 2000 && str(n.text, 1000).trim()) o.note = { x: n.x, y: n.y, w: n.w, text: str(n.text, 1000), ...boxSize(n) }; return o;
}
function cleanDrawing(r) {
  if (!r || !okId(r.id) || !["pdf", "image"].includes(r.kind) || !Number.isInteger(r.pages) || r.pages < 1 || r.pages > 10000) return null; const marks = {};
  for (const [k, a] of Object.entries(r.marks || {})) if (/^[1-9]\d{0,4}$/.test(k) && +k <= r.pages && Array.isArray(a)) { const l = a.slice(0, MAX_MARKS).map(cleanMark).filter(Boolean); if (l.length) marks[k] = l; }
  return { id: r.id, kind: r.kind, name: str(r.name), number: str(r.number), rev: str(r.rev), site: str(r.site), set: str(r.set), engineer: str(r.engineer), insp: r.insp === "none" || okId(r.insp) ? r.insp : "", pages: r.pages, marks, file: str(r.file), read: r.read ? 1 : 0, auto: Object.fromEntries(Object.keys(TB_KEYS).filter(k => r.auto && str(r.auto[k])).map(k => [k, str(r.auto[k])])), sheets: cleanSheets(r.sheets), logo: r.logo ? 1 : 0, fromLogo: r.fromLogo ? 1 : 0, seen: (Array.isArray(r.seen) ? r.seen : []).filter(n => Number.isInteger(n) && n > 0).slice(0, 500), created: num(r.created), updated: num(r.updated) };
}
function fileBlob(data, kind) { const head = kind === "pdf" ? "data:application/pdf;base64," : "data:image/jpeg;base64,"; if (typeof data !== "string" || !data.startsWith(head)) return null; try { const b = atob(data.slice(head.length)), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return new Blob([a], { type: head.slice(5, -8) }); } catch { return null; } }
async function restoreDrawings(list) {
  let n = 0; for (const raw of Array.isArray(list) ? list : []) { const d = cleanDrawing(raw), blob = d && fileBlob(raw.file, d.kind); if (!blob) continue; const i = DRAWINGS.findIndex(x => x.id === d.id); if (i >= 0 && DRAWINGS[i].updated >= d.updated) continue; await putDrawing(d, blob); if (i >= 0) DRAWINGS[i] = d; else DRAWINGS.push(d); n++; }
  return n;
}

// ---------- screens ----------
const drawingAt = () => DRAWINGS.find(d => d.id === parts()[1]), byAdded = (a, b) => b.created - a.created;
SCREENS.drawings = () => { linkDrawings();
  const list = [...DRAWINGS].sort(byAdded), site = d => d.site.trim() || "No site", sites = [...new Set(list.map(site))];
  return ["Drawings", `<div class="btns">${btn("Upload drawing", "addDrawing", "", "charged grow", "upload_file")}</div><div class="muted f13">PDF, JPG or PNG. Drawings stay on this device unless you share their inspection, and your original file is never changed.</div>` + (sites.map(s => label(s) + list.filter(d => site(d) === s).map(d => row(dTitle(d), [d.rev && "Rev " + d.rev, plural(d.pages, "page"), plural(markCount(d), "redline"), inspectionOf(d) ? "In " + tpl(inspectionOf(d)).name + " report" : d.insp !== "none" && "Not in a report", new Date(d.created).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })].filter(Boolean).join(" · "), "architecture", "go", "drawing/" + d.id)).join("")).join("") || empty("No drawings yet", "Upload one to start redlining.")), "home"];
};
SCREENS.drawing = () => {
  linkDrawings(); const d = drawingAt(); if (!d) return ["Not found", empty("This drawing isn't here", "It may have been deleted."), "drawings"]; const own = inspectionOf(d), pages = Object.keys(d.marks).sort((a, b) => a - b); if (d.read && !d.logo || d.kind === "image" && !d.logo) readPictures(d).catch(logError); if (d.kind === "pdf" && !d.read && !d.trying) { d.trying = true; fillDrawings([d]).finally(() => { delete d.trying; if (d.read && drawingAt() === d && parts()[0] === "drawing" && !/INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName)) route(true); }); }
  return ["Drawing", `<div class="btns">${btn("Open and redline", "go", "markup/" + d.id, "charged grow", "edit")}${btn("Save marked-up PDF", "drawingPdf", d.id, "tonal", "download")}</div><div class="panel"><div class="two">${field("name", "Drawing title", d.name)}${field("number", "Drawing number", d.number)}${field("set", "Drawing set", d.set || "")}${field("rev", "Revision", d.rev)}${field("engineer", "Engineer", d.engineer || "")}${field("site", "Site or project", d.site)}</div><div class="muted f13" id="readNote">${esc(readNote(d))}</div></div>${label("Inspection report")}<div class="panel"><div style="padding-top:8px">${pick("insp", "Include in the report for", own ? own.id : d.insp === "none" ? "none" : "", [...(own || d.insp === "none" ? [] : [["", "Choose an inspection"]]), ...ALL.filter(r => !r.done || r === own).sort(byNew).map(r => [r.id, [title(r), tpl(r).name, r.area, niceDate(r.date)].filter(Boolean).join(" · ")]), ["none", "Not in any report"]])}</div></div>
    ${label("Redlines")}${pages.map(p => row(`Page ${p}`, plural(d.marks[p].length, "redline"), "border_color", "go", `markup/${d.id}/${p}`)).join("") || empty("No redlines yet", `${plural(d.pages, "page")}, ready to mark up.`)}<div class="btns">${btn("Delete drawing", "delDrawing", d.id, "text warn", "delete")}</div>`, own ? "inspect/" + own.id : "drawings"];
};
SCREENS.markup = () => { const d = drawingAt(); if (!d) return SCREENS.drawing(); setTimeout(() => { if (!ED && parts()[0] === "markup" && drawingAt() === d) openDrawing(d, +parts()[2]); }); return ["Redline drawing", "", "drawing/" + d.id]; };
addEventListener("hashchange", () => { if (ED && !(parts()[0] === "markup" && parts()[1] === ED.d.id)) ED.close(); });   // the phone's Back button closes the editor; everything is already saved
document.addEventListener("input", e => { const k = e.target.dataset && e.target.dataset.field, d = parts()[0] === "drawing" && drawingAt(); if (d && ["name", "number", "rev", "site", "set", "engineer", "insp"].includes(k)) { d[k] = e.target.value; saveDrawing(d); if (k === "insp") { route(true); toast(inspectionOf(d) ? "Its redlines will be in that report" : "Its redlines won't be in a report"); } } });
Object.assign(ACTIONS, {
  async addDrawing() {
    const { r } = current(), at = r || activeInspection(), files = await chooseFile(".pdf,application/pdf,image/*", true), added = []; if (!files.length) return; toast("Adding...");
    for (const f of files) { try { added.push(await addDrawing(f, at ? at.site : "", at && !at.done ? at.id : "")); } catch (e) { logError(e); await ask("Drawing not added", `${f.name} is ${e.message}.`, "OK"); } }
    const got = added.length === 1 ? Object.keys(added[0].auto || {}) : []; if (got.length) toast(`Filled in from the drawing: ${got.map(k => TB_WORDS[k]).join(", ")}`); if (added.length === 1) go("markup/" + added[0].id); else if (added.length) { go("drawings"); toast(`${added.length} drawings added`); }
  },
  async drawingPdf(id) { const d = DRAWINGS.find(x => x.id === id); if (d) await savePdf(d); },
  async delDrawing(id) { const d = DRAWINGS.find(x => x.id === id); if (!d || !await ask("Delete this drawing?", "The drawing and its redlines are deleted from this app. This can't be undone.", "Delete")) return; await run("drawings", "readwrite", s => s.delete(id)); await run("files", "readwrite", s => s.delete(id)); await logDrawing(d, true); DRAWINGS = DRAWINGS.filter(x => x !== d); go("drawings"); }
});
