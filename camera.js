"use strict";
// Center menu, camera and photo markup (red circle, line, text box). Marks are kept in image pixels beside the original photo, so they stay editable.
const RED = "#FF1F1F", clamp = (v, a, b) => Math.max(a, Math.min(Math.max(a, b), v));
const newMark = (w, h) => ({ x: w / 2, y: h / 2, r: Math.min(w, h) * 0.16, placed: false, moved: false, tx: 0, ty: 0, tw: 0, fs: 0, text: "" });
const markText = marks => marks.map(m => m.text.trim()).filter(Boolean).join("\n");
const cleanMarks = a => (Array.isArray(a) ? a : []).slice(0, 20).filter(m => m && ["x", "y", "r", "tx", "ty", "tw", "fs"].every(k => Number.isFinite(m[k]) && m[k] >= 0 && m[k] <= 10000) && m.r > 0)
  .map(m => ({ x: m.x, y: m.y, r: m.r, placed: m.placed === true && m.fs > 0 && m.tw > 0, moved: m.moved === true, tx: m.tx, ty: m.ty, tw: m.tw, fs: m.fs, text: str(m.text, 500) }));

// line from the circle's edge to the nearest point of the text box; null when the box touches the circle
function markLine(m, h) {
  const px = clamp(m.x, m.tx, m.tx + m.tw), py = clamp(m.y, m.ty, m.ty + h), d = Math.hypot(px - m.x, py - m.y);
  return d <= m.r ? null : [m.x + (px - m.x) * m.r / d, m.y + (py - m.y) * m.r / d, px, py];
}
function wrapText(cx, text, max) {
  const out = [];
  for (const para of text.split("\n")) { let line = "";
    for (let word of para.split(" ")) { if (line && cx.measureText(line + " " + word).width > max) { out.push(line); line = ""; }
      while (!line && word.length > 1 && cx.measureText(word).width > max) { let n = word.length - 1; while (n > 1 && cx.measureText(word.slice(0, n)).width > max) n--; out.push(word.slice(0, n)); word = word.slice(n); }
      line = line ? line + " " + word : word; }
    out.push(line); }
  return out;
}
async function flatten(blob, marks) {   // the marked copy used in lists and reports
  const b = await createImageBitmap(blob), c = document.createElement("canvas"); c.width = b.width; c.height = b.height; const cx = c.getContext("2d"); cx.drawImage(b, 0, 0); b.close();
  const sw = Math.max(3, Math.max(c.width, c.height) / 220); cx.strokeStyle = RED; cx.lineWidth = sw;
  for (const m of marks) {
    const ring = () => { cx.beginPath(); cx.arc(m.x, m.y, m.r, 0, 7); cx.stroke(); }; ring(); const text = m.text.trim(); if (!m.placed || !text) continue;
    cx.font = `500 ${m.fs}px Roboto, sans-serif`; cx.textBaseline = "middle"; const pad = m.fs * 0.5, lh = m.fs * 1.3, lines = wrapText(cx, text, m.tw - pad * 2), h = lines.length * lh + pad * 2;
    const box = { ...m, ty: clamp(m.ty, 0, c.height - h) }, l = markLine(box, h); if (l) { cx.beginPath(); cx.moveTo(l[0], l[1]); cx.lineTo(l[2], l[3]); cx.stroke(); }
    cx.fillStyle = "#fff"; cx.fillRect(box.tx, box.ty, m.tw, h); cx.strokeRect(box.tx, box.ty, m.tw, h); cx.fillStyle = "#111"; lines.forEach((t, i) => cx.fillText(t, box.tx + pad, box.ty + pad + lh * (i + 0.5)));
  }
  return new Promise((ok, no) => c.toBlob(x => x ? ok(x) : no(new Error("Photo could not be saved")), "image/jpeg", 0.88));
}

// Full-screen editor. onSave(marks) returns true once it is stored; until then the editor stays open so nothing is lost.
async function openEditor(blob, startMarks, onSave, ai) {
  const url = URL.createObjectURL(blob), img = new Image(); img.src = url; await img.decode(); const W = img.naturalWidth, H = img.naturalHeight, side = Math.min(W, H);
  const marks = structuredClone(startMarks && startMarks.length ? startMarks : [newMark(W, H)]); let sel = 0, k = 1, busy = false, changed = !startMarks, hands = false; const refs = [];   // hands: the person has moved or typed something
  const el = document.createElement("div"); el.className = "mk"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Mark up photo");
  el.innerHTML = `<div class="mk-top"><button class="btn text" data-m="cancel">Cancel</button><div class="mk-hint" role="status"></div><button class="btn filled" data-m="save">Save</button></div>
    <div class="mk-area"><div class="mk-stage"><svg viewBox="0 0 ${W} ${H}"></svg></div></div>
    <div class="mk-bot"><label class="mk-size">Circle size<input type="range" min="3" max="60" step="1"></label><button class="btn tonal" data-m="add">${ic("add_circle_outline", "s20")}Add circle</button><button class="btn text warn" data-m="remove">${ic("delete", "s20")}Remove</button></div>`;
  const stage = $(".mk-stage", el), svg = $("svg", el), area = $(".mk-area", el), slider = $("input", el), hint = $(".mk-hint", el); img.alt = "Photo being marked"; img.draggable = false; stage.prepend(img);
  const NS = "http://www.w3.org/2000/svg", mk = (n, a) => { const e = document.createElementNS(NS, n); for (const x in a) e.setAttribute(x, a[x]); return e; }, sw = Math.max(3, Math.max(W, H) / 220);
  const bh = i => refs[i].box.offsetHeight / k;
  function place(i) {   // the text box goes on the roomier side of the circle and stays there once the user moves it
    const m = marks[i]; if (!m.placed) { m.placed = true; m.fs = Math.max(Math.max(W, H) / 38, 16 / k); m.tw = Math.min(W * 0.92, Math.max(W * 0.44, 200 / k)); paint(i); }
    if (!m.moved) { const h = bh(i), gap = side * 0.09; m.ty = m.y < H / 2 ? m.y + m.r + gap : m.y - m.r - gap - h; m.tx = m.x - m.tw / 2; }
    paint(i);
  }
  function paint(i) {
    const m = marks[i], r = refs[i]; m.x = clamp(m.x, 0, W); m.y = clamp(m.y, 0, H); m.r = clamp(m.r, side * 0.03, side * 0.6);
    for (const c of [r.ring, r.hit]) { c.setAttribute("cx", m.x); c.setAttribute("cy", m.y); c.setAttribute("r", m.r); } r.ring.setAttribute("stroke-dasharray", i === sel && marks.length > 1 ? `${sw * 5} ${sw * 2}` : "none");
    const a = Math.PI / 4; r.grip.setAttribute("cx", clamp(m.x + m.r * Math.cos(a), 0, W)); r.grip.setAttribute("cy", clamp(m.y + m.r * Math.sin(a), 0, H)); r.grip.setAttribute("r", 13 / k); r.gripHit.setAttribute("cx", r.grip.getAttribute("cx")); r.gripHit.setAttribute("cy", r.grip.getAttribute("cy")); r.gripHit.setAttribute("r", 24 / k);
    r.box.hidden = !m.placed; r.line.style.display = "none"; if (i === sel) slider.value = Math.round(100 * m.r / side);
    if (m.placed) { r.box.style.width = m.tw * k + "px"; r.ta.style.fontSize = m.fs * k + "px"; r.ta.style.height = "auto"; r.ta.style.height = r.ta.scrollHeight + "px";
      const h = bh(i); m.tx = clamp(m.tx, 0, W - m.tw); m.ty = clamp(m.ty, 0, H - h); r.box.style.left = m.tx * k + "px"; r.box.style.top = m.ty * k + "px";
      const l = markLine(m, h); if (l) { ["x1", "y1", "x2", "y2"].forEach((n, j) => r.line.setAttribute(n, l[j])); r.line.style.display = ""; } }
    hint.textContent = !marks.length ? "No circle. Tap Add circle." : marks[sel].placed ? "Tap the box to type. Hold and drag to move it." : "Drag the circle over the problem";
  }
  function build() {
    refs.forEach(r => { r.g.remove(); r.box.remove(); }); refs.length = 0;
    marks.forEach((m, i) => {
      const g = mk("g", {}), line = mk("line", { stroke: RED, "stroke-width": sw }), ring = mk("circle", { fill: "none", stroke: RED, "stroke-width": sw }), hit = mk("circle", { fill: "transparent", "data-i": i, "data-k": "move", tabindex: 0, role: "button", "aria-label": `Circle ${i + 1}. Arrow keys move it, plus and minus resize it.` });
      const grip = mk("circle", { fill: "#fff", stroke: RED, "stroke-width": sw }), gripHit = mk("circle", { fill: "transparent", "data-i": i, "data-k": "size" }); g.append(line, ring, hit, grip, gripHit); svg.append(g);
      const box = document.createElement("div"); box.className = "mk-box"; box.innerHTML = `<textarea rows="1" maxlength="500" placeholder="What's wrong here?" aria-label="Text for circle ${i + 1}"></textarea>`; stage.append(box);
      const ta = $("textarea", box); ta.value = m.text; ta.oninput = () => { m.text = ta.value; changed = hands = true; paint(i); }; ta.onfocus = () => select(i); refs.push({ g, line, ring, hit, grip, gripHit, box, ta });
      let from = null, dragged = false;   // drag anywhere on the box to move it, tap to type. Until it is being typed in, the text ignores touches (site.css), so holding doesn't select words.
      box.onpointerdown = e => { if (from) return; dragged = false; select(i); from = { id: e.pointerId, x: e.clientX, y: e.clientY, tx: m.tx, ty: m.ty }; if (document.activeElement !== ta) e.preventDefault(); };
      box.onpointermove = e => { if (!from || from.id !== e.pointerId) return; const dx = e.clientX - from.x, dy = e.clientY - from.y; if (!dragged) { if (Math.hypot(dx, dy) < 6) return; dragged = true; ta.blur(); try { box.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } } m.tx = from.tx + dx / k; m.ty = from.ty + dy / k; m.moved = changed = hands = true; paint(i); };
      box.onpointerup = box.onpointercancel = e => { if (from && from.id === e.pointerId) from = null; }; box.onclick = () => { if (!dragged) ta.focus(); }; box.oncontextmenu = e => { if (document.activeElement !== ta) e.preventDefault(); };
    });
    layout();
  }
  function layout() { const w = area.clientWidth, h = area.clientHeight; if (!w || !h) return; k = Math.min(w / W, h / H); stage.style.width = W * k + "px"; stage.style.height = H * k + "px"; marks.forEach((_, i) => paint(i)); if (!marks.length) hint.textContent = "No circle. Tap Add circle."; }
  const select = i => { if (sel === i) return; sel = i; marks.forEach((_, j) => paint(j)); };

  // one finger moves or resizes; two fingers pinch. After a pinch, a finger left down does nothing until every finger is lifted.
  const down = new Map(); let act = null; const gap = () => { const [a, b] = [...down.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
  svg.onpointerdown = e => {
    const t = e.target.dataset; e.preventDefault(); if (document.activeElement && document.activeElement.tagName === "TEXTAREA") document.activeElement.blur();
    down.set(e.pointerId, { x: e.clientX, y: e.clientY }); try { svg.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    if (down.size === 2 && marks[sel]) act = { kind: "pinch", d: gap(), r: marks[sel].r, i: sel };
    else if (down.size === 1 && t.k) { select(+t.i); const m = marks[sel]; act = { kind: t.k, i: sel, x: e.clientX, y: e.clientY, mx: m.x, my: m.y, r: m.r }; }
  };
  svg.onpointermove = e => {
    if (!down.has(e.pointerId)) return; down.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (!act) return; const m = marks[act.i]; changed = hands = true;
    if (act.kind === "pinch") m.r = act.r * gap() / act.d; else if (act.kind === "move") { m.x = act.mx + (e.clientX - act.x) / k; m.y = act.my + (e.clientY - act.y) / k; }
    else { const b = stage.getBoundingClientRect(); m.r = Math.hypot((e.clientX - b.left) / k - m.x, (e.clientY - b.top) / k - m.y); }
    paint(act.i);
  };
  svg.onpointerup = svg.onpointercancel = e => { if (!down.delete(e.pointerId) || !act) return; const i = act.i; act = null; if (e.type === "pointerup") { changed = true; place(i); } };
  svg.onkeydown = e => { const i = e.target.dataset.i, m = marks[i]; if (!m) return; const s = side * 0.02, mv = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key];
    if (mv) { m.x += mv[0]; m.y += mv[1]; } else if (e.key === "+" || e.key === "=") m.r *= 1.1; else if (e.key === "-") m.r /= 1.1; else if (e.key !== "Enter") return; e.preventDefault(); changed = hands = true; select(+i); place(+i); };
  slider.oninput = () => { if (marks[sel]) { marks[sel].r = side * slider.value / 100; changed = hands = true; paint(sel); } }; slider.onchange = () => { if (marks[sel]) place(sel); };

  const watch = new ResizeObserver(layout); let spot = null;
  return new Promise(done => {
    const end = v => { if (spot) spot.end(); watch.disconnect(); URL.revokeObjectURL(url); el.remove(); done(v); };
    el.onclick = async e => {
      const b = e.target.closest("[data-m]"); if (!b || busy) return; const a = b.dataset.m;
      if (a === "add") { if (marks.length >= 20) return; marks.push(newMark(W, H)); sel = marks.length - 1; changed = hands = true; build(); }
      if (a === "remove" && marks[sel]) { if (marks[sel].text.trim() && !await ask("Remove this circle?", "Its text is removed too.", "Remove")) return; marks.splice(sel, 1); sel = Math.max(0, sel - 1); changed = hands = true; build(); }
      if (a === "cancel") { if (changed && !await ask("Leave without saving?", startMarks ? "Your changes to this photo will be lost." : "This photo and its markup will be lost.", "Leave")) return; end(false); }
      if (a === "save") { busy = true; try { if (await onSave(marks, spot && spot.got)) { end(true); return; } } catch (x) { logError(x); toast("Not saved: this browser's storage may be full"); } busy = false; }
    };
    document.body.append(el); build(); watch.observe(area);
    if (spotOn() && (ai || !(startMarks && startMarks.length))) spot = startSpotting({ given: ai, el, blob, W, H, marks, selected: () => sel, touched: () => hands, place: i => { changed = true; place(i); }, build: () => { changed = true; sel = Math.max(0, Math.min(sel, marks.length - 1)); build(); } });
  });
}

// ---------- where a new photo goes ----------
function sheet(head, buttons) {   // big stacked buttons, like Gadget's center menu
  return new Promise(done => {
    const d = document.createElement("div"); d.className = "sheet-bg"; d.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(head)}"><div class="f18 sb">${esc(head)}</div>${buttons.map(([v, l, i, c]) => `<button class="btn ${c || "tonal"}" data-v="${esc(v)}">${ic(i, "s20")}<span class="one">${esc(l)}</span></button>`).join("")}<button class="btn text" data-v="">Cancel</button></div>`;
    d.onclick = e => { const b = e.target.closest("[data-v]"); if (b || e.target === d) { d.remove(); done(b ? b.dataset.v : ""); } }; d.onkeydown = e => { if (e.key === "Escape") { d.remove(); done(""); } };
    document.body.append(d); $("button", d).focus();
  });
}
function mergeText(f, text, old) { if (!text || f.text.includes(text)) return; f.text = (old && f.text.includes(old) ? f.text.replace(old, () => text) : [f.text.trim(), text].filter(Boolean).join("\n")).slice(0, 4000); }
async function photoFlow(file, r, f) {
  let orig; try { orig = await shrink(file); } catch (e) { logError(e); toast("That photo couldn't be opened"); return; }
  let target = null;
  await openEditor(orig, null, async (marks, got) => {
    r = r || await pickSite(); if (!r) return false; if (!ALL.includes(r)) throw new Error("The inspection for this photo was deleted");
    const p = { id: uid(), blob: await flatten(orig, marks), orig, marks }; await run("photos", "readwrite", s => s.put(p));
    if (!f) { f = newFinding({ loc: r.area }); r.findings.unshift(f); } f.photos.push(p.id); f.edited = true; mergeText(f, markText(marks)); await save(r); setActive(r); logPhoto(p.id, orig, marks, got); target = `finding/${r.id}/${f.id}`; return true;
  });
  if (target) { toast("Photo saved to the finding"); go(target); }
}
const takePhoto = async camera => { const r = photoTarget(), f = r && current().r === r ? current().f : null, pick = chooseFile("image/*", false, camera); warmEyes(); const [file] = await pick; if (file) await photoFlow(file, r, f); };

Object.assign(ACTIONS, {
  async menu() {
    const r = photoTarget(), v = await sheet(r ? "Current site: " + title(r) : "No site chosen yet", [["camera", "Camera", "photo_camera", "charged"], ["photo", "Photo from this device", "photo_library"], ["finding", "Finding without a photo", "report_problem"], ...(r ? [["verify", "Check and complete", "verified"]] : []), ["site", r ? "Change site" : "Choose site", "place"], ["drawing", "Upload drawing", "architecture"], ["new", "New inspection", "assignment"]]);
    if (v === "camera" || v === "photo") await takePhoto(v === "camera"); if (v === "finding") await ACTIONS.addFinding(); if (v === "verify") go("verify/" + r.id); if (v === "new") await ACTIONS.startNew(); if (v === "drawing") await ACTIONS.addDrawing();
    if (v === "site") { const s = await pickSite(); if (s) go("inspect/" + s.id); }
  },
  async camera() { await takePhoto(true); },
  async markPhoto(id) {
    const { r, f } = current(), p = await getPhoto(id); if (!p || !f) return; const orig = p.orig || p.blob, ai = p.ai && p.ai.shown ? p.ai : null, old = ai ? "" : markText(p.marks || []);   // an automatic label joins the finding's text once someone has saved it
    if (await openEditor(orig, p.marks || [], async (marks, got) => { const blob = marks.length ? await flatten(orig, marks) : orig; await run("photos", "readwrite", s => s.put({ ...p, blob, orig, marks, ai: undefined })); mergeText(f, markText(marks), old); f.edited = true; addLog(r, "", `${fName(f)}: photo markup changed`); await save(r); logPhoto(p.id, orig, marks, got); return true; }, ai)) route(true);
  }
});
