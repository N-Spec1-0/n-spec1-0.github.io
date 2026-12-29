"use strict";
// Before 0.16.0 an inspection had one of these fixed types. They are no longer offered: this list only lets older inspections, backups and shared copies keep their checklists.
// Ids are saved inside inspections, so never reuse or renumber them.
const OLD_TYPES = {
  modules: { name: "PV modules", icon: "solar_power", items: [
    ["m1", "Glass is free of cracks, chips and burn marks"], ["m2", "Frames are straight, with no visible damage"], ["m3", "Clamps are the specified type and in the specified position"],
    ["m4", "Clamp torque was checked and marked"], ["m5", "Backsheets and junction boxes are undamaged"], ["m6", "Module labels match the approved model"], ["m7", "No unexpected shading or heavy soiling"]] },
  racking: { name: "Racking and trackers", icon: "view_quilt", items: [
    ["r1", "Piles are plumb, undamaged and at the specified height"], ["r2", "Structural bolts are installed, torqued and marked"], ["r3", "Cut or damaged galvanizing has been repaired"],
    ["r4", "Tracker rows rotate through full range without binding"], ["r5", "Tracker motors, dampers and bearings are secure"], ["r6", "Rows line up within project tolerance"], ["r7", "Tracker stow function was demonstrated"]] },
  dc: { name: "DC wiring and combiners", icon: "cable", items: [
    ["d1", "Connectors are the same make, fully mated and off the ground"], ["d2", "Wires are supported and clear of sharp edges and moving parts"], ["d3", "Wire insulation is undamaged"],
    ["d4", "Strings are labeled to match the drawings"], ["d5", "Polarity and open-circuit voltage tests are recorded"], ["d6", "Insulation resistance tests are recorded"],
    ["d7", "Combiner boxes are sealed, clean and dry inside"], ["d8", "Fuse ratings match the drawings"], ["d9", "Combiner terminations are torqued and marked"]] },
  inverters: { name: "Inverters", icon: "electrical_services", items: [
    ["i1", "Nameplate matches the drawings"], ["i2", "Pad, anchors and enclosure are undamaged"], ["i3", "Terminations are torqued and marked"], ["i4", "Conduit openings are sealed"],
    ["i5", "Cooling intakes and filters are clear"], ["i6", "Warning and disconnect labels are in place"], ["i7", "No active faults or alarms"], ["i8", "Communication to SCADA is confirmed"]] },
  mv: { name: "Transformers and MV", icon: "bolt", items: [
    ["v1", "No oil leaks; level, pressure and temperature are normal"], ["v2", "Nameplate, tap setting and phasing match the drawings"], ["v3", "Bushings, elbows and arresters are clean and seated"],
    ["v4", "Cable terminations and shield grounds are complete"], ["v5", "Required test reports are on file"], ["v6", "Doors lock and warning signs are in place"], ["v7", "Pad and oil containment are in good condition"]] },
  grounding: { name: "Grounding and bonding", icon: "power", items: [
    ["g1", "Equipment grounding conductors are installed and undamaged"], ["g2", "Module frames and racking are bonded as designed"], ["g3", "Ground connections are tight, clean and accessible or documented"],
    ["g4", "Fence and gates are bonded where required"], ["g5", "Continuity or ground resistance tests are recorded"]] },
  substation: { name: "Substation walkdown", icon: "domain", items: [
    ["s1", "Breakers and switches are labeled and in the expected position"], ["s2", "Relay panels show no unexplained targets or alarms"], ["s3", "Gas and oil levels are in the normal range"],
    ["s4", "Control house is clean, secure and climate controlled"], ["s5", "Battery system and charger are normal"], ["s6", "Control wiring is landed, labeled and matches the drawings"],
    ["s7", "Bus, insulators and connections have no visible damage"], ["s8", "Yard fence, gates, signs and rock are in good condition"]] },
  site: { name: "Site and drainage", icon: "landscape", items: [
    ["t1", "Access roads are passable"], ["t2", "Perimeter fence, gates and signs are in good condition"], ["t3", "No erosion around piles, pads or roads"], ["t4", "Drainage paths and erosion controls are working"],
    ["t5", "Vegetation is clear of modules and equipment"], ["t6", "Trenches are backfilled, compacted and marked"], ["t7", "Trash and leftover material are removed"]] },
  punch: { name: "Punch list walk", icon: "checklist", items: [] }
};

// ---------- an inspection's own type (r.kind) and check items (r.checks: [id, text]) ----------
const OLD_IDS = new Set(Object.values(OLD_TYPES).flatMap(t => t.items.map(x => x[0]))), same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
function upgrade(r) { if (r.type !== "own") { const t = OLD_TYPES[r.type] || OLD_TYPES.punch; r.kind ??= t.name; r.checks ??= t.items.map(x => [...x]); r.type = "own"; } return r; }
const tpl = r => ({ name: r.kind.trim() || "Inspection", icon: "assignment", items: r.checks });
const MAX_CHECKS = 300, cleanChecks = a => { const ids = new Set(); return (Array.isArray(a) ? a : []).filter(c => Array.isArray(c) && typeof c[0] === "string" && (OLD_IDS.has(c[0]) || okId(c[0])) && str(c[1], 300).trim() && !ids.has(c[0]) && ids.add(c[0])).slice(0, MAX_CHECKS).map(c => [c[0], str(c[1], 300).trim()]); };

// ---------- templates: made by themselves from the types and items people enter. Kept in prefs.templates: { id, name, src: inspection that started it, items: [{ id, t, by: inspection that added it }] } ----------
const myTemplates = () => prefs.templates ||= [], findTemplate = name => name.trim() ? myTemplates().find(t => same(t.name, name)) : null;
const cleanTemplate = t => t && okId(t.id) && str(t.name).trim() ? { id: t.id, name: str(t.name).trim(), src: okId(t.src) ? t.src : "", items: cleanChecks((Array.isArray(t.items) ? t.items : []).map(x => x && [x.id, x.t])).map(([id, text]) => ({ id, t: text, by: str((t.items.find(x => x && x.id === id) || {}).by, 64) })) } : null;
const fromTemplate = t => t.items.map(x => [x.id, x.t]);
async function learnTemplate(r) {   // called when a type is named or its items change
  const name = r.kind.trim(); if (!name || r.checks.length && r.checks.every(([id, t]) => OLD_IDS.has(id) && Object.values(OLD_TYPES).some(o => o.name === name && o.items.some(x => x[0] === id && x[1] === t)))) return;   // an untouched old type doesn't come back as a template
  let t = findTemplate(name); const mine = myTemplates().find(x => x.src === r.id), before = JSON.stringify(prefs.templates);
  if (mine && mine !== t && !ALL.some(x => x !== r && same(x.kind, mine.name))) { if (t) prefs.templates = myTemplates().filter(x => x !== mine); else { mine.name = name; t = mine; } }   // still being named: rename it instead of leaving half a word behind
  if (!t) { if (mine) mine.src = ""; t = { id: uid(), name, src: r.id, items: [] }; myTemplates().push(t); } else if (!r.checks.length && t.items.length) { r.checks = fromTemplate(t); await save(r); }
  for (const [id, text] of r.checks) { const x = t.items.find(i => i.id === id) || t.items.find(i => same(i.t, text)); if (!x) { if (t.items.length < MAX_CHECKS) t.items.push({ id, t: text, by: r.id }); } else if (x.id === id) x.t = text; }
  if (JSON.stringify(prefs.templates) !== before) await savePrefs();
}
async function restoreTemplates(list) { for (const raw of Array.isArray(list) ? list.slice(0, 500) : []) { const t = cleanTemplate(raw); if (!t) continue; const have = findTemplate(t.name); if (!have) myTemplates().push(myTemplates().some(x => x.id === t.id) ? { ...t, id: uid() } : t); else for (const x of t.items) if (!have.items.some(i => i.id === x.id || same(i.t, x.t))) have.items.push(x); } if (prefs.templates) await savePrefs(); }
let named = null; const learnNamed = async () => { const r = named; named = null; if (r && ALL.includes(r)) { const n = r.checks.length; await learnTemplate(r); if (r.checks.length !== n && current().r === r) route(true); } };
document.addEventListener("input", e => { if (e.target.dataset && e.target.dataset.field === "kind") named = current().r; }); document.addEventListener("change", e => { if (e.target.dataset && e.target.dataset.field === "kind") learnNamed().catch(logError); });

// ---------- screens ----------
const kindList = id => `<datalist id="${id}">${(prefs.templates || []).map(t => `<option value="${esc(t.name)}">`).join("")}</datalist>`;
const kindField = r => `<label class="tf"><input data-field="kind" type="text" value="${esc(r.kind)}" list="kinds" placeholder=" " maxlength="200" autocomplete="off"><span class="lab">Inspection type</span></label>${kindList("kinds")}`;
const newHtml = () => row("Blank inspection", "Name the type and add your own check items", "add", "create", "") + (myTemplates().length ? label("Your templates") + [...myTemplates()].sort((a, b) => a.name.localeCompare(b.name)).map(t => `<div class="folder">${row(t.name, t.items.length ? `${t.items.length} check item${t.items.length === 1 ? "" : "s"}` : "No check items yet", "assignment", "create", t.id)}<div class="btns">${btn("Delete template", "delTemplate", t.id, "text warn", "delete")}</div></div>`).join("") : "") + `<div class="muted f13">Each type you name is kept here as a template, with the check items you add to it.</div>`;
const checklistHtml = r => `${label(r.checks.length ? `Checklist: ${answered(r)} of ${r.checks.length} answered` : "Checklist")}<div class="panel">${r.checks.length ? `<div class="bar"><i style="width:${Math.round(100 * answered(r) / r.checks.length)}%"></i></div>` : ""}${r.checks.map(([id, q]) => `<div class="item"><div class="qrow"><div class="q">${esc(q)}</div><button class="icon-btn" data-act="editCheck" data-arg="${esc(id)}" title="Edit or remove" aria-label="Edit or remove: ${esc(q)}">${ic("more_vert", "s20")}</button></div><div class="res" role="group" aria-label="${esc(q)}">${Object.entries(RESULTS).map(([k, l]) => `<button class="${k}${r.items[id] === k ? " on" : ""}" aria-pressed="${r.items[id] === k}" data-act="answer" data-arg="${id}:${k}">${l}</button>`).join("")}</div></div>`).join("")}
  <div class="addrow"><label class="tf"><input id="newCheck" type="text" placeholder=" " maxlength="300" autocomplete="off" enterkeyhint="done"><span class="lab">New check item</span></label>${btn("Add", "addCheck", "", "charged", "add")}</div></div>`;
