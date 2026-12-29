"use strict";
// The current site, checking and completing an inspection, and the Completed folder.

// ---------- current site: chosen once, used for every photo until that inspection is completed ----------
const activeInspection = () => { let id = ""; try { id = localStorage.getItem("si.active"); } catch { /* storage blocked */ } return ALL.find(r => r.id === id && !r.done) || null; };
const setActive = r => { try { if (r) localStorage.setItem("si.active", r.id); else localStorage.removeItem("si.active"); } catch { /* storage blocked: the app asks each time */ } };
const photoTarget = () => { const { r } = current(); return r && !r.done ? r : activeInspection(); };   // an open inspection on screen wins

function newSite() {   // returns a new inspection, or null
  return new Promise(done => {
    const names = [...new Set(ALL.map(r => r.site).filter(Boolean))], d = document.createElement("div"); d.className = "dialog-bg";
    d.innerHTML = `<form class="dialog" role="dialog" aria-modal="true" aria-label="New site"><h2>New site</h2><div style="display:flex;flex-direction:column;gap:14px;padding-top:8px"><label class="tf"><input name="site" list="siteNames" placeholder=" " maxlength="200" autocomplete="off" required><span class="lab">Site or project</span></label><datalist id="siteNames">${names.map(n => `<option value="${esc(n)}">`).join("")}</datalist>
      <label class="tf"><input name="kind" list="siteKinds" placeholder=" " maxlength="200" autocomplete="off"><span class="lab">Inspection type (optional)</span></label>${kindList("siteKinds")}</div><div class="actions"><button type="button" class="btn text">Cancel</button><button type="submit" class="btn filled">Use this site</button></div></form>`;
    const f = $("form", d), end = v => { d.remove(); done(v); }; $("[type=button]", f).onclick = () => end(null); d.onkeydown = e => { if (e.key === "Escape") end(null); };
    f.addEventListener("submit", async e => { e.preventDefault(); const site = f.elements.site.value.trim(); if (!site) return; const kind = f.elements.kind.value.trim(), r = blankInspection(findTemplate(kind)); r.kind ||= kind; r.site = site; ALL.push(r); await save(r); await learnTemplate(r); end(r); autoFill(r); });
    document.body.append(d); f.elements.site.focus();
  });
}
async function pickSite() {
  const open = ALL.filter(r => !r.done).sort((a, b) => b.updated - a.updated).slice(0, 8); let r = null;
  const v = open.length ? await sheet("Which site is this for?", [...open.map(x => [x.id, `${title(x)} · ${tpl(x).name}`, tpl(x).icon]), ["new", "New site", "add", "charged"]]) : "new";
  if (v) r = v === "new" ? await newSite() : ALL.find(x => x.id === v) || null;
  if (r) setActive(r); return r;
}

// ---------- the app's own check: [passed, required, what, where to fix it] ----------
async function checkInspection(r) {
  const t = tpl(r), left = t.items.length - answered(r), here = "inspect/" + r.id, out = [];
  linkDrawings(); await fillDrawings(inspectionDrawings(r), false); if (unlinkedFor(r).length) out.push([false, false, "A drawing for this site isn't in any report yet", here]);
  if (inspectionDrawings(r).length) out.push([inspectionDrawings(r).every(d => ["number", "set", "rev", "engineer"].every(k => (d[k] || "").trim())), false, "Drawing number, set, revision and engineer are filled in", here]);
  out.push([!!r.site.trim(), true, "Site is named", here], [!!okDate(r.date), true, "Date is set", here], [!!r.inspector.trim(), true, "Inspector is named", here]);
  out.push([!!r.time, false, "Start time is recorded", here], [!!r.gps, false, "Location is recorded", here], [!!r.weather.trim(), false, "Weather is recorded", here], [!!r.kind.trim(), false, "Inspection type is named", here]);
  if (t.items.length) out.push([!left, true, left ? `Checklist: ${left} of ${t.items.length} not answered` : `All ${t.items.length} checks answered`, here]);
  const fails = t.items.filter(([id]) => r.items[id] === "fail" && !r.findings.some(f => f.item === id)); if (fails.length) out.push([false, true, `${fails.length} failed check(s) have no finding`, here]);
  let bad = 0, count = 0;
  for (const f of r.findings) { const to = `finding/${r.id}/${f.id}`; if (!f.text.trim()) out.push([false, true, "A finding has no description", to]); if (f.sev === "MAJOR" && !f.photos.length) out.push([false, false, "A major finding has no photo", to]);
    for (const id of f.photos) { count++; try { const p = await getPhoto(id); (await createImageBitmap(p.blob)).close(); } catch { bad++; out.push([false, true, "A photo is missing or damaged", to]); } } }
  if (!r.findings.length && !t.items.length) out.push([false, true, "Nothing recorded: no findings or checklist", here]);
  if (count && !bad) out.push([true, true, `All ${count} photo(s) are saved and open correctly`, here]);
  return out;
}
const checkRows = list => list.map(([ok, must, text, to]) => `<div class="ck">${ic(ok ? "check_circle" : must ? "cancel" : "warning", ok ? "good" : must ? "bad" : "warnc")}<span class="grow">${esc(text)}</span>${ok ? "" : `<button class="btn text" data-act="go" data-arg="${esc(to)}">Fix</button>`}</div>`).join("");
async function drawChecks(r) {
  const list = await checkInspection(r), box = $("#checks"); if (!box || current().r !== r) return; const must = list.filter(c => !c[0] && c[1]).length, warn = list.filter(c => !c[0] && !c[1]).length;
  box.innerHTML = checkRows(list) + `<div class="sb" id="checkSum">${must ? `${must} item(s) must be fixed first` : warn ? `Ready. ${warn} optional item(s) missing.` : "Everything checks out"}</div>`; $("#signBtn").disabled = must > 0;
}
const signedText = v => v ? `App check passed. Confirmed complete by ${v.by} on ${new Date(v.at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}.${v.missing.length ? " Not recorded or flagged: " + v.missing.join("; ") + "." : ""}` : "Marked done before completion checks were added.";
const cleanVerified = v => v && Number.isFinite(v.at) && Math.abs(v.at) < 8e15 && str(v.by) ? { at: v.at, by: str(v.by), missing: (Array.isArray(v.missing) ? v.missing : []).slice(0, 50).map(x => str(x)).filter(Boolean) } : null;

function reviewHtml(r) {   // a completed inspection: read only until it is reopened
  const line = (k, v) => v ? `<div class="kv"><span class="muted">${k}</span><span>${esc(v)}</span></div>` : "", t = tpl(r);
  return `<div class="panel">${ic("verified", "good")} <b>Completed</b><div class="f13">${esc(signedText(r.verified))}</div></div>
    <div class="btns">${btn("Reopen and edit", "reopen", r.id, "charged", "edit")}${btn("PDF report", "report", r.id, "tonal", "picture_as_pdf")}${btn("Delete", "delInspection", r.id, "text warn", "delete")}</div>
    <div class="panel">${line("Site", r.site)}${line("Area", r.area)}${line("Date", [niceDate(r.date), niceTime(r.time)].filter(Boolean).join(", "))}${line("Inspector", r.inspector)}${line("Location", gpsText(r.gps))}${line("Weather", r.weather)}${line("Notes", r.notes)}</div>
    ${label("Findings")}${findingRows(r.findings.map(f => ({ f, r })), false) || empty("No findings", "None were recorded.")}${inspectionDrawings(r).length ? label("Drawings") + drawingRows(r) : ""}
    ${t.items.length ? `${label("Checklist")}<div class="panel">${t.items.map(([id, q]) => line(esc(q), RESULTS[r.items[id]] || "Not checked")).join("")}</div>` : ""}${historyHtml(r)}`;
}
SCREENS.verify = () => {
  const { r } = current(); if (!r) return SCREENS.inspect(); if (r.done) return [tpl(r).name, reviewHtml(r), "completed"]; setTimeout(() => drawChecks(r).catch(logError));
  return ["Check and complete", `<div class="panel"><div class="f18 sb">${esc(title(r))}</div><div class="muted">${esc(tpl(r).name)} · ${niceDate(r.date)}</div></div>${label("1. The app checks it")}<div class="panel" id="checks" role="status">Checking...</div>
    ${label("2. You confirm it")}<div class="panel"><div>Look through your findings and photos first. The app can tell that something was filled in, not that it's right.</div><label class="ck"><input type="checkbox" id="signOk"><span>I reviewed this inspection and it is complete.</span></label><label class="tf" style="margin-top:8px"><input id="signBy" value="${esc(r.inspector || settings().inspector)}" placeholder=" " maxlength="200"><span class="lab">Your name</span></label></div>
    <div class="btns"><button class="btn charged grow" id="signBtn" data-act="complete" disabled>${ic("verified", "s20")}Complete inspection</button></div>`, "inspect/" + r.id];
};
SCREENS.completed = () => {
  const list = ALL.filter(r => r.done), sites = [...new Set([...list].sort(byNew).map(title))];
  return ["Completed", sites.map(s => label(s) + list.filter(r => title(r) === s).sort(byNew).map(r => `<div class="folder">${row(tpl(r).name, `${niceDate(r.date)} · ${r.findings.length} finding(s), ${openOf(r).length} open${r.verified ? " · confirmed by " + r.verified.by : ""}`, tpl(r).icon, "go", "inspect/" + r.id)}<div class="btns">${btn("Reopen and edit", "reopen", r.id, "text", "edit")}${btn("PDF", "report", r.id, "text", "picture_as_pdf")}${btn("Delete", "delInspection", r.id, "text warn", "delete")}</div></div>`).join("")).join("") || empty("No completed inspections", "Finished inspections are kept here."), "home"];
};
Object.assign(ACTIONS, {
  async complete() {
    const { r } = current(), by = $("#signBy").value.trim(); if (!r || r.done) return; if (!$("#signOk").checked) { toast("Tick the box to confirm you reviewed it"); return; } if (!by) { toast("Enter your name"); return; }
    const list = await checkInspection(r); if (list.some(c => !c[0] && c[1])) { await drawChecks(r); toast("Fix the items marked in red first"); return; }
    r.done = true; r.updated = Date.now(); r.verified = { at: Date.now(), by, missing: list.filter(c => !c[0]).map(c => c[2]) }; const log = [...r.log], view = seen.get(r.id); logChanges(r);
    try { await store(r); const back = await run("inspections", "readonly", s => s.get(r.id)); if (JSON.stringify(back) !== JSON.stringify(r)) throw new Error("The saved inspection doesn't match"); }   // read back to prove it was saved
    catch (e) { r.done = false; r.verified = null; r.log = log; seen.set(r.id, view); logError(e); toast("Not completed: it couldn't be saved"); return; }
    if (!activeInspection()) setActive(null); go("completed"); toast("Inspection completed");
  },
  async reopen(id) {
    const r = ALL.find(x => x.id === id); if (!r || !await ask("Reopen this inspection?", "You can edit it again. It has to be checked and confirmed again when you finish.", "Reopen")) return;
    r.done = false; r.verified = null; await save(r); if (!activeInspection()) setActive(r); go("inspect/" + r.id);
  }
});
