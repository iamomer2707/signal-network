// Pure browser & CommonJS core logic. No DOM, storage, or network requests.
(function () {
  'use strict';

  const GROUPS = ['Recruiting', 'AI & data', 'Engineering', 'Product', 'Leadership', 'Research', 'Other'];
  const COLORS = ['#38bdf8', '#818cf8', '#22d3ee', '#f472b6', '#c084fc', '#fbbf24', '#94a3b8'];
  const PATTERNS = [
    /recruit|staffing|talent acquisition|bench sales|sourcer/i,
    /\b(ai|ml|llm|nlp|data|genai)\b|machine learning|analytics/i,
    /\b(software|backend|frontend|full[- ]?stack|platform|devops|cloud|infra|systems|sre|security)\b|developer|engineer/i,
    /\bproduct\b|designer|\bux\b|\bui\b/i,
    /founder|director|president|chief|\b(ceo|cto|vp|coo|head of)\b/i,
    /research|professor|ph\.?d|scientist/i
  ];

  const norm = s => (s || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const cleanUrl = u => norm(u).replace(/\/$/, '');

  function ensureMeta(r) {
    const raw = r[8] && typeof r[8] === 'object' && !Array.isArray(r[8]) ? r[8] : {};
    r[8] = {
      tags: Array.isArray(raw.tags) ? [...new Set(raw.tags.map(t => String(t).trim()).filter(Boolean))].slice(0, 20) : [],
      note: typeof raw.note === 'string' ? raw.note.slice(0, 2000) : '',
      history: Array.isArray(raw.history) ? raw.history.slice(0, 30).map(h => ({
        company: String(h?.company || ''),
        title: String(h?.title || ''),
        at: String(h?.at || ''),
        source: String(h?.source || '')
      })) : [],
      starred: raw.starred === true,
      source: typeof raw.source === 'string' ? raw.source.slice(0, 60) : ''
    };
    return r[8];
  }

  function classify(r) {
    const title = String(r[2] || '');
    const matched = GROUPS.slice(0, -1).filter((_, i) => PATTERNS[i].test(title));
    r[6] = matched.length ? matched : ['Other'];
    ensureMeta(r);
    return r;
  }

  function signalScore(r, contacts = [], todayStr = new Date().toISOString().slice(0, 10)) {
    const msgScore = Math.min(40, Math.round((Number(r[5]) || 0) * 3.5));
    const completeness = (r[1] ? 8 : 0) + (r[2] ? 8 : 0) + (r[4] ? 8 : 0) + (r[7] ? 6 : 0);
    let recency = 0;
    if (/^\d{4}-\d{2}-\d{2}$/.test(r[3] || '')) {
      const days = Math.max(0, Math.round((Date.parse(todayStr + 'T12:00:00Z') - Date.parse(r[3] + 'T12:00:00Z')) / 86400000));
      recency = days <= 90 ? 15 : days <= 240 ? 10 : days <= 450 ? 5 : 2;
    }
    const meta = r[8] || {};
    const starred = meta.starred ? 10 : 0;
    const tracked = contacts.some(c => (r[4] && c.url === r[4]) || (norm(c.name) === norm(r[0]) && (!r[1] || !c.company || norm(c.company) === norm(r[1])))) ? 10 : 0;
    return Math.min(100, msgScore + completeness + recency + starred + tracked);
  }

  function rankOptions(rows, incoming, optionIndices) {
    const incComp = norm(incoming[1]), incTitle = norm(incoming[2]), incEmail = norm(incoming[7]);
    return [...optionIndices].sort((a, b) => {
      const score = idx => {
        const row = rows[idx];
        let s = 0;
        if (incEmail && norm(row[7]) === incEmail) s += 100;
        if (incComp && norm(row[1]) === incComp) s += 30;
        else if (incComp && row[1] && (norm(row[1]).includes(incComp) || incComp.includes(norm(row[1])))) s += 15;
        if (incTitle && norm(row[2]) === incTitle) s += 20;
        return s;
      };
      return score(b) - score(a);
    });
  }

  function planMerge(existing, incoming, options = {}) {
    const sourceLabel = String(options.source || 'Import');
    const rows = existing.map(r => {
      const copy = r.slice();
      copy[6] = Array.isArray(r[6]) ? r[6].slice() : [];
      copy[8] = ensureMeta(copy);
      return classify(copy);
    });
    const urls = new Map();
    const names = new Map();
    const pendingMatches = [];
    const filled = [0, 0, 0, 0, 0, 0, 0, 0];
    const conflicts = [];
    const fieldNames = { 1: 'Company', 2: 'Position', 7: 'Email' };
    let added = 0, matched = 0;

    function index(r, i) {
      if (r[4]) urls.set(cleanUrl(r[4]), i);
      if (r[0]) {
        const n = norm(r[0]);
        if (!names.has(n)) names.set(n, []);
        names.get(n).push(i);
      }
    }
    rows.forEach(index);

    function add(r) {
      const copy = r.slice();
      const meta = ensureMeta(copy);
      if (!meta.source) meta.source = sourceLabel;
      classify(copy);
      index(copy, rows.length);
      rows.push(copy);
      added++;
    }

    function join(i, r) {
      const old = rows[i];
      matched++;
      for (const j of [0, 1, 2, 3, 4, 7]) {
        if (!old[j] && r[j]) {
          old[j] = r[j];
          filled[j]++;
        } else if ((j === 1 || j === 2 || j === 7) && old[j] && r[j] && norm(old[j]) !== norm(r[j])) {
          conflicts.push({ i, j, field: fieldNames[j], oldValue: old[j], value: r[j], source: sourceLabel });
        }
      }
      old[5] = Math.max(Number(old[5]) || 0, Number(r[5]) || 0);
      const oldMeta = ensureMeta(old);
      const newMeta = ensureMeta(r.slice());
      for (const tag of newMeta.tags) if (!oldMeta.tags.includes(tag) && oldMeta.tags.length < 20) oldMeta.tags.push(tag);
      if (!oldMeta.note && newMeta.note) oldMeta.note = newMeta.note;
      if (newMeta.starred) oldMeta.starred = true;
      classify(old);
    }

    for (const r of incoming) {
      const hit = r[4] ? urls.get(cleanUrl(r[4])) : undefined;
      if (hit !== undefined) {
        join(hit, r);
        continue;
      }
      const candidates = (names.get(norm(r[0])) || []).filter(i => !rows[i][4] || !r[4]);
      if (candidates.length) {
        pendingMatches.push({ r, options: rankOptions(rows, r, candidates) });
      } else {
        add(r);
      }
    }
    return { rows, added, matched, filled, conflicts, pendingMatches, join, add };
  }

  function applyConflict(rows, conflict, todayStr = new Date().toISOString().slice(0, 10)) {
    const row = rows[conflict.i];
    if (!row) return;
    const meta = ensureMeta(row);
    if (conflict.j === 1 || conflict.j === 2) {
      meta.history.unshift({
        company: row[1] || '',
        title: row[2] || '',
        at: todayStr,
        source: conflict.source || 'Update'
      });
      meta.history = meta.history.slice(0, 30);
    }
    row[conflict.j] = conflict.value;
    classify(row);
  }

  function findDuplicates(rows) {
    const byUrl = new Map(), byEmail = new Map(), byName = new Map();
    rows.forEach((r, i) => {
      if (r[4]) {
        const u = cleanUrl(r[4]);
        if (!byUrl.has(u)) byUrl.set(u, []);
        byUrl.get(u).push(i);
      }
      if (r[7]) {
        const e = norm(r[7]);
        if (!byEmail.has(e)) byEmail.set(e, []);
        byEmail.get(e).push(i);
      }
      if (r[0]) {
        const n = norm(r[0]);
        if (!byName.has(n)) byName.set(n, []);
        byName.get(n).push(i);
      }
    });
    const groups = [];
    const seenPairs = new Set();
    const collect = (map, reason) => {
      for (const [key, indices] of map) {
        if (indices.length < 2) continue;
        const sig = indices.join(',');
        if (seenPairs.has(sig)) continue;
        seenPairs.add(sig);
        groups.push({ reason, key, indices });
      }
    };
    collect(byUrl, 'Matching LinkedIn URL');
    collect(byEmail, 'Matching email');
    collect(byName, 'Shared name');
    return groups;
  }

  function mergeContacts(rows, targetIdx, sourceIdx, todayStr = new Date().toISOString().slice(0, 10)) {
    if (targetIdx === sourceIdx || !rows[targetIdx] || !rows[sourceIdx]) return rows;
    const next = rows.map(r => {
      const c = r.slice();
      c[8] = ensureMeta(c);
      return c;
    });
    const target = next[targetIdx], source = next[sourceIdx];
    const tMeta = ensureMeta(target), sMeta = ensureMeta(source);
    if ((source[1] && target[1] && norm(source[1]) !== norm(target[1])) ||
        (source[2] && target[2] && norm(source[2]) !== norm(target[2]))) {
      tMeta.history.unshift({ company: source[1] || '', title: source[2] || '', at: todayStr, source: 'Merged duplicate' });
      tMeta.history = tMeta.history.slice(0, 30);
    }
    for (const j of [0, 1, 2, 3, 4, 7]) if (!target[j] && source[j]) target[j] = source[j];
    target[5] = Math.max(Number(target[5]) || 0, Number(source[5]) || 0);
    for (const tag of sMeta.tags) if (!tMeta.tags.includes(tag) && tMeta.tags.length < 20) tMeta.tags.push(tag);
    if (sMeta.note && (!tMeta.note || !tMeta.note.includes(sMeta.note))) {
      tMeta.note = [tMeta.note, sMeta.note].filter(Boolean).join('\n').slice(0, 2000);
    }
    if (sMeta.starred) tMeta.starred = true;
    for (const h of sMeta.history) if (tMeta.history.length < 30) tMeta.history.push(h);
    classify(target);
    next.splice(sourceIdx, 1);
    return next;
  }

  function parseICS(text, { includeEmail = false } = {}) {
    if (typeof text !== 'string' || !/BEGIN:VCALENDAR/i.test(text)) {
      throw new Error('Choose a valid .ics calendar file.');
    }
    if (text.includes('\0')) throw new Error('Choose a UTF-8 .ics calendar file.');
    if (text.length > 16 * 1024 * 1024) throw new Error('Calendar file exceeds 16 MiB limit.');
    const unfolded = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '');
    const seen = new Map();
    let inEvent = false, eventDate = '';
    for (const line of unfolded.split('\n')) {
      const idx = line.indexOf(':');
      if (idx < 0) continue;
      const head = line.slice(0, idx), val = line.slice(idx + 1).trim();
      const key = head.split(';', 1)[0].toUpperCase();
      if (key === 'BEGIN' && /^vevent$/i.test(val)) {
        inEvent = true;
        eventDate = '';
      } else if (key === 'END' && /^vevent$/i.test(val)) {
        inEvent = false;
      } else if (inEvent && key === 'DTSTART') {
        const m = /^(\d{4})(\d{2})(\d{2})/.exec(val);
        if (m) eventDate = `${m[1]}-${m[2]}-${m[3]}`;
      } else if (inEvent && (key === 'ATTENDEE' || key === 'ORGANIZER')) {
        const mail = val.replace(/^mailto:/i, '').trim();
        const email = includeEmail === true && /^[^\s<>@,;:]+@[^\s<>@,;:]+\.[^\s<>@,;:]+$/.test(mail) ? mail : '';
        const cnMatch = /;CN=("([^"]+)"|([^;:]+))/i.exec(head);
        let name = (cnMatch ? (cnMatch[2] || cnMatch[3] || '') : '').replace(/\\([,;\\])/g, '$1').trim();
        if (!name && mail && mail.includes('@')) {
          const local = mail.split('@')[0].replace(/[._-]+/g, ' ').trim();
          if (local.includes(' ')) name = local.replace(/\b\w/g, c => c.toUpperCase());
        }
        if (!name || /calendar\.google\.com|noreply|no-reply|resource/i.test(mail)) continue;
        const dedupKey = email ? norm(email) : norm(name);
        if (!seen.has(dedupKey)) {
          seen.set(dedupKey, classify([name, '', '', eventDate, '', 0, [], email, { source: 'Calendar (.ics)', tags: ['Met IRL'], note: '', history: [], starred: false }]));
        } else if (eventDate && (!seen.get(dedupKey)[3] || eventDate > seen.get(dedupKey)[3])) {
          seen.get(dedupKey)[3] = eventDate;
        }
      }
    }
    const rows = [...seen.values()];
    if (!rows.length) throw new Error('No named attendees found in this .ics calendar file.');
    return rows;
  }

  function computeAnalytics(rows, contacts = [], todayStr = new Date().toISOString().slice(0, 10)) {
    const n = rows.length || 1;
    let withCompany = 0, withTitle = 0, withUrl = 0, withEmail = 0, withMessages = 0, totalScore = 0;
    const companyMap = new Map(), monthMap = new Map(), quarterMap = new Map();
    for (const r of rows) {
      if (r[1]) {
        withCompany++;
        companyMap.set(r[1], (companyMap.get(r[1]) || 0) + 1);
      }
      if (r[2]) withTitle++;
      if (r[4]) withUrl++;
      if (r[7]) withEmail++;
      if (r[5] > 0) withMessages++;
      if (/^\d{4}-\d{2}-\d{2}$/.test(r[3] || '')) {
        const m = r[3].slice(0, 7);
        monthMap.set(m, (monthMap.get(m) || 0) + 1);
        const q = r[3].slice(0, 4) + '-Q' + (Math.floor((Number(r[3].slice(5, 7)) - 1) / 3) + 1);
        quarterMap.set(q, (quarterMap.get(q) || 0) + 1);
      }
      totalScore += signalScore(r, contacts, todayStr);
    }
    const trackedKeys = new Set(contacts.map(c => c.url ? cleanUrl(c.url) : norm(c.name)));
    const warmUntracked = rows.filter(r => r[5] > 0 && !trackedKeys.has(r[4] ? cleanUrl(r[4]) : norm(r[0]))).length;
    const topCompanies = [...companyMap].sort((a, b) => b[1] - a[1]);
    const top5Share = rows.length ? Math.round((topCompanies.slice(0, 5).reduce((s, [, c]) => s + c, 0) / rows.length) * 100) : 0;
    const monthly = [...monthMap].sort((a, b) => a[0].localeCompare(b[0])).slice(-12);
    const quarterly = [...quarterMap].sort((a, b) => a[0].localeCompare(b[0])).slice(-8);
    const dueCount = contacts.filter(c => c.due && c.due <= todayStr && c.status !== 'Closed').length;
    const overdueCount = contacts.filter(c => c.due && c.due < todayStr && c.status !== 'Closed').length;
    const completeness = rows.length ? Math.round(((withCompany + withTitle + withUrl) / (n * 3)) * 100) : 0;
    const groupCounts = GROUPS.map((name, idx) => ({
      name,
      color: COLORS[idx],
      count: rows.filter(r => (r[6] || []).includes(name)).length
    }));
    return {
      total: rows.length,
      completeness,
      missingTitle: rows.length - withTitle,
      missingCompany: rows.length - withCompany,
      missingUrl: rows.length - withUrl,
      hasEmail: withEmail,
      withMessages,
      warmUntracked,
      topCompanies,
      top5Share,
      monthly,
      quarterly,
      dueCount,
      overdueCount,
      avgSignal: rows.length ? Math.round(totalScore / rows.length) : 0,
      groupCounts
    };
  }

  function toB64(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function fromB64(str) {
    const bin = atob(str);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function deriveKey(passphrase, salt, iterations) {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) throw new Error('Web Crypto is unavailable in this environment.');
    const base = await subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
    return subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
      base,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function encryptVault(payload, passphrase, iterations = 250000) {
    if (typeof passphrase !== 'string' || passphrase.length < 6) {
      throw new Error('Use a passphrase of at least 6 characters.');
    }
    const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(passphrase, salt, iterations);
    const plain = new TextEncoder().encode(JSON.stringify(payload));
    const cipher = new Uint8Array(await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
    return JSON.stringify({
      format: 'signal-vault-1',
      kdf: 'PBKDF2-SHA256',
      iterations,
      salt: toB64(salt),
      iv: toB64(iv),
      ciphertext: toB64(cipher)
    }, null, 2);
  }

  async function decryptVault(envelopeText, passphrase) {
    if (typeof passphrase !== 'string' || !passphrase) throw new Error('Enter the vault passphrase.');
    let env;
    try { env = JSON.parse(envelopeText); } catch { throw new Error('Invalid encrypted vault file.'); }
    if (env?.format !== 'signal-vault-1' || !env.salt || !env.iv || !env.ciphertext || !Number.isSafeInteger(env.iterations)) {
      throw new Error('Unsupported encrypted vault format.');
    }
    try {
      const key = await deriveKey(passphrase, fromB64(env.salt), env.iterations);
      const plain = await globalThis.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: fromB64(env.iv) },
        key,
        fromB64(env.ciphertext)
      );
      return JSON.parse(new TextDecoder().decode(plain));
    } catch {
      throw new Error('Incorrect passphrase or corrupted vault file.');
    }
  }

  function buildDiagnosticBundle({ mode, rows = [], contacts = [], reviews = [], events = [], opt = false, theme = 'cyan' } = {}) {
    const counts = {};
    for (const ev of events) {
      const label = String(ev?.action || 'Unknown').slice(0, 60);
      counts[label] = (counts[label] || 0) + 1;
    }
    return {
      schema: 'signal-diagnostics-1',
      generatedAt: new Date().toISOString().slice(0, 10),
      mode: String(mode || 'Demo'),
      theme: String(theme || 'mint'),
      activityLoggingEnabled: Boolean(opt),
      aggregates: {
        totalConnections: rows.length,
        withCompany: rows.filter(r => Boolean(r[1])).length,
        withTitle: rows.filter(r => Boolean(r[2])).length,
        withUrl: rows.filter(r => Boolean(r[4])).length,
        withEmail: rows.filter(r => Boolean(r[7])).length,
        withMessages: rows.filter(r => r[5] > 0).length,
        outreachRecords: contacts.length,
        localReviews: reviews.length,
        loggedEvents: events.length
      },
      actionCounts: counts
    };
  }

  const api = {
    GROUPS,
    COLORS,
    classify,
    ensureMeta,
    signalScore,
    planMerge,
    applyConflict,
    findDuplicates,
    mergeContacts,
    parseICS,
    computeAnalytics,
    encryptVault,
    decryptVault,
    buildDiagnosticBundle
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.NetworkCore = api;
})();
