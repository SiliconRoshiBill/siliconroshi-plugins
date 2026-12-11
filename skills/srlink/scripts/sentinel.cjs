// ============================================================
//  sentinel.cjs -- a privacy sentinel: finds private information
//  (keys, passwords, ID and card numbers, phones, emails, addresses,
//  dates of birth, a victim's story next to a name) in text or a
//  JSON body before it leaves the computer. No model, no network,
//  no dependencies: a table of rules.
//
//  Vendored from github.com/SiliconRoshiBill/srsentinel; edit there, then sync.
//
//    check(value, { field, allow })   -> Hit[]   (walks JSON, reports the field path)
//    scrub(value, allow)              -> copy with every finding masked
//    decide(hits, permitted)          -> Hit[] with action
//    allowList(file, extra)           -> Set     ({ "allow": [...] } file + extra values)
//    lineHits(entry, allow)           -> Hit[] of one logged request { url, sent, sentinel? }
//    scanJsonl(text, allow)           -> [{ n, entry, hits }] lines whose request went out with hits
//    mask(value), isText(buffer)
//
//  Levels: block (the caller should not send) and warn (send, tell
//  the user). Never flagged: values in the allow list, public hotlines
//  (911, 988, toll-free 1-800/888/877/866/855/844/833), role mailboxes
//  of organizations (info@, help@, contact@ ...), example.com.
//
//  Shapes:
//    Rule  { id, level: 'block'|'warn', re (global), keep?(m), value?(m) }
//    Hit   { rule, level, field, masked, action? }
//          action: 'blocked' | 'warned' | 'sent anyway'
//  A Hit never holds the full value: `masked` is "ab…yz".
// ============================================================
'use strict';

const fs = require('fs');

/* ------------------------------------------------------------
 *  Checks the rules lean on.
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
const isCard = (s) => { const d = digits(s); return d.length >= 13 && d.length <= 19 && CARD_PREFIX.test(d) && luhn(d); };

/* ABA routing number checksum. */
function isRouting(s) {
  const d = digits(s);
  if (d.length !== 9) return false;
  const sum = [...d].reduce((acc, c, i) => acc + Number(c) * [3, 7, 1][i % 3], 0);
  return sum > 0 && sum % 10 === 0;
}

/* China resident ID checksum (ISO 7064 MOD 11-2). */
function isChinaId(s) {
  const w = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
  const sum = w.reduce((acc, k, i) => acc + k * Number(s[i]), 0);
  return '10X98765432'[sum % 11] === s[17].toUpperCase();
}

/* A US number that is not toll-free and has real area/exchange codes. */
const TOLL_FREE = new Set(['800', '888', '877', '866', '855', '844', '833']);
function isPrivatePhone(m) {
  const d = digits(m[0]).slice(-10);
  return /^[2-9]\d\d[2-9]/.test(d) && !TOLL_FREE.has(d.slice(0, 3));
}

const ROLE_MAILBOX = new Set(['info', 'help', 'contact', 'support', 'hello', 'press', 'media', 'admin', 'office', 'team', 'jobs', 'careers', 'hr', 'sales',
  'noreply', 'no-reply', 'donate', 'volunteer', 'feedback', 'webmaster', 'privacy', 'legal', 'billing', 'inquiries', 'enquiries', 'newsletter', 'git']);
const FILE_TLD = /\.(?:png|jpe?g|gif|svg|webp|pdf|mp4|mov)$/i;
function isPrivateEmail(m) {
  const [local, domain] = m[0].toLowerCase().split('@');
  return !ROLE_MAILBOX.has(local) && !FILE_TLD.test(domain) && !/(?:^|\.)example\.(?:com|org|net)$/.test(domain);
}

/* Capitalized words that open a title or an organization, not a person. */
const NOT_A_NAME = new Set(['The', 'This', 'That', 'These', 'Our', 'We', 'My', 'Your', 'His', 'Her', 'Their', 'A', 'An', 'In', 'On', 'At', 'For', 'And', 'But', 'If', 'When',
  'Help', 'Reach', 'Home', 'Safe', 'Police', 'Department', 'County', 'City', 'State', 'New', 'Los', 'San', 'United', 'Domestic', 'Sexual', 'National', 'Victim', 'Victims']);
const isPersonName = (name) => !name.split(' ').some((w) => NOT_A_NAME.has(w));

const placeholder = (v) => /^(?:\*+|•+|x{4,}|\[redacted\]|<[^>]*>|\$\{[^}]*\}|\.{3,})$/i.test(v);

/* ------------------------------------------------------------
 *  The rule table. One row per pattern; rows may share an id
 *  (the id is what --sentinel-ok names).
 * ------------------------------------------------------------ */
const NUM_LABEL = '(?:\\s*(?:number|no\\.?|#))?\\s*[:#]?\\s*';
const capFirst = (w) => `[${w[0].toUpperCase()}${w[0]}]${w.slice(1)}`;
const VICTIM_EN = ['victims?', 'assaulted', 'abused', 'raped', 'trafficked', 'stalked', 'beaten', 'kidnapped', 'abducted', 'molested', 'harassed', 'domestic violence', 'sexual assault', 'overdosed'].map(capFirst).join('|');
const NAME_EN = '[A-Z][a-z]+(?: [A-Z][a-z]+){1,2}';
const VICTIM_ZH = '受害|被打|被殴打|家暴|家庭暴力|性侵|强奸|被拐|拐卖|失踪|被跟踪|骚扰|自杀|轻生';
const SURNAME = '王李张刘陈杨黄赵吴周徐孙马朱胡郭林罗郑梁谢宋唐韩冯邓曹彭曾肖董袁潘蒋蔡杜叶程苏魏吕沈姚卢姜崔钟谭陆汪廖贾夏邹孟熊秦邱薛闫雷侯龙陶黎贺顾毛郝龚邵钱严覃戴孔汤';
const NAME_ZH = `[${SURNAME}][\\u4e00-\\u9fa5]{1,2}`;

const RULES = [
  { id: 'private-key', level: 'block', re: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/g },
  { id: 'srlink-token', level: 'block', re: /\bsrl_[A-Za-z0-9_-]{16,}/g },
  { id: 'api-key', level: 'block', re: /\bsk-(?:proj-|ant-[a-z0-9]+-)?[A-Za-z0-9_-]{20,}/g },
  { id: 'github-token', level: 'block', re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})/g },
  { id: 'slack-token', level: 'block', re: /\bxox[bpas]-[A-Za-z0-9-]{10,}/g },
  { id: 'aws-key', level: 'block', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { id: 'stripe-key', level: 'block', re: /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}/g },
  { id: 'cloudflare-token', level: 'block', re: /\b(?:cloudflare|cf)[\w-]{0,12}(?:token|key)\s*[:=]\s*["']?([A-Za-z0-9_-]{37,40})\b/gi },
  { id: 'jwt', level: 'block', re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g },
  /* "password: x" always; "password is x" only when x has a digit or a symbol */
  { id: 'password', level: 'block', re: /(?:password|passwd|passcode|密码)\s*(is|是|为|[:=：])\s*["'“]?([^\s"'”,;，。]{4,64})/gi,
    keep: (m) => !placeholder(m[2]) && (/[:=：]/.test(m[1]) || /[^\p{L}]/u.test(m[2].replace(/[.!?。！？]+$/, ''))), value: (m) => m[2] },
  { id: 'ssn', level: 'block', re: /(?<![\w-])(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}(?![\w-])/g },
  { id: 'ssn', level: 'block', re: /\b(?:SSN|social security)(?: number| no\.?| #)?\s*(?:is)?\s*[:#]?\s*(\d{9})\b/gi },
  { id: 'card', level: 'block', re: /(?<![\w-])\d(?:[ -]?\d){12,18}(?![\w-])/g, keep: (m) => isCard(m[0]) },
  { id: 'bank-account', level: 'block',
    re: new RegExp(`\\b(?:routing|ABA|RTN)\\b${NUM_LABEL}(\\d{9})\\b[\\s\\S]{0,120}?\\b(?:account|acct)\\b${NUM_LABEL}(\\d{4,17})\\b|\\b(?:account|acct)\\b${NUM_LABEL}(\\d{4,17})\\b[\\s\\S]{0,120}?\\b(?:routing|ABA|RTN)\\b${NUM_LABEL}(\\d{9})\\b`, 'gi'),
    keep: (m) => isRouting(m[1] || m[4]), value: (m) => m[2] || m[3] },

  { id: 'phone', level: 'warn', re: /(?<![\w/=.+-])(?:\+?1[ .-]?)?(?:\(\d{3}\)|\d{3})[ .-]?\d{3}[ .-]?\d{4}(?![\w/-]|\.\w)/g, keep: isPrivatePhone },
  { id: 'phone', level: 'warn', re: /(?<![\w/=.+-])(?:\+?86[ -]?)?1[3-9]\d{9}(?![\w/-]|\.\w)/g },
  { id: 'email', level: 'warn', re: /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){0,8}\.[A-Za-z]{2,24}/g, keep: isPrivateEmail },
  { id: 'address', level: 'warn', re: /\b\d{1,6}\s+(?:[A-Z][A-Za-z'.-]*\s+){1,4}(?:Street|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Lane|Ln|Court|Ct|Way|Place|Pl|Terrace|Circle|Parkway|Pkwy|Highway|Hwy|(?:St|Dr)(?!\.?\s+[A-Z][a-z]))\b/g },
  { id: 'address', level: 'warn', re: /[一-龥]{2,12}(?:路|街|大道|巷|弄)\d+号/g },
  { id: 'birth-date', level: 'warn',
    re: /(?:\bDOB\b|\bD\.O\.B\.?|date of birth|birth ?date|\bborn(?: on)?|birthday|出生日期|出生于|生日)\s*(?:is|是)?\s*[:：]?\s*(\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? \d{1,2},? \d{4})/gi },
  { id: 'id-number', level: 'warn',
    re: /(?:passport|护照|driver'?s? licen[cs]e|身份证|ID (?:card )?(?:number|no\.?|#)|A-number|alien (?:registration )?number|green card)(?:\s*(?:number|no\.?|#|号码?))?\s*(?:is|是)?\s*[:：#]?\s*((?=[A-Z0-9-]*\d)[A-Z0-9][A-Z0-9-]{5,19})/gi },
  { id: 'id-number', level: 'warn', re: /\bA-?\d{3}-?\d{3}-?\d{2,3}\b/g },
  { id: 'id-number', level: 'warn', re: /(?<![\w-])[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?![\w-])/g, keep: (m) => isChinaId(m[0]) },
  { id: 'victim-story', level: 'warn',
    re: new RegExp(`\\b(${NAME_EN})\\b[^.!?\\n]{0,60}?\\b(?:${VICTIM_EN})\\b|\\b(?:${VICTIM_EN})\\b[^.!?\\n]{0,60}?\\b(${NAME_EN})\\b`, 'g'),
    keep: (m) => isPersonName(m[1] || m[2]), value: (m) => m[1] || m[2] },
  { id: 'victim-story', level: 'warn', re: new RegExp(`(${NAME_ZH})[^。！？\\n]{0,15}?(?:${VICTIM_ZH})|(?:${VICTIM_ZH})[^。！？\\n]{0,15}?(${NAME_ZH})`, 'g'),
    value: (m) => m[1] || m[2] },
];

/* ------------------------------------------------------------
 *  Allow list, masking, and the walk over a JSON body.
 * ------------------------------------------------------------ */
/* Numbers compare by digits (a leading US 1 dropped); text by lower case. */
function allowKey(s) {
  const d = digits(s);
  if (d.length >= 7) return `#${d.length === 11 && d[0] === '1' ? d.slice(1) : d}`;
  return String(s).trim().toLowerCase();
}

/* The values never to flag: `{ "allow": [...] }` in file (if any), plus extra (e.g. the user's own email). */
function allowList(file, extra = []) {
  let listed = [];
  try { listed = [].concat(JSON.parse(fs.readFileSync(file, 'utf8')).allow || []); } catch { /* no file, no list */ }
  return new Set([...listed, ...extra].filter((s) => typeof s === 'string' && s.trim()).map(allowKey));
}

function mask(value) {
  const s = [...String(value)];
  if (s.length <= 4) return `${s[0] || ''}…`;
  if (s.length <= 8) return `${s[0]}…${s[s.length - 1]}`;
  return `${s.slice(0, 2).join('')}…${s.slice(-2).join('')}`;
}

/* Each rule's matches in one string that are neither excused nor allowed. */
function* findings(text, allow) {
  for (const rule of RULES) {
    for (const m of text.matchAll(rule.re)) {
      if (rule.keep && !rule.keep(m)) continue;
      const value = rule.value ? rule.value(m) : (m[1] ?? m[0]);
      if (allow.has(allowKey(value)) || allow.has(allowKey(m[0]))) continue;
      yield { rule, m, value };
    }
  }
}

function walk(v, field, visit) {
  if (typeof v === 'string') return visit(v, field || 'body');
  if (Array.isArray(v)) return v.map((x, i) => walk(x, `${field}[${i}]`, visit));
  if (!v || typeof v !== 'object' || Buffer.isBuffer(v)) return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, field ? `${field}.${k}` : k, visit)]));
}

/* value: a string or a JSON body; ctx.field names a bare string. */
function check(value, ctx = {}) {
  const allow = ctx.allow || new Set();
  const hits = new Map();
  walk(value, ctx.field || '', (text, field) => {
    for (const { rule, value: v } of findings(text, allow)) {
      const hit = { rule: rule.id, level: rule.level, field, masked: mask(v) };
      hits.set(JSON.stringify(hit), hit);
    }
    return text;
  });
  return [...hits.values()];
}

/* A copy with every finding masked: what the log may keep. */
function scrub(value, allow = new Set()) {
  return walk(value, '', (text) => {
    let out = text;
    for (const { m, value: v } of findings(text, allow)) out = out.split(m[0]).join(m[0].split(v).join(mask(v)));
    return out;
  });
}

/* Valid UTF-8 with no NUL byte counts as text. */
const isText = (data) => !data.includes(0) && Buffer.from(data.toString('utf8')).equals(data);

/* ------------------------------------------------------------
 *  Deciding, and reading back a JSONL request log.
 * ------------------------------------------------------------ */
/* permitted: rule ids the user let through for this one send. */
function decide(hits, permitted = new Set()) {
  return hits.map((h) => ({ ...h, action: h.level === 'warn' ? 'warned' : permitted.has(h.rule) ? 'sent anyway' : 'blocked' }));
}

const wentOut = (hits) => !hits.some((h) => h.action === 'blocked');

/* One logged request { url, sent, sentinel? }: the hits recorded when
 * it was sent, else what the rules find now in its URL path and body
 * (lines written before the sentinel, or before a newer rule). */
function lineHits(e, allow = new Set()) {
  if (e.sentinel?.length) return e.sentinel;
  let route = e.url || '';
  try { const u = new URL(route); route = u.pathname + u.search; } catch { /* keep as is */ }
  return [...check(route, { field: 'url', allow }), ...check(e.sent, { allow })];
}

/* A JSONL log (one request per line): the lines whose request went
 * out carrying private-looking values. n is the 0-based line number. */
function scanJsonl(text, allow = new Set()) {
  const out = [];
  String(text).split('\n').filter(Boolean).forEach((l, n) => {
    let entry;
    try { entry = JSON.parse(l); } catch { return; }
    const hits = lineHits(entry, allow);
    if (hits.length && wentOut(hits)) out.push({ n, entry, hits });
  });
  return out;
}

module.exports = { RULES, check, scrub, mask, isText, allowList, decide, wentOut, lineHits, scanJsonl };
