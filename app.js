"use strict";
// N-Spec: solar inspection web app. Everything is stored encrypted in this browser (vault.js). The only outside request is the weather lookup in conditions.js.
const APP = { name: "N-Spec", ver: "0.20.0" };
const SEVS = ["MAJOR", "Moderate", "Minor"], RESULTS = { pass: "Pass", fail: "Fail", na: "N/A" };
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const uid = () => crypto.randomUUID();
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const nowTime = () => { const d = new Date(); return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); };
const niceTime = s => /^\d\d:\d\d$/.test(s || "") ? new Date("2000-01-01T" + s).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "";
const gpsText = g => g ? `${g.lat.toFixed(5)}, ${g.lon.toFixed(5)} (within ${Math.round(g.acc * 3.28084)} ft)` : "";
const niceDate = s => /^\d{4}-\d\d-\d\d$/.test(s) ? new Date(s + "T12:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "No date";
const ic = (n, c = "") => `<i class="mi ${c}" aria-hidden="true">${n}</i>`;

// ---------- storage ----------
let db, ALL = [], errors = [];
const getPhoto = id => run("photos", "readonly", s => s.get(id));
const store = r => run("inspections", "readwrite", s => s.put(r));
async function save(r) { r.updated = Date.now(); logChanges(r); try { await store(r); } catch (e) { logError(e); toast("Not saved: this browser's storage is full or blocked"); } }
const settings = () => prefs.settings;
const okLogo = v => typeof v === "string" && v.length < 2e6 && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(v) ? v : "";
const companyLogo = () => okLogo(prefs.logo);
async function readLogo(file) {   // redrawn as a PNG up to 600 px: keeps see-through backgrounds, drops hidden data
  const url = URL.createObjectURL(file), img = new Image();
  try { img.src = url; await img.decode(); const w = img.naturalWidth, h = img.naturalHeight; if (!w || !h) throw new Error("Logo has no size"); const k = Math.min(1, 600 / Math.max(w, h)), c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k)); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); const d = okLogo(c.toDataURL("image/png")); if (!d) throw new Error("Logo is too large"); return d; }
  finally { URL.revokeObjectURL(url); }
}
function logError(e) { if (e && e.quiet) return; errors = [{ at: new Date().toISOString(), message: String(e && e.message || e).slice(0, 300) }, ...errors].slice(0, 30); try { localStorage.setItem("si.errors", JSON.stringify(errors)); } catch { /* storage blocked */ } }
addEventListener("error", e => logError(e.error || e.message)); addEventListener("unhandledrejection", e => logError(e.reason));

// ---------- small pieces ----------
let toastTimer;
function toast(t) { const el = $("#toast"); el.textContent = t; el.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 3500); }
const btn = (label, act, arg = "", cls = "charged", icon = "") => `<button class="btn ${cls}" data-act="${act}" data-arg="${esc(arg)}">${icon ? ic(icon, "s20") : ""}${esc(label)}</button>`;
const row = (t, s, icon, act, arg, badge = "") => `<button class="listrow" data-act="${act}" data-arg="${esc(arg)}"><span class="ico">${ic(icon)}</span><span class="txt"><span class="t">${badge}${esc(t)}</span><br><span class="s">${esc(s)}</span></span>${ic("chevron_right", "chev")}</button>`;
const label = t => `<div class="label">${esc(t)}</div>`;
const field = (k, lab, v, type = "text") => `<label class="tf"><input data-field="${k}" type="${type}" value="${esc(v)}" placeholder=" " maxlength="200"><span class="lab">${esc(lab)}</span></label>`;
const area = (k, lab, v) => `<label class="tf"><textarea data-field="${k}" rows="3" placeholder=" " maxlength="4000">${esc(v)}</textarea><span class="lab">${esc(lab)}</span></label>`;
const pick = (k, lab, v, opts) => `<label class="tf"><select data-field="${k}">${opts.map(([a, b]) => `<option value="${esc(a)}"${a === v ? " selected" : ""}>${esc(b)}</option>`).join("")}</select><span class="lab">${esc(lab)}</span></label>`;
const chips = (key, sel, opts) => `<div class="chips">${opts.map(([v, l]) => `<button class="fchip${v === sel ? " on" : ""}" aria-pressed="${v === sel}" data-act="filter" data-arg="${key}:${v}">${esc(l)}</button>`).join("")}</div>`;
const empty = (t, s) => `<div class="panel empty"><div class="f18 sb">${esc(t)}</div><div class="muted">${esc(s)}</div></div>`;
function ask(title, text, yes) { return new Promise(done => { const d = document.createElement("div"); d.className = "dialog-bg";
  d.innerHTML = `<div class="dialog" role="alertdialog" aria-modal="true"><h2>${esc(title)}</h2><div>${esc(text)}</div><div class="actions"><button class="btn text">Cancel</button><button class="btn filled">${esc(yes)}</button></div></div>`;
  const end = v => { d.remove(); done(v); }; const [no, ok] = d.querySelectorAll("button"); no.onclick = () => end(false); ok.onclick = () => end(true);
  d.onkeydown = e => { if (e.key === "Escape") end(false); }; document.body.append(d); no.focus(); }); }
const answered = r => tpl(r).items.filter(([id]) => r.items[id]).length;
const openOf = r => r.findings.filter(f => f.status !== "Closed");
const sevBadge = f => `<span class="sev ${f.status === "Closed" ? "done" : f.sev}">${f.status === "Closed" ? "CLOSED" : esc(f.sev.toUpperCase())}</span>`;
const title = r => r.site || "Untitled site";
const byNew = (a, b) => (b.date || "").localeCompare(a.date || "") || b.created - a.created;
const allFindings = () => ALL.flatMap(r => r.findings.map(f => ({ f, r }))).sort((a, b) => SEVS.indexOf(a.f.sev) - SEVS.indexOf(b.f.sev) || b.f.created - a.f.created);

// ---------- screens ----------
const NAV = [["home", "Inspections", "assignment"], ["findings", "Findings", "report_problem"], ["reports", "Reports", "picture_as_pdf"], ["more", "More", "more_horiz"]];
let filters = { status: "open", sev: "all" }, urls = [], drawing = 0;
const parts = () => location.hash.slice(1).split("/").map(decodeURIComponent);
const go = h => { if (location.hash === "#" + h) route(); else location.hash = h; };
const current = () => { const [s, id, fid] = parts(); const r = ["inspect", "finding", "verify"].includes(s) ? ALL.find(x => x.id === id) : null; return { r, f: r && fid ? r.findings.find(x => x.id === fid) : null }; };

const SCREENS = {
  home() {
    const fs = allFindings().filter(x => x.f.status !== "Closed"), major = fs.filter(x => x.f.sev === "MAJOR").length;
    return ["Inspections", `${updateBanner()}<div class="tiles"><div class="tile"><span class="t">${ALL.filter(r => !r.done).length}</span><span class="s">In progress</span></div><div class="tile"><span class="t">${fs.length}</span><span class="s">Open findings</span></div><div class="tile ${major ? "bad" : "good"}"><span class="t">${major}</span><span class="s">Major open</span></div></div>
      <div class="btns">${btn("New inspection", "startNew", "", "charged grow", "add")}</div>${row("Completed inspections", `${ALL.filter(r => r.done).length} in this folder`, "folder", "go", "completed")}${row("Drawings", DRAWINGS.length ? `${plural(DRAWINGS.length, "drawing")}, ${plural(DRAWINGS.reduce((n, d) => n + markCount(d), 0), "redline")}` : "Upload a drawing and redline it", "architecture", "go", "drawings")}${label("In progress")}` +
      (ALL.filter(r => !r.done).sort(byNew).map(r => row(title(r), `${tpl(r).name}${r.area ? " · " + r.area : ""} · ${niceDate(r.date)} · ${openOf(r).length} open`, tpl(r).icon, "go", "inspect/" + r.id, r === activeInspection() ? '<span class="sev done">CURRENT</span>' : "")).join("") || (ALL.length ? empty("Nothing in progress", "Finished inspections are in the folder above.") : empty("No inspections yet", "Tap New inspection to start your first one.")))];
  },
  new() {
    return ["New inspection", newHtml(), "home"];
  },
  inspect() {
    const { r } = current(); if (!r) return ["Not found", empty("This inspection isn't here", "It may have been deleted."), "home"];
    if (r.done) return [tpl(r).name, reviewHtml(r) + shareHtml(r), "completed"];
    linkDrawings(); const t = tpl(r);
    return [t.name, `<div class="panel"><div class="two">${kindField(r)}${field("site", "Site or project", r.site)}${field("area", "Block, row or area", r.area)}${field("date", "Date", r.date, "date")}${field("time", "Start time", r.time, "time")}${field("inspector", "Inspector", r.inspector)}${field("weather", "Weather", r.weather)}</div><div class="row" style="gap:8px;padding-top:8px">${ic("place", "s20")}<div class="grow f13 muted" id="autoInfo" role="status">${esc(autoText(r))}</div><button class="btn text" data-act="refill">Update</button></div></div>
      ${checklistHtml(r)}
      ${label("Findings")}${findingRows(r.findings.map(f => ({ f, r })), false) || empty("No findings", "A failed check adds one for you.")}
      <div class="btns">${btn("Camera", "camera", "", "charged grow", "photo_camera")}${btn("Finding without photo", "addFinding", "", "tonal", "add")}</div>
      ${label("Drawings")}${drawingRows(r) || empty("No drawings", "Redlines you make on a drawing go in this report.")}<div class="btns">${btn("Upload drawing", "addDrawing", "", "tonal", "upload_file")}</div>
      ${shareHtml(r)}
      ${label("Notes")}<div class="panel"><div style="padding-top:8px">${area("notes", "Inspection notes", r.notes)}</div></div>
      <div class="btns">${btn("PDF report", "report", r.id, "tonal", "picture_as_pdf")}${btn("Check and complete", "go", "verify/" + r.id, "charged", "verified")}${btn("Delete", "delInspection", r.id, "text warn", "delete")}</div>${historyHtml(r)}`, "home"];
  },
  finding() {
    const { r, f } = current(); if (!f) return ["Not found", empty("This finding isn't here", "It may have been deleted."), "findings"];
    return ["Finding", `${r.done ? '<div class="verify">This inspection is completed. You can still change the status. Reopen it to edit anything else.</div>' : ""}<div class="panel"><div style="padding-top:8px;display:flex;flex-direction:column;gap:14px">${area("text", "What is wrong or needs doing", f.text)}<div class="two">${pick("sev", "Severity", f.sev, SEVS.map(s => [s, s]))}${pick("status", "Status", f.status, [["Open", "Open"], ["Closed", "Closed"]])}${field("loc", "Location (block, row, equipment)", f.loc)}${field("owner", "Responsible", f.owner)}${field("due", "Due date", f.due, "date")}</div></div></div>
      ${label(f.photos.length && !r.done ? "Photos: tap one to edit its circle and text" : "Photos")}<div class="photos" id="photos">${f.photos.map(p => r.done ? `<figure><img data-photo="${esc(p)}" alt="Finding photo"></figure>` : `<figure><button class="shot" title="Open and mark up" aria-label="Open and mark up photo" data-act="markPhoto" data-arg="${esc(p)}"><img data-photo="${esc(p)}" alt="Finding photo"></button><button class="icon-btn" title="Delete photo" aria-label="Delete photo" data-act="delPhoto" data-arg="${esc(p)}">${ic("close", "s20")}</button></figure>`).join("")}</div><div id="photoAi" role="status"></div>
      <div class="btns">${r.done ? "" : btn("Camera", "camera", "", "charged", "photo_camera") + btn("Add photos", "addPhoto", "", "tonal", "photo_library")}${btn("Open inspection", "go", "inspect/" + r.id, "tonal")}${r.done ? "" : btn("Delete finding", "delFinding", "", "text warn", "delete")}</div>`, tblFrom === f.id ? "table" : "inspect/" + r.id];
  },
  findings() {
    const list = allFindings().filter(({ f }) => (filters.status === "all" || (filters.status === "closed") === (f.status === "Closed")) && (filters.sev === "all" || f.sev === filters.sev));
    return ["Findings", chips("status", filters.status, [["open", "Open"], ["closed", "Closed"], ["all", "All"]]) + chips("sev", filters.sev, [["all", "Any severity"], ...SEVS.map(s => [s, s])]) + label(`${list.length} shown, major first`) + (findingRows(list, true) || empty("Nothing here", "No findings match these filters."))];
  },
  reports() {
    return ["Reports", `<div class="btns">${btn("Findings spreadsheet", "go", "table", "charged", "table_chart")}</div>${label("PDF report for one inspection")}<div class="muted f13">In the print window, choose Save as PDF.</div>` + ([...ALL].sort(byNew).map(r => row(title(r), `${tpl(r).name} · ${niceDate(r.date)} · ${r.findings.length} findings`, "picture_as_pdf", "report", r.id)).join("") || empty("No reports yet", "Finish an inspection first."))];
  },
  more() {
    const s = settings(), logo = companyLogo();
    return ["More", `${label("Theme")}${themePanel()}
      ${label("Used on new inspections and reports")}<div class="panel"><div class="two">${field("set.company", "Company name", s.company)}${field("set.inspector", "Your name", s.inspector)}</div></div>
      ${label("Company logo")}<div class="panel">${logo ? `<div class="logo-box"><img src="${logo}" alt="Your company logo"></div>` : ""}<div class="muted f13">Shown on PDF reports and in the top corner of the app.</div><div class="btns" style="margin-top:8px">${btn(logo ? "Change logo" : "Add logo", "addLogo", "", "charged", "add_photo_alternate")}${logo ? btn("Remove", "removeLogo", "", "text warn", "delete") : ""}</div></div>
      ${label("Your data")}<div class="panel"><div>Inspections, photos and drawings stay in this ${APK ? "app" : "browser"} on this device, encrypted${hasPass ? " with your password" : ""}. ${space ? "Only the inspections you share are uploaded, encrypted first." : "They are never uploaded unless you turn on sharing."} To fill in the weather, a new inspection sends its rounded location (about half a mile) to the U.S. National Weather Service. Block location for this site to stop that. ${APK ? "Uninstalling the app" : "Clearing browser data"} deletes them, so save backups.</div><div class="btns" style="margin-top:8px">${btn("Save backup", "backup", "", "charged", "download")}${btn("Restore backup", "restore", "", "tonal", "upload")}</div><div class="muted f12">${hasPass ? "Backups are encrypted. Each one opens with the password you had when you saved it." : "Backups are not encrypted unless you turn on the password below."} PDF reports, exported drawings and spreadsheets are not encrypted.</div></div>
      ${label("Sharing with a coworker")}${sharePanel()}
      ${label("Password")}<div class="panel"><div>${hasPass ? "The password is on. N-Spec locks when it is closed or reloaded, and after 15 minutes without use. A forgotten password can't be reset." : "Optional, and off. N-Spec opens without asking, so anyone who can use this browser can see your inspections. Backups are not encrypted while it is off."}</div><div class="btns" style="margin-top:8px">${hasPass ? btn("Lock now", "lock", "", "charged", "lock") + btn("Change password", "changePass", "", "tonal", "key") + btn("Turn off", "passOff", "", "text", "lock_open") : btn("Turn on password", "passOn", "", "charged", "lock")}</div></div>
      ${label("Security and standards")}${securityPanel()}
      ${label("Checklists")}<div class="verify">Checklists hold what you and your coworkers type in. They are not a code or legal compliance review. Project drawings, specifications and manufacturer instructions always win.</div>
      ${label("Photo checker")}${spotPanel()}
      ${label("Tips")}${tipsPanel()}
      ${label(APK ? "Updates" : "Android app")}${devicePanel()}
      ${label("About")}<div class="panel"><div>${APP.name} ${APP.ver}</div><div class="muted f12">${errors.length ? `${errors.length} error(s) logged. Latest: ${esc(errors[0].at.slice(0, 16))} ${esc(errors[0].message)}` : "No errors logged on this device."}</div></div>
      <div class="btns">${btn("Delete all data", "wipe", "", "text warn", "delete_forever")}</div>`];
  }
};
const findingRows = (list, showSite) => list.map(({ f, r }) => row(f.text || "Describe this finding", [showSite ? title(r) : "", f.loc, f.owner, f.due ? "Due " + niceDate(f.due) : "", f.photos.length ? f.photos.length + " photo(s)" : ""].filter(Boolean).join(" · ") || "Tap to add details", "report_problem", "go", `finding/${r.id}/${f.id}`, sevBadge(f))).join("");

async function route(keep) { if (named) await learnNamed();
  const mine = ++drawing, name = SCREENS[parts()[0]] ? parts()[0] : "home", [head, html, back] = SCREENS[name](), sc = $("#scroll"), y = sc.scrollTop;
  const tab = { inspect: "home", new: "home", verify: "home", completed: "home", drawings: "home", drawing: "home", markup: "home", finding: "findings", table: "reports" }[name] || name;
  const items = NAV.map(([k, l, i]) => `<a class="nav-item${k === tab ? " on" : ""}" href="#${k}"${k === tab ? ' aria-current="page"' : ""}><span class="pill">${ic(i)}</span><span>${l}</span></a>`);
  const nav = items.slice(0, 2).join("") + `<button class="center-btn" data-act="menu" aria-label="Add: camera, photo, finding or inspection">${ic("add")}</button>` + items.slice(2).join("");
  $("#rail").innerHTML = `<div class="logo-btn"><img src="${art("logo")}" data-art="logo" alt=""></div>${nav}`; $("#navbar").innerHTML = nav;
  $("#topbar").innerHTML = `${back ? `<button class="icon-btn arc" aria-label="Back" data-act="go" data-arg="${esc(back)}">${ic("arrow_back")}</button>` : `<div class="logo-btn"><img src="${art("logo")}" data-art="logo" alt=""></div>`}<div class="title">${name === "home" ? `<img class="wordmark" src="${art("wordmark")}" data-art="wordmark" alt="N-Spec">` : esc(head)}</div>${companyLogo() ? `<img class="own-logo" src="${companyLogo()}" alt="Company logo">` : '<img class="inno vs-inno" src="inno.jpg" alt="Innovatio">'}`;
  urls.forEach(URL.revokeObjectURL); urls = []; $("#main").innerHTML = html; placeWheel(); sc.scrollTop = keep === true ? y : 0; if (current().f && current().r.done) document.querySelectorAll("#main [data-field]").forEach(e => { if (e.dataset.field !== "status") e.disabled = true; }); document.title = `${head} · ${APP.name}`;
  for (const img of document.querySelectorAll("img[data-photo]")) { const p = await getPhoto(img.dataset.photo); if (mine !== drawing) return; if (p) { const u = URL.createObjectURL(p.blob); urls.push(u); img.src = u; } } showChecks().catch(logError);
}

// ---------- actions ----------
const blankInspection = t => ({ id: uid(), type: "own", kind: t ? t.name : "", checks: t ? fromTemplate(t) : [], site: ([...ALL].sort((a, b) => b.created - a.created)[0] || {}).site || "", area: "", date: today(), time: nowTime(), gps: null, inspector: settings().inspector || "", weather: "", wxAuto: "", notes: "", done: false, verified: null, items: {}, findings: [], log: [], created: Date.now(), updated: 0 });
const newFinding = o => ({ id: uid(), created: Date.now(), text: "", sev: "Moderate", status: "Open", loc: "", owner: "", due: "", photos: [], item: "", edited: false, ...o });
const dropPhotos = async ids => { if (!ids.length) return; await run("photos", "readwrite", s => { ids.forEach(i => s.delete(i)); }); forget(ids); };   // the training log lets go of them too
const APK = window.NSpecAndroid;   // only inside the Android app: see device.js
function download(name, blob) { if (APK) { saveInApp(name, blob); return; } const a = document.createElement("a"), u = URL.createObjectURL(blob); a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 10000); }
const chooseFile = (accept, multiple, camera) => new Promise(ok => { const i = document.createElement("input"); i.type = "file"; i.accept = accept; i.multiple = multiple; if (camera) i.setAttribute("capture", "environment"); i.onchange = () => ok([...i.files]); i.oncancel = () => ok([]); i.click(); });
async function shrink(file) {   // smaller file, and redrawing drops hidden data such as GPS position
  const b = await createImageBitmap(file, { imageOrientation: "from-image" }), k = Math.min(1, 1600 / Math.max(b.width, b.height)), c = document.createElement("canvas");
  c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); c.getContext("2d").drawImage(b, 0, 0, c.width, c.height); b.close();
  return new Promise((ok, no) => c.toBlob(x => x ? ok(x) : no(new Error("Photo could not be read")), "image/jpeg", 0.85));
}
async function addPhotos(r, f, files) { const ids = []; for (const file of files) { try { const p = { id: uid(), blob: await shrink(file) }; await run("photos", "readwrite", s => s.put(p)); f.photos.push(p.id); ids.push(p.id); f.edited = true; } catch (e) { logError(e); toast("That photo couldn't be added"); } } await save(r); return ids; }
const csvCell = v => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
const findingsCsv = () => tblCsv(allFindings());   // table.js
const toData = b => new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = () => no(f.error); f.readAsDataURL(b); });
async function makeBackup() { const ph = await run("photos", "readonly", s => s.getAll()); return JSON.stringify({ app: "solar-inspection", version: 1, saved: new Date().toISOString(), logo: companyLogo(), inspections: ALL, photos: await Promise.all(ph.map(async p => ({ id: p.id, data: await toData(p.blob), ...(p.orig && { orig: await toData(p.orig), marks: p.marks }), ...(p.ai && { ai: p.ai }) }))), drawings: await drawingsBackup(), learn: await learned(), templates: prefs.templates || [] }); }
const str = (v, n = 200) => typeof v === "string" ? v.slice(0, n) : "", num = v => Number.isFinite(v) ? v : Date.now(), okId = v => typeof v === "string" && /^[\w-]{8,64}$/.test(v), okDate = v => /^\d{4}-\d\d-\d\d$/.test(v) ? v : "";
function clean(r) {   // a restored file is untrusted: keep only known fields and types
  if (!r || !okId(r.id) || r.type !== "own" && !Object.hasOwn(OLD_TYPES, r.type)) return null; r = upgrade({ ...r }); const checks = cleanChecks(r.checks), ids = new Set(checks.map(x => x[0]));
  return { id: r.id, type: "own", kind: str(r.kind), checks, site: str(r.site), area: str(r.area), date: okDate(r.date), time: /^\d\d:\d\d$/.test(r.time) ? r.time : "", gps: r.gps && Number.isFinite(r.gps.lat) && Number.isFinite(r.gps.lon) && Math.abs(r.gps.lat) <= 90 && Math.abs(r.gps.lon) <= 180 && Number.isFinite(r.gps.acc) ? { lat: r.gps.lat, lon: r.gps.lon, acc: r.gps.acc } : null, wxAuto: str(r.wxAuto), inspector: str(r.inspector), weather: str(r.weather), notes: str(r.notes, 4000), done: r.done === true, verified: r.done === true ? cleanVerified(r.verified) : null, created: num(r.created), updated: num(r.updated), log: cleanLog(r.log),
    items: Object.fromEntries(Object.entries(r.items || {}).filter(([k, v]) => ids.has(k) && Object.hasOwn(RESULTS, v))),
    findings: (Array.isArray(r.findings) ? r.findings : []).filter(f => f && okId(f.id)).map(f => newFinding({ id: f.id, created: num(f.created), text: str(f.text, 4000), sev: SEVS.includes(f.sev) ? f.sev : "Moderate", status: f.status === "Closed" ? "Closed" : "Open", loc: str(f.loc), owner: str(f.owner), due: okDate(f.due), item: ids.has(f.item) ? f.item : "", edited: f.edited === true, photos: (Array.isArray(f.photos) ? f.photos : []).filter(okId) })) };
}
function toBlob(data) { const m = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(data || ""); if (!m) return null; const b = atob(m[2]), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return new Blob([a], { type: "image/" + m[1] }); }
async function restore(text) {
  const d = JSON.parse(text); if (d.app !== "solar-inspection" || !Array.isArray(d.inspections)) throw new Error("Not an N-Spec backup");
  if (okLogo(d.logo) && !companyLogo()) { prefs.logo = d.logo; await savePrefs(); }   // never replaces a logo already set here
  let n = 0; for (const p of Array.isArray(d.photos) ? d.photos : []) { const blob = okId(p && p.id) && toBlob(p.data); if (blob) { const orig = toBlob(p.orig); await run("photos", "readwrite", s => s.put({ id: p.id, blob, ...(orig && { orig, marks: cleanMarks(p.marks) }), ...(cleanAi(p.ai) && { ai: cleanAi(p.ai) }) })); } }
  await restoreLearn(d.learn); await restoreTemplates(d.templates);
  for (const raw of d.inspections) { const r = clean(raw); if (!r) continue; const i = ALL.findIndex(x => x.id === r.id); if (i >= 0 && ALL[i].updated >= r.updated) continue; seen.set(r.id, viewOf(r)); addLog(r, "", "Restored from a backup"); await store(r); if (i >= 0) ALL[i] = r; else ALL.push(r); n++; } n += await restoreDrawings(d.drawings); seenDrawing.clear(); startHistory();
  return n;
}
async function buildReport(r) {
  const s = settings(), t = tpl(r), made = []; const kv = (k, v) => `<tr><th>${k}</th><td>${esc(v || "")}</td></tr>`;
  const fs = [...r.findings].sort((a, b) => SEVS.indexOf(a.sev) - SEVS.indexOf(b.sev) || b.created - a.created); let html = "";
  for (const f of fs) { let imgs = ""; for (const id of f.photos) { const p = await getPhoto(id); if (p) { const u = URL.createObjectURL(p.blob); made.push(u); imgs += `<img src="${u}" alt="">`; } }
    html += `<div class="pf ${f.sev}"><b>${esc(f.sev)} · ${esc(f.status)}</b><div>${esc(f.text || "(no description)")}</div><div>${esc([f.loc, f.owner && "Responsible: " + f.owner, f.due && "Due " + niceDate(f.due)].filter(Boolean).join(" · "))}</div>${imgs}</div>`; }
  const plans = await drawingReport(r, made);
  $("#print").innerHTML = `<div class="head">${companyLogo() ? `<img class="rlogo" src="${companyLogo()}" alt="">` : ""}<div>${esc(s.company)}</div><h1>${esc(/inspection$/i.test(t.name) ? t.name : t.name + " inspection")}</h1></div><h2>Details</h2><table>${kv("Site", r.site)}${kv("Area", r.area)}${kv("Date", [niceDate(r.date), niceTime(r.time)].filter(Boolean).join(", "))}${kv("Location", gpsText(r.gps))}${kv("Inspector", r.inspector)}${kv("Weather", r.weather)}${kv("Open findings", String(openOf(r).length))}</table>
    <h2>Findings (${fs.length})</h2>${html || "<div>No findings recorded.</div>"}${plans}${t.items.length ? `<h2>Checklist</h2><table>${t.items.map(([id, q]) => `<tr><td>${esc(q)}</td><td>${RESULTS[r.items[id]] || "Not checked"}</td></tr>`).join("")}</table>` : ""}${r.notes ? `<h2>Notes</h2><div style="white-space:pre-wrap">${esc(r.notes)}</div>` : ""}${r.done ? `<h2>Completion</h2><div>${esc(signedText(r.verified))}</div>` : "<h2>Completion</h2><div>In progress: not checked or confirmed complete.</div>"}<div class="sign">Signature: ______________________________ &nbsp; Date: ______________</div>`;
  await Promise.all([...document.querySelectorAll("#print img")].map(i => i.decode().catch(() => {}))); return made;
}
const ACTIONS = {
  go: a => go(a),
  filter(a) { const [k, v] = a.split(":"); filters[k] = v; route(true); },
  startNew: () => myTemplates().length ? go("new") : ACTIONS.create(""),
  async create(id) { const r = blankInspection(myTemplates().find(t => t.id === id)); ALL.push(r); await save(r); setActive(r); go("inspect/" + r.id); autoFill(r); },
  async addCheck() {
    const { r } = current(), box = $("#newCheck"), t = box.value.trim(); if (!r || r.done) return; if (!t) { box.focus(); return; } if (r.checks.some(c => same(c[1], t))) { toast("That item is already on the list"); return; } if (r.checks.length >= MAX_CHECKS) { toast("This list is full"); return; }
    r.checks.push([uid(), t]); await save(r); await learnTemplate(r); await route(true); const b = $("#newCheck"); if (b) b.focus({ preventScroll: true });
  },
  async editCheck(id) {
    const { r } = current(), c = r && !r.done && r.checks.find(x => x[0] === id); if (!c) return; const t = findTemplate(r.kind), x = t && t.items.find(i => i.id === id || same(i.t, c[1])), kept = x && x.by !== r.id;
    const v = await sheet(cut(c[1], 80), [["edit", "Edit wording", "edit"], ["here", kept ? "Remove from this inspection only" : "Remove", "delete", "tonal"], ...(kept ? [["both", "Remove here and from the template", "delete_forever", "tonal"]] : [])]); if (!v || !r.checks.includes(c)) return;
    if (v === "edit") { if (!await passForm("Edit check item", "", `<textarea name="t" class="dw-text" rows="3" maxlength="300" required aria-label="Check item">${esc(c[1])}</textarea>`, "Save", async f => { const n = f.t.value.replace(/\s+/g, " ").trim(); if (!n) return "Type the check item."; if (r.checks.some(o => o !== c && same(o[1], n))) return "That item is already on the list."; c[1] = n; return ""; })) return; }
    else { r.checks = r.checks.filter(o => o !== c); delete r.items[id]; r.findings = r.findings.filter(f => f.item !== id || f.edited || f.photos.length); if (x && (v === "both" || !kept)) { t.items = t.items.filter(i => i !== x); await savePrefs(); } }
    await save(r); await learnTemplate(r); route(true);
  },
  async delTemplate(id) { const t = myTemplates().find(x => x.id === id); if (!t || !await ask("Delete this template?", "Inspections already made from it keep their check items.", "Delete")) return; prefs.templates = myTemplates().filter(x => x !== t); await savePrefs(); route(true); },
  async answer(a) {
    const { r } = current(), [id, v] = a.split(":"); if (!r) return; if (r.items[id] === v) delete r.items[id]; else r.items[id] = v;
    const have = r.findings.find(f => f.item === id && f.status !== "Closed");
    if (r.items[id] === "fail" && !have) { r.findings.unshift(newFinding({ item: id, text: "Failed check: " + tpl(r).items.find(x => x[0] === id)[1], loc: r.area })); toast("Finding added"); }
    else if (r.items[id] !== "fail" && have && !have.edited) r.findings = r.findings.filter(f => f !== have);   // only removes one the user never touched
    await save(r); route(true);
  },
  async addFinding() { const r = photoTarget() || await pickSite(); if (!r) return; const f = newFinding({ loc: r.area }); r.findings.unshift(f); await save(r); go(`finding/${r.id}/${f.id}`); },
  async delFinding() { const { r, f } = current(); if (!await ask("Delete this finding?", "Its photos are deleted too. This can't be undone.", "Delete")) return; r.findings = r.findings.filter(x => x !== f); await save(r); await dropPhotos(f.photos); go("inspect/" + r.id); },
  async addPhoto() { const { r, f } = current(); const files = await chooseFile("image/*", true); if (!files.length) return; const ids = await addPhotos(r, f, files); await route(true); if (spotOn()) checkPhotos(r, f, ids); },
  async delPhoto(id) { const { r, f } = current(); if (!await ask("Delete this photo?", "This can't be undone.", "Delete")) return; f.photos = f.photos.filter(p => p !== id); await save(r); await dropPhotos([id]); route(true); },
  async delInspection(id) { const r = ALL.find(x => x.id === id); if (!r || !await ask("Delete this inspection?", isShared(r) ? "It is deleted from this device. It stays in the shared space for your coworker." : "Its findings and photos are deleted too. This can't be undone.", "Delete")) return; await run("inspections", "readwrite", s => s.delete(r.id)); await dropPhotos(r.findings.flatMap(f => f.photos)); ALL = ALL.filter(x => x !== r); go(r.done ? "completed" : "home"); },
  async report(id) { const r = ALL.find(x => x.id === id); if (!r) return; await flush(); if (inspectionDrawings(r).some(markCount)) toast("Making the report..."); const made = await buildReport(r), old = document.title; document.title = `${title(r)} ${tpl(r).name} ${r.date}`.replace(/[\\/:*?"<>|]/g, " "); if (APK) APK.print(document.title); else print(); document.title = old; setTimeout(() => made.forEach(URL.revokeObjectURL), 60000); },
  async addLogo() { const [f] = await chooseFile("image/*", false); if (!f) return; let d; try { d = await readLogo(f); } catch (e) { logError(e); toast("That logo couldn't be opened. Try a PNG or JPG."); return; } prefs.logo = d; await savePrefs(); route(true); toast("Logo saved"); },
  async removeLogo() { if (!await ask("Remove your logo?", "Reports will be made without it.", "Remove")) return; prefs.logo = ""; await savePrefs(); route(true); },
  async backup() { await flush(); if (!hasPass) { download(`n-spec-backup-${today()}.json`, new Blob([await makeBackup()], { type: "application/json" })); toast("Backup saved to your downloads. It is not encrypted."); return; } download(`n-spec-backup-${today()}.nspec`, await sealBackup(await makeBackup())); toast("Encrypted backup saved to your downloads"); },
  async restore() { const [f] = await chooseFile(".nspec,.json,application/json,application/octet-stream", false); if (!f) return; try { const t = await openBackup(f, askBackupPass); if (t === null) return; toast(`${await restore(t)} item(s) restored`); route(); } catch (e) { logError(e); toast("That file isn't an N-Spec backup"); } },
  wipe: () => eraseAll(),
  lock: () => lockNow(),
  async theme(id) { setTheme(id); await route(true); placeWheel(); const b = document.querySelector(`.theme[data-arg="${id}"]`); if (b) b.focus({ preventScroll: true }); },
  async themePart(k) { part = k === "acc" ? "acc" : "main"; await route(true); placeWheel(); },
  async themeReset() { theme.own = structuredClone(OWN); setTheme("bw"); await route(true); placeWheel(); },
  async passOn() { if (await passOn()) { toast("Password is on"); route(true); } },
  async passOff() { if (await passOff()) { toast("Password is off"); route(true); } },
  async changePass() { if (await changePass()) toast("Password changed"); }
};
document.addEventListener("click", async e => { const b = e.target.closest("[data-act]"); if (!b) return; try { await flush(); await ACTIONS[b.dataset.act](b.dataset.arg); } catch (x) { logError(x); toast("Something went wrong. It's logged under More."); } });

// typing saves itself
let dirty = null, saveTimer, prefTimer;
async function flush() { clearTimeout(saveTimer); const r = dirty; dirty = null; if (r) await save(r); }
document.addEventListener("input", e => {
  const k = e.target.dataset && e.target.dataset.field; if (!k) return; const v = e.target.value;
  if (k.startsWith("set.")) { prefs.settings = { ...settings(), [k.slice(4)]: v }; clearTimeout(prefTimer); prefTimer = setTimeout(savePrefs, 300); return; }
  const { r, f } = current(); if (!r || (r.done && k !== "status")) return; if (f) { f[k] = v; f.edited = true; } else r[k] = v;
  dirty = r; clearTimeout(saveTimer); saveTimer = setTimeout(flush, 400);
});
addEventListener("pagehide", flush); document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });
addEventListener("hashchange", () => route());

const ready = (async () => {
  if (document.readyState === "loading") await new Promise(ok => document.addEventListener("DOMContentLoaded", ok, { once: true }));   // conditions.js and camera.js load after this file
  try { errors = JSON.parse(localStorage.getItem("si.errors")) || []; } catch { errors = []; }
  try { db = await openDb(); await unlock(); ALL = (await run("inspections", "readonly", s => s.getAll())).map(upgrade); DRAWINGS = await run("drawings", "readonly", s => s.getAll()); startHistory(); await startSharing(); }
  catch (e) { logError(e); $("#main").innerHTML = empty("Storage is blocked", "This browser won't let the app save. Leave private browsing, then reload."); return; }
  await route(); if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if (!APK && "serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(logError);
  offerOldData().catch(logError);
})();
