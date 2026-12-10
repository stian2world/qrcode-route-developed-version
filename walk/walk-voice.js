// Talking to Walkie, in English or Chinese (tap 中文 / English at the top).
// Tap the mic, say one thing, it answers out loud (through your earphones).
//
//   what's nearby? / 附近有什么？
//   any food nearby? / 附近有什么好吃的？ (parks 公园, museums 博物馆, cafés 甜品,
//        markets 超市, theaters 剧院, shopping 购物, something fun 好玩的,
//        something to see 好看的)
//   the second one / 第二个 · next / 下一个 · tell me more / 介绍一下
//   take me there / 带我去 · take me to H Mart / 带我去 H Mart
//   add it to my plan / 加进行程 · what's my plan / 我的行程
//   how far? / 还有多远 · where am I / 我在哪 · stop / 停止导航
//   be quiet / 别提醒了 · tell me when I pass things / 提醒我 · repeat / 再说一遍

const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
let listening = false;
const micBtn = document.getElementById('mic');
const heardEl = document.getElementById('heard');

function setVoiceLang() { if (rec) { try { rec.abort(); } catch (e) { /* ok */ } rec = null; listening = false; micBtn.classList.remove('on'); } }

micBtn.addEventListener('click', () => {
  if (!Rec) {
    heardEl.textContent = T('Voice needs Chrome (Android) or Safari (iPhone).', '语音需要安卓的 Chrome 或 iPhone 的 Safari。');
    return;
  }
  if (listening) { try { rec.stop(); } catch (e) { /* ok */ } return; }
  speechSynthesis.cancel();
  rec = new Rec();
  rec.lang = lang === 'zh' ? 'zh-CN' : 'en-US';
  rec.interimResults = true;
  rec.maxAlternatives = 5;
  rec.continuous = false; // one question per tap
  rec.onstart = () => { listening = true; micBtn.classList.add('on'); heardEl.textContent = T('Listening…', '在听…'); };
  rec.onresult = (e) => {
    const r = e.results[e.results.length - 1];
    const alts = [...r].map((a) => a.transcript.trim()).filter(Boolean);
    heardEl.textContent = r.isFinal ? `“${alts[0]}”` : `${alts[0]}…`;
    if (r.isFinal) handle(pickAlt(alts));
  };
  rec.onerror = (e) => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') heardEl.textContent = T('Microphone is blocked — allow it in the browser settings.', '麦克风被拒绝了，请在浏览器设置里允许。');
    else if (e.error === 'no-speech') heardEl.textContent = T('I didn\'t hear anything — tap and try again.', '没听到声音，再点一下试试。');
  };
  rec.onend = () => { listening = false; micBtn.classList.remove('on'); };
  try { rec.start(); } catch (e) { /* already running */ }
});

// --- understanding --------------------------------------------------------------------

const CAT_WORDS = [
  ['fun', /好玩|玩的|有趣|有意思|something fun|fun things|\bfun\b|things to do|entertain/],
  ['see', /好看|看的|景点|风景|sights?|things to see|sightseeing|attractions?/],
  ['cafe', /甜品|甜点|咖啡|奶茶|蛋糕|面包|cafe|café|coffee|dessert|bakery|bakeries|sweet|bubble tea|boba|tea/],
  ['food', /好吃|吃的|吃饭|餐厅|饭店|美食|饿|food|eat|restaurant|lunch|dinner|breakfast|hungry/],
  ['market', /超市|市场|水果|买菜|菜市场|market|grocery|groceries|supermarket|fruit|trader joe/],
  ['park', /公园|花园|绿地|park|garden|green/],
  ['museum', /博物馆|美术馆|展览|museum|gallery|galleries|exhibit/],
  ['theater', /剧院|电影|演出|剧场|话剧|音乐剧|theater|theatre|movie|cinema|show|broadway/],
  ['shop', /购物|逛街|商场|买东西|shop|store|mall/],
];
const ORD = { first: 0, one: 0, '1st': 0, 第一: 0, second: 1, two: 1, '2nd': 1, 第二: 1, third: 2, three: 2, '3rd': 2, 第三: 2, fourth: 3, four: 3, 第四: 3, fifth: 4, five: 4, 第五: 4, 第1: 0, 第2: 1, 第3: 2, 第4: 3, 第5: 4 };

function clean(t) {
  return t.toLowerCase().replace(/[，。？！、,.?!]/g, ' ').replace(/\b(please|can you|could you|hey|ok|okay|um|uh)\b|请|帮我|一下|吗|呢|啊|吧/g, ' ').replace(/\s+/g, ' ').trim();
}

function pickAlt(alts) {
  // Prefer the guess that reads like something we understand.
  let best = alts[0]; let bestS = -1;
  alts.forEach((a, i) => {
    const t = clean(a);
    let s = -i * 0.3;
    if (CAT_WORDS.some(([, re]) => re.test(t))) s += 1;
    if (/nearby|near me|around|附近|周围|旁边|take me|带我|怎么走|导航|plan|行程|schedule|日程|stop|停止|多远|where|哪/.test(t)) s += 1.5;
    if (findByName(t.replace(/^(take me to|go to|navigate to|带我去|我想去|去)\s*/, ''))) s += 1;
    if (s > bestS) { bestS = s; best = a; }
  });
  return best;
}

function handle(raw) {
  const t = clean(raw);
  if (!t) return;

  // Language
  if (/说中文|中文|speak chinese|in chinese/.test(t) && lang !== 'zh') { setLang('zh'); return speak('好的，说中文。'); }
  if (/说英文|英文|英语|speak english|in english/.test(t) && lang !== 'en') { setLang('en'); return speak('Okay, English.'); }

  // The two modes
  if (/plan (my|the) day|plan mode|planning|规划|计划|排行程模式/.test(t) && !/\badd\b|arrange|加|排/.test(t)) { setMode('plan'); return speak(T('Plan my day. Add places, then say “arrange my day”.', '规划行程。先加地方，再说“帮我排一下”。')); }
  if (/explore|look around|wander|逛逛|随便走走|探索/.test(t)) { setMode('explore'); return tellNearby('all'); }
  if (/arrange|organi[sz]e|帮我排|排一下|安排|排序/.test(t)) { setMode('plan'); return arrange(); }
  if (/^export|google calendar|导出|存进日历|放进日历/.test(t)) { setMode('plan'); return speak(T('Tap “Export” to save your day to the calendar.', '点“导出”就能把行程存进日历。')); }

  // Navigation control
  if (/^(stop|cancel|end)( (the )?(navigation|route|directions))?$|停止|结束导航|不去了|取消导航/.test(t)) return navActive() ? stopNav(false) : speak(T('We\'re not navigating.', '现在没有在导航。'));
  if (/how far|how long|还有多远|多远|多久|还要走多久|到了吗/.test(t)) return howFar();
  if (/repeat|say (it|that) again|再说一遍|重复|没听清/.test(t)) return speak(lastSpoken.text || T('Nothing yet.', '还没说过话。'));
  if (/where am i|我在哪|这是哪/.test(t)) return whereAmI();

  // Alerts on / off
  if (/be quiet|stop telling|stop alerts|mute|安静|别提醒|不要提醒|别说话|关掉提醒/.test(t)) { setAlerts(false); return speak(T('Okay, I\'ll stay quiet until you ask.', '好的，我先不主动提醒了。')); }
  if (/tell me when|turn on alerts|remind me|提醒我|打开提醒/.test(t)) { setAlerts(true); return speak(T('I\'ll tell you when you pass a saved place.', '经过收藏的地方时我会提醒你。')); }

  // Plan
  if (/^(add|put|save)\b|add (it|this|that)|to my (plan|schedule|calendar|list)|加进|加入|加到|添加|放进|放到|收藏这个/.test(t)) {
    const named = t.replace(/^(add|put|save)\s+/, '').replace(/\s*(to|into|in) (my |the )?(plan|schedule|calendar|list|day).*$/, '').replace(/加进.*|加入.*|加到.*|放进.*|放到.*|添加/g, '').trim();
    const p = (!named || /^(it|this|that|this one|that one|it's|its|us|here|这个|这里|那个|它)$/.test(named)) ? selected : (findByName(named) || selected);
    return addToPlan(p);
  }
  if (/^(what'?s|what is|read|tell me)( on| in)? (my |the )?(plan|schedule)$|^(my )?(plan|schedule)$|我的行程|行程里有什么|今天去哪|今天的行程/.test(t)) return readPlan();

  // "the second one" / "第二个" / "next"
  const ord = t.match(/\b(first|second|third|fourth|fifth|one|two|three|four|five|1st|2nd|3rd)\b|第[一二三四五1-5]/);
  if (/^(next|next one|another|下一个|换一个|还有呢|别的)$/.test(t)) return pickFromList(listCursor + 1);
  if (ord && lastList.length && t.length < 30 && !/take me|带我/.test(t)) return pickFromList(ORD[ord[0]] ?? 0);

  // Walk me there
  const go = t.match(/^(?:take me to|bring me to|navigate to|directions to|how do i get to|go to|walk me to|带我去|我要去|我想去|导航去|导航到|怎么去|去)\s*(.+)$/);
  if (go && !/^(there|it|that|this|这里|那里|那儿|这儿|它)$/.test(go[1])) {
    const p = findByName(go[1]);
    if (p) { choose(p, false); return goSelected(); }
    // "go to a park" → the nearest of that kind
    const kind = CAT_WORDS.find(([, re]) => re.test(go[1]));
    if (kind) { const r = nearby(kind[0], 1)[0]; if (r) { choose(r.p, false); return goSelected(); } }
    return speak(T(`I couldn't find ${go[1]} in your places.`, `你的收藏里找不到“${go[1]}”。`));
  }
  if (/take me there|go there|let'?s go|navigate|directions|how do i get there|^yes|^sure|好的去|带我去|带我过去|怎么走|导航|去那里|去这里|走吧|出发|^去吧|^好$/.test(t)) {
    const p = askFor || selected || lastList[0] || null;
    if (!p) return speak(T('Where to? Ask me what\'s nearby first.', '去哪里？先问我附近有什么。'));
    if (typeof closeAsk === 'function') closeAsk();
    if (!selected || selected.id !== p.id) choose(p, false);
    return goSelected();
  }
  if (/^(no|not now|nope|later)\b|不用|不去|下次|算了/.test(t) && askFor) { closeAsk(); return speak(T('Okay.', '好的。')); }

  // Tell me more
  const askKind = CAT_WORDS.some(([, re]) => re.test(t));
  if (!askKind && /tell me (more|about)|more about|what is it|what'?s there|介绍|是什么|怎么样|详细/.test(t)) {
    return selected ? speak(describe(selected, here)) : speak(T('Ask me what\'s nearby first.', '先问我附近有什么吧。'));
  }

  // What's nearby (optionally of a kind)
  const kind = CAT_WORDS.find(([, re]) => re.test(t));
  if (kind || /nearby|near me|around (me|here)|close by|what'?s (here|around)|附近|周围|旁边|这边有什么|有什么/.test(t)) return tellNearby(kind ? kind[0] : 'all');

  // A place name on its own
  const p = findByName(t);
  if (p) { choose(p, true); return; }

  speak(T('Sorry, I didn\'t get that. Try “what\'s nearby?” or “take me there”.', '没听懂。可以说“附近有什么好吃的”或者“带我去”。'));
}

// --- answers -------------------------------------------------------------------------

function tellNearby(f) {
  if (!here) return speak(T('I don\'t know where you are yet.', '还不知道你在哪里。'));
  if (mode !== 'explore') setMode('explore');
  setFilter(f);
  const rows = nearby(f, 3);
  const g = GROUPS[f] || CATS.find((c) => c.id === f);
  const what = f === 'all' ? T('saved places', '收藏的地方') : T(g.enMany, g.zhMany);
  if (!rows.length) return speak(T(`You don't have any ${what} saved yet.`, `你还没有收藏${what}。`));
  const near = rows.filter((r) => r.d < 1500);
  if (!near.length) {
    const r = rows[0];
    selected = r.p;
    renderList();
    return speak(T(`No ${what} close by. The nearest is ${r.p.name}, ${distText(r.d)} away. Say “take me there” to go.`, `附近没有${what}。最近的是${r.p.name}，${distText(r.d)}远。想去就说“带我去”。`));
  }
  selected = near[0].p;
  listCursor = 0;
  renderList();
  const say1 = near.map((r, i) => T(`${i + 1}: ${r.p.name}, ${minText(r.d)}`, `第${i + 1}个，${r.p.name}，走路${minText(r.d)}`)).join(T('. ', '；'));
  speak(T(`${near.length === 1 ? 'One' : near.length} ${what} near you. ${say1}. Say “the second one”, “tell me more” or “take me there”.`,
    `你附近有${near.length}个${what}。${say1}。可以说“第二个”、“介绍一下”或者“带我去”。`));
}

function pickFromList(i) {
  if (!lastList.length) return speak(T('Ask me what\'s nearby first.', '先问我附近有什么吧。'));
  listCursor = Math.min(i, lastList.length - 1);
  const p = lastList[listCursor];
  choose(p, false);
  speak(`${describe(p, here)}${travelSentence()} ${T('Say “take me there” or “add it to my plan”.', '可以说“带我去”或者“加进行程”。')}`);
}

function howFar() {
  if (navActive()) {
    const left = remaining();
    return speak(T(`${distText(left)} to ${nav.dest.name}, about ${minText(left)}.`, `离${nav.dest.name}还有${distText(left)}，大约${walkMin(left)}分钟。`));
  }
  if (selected && here) { const d = meters(here, selected); return speak(T(`${selected.name} is ${distText(d)} away, about ${minText(d)}.`, `${selected.name}在${distText(d)}外，走路大约${walkMin(d)}分钟。`)); }
  speak(T('Pick a place first.', '先选一个地方。'));
}

function whereAmI() {
  if (!here) return speak(T('I don\'t know yet.', '还不知道。'));
  const a = areaAt(here);
  const r = nearby('all', 1)[0];
  speak(T(`You're ${a ? `in ${a.label}` : 'in New York'}${r ? `, ${distText(r.d)} from ${r.p.name}` : ''}.`, `你在${a ? a.label : '纽约'}${r ? `，离${r.p.name}${distText(r.d)}` : ''}。`));
}

function readPlan() {
  const stops = plan.map((id) => places.find((p) => p.id === id)).filter(Boolean);
  if (!stops.length) return speak(T('Your plan is empty.', '你的行程还是空的。'));
  speak(T(`${stops.length} stop${stops.length === 1 ? '' : 's'} today: ${stops.map((p, i) => `${i + 1}, ${p.name}`).join('. ')}.`, `今天有${stops.length}站：${stops.map((p, i) => `第${i + 1}站，${p.name}`).join('；')}。`));
}

// --- finding a place by name (English or Chinese, mis-heard is okay) -------------------------

function norm(s) { return String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9一-鿿 ]/g, ' ').replace(/\s+/g, ' ').trim(); }
function grams(s) { const t = ` ${s.replace(/ /g, '')} `; const m = new Map(); for (let i = 0; i < t.length - 1; i++) m.set(t.slice(i, i + 2), (m.get(t.slice(i, i + 2)) || 0) + 1); return m; }
function sim(a, b) {
  const A = grams(a); const B = grams(b); let both = 0; let tot = 0;
  for (const [k, n] of A) { both += Math.min(n, B.get(k) || 0); tot += n; }
  for (const n of B.values()) tot += n;
  return tot ? (2 * both) / tot : 0;
}
function findByName(said) {
  const q = norm(said.replace(/^(the|a|an) /, ''));
  if (!q || q.replace(/ /g, '').length < 2) return null;
  let best = null;
  for (const p of places) {
    const name = norm(p.name);
    if (!name) continue;
    let s = sim(q, name);
    const zh = name.replace(/[^一-鿿]/g, '');
    const qzh = q.replace(/[^一-鿿]/g, '');
    if (qzh.length >= 2 && zh.includes(qzh)) s = Math.max(s, 0.95);
    const qw = q.split(' ').filter((w) => w.length > 2);
    const nw = name.split(' ');
    if (qw.length) s = Math.max(s, (qw.filter((w) => nw.some((x) => x.startsWith(w))).length / qw.length) * 0.9);
    if (here) s += Math.max(0, 0.08 - meters(here, p) / 50000); // nearer places win ties
    if (!best || s > best.s) best = { p, s };
  }
  return best && best.s >= 0.55 ? best.p : null;
}
