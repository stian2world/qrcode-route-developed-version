// Travel times for Walkie — the same logic as the planner (map/map-day.js):
// real PATH timetable (config.js), real MTA trips for the card areas
// (map/routes.js + subway.js), estimates elsewhere. Copied here so the walk
// page doesn't need the planner's screen.

function milesBetween(a, b) {
  const t = (x) => (x * Math.PI) / 180;
  const h = Math.sin(t(b.lat - a.lat) / 2) ** 2 + Math.cos(t(a.lat)) * Math.cos(t(b.lat)) * Math.sin(t(b.lng - a.lng) / 2) ** 2;
  return 7917.6 * Math.asin(Math.sqrt(h));
}
function walkMinutes(a, b) {
  return Math.max(1, Math.round(milesBetween(a, b) * 1.25 / 3 * 60));
}
function areaOf(p) {
  return AREAS.find((a) => insidePoly([p.lng, p.lat], a.poly))?.id || null;
}
const dayStart = '';

const DWELL = { food: 60, cafe: 30, market: 25, shop: 30, park: 45, museum: 90, theater: 150, other: 30 }; // minutes at a stop
const GROVE = { name: 'Grove St', lat: 40.7194, lng: -74.0430 };
const HOME_TO_GROVE = 4;
// PATH stations in Manhattan on the 33rd St line, minutes from Grove St.
const PATH_NY = [
  { name: 'Christopher St', lat: 40.7330, lng: -74.0069, ride: 8 },
  { name: '9th St', lat: 40.7342, lng: -73.9988, ride: 10 },
  { name: '14th St', lat: 40.7374, lng: -73.9969, ride: 12 },
  { name: '23rd St', lat: 40.7429, lng: -73.9928, ride: 14 },
  { name: '33rd St', lat: 40.7491, lng: -73.9882, ride: 17 },
];


// --- time helpers -------------------------------------------------------

function addMin(d, m) {
  return new Date(d.getTime() + m * 60000);
}

function clock(d) {
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

function startTime() {
  const now = new Date();
  if (dayStart) {
    const [h, m] = dayStart.split(':').map(Number);
    const d = new Date(now);
    d.setHours(h, m, 0, 0);
    return d;
  }
  const d = addMin(now, 5 - (now.getMinutes() % 5));
  d.setSeconds(0, 0);
  return d;
}

// Next PATH train at or after `t` (timetable rows: [first, last, every]).
function nextPath(name, t) {
  const tt = TIMETABLES[name];
  const rows = Array.isArray(tt) ? tt : tt.rows;
  const now = t.getHours() * 60 + t.getMinutes() + t.getSeconds() / 60;
  const mins = [];
  for (const [a, b, every] of rows) {
    const [ah, am] = a.split(':').map(Number);
    const [bh, bm] = b.split(':').map(Number);
    for (let m = ah * 60 + am; m <= bh * 60 + bm; m += every) mins.push(m);
  }
  let dep = mins.find((m) => m >= now - 0.01);
  if (dep === undefined) dep = mins[0] + 1440; // after the last train: first one tomorrow
  const d = new Date(t);
  d.setHours(Math.floor(dep / 60), dep % 60, 0, 0); // also right on clock-change days
  return { depart: d, estimated: !Array.isArray(tt) && !!tt.estimated };
}

// --- real routes for the five card areas ---------------------------------
// map/routes.js has the real trip from home to each card's place (PATH +
// subway, with the MTA schedule in subway.js). A stop inside one of those
// areas uses it; anything else is PATH + an estimate.

function serviceDayOf(d) {
  const day = d.getDay();
  return day === 0 ? 'Sunday' : day === 6 ? 'Saturday' : 'Weekday';
}

function atMin(base, m) {
  const d = new Date(base);
  d.setHours(Math.floor(m / 60), Math.round(m % 60), 0, 0);
  return d;
}

function runLegs(legs, start) {
  let t = new Date(start);
  const out = [];
  for (const leg of legs) {
    if (leg.type === 'walk') {
      out.push({ t, icon: '🚶', minutes: leg.minutes, text: leg.text });
      t = addMin(t, leg.minutes);
    } else if (leg.type === 'path') {
      const { depart, estimated } = nextPath(leg.timetable, t);
      const arr = addMin(depart, leg.ride);
      out.push({ t: depart, end: arr, icon: '🚆', text: `PATH ${leg.from} → ${leg.to}`, sub: `arrive ${clock(arr)}`, est: estimated });
      t = arr;
    } else if (leg.type === 'subway') {
      const trips = (typeof SUBWAY_LEGS !== 'undefined' && SUBWAY_LEGS[leg.leg]?.[serviceDayOf(t)]) || [];
      const now = t.getHours() * 60 + t.getMinutes() + t.getSeconds() / 60;
      const hit = trips.find(([m]) => m >= now - 0.01);
      let depart;
      let ride = leg.ride;
      let route = leg.lines;
      let est = false;
      if (hit) {
        depart = atMin(t, hit[0]);
        ride = hit[1];
        route = hit[2].endsWith('X') ? `${hit[2].slice(0, -1)} express` : hit[2];
      } else {
        depart = addMin(t, leg.every / 2);
        est = true;
      }
      const arr = addMin(depart, ride);
      out.push({ t: depart, end: arr, icon: '🚇', text: `${route} train ${leg.from} → ${leg.to}`, sub: `arrive ${clock(arr)}`, est });
      t = arr;
    }
  }
  return { legs: out, arrive: t };
}

function cardRoute(p) {
  if (typeof DESTINATIONS === 'undefined' || p === HOME) return null;
  const id = areaOf(p);
  return id ? DESTINATIONS.find((d) => d.id === id) : null;
}

// --- getting from A to B --------------------------------------------------

function inNJ(p) {
  const nj = LAND.features.find((f) => f.properties.state === 'NJ');
  const polys = nj.geometry.type === 'MultiPolygon' ? nj.geometry.coordinates : [nj.geometry.coordinates];
  return polys.some((poly) => insidePoly([p.lng, p.lat], poly[0]));
}

// Walk if it's short, otherwise the subway (estimate: ~10 min walking and
// waiting + ~3 min a mile). No transit API, so these are marked "est.".
function shortHop(a, b) {
  const walk = walkMinutes(a, b);
  if (walk <= 20) return { icon: '🚶', minutes: walk, text: `Walk to ${b.name || 'Home'}` };
  return { icon: '🚇', minutes: Math.round(10 + milesBetween(a, b) * 3), text: `Subway to ${b.name}`, est: true };
}

function bestStation(p) {
  // Far away (Queens, Brooklyn…): ride to 33rd St, the big subway hub.
  if (milesBetween(PATH_NY[4], p) > 3) return { s: PATH_NY[4], hop: shortHop(PATH_NY[4], p) };
  return PATH_NY.map((s) => ({ s, hop: shortHop(s, p) })).sort((x, y) => (x.s.ride + x.hop.minutes) - (y.s.ride + y.hop.minutes))[0];
}

// Legs from `a` to `b` leaving at `t`: [{ t, icon, text, sub, est }], arrive.
function trip(a, b, t) {
  const legs = [];
  // Home → a place in a card area: the real route, then the last bit.
  const goRoute = a === HOME && cardRoute(b);
  if (goRoute) {
    const r = runLegs(goRoute.go, t);
    const end = { lat: goRoute.lat, lng: goRoute.lng };
    const hop = shortHop(end, b);
    return { legs: [...r.legs, { t: r.arrive, ...hop }], arrive: addMin(r.arrive, hop.minutes) };
  }
  // A place in a card area → home: to its station, then the real route.
  const backRoute = b === HOME && cardRoute(a);
  if (backRoute) {
    const st = backRoute.backStation;
    const hop = shortHop(a, { ...st });
    const r = runLegs([...backRoute.back, ...(backRoute.home || BACK_TO_HOME)], addMin(t, hop.minutes));
    return { legs: [{ t, ...hop, text: `${hop.icon === '🚶' ? 'Walk' : 'Subway'} to ${st.name}` }, ...r.legs], arrive: r.arrive };
  }
  const aNJ = a === HOME || inNJ(a);
  const bNJ = b === HOME || inNJ(b);
  if (aNJ === bNJ) { // same side of the Hudson
    const hop = shortHop(a, b === HOME ? { ...HOME, name: 'Home' } : b);
    legs.push({ t, ...hop });
    return { legs, arrive: addMin(t, hop.minutes) };
  }
  if (aNJ) { // over to New York on the PATH
    const toGrove = a === HOME ? HOME_TO_GROVE : walkMinutes(a, GROVE);
    legs.push({ t, icon: '🚶', minutes: toGrove, text: 'Walk to Grove St PATH' });
    const { s, hop } = bestStation(b);
    const { depart, estimated } = nextPath('GROVE_TO_33RD', addMin(t, toGrove));
    const off = addMin(depart, s.ride);
    legs.push({ t: depart, end: off, icon: '🚆', text: `PATH Grove St → ${s.name}`, sub: `arrive ${clock(off)}`, est: estimated });
    legs.push({ t: off, ...hop });
    return { legs, arrive: addMin(off, hop.minutes) };
  }
  // back to New Jersey
  const { s, hop } = bestStation(a);
  legs.push({ t, ...hop, text: `${hop.icon === '🚶' ? 'Walk' : 'Subway'} to ${s.name} PATH` });
  const { depart, estimated } = nextPath('TWENTY_THIRD_TO_GROVE', addMin(t, hop.minutes));
  const off = addMin(depart, s.ride);
  legs.push({ t: depart, end: off, icon: '🚆', text: `PATH ${s.name} → Grove St`, sub: `arrive ${clock(off)}`, est: estimated });
  const last = b === HOME ? HOME_TO_GROVE : walkMinutes(GROVE, b);
  legs.push({ t: off, icon: '🚶', minutes: last, text: b === HOME ? 'Walk home' : `Walk to ${b.name}` });
  return { legs, arrive: addMin(off, last) };
}

// --- the whole day --------------------------------------------------------

function scheduleDay(stops, start) {
  const rows = [{ t: start, kind: 'home', text: 'Leave home' }];
  let t = start;
  let here = HOME;
  let travel = 0;
  let penalty = 0;
  for (const p of stops) {
    const tr = trip(here, p, t);
    tr.legs.forEach((l) => rows.push({ ...l, kind: 'leg' }));
    travel += (tr.arrive - t) / 60000;
    const stay = DWELL[p.category] ?? 30;
    rows.push({ t: tr.arrive, kind: 'stop', place: p, until: addMin(tr.arrive, stay) });
    penalty += mealPenalty(p, tr.arrive);
    t = addMin(tr.arrive, stay);
    here = p;
  }
  const back = trip(here, HOME, t);
  back.legs.forEach((l) => rows.push({ ...l, kind: 'leg' }));
  travel += (back.arrive - t) / 60000;
  rows.push({ t: back.arrive, kind: 'home', text: 'Home' });
  return { rows, travel, end: back.arrive, score: travel + penalty };
}

function mealPenalty(p, t) {
  const m = t.getHours() * 60 + t.getMinutes();
  const away = (lo, hi) => (m < lo ? lo - m : m > hi ? m - hi : 0);
  if (p.category === 'food') return 0.6 * Math.min(away(690, 840), away(1050, 1230));
  if (p.category === 'cafe') return 0.15 * away(840, 1020);
  return 0;
}


function* permutations(list) {
  if (list.length <= 1) { yield list; return; }
  for (let i = 0; i < list.length; i++) {
    const rest = [...list.slice(0, i), ...list.slice(i + 1)];
    for (const p of permutations(rest)) yield [list[i], ...p];
  }
}

// Best order for a set of stops (same rule as the planner's "Arrange my day").
function bestOrder(stops, start) {
  if (stops.length < 2) return stops;
  if (stops.length <= 7) {
    let best = null;
    for (const order of permutations(stops)) {
      const s = scheduleDay(order, start);
      if (!best || s.score < best.score) best = { order, score: s.score };
    }
    return best.order;
  }
  const left = [...stops];
  const order = [];
  let at = HOME;
  while (left.length) { left.sort((x, y) => milesBetween(at, x) - milesBetween(at, y)); at = left.shift(); order.push(at); }
  return order;
}

// The day from home, leaving now — late at night it starts with the first train.
function dayFromHome(stops) {
  const day = scheduleDay(stops, startTime());
  const [home0, walk0, ride0] = day.rows;
  if (walk0?.kind === 'leg' && ride0?.kind === 'leg' && walk0.minutes && ride0.t - walk0.t > (walk0.minutes + 90) * 60000) {
    const newStart = addMin(ride0.t, -walk0.minutes);
    day.travel -= (newStart - walk0.t) / 60000;
    home0.t = walk0.t = newStart;
  }
  return day;
}

// From where you are now (or from home when you're near Grove St) to `p`.
// { walkMin, transit: { legs, arrive, minutes, catchText } | null }
function travelTo(from, p) {
  const atHome = meters(from, HOME) < 500;
  const a = atHome ? HOME : { lat: from.lat, lng: from.lng, name: T('you', '你') };
  const walk = walkMinutes(from, p);
  const now = new Date();
  let transit = null;
  try {
    const tr = trip(a, p, now);
    const rides = tr.legs.filter((l) => l.icon === '🚆' || l.icon === '🚇');
    if (rides.length) {
      const first = rides[0];
      const before = tr.legs[tr.legs.indexOf(first) - 1];
      transit = {
        legs: tr.legs,
        arrive: tr.arrive,
        minutes: Math.round((tr.arrive - now) / 60000),
        // A real timetable time → "catch the 7:52 PM PATH"; a guess → just "take the subway".
        catchText: first.est && first.icon === '🚇' && !first.end
          ? T('Take the subway', '坐地铁')
          : T(`Catch the ${clock(first.t)} ${first.text}`, `赶 ${clock(first.t)} 的 ${first.text}`),
        // Short label for the card: "12:40 PM PATH" / "Subway".
        chip: first.est && first.icon === '🚇' && !first.end
          ? T('Subway', '地铁')
          : `${clock(first.t)} ${/PATH/.test(first.text) ? 'PATH' : T('train', '车')}`,
        leaveBy: before && before.icon === '🚶' ? addMin(first.t, -(before.minutes || 0) - 2) : first.t,
        est: rides.some((r) => r.est) || tr.legs.some((l) => l.est),
        firstStop: stationFor(first),
      };
    }
  } catch (e) { console.warn('trip', e); }
  return { walkMin: walk, transit };
}

// Where a ride starts, if we know the station (so we can walk you there).
function stationFor(leg) {
  const m = leg.text.match(/PATH (.+?) →/);
  if (m) {
    if (/Grove/.test(m[1])) return { name: 'Grove St PATH', lat: 40.7194, lng: -74.0430 };
    const s = PATH_NY.find((x) => x.name === m[1]);
    if (s) return { name: `${s.name} PATH`, lat: s.lat, lng: s.lng };
  }
  return null;
}
