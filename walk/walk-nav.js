// Walking navigation by voice: a route from the free OpenStreetMap foot
// router, then spoken turns ("In 100 meters, turn left onto Main St") as you
// get close to each one, so you can keep the phone in your pocket.
// If the router can't be reached it still guides you "as the crow flies".

const ROUTER = 'https://routing.openstreetmap.de/routed-foot/route/v1/foot';
const NAV = {
  sayAheadM: 90, // "in 100 meters, …"
  turnNowM: 22, // "turn left now"
  arriveM: 25,
  offRouteM: 45, // farther than this from the line = off the route
  rerouteGapMs: 20000,
};

let nav = null; // { dest, coords, steps, i, warned, lastReroute, offSince, demo }
let wakeLock = null;

const navActive = () => !!nav;

async function startNav(p, { demo = false, then = '' } = {}) {
  if (!p) { speak(T('Where to? Pick a place first.', '要去哪里？先选一个地方。')); return; }
  if (!here) { speak(T('I don\'t know where you are yet.', '还不知道你在哪里。')); return; }
  stopNav(true);
  selected = p;
  showNav('⏳', T(`Finding a walking route to ${p.name}…`, `正在找去${p.name}的步行路线…`), '');
  let route = null;
  try { route = await fetchRoute(here, p); } catch (e) { route = null; }
  if (!route) route = straightRoute(here, p);
  nav = { dest: p, ...route, i: 1, warned: -1, lastReroute: Date.now(), offSince: 0, demo, then };
  drawRoute(route.coords);
  fitRoute(route.coords);
  if (typeof setSheet === 'function') setSheet('peek');
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch (e) { /* phone may still sleep */ }
  const total = route.distance;
  const first = route.steps[0];
  speak(T(`Let's go to ${p.name}. ${distText(total)}, about ${minText(total)}. ${first ? first.text : ''}`,
    `我们去${p.name}。${distText(total)}，大约${walkMin(total)}分钟。${first ? first.text : ''}`));
  updateNavCard();
  if (here.demo) demoWalk(route.coords); // pretend location → walk the route for the demo
}

function stopNav(silent) {
  if (!nav) return;
  nav = null;
  clearInterval(demoTimer);
  try { wakeLock?.release(); } catch (e) { /* ok */ }
  wakeLock = null;
  drawRoute([]);
  document.getElementById('nav-card').hidden = true;
  if (!silent) speak(T('Navigation stopped.', '已停止导航。'));
}
document.getElementById('nav-stop').addEventListener('click', () => stopNav(false));

async function fetchRoute(a, b) {
  const url = `${ROUTER}/${a.lng.toFixed(6)},${a.lat.toFixed(6)};${b.lng.toFixed(6)},${b.lat.toFixed(6)}?overview=full&geometries=geojson&steps=true`;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  const r = await fetch(url, { signal: ctl.signal });
  clearTimeout(timer);
  const j = await r.json();
  const route = j.routes && j.routes[0];
  if (!route) return null;
  const steps = route.legs[0].steps.map((s) => ({
    at: { lng: s.maneuver.location[0], lat: s.maneuver.location[1] },
    type: s.maneuver.type,
    modifier: s.maneuver.modifier || '',
    after: s.maneuver.bearing_after,
    name: s.name || '',
    dist: s.distance,
  })).map((s, i, all) => ({ ...s, text: stepText(s, i === 0), icon: stepIcon(s) }));
  return { coords: route.geometry.coordinates, steps, distance: route.distance };
}

// No router: one straight line with a compass direction.
function straightRoute(a, b) {
  const d = meters(a, b);
  const dir = compass(bearing(a, b));
  return {
    coords: [[a.lng, a.lat], [b.lng, b.lat]],
    distance: d,
    straight: true,
    steps: [
      { at: a, type: 'depart', text: T(`Head ${dir}, ${distText(d)} as the crow flies.`, `往${dir}方向走，直线距离${distText(d)}。`), icon: '🧭' },
      { at: { lat: b.lat, lng: b.lng }, type: 'arrive', text: T(`You've arrived at ${b.name}.`, `到了，这里就是${b.name}。`), icon: '🏁' },
    ],
  };
}

function turnWords(mod) {
  const en = { left: 'turn left', right: 'turn right', 'slight left': 'bear left', 'slight right': 'bear right', 'sharp left': 'turn sharp left', 'sharp right': 'turn sharp right', straight: 'go straight', uturn: 'turn around' };
  const zh = { left: '左转', right: '右转', 'slight left': '稍向左走', 'slight right': '稍向右走', 'sharp left': '向左急转', 'sharp right': '向右急转', straight: '直行', uturn: '掉头' };
  return T(en[mod] || 'continue', zh[mod] || '继续走');
}
function stepText(s, first) {
  const onto = s.name ? T(` onto ${s.name}`, `，进入${s.name}`) : '';
  const forD = s.dist > 30 ? T(` for ${distText(s.dist)}`, `，走${distText(s.dist)}`) : '';
  if (s.type === 'depart' || first) return T(`Head ${compass(s.after || 0)}${s.name ? ` on ${s.name}` : ''}${forD}.`, `向${compass(s.after || 0)}出发${s.name ? `，沿着${s.name}` : ''}${forD}。`);
  if (s.type === 'arrive') return T(`You've arrived at ${nav?.dest?.name || selected?.name || 'your destination'}.`, `到了，这里就是${nav?.dest?.name || selected?.name || '目的地'}。`);
  if (s.type === 'roundabout' || s.type === 'rotary') return T(`At the roundabout, take the exit${onto}.`, `在环岛出口出去${onto}。`);
  if (s.type === 'new name' || s.type === 'continue') return s.modifier && s.modifier !== 'straight' ? `${cap(turnWords(s.modifier))}${onto}.` : T(`Keep going${onto}.`, `继续走${onto}。`);
  return `${cap(turnWords(s.modifier))}${onto}${T('.', '。')}`;
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
function stepIcon(s) {
  if (s.type === 'arrive') return '🏁';
  const m = s.modifier || '';
  if (m.includes('uturn')) return '↩️';
  if (m.includes('left')) return m.includes('slight') ? '↖️' : '⬅️';
  if (m.includes('right')) return m.includes('slight') ? '↗️' : '➡️';
  return '⬆️';
}

function drawRoute(coords) {
  const src = map.getSource && map.getSource('route');
  if (src) src.setData({ type: 'FeatureCollection', features: coords.length ? [{ type: 'Feature', geometry: { type: 'LineString', coordinates: coords } }] : [] });
}
function fitRoute(coords) {
  if (!coords.length) return;
  const b = coords.reduce((bb, c) => bb.extend(c), new maplibregl.LngLatBounds(coords[0], coords[0]));
  map.fitBounds(b, { padding: { top: 140, bottom: 230, left: 50, right: 50 }, maxZoom: 17, duration: 700 });
}

function showNav(icon, main, sub) {
  document.getElementById('nav-card').hidden = false;
  document.getElementById('nav-icon').textContent = icon;
  document.getElementById('nav-main').textContent = main;
  document.getElementById('nav-sub').textContent = sub;
}

function remaining() {
  if (!nav || !here) return 0;
  // Distance along the route from the nearest point on it to the end.
  const { k } = nearestOnRoute(here);
  let d = meters(here, { lng: nav.coords[Math.min(k + 1, nav.coords.length - 1)][0], lat: nav.coords[Math.min(k + 1, nav.coords.length - 1)][1] });
  for (let j = k + 1; j < nav.coords.length - 1; j++) d += meters({ lng: nav.coords[j][0], lat: nav.coords[j][1] }, { lng: nav.coords[j + 1][0], lat: nav.coords[j + 1][1] });
  return d;
}

function updateNavCard() {
  if (!nav) return;
  const step = nav.steps[Math.min(nav.i, nav.steps.length - 1)];
  const toStep = here ? meters(here, step.at) : 0;
  const left = remaining();
  showNav(step.icon, step.type === 'arrive' ? T(`${nav.dest.name} ahead`, `前方就是${nav.dest.name}`) : `${distText(toStep)} · ${step.text}`,
    T(`${distText(left)} to go · about ${walkMin(left)} min${nav.straight ? ' · straight-line guide (no route)' : ''}`, `还剩${distText(left)} · 约${walkMin(left)}分钟${nav.straight ? ' · 直线指引（没有路线）' : ''}`));
}

// Closest point of the route line to you: segment index k and distance.
function nearestOnRoute(pos) {
  let best = { k: 0, d: Infinity };
  const kx = Math.cos((pos.lat * Math.PI) / 180) * 111320;
  const ky = 110540;
  for (let k = 0; k < nav.coords.length - 1; k++) {
    const ax = (nav.coords[k][0] - pos.lng) * kx; const ay = (nav.coords[k][1] - pos.lat) * ky;
    const bx = (nav.coords[k + 1][0] - pos.lng) * kx; const by = (nav.coords[k + 1][1] - pos.lat) * ky;
    const vx = bx - ax; const vy = by - ay;
    const t = Math.max(0, Math.min(1, -(ax * vx + ay * vy) / ((vx * vx + vy * vy) || 1)));
    const d = Math.hypot(ax + vx * t, ay + vy * t);
    if (d < best.d) best = { k, d };
  }
  return best;
}

onPosition(async (pos) => {
  if (!nav) return;
  // Arrived?
  if (meters(pos, nav.dest) <= NAV.arriveM) {
    const p = nav.dest;
    const then = nav.then;
    stopNav(true);
    if (then) { speak(T(`You're at ${p.name}. ${then}`, `到${p.name}了。${then}`)); return; }
    speak(T(`You've arrived at ${p.name}. ${p.type ? `It's a ${p.type.toLowerCase()}.` : ''} ${plan.includes(p.id) ? '' : 'Say “add it to my plan” to keep it.'}`,
      `到了，这里就是${p.name}。${p.type ? `这是${catOf(p.category).zh}。` : ''}${plan.includes(p.id) ? '' : '想加进行程就说“加进行程”。'}`));
    return;
  }
  // Next turn: warn ahead, then "now".
  const step = nav.steps[nav.i];
  if (step) {
    const d = meters(pos, step.at);
    if (d <= NAV.turnNowM || (nav.i < nav.steps.length - 1 && d > meters(pos, nav.steps[nav.i + 1].at) && d < 60)) {
      if (step.type !== 'arrive') speak(T(`Now, ${step.text.charAt(0).toLowerCase()}${step.text.slice(1)}`, `现在${step.text}`));
      nav.i++;
      nav.warned = -1;
    } else if (d <= NAV.sayAheadM && nav.warned !== nav.i && step.type !== 'arrive') {
      nav.warned = nav.i;
      speak(T(`In ${Math.round(d / 10) * 10} meters, ${step.text.charAt(0).toLowerCase()}${step.text.slice(1)}`, `前面${Math.round(d / 10) * 10}米，${step.text}`));
    }
  }
  // Off the route for a while → new route.
  if (!nav.straight) {
    const off = nearestOnRoute(pos).d > NAV.offRouteM + (pos.acc || 0) / 2;
    if (off) {
      nav.offSince = nav.offSince || Date.now();
      if (Date.now() - nav.offSince > 8000 && Date.now() - nav.lastReroute > NAV.rerouteGapMs) {
        nav.lastReroute = Date.now();
        speak(T('Finding a new way.', '重新规划路线。'));
        const dest = nav.dest;
        try {
          const r = await fetchRoute(pos, dest);
          if (r && nav && nav.dest === dest) { Object.assign(nav, r, { i: 1, warned: -1, offSince: 0 }); drawRoute(r.coords); }
        } catch (e) { /* keep the old one */ }
      }
    } else nav.offSince = 0;
  }
  updateNavCard();
});
