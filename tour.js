"use strict";
// First-time tips: a small bubble points at each feature the first time it comes on screen. Nothing is blocked while one shows, and using the feature counts as having seen its tip.
// What was seen is kept in prefs.tips (encrypted with the rest). [id, what to point at, title, text]
const TIPS = {
  home: [
    ["start", "#main [data-act=startNew]", "Welcome to N-Spec", "Start here with a new inspection. Tips like this one point things out as you go."],
    ["plus", ".center-btn", "Add from anywhere", "Take a photo, add a finding, upload a drawing or start an inspection from any screen."],
    ["drawings", "#main [data-arg=drawings]", "Drawings", "Upload a PDF, JPG or PNG, then mark it up with redlines."],
    ["done", "#main [data-arg=completed]", "Finished work", "Inspections move into this folder when you complete them."],
    ["row", '#main .listrow[data-arg^="inspect/"]', "Your inspections", "Tap one to carry on. Swipe it left to delete it; N-Spec asks first."],
    ["nav", '.nav-item[href="#more"]', "Make it yours", "Add your name, company logo and theme under More. Backups are there too."]
  ],
  new: [["type", "#main [data-act=create]", "Start blank or from a template", "Every type you name is kept here as a template, with the check items you added to it."]],
  inspect: [
    ["site", "#main [data-field=site]", "Name the site", "What you type saves by itself, so there is no Save button."],
    ["weather", "#main [data-act=refill]", "Weather and location", "These fill in by themselves if you allow location. Tap Update to try again."],
    ["answer", "#main .res", "Pass, Fail or N/A", "Fail adds a finding for you. Tap the same answer again to clear it."],
    ["camera", "#main [data-act=camera]", "Photograph a problem", "Take a photo, circle the problem and describe it. It is saved as a finding."],
    ["plan", "#main [data-act=addDrawing]", "Add a drawing", "Its redlines go in this inspection's report."],
    ["verify", '#main [data-arg^="verify/"]', "When you finish", "N-Spec looks for anything missing, then you confirm it is complete."],
    ["history", "#main .hist summary", "Change history", "Shows what changed, when, and who changed it."],
    ["reopen", "#main [data-act=reopen]", "Completed and locked", "Reopen the inspection if you need to edit it."]
  ],
  finding: [
    ["sev", "#main [data-field=sev]", "How serious is it?", "Major findings come first in lists and reports."],
    ["status", "#main [data-field=status]", "Open or closed", "Set this to Closed once the problem is fixed."],
    ["photos", "#main [data-act=addPhoto]", "More photos", "Add pictures already on this device. N-Spec checks each one and marks the problems it is sure about."],
    ["shot", "#main .shot", "Edit the markup", "Tap a photo to change its circle or text."]
  ],
  verify: [
    ["checks", "#checks", "The app's check", "Tap Fix beside an item to go straight to it."],
    ["sign", "#signOk", "Your confirmation", "Review the inspection, tick this box, then complete it."]
  ],
  findings: [["filter", "#main .chips", "Every finding, every site", "Filter by status or severity. Major findings are listed first."]],
  reports: [
    ["table", "#main [data-arg=table]", "Findings spreadsheet", "See every finding in one table. Sort it, search it, then export it to Excel, CSV or PDF."],
    ["pdf", "#main [data-act=report]", "PDF report", "Tap an inspection, then choose Save as PDF in the print window."]
  ],
  more: [
    ["theme", "#main .theme", "Pick a look", "Tap a theme to use it right away."],
    ["name", '#main [data-field="set.inspector"]', "Your name", "Fills in on new inspections and reports."],
    ["logo", "#main [data-act=addLogo]", "Company logo", "Shown on PDF reports and at the top of the app."],
    ["backup", "#main [data-act=backup]", "Save backups", "Your work is only in this browser. Clearing browser data deletes it, so save a backup often."],
    ["password", "#main [data-act=passOn]", "Optional password", "Locks N-Spec and encrypts your backups. A forgotten password can't be reset."]
  ],
  drawings: [["upload", "#main [data-act=addDrawing]", "Upload a drawing", "It stays on this device, and your original file is never changed."]],
  drawing: [
    ["open", '#main .btns [data-arg^="markup/"]', "Mark it up", "Opens the drawing with the redline tools."],
    ["title", "#main [data-field=number]", "Filled in for you", "N-Spec reads what it can from the title block. Check it and fix anything it missed."],
    ["report", "#main [data-field=insp]", "Put it in a report", "Choose which inspection's report gets this drawing's redlines."],
    ["save", "#main [data-act=drawingPdf]", "Share it", "Saves a PDF copy with your redlines on it."]
  ],
  menu: [["site", ".sheet .f18", "One site at a time", "Photos and findings you add here go to the current site until you change it or complete it."]],
  markup: [
    ["cloud", ".dw [data-tool=cloud]", "Pick a tool", "Draw a cloud around the problem, then type a note. The other shapes work the same way."],
    ["select", ".dw [data-tool=select]", "Move or change a redline", "With Select, tap a redline, then drag its middle to move it or a corner to resize it."],
    ["ink", ".dw .dw-ink", "Color and weight", "Pick these before you draw, or select a redline to change it."],
    ["undo", ".dw [data-d=undo]", "Undo", "Steps back through your changes. Everything saves by itself."],
    ["fit", ".dw [data-d=fit]", "Getting around", "Pinch or use the mouse wheel to zoom. This button fits the whole sheet again."],
    ["pdf", ".dw [data-d=pdf]", "Export", "Saves a PDF copy with your redlines on it."]
  ],
  photo: [
    ["size", ".mk .mk-size", "Circle the problem", "Drag the circle into place on the photo and set its size here. Tap the text box to type what is wrong, or hold and drag it to move it."],
    ["spot", ".mk .mk-ai", "N-Spec takes a first look", "It circles and labels the likely problem. Tap the right name if it is wrong. It learns from what you save, and it can miss things."],
    ["add", ".mk [data-m=add]", "More than one problem?", "Add another circle with its own text."],
    ["keep", ".mk [data-m=save]", "Save the photo", "The photo and its text go into a finding."]
  ]
};
const coach = document.createElement("div"), ring = document.createElement("div"); let tip = null, tipTimer, jump = "";
coach.className = "coach"; coach.setAttribute("role", "region"); coach.setAttribute("aria-label", "Tip"); coach.setAttribute("aria-live", "polite"); coach.hidden = ring.hidden = true; ring.className = "coach-ring";

const tipsOn = () => !!prefs.tips && !prefs.tips.off;
const typing = () => { const a = document.activeElement; return !!a && a.matches("textarea, select, input:not([type=checkbox]):not([type=range])"); };
function tipScreen() {   // which list of tips fits what is on top right now, or "" for none
  if ($(".dialog-bg")) return ""; if ($(".sheet-bg")) return $(".sheet [data-v=camera]") ? "menu" : ""; if ($(".mk")) return $(".mk.dw") ? "markup" : "photo";
  return $("#app").inert ? "" : SCREENS[parts()[0]] ? parts()[0] : "home";
}
const target = s => [...document.querySelectorAll(s)].find(e => e.getClientRects().length) || null;   // the side menu and bottom bar both hold the + button; only one shows
function inView(e) {
  const b = e.getBoundingClientRect(), v = e.closest("#main") ? $("#scroll").getBoundingClientRect() : { top: 0, bottom: innerHeight };
  return Math.min(b.bottom, v.bottom) - Math.max(b.top, v.top) >= Math.min(40, b.height * .8) && b.right > 0 && b.left < innerWidth;
}
function hideTip() { tip = null; coach.hidden = ring.hidden = true; }
const later = (ms = 250) => { clearTimeout(tipTimer); tipTimer = setTimeout(nextTip, ms); };
function nextTip() {   // shows the first new tip whose feature is in view. After Next it scrolls to one; otherwise it waits until the person gets there
  const name = tipsOn() && !document.hidden && !typing() ? tipScreen() : ""; if (!name) { jump = ""; hideTip(); return; }
  const all = (TIPS[name] || []).map(([id, sel, head, text]) => ({ key: `${name}.${id}`, sel, head, text, el: target(sel) })).filter(t => t.el && !t.el.disabled), left = all.filter(t => !prefs.tips.seen.includes(t.key));
  let t = tip && left.find(x => x.key === tip.key && inView(x.el)) || (jump === name ? left[0] : left.find(x => inView(x.el))); const scroll = jump === name; jump = ""; if (!t) { hideTip(); return; }
  if (scroll && !inView(t.el)) t.el.scrollIntoView({ block: "center" });
  const same = tip && tip.key === t.key && !coach.hidden; tip = t;
  if (!same) { coach.innerHTML = `<b>${esc(t.head)}</b><div>${esc(t.text)}</div><div class="coach-row"><span class="grow">${all.length > 1 ? `${all.indexOf(t) + 1} of ${all.length}` : ""}</span><button class="btn text" data-tip="off">Turn off tips</button><button class="btn filled" data-tip="next">${left.length > 1 ? "Next" : "Got it"}</button></div><i></i>`; }
  coach.hidden = ring.hidden = false; placeTip();
}
function placeTip() {   // under the feature if there is room, above it if not; beside it for the drawing tools
  if (!tip) return; if (!tip.el.isConnected || !inView(tip.el)) { hideTip(); later(); return; }
  const b = tip.el.getBoundingClientRect(), w = coach.offsetWidth, h = coach.offsetHeight, gap = 14, cx = b.left + b.width / 2, cy = b.top + b.height / 2, fit = (v, max) => Math.max(8, Math.min(v, max - 8));
  const side = tip.el.matches(".dw-tool") && b.right + gap + w <= innerWidth - 4, up = !side && (tip.el.closest(".sheet") ? b.top - gap - h >= 8 : b.bottom + gap + h > innerHeight - 8);
  const x = side ? b.right + gap : fit(cx - w / 2, innerWidth - w), y = side ? fit(cy - h / 2, innerHeight - h) : fit(up ? b.top - gap - h : b.bottom + gap, innerHeight - h);
  coach.dataset.at = side ? "side" : up ? "up" : "down"; coach.style.left = x + "px"; coach.style.top = y + "px"; coach.style.setProperty("--at", Math.max(18, Math.min(side ? cy - y : cx - x, (side ? h : w) - 18)) + "px");
  Object.assign(ring.style, { left: b.left - 4 + "px", top: b.top - 4 + "px", width: b.width + 8 + "px", height: b.height + 8 + "px" });
}
function sawTip() { if (tip && !prefs.tips.seen.includes(tip.key)) { prefs.tips.seen.push(tip.key); savePrefs(); } hideTip(); }
function setTips(off) { prefs.tips = { seen: [], off }; hideTip(); return savePrefs(); }

const tipsPanel = () => `<div class="panel"><button class="tip-switch" role="switch" aria-checked="${tipsOn()}" data-act="tips"><span class="grow"><b>Show tips</b><span class="muted f13">Points out each feature the first time you reach it. Turning this on starts the tips over.</span></span><i aria-hidden="true"></i></button></div>`;
Object.assign(ACTIONS, {
  async tips() { const on = tipsOn(); await setTips(on); await route(true); $("[data-act=tips]").focus({ preventScroll: true }); toast(on ? "Tips are off" : "Tips are on"); }
});

coach.addEventListener("click", async e => {
  const b = e.target.closest("[data-tip]"); if (!b || !tip) return;
  if (b.dataset.tip === "next") { const name = tip.key.split(".")[0]; sawTip(); jump = name; nextTip(); if (!coach.hidden && e.detail === 0) $("[data-tip=next]", coach).focus(); return; }   // a keyboard press keeps its place
  await setTips(true); toast("Tips are off. You can bring them back under More."); if (parts()[0] === "more") route(true);
});
coach.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); sawTip(); later(); } });
document.addEventListener("click", e => { if (tip && tip.el.contains(e.target)) { sawTip(); later(600); } }, true);   // used it, so the tip has done its job
document.addEventListener("scroll", () => { placeTip(); if (!tip && tipsOn()) later(); }, true); addEventListener("resize", () => { placeTip(); later(); });
document.addEventListener("pointerup", () => { if (!tip && tipsOn()) later(600); }, true);   // a first redline turns on Undo, and its tip
document.addEventListener("focusin", () => { if (tip && typing()) hideTip(); }); document.addEventListener("focusout", () => later()); document.addEventListener("visibilitychange", () => later());

ready.then(() => {
  if (!db || !$("#main").childElementCount) return;
  if (!prefs.tips) { prefs.tips = { seen: [], off: ALL.length + DRAWINGS.length > 0 }; savePrefs(); }   // someone who already has work in here is not new
  document.body.append(ring, coach); const watch = new MutationObserver(() => later()); watch.observe(document.body, { childList: true }); watch.observe($("#main"), { childList: true }); new ResizeObserver(() => placeTip()).observe($("#main")); later(500);
});
