"use strict";
// Encrypted storage. Every record is AES-256-GCM encrypted with a random data key. A password is optional, and off until someone turns it on under More.
// Without one, the data key is kept on the device beside the data, so N-Spec opens straight away and anyone who can use this browser can read it.
// With one, the data key is stored only wrapped by a key made from the password (PBKDF2, SHA-256). The password is never stored.
// Always readable: record ids, sizes, the color theme, the error log and which inspection is current.
const ITER = 600000, MIN_PASS = 12, IDLE = 15 * 60e3, STORES = ["inspections", "photos", "drawings", "files", "meta", "learn"];
let dek = null, hasPass = false, prefs = { id: "prefs", settings: {}, logo: "" }, queue = Promise.resolve();
const utf = new TextEncoder(), untf = new TextDecoder(), rnd = n => crypto.getRandomValues(new Uint8Array(n));
const b64 = b => { const a = new Uint8Array(b); let s = ""; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, i + 8192)); return btoa(s); }, unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

// No version numbers here: raising one makes the app wait, blank, for any older N-Spec page still open or asleep. A new kind of record gets its own database instead, as the training log did.
// Devices that ran 0.14.0 already have "learn" in the main database and keep using it there.
let logDb, shareDb;
const openOne = (name, stores) => new Promise((ok, no) => { const r = indexedDB.open(name);
  const slow = setTimeout(() => { $("#main").innerHTML = empty("N-Spec is open somewhere else", "Close every other N-Spec tab or window. It will open here by itself. If it doesn't, close the browser completely and open N-Spec again."); }, 3000);
  r.onupgradeneeded = () => { for (const n of stores) r.result.createObjectStore(n, { keyPath: "id" }); };
  r.onsuccess = () => { clearTimeout(slow); r.result.onversionchange = () => { r.result.close(); location.reload(); }; ok(r.result); }; r.onerror = () => { clearTimeout(slow); no(r.error); }; });
const openDb = async () => { const main = await openOne("n-spec", STORES.filter(n => n !== "learn")); logDb = main.objectStoreNames.contains("learn") ? main : await openOne("n-spec-log", ["learn"]); shareDb = await openOne("n-spec-share", ["share"]); return main; };

// ---------- keys ----------
async function passKey(pass, salt, iter) { return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, await crypto.subtle.importKey("raw", utf.encode(pass.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]), { name: "AES-GCM", length: 256 }, false, ["wrapKey", "unwrapKey"]); }
async function makeLock(key, pass) { const salt = rnd(16), iv = rnd(12); return { id: "lock", salt, iter: ITER, iv, key: await crypto.subtle.wrapKey("raw", key, await passKey(pass, salt, ITER), { name: "AES-GCM", iv }) }; }
const openLock = async (l, pass, extractable = false) => crypto.subtle.unwrapKey("raw", l.key, await passKey(pass, l.salt, l.iter), { name: "AES-GCM", iv: l.iv }, "AES-GCM", extractable, ["encrypt", "decrypt"]);   // fails when the password is wrong
const badPass = (a, b) => a.length < MIN_PASS ? `Use at least ${MIN_PASS} characters. A few unrelated words work well.` : new Set(a).size < 5 ? "That password is too easy to guess." : a !== b ? "The two passwords don't match." : "";

// ---------- records: a length, the fields as JSON, then any files ----------
function pack(o) { const blobs = [], head = {}; for (const [k, v] of Object.entries(o)) if (v instanceof Blob) { blobs.push(v); head[k] = { $file: v.type, n: v.size }; } else head[k] = v; return { id: o.id, head: utf.encode(JSON.stringify(head)), blobs }; }
async function seal(name, p) { const iv = rnd(12), plain = await new Blob([new Uint32Array([p.head.length]), p.head, ...p.blobs]).arrayBuffer(); return { id: p.id, iv, ct: await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: utf.encode(`${name}/${p.id}`) }, dek, plain) }; }
async function unseal(name, r) {
  if (!r) return r; const b = await crypto.subtle.decrypt({ name: "AES-GCM", iv: r.iv, additionalData: utf.encode(`${name}/${r.id}`) }, dek, r.ct), n = new DataView(b).getUint32(0, true), o = JSON.parse(untf.decode(new Uint8Array(b, 4, n))); let at = 4 + n;
  for (const [k, v] of Object.entries(o)) if (v && typeof v === "object" && typeof v.$file === "string") { o[k] = new Blob([new Uint8Array(b, at, v.n)], { type: v.$file }); at += v.n; } return o;
}
const raw = (names, mode, f) => new Promise((ok, no) => { const t = (names.includes("share") ? shareDb : names.includes("learn") ? logDb : db).transaction(names, mode), q = f(t); t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error || new Error("Storage failed")); });

// run(store, mode, s => s.put(x)): same shape as a plain IndexedDB call. What is written is copied right away, encrypted, then stored in the order it was asked for.
function commit(list, mode) {
  const job = queue.then(async () => {
    if (!dek) throw Object.assign(new Error("N-Spec is locked"), { quiet: mode === "readonly" }); for (const [n, ops] of list) for (const o of ops) if (o[0] === "put") o[1] = await seal(n, o[1]);
    const got = await raw(list.map(l => l[0]), mode, t => { let q; for (const [n, ops] of list) for (const [m, ...a] of ops) q = t.objectStore(n)[m](...a); return q; }), [n, ops] = list[list.length - 1], last = ops.length && ops[ops.length - 1][0];
    if (last === "getAll") { const out = []; for (const r of got) out.push(await unseal(n, r)); return out; } return last === "get" ? unseal(n, got) : got;
  }); queue = job.catch(() => {}); if (mode === "readwrite") touched(list); return job;
}
const record = f => { const ops = [], add = m => (...a) => { ops.push([m, ...(m === "put" ? [pack(a[0])] : a)]); }; f({ put: add("put"), get: add("get"), getAll: add("getAll"), delete: add("delete"), clear: add("clear") }); return ops; };
const run = async (name, mode, f) => commit([[name, record(f)]], mode);
const savePrefs = () => run("meta", "readwrite", s => s.put(prefs)).catch(e => { logError(e); toast("Not saved: this browser's storage is full or blocked"); });

// ---------- backups: one readable line with the wrapped key, then the encrypted backup ----------
const BACKUP = '{"app":"n-spec-encrypted"';
async function sealBackup(text) {
  const l = await raw(["meta"], "readonly", t => t.objectStore("meta").get("lock")), iv = rnd(12), ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: utf.encode("backup") }, dek, utf.encode(text));
  return new Blob([JSON.stringify({ app: "n-spec-encrypted", version: 1, salt: b64(l.salt), iter: l.iter, iv: b64(l.iv), key: b64(l.key), data: b64(iv) }), "\n", ct], { type: "application/octet-stream" });
}
async function openBackup(file, askPass) {   // returns the backup text, or null when cancelled. Backups from before 0.7.0 are plain text.
  if (await file.slice(0, BACKUP.length).text() !== BACKUP) return file.text(); const top = await file.slice(0, 4096).text(), end = top.indexOf("\n"), h = JSON.parse(top.slice(0, end)); if (!(h.iter >= 1e5 && h.iter <= 1e7)) throw new Error("Damaged backup");
  const body = await file.slice(end + 1).arrayBuffer(), read = async k => untf.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(h.data), additionalData: utf.encode("backup") }, k, body)); try { return await read(dek); } catch { /* made with another password or device */ }
  for (let wrong = false; ; wrong = true) { const pass = await askPass(wrong); if (pass === null) return null; let k; try { k = await openLock({ salt: unb64(h.salt), iter: h.iter, iv: unb64(h.iv), key: unb64(h.key) }, pass); } catch { continue; } return read(k); }
}

// ---------- password screens ----------
const passField = (name, lab, auto) => `<label class="tf"><input name="${name}" type="password" placeholder=" " maxlength="200" autocomplete="${auto}" required><span class="lab">${lab}</span></label>`;
function form(cls, html, submit, cancel) {   // submit returns "" when done, or what is wrong
  return new Promise(done => { const d = document.createElement("div"); d.className = cls; d.innerHTML = html; const f = $("form", d), say = $(".err", d), b = $("[type=submit]", f), end = v => { d.remove(); done(v); };
    f.addEventListener("submit", async e => { e.preventDefault(); if (b.disabled) return; b.disabled = true; say.textContent = "Working..."; let bad; try { bad = await submit(f.elements); } catch (x) { logError(x); bad = "Something went wrong. Try again."; } b.disabled = false; say.textContent = bad; if (!bad) end(true); });
    const no = $("[data-no]", d); if (no) no.onclick = () => end(false); if (cancel) d.onkeydown = e => { if (e.key === "Escape") end(false); }; const x = $("[data-erase]", d); if (x) x.onclick = eraseAll; document.body.append(d); $("input, textarea", d).focus(); });
}
const gate = (head, text, fields, button, more = "") => `<form class="dialog" id="lock" aria-label="${head}"><img src="${art("wordmark")}" data-art="wordmark" alt="N-Spec" class="gate-mark"><h2>${head}</h2><div>${text}</div><div class="gate-f">${fields}</div><div class="err" role="alert"></div><div class="actions">${more}<button type="submit" class="btn filled">${button}</button></div></form>`;
const getLock = () => raw(["meta"], "readonly", t => t.objectStore("meta").get("lock")), putLock = l => raw(["meta"], "readwrite", t => t.objectStore("meta").put(l));
const bareKey = b => crypto.subtle.importKey("raw", b, "AES-GCM", false, ["encrypt", "decrypt"]);
async function unlock() {   // returns once the data can be read. Asks for a password only if one was turned on.
  let lock = await getLock(), who = ""; if (!lock) { try { await raw(["meta"], "readwrite", t => t.objectStore("meta").add({ id: "lock", plain: rnd(32) })); } catch { /* another tab was first */ } lock = await getLock(); }
  hasPass = !lock.plain; if (!hasPass) dek = await bareKey(lock.plain);
  else { $("#app").inert = true; await form("dialog-bg gate", gate("N-Spec is locked", "Enter your password to open your inspections.", `${passField("p1", "Password", "current-password")}<label class="tf"><input name="who" placeholder=" " maxlength="80" autocomplete="off"><span class="lab">Your name, if someone else used it last</span></label>`, "Unlock", '<button type="button" class="btn text" data-erase>Forgot password</button>'), async f => { try { dek = await openLock(lock, f.p1.value); } catch { f.p1.select(); return "That password isn't right."; } who = f.who.value.trim(); return ""; }); }
  prefs = await run("meta", "readonly", s => s.get("prefs")) || prefs; if (who && who !== prefs.settings.inspector) { prefs.settings.inspector = who; await savePrefs(); } $("#app").inert = false; watchIdle();
}
const passForm = (head, text, fields, button, submit) => form("dialog-bg", `<form class="dialog" aria-label="${head}"><h2>${head}</h2><div>${text}</div><div class="gate-f">${fields}</div><div class="err" role="alert"></div><div class="actions"><button type="button" class="btn text" data-no>Cancel</button><button type="submit" class="btn filled">${button}</button></div></form>`, submit, true);
const passOn = () => passForm("Turn on password", "N-Spec will ask for it each time it opens and after 15 minutes without use.", `${passField("p1", "New password", "new-password")}${passField("p2", "Same password again", "new-password")}<label class="ck"><input type="checkbox" name="ok" required><span>I understand that a forgotten password can't be reset, and the data can't be recovered.</span></label>`, "Turn on", async f => {
  const bad = badPass(f.p1.value, f.p2.value); if (bad) return bad; const now = await getLock(); if (!now.plain) return "A password is already on. Reload N-Spec.";
  const next = await makeLock(await crypto.subtle.importKey("raw", now.plain, "AES-GCM", true, ["encrypt", "decrypt"]), f.p1.value); await openLock(next, f.p1.value); await putLock(next); hasPass = true; return ""; });
const passOff = () => passForm("Turn off password", "N-Spec will open without asking. Anyone who can use this browser will be able to open your inspections.", passField("p0", "Current password", "current-password"), "Turn off", async f => {
  let k; try { k = await openLock(await getLock(), f.p0.value, true); } catch { return "The current password isn't right."; } await putLock({ id: "lock", plain: new Uint8Array(await crypto.subtle.exportKey("raw", k)) }); hasPass = false; return ""; });
const askBackupPass = async wrong => { let v = null; return await form("dialog-bg", `<form class="dialog" aria-label="Backup password"><h2>Backup password</h2><div>${wrong ? "That password isn't right. " : ""}Enter the N-Spec password that was in use when this backup was saved.</div><div class="gate-f">${passField("p1", "Password", "off")}</div><div class="err" role="alert"></div><div class="actions"><button type="button" class="btn text" data-no>Cancel</button><button type="submit" class="btn filled">Open</button></div></form>`, f => { v = f.p1.value; return ""; }, true) ? v : null; };
const changePass = () => form("dialog-bg", `<form class="dialog" aria-label="Change password"><h2>Change password</h2><div>Backups you already saved still open with the old password.</div><div class="gate-f">${passField("p0", "Current password", "current-password")}${passField("p1", "New password", "new-password")}${passField("p2", "Same password again", "new-password")}</div><div class="err" role="alert"></div><div class="actions"><button type="button" class="btn text" data-no>Cancel</button><button type="submit" class="btn filled">Change</button></div></form>`, async f => {
  const bad = badPass(f.p1.value, f.p2.value); if (bad) return bad; const l = await raw(["meta"], "readonly", t => t.objectStore("meta").get("lock")); let k; try { k = await openLock(l, f.p0.value, true); } catch { return "The current password isn't right."; }
  const next = await makeLock(k, f.p1.value); await openLock(next, f.p1.value); await raw(["meta"], "readwrite", t => t.objectStore("meta").put(next)); return ""; }, true);
async function eraseAll() {
  if (!await ask("Erase N-Spec?", "Every inspection, photo, drawing and setting on this device is deleted, and N-Spec starts over. This can't be undone.", "Erase all")) return;
  await queue; db.close(); logDb.close(); shareDb.close(); for (const n of ["n-spec-share", "n-spec-log", "n-spec"]) await new Promise((ok, no) => { const r = indexedDB.deleteDatabase(n); r.onsuccess = ok; r.onerror = () => no(r.error); }); for (const k of ["si.active", "si.errors", "si.theme"]) localStorage.removeItem(k); location.hash = "home"; location.reload();
}
async function offerOldData() {   // versions before 0.7.0 kept their data unencrypted in another database at this address
  if (!indexedDB.databases || !(await indexedDB.databases()).some(d => d.name === "solar-inspection")) return;
  if (!await ask("Delete old unencrypted data?", "An earlier version of N-Spec left inspections, photos or drawings on this device without encryption. This version can't open them. Deleting them can't be undone.", "Delete old data")) return;
  await new Promise((ok, no) => { const r = indexedDB.deleteDatabase("solar-inspection"); r.onsuccess = ok; r.onerror = () => no(r.error); }); for (const k of ["si.settings", "si.logo"]) localStorage.removeItem(k); toast("Old data deleted");
}
async function lockNow() { if (!hasPass) return; await flush(); await savePrefs(); await queue; dek = null; location.reload(); }
function watchIdle() {   // locks after 15 minutes without a touch or key; waits up to an hour if a photo or some text is still being worked on
  let last = Date.now(); const touch = () => { last = Date.now(); }, look = () => { const idle = Date.now() - last; if (hasPass && idle > (document.querySelector(".mk:not(.dw), .dialog input, .dialog textarea") ? 4 : 1) * IDLE) lockNow(); };
  for (const e of ["pointerdown", "keydown", "wheel"]) addEventListener(e, touch, { passive: true, capture: true }); setInterval(look, 20000); document.addEventListener("visibilitychange", () => { if (!document.hidden) look(); });
}
