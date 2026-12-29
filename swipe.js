"use strict";
// Swipe a list row left to delete it. Every delete asks first; cancelling puts the row back. The Delete buttons stay for keyboard use.
function swipeDelete(row) {   // what swiping this row would delete, or null if it can't be
  if (!row || row.dataset.act !== "go") return null; const [kind, id, sub] = row.dataset.arg.split("/"), r = ALL.find(x => x.id === id), d = DRAWINGS.find(x => x.id === id);
  if (kind === "inspect" && r) return () => ACTIONS.delInspection(id);
  if (kind === "drawing" && d) return () => ACTIONS.delDrawing(id);
  if (kind === "markup" && d && sub && d.marks[sub]) return async () => { if (!await ask(`Delete the redlines on page ${sub}?`, `${plural(d.marks[sub].length, "redline")} will be deleted. The drawing stays. This can't be undone.`, "Delete")) return; delete d.marks[sub]; await saveDrawing(d); route(true); };
  const f = kind === "finding" && r && !r.done && r.findings.find(x => x.id === sub);   // completed inspections are locked
  return f ? async () => { if (!await ask("Delete this finding?", "Its photos are deleted too. This can't be undone.", "Delete")) return; r.findings = r.findings.filter(x => x !== f); await save(r); await dropPhotos(f.photos); route(true); } : null;
}
let swipe = null, swiped = 0;
const swipeTo = (row, x) => { row.style.setProperty("--sw", x + "px"); row.classList.toggle("sw-ready", x >= swipeFar(row)); }, swipeFar = row => Math.min(110, row.offsetWidth * 0.3);
const swipeBack = row => { row.classList.remove("sw-drag"); swipeTo(row, 0); setTimeout(() => { if (!swipe || swipe.row !== row) row.classList.remove("sw", "sw-ready"); }, 200); };
$("#main").addEventListener("pointerdown", e => { if (swipe || !e.isPrimary || e.button) return; const row = e.target.closest(".listrow"), del = swipeDelete(row); if (del) swipe = { row, del, id: e.pointerId, x: e.clientX, y: e.clientY, on: false }; });
document.addEventListener("pointermove", e => {
  const s = swipe; if (!s || s.id !== e.pointerId) return; const dx = s.x - e.clientX, dy = Math.abs(e.clientY - s.y);
  if (!s.on) { if (dy > 10 && dy > Math.abs(dx)) { swipe = null; return; } if (dx < 10 || dx < dy * 1.3) return; s.on = true; s.row.classList.add("sw", "sw-drag"); try { s.row.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } }
  swipeTo(s.row, clamp(dx, 0, s.row.offsetWidth * 0.6));
});
for (const type of ["pointerup", "pointercancel"]) document.addEventListener(type, async e => {
  const s = swipe; if (!s || s.id !== e.pointerId) return; swipe = null; if (!s.on) return; swiped = Date.now(); const go = type === "pointerup" && s.x - e.clientX >= swipeFar(s.row); if (!go) { swipeBack(s.row); return; }
  s.row.classList.remove("sw-drag"); swipeTo(s.row, swipeFar(s.row)); try { await flush(); await s.del(); } catch (x) { logError(x); toast("Something went wrong. It's logged under More."); } if (s.row.isConnected) swipeBack(s.row);
});
document.addEventListener("click", e => { if (Date.now() - swiped < 350 && e.target.closest(".listrow")) { swiped = 0; e.stopPropagation(); e.preventDefault(); } }, true);   // the tap that ends a swipe never opens the row
document.addEventListener("dragstart", e => { if (e.target.closest && e.target.closest(".listrow")) e.preventDefault(); });