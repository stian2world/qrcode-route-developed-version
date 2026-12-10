// "Plan my day": line up places before you go. The day starts from home
// (Grove St) — the same timing as the desktop planner: PATH from its
// timetable, real subway trips for the card areas, estimates elsewhere —
// and the same plan (shared when both are opened on this phone).

let planFilter = 'all';

function planStops() { return plan.map((id) => places.find((p) => p.id === id)).filter(Boolean); }

function renderDay() {
  const box = document.getElementById('day');
  document.getElementById('plan-title').textContent = T("Today's plan", '今天的行程');
  document.getElementById('arrange-btn').textContent = T('Arrange', '自动排序');
  document.getElementById('export-btn').textContent = T('Export', '导出');
  document.getElementById('add-title').textContent = T('Add from your saved places', '从收藏里添加');
  const stops = planStops();
  if (!stops.length) {
    box.innerHTML = `<li class="empty">${T('Nothing yet — tap + below, or say “add H Mart to my plan”.', '还没有——点下面的 +，或者说“把 H Mart 加进行程”。')}</li>`;
    drawPins(mode === 'plan' ? [] : lastList);
    return;
  }
  const day = dayFromHome(stops);
  let n = 0;
  box.innerHTML = day.rows.map((r) => {
    if (r.kind === 'home') return `<li class="home"><span class="t">${clock(r.t)}</span><span>🏠 ${r.text === 'Home' ? T('Home', '到家') : T('Leave home', '出门')}</span><span></span></li>`;
    if (r.kind === 'leg') {
      const ride = r.icon === '🚆' || r.icon === '🚇';
      const beBy = ride ? addMin(r.t, -(r.icon === '🚆' ? 3 : 2)) : null;
      return `<li class="${ride ? 'ride' : 'walk'}"><span class="t">${clock(r.t)}</span><span>${r.icon} ${esc(r.text)}${r.minutes ? ` · ${r.minutes} min` : ''}${ride ? `<br><span class="catch">${T(`be there by ${clock(beBy)}`, `${clock(beBy)}前到站`)}</span> ${r.sub ? esc(r.sub) : ''}${r.est ? ' · est.' : ''}` : ''}</span><span></span></li>`;
    }
    n++;
    const p = r.place;
    return `<li class="stop" data-id="${p.id}"><span class="t">${clock(r.t)}</span><span><b>${catOf(p.category).icon} ${esc(p.name)}</b>${T(`until ${clock(r.until)}`, `待到${clock(r.until)}`)}${p.price ? ` · ${esc(p.price)}` : ''}</span>
      <span class="mv"><button type="button" data-mv="-1" data-pid="${p.id}" ${n === 1 ? 'disabled' : ''} aria-label="Earlier">▲</button><button type="button" data-mv="1" data-pid="${p.id}" ${n === stops.length ? 'disabled' : ''} aria-label="Later">▼</button><button type="button" data-rm="${p.id}" aria-label="Remove">✕</button></span></li>`;
  }).join('') + `<li class="home"><span></span><span>${T(`${stops.length} stop${stops.length === 1 ? '' : 's'} · home by ${clock(day.end)}`, `${stops.length}站 · ${clock(day.end)}到家`)}</span><span></span></li>`;
  if (mode === 'plan') drawPins(stops);
}

function renderPlanPick() {
  document.getElementById('plan-chips').innerHTML = chipsHtml(planFilter);
  const from = here || HOME;
  const list = places.filter((p) => inFilter(p, planFilter))
    .map((p) => ({ p, d: meters(from, p) }))
    .sort((a, b) => (plan.includes(b.p.id) - plan.includes(a.p.id)) || a.d - b.d)
    .slice(0, 25);
  document.getElementById('plan-pick').innerHTML = list.map(({ p, d }) => rowHtml(p, d)).join('');
}

document.getElementById('plan-chips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-f]');
  if (!b) return;
  planFilter = b.dataset.f;
  renderPlanPick();
});
document.getElementById('plan-pick').addEventListener('click', onListClick);
document.getElementById('day').addEventListener('click', (e) => {
  const mv = e.target.closest('[data-mv]');
  const rm = e.target.closest('[data-rm]');
  if (mv) {
    const id = mv.dataset.pid;
    const i = plan.indexOf(id);
    const j = i + Number(mv.dataset.mv);
    if (j < 0 || j >= plan.length) return;
    const next = [...plan];
    [next[i], next[j]] = [next[j], next[i]];
    plan = next;
    saveJson('mapPlan', plan);
    saveJson('mapArranged', false);
    afterPlanChange();
    return;
  }
  if (rm) { togglePlan(places.find((p) => p.id === rm.dataset.rm)); return; }
  const row = e.target.closest('[data-id]');
  if (row) choose(places.find((p) => p.id === row.dataset.id), true);
});

function arrange() {
  const stops = planStops();
  if (stops.length < 2) { speak(T('Add at least two places first.', '至少先加两个地方。')); return; }
  plan = bestOrder(stops, startTime()).map((p) => p.id);
  saveJson('mapPlan', plan);
  saveJson('mapArranged', true);
  afterPlanChange();
  const day = dayFromHome(planStops());
  const firstRide = day.rows.find((r) => r.kind === 'leg' && (r.icon === '🚆' || r.icon === '🚇'));
  speak(T(`Done: ${planStops().map((p) => p.name).join(', then ')}. ${firstRide ? `Catch the ${clock(firstRide.t)} ${firstRide.text}. ` : ''}Home by ${clock(day.end)}.`,
    `排好了：${planStops().map((p) => p.name).join('，然后')}。${firstRide ? `赶 ${clock(firstRide.t)} 的 ${firstRide.text}。` : ''}${clock(day.end)}到家。`));
}
document.getElementById('arrange-btn').addEventListener('click', arrange);

// Export: a calendar file (tap → download), plus Google Calendar.
function exportDay() {
  const stops = planStops();
  if (!stops.length) { speak(T('Your plan is empty.', '你的行程还是空的。')); return; }
  const day = dayFromHome(stops);
  const ics = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}00`;
  const txt = (s) => String(s).replace(/[\\,;]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
  const lines = [];
  const ev = [];
  let n = 0;
  for (const r of day.rows) {
    if (r.kind === 'stop') {
      n++;
      ev.push(['BEGIN:VEVENT', `UID:${ics(r.t)}-${n}@nyc-walk`, `DTSTAMP:${ics(new Date())}`, `DTSTART;TZID=America/New_York:${ics(r.t)}`, `DTEND;TZID=America/New_York:${ics(r.until)}`, `SUMMARY:${txt(`${n}. ${r.place.name}`)}`, `LOCATION:${txt(r.place.address || '')}`, 'END:VEVENT'].join('\r\n'));
      lines.push(`${clock(r.t)}  ${n}. ${r.place.name}`);
    } else lines.push(`${clock(r.t)}  ${r.icon || '★'} ${r.text}${r.sub ? ` · ${r.sub}` : ''}`);
  }
  ev.push(['BEGIN:VEVENT', `UID:${ics(day.rows[0].t)}-day@nyc-walk`, `DTSTAMP:${ics(new Date())}`, `DTSTART;TZID=America/New_York:${ics(day.rows[0].t)}`, `DTEND;TZID=America/New_York:${ics(day.end)}`, `SUMMARY:${txt(`NYC day · ${stops.length} stops`)}`, `DESCRIPTION:${txt(lines.join('\n'))}`, 'END:VEVENT'].join('\r\n'));
  const file = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Walkie//EN', ...ev, 'END:VCALENDAR'].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([file], { type: 'text/calendar' }));
  a.download = 'nyc-day.ics';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  speak(T('Your day is in the calendar file — open it to add it.', '行程已经存成日历文件，打开就能加进日历。'));
}
document.getElementById('export-btn').addEventListener('click', exportDay);
