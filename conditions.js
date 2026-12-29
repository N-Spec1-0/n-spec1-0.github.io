"use strict";
// Fills in where, when and the weather for an inspection. Weather: U.S. National Weather Service (api.weather.gov), free, no account, U.S. only.
const NWS = "https://api.weather.gov", MAX_AGE = 3 * 3600e3;
const autoStatus = {};   // inspection id -> message while working or after a problem
const autoText = r => autoStatus[r.id] || (r.gps ? "Location: " + gpsText(r.gps) : "No location saved. Tap Update.");
function showAuto(r, msg) {   // updates the open page in place, so typing is never interrupted
  if (msg) autoStatus[r.id] = msg; else delete autoStatus[r.id];
  if (current().r !== r || current().f) return; const i = $("#autoInfo"), w = $('[data-field="weather"]'); if (i) i.textContent = autoText(r); if (w && w !== document.activeElement) w.value = r.weather;
}
const locate = () => new Promise((ok, no) => navigator.geolocation ? navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy }), no, { enableHighAccuracy: true, timeout: 45000, maximumAge: 60000 }) : no(new Error("no geolocation")));
async function nws(url) {
  if (!url.startsWith(NWS + "/")) throw new Error("Unexpected weather address"); const stop = new AbortController(), t = setTimeout(() => stop.abort(), 12000);
  try { const q = await fetch(url, { signal: stop.signal, headers: { Accept: "application/geo+json" }, credentials: "omit", referrerPolicy: "no-referrer" }); if (!q.ok) throw new Error("Weather service answered " + q.status); return await q.json(); } finally { clearTimeout(t); }
}
function weatherText(o, station) {
  const v = k => o[k] && Number.isFinite(o[k].value) ? o[k].value : null, c = v("temperature"), wind = v("windSpeed"), gust = v("windGust"), dir = v("windDirection"), rh = v("relativeHumidity");
  const mph = x => Math.round(x * 0.621371), compass = d => ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(d / 45) % 8];
  return [c !== null && Math.round(c * 9 / 5 + 32) + "°F", o.textDescription, wind !== null && (mph(wind) ? `wind ${dir !== null ? compass(dir) + " " : ""}${mph(wind)} mph` : "calm wind"), gust !== null && mph(gust) && `gusts ${mph(gust)} mph`, rh !== null && `humidity ${Math.round(rh)}%`]
    .filter(Boolean).join(", ").slice(0, 150) + ` (NWS ${station}, ${new Date(o.timestamp).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })})`;
}
async function currentWeather(g) {
  const pt = await nws(`${NWS}/points/${+g.lat.toFixed(2)},${+g.lon.toFixed(2)}`), list = await nws(pt.properties.observationStations);   // two decimals: enough for weather, not an exact position
  for (const s of list.features.slice(0, 4)) { const id = s.properties.stationIdentifier; if (!/^\w{3,8}$/.test(id)) continue;
    try { const o = (await nws(`${NWS}/stations/${id}/observations/latest`)).properties; if (o.temperature && Number.isFinite(o.temperature.value) && Date.now() - new Date(o.timestamp) < MAX_AGE) return weatherText(o, id); } catch { /* try the next nearest station */ } }
  throw new Error("No recent weather reading nearby");
}
async function fillWeather(r) {
  if (r.weather && r.weather !== r.wxAuto) { showAuto(r); return; }   // never replaces weather the user typed
  showAuto(r, "Location saved. Getting the weather...");
  try { const w = await currentWeather(r.gps); if (!r.weather || r.weather === r.wxAuto) { r.weather = r.wxAuto = w; await save(r); } showAuto(r); }
  catch (e) { showAuto(r, navigator.onLine ? "Location saved. Weather isn't available here right now; type it in or tap Update." : "Location saved. You're offline; the weather fills in when you reconnect."); }
}
async function autoFill(r) {
  showAuto(r, "Getting your location...");
  try { const g = await locate(); if (!ALL.includes(r)) return; r.gps = g; await save(r); }
  catch (e) { showAuto(r, e.code === 1 ? "Location is blocked. Allow it for this site, then tap Update." : "Couldn't get a location. Move into the open, then tap Update."); return; }
  await fillWeather(r);
}
ACTIONS.refill = async () => { const { r } = current(); if (!r) return; if (r.date !== today()) { if (!await ask("Update to right now?", "This inspection is from another day. Its location and automatic weather will be replaced with current ones.", "Update")) return; } autoFill(r); };
addEventListener("online", () => ALL.filter(r => r.gps && !r.weather && Date.now() - r.created < MAX_AGE).forEach(fillWeather));
