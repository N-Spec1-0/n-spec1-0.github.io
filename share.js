"use strict";
// Sharing between coworkers. Chosen inspections, with their photos and drawings, are kept in a private GitHub repository and merged on each device.
// Everything is AES-256-GCM encrypted on the device with a key only the invite code carries, so GitHub holds scrambled files, their sizes and times. File names are random ids.
// Nothing is shared until someone taps Share on an inspection. No action here deletes a whole inspection from another person's device.
const GIT = "https://api.github.com", HOME_REPO = "N-Spec1-0/n-spec-share", MAX_SHARED = 40 * 1024 * 1024, CODE = "NSPEC1.";
let space = null, S = new Map(), tree = new Map(), syncing = false, syncAgain = false, pauseUntil = 0, lastSync = 0, shareSay = "", shareBad = false, stale = false, nudgeTimer, photosSeen = false; const touchedPhotos = new Set();
const J = JSON.stringify, sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- merging: base is what both sides last agreed on (null when there is none) ----------
const set3 = (b, l, r) => { const B = new Set((b || []).map(J)), L = new Set(l.map(J)), R = new Set(r.map(J)); return [...r.filter(x => !B.has(J(x)) || L.has(J(x))), ...l.filter(x => !R.has(J(x)) && !B.has(J(x)))]; };
function pick3(b, l, r, mine, clash) { if (J(l) === J(r)) return l; if (b !== undefined && J(l) === J(b)) return r; if (b !== undefined && J(r) === J(b)) return l; if (clash) clash(mine ? r : l, mine ? l : r); return mine ? l : r; }   // both changed it: the newer copy wins and the other goes in the history
const inspView = r => ({ ...clean(r), updated: 0 });
const F_WORDS = { text: "text", sev: "severity", status: "status", loc: "location", owner: "responsible", due: "due date" };
function mergeInspection(b, l, r, mine) { b = b && clean(b);   // cleaned copies in, merged copy and lost values out
  const lost = [], say = v => v === null || v === undefined ? "" : typeof v === "object" ? J(v) : String(v), note = what => (was, kept) => lost.push([what, say(was), say(kept)]), o = { ...l }, B = b || {};
  for (const k of ["kind", "site", "area", "date", "time", "gps", "wxAuto", "inspector", "weather", "notes", "created"]) o[k] = pick3(b ? B[k] : undefined, l[k], r[k], mine, note(k));
  const d = pick3(b ? [B.done, B.verified] : undefined, [l.done, l.verified], [r.done, r.verified], mine, (was, kept) => lost.push(["completion", was[0] ? "Completed" : "In progress", kept[0] ? "Completed" : "In progress"])); o.done = d[0]; o.verified = d[1];
  o.items = {}; const cb = new Map(B.checks || []), cl = new Map(l.checks), cr = new Map(r.checks), q = { ...Object.fromEntries(l.checks), ...Object.fromEntries(r.checks) }; o.checks = [];
  for (const id of new Set([...cr.keys(), ...cl.keys()])) { const x = cl.get(id), y = cr.get(id), z = cb.get(id); if (x === undefined || y === undefined) { if (z === undefined || (x ?? y) !== z || (x === undefined ? r : l).items[id] !== B.items[id]) o.checks.push([id, x ?? y]); } else o.checks.push([id, pick3(z, x, y, mine, note("a check item"))]); }   // removed by one person: stays only if the other changed or answered it
  for (const k of [...new Set([...Object.keys(r.items), ...Object.keys(l.items)])].sort()) { const v = pick3(b ? B.items[k] ?? null : undefined, l.items[k] ?? null, r.items[k] ?? null, mine, note("check " + (q[k] || k))); if (v !== null && o.checks.some(c => c[0] === k)) o.items[k] = v; }
  const by = a => new Map((a || []).map(f => [f.id, f])), bf = by(B.findings), lf = by(l.findings), rf = by(r.findings); o.findings = [];
  for (const id of new Set([...rf.keys(), ...lf.keys()])) { const x = lf.get(id), y = rf.get(id), z = bf.get(id);
    if (!x || !y) { const f = x || y; if (!z || J(f) !== J(z)) o.findings.push(f); continue; }   // deleted by one person: stays only if the other changed it
    const f = { ...x }; for (const k of ["created", "sev", "status", "loc", "owner", "due", "item", "text"]) f[k] = pick3(z && z[k], x[k], y[k], mine, note(`finding "${cut(x.text.trim() || "no description", 40)}" ${F_WORDS[k] || k}`)); f.edited = x.edited || y.edited; f.photos = set3(z && z.photos, x.photos, y.photos); o.findings.push(f); }
  o.log = set3(B.log, l.log, r.log).sort((p, q2) => p.at - q2.at || (J(p) < J(q2) ? -1 : 1)).slice(-MAX_LOG); return { o, lost };
}
const drawView = d => { const c = cleanDrawing(d); return { name: c.name, number: c.number, rev: c.rev, site: c.site, set: c.set, engineer: c.engineer, marks: c.marks }; };
function mergeDrawing(b, l, r, mine) { const o = {}; for (const k of ["name", "number", "rev", "site", "set", "engineer"]) o[k] = pick3(b ? b[k] : undefined, l[k], r[k], mine); o.marks = {}; for (const p of new Set([...Object.keys(r.marks), ...Object.keys(l.marks)])) { const a = set3(b && b.marks[p], l.marks[p] || [], r.marks[p] || []); if (a.length) o.marks[p] = a.slice(0, MAX_MARKS); } return o; }
const photoView = p => ({ m: p.marks ? cleanMarks(p.marks) : null, a: cleanAi(p.ai) });
function mergePhoto(b, l, r) { const m = b && J(l.m) === J(b.m) ? r.m : b && J(r.m) === J(b.m) ? l.m : l.m && r.m ? set3(b && b.m, l.m, r.m).slice(0, 20) : l.m || r.m; return { m, a: J(l.a) === J(r.a) || b && J(l.a) === J(b.a) ? r.a : b && J(r.a) === J(b.a) ? l.a : null }; }

// ---------- the online copy ----------
async function hub(path, opt = {}, s = space) {
  const { raw: bytes, ...o } = opt; let q; try { q = await fetch(`${GIT}/repos/${s.repo}${path}`, { cache: "no-store", credentials: "omit", ...o, headers: { Authorization: "Bearer " + s.token, Accept: bytes ? "application/vnd.github.raw+json" : "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" } }); } catch { throw Object.assign(new Error("Sharing: no connection"), { status: 0 }); }
  if (!q.ok) { const wait = +q.headers.get("retry-after") || (q.headers.get("x-ratelimit-remaining") === "0" ? +q.headers.get("x-ratelimit-reset") - Date.now() / 1000 : 0); throw Object.assign(new Error("Sharing: GitHub answered " + q.status), { status: q.status, wait }); }
  return bytes ? q.arrayBuffer() : q.status === 204 ? null : q.json();
}
const spaceKey = s => s.live ||= crypto.subtle.importKey("raw", unb64(s.key), "AES-GCM", false, ["encrypt", "decrypt"]);
async function lockFile(path, head, file) { const iv = rnd(12), h = utf.encode(J(head)), plain = await new Blob([new Uint32Array([h.length]), h, ...(file ? [file] : [])]).arrayBuffer(); return new Uint8Array(await new Blob([iv, await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: utf.encode(path) }, await spaceKey(space), plain)]).arrayBuffer()); }
async function openFile(path, buf) { const a = new Uint8Array(buf), b = await crypto.subtle.decrypt({ name: "AES-GCM", iv: a.slice(0, 12), additionalData: utf.encode(path) }, await spaceKey(space), a.subarray(12)), n = new DataView(b).getUint32(0, true); return { head: JSON.parse(untf.decode(new Uint8Array(b, 4, n))), file: new Uint8Array(b, 4 + n) }; }
let lastPut = 0; const pace = async () => { const w = lastPut + (space.pace ?? 800) - Date.now(); if (w > 0) await sleep(w); lastPut = Date.now(); };   // GitHub asks for no more than about one change a second
async function send(path, head, file) { const body = b64(await lockFile(path, head, file)), at = tree.get(path); await pace(); const q = await hub("/contents/" + path, { method: "PUT", body: J({ message: "update", branch: "main", content: body, ...(at && { sha: at }) }) }); tree.set(path, q.content.sha); return q.content.sha; }
async function drop(path) { const sha = tree.get(path); if (!sha) return; await pace(); try { await hub("/contents/" + path, { method: "DELETE", body: J({ message: "remove", branch: "main", sha }) }); } catch (e) { if (e.status !== 404) throw e; } tree.delete(path); }
const fetchOne = async path => openFile(path, await hub("/git/blobs/" + tree.get(path), { raw: true }));

// what this device last saw of each file: { id: path, sha, old: earlier versions, ... }
async function note(path, o) { const s = S.get(path) || { id: path, old: [] }; if (o.sha && s.sha && s.sha !== o.sha) s.old = [...s.old, s.sha].slice(-30); Object.assign(s, o, { at: Date.now() }); S.set(path, s); await run("share", "readwrite", t => t.put(s)); }
async function unnote(paths) { if (!paths.length) return; paths.forEach(p => S.delete(p)); await run("share", "readwrite", t => { paths.forEach(p => t.delete(p)); }); }
const isNew = path => { const t = tree.get(path), s = S.get(path); return !!t && !(s && (s.sha === t || s.old.includes(t))); };   // GitHub can briefly list an older version: that isn't news
const isShared = r => { const s = S.get("i/" + r.id); return !!space && !!s && !s.gone && !s.stopped; }, drawingsOf = r => DRAWINGS.filter(d => inspectionOf(d) === r), sharable = d => !(S.get("f/" + d.id) || {}).big;
const setView = r => ({ insp: inspView(r), draws: drawingsOf(r).filter(sharable).map(d => d.id).sort() });

// ---------- one round: get what is new, merge, send what is different ----------
async function pullPhoto(id, insp) {
  const path = "p/" + id; if (!isNew(path)) return false; const sha = tree.get(path), x = await fetchOne(path), type = x.head.type === "image/png" ? "image/png" : "image/jpeg", R = photoView({ marks: x.head.marks, ai: x.head.ai }), p = await getPhoto(id), s = S.get(path); let v = R;
  if (p) v = mergePhoto(s && s.base, photoView(p), R); const orig = p ? p.orig || p.blob : new Blob([x.file], { type });
  if (!p || J(photoView(p)) !== J(v)) { const next = { id, blob: v.m && v.m.length ? await flatten(orig, v.m) : orig }; if (v.m) Object.assign(next, { orig, marks: v.m }); if (v.a) next.ai = v.a; if (!p) (await createImageBitmap(orig)).close(); await run("photos", "readwrite", t => t.put(next)); }
  await note(path, { sha, base: R, insp }); return true;
}
async function pullDrawing(id, r) {
  const path = "d/" + id, had = DRAWINGS.find(d => d.id === id); if (!isNew(path)) { if (!had && !tree.has(path)) throw new Error("Sharing: a drawing is still arriving"); return false; }
  const sha = tree.get(path), x = await fetchOne(path), R = cleanDrawing(x.head); if (!R || R.id !== id) throw new Error("Sharing: a drawing can't be read"); const s = S.get(path), base = drawView(R);
  if (!had) { if (!tree.has("f/" + id)) throw new Error("Sharing: a drawing is still arriving"); const f = await fetchOne("f/" + id), d = { ...R, insp: r.id }; await putDrawing(d, new Blob([f.file], { type: d.kind === "pdf" ? "application/pdf" : "image/jpeg" })); DRAWINGS.push(d); await note("f/" + id, { sha: tree.get("f/" + id), insp: r.id }); seenDrawing.set(id, viewDrawing(d)); }
  else { Object.assign(had, mergeDrawing(s && s.base, drawView(had), base, had.updated >= R.updated)); had.updated = Math.max(had.updated, R.updated); await run("drawings", "readwrite", t => t.put(had)); seenDrawing.set(id, viewDrawing(had)); }
  await note(path, { sha, base, insp: r.id }); return true;
}
async function pullInspection(path) {
  const id = path.slice(2), sha = tree.get(path), x = (await fetchOne(path)).head, s = S.get(path);
  if (x.stopped) { const own = [...S.values()].filter(v => v.insp === id).map(v => v.id); await unnote(own); await note(path, { sha, stopped: true, base: null }); return ""; }
  const R = clean(x.insp); if (!R || R.id !== id) throw new Error("Sharing: an inspection can't be read"); const draws = (Array.isArray(x.draws) ? x.draws : []).filter(okId), base = { insp: { ...R, updated: 0 }, draws: [...draws].sort() }, old = s && s.base;
  for (const f of R.findings) for (const p of f.photos) await pullPhoto(p, id);
  const had = ALL.find(r => r.id === id), own = had || { ...R }, wasDraws = had ? drawingsOf(had).map(d => d.id) : [];
  if (!had) { own.log ||= []; ALL.push(own); seen.set(id, viewOf(own)); await store(own); }
  for (const d of draws) if (!had || !old || wasDraws.includes(d) || !old.draws.includes(d)) await pullDrawing(d, own);
  if (old) for (const d of drawingsOf(own)) if (old.draws.includes(d.id) && !draws.includes(d.id)) { d.insp = "none"; await run("drawings", "readwrite", t => t.put(d)); seenDrawing.set(d.id, viewDrawing(d)); }   // taken out or deleted by the other person: this copy stays, outside the report
  for (const d of DRAWINGS) if (draws.includes(d.id) && d.insp !== id && !(old && old.draws.includes(d.id))) { d.insp = id; await run("drawings", "readwrite", t => t.put(d)); seenDrawing.set(d.id, viewDrawing(d)); }
  if (had) {   // no waiting between reading and changing it, so typing is never lost
    if (dirty === had) logChanges(had); const before = had.findings.flatMap(f => f.photos), { o, lost } = mergeInspection(old && old.insp, inspView(had), base.insp, had.updated >= R.updated), live = new Map(had.findings.map(f => [f.id, f]));
    o.findings = o.findings.map(f => Object.assign(live.get(f.id) || {}, f)); o.updated = Math.max(had.updated, R.updated); Object.assign(had, o); for (const [what, was, kept] of lost) addLog(had, "", `Two people changed ${what}. The newer one was kept`, was, kept, "Sharing");
    seen.set(id, viewOf(had)); await store(had); const now = new Set(had.findings.flatMap(f => f.photos)), gone = before.filter(p => !now.has(p)); if (gone.length) await dropPhotos(gone);
  }
  await note(path, { sha, base, gone: false, stopped: false }); return title(own);
}
async function pushInspection(r) {
  const path = "i/" + r.id, ids = r.findings.flatMap(f => f.photos), lack = p => { const s = S.get(p); return !s || !s.sha || !tree.has(p) && Date.now() - s.at > 120000; }; let n = 0;
  for (const id of ids) { n++; const p = "p/" + id; if (!lack(p) && photosSeen && !touchedPhotos.has(id)) continue; touchedPhotos.delete(id); const ph = await getPhoto(id); if (!ph) continue; const v = photoView(ph), s = S.get(p); if (!lack(p) && J(v) === J(s.base)) continue;
    say(`Sending photo ${n} of ${ids.length}...`); const file = ph.orig || ph.blob; try { await note(p, { sha: await send(p, { type: file.type, marks: v.m, ai: v.a }, file), base: v, insp: r.id }); } catch (e) { touchedPhotos.add(id); throw e; } }
  for (const d of drawingsOf(r)) { const f = "f/" + d.id, p = "d/" + d.id; if (!sharable(d)) continue; if (lack(f)) { const file = await getFile(d.id); if (file.size > MAX_SHARED) { await note(f, { big: true, insp: r.id }); continue; } say("Sending a drawing..."); await note(f, { sha: await send(f, {}, file), insp: r.id }); }
    const v = drawView(d); if (lack(p) || J(v) !== J(S.get(p).base)) await note(p, { sha: await send(p, cleanDrawing(d)), base: v, insp: r.id }); }
  const v = setView(r), s = S.get(path); if (!s.sha || !s.base || J(v) !== J(s.base)) { say("Sending changes..."); await note(path, { sha: await send(path, { insp: { ...v.insp, updated: r.updated }, draws: v.draws }), base: v }); }
  const keep = new Set([...r.findings.flatMap(f => f.photos).map(i => "p/" + i), ...drawingsOf(r).flatMap(d => ["d/" + d.id, "f/" + d.id])]);
  for (const x of [...S.values()]) if (x.insp === r.id && !keep.has(x.id)) { await drop(x.id); await unnote([x.id]); }
}
const editing = () => !!document.querySelector(".mk, .dialog-bg") || !!ED;
function say(t, bad = false) { shareSay = t; shareBad = bad; for (const e of document.querySelectorAll("[data-share-say]")) { e.textContent = t; e.classList.toggle("warn-t", bad); } }
async function sync(byHand) {
  if (!space || !dek) return; if (syncing) { syncAgain = true; return; } if (Date.now() < pauseUntil && !byHand) return; if (editing()) return nudge(15000); if (!navigator.onLine) return say("No connection. Changes are sent when you are back online.");
  syncing = true; syncAgain = false; const news = []; let changed = false;
  try {
    await flush(); if (byHand || !lastSync) say("Checking for changes..."); const t = await hub("/git/trees/main?recursive=1"); tree = new Map(t.tree.filter(x => x.type === "blob").map(x => [x.path, x.sha]));
    for (const s of [...S.values()]) if (s.id.startsWith("i/") && !s.gone && !s.stopped && !ALL.some(r => "i/" + r.id === s.id)) { await unnote([...S.values()].filter(v => v.insp === s.id.slice(2)).map(v => v.id)); await note(s.id, { gone: true, base: null }); }   // deleted here: only this device lets go
    for (const path of tree.keys()) if (/^i\/[\w-]{8,64}$/.test(path) && !(S.get(path) || {}).gone && isNew(path)) { if (editing()) return nudge(15000); say("Getting changes..."); const n = await pullInspection(path); changed = true; if (n) news.push(n); }
    for (const r of ALL.filter(isShared)) { for (const f of r.findings) for (const p of f.photos) if (await pullPhoto(p, r.id)) changed = true; for (const d of drawingsOf(r)) if (isNew("d/" + d.id) && await pullDrawing(d.id, r)) changed = true; }
    for (const r of ALL.filter(isShared)) await pushInspection(r); photosSeen = true;
    lastSync = Date.now(); say("Up to date, " + new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })); if (news.length) toast(news.length === 1 ? `Shared changes: ${news[0]}` : `Shared changes in ${news.length} inspections`);
  } catch (e) {
    if (!dek || !space) return; changed = true; if (e.status === 409 || e.status === 422) nudge(2500); else if (e.status === 0) say("No connection. Changes are sent when you are back online."); else {
      logError(e); if (e.wait > 0 || e.status === 429) { pauseUntil = Date.now() + Math.min(3600, Math.max(60, e.wait || 60)) * 1000; say("GitHub asked for a pause. Sharing goes on by itself."); }
      else say(e.status === 401 ? "The access key has expired or was removed. Put in a new one under More." : e.status === 403 || e.status === 404 ? "This access key can't open the shared space." : e.name === "OperationError" ? "Something in the shared space can't be opened with this invite code." : "Sharing stopped on a problem. It tries again by itself.", true); }
  } finally { syncing = false; if (changed) stale = true; refresh(); if (syncAgain) nudge(1500); }
}
function refresh() { if (stale && !editing() && !/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName) && !["markup", "verify", "new"].includes(parts()[0])) { stale = false; route(true); } }
function nudge(ms = 4000) { clearTimeout(nudgeTimer); nudgeTimer = setTimeout(() => sync().catch(logError), ms); }
function touched(list) { if (!space) return; let hit = false; for (const [n, ops] of list) if (["inspections", "photos", "drawings"].includes(n)) { hit = true; if (n === "photos") for (const o of ops) if (o[0] === "put") touchedPhotos.add(o[1].id); } if (hit) nudge(); }   // called by vault.js after every save
async function startSharing() { S = new Map((await run("share", "readonly", s => s.getAll())).map(x => [x.id, x])); space = S.get("space") || null; S.delete("space"); photosSeen = false; if (space) nudge(300); }
setInterval(() => { if (!document.hidden) { refresh(); if (space) sync().catch(logError); } }, 30000); document.addEventListener("visibilitychange", () => { if (!document.hidden && space) nudge(500); }); addEventListener("online", () => { if (space) nudge(500); });

// ---------- screens ----------
const okRepo = v => typeof v === "string" && /^[\w.-]{1,60}\/[\w.-]{1,100}$/.test(v), okToken = v => typeof v === "string" && /^[A-Za-z0-9_]{20,255}$/.test(v), okKey = v => typeof v === "string" && /^[A-Za-z0-9+/]{43}=$/.test(v);
const invite = () => CODE + btoa(J({ r: space.repo, t: space.token, k: space.key }));
function readInvite(v) { try { v = v.replace(/\s/g, ""); if (!v.startsWith(CODE)) return null; const o = JSON.parse(atob(v.slice(CODE.length))); return okRepo(o.r) && okToken(o.t) && okKey(o.k) ? { id: "space", repo: o.r, token: o.t, key: o.k } : null; } catch { return null; } }
async function tryAccess(s) {   // "" when it works
  try { const q = await hub("", {}, s); if (q.private !== true) return "That storage is public. Sharing only uses a private one."; if (!(q.permissions && q.permissions.push)) return "This key can read the storage but not save to it. It needs Contents: Read and write."; await hub("/git/trees/main?recursive=1", {}, s); return ""; }
  catch (e) { return e.status === 0 ? "No connection. Try again when you are online." : e.status === 401 ? "GitHub doesn't accept this key. Copy it again." : e.status === 404 || e.status === 403 ? "This key can't open the storage. Check that it was made for n-spec-share." : "GitHub didn't answer. Try again in a minute."; }
}
async function useSpace(s) { delete s.live; await run("share", "readwrite", t => t.put({ id: "space", repo: s.repo, token: s.token, key: s.key })); space = { ...s }; pauseUntil = 0; shareSay = ""; }
const shareField = (name, lab, type = "password") => `<label class="tf"><input name="${name}" type="${type}" placeholder=" " maxlength="1000" autocomplete="off" spellcheck="false" required><span class="lab">${lab}</span></label>`;
const sharePanel = () => space ? `<div class="panel"><div>Connected. Open an inspection and tap Share to let your coworker see and edit it with its photos and drawings.</div><div class="muted f13" data-share-say role="status" style="margin-top:6px">${esc(shareSay)}</div>${settings().inspector ? "" : '<div class="muted f13">Put your name in above, so changes show who made them.</div>'}${hasPass ? "" : '<div class="muted f13">No password is on, so anyone who can use this browser can also open what is shared.</div>'}
  <div class="btns" style="margin-top:8px">${btn("Update now", "shareNow", "", "charged", "sync")}${btn("Invite code", "shareInvite", "", "tonal", "person_add")}${btn("New access key", "shareKey", "", "tonal", "key")}${[...S.values()].some(s => s.gone) ? btn("Get removed ones back", "shareBack", "", "tonal", "download") : ""}${btn("Leave", "shareLeave", "", "text warn", "logout")}</div></div>`
  : `<div class="panel"><div>Off. Work on the same inspections, photos and drawings with a coworker. What you share is encrypted on your device, then kept in a private GitHub storage. Nothing else is uploaded.</div><div class="btns" style="margin-top:8px">${btn("I have an invite code", "shareJoin", "", "charged", "login")}${btn("Set up", "shareSetup", "", "tonal", "group_add")}</div></div>`;
const shareHtml = r => !space ? "" : `${label("Sharing")}<div class="panel">${isShared(r) ? `<div>Shared. Edits and deleted findings or photos show up for everyone in the shared space.</div><div class="muted f13" data-share-say role="status">${esc(shareSay)}</div>${drawingsOf(r).some(d => !sharable(d)) ? '<div class="muted f13">A drawing over 40 MB is not shared.</div>' : ""}<div class="btns" style="margin-top:8px">${btn("Stop sharing", "shareStop", r.id, "text warn", "group_off")}</div>`
  : `<div>Only on this device.</div><div class="btns" style="margin-top:8px">${btn("Share", "shareOne", r.id, "charged", "group_add")}</div>`}</div>`;
Object.assign(ACTIONS, {
  async shareSetup() {
    if (await passForm("Set up sharing", "Put in the GitHub access key made for the shared storage. Your coworker doesn't need one: they get an invite code from you.", shareField("t", "Access key") + `<label class="tf"><input name="r" placeholder=" " maxlength="160" value="${HOME_REPO}" autocomplete="off" required><span class="lab">Storage</span></label>`, "Connect", async f => {
      const s = { id: "space", repo: f.r.value.trim(), token: f.t.value.trim(), key: b64(rnd(32)) }; if (!okRepo(s.repo)) return "The storage looks like owner/name."; if (!okToken(s.token)) return "That doesn't look like an access key."; const bad = await tryAccess(s); if (bad) return bad;
      const t = await hub("/git/trees/main?recursive=1", {}, s); if (t.tree.some(x => x.path.startsWith("i/"))) return "This storage is already in use. Join with an invite code instead."; await useSpace(s); return ""; })) { toast("Sharing is on"); route(true); nudge(200); }
  },
  async shareJoin() {
    if (await passForm("Join with an invite code", "Paste the code your coworker sent you.", shareField("c", "Invite code"), "Join", async f => { const s = readInvite(f.c.value); if (!s) return "That isn't a complete invite code."; const bad = await tryAccess(s); if (bad) return bad; await useSpace(s); return ""; })) { toast("Joined. Getting the shared inspections."); route(true); nudge(200); }
  },
  async shareKey() {
    if (await passForm("New access key", "Put in a new GitHub access key, or a new invite code from your coworker.", shareField("c", "Access key or invite code"), "Save", async f => { const v = f.c.value.trim(), i = readInvite(v); if (i && (i.repo !== space.repo || i.key !== space.key)) return "That code is for a different shared space. Leave this one first."; if (!i && !okToken(v)) return "That doesn't look like an access key."; const s = { id: "space", repo: space.repo, key: space.key, token: i ? i.token : v }, bad = await tryAccess(s); if (bad) return bad; await useSpace(s); return ""; })) { toast("Saved. Send your coworker a new invite code if the key changed."); route(true); nudge(200); }
  },
  async shareInvite() {
    await passForm("Invite code", "Whoever has this code can read and change everything in the shared space. Treat it like a password: send it only to your coworker, in Signal, and delete the message once they have joined.", `<textarea name="c" readonly rows="4" aria-label="Invite code" style="width:100%;word-break:break-all">${esc(invite())}</textarea>`, "Copy", async f => { try { if (APK) APK.copy(f.c.value); else await navigator.clipboard.writeText(f.c.value); } catch { f.c.select(); return "Copying is blocked. Select the code and copy it."; } toast("Copied"); return ""; });
  },
  shareNow: () => sync(true),
  async shareBack() { await unnote([...S.values()].filter(s => s.gone).map(s => s.id)); route(true); await sync(true); },
  async shareLeave() { if (!await ask("Leave the shared space?", "The inspections stay on this device but stop updating. To come back you need an invite code.", "Leave")) return; while (syncing) await sleep(100); space = null; S.clear(); await run("share", "readwrite", s => s.clear()); route(true); },
  async shareOne(id) { const r = ALL.find(x => x.id === id); if (!r || !await ask("Share this inspection?", "It is uploaded, encrypted, with its photos, location and drawings. Everyone with the invite code can see and change it. Share only what your company and the client allow.", "Share")) return; await note("i/" + id, { gone: false, stopped: false, base: null }); route(true); await sync(true); },
  async shareStop(id) {
    const r = ALL.find(x => x.id === id); if (!r || !await ask("Stop sharing this inspection?", "It is taken out of the shared space. People who already have it keep their copy. GitHub keeps encrypted old versions.", "Stop sharing")) return; while (syncing) await sleep(100); syncing = true;
    try { const t = await hub("/git/trees/main?recursive=1"); tree = new Map(t.tree.filter(x => x.type === "blob").map(x => [x.path, x.sha])); const path = "i/" + id; await note(path, { sha: await send(path, { stopped: true }), stopped: true, base: null }); const own = [...S.values()].filter(s => s.insp === id).map(s => s.id); for (const p of own) await drop(p); await unnote(own); say("Up to date"); toast("No longer shared"); }
    catch (e) { logError(e); toast("Couldn't finish. Check your connection and try again."); } finally { syncing = false; route(true); }
  }
});
