// ============================================================
//  sentinel.cjs -- a privacy sentinel: finds private information
//  (keys, tokens, passwords, ID and card numbers, phones, emails,
//  addresses, dates of birth, a victim's story next to a name, and
//  the user's own known values) in text or a JSON body before it
//  leaves the computer. No model, no network, no dependencies.
//
//  Vendored from github.com/SiliconRoshiBill/srsentinel; edit there, then sync.
//
//  The rules are data: sentinel-rules.json (a pack with a version),
//  extended or disabled by id with a user file. Per string:
//    keywords (prefilter) -> regex -> validator -> entropy ->
//    context words move the likelihood -> reported when it reaches
//    the rule's threshold -> allow list.
//  Known values (the user's own secrets and identity) are matched by
//  keyed hash; the raw values are never stored.
//
//    loadPack(file?, user?)        -> Pack   { name: 'pack@version', rules }
//    check(value, ctx)             -> Hit[]  ctx { pack, allow, key, known, field }
//    flatten(value)                -> [{ path, value }] every string in a JSON value
//    redact(value, ctx)            -> copy with every finding masked
//    decide(hits, opts)            -> Hit[] with action (+ fp)  opts { permitted, baseline, dest, key }
//    stats(records)                -> { [rule]: counts, precision, demote }
//    allowList(file, extra)        -> Set   ({ "allow": [...] } file + extra values)
//    knownEntry(value, key, label) -> one known value as { hash, kind, n, label }
//    keyedHash(value, key), fingerprint(hit, dest, key), normalize(value)
//    lineHits(entry, ctx), scanJsonl(text, ctx)   read back a JSONL request log
//    mask(value), isText(buffer), entropy(text), expandSample(text)
//
//  Shapes:
//    Rule  { id, mode: shadow|warn|block, likelihood, threshold?, keywords?,
//            regex, flags?, group?, validator?, validator_group?, entropy?,
//            context?: [{ words, window, adjust }], tags?, samples? }
//    Hit   { rule, mode, likelihood, field, masked, pack, hash?, label?,
//            action?: shadowed|warned|blocked|sent anyway|baselined, fp? }
//  A Hit never holds the full value: `masked` is "ab…yz", `hash` is keyed.
// ============================================================
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const LIKELIHOOD = ['very_unlikely', 'unlikely', 'possible', 'likely', 'very_likely'];
const level = (name, fallback) => (LIKELIHOOD.includes(name) ? LIKELIHOOD.indexOf(name) : fallback);

/* ------------------------------------------------------------
 *  Validators: a pack names one; it gets the value (or the
 *  validator_group) and the whole match.
 * ------------------------------------------------------------ */
const digits = (s) => String(s).replace(/\D/g, '');

function luhn(d) {
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2) n = n * 2 > 9 ? n * 2 - 9 : n * 2;
    sum += n;
  }
  return sum % 10 === 0;
}

/* Visa, Mastercard, Amex, Diners, JCB, Discover. */
const CARD_PREFIX = /^(?:4|5[1-5]|2[2-7]|3[47]|3[068]|35|6(?:011|5|4[4-9]))/;
const TOLL_FREE = new Set(['800', '888', '877', '866', '855', '844', '833']);
const ROLE_MAILBOX = new Set(['info', 'help', 'contact', 'support', 'hello', 'press', 'media', 'admin', 'office', 'team', 'jobs', 'careers', 'hr', 'sales',
  'noreply', 'no-reply', 'donate', 'volunteer', 'feedback', 'webmaster', 'privacy', 'legal', 'billing', 'inquiries', 'enquiries', 'newsletter', 'git']);
/* Capitalized words that open a title or an organization, not a person. */
const NOT_A_NAME = new Set(['The', 'This', 'That', 'These', 'Our', 'We', 'My', 'Your', 'His', 'Her', 'Their', 'A', 'An', 'In', 'On', 'At', 'For', 'And', 'But', 'If', 'When',
  'Help', 'Reach', 'Home', 'Safe', 'Police', 'Department', 'County', 'City', 'State', 'New', 'Los', 'San', 'United', 'Domestic', 'Sexual', 'National', 'Victim', 'Victims']);
const PLACEHOLDER = /^(?:\*+|•+|x{4,}|\[redacted\]|<[^>]*>|\$\{[^}]*\}|\.{3,})$/i;

const VALIDATORS = {
  luhn: (v) => { const d = digits(v); return d.length >= 13 && d.length <= 19 && CARD_PREFIX.test(d) && luhn(d); },
  aba: (v) => {
    const d = digits(v);
    const sum = [...d].reduce((acc, c, i) => acc + Number(c) * [3, 7, 1][i % 3], 0);
    return d.length === 9 && sum > 0 && sum % 10 === 0;
  },
  iban: (v) => {
    const s = String(v).replace(/\s/g, '').toUpperCase();
    const n = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
    return s.length >= 15 && s.length <= 34 && BigInt(n) % 97n === 1n;
  },
  cn_id: (v) => {
    const w = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
    return '10X98765432'[w.reduce((acc, k, i) => acc + k * Number(v[i]), 0) % 11] === v[17].toUpperCase();
  },
  jwt: (v) => { try { return Boolean(JSON.parse(Buffer.from(v.split('.')[0], 'base64url').toString()).alg); } catch { return false; } },
  phone_us: (v) => { const d = digits(v).slice(-10); return /^[2-9]\d\d[2-9]/.test(d) && !TOLL_FREE.has(d.slice(0, 3)); },
  email_private: (v) => {
    const [local, domain] = v.toLowerCase().split('@');
    return !ROLE_MAILBOX.has(local) && !/\.(?:png|jpe?g|gif|svg|webp|pdf|mp4|mov)$/.test(domain) && !/(?:^|\.)example\.(?:com|org|net)$/.test(domain);
  },
  person_name: (v) => !v.split(' ').some((w) => NOT_A_NAME.has(w)),
  /* "password: x" always; "password is x" only when x has a digit or a symbol */
  password_value: (v, m) => !PLACEHOLDER.test(v) && (/[:=：]/.test(m[1]) || /[^\p{L}]/u.test(v.replace(/[.!?。！？]+$/, ''))),
};

/* Shannon entropy, bits per character. */
function entropy(text) {
  const s = [...String(text)];
  const freq = new Map();
  for (const c of s) freq.set(c, (freq.get(c) || 0) + 1);
  return [...freq.values()].reduce((h, n) => h - (n / s.length) * Math.log2(n / s.length), 0);
}

/* ------------------------------------------------------------
 *  The pack: data in, compiled rules out.
 * ------------------------------------------------------------ */
const DEFAULT_PACK = path.join(__dirname, 'sentinel-rules.json');

function compile(r) {
  return { ...r, re: new RegExp(r.regex, `g${(r.flags || '').replace('g', '')}`), keys: (r.keywords || []).map((k) => k.toLowerCase()),
    base: level(r.likelihood, 2), min: level(r.threshold, 2), context: [].concat(r.context || []) };
}

/* user: { disable: [id], rules: [{ id, ...fields }] } -- a known id
 * takes the given fields (e.g. { id: 'phone-us', mode: 'warn' }); a
 * new id is a new rule. */
function loadPack(file = DEFAULT_PACK, user = {}) {
  const pack = JSON.parse(fs.readFileSync(file, 'utf8'));
  const byId = new Map(pack.rules.map((r) => [r.id, r]));
  for (const r of user.rules || []) byId.set(r.id, { ...byId.get(r.id), ...r });
  for (const id of user.disable || []) byId.delete(id);
  return { name: `${pack.pack}@${pack.version}`, rules: [...byId.values()].filter((r) => r.regex).map(compile) };
}

let defaultPack;
const packOf = (ctx) => ctx.pack || (defaultPack ||= loadPack());

/* ------------------------------------------------------------
 *  Values: normalize, hash, allow, mask.
 * ------------------------------------------------------------ */
/* Numbers compare by digits (a leading US 1 dropped); text by lower case. */
function normalize(value) {
  const s = String(value).trim();
  if (/^[\d\s().+-]+$/.test(s) && digits(s).length >= 7) {
    const d = digits(s);
    return `#${d.length === 11 && d[0] === '1' ? d.slice(1) : d}`;
  }
  return s.replace(/\s+/g, ' ').toLowerCase();
}

const keyedHash = (value, key) => crypto.createHmac('sha256', String(key)).update(normalize(value)).digest('hex').slice(0, 16);

/* The values never to flag: `{ "allow": [...] }` in file (if any), plus extra (e.g. the user's own email). */
function allowList(file, extra = []) {
  let listed = [];
  try { listed = [].concat(JSON.parse(fs.readFileSync(file, 'utf8')).allow || []); } catch { /* no file, no list */ }
  return new Set([...listed, ...extra].filter((s) => typeof s === 'string' && s.trim()).map(normalize));
}

function mask(value) {
  const s = [...String(value)];
  if (s.length <= 4) return `${s[0] || ''}…`;
  if (s.length <= 8) return `${s[0]}…${s[s.length - 1]}`;
  return `${s.slice(0, 2).join('')}…${s.slice(-2).join('')}`;
}

/* Valid UTF-8 with no NUL byte counts as text. */
const isText = (data) => !data.includes(0) && Buffer.from(data.toString('utf8')).equals(data);

/* ------------------------------------------------------------
 *  Known values: the user's own secrets and identity, kept only
 *  as keyed hashes. A number is matched by its digits, a phrase by
 *  its words, anything else as one token.
 * ------------------------------------------------------------ */
function knownEntry(value, key, label = '') {
  const n = normalize(value);
  const kind = n.startsWith('#') ? 'digits' : n.includes(' ') ? 'phrase' : 'token';
  return { hash: keyedHash(value, key), kind, n: kind === 'phrase' ? n.split(' ').length : 1, label };
}

function* candidates(text, kinds) {
  if (kinds.has('digits')) for (const m of text.matchAll(/[+(]?\d[\d\s().-]{5,40}\d/g)) yield m[0];
  if (kinds.has('token')) {
    for (const t of text.split(/\s+/)) {
      const c = t.replace(/^["'`(<[{]+|["'`)>\]},;.!?:]+$/g, '');
      if (c.length >= 6) yield c;
      yield* c.split(/["'`,;()<>[\]{}=:@/?&#]+/).filter((p) => p.length >= 6 && p !== c);
    }
  }
  const words = kinds.phrases.size ? text.split(/\s+/).filter(Boolean) : [];
  for (const n of kinds.phrases) for (let i = 0; i + n <= words.length; i++) yield words.slice(i, i + n).join(' ').replace(/[.,!?;:]+$/, '');
}

function* knownFindings(text, known, key) {
  if (!known?.length || !key) return;
  const byHash = new Map(known.map((k) => [k.hash, k]));
  const kinds = new Set(known.map((k) => k.kind));
  kinds.phrases = new Set(known.filter((k) => k.kind === 'phrase').map((k) => k.n));
  for (const c of candidates(text, kinds)) {
    const hit = byHash.get(keyedHash(c, key));
    if (hit) yield { rule: { id: 'known-value', mode: 'block' }, value: c, whole: c, likelihood: 4, label: hit.label, pack: 'known' };
  }
}

/* ------------------------------------------------------------
 *  Finding: one string, every rule.
 * ------------------------------------------------------------ */
const pick = (m, group) => (Array.isArray(group) ? group.map((g) => m[g]).find(Boolean) : group ? m[group] : m[0]);

function likelihoodAt(rule, m, lower) {
  let l = rule.base;
  for (const c of rule.context) {
    const w = c.window || 50;
    const near = lower.slice(Math.max(0, m.index - w), m.index + m[0].length + w);
    if ((c.words || []).some((word) => near.includes(word.toLowerCase()))) l += c.adjust || 0;
  }
  return Math.max(0, Math.min(4, l));
}

function* ruleFindings(text, pack) {
  const lower = text.toLowerCase();
  for (const rule of pack.rules) {
    if (rule.keys.length && !rule.keys.some((k) => lower.includes(k))) continue;
    for (const m of text.matchAll(rule.re)) {
      const value = pick(m, rule.group);
      if (!value) continue;
      if (rule.validator && !VALIDATORS[rule.validator]?.(rule.validator_group ? m[rule.validator_group] : value, m)) continue;
      if (rule.entropy && entropy(value) < rule.entropy) continue;
      const l = likelihoodAt(rule, m, lower);
      if (l >= rule.min) yield { rule, value, whole: m[0], likelihood: l, pack: pack.name };
    }
  }
}

function* findings(text, ctx) {
  const allow = ctx.allow || new Set();
  for (const f of [...knownFindings(text, ctx.known, ctx.key), ...ruleFindings(text, packOf(ctx))]) {
    if (!allow.has(normalize(f.value)) && !allow.has(normalize(f.whole))) yield f;
  }
}

function walk(v, field, visit) {
  if (typeof v === 'string') return visit(v, field || 'body');
  if (Array.isArray(v)) return v.map((x, i) => walk(x, `${field}[${i}]`, visit));
  if (!v || typeof v !== 'object' || Buffer.isBuffer(v)) return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, field ? `${field}.${k}` : k, visit)]));
}

/* Every string in a JSON value with its path ("files[1].text"). */
function flatten(value, field = '') {
  const out = [];
  walk(value, field, (s, p) => out.push({ path: p, value: s }));
  return out;
}

function check(value, ctx = {}) {
  const hits = new Map();
  for (const { path: field, value: text } of flatten(value, ctx.field || '')) {
    for (const f of findings(text, ctx)) {
      const hit = { rule: f.rule.id, mode: f.rule.mode, likelihood: LIKELIHOOD[f.likelihood], field, masked: mask(f.value), pack: f.pack,
        ...(ctx.key ? { hash: keyedHash(f.value, ctx.key) } : {}), ...(f.label ? { label: f.label } : {}) };
      hits.set(`${hit.rule}|${field}|${hit.masked}|${hit.hash}`, hit);
    }
  }
  return [...hits.values()];
}

/* A copy with every finding's span masked and the rest kept. */
function redact(value, ctx = {}) {
  return walk(value, '', (text) => {
    let out = text;
    for (const f of findings(text, ctx)) out = out.split(f.whole).join(f.whole.split(f.value).join(mask(f.value)));
    return out;
  });
}

/* ------------------------------------------------------------
 *  Deciding, fingerprints and the precision a rule earns.
 * ------------------------------------------------------------ */
const fingerprint = (hit, dest, key) => keyedHash(`${hit.rule}\u0000${hit.hash || hit.masked}\u0000${dest || ''}`, key);

/* permitted: rule ids let through for this one send; baseline: the
 * fingerprints the user already said may go to dest. */
function decide(hits, { permitted = new Set(), baseline = new Set(), dest = '', key } = {}) {
  return hits.map((h) => {
    const fp = key ? fingerprint(h, dest, key) : undefined;
    const action = h.mode === 'shadow' ? 'shadowed' : baseline.has(fp) ? 'baselined' : h.mode === 'warn' ? 'warned'
      : permitted.has(h.rule) ? 'sent anyway' : 'blocked';
    return { ...h, action, ...(fp ? { fp } : {}) };
  });
}

const wentOut = (hits) => !hits.some((h) => h.action === 'blocked');

/* records: decided hits as written down (with `why` on a bypass).
 * precision = 1 - false positives / hits; a block rule with 5+ hits
 * under 0.8 should drop to warn. */
function stats(records) {
  const out = {};
  for (const r of records) {
    const s = out[r.rule] ||= { mode: r.mode, hits: 0, blocked: 0, warned: 0, shadowed: 0, 'sent anyway': 0, baselined: 0, 'false-positive': 0, 'test-data': 0, 'send-once': 0 };
    s.hits++;
    if (r.action in s) s[r.action]++;
    if (r.why in s) s[r.why]++;
  }
  for (const s of Object.values(out)) {
    s.precision = Math.round((1 - s['false-positive'] / s.hits) * 100) / 100;
    s.demote = s.mode === 'block' && s.hits >= 5 && s.precision < 0.8;
  }
  return out;
}

/* ------------------------------------------------------------
 *  Reading back a JSONL request log.
 * ------------------------------------------------------------ */
/* One logged request { url, sent, sentinel? }: the hits recorded when
 * it was sent, else what the rules find now in its URL path and body
 * (lines written before the sentinel, or before a newer rule). */
function lineHits(e, ctx = {}) {
  if (e.sentinel?.length) return e.sentinel;
  let route = e.url || '';
  try { const u = new URL(route); route = u.pathname + u.search; } catch { /* keep as is */ }
  return [...check(route, { ...ctx, field: 'url' }), ...check(e.sent, { ...ctx, field: '' })];
}

/* The lines whose request went out carrying hits the user would see
 * (shadow hits are left out). n is the 0-based line number. */
function scanJsonl(text, ctx = {}) {
  const out = [];
  String(text).split('\n').filter(Boolean).forEach((l, n) => {
    let entry;
    try { entry = JSON.parse(l); } catch { return; }
    const hits = lineHits(entry, ctx).filter((h) => h.mode !== 'shadow');
    if (hits.length && wentOut(hits)) out.push({ n, entry, hits });
  });
  return out;
}

/* Pack samples: {} is dropped, {x*N} / {alnum*N} repeat, so no sample
 * in the pack looks like a live key. */
const ALNUM = 'aB3dE5gH7jK9mN2pQ4sT6vW8yZ0bC1fGhJ4kL6nP8rS0uX2zD5';
function expandSample(text) {
  return String(text).replace(/\{\}/g, '').replace(/\{(\w+)\*(\d+)\}/g, (_, ch, n) => (ch === 'alnum' ? ALNUM.repeat(4).slice(0, Number(n)) : ch.repeat(Number(n))));
}

module.exports = { LIKELIHOOD, VALIDATORS, loadPack, check, flatten, redact, decide, wentOut, stats, allowList, knownEntry, keyedHash, fingerprint, normalize,
  lineHits, scanJsonl, mask, isText, entropy, expandSample };
