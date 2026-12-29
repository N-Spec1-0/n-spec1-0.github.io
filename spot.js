"use strict";
// Spots problems in photos: circles the likely problem in red, labels it, and keeps an encrypted training log of what it guessed and what the person saved.
// The model runs on this device (vendor/vision). Photos are never uploaded. The training log leaves only when someone saves it or a backup.
// Names are saved in the log, so never reuse or rename a key. Those marked false have no starter photos: N-Spec can suggest them only after a few have been saved here.
const ISSUES = {
  glass: ["Damaged module"], burn: ["Burn mark"], delam: ["Delamination"], brown: ["Discolored cells"], back: ["Damaged backsheet"], jbox: ["Damaged junction box"], conn: ["Damaged connector"], cable: ["Damaged cable"],
  fire: ["Burnt or damaged enclosure"], struct: ["Damaged racking or clamp"], rust: ["Rust or corrosion"], soil: ["Dirt or soiling"], veg: ["Vegetation"], vent: ["Dirty or blocked vent"],
  mixed: ["Mismatched connectors", false], hang: ["Unsupported or hanging wires", false], loose: ["Loose or missing hardware", false], ground: ["Grounding or bonding problem", false], sign: ["Missing or unreadable label", false],
  water: ["Water inside enclosure", false], erosion: ["Erosion or washout", false], oil: ["Oil leak", false], frame: ["Bent module frame", false], debris: ["Leftover material or debris", false]
};
const EYES_FILES = ["eyes.js", "ort.js", "starter.js", "ort.wasm", "dinov2-small.onnx"].map(f => "vendor/vision/" + f), SURE = 0.5, NEED = 3;   // SURE: below this it circles the spot and offers names, but doesn't pick one. NEED: saved photos before a new problem can be suggested
const spotOn = () => !(prefs.spot && prefs.spot.off), issueName = c => ISSUES[c] ? ISSUES[c][0] : c === "ok" ? "Nothing wrong" : "";
const renamed = text => String(text || "").replace(/cracked or broken glass/i, "Damaged module");   // the name until 0.19.0, still on older photos
const issueOf = text => { const t = renamed(text).toLowerCase(); return Object.keys(ISSUES).find(k => t.includes(ISSUES[k][0].toLowerCase())) || ""; };

// ---------- the worker ----------
let eyes = null, eyesIdle, asked = 0, taught = false; const waiting = new Map();
function closeEyes(why) { clearTimeout(eyesIdle); if (eyes) eyes.terminate(); eyes = null; taught = false; for (const w of waiting.values()) w.no(new Error(why)); waiting.clear(); }
function askEyes(act, arg) {
  if (!eyes) { eyes = new Worker("vendor/vision/eyes.js", { type: "module" }); eyes.onmessage = ({ data: d }) => { const w = waiting.get(d.id); if (!w) return; waiting.delete(d.id); d.bad ? w.no(new Error(d.bad)) : w.ok(d.r); }; eyes.onerror = e => { e.preventDefault(); closeEyes("Photo checker could not start: " + (e.message || "blocked or offline")); }; }
  clearTimeout(eyesIdle); eyesIdle = setTimeout(() => { if (!waiting.size) closeEyes("idle"); }, 120000);   // frees the memory when nobody is taking photos
  return new Promise((ok, no) => { waiting.set(++asked, { ok, no }); eyes.postMessage({ id: asked, act, arg }); });
}
const learned = () => run("learn", "readonly", s => s.getAll());
async function lessons() {   // [name, numbers] for everything saved here. A new problem joins once there are NEED photos of it.
  const logs = await learned(), n = {}; for (const l of logs) for (const c of new Set((l.codes || []).map(x => x[0]))) n[c] = (n[c] || 0) + 1; return logs.flatMap(l => l.codes || []).filter(([c]) => c === "ok" || ISSUES[c] && (ISSUES[c][1] !== false || n[c] >= NEED)).slice(-1500);
}
const teachEyes = async () => { if (!taught) { taught = true; try { await askEyes("fit", { rows: await lessons(), model: !nativeEyes }); } catch (e) { taught = false; throw e; } } };
const warmEyes = () => { if (spotOn()) teachEyes().catch(logError); };   // gets ready while the person is still taking the picture
async function look(blob, crop) {   // crop: x, y, side in pixels
  const b = await createImageBitmap(blob), c = document.createElement("canvas"); c.width = c.height = 224; const cx = c.getContext("2d", { willReadFrequently: true }); cx.imageSmoothingQuality = "high";
  if (crop) cx.drawImage(b, crop[0], crop[1], crop[2], crop[3], 0, 0, 224, 224); else cx.drawImage(b, 0, 0, 224, 224); b.close();
  const d = cx.getImageData(0, 0, 224, 224).data, seen = await seeNative(d); await teachEyes(); return askEyes("look", { d, seen });
}

// ---------- in the photo editor ----------
function startSpotting({ given, el, blob, W, H, marks, place, build, selected, touched }) {
  const bar = document.createElement("div"); bar.className = "mk-ai"; bar.setAttribute("role", "group"); bar.setAttribute("aria-label", "Suggested problems"); $(".mk-bot", el).before(bar);
  const got = { guess: [], fine: 0, shown: "", ok: false, code: "" }; let closed = false, auto = "";   // auto: the label this put in, as long as nobody changed it
  const say = t => { bar.innerHTML = `<span class="mk-say" role="status">${esc(t)}</span>`; };
  const put = (c, move) => {   // names the selected circle, and moves it to the spot unless the person already placed it
    got.ok = false; if (!marks.length) { $("[data-m=add]", el).click(); move = true; } const m = marks[selected()], g = got.guess.find(x => x.c === c), old = renamed(m.text.trim());
    if (move && g) { m.x = g.at.x * W; m.y = g.at.y * H; m.r = Math.max(g.at.w * W, g.at.h * H) * 1.05; m.moved = false; }
    m.text = !old || issueOf(old) && old.toLowerCase() === issueName(issueOf(old)).toLowerCase() ? issueName(c) : issueName(c) + ". " + old.replace(new RegExp("^" + issueName(issueOf(old)) + "\\.? *", "i"), ""); auto = m.text; build(); place(selected()); draw();
  };
  function draw() {
    const now = marks.length ? issueOf(marks[selected()].text) : "", best = got.guess.slice(0, 3).map(g => g.c), b = (v, t, on) => `<button class="mk-chip" data-ai="${v}" aria-pressed="${on}">${esc(t)}</button>`; if (now && !best.includes(now)) best.unshift(now);
    bar.innerHTML = `<span class="mk-say" role="status">${got.shown ? "Is this right?" : got.guess[0] && got.guess[0].p > got.fine ? "Not sure. Is it one of these?" : "No clear problem found. Is it one of these?"}</span><div class="mk-chips">${best.map(c => b(c, issueName(c), c === now)).join("")}${b("ok", "Nothing wrong", got.ok)}${b("more", "Something else", false)}</div>`;
  }
  bar.addEventListener("click", async e => {
    const c = e.target.closest("[data-ai]"); if (!c) return; let v = c.dataset.ai;
    if (v === "more") { v = await sheet("What is the problem?", Object.keys(ISSUES).map(k => [k, issueName(k), "report_problem"])); if (!v || closed) return; }
    if (v === "ok") { got.ok = true; marks.length = 0; build(); draw(); } else put(v, !touched() || !marks.length);
  });
  if (given) { Object.assign(got, given, { ok: false }); draw(); } else (async () => {
    say(eyes ? "Looking for problems..." : "Looking for problems. The first time takes longer..."); const slow = new Promise((_, no) => setTimeout(() => no(new Error("Photo check took too long")), 90000));
    try {
      const r = await Promise.race([look(blob), slow]); if (closed) return; got.guess = r.list; got.fine = r.fine; got.code = r.code; const top = r.list[0], free = !touched() && marks.length === 1 && !marks[0].text.trim();
      if (top && top.p >= SURE && top.p > r.fine) { if (free) { got.shown = top.c; put(top.c, true); } else draw(); }
      else { if (free && top && top.p > r.fine) { const m = marks[0]; m.x = top.at.x * W; m.y = top.at.y * H; m.r = Math.max(top.at.w * W, top.at.h * H) * 1.05; build(); } draw(); }
    } catch (e) { if (closed) return; logError(e); say("Couldn't check this photo. Mark it yourself."); }
  })();
  return { end() { closed = true; }, got };
}

// ---------- photos added from the device: checked one after another, marked if sure. "ai" on a photo means nobody has looked at the result yet. ----------
let checking = null;   // { f, n, of }
const unchecked = p => p && !p.marks && !p.ai;
const cleanAi = a => !a || !Array.isArray(a.guess) ? null : { shown: Object.hasOwn(ISSUES, a.shown) ? a.shown : "", fine: frac(a.fine) ? a.fine : 0, code: okCode(a.code) ? a.code : "", guess: a.guess.slice(0, 4).filter(g => g && Object.hasOwn(ISSUES, g.c) && frac(g.p) && g.at && ["x", "y", "w", "h"].every(k => frac(g.at[k]))).map(g => ({ c: g.c, p: g.p, at: { x: g.at.x, y: g.at.y, w: g.at.w, h: g.at.h } })) };
function autoMark(g, W, H) {   // a finished circle and text box, without the editor
  const side = Math.min(W, H), fs = Math.max(W, H) / 30, tw = Math.min(W * .92, Math.max(W * .5, fs * 14)), text = issueName(g.c), cx = document.createElement("canvas").getContext("2d"); cx.font = `500 ${fs}px Roboto, sans-serif`;
  const x = clamp(g.at.x * W, 0, W), y = clamp(g.at.y * H, 0, H), r = clamp(Math.max(g.at.w * W, g.at.h * H) * 1.05, side * .03, side * .6), h = wrapText(cx, text, tw - fs).length * fs * 1.3 + fs, gap = side * .09;
  return { x, y, r, placed: true, moved: false, tx: clamp(x - tw / 2, 0, W - tw), ty: clamp(y < H / 2 ? y + r + gap : y - r - gap - h, 0, H - h), tw, fs, text };
}
async function checkPhotos(r, f, ids) {
  if (checking || !ids.length) return; checking = { f, n: 0, of: ids.length }; let marked = 0, failed = false; const usable = () => ALL.includes(r) && !r.done && r.findings.includes(f);
  try {
    for (const id of ids) {
      checking.n++; await showChecks(); let p = await getPhoto(id); if (!unchecked(p)) continue; if (!usable() || !spotOn()) break; let timer; const slow = new Promise((_, no) => { timer = setTimeout(() => no(new Error("Photo check took too long")), 90000); });
      const v = await Promise.race([look(p.blob), slow]).finally(() => clearTimeout(timer)), top = v.list[0], sure = top && top.p >= SURE && top.p > v.fine, ai = cleanAi({ shown: sure ? top.c : "", fine: v.fine, code: v.code, guess: v.list }); let add = { ai };
      if (sure) { const b = await createImageBitmap(p.blob), marks = [autoMark(top, b.width, b.height)]; b.close(); add = { ai, marks, orig: p.blob, blob: await flatten(p.blob, marks) }; }
      p = await getPhoto(id); if (!unchecked(p) || !usable() || !f.photos.includes(id)) continue;   // someone marked or deleted it meanwhile
      await run("photos", "readwrite", s => s.put({ ...p, ...add })); if (sure) { marked++; for (const img of document.querySelectorAll(`img[data-photo="${id}"]`)) { const u = URL.createObjectURL(add.blob); urls.push(u); img.src = u; } }
    }
  } catch (e) { if (!dek) return; logError(e); failed = true; }
  if (marked && usable()) { f.edited = true; addLog(r, "", `${fName(f)}: ${marked} photo${marked === 1 ? "" : "s"} labeled automatically`); await save(r); }
  checking = null; await showChecks(failed);
}
async function showChecks(failed) {
  const { r, f } = current(), box = $("#photoAi"); if (!box || !f || r.done) return; let left = 0, auto = 0;
  for (const id of f.photos) { const p = await getPhoto(id), img = document.querySelector(`#photos img[data-photo="${id}"]`); if (unchecked(p)) left++; if (!img) continue; const fig = img.closest("figure"); let c = $("figcaption", fig); if (!p || !p.ai) { if (c) c.remove(); continue; }
    if (p.ai.shown) auto++; if (!c) { c = document.createElement("figcaption"); fig.append(c); } c.textContent = p.ai.shown ? "Check: " + issueName(p.ai.shown) : p.ai.guess[0] && p.ai.guess[0].p > p.ai.fine ? "Not sure. Tap to mark" : "No problem found"; }
  if (!box.isConnected) return; const busy = checking && checking.f === f;
  box.innerHTML = (busy ? `<p>Checking photo ${checking.n} of ${checking.of}...${eyes ? "" : " The first time takes longer."}</p>` : failed ? "<p>Couldn't check the photos. Check your connection and try again.</p>" : "") + (auto ? `<p>${auto} labeled automatically. Tap each one to check it, then Save.</p>` : "") + (left && !checking && spotOn() ? `<div class="btns">${btn(`Find problems in ${left} photo${left === 1 ? "" : "s"}`, "checkPhotos", "", "charged", "image_search")}</div>` : "");
}
Object.assign(ACTIONS, { checkPhotos() { const { r, f } = current(); if (f) return checkPhotos(r, f, [...f.photos]); } });

// ---------- the training log: one encrypted record for each photo, with the photo's id ----------
const learnMarks = (marks, w, h) => marks.map(m => ({ c: issueOf(m.text), text: m.text.trim(), x: m.x / w, y: m.y / h, rx: m.r / w, ry: m.r / h }));
let learning = Promise.resolve();
function logPhoto(id, orig, marks, got) {   // runs after the photo is saved, so saving never waits for it
  if (!spotOn()) return learning; marks = structuredClone(marks); return learning = learning.then(async () => {
    const old = await run("learn", "readonly", s => s.get(id)); if (!got && !old && !marks.some(m => issueOf(m.text))) return;
    const b = await createImageBitmap(orig), W = b.width, H = b.height; b.close(); const list = learnMarks(marks, W, H), names = [...new Set(list.map(m => m.c).filter(Boolean))], fine = !!(got && got.ok && !marks.length);
    const l = old || { id, at: Date.now(), ver: APP.ver, guess: got ? got.guess.map(g => ({ c: g.c, p: g.p })) : [], fine: got ? got.fine : 0, shown: got ? got.shown : "", code: got ? got.code : "" };
    l.marks = list; l.w = W; l.h = H; l.result = fine ? (l.shown ? "wrong: nothing there" : "nothing wrong") : !list.length || !names.length ? "not labeled" : !l.shown ? "labeled by hand" : names.includes(l.shown) ? "right" : "corrected";
    const whole = fine ? "ok" : names.length === 1 ? names[0] : ""; l.codes = []; const code = (...a) => look(...a).then(r => r.code, e => { logError(e); return ""; }), teach = (c, v) => { if (v) l.codes.push([c, v]); };   // the label is kept even if the checker is not available
    if (whole && !l.code) l.code = await code(orig); if (whole) teach(whole, l.code);
    for (const m of marks.slice(0, 5)) { const c = issueOf(m.text); if (!c || m.r * 3 > Math.max(W, H) * .9) continue; const s = Math.min(m.r * 3, W, H), x = clamp(m.x - s / 2, 0, W - s), y = clamp(m.y - s / 2, 0, H - s); teach(c, await code(orig, [x, y, s, s])); }
    if (!await getPhoto(id)) return; await run("learn", "readwrite", s => s.put(l)); taught = false;
  }).catch(logError);
}
const forget = ids => { taught = false; return learning = learning.then(() => run("learn", "readwrite", s => { ids.forEach(i => s.delete(i)); })).catch(logError); };
const okCode = v => typeof v === "string" && /^[A-Za-z0-9+/]{1024}$/.test(v), frac = v => Number.isFinite(v) && v >= -1 && v <= 2;
const cleanLearn = l => !l || !okId(l.id) || !Array.isArray(l.marks) || !Array.isArray(l.codes) ? null : { id: l.id, at: num(l.at), ver: str(l.ver, 20), w: num(l.w), h: num(l.h), fine: frac(l.fine) ? l.fine : 0, shown: Object.hasOwn(ISSUES, l.shown) ? l.shown : "", result: str(l.result, 40), code: okCode(l.code) ? l.code : "",
  guess: (Array.isArray(l.guess) ? l.guess : []).slice(0, 4).filter(g => g && Object.hasOwn(ISSUES, g.c) && frac(g.p)).map(g => ({ c: g.c, p: g.p })), codes: l.codes.slice(0, 6).filter(x => Array.isArray(x) && (x[0] === "ok" || Object.hasOwn(ISSUES, x[0])) && okCode(x[1])).map(x => [x[0], x[1]]),
  marks: l.marks.slice(0, 20).filter(m => m && [m.x, m.y, m.rx, m.ry].every(frac)).map(m => ({ c: Object.hasOwn(ISSUES, m.c) ? m.c : "", text: str(m.text, 500), x: m.x, y: m.y, rx: m.rx, ry: m.ry })) };
async function restoreLearn(list) { for (const x of Array.isArray(list) ? list : []) { const l = cleanLearn(x); if (l && await getPhoto(l.id) && !await run("learn", "readonly", s => s.get(l.id))) await run("learn", "readwrite", s => s.put(l)); } taught = false; }

// ---------- saving it as training files: a zip with the photos, a spreadsheet and COCO boxes (the format most training tools read) ----------
const crcTable = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ n >>> 1 : n >>> 1; return n >>> 0; });
async function zip(files) {   // [name, Blob or text], stored without compression: photos are already compressed
  const parts = [], dir = []; let at = 0; for (const [name, data] of files) { const blob = new Blob([data]), a = new Uint8Array(await blob.arrayBuffer()), n = utf.encode(name); let c = 0xFFFFFFFF; for (const x of a) c = crcTable[(c ^ x) & 255] ^ c >>> 8; c = (c ^ 0xFFFFFFFF) >>> 0;
    const head = (sig, size, more) => { const v = new DataView(new ArrayBuffer(size)); v.setUint32(0, sig, true); more(v); return new Uint8Array(v.buffer); }, common = (v, o) => { v.setUint16(o, 20, true); v.setUint16(o + 2, 0x800, true); v.setUint16(o + 8, 0x21, true); v.setUint32(o + 10, c, true); v.setUint32(o + 14, a.length, true); v.setUint32(o + 18, a.length, true); v.setUint16(o + 22, n.length, true); };
    parts.push(head(0x04034b50, 30, v => common(v, 4)), n, blob); const where = at; dir.push(head(0x02014b50, 46, v => { v.setUint16(4, 20, true); common(v, 6); v.setUint32(42, where, true); }), n); at += 30 + n.length + a.length; }
  const size = dir.reduce((s, x) => s + x.length, 0), end = new DataView(new ArrayBuffer(22)); end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, at, true); return new Blob([...parts, ...dir, end.buffer], { type: "application/zip" });
}
async function trainingFiles() {   // no site, client or inspector names. The photos themselves can still show them.
  const list = (await learned()).sort((a, b) => a.at - b.at), keys = Object.keys(ISSUES), out = [], rows = [["Photo", "Date", "App version", "N-Spec guessed", "How sure", "Result", "Saved as", "Text on the photo"]], coco = { info: { description: "N-Spec training log" }, images: [], annotations: [], categories: keys.map((k, i) => ({ id: i + 1, name: k, supercategory: issueName(k) })) };
  for (const l of list) { const p = await getPhoto(l.id); if (!p) continue; const name = `photos/${l.id}.jpg`, id = coco.images.length + 1, g = l.guess[0]; out.push([name, p.orig || p.blob]); coco.images.push({ id, file_name: name, width: l.w, height: l.h });
    const ok = l.codes.some(c => c[0] === "ok"); rows.push([name, new Date(l.at).toISOString().slice(0, 10), l.ver, g ? issueName(g.c) : "", g ? Math.round(g.p * 100) + "%" : "", l.result, ok ? "Nothing wrong" : [...new Set(l.marks.map(m => issueName(m.c)).filter(Boolean))].join("; "), l.marks.map(m => m.text).filter(Boolean).join("; ")]);
    for (const m of l.marks) if (m.c) { const x = Math.max(0, m.x - m.rx) * l.w, y = Math.max(0, m.y - m.ry) * l.h, w = Math.min(1, m.x + m.rx) * l.w - x, h = Math.min(1, m.y + m.ry) * l.h - y; coco.annotations.push({ id: coco.annotations.length + 1, image_id: id, category_id: keys.indexOf(m.c) + 1, bbox: [x, y, w, h].map(v => Math.round(v * 10) / 10), area: Math.round(w * h), iscrowd: 0 }); } }
  out.push(["training-log.csv", "\ufeff" + rows.map(r => r.map(csvCell).join(",")).join("\r\n")], ["annotations.json", JSON.stringify(coco)]); return out;
}

// ---------- under More ----------
let tally = null;
async function countLearn() { const l = await learned(), judged = l.filter(x => x.shown && x.result !== "not labeled"); tally = { n: l.length, judged: judged.length, right: judged.filter(x => x.result === "right").length }; const e = $("#spotTally"); if (e) e.textContent = tallyText(); }
const tallyText = () => !tally ? "Counting the training log..." : tally.n ? `Training log: ${plural(tally.n, "photo")}.${tally.judged ? ` Its own label was right on ${tally.right} of ${tally.judged}.` : ""}` : "Training log: empty. It fills as you save photos.";
const spotPanel = () => { setTimeout(() => countLearn().catch(logError)); return `<div class="panel"><button class="tip-switch" role="switch" aria-checked="${spotOn()}" data-act="spot"><span class="grow"><b>Find problems in photos</b><span class="muted f13">Circles and labels the likely problem when you take a photo. It works on this device and nothing is uploaded. ${APK ? "" : "Needs a one-time download of about 40 MB."}</span></span><i aria-hidden="true"></i></button>
  <div class="verify" style="margin-top:8px">It makes mistakes and can miss problems. Check every label before saving. N-Spec learns from what you save, so a corrected label makes it better.</div><div id="spotTally" style="margin-top:8px" role="status">${tallyText()}</div><div class="btns" style="margin-top:8px">${btn("Save training files", "spotSave", "", "tonal", "download")}${btn("Clear training log", "spotClear", "", "text warn", "delete")}</div>
  <div class="muted f12">The training files hold the original photos, not encrypted. Site and client names are left out, but a photo can still show them.</div></div>`; };
Object.assign(ACTIONS, {
  async spot() { const off = spotOn(); prefs.spot = { off }; if (off) closeEyes("off"); await savePrefs(); await route(true); $("[data-act=spot]").focus({ preventScroll: true }); toast(off ? "Photo checking is off" : "Photo checking is on"); if (!off) fetchEyes(); },
  async spotSave() { await learning; if (!(await learned()).length) { toast("The training log is empty"); return; } if (!await ask("Save training files?", "The original photos in the training log are saved to your downloads, not encrypted. Check your client's rules before sharing them.", "Save")) return; toast("Making the file..."); download(`n-spec-training-${today()}.zip`, await zip(await trainingFiles())); },
  async spotClear() { if (!await ask("Clear the training log?", "N-Spec forgets everything it learned from your photos. The photos and findings stay.", "Clear")) return; await learning; await run("learn", "readwrite", s => s.clear()); taught = false; await countLearn(); toast("Training log cleared"); }
});

// Gets the model ready ahead of time so it works with no signal; waits for Wi-Fi where the browser can tell. sw.js keeps the files.
async function fetchEyes() { const c = navigator.connection; if (APK || !spotOn() || !navigator.serviceWorker || !navigator.serviceWorker.controller || c && (c.saveData || c.type === "cellular")) return; for (const f of EYES_FILES) { try { await (await fetch(f)).arrayBuffer(); } catch { return; } } }
ready.then(() => setTimeout(fetchEyes, 8000));
