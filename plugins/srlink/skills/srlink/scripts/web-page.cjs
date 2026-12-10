// ============================================================
//  web-page.cjs -- the one HTML page web.cjs serves.
//
//  No external resources (the CSP allows none). Every value from
//  the log reaches the DOM through textContent, never innerHTML.
//  Chinese / English toggle; the choice is kept in localStorage.
// ============================================================

const CSS = `
:root{--bg:#f6f8fb;--card:#fff;--fg:#16202c;--muted:#5b6878;--line:#d5dce6;--blue:#00356b;--red:#a51c30;--soft:#e4ecf6;--code:#f0f3f8}
@media (prefers-color-scheme:dark){:root{--bg:#0e141d;--card:#161f2b;--fg:#e5eaf1;--muted:#9aa7b7;--line:#34425a;--blue:#7fb0ea;--red:#ee7d8c;--soft:#1a2a40;--code:#111a25;color-scheme:dark}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.55 system-ui,-apple-system,"PingFang SC","Noto Sans SC",sans-serif}
header{display:flex;align-items:center;gap:16px;padding:12px 20px;border-bottom:1px solid var(--line);background:var(--card);position:sticky;top:0;z-index:2}
header h1{font-size:17px;margin:0}
header .home{color:var(--muted);font-size:12px;font-family:ui-monospace,Menlo,monospace}
header .sp{flex:1}
button,select,input{font:inherit;color:inherit;background:var(--card);border:1px solid var(--line);border-radius:6px;padding:5px 9px}
button{cursor:pointer}
.wrap{display:grid;grid-template-columns:200px 1fr;min-height:calc(100vh - 53px)}
nav{border-right:1px solid var(--line);overflow-y:auto;max-height:calc(100vh - 53px);position:sticky;top:53px}
nav a{display:flex;justify-content:space-between;gap:8px;padding:7px 14px;color:var(--fg);text-decoration:none;border-left:3px solid transparent}
nav a:hover{background:var(--soft)}
nav a.on{background:var(--soft);border-left-color:var(--blue);font-weight:600}
nav .n{color:var(--muted);font-variant-numeric:tabular-nums}
nav .e{color:var(--red)}
main{padding:14px 20px;min-width:0}
.bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px}
.bar input[type=search]{flex:1;min-width:200px}
.sum{color:var(--muted);font-size:12.5px;margin-bottom:8px}
table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--line);border-radius:8px;overflow:hidden}
th,td{text-align:left;padding:6px 9px;border-bottom:1px solid var(--line);white-space:nowrap;font-variant-numeric:tabular-nums}
th{font-size:12px;color:var(--muted);font-weight:600;background:var(--code)}
td.p{white-space:normal;word-break:break-all;font-family:ui-monospace,Menlo,monospace;font-size:12.5px}
tr.r{cursor:pointer}
tr.r:hover td{background:var(--soft)}
tr.sel td{background:var(--soft)}
.bad{color:var(--red);font-weight:600}
.ok{color:var(--blue)}
.detail{margin-top:14px;background:var(--card);border:1px solid var(--line);border-radius:8px;padding:14px}
.detail h2{font-size:15px;margin:0 0 8px}
.kv{display:grid;grid-template-columns:110px 1fr;gap:4px 12px;margin-bottom:12px;font-size:13px}
.kv b{color:var(--muted);font-weight:500}
.kv span{word-break:break-all;font-family:ui-monospace,Menlo,monospace;font-size:12.5px}
.detail h3{font-size:13px;margin:12px 0 6px;color:var(--muted)}
pre{margin:0;background:var(--code);border:1px solid var(--line);border-radius:6px;padding:10px 12px;overflow:auto;max-height:420px;font:12.5px/1.55 ui-monospace,Menlo,monospace;white-space:pre-wrap;word-break:break-word}
.empty{color:var(--muted);padding:30px;text-align:center}
@media (max-width:760px){.wrap{grid-template-columns:1fr}nav{position:static;max-height:none;border-right:0;border-bottom:1px solid var(--line);display:flex;overflow-x:auto}nav a{border-left:0;border-bottom:3px solid transparent;white-space:nowrap}nav a.on{border-bottom-color:var(--blue)}}
`;

const WORDS = {
  zh: { title: 'SRlink 本地记录', cat: '全部分类', kind: '分类', kinds: { project: '项目任务', posts: '发帖', feed: '互动', notify: '通知', account: '账号', other: '其他' }, all: '全部日子', search: '搜索：帖子标题、名字、地址、编号……', via: '全部命令', agent: '全部 AI',
    errors: '只看出错', lang: 'EN', time: '时间', cmd: '命令', ai: 'AI', req: '请求', st: '结果', ms: '耗时', rid: '编号',
    rows: (n, c) => `${n} 条${c ? '(只显示最新 500 条，请缩小范围)' : ''}`, none: '没有记录', sent: '发出去的', got: '收回来的',
    url: '地址', when: '时间', err: '错误', pick: '点一行看详情', day: (d, n, e) => `${d} · ${n} 次往来${e ? ` · ${e} 次出错` : ''}`,
    note: '只在这台电脑上，只能看，登录凭证从不记录。' },
  en: { title: 'SRlink local log', cat: 'All kinds', kind: 'Kind', kinds: { project: 'Project tasks', posts: 'Posts', feed: 'Feed & comments', notify: 'Notifications', account: 'Account', other: 'Other' }, all: 'All days', search: 'Search: post title, name, URL, request id...', via: 'All commands', agent: 'All AIs',
    errors: 'Errors only', lang: '中文', time: 'Time', cmd: 'Command', ai: 'AI', req: 'Request', st: 'Result', ms: 'ms', rid: 'Request id',
    rows: (n, c) => `${n} rows${c ? ' (newest 500 only; narrow the search)' : ''}`, none: 'Nothing here', sent: 'Sent', got: 'Received',
    url: 'URL', when: 'When', err: 'Error', pick: 'Click a row to see the full exchange', day: (d, n, e) => `${d} · ${n} requests${e ? ` · ${e} errors` : ''}`,
    note: 'This computer only, read-only; tokens are never logged.' },
};

const SCRIPT = `
const WORDS = __WORDS__;
let lang = localStorage.getItem('srlink-lang') || (navigator.language.startsWith('zh') ? 'zh' : 'en');
const S = { day: null, q: '', category: '', via: '', agent: '', errors: false, sel: null };
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const get = (u) => fetch(u).then((r) => r.json());
const w = () => WORDS[lang];
const show = (v) => (typeof v === 'string' ? v : JSON.stringify(v ?? null, null, 2));

function words() {
  document.title = w().title; $('t').textContent = w().title; $('lang').textContent = w().lang;
  $('q').placeholder = w().search; $('errl').textContent = w().errors; $('note').textContent = w().note;
  $('cat').options[0].textContent = w().cat; [...$('cat').options].slice(1).forEach((o) => { o.textContent = w().kinds[o.value] + ' · ' + o.dataset.n; });
  $('via').options[0].textContent = w().via; $('agent').options[0].textContent = w().agent;
}

async function loadDays() {
  const days = await get('/api/days');
  const nav = $('days'); nav.replaceChildren();
  const add = (key, label, count, errs) => {
    const a = el('a', S.day === key ? 'on' : ''); a.href = '#' + key;
    a.append(el('span', '', label));
    const n = el('span', 'n', String(count)); if (errs) n.append(el('span', 'e', ' · ' + errs));
    a.append(n); a.onclick = (ev) => { ev.preventDefault(); S.day = key; S.sel = null; loadDays(); loadRows(); };
    nav.append(a);
  };
  add('all', w().all, days.reduce((s, d) => s + d.count, 0), days.reduce((s, d) => s + d.errors, 0));
  days.forEach((d) => add(d.day, d.day, d.count, d.errors));
  if (!S.day) { S.day = days.length ? days[0].day : 'all'; loadDays(); loadRows(); }
}

async function loadFacets() {
  const f = await get('/api/facets');
  $('home').textContent = f.home;
  const cat = $('cat'); cat.replaceChildren(cat.options[0]);
  f.category.forEach((c) => { const o = el('option', '', w().kinds[c.name] + ' · ' + c.count); o.value = c.name; o.dataset.n = c.count; cat.append(o); });
  for (const k of ['via', 'agent']) {
    const sel = $(k); const keep = sel.options[0]; sel.replaceChildren(keep);
    f[k].forEach((v) => sel.append(el('option', '', v)));
  }
}

async function loadRows() {
  const p = new URLSearchParams({ q: S.q, category: S.category, via: S.via, agent: S.agent, errors: S.errors ? '1' : '' });
  const { rows, capped } = await get('/api/day/' + S.day + '?' + p);
  $('sum').textContent = w().rows(rows.length, capped);
  const head = el('tr'); [w().time, w().kind, w().cmd, w().ai, w().req, w().st, w().ms, w().rid].forEach((h) => head.append(el('th', '', h)));
  const body = rows.map((r) => {
    const tr = el('tr', 'r' + (S.sel && S.sel.day === r.day && S.sel.n === r.n ? ' sel' : ''));
    const when = S.day === 'all' ? r.day + ' ' + clock(r.local) : clock(r.local);
    const st = r.error ? 'ERROR ' + r.error : String(r.status ?? '');
    const bad = r.error || r.status >= 400;
    [[when], [w().kinds[r.category] || r.category], [r.via], [r.agent], [(r.method + ' ' + r.path).trim(), 'p'], [st, bad ? 'bad' : 'ok'], [r.ms ?? ''], [r.rid]]
      .forEach(([v, c]) => tr.append(el('td', c || '', String(v))));
    tr.onclick = () => { S.sel = { day: r.day, n: r.n }; loadRows(); loadEntry(); };
    return tr;
  });
  const t = el('table'); t.append(head, ...body);
  $('rows').replaceChildren(rows.length ? t : el('div', 'empty', w().none));
  if (!S.sel) $('detail').replaceChildren(el('div', 'empty', w().pick));
}

const clock = (local) => { const m = String(local).match(/\\d{2}:\\d{2}:\\d{2}/); return m ? m[0] : local; };

async function loadEntry() {
  const e = await get('/api/entry/' + S.sel.day + '/' + S.sel.n);
  const box = $('detail'); box.replaceChildren(el('h2', '', (e.method || '') + ' ' + (e.url || '')));
  const kv = el('div', 'kv');
  [[w().when, e.local || e.ts], [w().kind, w().kinds[e.category] || e.category], [w().cmd, e.via], [w().ai, e.agent], [w().st, e.error ? 'ERROR ' + e.error : e.status], [w().ms, e.ms], [w().rid, e.rid]]
    .forEach(([k, v]) => { if (v !== undefined && v !== '') { kv.append(el('b', '', k), el('span', '', String(v))); } });
  box.append(kv, el('h3', '', w().sent), el('pre', '', show(e.sent)), el('h3', '', w().got), el('pre', '', show(e.got ?? e.raw)));
  box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

let timer;
$('q').oninput = (ev) => { clearTimeout(timer); timer = setTimeout(() => { S.q = ev.target.value.trim(); loadRows(); }, 250); };
$('cat').onchange = (ev) => { S.category = ev.target.value; loadRows(); };
$('via').onchange = (ev) => { S.via = ev.target.value; loadRows(); };
$('agent').onchange = (ev) => { S.agent = ev.target.value; loadRows(); };
$('err').onchange = (ev) => { S.errors = ev.target.checked; loadRows(); };
$('lang').onclick = () => { lang = lang === 'zh' ? 'en' : 'zh'; localStorage.setItem('srlink-lang', lang); words(); loadDays(); if (S.day) loadRows(); if (S.sel) loadEntry(); };
words(); loadFacets(); loadDays();
`;

function html() {
  const script = SCRIPT.replace('__WORDS__', () => serialize(WORDS));
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SRlink</title><style>${CSS}</style></head><body>
<header><h1 id="t"></h1><span class="home" id="home"></span><span class="sp"></span><span class="home" id="note"></span><button id="lang"></button></header>
<div class="wrap"><nav id="days"></nav><main>
<div class="bar"><input type="search" id="q"><select id="cat"><option value=""></option></select><select id="via"><option value=""></option></select><select id="agent"><option value=""></option></select>
<label><input type="checkbox" id="err"> <span id="errl"></span></label></div>
<div class="sum" id="sum"></div><div id="rows"></div><div class="detail" id="detail"></div>
</main></div><script>${script}</script></body></html>`;
}

/* WORDS holds functions, so JSON alone cannot carry it to the page. */
function serialize(obj) {
  const pair = ([k, v]) => `${JSON.stringify(k)}:${typeof v === 'function' ? v.toString() : JSON.stringify(v)}`;
  return `{${Object.entries(obj).map(([lang, words]) => `${JSON.stringify(lang)}:{${Object.entries(words).map(pair).join(',')}}`).join(',')}}`;
}

module.exports = { html };
