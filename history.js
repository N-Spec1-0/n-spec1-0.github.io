"use strict";
// Change history: who changed what in an inspection, when, and the value before and after. Kept inside the inspection (r.log), so it is encrypted and backed up with it.
// The name is the one entered when N-Spec was unlocked. It is not proof of identity.
const MAX_LOG = 1000, MERGE = 10 * 60e3, seen = new Map(), seenDrawing = new Map(), cut = (s, n = 300) => { s = String(s ?? ""); return s.length > n ? s.slice(0, n - 3) + "..." : s; };
const whoNow = () => settings().inspector || "No name set", fName = f => `Finding "${cut(f.text.trim() || "no description", 60)}"`;
function viewOf(r) {   // key: [label, value]
  const o = new Map([["kind", ["Inspection type", r.kind]], ["site", ["Site", r.site]], ["area", ["Area", r.area]], ["date", ["Date", r.date]], ["time", ["Start time", niceTime(r.time)]], ["inspector", ["Inspector", r.inspector]], ["weather", ["Weather", r.weather]], ["gps", ["Location", gpsText(r.gps)]], ["notes", ["Notes", r.notes]], ["done", ["Status", r.done ? "Completed" : "In progress"]]]);
  for (const [id, q] of r.checks) o.set("c/" + id, ["Check item", q]).set("check/" + id, ["Check: " + q, RESULTS[r.items[id]] || "Not answered"]);
  for (const f of r.findings) { const n = fName(f); o.set(`f/${f.id}`, [n, f.text]); for (const [k, l] of [["sev", "severity"], ["status", "status"], ["loc", "location"], ["owner", "responsible"], ["due", "due date"]]) o.set(`f/${f.id}/${k}`, [`${n} ${l}`, f[k]]); o.set(`f/${f.id}/photos`, [n, f.photos.join()]); }
  return o;
}
function addLog(r, key, what, from = "", to = "", who = whoNow()) {   // typing in one field within 10 minutes is one entry
  const now = Date.now(), i = key ? r.log.findLastIndex(e => e.key === key && e.who === who && now - e.at < MERGE) : -1;
  if (i >= 0) { const e = r.log[i]; r.log.splice(i, 1); from = e.from; if (from === cut(to) && (from || to)) return; }
  r.log.push({ at: now, who: cut(who, 80), key, what: cut(what, 200), from: cut(from), to: cut(to) }); if (r.log.length > MAX_LOG) r.log.splice(0, r.log.length - MAX_LOG);
}
function logChanges(r) {
  r.log ||= []; const old = seen.get(r.id), now = viewOf(r); seen.set(r.id, now); if (!old) { addLog(r, "", "Inspection created", "", tpl(r).name); return; }
  for (const [k, [l, v]] of now) { const was = old.get(k), own = k.split("/"); if (was && was[1] === v || !was && own[0] === "check" && !r.items[own[1]]) continue;
    if (own[0] === "f") { if (!old.has(`f/${own[1]}`)) { if (!own[2]) addLog(r, "", "Finding added", "", v); continue; }
      if (own[2] === "photos") { const a = was[1].split(",").filter(Boolean), b = v.split(",").filter(Boolean), more = b.filter(x => !a.includes(x)).length, less = a.filter(x => !b.includes(x)).length; if (more) addLog(r, "", `${l}: ${plural(more, "photo")} added`); if (less) addLog(r, "", `${l}: ${plural(less, "photo")} deleted`); continue; } }
    addLog(r, k === "done" ? "" : k, l, was ? was[1] : "", v, (k === "weather" && v && v === r.wxAuto) || (k === "site" && v && v === r.siteAuto) ? "Automatic" : undefined); }
  for (const [k, [, v]] of old) if (/^f\/[^/]+$/.test(k) && !now.has(k)) addLog(r, "", "Finding deleted", v); else if (/^c\//.test(k) && !now.has(k)) addLog(r, "", "Check item removed", v);
}
const viewDrawing = d => { const own = inspectionOf(d); return { insp: own ? own.id : "", name: dTitle(d), refs: { "title": d.name, "number": d.number, "set": d.set || "", "revision": d.rev, "engineer": d.engineer || "" }, n: markCount(d), marks: JSON.stringify(d.marks) }; };
async function logDrawing(d, gone) {   // goes in the history of the inspection the drawing belongs to
  const old = seenDrawing.get(d.id), now = viewDrawing(d), by = id => ALL.find(r => r.id === id), hit = new Set(), add = (id, ...a) => { const r = by(id); if (r) { r.log ||= []; addLog(r, ...a); hit.add(r); } }, name = `Drawing ${cut(now.name, 80)}`; if (gone) seenDrawing.delete(d.id); else seenDrawing.set(d.id, now);
  if (gone) add(now.insp, "", `${name} deleted`); else if (!old || old.insp !== now.insp) { if (old) add(old.insp, "", `${name} taken out of this report`); add(now.insp, "", `${name} added to this report`); }
  else { for (const [k, v] of Object.entries(now.refs)) if (old.refs[k] !== v) add(now.insp, `d/${d.id}/${k}`, `Drawing ${k}`, old.refs[k], v, v && v === (d.auto || {})[{ title: "name", revision: "rev" }[k] || k] ? "Automatic" : undefined); if (old.marks !== now.marks) add(now.insp, `d/${d.id}/marks`, `${name} redlines`, plural(old.n, "redline"), plural(now.n, "redline") + (old.n === now.n ? " (edited)" : "")); }
  for (const r of hit) { r.updated = Date.now(); await store(r); }
}
const startHistory = () => { for (const r of ALL) if (!seen.has(r.id)) { r.log ||= []; seen.set(r.id, viewOf(r)); } for (const d of DRAWINGS) if (!seenDrawing.has(d.id)) seenDrawing.set(d.id, viewDrawing(d)); };
const cleanLog = l => (Array.isArray(l) ? l : []).filter(e => e && Number.isFinite(e.at) && Math.abs(e.at) < 8e15 && str(e.what)).slice(-MAX_LOG).map(e => ({ at: e.at, who: str(e.who, 80), key: str(e.key), what: str(e.what), from: str(e.from, 300), to: str(e.to, 300) }));
const historyHtml = r => { const l = [...(r.log || [])].sort((a, b) => b.at - a.at), q = s => s ? `"${esc(s)}"` : "blank";
  return `${label("Change history")}<div class="panel"><details class="std hist"><summary>${plural(l.length, "change")}</summary><ul>${l.map(e => `<li><b>${esc(e.what)}</b>${e.from || e.to ? `: ${e.from ? q(e.from) + " to " : ""}${q(e.to)}` : ""}<br><span class="muted f12">${esc(e.who)} · ${esc(new Date(e.at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }))}</span></li>`).join("")}</ul></details></div>`; };
