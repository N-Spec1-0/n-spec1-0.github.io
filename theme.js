"use strict";
// Color themes. Colors in site.css are variables named by their first desert tan value (--x14110B and so on). A theme gives each one a value by the job it does.
// The choice is kept unencrypted because the lock screen needs it too.
const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), rgbHex = c => "#" + c.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("").toUpperCase();
const mix = (a, b, t) => { const x = hexRgb(a), y = hexRgb(b); return rgbHex(x.map((v, i) => v + (y[i] - v) * t)); }, rgbList = h => hexRgb(h).join(",");
const light = h => { const [r, g, b] = hexRgb(h).map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
const contrast = (a, b) => { const x = light(a), y = light(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const hsl = (h, s, l) => { const f = n => { const k = (n + h / 30) % 12; return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))); }; return rgbHex([f(0), f(8), f(4)]); };
const best = h => contrast("#000000", h) >= contrast("#FFFFFF", h) ? "#000000" : "#FFFFFF";
const readable = (want, toward, on, min = 4.6) => { for (let t = 0; t < 1; t += .05) { const c = mix(want, toward, t); if (on.every(b => contrast(c, b) >= min)) return c; } return toward; };

// bg: behind everything, panel: plates, field: inputs, line/line2: strong and soft edges, text, muted, tint: colored text, acc/acc2: main buttons, on: text on them, fail: Fail and Major, when acc is too close to Pass
const THEMES = {
  grey: { name: "Grey Lightning", note: "Black with a grey storm", bg: "#34373B", panel: "#000000", field: "#131416", line: "#7C828A", line2: "#34373C", text: "#FFFFFF", muted: "#E4E6E8", tint: "#FFFFFF", acc: "#3D4147", acc2: "#565B63", on: "#FFFFFF", fail: "#B45309", bolt: "#E9EDF2", clouds: ["#5E646C", "#23262A", "#4A4F56"], sky: "storm" },
  desert: { name: "Desert", bg: "#E6DBC5", panel: "#FBF8F1", field: "#F2EBDD", line: "#8A7757", line2: "#D8CBB1", text: "#221C12", muted: "#5C513D", tint: "#6B4A16", acc: "#33291A", acc2: "#6B5636", on: "#FBF5E8" },
  tan: { name: "Deep Tan", note: "The earlier desert colors", bg: "#AE966E", panel: "#C4AC80", field: "#F0E4C8", line: "#6B5839", line2: "#8C764F", text: "#1A150C", muted: "#33290F", tint: "#3F2A07", acc: "#2A2316", acc2: "#5E4C2E", on: "#F5E6C0" },
  brown: { name: "Desert Brown", bg: "#1A120B", panel: "#291D13", field: "#1F150D", line: "#A58B6D", line2: "#513C28", text: "#F4EBE0", muted: "#C6B199", tint: "#E2A751", acc: "#E2A751", acc2: "#C98F3E", on: "#231505" },
  sand: { name: "Dark Sand", bg: "#14110B", panel: "#2A2316", field: "#1C170E", line: "#9C875F", line2: "#6B5A3C", text: "#F5EEDD", muted: "#CDBD9A", tint: "#E3C583", acc: "#E3C583", acc2: "#C4A562", on: "#1B150A" },
  canyon: { name: "Canyon", bg: "#0A0302", panel: "#240C06", field: "#160604", line: "#B87C5E", line2: "#5E2412", text: "#FDEDE3", muted: "#DBAE97", tint: "#F4A67E", acc: "#F0813F", acc2: "#D96F30", on: "#1F0200" },
  storm: { name: "Storm", note: "The first N-Spec colors", bg: "#0B140E", panel: "#152219", field: "#0E1811", line: "#7E9A86", line2: "#2F4A37", text: "#E6E1E5", muted: "#A5B8AA", tint: "#35D461", acc: "#FFD60A", acc2: "#35D461", on: "#1A1600", bolt: "#FFD60A", sky: "storm" },
  galaxy: { name: "Galaxy", bg: "#070616", panel: "#141033", field: "#0C0924", line: "#7F73D6", line2: "#3A3178", text: "#F1EEFF", muted: "#B9B1E6", tint: "#7FD4FF", acc: "#A98BFF", acc2: "#5FC8F5", on: "#0B0622", bolt: "#8FB8FF", clouds: ["#5B2BB8", "#B02E8F", "#1C4FB5"], sky: "galaxy" },
  wizard: { name: "Wizard", bg: "#130B2B", panel: "#24174A", field: "#190F36", line: "#B08A3E", line2: "#4D3687", text: "#FBF4E2", muted: "#CFBFE8", tint: "#F3CB62", acc: "#F3CB62", acc2: "#C9A0FF", on: "#1C0F3A", bolt: "#C9A0FF", clouds: ["#3B2380", "#5A2C99", "#1E2F7A"], sky: "wizard" },
  bw: { name: "Black and White", note: "Pick your own colors" }
};
const DEFAULT = "grey";
const OWN = { main: { h: 0, s: 0, l: .9 }, acc: { h: 0, s: 0, l: .06 } };   // black and white until the color wheel is used
function ownTheme({ main, acc }) {
  const bg = hsl(main.h, main.s, main.l), text = best(bg), away = text === "#000000" ? "#FFFFFF" : "#000000", panel = mix(bg, away, .4), field = mix(bg, away, .75), a = hsl(acc.h, acc.s, acc.l), on = best(a), all = [bg, panel, field];
  return { name: THEMES.bw.name, bg, panel, field, text, on, acc: a, acc2: mix(a, on === "#FFFFFF" ? "#000000" : "#FFFFFF", .22), line: mix(text, panel, .4), line2: mix(text, panel, .68), muted: readable(mix(text, panel, .3), text, all), tint: readable(a, text, all), bolt: a };
}
// what each desert color becomes
const JOBS = t => { const m = (a, b, x) => mix(t[a], t[b], x), o = {}, set = (v, ...ks) => ks.forEach(k => { o[k] = v; });
  set(t.bg, "AE966E"); set(m("bg", "panel", .4), "B0986C"); set(t.panel, "C4AC80", "C9B288"); set(m("panel", "field", .3), "CDB68A", "D3BE93"); set(m("panel", "field", .5), "DCC79C", "E0CDA2"); set(m("panel", "field", .75), "EBD9AF"); set(t.field, "F0E0B8", "F0E4C8", "F3E8CC");
  set(m("bg", "line2", .35), "8E7A57"); set(t.line, "6B5839"); set(m("line", "line2", .5), "6B5A3C"); set(t.line2, "8C764F"); set(m("line", "line2", .3), "9C875F"); set(m("panel", "line2", .6), "A48D61");
  set(t.text, "1A150C", "111111", "1B160E"); set(t.muted, "33290F", "453923", "5C3B00"); set(t.tint, "3F2A07", "4A3209", "3B2E17");
  set(t.acc, "14110B", "2A2316", "2F2718"); set(m("acc", "acc2", .5), "3B3122", "4A3D29"); set(t.acc2, "5E4C2E", "7E6A46", "6B5A3D"); set(t.on, "F5E6C0", "FFFFFE", "E3C583", "DCC48F"); return o; };

let theme = { id: DEFAULT, own: structuredClone(OWN) }, part = "main", svgs = {}, SKY = null;
const inRange = (v, d, max) => Number.isFinite(v) ? Math.max(0, Math.min(max, v)) : d, cleanHsl = (c, d) => ({ h: inRange(c && c.h, d.h, 360), s: inRange(c && c.s, d.s, 1), l: inRange(c && c.l, d.l, 1) });
try { const s = JSON.parse(localStorage.getItem("si.theme")) || {}; theme = { id: Object.hasOwn(THEMES, s.id) ? s.id : DEFAULT, own: { main: cleanHsl(s.own && s.own.main, OWN.main), acc: cleanHsl(s.own && s.own.acc, OWN.acc) } }; } catch { }
const themeColors = (id = theme.id) => id === "bw" ? ownTheme(theme.own) : THEMES[id];
const recolor = (text, map, mark) => text.replace(new RegExp(mark + "([0-9A-F]{6})", "g"), (all, k) => map[k] ? mark + map[k].slice(1) : all);
const art = name => { const plain = `${name}.svg?v=200`; if (!svgs[name]) return plain; const t = themeColors(), map = name === "logo" ? { C8AE7E: t.line, "14110B": t.acc, E3C583: t.on } : { "14110B": t.text, "4A3209": t.tint }; return "data:image/svg+xml," + encodeURIComponent(recolor(svgs[name], map, "#")); };
const drawArt = () => document.querySelectorAll("img[data-art]").forEach(i => { i.src = art(i.dataset.art); });
function applyTheme() {
  const root = document.documentElement, st = root.style, t = themeColors(), pale = light(t.field) >= .2; root.dataset.theme = theme.id; root.classList.toggle("light", pale);
  for (const [k, v] of Object.entries(JOBS(t))) st.setProperty("--x" + k, v); st.setProperty("--fail", t.fail || t.acc); st.setProperty("--sch", pale ? "light" : "dark");
  SKY = { kind: t.sky || "", top: mix(t.bg, t.panel, .5), mid: t.bg, low: mix(t.bg, t.panel, .25), bolt: rgbList(t.bolt || t.acc), clouds: (t.clouds || [mix(t.bg, t.panel, .9), mix(t.bg, t.line2, .4), t.panel]).map(rgbList), star: rgbList(t.text), glow: rgbList(t.acc) };
  const meta = document.querySelector("meta[name=theme-color]"); if (meta) meta.content = t.panel; drawArt();
}
const keepTheme = () => localStorage.setItem("si.theme", JSON.stringify(theme));
function setTheme(id) { if (!Object.hasOwn(THEMES, id)) return; theme.id = id; keepTheme(); applyTheme(); }

// ---------- picker, under More ----------
const chipsOf = id => { const t = themeColors(id); return [t.bg, t.panel, t.acc, t.text]; };
const themePanel = () => `<div class="panel"><div class="themes" role="group" aria-label="Color theme">${Object.entries(THEMES).map(([id, t]) => `<button class="theme" data-act="theme" data-arg="${id}" aria-pressed="${theme.id === id}"><span class="sw-row">${chipsOf(id).map(c => `<i style="background:${c}"></i>`).join("")}</span><b>${t.name}</b><small>${theme.id === id ? "In use" : id === DEFAULT ? "Default" : t.note || ""}</small></button>`).join("")}</div>${theme.id === "bw" ? wheelHtml() : ""}</div>`;
const wheelHtml = () => { const c = theme.own[part]; return `<div class="wheel-box"><div class="res">${[["main", "Background"], ["acc", "Buttons"]].map(([k, l]) => `<button data-act="themePart" data-arg="${k}" class="${part === k ? "on pass" : ""}" aria-pressed="${part === k}">${l}</button>`).join("")}</div>
  <div id="wheel" tabindex="0" role="slider" aria-label="Color wheel. Left and right change the color, up and down change how strong it is." aria-valuemin="0" aria-valuemax="360"><i></i></div><label class="wheel-l">Dark to light<input type="range" id="wheelL" min="0" max="100" value="${Math.round(c.l * 100)}"></label>
  <div class="muted f13">Text turns black or white by itself so it stays easy to read.</div><div class="btns">${btn("Back to black and white", "themeReset", "", "tonal", "refresh")}</div></div>`; };
function placeWheel() { const w = document.getElementById("wheel"); if (!w) return; const c = theme.own[part], a = c.h * Math.PI / 180, d = w.firstElementChild; d.style.left = 50 + 50 * c.s * Math.sin(a) + "%"; d.style.top = 50 - 50 * c.s * Math.cos(a) + "%"; d.style.background = hsl(c.h, c.s, c.l); w.setAttribute("aria-valuenow", Math.round(c.h)); w.setAttribute("aria-valuetext", `${Math.round(c.h)} degrees, ${Math.round(c.s * 100)} percent strong`);
  document.getElementById("wheelL").value = Math.round(c.l * 100); document.querySelectorAll('.theme[data-arg="bw"] .sw-row i').forEach((e, i) => { e.style.background = chipsOf("bw")[i]; }); }
let wheelFrame = 0; const paintOwn = () => { if (!wheelFrame) wheelFrame = requestAnimationFrame(() => { wheelFrame = 0; applyTheme(); placeWheel(); }); };
function pickColor(h, s) { const c = theme.own[part]; if (c.s < .02 && s > .1 && (c.l < .2 || c.l > .85)) c.l = part === "main" ? .72 : .4; c.h = (h + 360) % 360; c.s = Math.max(0, Math.min(1, s)); paintOwn(); }   // black and white have no color to show, so start from a middle brightness
const wheelAt = e => { const b = document.getElementById("wheel").getBoundingClientRect(), x = (e.clientX - b.left) / b.width * 2 - 1, y = (e.clientY - b.top) / b.height * 2 - 1; pickColor(Math.atan2(x, -y) * 180 / Math.PI, Math.hypot(x, y)); };
let turning = false;
document.addEventListener("pointerdown", e => { const w = e.target.closest && e.target.closest("#wheel"); if (!w) return; turning = true; e.preventDefault(); w.focus(); wheelAt(e); });
document.addEventListener("pointermove", e => { if (turning && document.getElementById("wheel")) wheelAt(e); });
for (const n of ["pointerup", "pointercancel"]) document.addEventListener(n, () => { if (turning) { turning = false; keepTheme(); } });
document.addEventListener("input", e => { if (e.target.id === "wheelL") { theme.own[part].l = e.target.value / 100; paintOwn(); } });
document.addEventListener("change", e => { if (e.target.id === "wheelL") keepTheme(); });
document.addEventListener("keydown", e => { if (!e.target || e.target.id !== "wheel") return; const c = theme.own[part], k = { ArrowLeft: [-6, 0], ArrowRight: [6, 0], ArrowUp: [0, .05], ArrowDown: [0, -.05] }[e.key]; if (!k) return; e.preventDefault(); pickColor(c.h + k[0], c.s + k[1]); keepTheme(); });
applyTheme();
for (const n of ["logo", "wordmark"]) fetch(`${n}.svg?v=200`).then(r => r.ok ? r.text() : "").then(x => { svgs[n] = x; drawArt(); }).catch(() => { });
