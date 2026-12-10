// Walkie — the phone companion to the planner.
// Knows where you are, tells you about saved places you pass, answers
// "what's nearby?", adds places to your plan and walks you there by voice.
// Everything stays on the phone (location is never sent anywhere except the
// two end points of a walking route, to the free OpenStreetMap router).

// --- language -------------------------------------------------------------------

let lang = (() => { try { return localStorage.getItem('walkLang') || 'en'; } catch (e) { return 'en'; } })();
const T = (en, zh) => (lang === 'zh' ? zh : en);

// --- places (same ids as the planner, so the plan is shared) -----------------------

const CATS = [
  { id: 'food', icon: '🍜', en: 'Food', zh: '好吃的', enMany: 'places to eat', zhMany: '吃饭的地方' },
  { id: 'cafe', icon: '🍰', en: 'Café', zh: '甜品咖啡', enMany: 'cafés and dessert places', zhMany: '甜品和咖啡店' },
  { id: 'market', icon: '🛒', en: 'Market', zh: '超市', enMany: 'markets', zhMany: '超市和市场' },
  { id: 'park', icon: '🌳', en: 'Park', zh: '公园', enMany: 'parks', zhMany: '公园' },
  { id: 'museum', icon: '🏛', en: 'Museum', zh: '博物馆', enMany: 'museums', zhMany: '博物馆' },
  { id: 'theater', icon: '🎭', en: 'Theater', zh: '剧院', enMany: 'theaters', zhMany: '剧院和电影院' },
  { id: 'shop', icon: '🛍', en: 'Shopping', zh: '购物', enMany: 'shops', zhMany: '购物的地方' },
  { id: 'other', icon: '📍', en: 'Other', zh: '其他', enMany: 'places', zhMany: '地方' },
];
// Groups people ask for: "something fun" / "something to see".
const GROUPS = {
  fun: { cats: ['park', 'museum', 'theater', 'shop'], icon: '✨', en: 'Fun', zh: '好玩的', enMany: 'fun things to do', zhMany: '好玩的地方' },
  see: { cats: ['museum', 'park', 'theater'], icon: '👀', en: 'Sights', zh: '好看的', enMany: 'things to see', zhMany: '好看的地方' },
};
const catOf = (id) => CATS.find((c) => c.id === id) || CATS[CATS.length - 1];

function idHash(s) { // same as the planner's
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}
function loadJson(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch (e) { return fallback; }
}
function saveJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private mode */ }
}

const places = (() => {
  const saved = loadJson('mapPlaces', null);
  const list = Array.isArray(saved) && saved.length ? saved.slice() : [];
  const have = new Set(list.map((p) => p.key || p.id));
  const add = (f) => {
    if (!f || !f.name || !Number.isFinite(f.lat) || have.has(f.id)) return;
    have.add(f.id);
    list.push({ ...f, key: f.id, id: `p${idHash(f.id)}`, lists: f.lists || [] });
  };
  if (typeof MY_PLACES !== 'undefined') (MY_PLACES.places || MY_PLACES).forEach(add);
  if (typeof MORE_PLACES !== 'undefined') MORE_PLACES.forEach(add);
  return list;
})();
let plan = loadJson('mapPlan', []).filter((id) => places.some((p) => p.id === id));

// --- geometry -----------------------------------------------------------------------

function meters(a, b) {
  const R = 6371000;
  const t = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * t) / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(((b.lng - a.lng) * t) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function bearing(a, b) {
  const t = Math.PI / 180;
  const y = Math.sin((b.lng - a.lng) * t) * Math.cos(b.lat * t);
  const x = Math.cos(a.lat * t) * Math.sin(b.lat * t) - Math.sin(a.lat * t) * Math.cos(b.lat * t) * Math.cos((b.lng - a.lng) * t);
  return ((Math.atan2(y, x) / t) + 360) % 360;
}
function compass(deg) {
  const en = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
  const zh = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
  const i = Math.round(deg / 45) % 8;
  return T(en[i], zh[i]);
}
const walkMin = (m) => Math.max(1, Math.round(m / 80)); // ~80 m a minute
const minText = (m) => { const n = walkMin(m); return T(`${n} minute${n === 1 ? '' : 's'}`, `${n}分钟`); };
function distText(m) {
  if (m < 1000) return T(`${Math.round(m / 10) * 10} m`, `${Math.round(m / 10) * 10}米`);
  return T(`${(m / 1000).toFixed(1)} km`, `${(m / 1000).toFixed(1)}公里`);
}
function insidePoly([x, y], poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]; const [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const areaAt = (pt) => (typeof AREAS !== 'undefined' ? AREAS.find((a) => insidePoly([pt.lng, pt.lat], a.poly)) : null);

// --- talking -------------------------------------------------------------------------

let lastSpoken = { text: '', until: 0 };
function speak(text, { interrupt = true } = {}) {
  document.getElementById('said').textContent = text;
  try {
    if (interrupt) speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === 'zh' ? 'zh-CN' : 'en-US';
    u.rate = lang === 'zh' ? 1.05 : 1.0;
    speechSynthesis.speak(u);
    lastSpoken = { text, until: performance.now() + text.length * (lang === 'zh' ? 260 : 75) + 1500 };
  } catch (e) { /* no speech on this device */ }
}

// Short spoken description of a place.
function describe(p, here) {
  const c = catOf(p.category);
  const d = here ? meters(here, p) : null;
  const close = d !== null && d < 40;
  const where = d === null ? '' : close ? T(', right here', '，就在这里') : T(`, ${distText(d)} ${compass(bearing(here, p))}`, `，往${compass(bearing(here, p))}${distText(d)}`);
  const bits = [];
  if (p.type) bits.push(lang === 'zh' ? c.zh : p.type);
  if (p.price) bits.push(p.price);
  if (p.rating) bits.push(T(`rated ${p.rating}`, `评分${p.rating}`));
  const list = (p.lists || []).filter((l) => l !== 'Suggested')[0];
  const saved = list ? T(' You saved it in ' + list + '.', '你把它收藏在「' + list + '」里。') : (p.lists || []).includes('Suggested') ? T(" It's one of the suggested places.", '这是推荐的地方。') : '';
  return lang === 'zh'
    ? `${p.name}${where}。${bits.length ? bits.join('，') + '。' : ''}${saved}`
    : `${p.name}${where}. ${bits.length ? bits.join(', ') + '.' : ''}${saved}`;
}

// --- where am I -------------------------------------------------------------------------

let here = null; // { lat, lng, acc }
let gpsWatch = null;
let demoTimer = null;
const listeners = []; // called on every position: (here) => {}
const onPosition = (fn) => listeners.push(fn);

function setHere(pos) {
  here = pos;
  listeners.forEach((fn) => { try { fn(here); } catch (e) { console.warn(e); } });
}

function useSource(value) {
  if (gpsWatch !== null) { navigator.geolocation.clearWatch(gpsWatch); gpsWatch = null; }
  clearInterval(demoTimer);
  if (value === 'gps') {
    if (!navigator.geolocation) { whereText(T('This browser has no GPS — use a 🧪 pretend spot.', '这个浏览器不能定位，请选一个🧪模拟位置。')); return; }
    whereText(T('Finding you…', '正在定位…'));
    gpsWatch = navigator.geolocation.watchPosition(
      (p) => setHere({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }),
      (err) => whereText(err.code === 1
        ? T('Location is blocked — allow it in the browser settings, or pick a 🧪 pretend spot.', '定位被拒绝了，请在浏览器设置里允许，或选一个🧪模拟位置。')
        : T('Can\'t find you right now — try outside, or pick a 🧪 pretend spot.', '暂时定位不到，到室外试试，或选一个🧪模拟位置。')),
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
    );
  } else {
    const [lat, lng] = value.slice(5).split(',').map(Number);
    setHere({ lat, lng, acc: 5, demo: true });
  }
}
// Pretend to walk along a line of points (used by "demo walk" in navigation).
function demoWalk(coords, speed = 1.4 * 4) {
  clearInterval(demoTimer);
  let i = 0;
  let pos = { lng: coords[0][0], lat: coords[0][1] };
  demoTimer = setInterval(() => {
    let step = speed * 0.5; // meters per tick (0.5 s)
    while (step > 0 && i < coords.length - 1) {
      const next = { lng: coords[i + 1][0], lat: coords[i + 1][1] };
      const d = meters(pos, next);
      if (d <= step) { pos = next; i++; step -= d; } else {
        const f = step / d;
        pos = { lat: pos.lat + (next.lat - pos.lat) * f, lng: pos.lng + (next.lng - pos.lng) * f };
        step = 0;
      }
    }
    setHere({ ...pos, acc: 5, demo: true });
    if (i >= coords.length - 1) clearInterval(demoTimer);
  }, 500);
}

function whereText(t) { document.getElementById('where-text').textContent = t; }

// --- map (light, simple) ------------------------------------------------------------

const map = new maplibregl.Map({
  container: 'map',
  style: {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: { land: { type: 'geojson', data: LAND } },
    layers: [
      { id: 'water', type: 'background', paint: { 'background-color': '#D6E2F5' } },
      { id: 'land', type: 'fill', source: 'land', paint: { 'fill-color': '#F4F6FA' } },
      { id: 'shore', type: 'line', source: 'land', paint: { 'line-color': '#C9D6EC', 'line-width': 1 } },
    ],
  },
  center: [-73.95, 40.74],
  zoom: 11,
  attributionControl: false,
});
map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: 'OpenStreetMap · OpenFreeMap · NYC DCP' }));
map.on('error', () => {}); // offline: streets just don't show
map.on('load', () => {
  try {
    map.addSource('omt', { type: 'vector', url: 'https://tiles.openfreemap.org/planet' });
    map.addLayer({ id: 'parks', type: 'fill', source: 'omt', 'source-layer': 'park', paint: { 'fill-color': '#DDEFD9' } }, 'shore');
    map.addLayer({ id: 'roads-minor', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 13, filter: ['in', ['get', 'class'], ['literal', ['minor', 'tertiary', 'service', 'path']]], paint: { 'line-color': '#FFFFFF', 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 1, 17, 8] } });
    map.addLayer({ id: 'roads-major', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 10, filter: ['in', ['get', 'class'], ['literal', ['primary', 'secondary', 'trunk', 'motorway']]], paint: { 'line-color': '#FFFFFF', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1, 17, 12] } });
    map.addLayer({ id: 'street-names', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 14.5, layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 11 }, paint: { 'text-color': '#8A94A6', 'text-halo-color': '#fff', 'text-halo-width': 1.4 } });
  } catch (e) { /* no streets */ }
  map.addSource('route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'route-halo', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#FFFFFF', 'line-width': 9 } });
  map.addLayer({ id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#3D6FE6', 'line-width': 5 } });
});

const meEl = document.createElement('div');
meEl.className = 'me';
meEl.setAttribute('role', 'img');
meEl.setAttribute('aria-label', 'You are here');
const meMarker = new maplibregl.Marker({ element: meEl });
meEl.setAttribute('aria-label', 'You are here');
let followMe = true;
map.on('dragstart', () => { followMe = false; });

const pins = new Map();
function drawPins(list) {
  const keep = new Set(list.map((p) => p.id));
  if (selected) keep.add(selected.id);
  const all = selected && !list.includes(selected) ? [...list, selected] : list;
  for (const [id, m] of pins) if (!keep.has(id)) { m.remove(); pins.delete(id); }
  all.forEach((p, i) => {
    let m = pins.get(p.id);
    if (!m) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'pin';
      el.innerHTML = `<span>${catOf(p.category).icon}</span><b></b>`;
      el.setAttribute('aria-label', `${p.name}, ${catOf(p.category).en}`);
      el.addEventListener('click', (e) => { e.stopPropagation(); choose(p, true); });
      m = new maplibregl.Marker({ element: el }).setLngLat([p.lng, p.lat]).addTo(map);
      el.setAttribute('aria-label', `${p.name}, ${catOf(p.category).en}`);
      pins.set(p.id, m);
    }
    const el = m.getElement();
    const n = list.indexOf(p);
    el.querySelector('b').textContent = n >= 0 ? n + 1 : '';
    el.querySelector('b').hidden = n < 0;
    el.classList.toggle('sel', !!selected && selected.id === p.id);
  });
}

// --- the sheet: drag up / down -------------------------------------------------------

const sheet = document.getElementById('sheet');
const SNAP = () => {
  const h = sheet.offsetHeight;
  return { full: 0, half: Math.round(h * 0.42), peek: h - 205 };
};
let sheetState = 'half';
function setSheet(state) {
  sheetState = state;
  const y = SNAP()[state];
  sheet.style.setProperty('--sheet-y', `${y}px`);
  document.documentElement.style.setProperty('--sheet-visible', `${sheet.offsetHeight - y}px`);
  sheet.querySelector('.grab').setAttribute('aria-expanded', String(state !== 'peek'));
}
(() => {
  let start = null;
  const down = (e) => {
    start = { y: e.clientY, base: SNAP()[sheetState], t: performance.now() };
    sheet.classList.add('dragging');
    e.target.setPointerCapture?.(e.pointerId);
  };
  const move = (e) => {
    if (!start) return;
    const y = Math.max(0, Math.min(SNAP().peek, start.base + e.clientY - start.y));
    sheet.style.setProperty('--sheet-y', `${y}px`);
  };
  const up = (e) => {
    if (!start) return;
    const dy = e.clientY - start.y;
    const v = dy / Math.max(1, performance.now() - start.t); // px per ms
    const y = start.base + dy;
    sheet.classList.remove('dragging');
    start = null;
    if (Math.abs(dy) < 6) { setSheet(sheetState === 'peek' ? 'half' : sheetState); return; } // tap
    const s = SNAP();
    if (v > 0.6) setSheet(sheetState === 'full' ? 'half' : 'peek');
    else if (v < -0.6) setSheet(sheetState === 'peek' ? 'half' : 'full');
    else setSheet(Object.entries(s).sort((a, b) => Math.abs(a[1] - y) - Math.abs(b[1] - y))[0][0]);
  };
  for (const el of [sheet.querySelector('.grab'), document.getElementById('caption')]) {
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }
  // Keyboard / screen reader: Enter or Space on the handle steps peek → half → full → peek.
  sheet.querySelector('.grab').addEventListener('click', (e) => { if (e.detail === 0) setSheet({ peek: 'half', half: 'full', full: 'peek' }[sheetState]); });
  window.addEventListener('resize', () => setSheet(sheetState));
})();

// --- the two modes ---------------------------------------------------------------------

let mode = 'explore';
function setMode(m) {
  mode = m;
  document.querySelectorAll('.modes [data-mode]').forEach((b) => { b.classList.toggle('on', b.dataset.mode === m); b.setAttribute('aria-selected', String(b.dataset.mode === m)); });
  document.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== m; });
  document.body.classList.toggle('mode-plan', m === 'plan');
  if (m === 'plan' && typeof renderDay === 'function') renderDay();
  if (sheetState === 'peek') setSheet('half');
}
document.querySelectorAll('.modes [data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

// --- nearby list (Explore) ----------------------------------------------------------------

let filter = 'all'; // a category id, 'fun', 'see' or 'all'
let lastList = []; // what the list (and the last spoken answer) showed
let listCursor = 0;
let selected = null;

function inFilter(p, f = filter) {
  if (f === 'all') return true;
  if (GROUPS[f]) return GROUPS[f].cats.includes(p.category);
  return p.category === f;
}
function nearby(f = filter, n = 8) {
  if (!here) return [];
  return places.filter((p) => inFilter(p, f))
    .map((p) => ({ p, d: meters(here, p) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, n);
}

const CHIP_LIST = () => [{ id: 'all', icon: '📍', en: 'All', zh: '全部' }, { id: 'fun', ...GROUPS.fun }, { id: 'see', ...GROUPS.see }, ...CATS.filter((c) => c.id !== 'other')];
function chipsHtml(active) {
  return CHIP_LIST().map((c) => `<button type="button" data-f="${c.id}" class="${active === c.id ? 'on' : ''}">${c.icon} ${T(c.en, c.zh)}</button>`).join('');
}
function renderChips() { document.getElementById('chips').innerHTML = chipsHtml(filter); }
document.getElementById('chips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-f]');
  if (b) setFilter(b.dataset.f);
});
function setFilter(f) {
  filter = f;
  listCursor = 0;
  renderChips();
  renderList();
}

function rowHtml(p, d, extra = '') {
  return `<li class="${selected && selected.id === p.id ? 'on' : ''}" data-id="${p.id}">
      <span class="ic">${catOf(p.category).icon}</span>
      <span class="nm"><b>${esc(p.name)}</b><small>${esc([p.type, p.price, p.rating ? `★ ${p.rating}` : ''].filter(Boolean).join(' · '))}</small></span>
      <span class="dist">${d === null ? '' : `${distText(d)}<small>${T(`${walkMin(d)} min`, `${walkMin(d)}分钟`)}</small>`}</span>
      <button type="button" class="add ${plan.includes(p.id) ? 'in' : ''}" data-add="${p.id}" aria-label="${T('Add to plan', '加进行程')}">${plan.includes(p.id) ? '✓' : '+'}</button>${extra}
    </li>`;
}

function renderList() {
  const rows = nearby();
  lastList = rows.map((r) => r.p);
  drawPins(mode === 'explore' ? lastList : []);
  const box = document.getElementById('nearby');
  box.innerHTML = !here ? `<li class="empty">${T('Finding you…', '正在定位…')}</li>`
    : rows.length ? rows.map(({ p, d }) => rowHtml(p, d)).join('') : `<li class="empty">${T('Nothing saved in this group yet.', '这一类还没有收藏的地方。')}</li>`;
  if (typeof renderPlanPick === 'function') renderPlanPick();
}
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

function onListClick(e) {
  const add = e.target.closest('[data-add]');
  const row = e.target.closest('[data-id]');
  const p = places.find((x) => x.id === (add ? add.dataset.add : row && row.dataset.id));
  if (!p) return;
  if (add) { togglePlan(p); return; }
  choose(p, true);
}
document.getElementById('nearby').addEventListener('click', onListClick);

// --- a picked place: card + left rail with times ----------------------------------------------

let way = 'walk'; // how you'd go: 'walk' | 'transit'
let travel = null; // travelTo() result for the selected place

function choose(p, tell) {
  if (askFor && askFor.id !== p.id) closeAsk(); // you picked something else
  selected = p;
  followMe = false;
  map.easeTo({ center: [p.lng, p.lat], zoom: Math.max(map.getZoom(), 15), duration: 600, padding: { bottom: sheet.offsetHeight - SNAP().half } });
  travel = here && typeof travelTo === 'function' ? travelTo(here, p) : null;
  way = travel && travel.transit && travel.walkMin > 25 ? 'transit' : 'walk';
  // ("take me there" right after the train: you're close now, so it's walking again)
  renderPlaceCard();
  renderList();
  if (sheetState === 'peek') setSheet('half');
  if (tell) speak(describe(p, here) + travelSentence());
}
function unchoose() {
  selected = null;
  travel = null;
  renderPlaceCard();
  renderList();
}

function travelSentence() {
  if (!travel) return '';
  const w = ` ${T(`About ${travel.walkMin} minutes' walk.`, `走路大约${travel.walkMin}分钟。`)}`;
  if (!travel.transit || travel.walkMin <= 25) return w;
  return `${travel.walkMin <= 60 ? w : ''} ${T(`By train about ${travel.transit.minutes} minutes — ${travel.transit.catchText}.`, `坐车大约${travel.transit.minutes}分钟——${travel.transit.catchText}。`)}`;
}

function renderPlaceCard() {
  const card = document.getElementById('place-card');
  const rail = document.getElementById('rail');
  document.body.classList.toggle('has-rail', !!selected);
  if (!selected) { card.hidden = true; rail.hidden = true; return; }
  const p = selected;
  const d = here ? meters(here, p) : null;
  const t = travel && travel.transit;
  card.hidden = false;
  const facts = [d === null ? '' : distText(d), p.rating ? `${p.rating}★` : '', p.price || ''].filter(Boolean).join(' · ');
  card.innerHTML = `
    <button type="button" class="pc-close" aria-label="Close">✕</button>
    <h2>${catOf(p.category).icon} ${esc(p.name)}</h2>
    <div class="pc-sub">${esc(facts)}</div>
    ${way === 'transit' && t ? `<div class="pc-catch">🚆 ${esc(t.chip)} <span>→ ${clock(t.arrive)}</span></div>` : ''}
    <div class="pc-btns">
      <button type="button" data-act="go">${T('Go', '出发')}</button>
      <button type="button" data-act="plan" class="ghost">${plan.includes(p.id) ? T('✓ Planned', '✓ 已加') : T('+ Plan', '+ 行程')}</button>
    </div>`;
  rail.hidden = false;
  const fmt = (m) => (m > 90 ? `${(m / 60).toFixed(1)}h` : `${m}′`);
  document.getElementById('rail-walk').textContent = travel ? fmt(travel.walkMin) : '–';
  document.getElementById('rail-walk-l').textContent = T('walk', '步行');
  document.getElementById('rail-transit').textContent = t ? fmt(t.minutes) : '–';
  document.getElementById('rail-transit-l').textContent = T('train', '坐车');
  rail.querySelectorAll('[data-way]').forEach((b) => b.classList.toggle('on', b.dataset.way === way));
  rail.querySelector('[data-way="transit"]').disabled = !t;
}
document.getElementById('place-card').addEventListener('click', (e) => {
  if (e.target.closest('.pc-close')) return unchoose();
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'plan') togglePlan(selected);
  if (act === 'go') goSelected();
});
document.getElementById('rail').addEventListener('click', (e) => {
  if (e.target.closest('.rail-close')) return unchoose();
  const b = e.target.closest('[data-way]');
  if (!b || b.disabled) return;
  way = b.dataset.way;
  renderPlaceCard();
  if (way === 'transit' && travel?.transit) speak(`${travel.transit.catchText}. ${T(`You'd arrive at ${clock(travel.transit.arrive)}.`, `${clock(travel.transit.arrive)}到。`)}`);
});

// "Go": walk there — or, by train, walk to the station and say which train.
function goSelected() {
  const p = selected;
  if (!p) return;
  const t = travel && travel.transit;
  if (way === 'transit' && t && t.firstStop) {
    startNav({ ...t.firstStop, category: 'other', type: '' }, { then: T(`${t.catchText}, then you arrive at ${p.name} around ${clock(t.arrive)}.`, `${t.catchText}，大约${clock(t.arrive)}到${p.name}。`) });
  } else if (way === 'transit' && t) {
    // No station on file for this ride: say how, don't walk you 10 km.
    speak(T(`${p.name} is about ${t.minutes} minutes away by subway. ${t.catchText}. When you get off the train, say “take me there” and I'll walk you the rest.`,
      `${p.name}坐地铁大约${t.minutes}分钟。${t.catchText}。下车后说“带我去”，我再带你走剩下的路。`));
  } else if (travel && travel.walkMin > 60 && t) {
    way = 'transit';
    renderPlaceCard();
    goSelected();
  } else {
    startNav(p);
  }
}

function togglePlan(p) {
  if (!p) { speak(T('Which place? Pick one first.', '要加哪个地方？先选一个。')); return; }
  if (plan.includes(p.id)) {
    plan = plan.filter((id) => id !== p.id);
    saveJson('mapPlan', plan);
    speak(T(`Removed ${p.name} from your plan.`, `已把${p.name}从行程里拿掉。`));
  } else {
    addToPlan(p);
    return;
  }
  afterPlanChange();
}
function addToPlan(p) {
  if (!p) { speak(T('Which place? Pick one first.', '要加哪个地方？先选一个。')); return; }
  if (plan.includes(p.id)) { speak(T(`${p.name} is already in your plan.`, `${p.name}已经在行程里了。`)); return; }
  plan = [...plan, p.id];
  saveJson('mapPlan', plan);
  saveJson('mapArranged', false);
  afterPlanChange();
  speak(T(`Added ${p.name} to your plan. ${plan.length} stop${plan.length === 1 ? '' : 's'} today.`, `已把${p.name}加进行程，今天一共${plan.length}站。`));
}
function afterPlanChange() {
  renderList();
  renderPlaceCard();
  if (typeof renderDay === 'function') renderDay();
}

// --- passing a saved place: "want to go?" --------------------------------------------------

let alertsOn = loadJson('walkAlerts', true);
const ALERT = { radius: 120, quietMs: 45 * 60 * 1000, gapMs: 40 * 1000 };
const told = loadJson('walkTold', {}); // place id -> time last told
let lastAlertAt = 0;
let askFor = null;

function setAlerts(on) {
  alertsOn = on;
  saveJson('walkAlerts', on);
  const b = document.getElementById('alert-btn');
  b.textContent = on ? T('🔔 Tell me what I pass', '🔔 经过时提醒我') : T('🔕 Quiet', '🔕 不提醒');
  b.classList.toggle('off', !on);
}
document.getElementById('alert-btn').addEventListener('click', () => {
  setAlerts(!alertsOn);
  speak(alertsOn ? T('I\'ll tell you when you pass a saved place.', '经过收藏的地方时我会提醒你。') : T('Okay, I\'ll stay quiet.', '好的，我不主动提醒了。'));
});

function maybeAlert() {
  if (!alertsOn || !here || navActive() || speechSynthesis.speaking) return;
  const now = Date.now();
  if (now - lastAlertAt < ALERT.gapMs) return;
  const hit = places
    .map((p) => ({ p, d: meters(here, p) }))
    .filter(({ p, d }) => d <= ALERT.radius && !(now - (told[p.id] || 0) < ALERT.quietMs))
    .sort((a, b) => a.d - b.d)[0];
  if (!hit) return;
  told[hit.p.id] = now;
  saveJson('walkTold', told);
  lastAlertAt = now;
  askGo(hit.p, T(`Heads up — ${describe(hit.p, here)} Want to go?`, `提醒你——${describe(hit.p, here)}想去吗？`));
}

// Show "… — go?" with Go / Not now, and say it.
function askGo(p, sentence) {
  askFor = p;
  choose(p, false);
  const d = here ? meters(here, p) : null;
  document.getElementById('ask-text').innerHTML = `<b>${catOf(p.category).icon} ${esc(p.name)}</b><small>${d === null || d < 40 ? T('Right here', '就在旁边') : distText(d)} · ${T('go?', '去看看？')}</small>`;
  document.getElementById('ask-yes').textContent = T('Go', '去');
  document.getElementById('ask-no').textContent = T('Not now', '下次吧');
  document.getElementById('ask-card').hidden = false;
  speak(sentence);
}
function closeAsk() { document.getElementById('ask-card').hidden = true; askFor = null; }
document.getElementById('ask-yes').addEventListener('click', () => { const p = askFor; closeAsk(); if (p) { selected = p; goSelected(); } });
document.getElementById('ask-no').addEventListener('click', () => { closeAsk(); speak(T('Okay.', '好的。')); });

// --- every new position ------------------------------------------------------------------------

let lastListAt = 0;
let lastListHere = null;
onPosition((pos) => {
  meMarker.setLngLat([pos.lng, pos.lat]).addTo(map);
  meEl.classList.toggle('demo', !!pos.demo);
  if (followMe) map.easeTo({ center: [pos.lng, pos.lat], zoom: Math.max(map.getZoom(), 15), duration: 500, padding: { bottom: sheet.offsetHeight - SNAP()[sheetState] } });
  const a = areaAt(pos);
  whereText(`${pos.demo ? '🧪 ' : ''}${a ? a.label : T('New York', '纽约')}${pos.acc && !pos.demo ? ` · ±${Math.round(pos.acc)}m` : ''}`);
  if (!lastListHere || meters(lastListHere, pos) > 15 || Date.now() - lastListAt > 10000) {
    lastListHere = pos;
    lastListAt = Date.now();
    renderList();
  }
  maybeAlert();
});

// --- start ----------------------------------------------------------------------------------------

function setLang(l) {
  lang = l;
  try { localStorage.setItem('walkLang', l); } catch (e) { /* ok */ }
  document.getElementById('lang-btn').textContent = l === 'zh' ? 'EN' : '中';
  document.documentElement.lang = l === 'zh' ? 'zh-CN' : 'en';
  document.getElementById('lang-btn').setAttribute('aria-label', l === 'zh' ? 'Switch to English' : '切换到中文');
  document.querySelector('[data-mode="explore"]').textContent = T('Explore', '逛逛');
  document.querySelector('[data-mode="plan"]').textContent = T('Plan my day', '规划行程');
  document.getElementById('heard').textContent = T('Ask me anything nearby', '点一下，问附近有什么');
  document.querySelector('.sheet-foot a').textContent = T('Desktop planner', '电脑版规划');
  setAlerts(alertsOn);
  renderChips();
  renderList();
  renderPlaceCard();
  if (typeof renderDay === 'function') renderDay();
  if (typeof setVoiceLang === 'function') setVoiceLang();
}
document.getElementById('lang-btn').addEventListener('click', () => {
  setLang(lang === 'zh' ? 'en' : 'zh');
  speak(T('English.', '好的，说中文。'));
});
document.getElementById('loc-source').addEventListener('change', (e) => {
  followMe = true;
  try { localStorage.setItem('walkSource', e.target.value); } catch (er) { /* ok */ }
  useSource(e.target.value);
});
document.querySelectorAll('#start [data-lang]').forEach((b) => b.addEventListener('click', () => {
  document.getElementById('start').hidden = true;
  setLang(b.dataset.lang);
  setSheet('half');
  const src = (() => { try { return localStorage.getItem('walkSource') || 'gps'; } catch (e) { return 'gps'; } })();
  const sel = document.getElementById('loc-source');
  sel.value = src;
  if (sel.value !== src) sel.value = 'gps'; // an old pretend spot that's no longer listed
  useSource(sel.value);
  speak(T('Hi! Ask me what\'s nearby, or just walk — I\'ll tell you when you pass a saved place.', '你好！可以问我附近有什么，或者直接走，经过收藏的地方我会告诉你。'));
}));
setAlerts(alertsOn);
renderChips();
requestAnimationFrame(() => setSheet('half'));
