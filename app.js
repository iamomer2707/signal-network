'use strict';

const {
  GROUPS, COLORS, classify, ensureMeta, signalScore, planMerge, applyConflict,
  findDuplicates, mergeContacts, parseICS, fadingWarmTies, warmBridges,
  computeSnapshotDiff, computeWeeklyProgress, buildMeetingBrief,
  computeAnalytics, encryptVault, decryptVault, buildDiagnosticBundle
} = NetworkCore;

const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[x]));
const num = n => Number(n || 0).toLocaleString('en-US');
const norm = s => (s || '').trim().replace(/\s+/g, ' ').toLowerCase();
const today = (d = new Date()) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
const later = n => { const d = new Date(); d.setDate(d.getDate() + n); return today(d); };
const day = s => s ? new Date(s + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—';

const paths = {
  overview: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  people: 'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2 M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0 M16 4a3.5 3.5 0 0 1 0 7 M17 14q5 1 5 7',
  outreach: 'M3 10 21 3 14 21l-3-8-8-3z M11 13 21 3',
  insights: 'M4 19h16 M7 16V9 M12 16V5 M17 16v-4',
  feedback: 'M3 4h18v13H9l-6 4z M8 9h8 M8 13h5',
  company: 'M3 21h18M5 21V4h10v17m0-13h4v13M9 8h2m-2 4h2m-2 4h2',
  star: 'M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z',
  pulse: 'M2 12h5l3-8 4 16 3-8h5',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  lock: 'M5 10h14v11H5z M8 10V7a4 4 0 1 1 8 0v3 M12 14v3'
};
const icon = k => '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="' + paths[k] + '"/></svg>';
const B = (label, action, cls = '', v = '') => '<button class="' + cls + '" data-do="' + action + '" data-val="' + esc(v) + '">' + label + '</button>';
const link = (label, url) => '<a href="' + esc(url) + '" rel="noopener noreferrer" target="_blank">' + esc(label) + ' ↗</a>';
const optionList = (list, selected) => list.map(x => '<option ' + (x === selected ? 'selected' : '') + '>' + esc(x) + '</option>').join('');
const field = (label, id, value = '', type = 'text', extra = '') => '<label class="field">' + label + '<input id="' + id + '" type="' + type + '" value="' + esc(value) + '" maxlength="300" ' + extra + '></label>';
const textarea = (label, id, value = '', placeholder = '') => '<label class="field">' + label + '<textarea id="' + id + '" rows="4" maxlength="2000" placeholder="' + esc(placeholder) + '">' + esc(value) + '</textarea></label>';
const header = (title, desc, action = '') => '<div class="between heading"><div><div class="eyebrow">SIGNAL // ' + esc(page.toUpperCase()) + '</div><h1>' + title + '</h1><p>' + esc(desc) + '</p></div><div class="row">' + action + '</div></div>';

const statuses = ['Saved', 'Invitation sent', 'Sent', 'Replied', 'Meeting', 'Closed'];
const fees = ['Unknown', 'No upfront fee confirmed', 'Fee requested', 'Not applicable'];
const labels = { overview: 'Overview', people: 'People', outreach: 'Outreach', insights: 'Insights', feedback: 'Feedback' };
const themes = [
  { id: 'cyan', label: 'Arc Cyan', accent: '#38bdf8' },
  { id: 'violet', label: 'Ultraviolet', accent: '#a78bfa' },
  { id: 'amber', label: 'Solar Amber', accent: '#fbbf24' }
];
const draftTemplates = {
  'Warm reconnect': c => `Hi ${c.name.split(' ')[0]}, it’s been a while since we connected! I noticed your work${c.company ? ' at ' + c.company : ''} and would love to catch up briefly on what you’re building.`,
  'Role congrats': c => `Hi ${c.name.split(' ')[0]}, congrats on your role${c.title ? ' as ' + c.title : ''}${c.company ? ' at ' + c.company : ''}! Wishing you a great chapter ahead.`,
  'Quick coffee chat': c => `Hi ${c.name.split(' ')[0]}, I’m exploring new perspectives around${c.company ? ' teams like ' + c.company : ' our field'}. Would you be open to a 15-minute chat sometime next week?`,
  'Gentle follow-up': c => `Hi ${c.name.split(' ')[0]}, just bubbling up my previous note in case things were busy. No rush at all—hope your week is going well!`
};

const key = 'signal.network.v1.' + (window.privateSeed ? 'personal' : 'web');
const disk = {
  get(k, def) { try { return JSON.parse(localStorage.getItem(key + k)) ?? def; } catch { return def; } },
  put(k, x) { try { localStorage.setItem(key + k, JSON.stringify(x)); return true; } catch { return false; } },
  clear(k) { try { localStorage.removeItem(key + k); } catch {} }
};

let net = disk.get('data', null) || (window.privateSeed ? structuredClone(window.privateSeed) : sampleNetwork());
let rememberMode = disk.get('data', null) ? 'idb' : 'memory';
let lockedPassphrase = '';
let hasLockedVault = false;
let reviews = disk.get('reviews', []), events = disk.get('activity', []), opt = disk.get('opt', false);
let themeId = disk.get('theme', 'cyan');
if (!themes.some(t => t.id === themeId)) themeId = 'cyan';
let weeklyGoal = Number(disk.get('weeklyGoal', 5)) || 5;
let folderDigests = net.folderDigests && typeof net.folderDigests === 'object' ? { ...net.folderDigests } : {};
let dirHandle = null;

let page = 'overview', filter = '', query = '', company = '', month = '', tagFilter = '',
  chat = 'All histories', sort = 'Newest first', offset = 0, chart = 'Companies',
  mapMode = 'clusters', mapAnimate = true, mapSpotlight = '', outreachView = 'kanban', statusFilter = '',
  bridgeQuery = '', focusedRowPos = -1, backup = null, pending = null, toastTimer, mapHandle = null;
const selectedRows = new Set();

const dialog = $('modal'), main = $('main');

function applyTheme() {
  if (themeId === 'cyan') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = themeId;
  const active = themes.find(t => t.id === themeId) || themes[0];
  if ($('themeBtn')) $('themeBtn').textContent = 'Spectrum: ' + active.label;
  return active;
}

const modal = (title, body, wide = false) => {
  dialog.style.width = wide ? 'min(1060px,96vw)' : '';
  dialog.innerHTML = '<div class="between"><h2 id="modalTitle" tabindex="-1">' + esc(title) + '</h2>' + B('Close', 'close', 'bare') + '</div>' + body + '<p class="warn" id="error" role="alert"></p>';
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  $('modalTitle')?.focus();
};

function toast(s) {
  clearTimeout(toastTimer);
  $('notice').textContent = s;
  toastTimer = setTimeout(() => ($('notice').textContent = ''), 4200);
}
$('notice').onclick = () => { clearTimeout(toastTimer); $('notice').textContent = ''; };
function fail(s) {
  if (dialog.open && $('error')) $('error').textContent = s;
  else toast(s);
}
function track(action) {
  if (!opt) return;
  events.push({ at: new Date().toISOString(), action });
  events = events.slice(-500);
  disk.put('activity', events);
}
async function save() {
  if (rememberMode === 'memory') return;
  net.folderDigests = folderDigests;
  if (rememberMode === 'locked' && lockedPassphrase) {
    try {
      await SignalStorage.saveLocked(key, { format: 'signal-1', ...net }, lockedPassphrase);
      hasLockedVault = true;
    } catch {
      toast('Could not encrypt browser vault. Export a backup before closing.');
    }
    return;
  }
  const res = await SignalStorage.savePlain(key, net);
  if (!res.ok) {
    rememberMode = 'memory';
    toast('Storage unavailable. Export a backup before closing.');
  }
}
function update(action) {
  save();
  track(action);
  if (dialog.open) dialog.close();
  render();
}
function download(filename, content, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function maskLink(url) {
  return /^https:\/\/www\.linkedin\.com\/(?:in|company)\/[^/?#\s]+\/?$/i.test(url || '') ? url : '';
}
function isDue(c) {
  return Boolean(c.due && c.due <= today() && c.status !== 'Closed');
}
function isOverdue(c) {
  return Boolean(c.due && c.due < today() && c.status !== 'Closed');
}
function clearFilters() {
  filter = query = company = month = tagFilter = statusFilter = '';
  chat = 'All histories';
  sort = 'Newest first';
  offset = 0;
  focusedRowPos = -1;
  selectedRows.clear();
}
function destroyMap() {
  if (mapHandle) { mapHandle.destroy(); mapHandle = null; }
}
function go(p) {
  if (location.hash !== '#' + p) {
    history.pushState(null, '', '#' + p);
    openPage();
  } else {
    render();
  }
}
function openPage() {
  page = Object.hasOwn(labels, location.hash.slice(1)) ? location.hash.slice(1) : 'overview';
  render();
  window.scrollTo(0, 0);
  track('View ' + labels[page]);
}
function render() {
  destroyMap();
  applyTheme();
  $('nav').innerHTML = Object.entries(labels).map(([id, n]) => '<a href="#' + id + '" ' + (id === page ? 'aria-current="page" class="active"' : '') + '>' + icon(id) + n + '</a>').join('');
  $('saveState').textContent = rememberMode === 'locked'
    ? 'Locked AES-GCM vault in IndexedDB • Unlocked for session'
    : rememberMode === 'idb'
      ? 'Saved in IndexedDB • Unencrypted'
      : net.mode === 'Demo' ? 'Sample network • No account required' : 'Session changes only • Back up edits before closing';
  if (page === 'overview') overview();
  if (page === 'people') directory();
  if (page === 'outreach') outreach();
  if (page === 'insights') insightsView();
  if (page === 'feedback') feedback();
}

function buckets(rows, fn) {
  const m = new Map();
  for (const row of rows) {
    const k = fn(row);
    if (k) m.set(k, (m.get(k) || 0) + 1);
  }
  return [...m].sort((a, b) => b[1] - a[1]);
}
function spark(rows) {
  const b = buckets(rows, r => r[3]?.slice(0, 7)).sort((a, b) => a[0].localeCompare(b[0])).slice(-12);
  if (b.length < 2) return '';
  const max = Math.max(...b.map(x => x[1]));
  const d = b.map((x, i) => (i ? 'L' : 'M') + (i / (b.length - 1) * 100).toFixed(1) + ' ' + (30 - 26 * x[1] / max).toFixed(1)).join(' ');
  return '<svg class="spark" viewBox="0 0 102 34" aria-hidden="true"><path d="' + d + ' L100 34H0Z" fill="currentColor" opacity=".09"/><path d="' + d + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';
}
function metric(i, title, k, rows, detail, action, val = '') {
  return '<button class="metric" style="--tone:' + COLORS[i % COLORS.length] + '" data-do="' + action + '" data-val="' + esc(val) + '"><span class="stathead">' + title + icon(k) + '</span><strong>' + num(rows.length) + '</strong>' + spark(rows) + '<small>' + detail + '</small></button>';
}

function overview() {
  const d = net.rows, t = net.contacts, due = t.filter(isDue), overdue = t.filter(isOverdue);
  const orgs = buckets(d, r => r[1]), active = d.filter(r => r[5] > 0), starred = d.filter(r => r[8]?.starred);
  const stats = computeAnalytics(d, t, today());
  const weekly = computeWeeklyProgress(t, today(), weeklyGoal);
  const badge = '<span class="badge ' + (net.mode === 'Demo' ? 'demo' : '') + '"><i class="dot"></i>' + esc(net.mode) + ' data</span>';
  const vaultBanner = hasLockedVault && rememberMode !== 'locked'
    ? '<div class="triage-banner"><div class="row"><span class="badge"><i class="dot"></i>LOCKED VAULT</span><span>An AES-GCM encrypted workspace is stored in this browser.</span></div>' + B('Unlock Saved Vault', 'unlockBrowserVaultPrompt', 'primary') + '</div>'
    : '';
  const triage = due.length ? '<div class="triage-banner"><div class="row"><span class="badge warn-badge"><i class="dot"></i>' + due.length + ' DUE</span><span><strong>' + num(due.length) + ' outreach follow-up' + (due.length === 1 ? '' : 's') + '</strong> due' + (overdue.length ? ' (' + overdue.length + ' overdue)' : ' today') + ' · Weekly goal: ' + weekly.completed + '/' + weekly.goal + '</span></div><div class="row">' + B('Open Due Triage', 'dueTriage', 'primary') + B('Safe OS Alert', 'notifyDue') + '</div></div>' : '';

  main.innerHTML = header('Network command', (net.mode === 'Demo' ? 'Explore the synthetic network or import your own files locally.' : 'Snapshot updated ' + day(net.date) + ' · All records stay on this device.'), badge + B('Explore archive', 'archive') + B(icon('lock') + ' Data controls', 'sources')) +
    vaultBanner + triage +
    '<section class="grid kpis">' +
    metric(0, 'Connections', 'people', d, num(orgs.length) + ' organizations · Avg signal ' + stats.avgSignal, 'group') +
    metric(1, 'Warm chats', 'pulse', active, num(stats.fadingCount) + ' fading warm ties', 'filterChat', 'Fading warm ties') +
    metric(4, 'VIP & Starred', 'star', starred, stats.completeness + '% profile health', 'filterChat', 'Starred VIP') +
    metric(5, 'Outreach', 'outreach', t.map(x => ['', '', '', x.date]), due.length + ' due · Weekly ' + weekly.completed + '/' + weekly.goal, 'pipeline') +
    '</section>' +
    '<section class="grid charts"><article class="panel graph"><div class="between"><div><h2>Network constellation</h2><span class="mono">01 / INTERACTIVE RADAR</span></div><div class="row"><div class="segment">' + [['clusters', 'Clusters'], ['companies', 'Companies'], ['outreach', 'Outreach']].map(([m, lbl]) => B(lbl, 'mapMode', m === mapMode ? 'active' : '', m)).join('') + '</div>' + B(mapAnimate ? 'Pause' : 'Live', 'toggleMapMotion', 'pill') + '</div></div>' +
    '<div class="map-bar"><input type="search" id="mapSpotlight" placeholder="Spotlight node, company, tag, or role…" value="' + esc(mapSpotlight) + '" aria-label="Spotlight constellation"><span id="spotCount" class="pill-sm" ' + (mapSpotlight ? '' : 'hidden') + '></span><div class="row tight map-zoom">' + B('−', 'mapZoom', '', '0.82') + B('Reset', 'mapZoom', '', 'reset') + B('+', 'mapZoom', '', '1.22') + '</div></div>' +
    '<div class="map-stage" id="constellationStage"></div><div class="tools" style="margin:4px 0 0">' + GROUPS.map(g => B(esc(g) + ' · ' + num(d.filter(r => r[6].includes(g)).length), 'group', 'pill', g)).join('') + '</div></article><article class="panel" id="distribution"></article></section>' +
    '<section class="panel"><div class="between"><h2>Highest-signal & recent contacts</h2><div class="row">' + B('Network insights →', 'goInsights', 'bare') + B('View all →', 'group', 'bare') + '</div></div><div style="height:12px"></div>' +
    table(d.map((r, i) => [r, i]).sort((a, b) => signalScore(b[0], t, today()) - signalScore(a[0], t, today()) || b[0][3].localeCompare(a[0][3])).slice(0, 6)) +
    '</section>' +
    '<div class="box"><div class="between"><h3>Data coverage</h3>' + B('Open Insights audit →', 'goInsights', 'bare') + '</div><p>' + num(active.length) + ' contacts with message history · ' + num(stats.missingTitle) + ' missing titles · ' + num(stats.missingCompany) + ' missing companies · ' + num(stats.hasEmail) + ' shared emails.</p></div>';

  mountMap();
  bars();
  if ($('mapSpotlight')) {
    $('mapSpotlight').oninput = e => {
      mapSpotlight = e.target.value;
      const matches = mapHandle?.setSpotlight(mapSpotlight) || 0;
      if ($('spotCount')) {
        $('spotCount').hidden = !mapSpotlight.trim();
        $('spotCount').textContent = matches + ' lit';
      }
    };
    if (mapSpotlight.trim() && $('spotCount')) {
      $('spotCount').textContent = (mapHandle?.setSpotlight(mapSpotlight) || 0) + ' lit';
    }
  }
}

function mountMap() {
  const stage = $('constellationStage');
  if (!stage || !window.NetworkVisual) return;
  destroyMap();
  const activeTheme = themes.find(t => t.id === themeId) || themes[0];
  mapHandle = NetworkVisual.mount(stage, {
    rows: net.rows,
    contacts: net.contacts,
    groups: GROUPS,
    colors: COLORS,
    mode: mapMode,
    animate: mapAnimate,
    spotlight: mapSpotlight,
    todayStr: today(),
    accent: activeTheme.accent,
    onGroup: g => { clearFilters(); filter = g; go('people'); },
    onCompany: c => { clearFilters(); company = c; go('people'); },
    onOutreach: idx => edit(idx)
  });
}

function bars() {
  let body = '';
  if (chart === 'Companies') {
    const a = buckets(net.rows, r => r[1]).slice(0, 6);
    const max = Math.max(1, ...a.map(x => x[1]));
    body = !a.length ? '<p class="empty">No companies recorded</p>' : '<div class="bars">' + a.map(([k, n]) => B('<span class="between"><span>' + esc(k) + '</span><span class="number">' + n + '</span></span><div class="track"><div style="width:' + (n / max * 100) + '%"></div></div>', 'company', '', k)).join('') + '</div>';
  } else if (chart === 'Growth') {
    const a = buckets(net.rows, r => r[3]?.slice(0, 7)).sort((a, b) => a[0].localeCompare(b[0])).slice(-6);
    const max = Math.max(1, ...a.map(x => x[1]));
    body = !a.length ? '<p class="empty">No dates recorded</p>' : '<div class="trend">' + a.map(([k, n]) => B(n + '<i style="height:' + Math.max(6, n / max * 150) + 'px"></i>' + day(k + '-01').slice(0, 3) + ' ' + k.slice(2, 4), 'month', '', k)).join('') + '</div><small>Latest six months with additions · click a bar to filter</small>';
  } else {
    const topChat = net.rows.map((r, i) => [r, i]).filter(([r]) => r[5] > 0).sort((a, b) => b[0][5] - a[0][5]).slice(0, 6);
    const max = Math.max(1, ...topChat.map(([r]) => r[5]));
    body = !topChat.length ? '<p class="empty">No message counts in this snapshot</p>' : '<div class="bars">' + topChat.map(([r, i]) => B('<span class="between"><span>' + esc(r[0]) + ' <small>(' + esc(r[1] || 'Independent') + ')</small></span><span class="number">' + r[5] + '</span></span><div class="track"><div style="width:' + (r[5] / max * 100) + '%"></div></div>', 'detail', '', i)).join('') + '</div>';
  }
  const heading = chart === 'Companies' ? 'Top organizations' : chart === 'Growth' ? 'Connection velocity' : 'Message momentum';
  $('distribution').innerHTML = '<div class="between"><h2>' + heading + '</h2><div class="segment">' + ['Companies', 'Growth', 'Momentum'].map(x => B(x, 'chart', x === chart ? 'active' : '', x)).join('') + '</div></div>' + body;
}

function person(name, i, action = 'detail') {
  const initials = (name || '?').split(/\s+/).slice(0, 2).map(x => Array.from(x)[0]).join('').toUpperCase();
  return B('<span class="avatar" style="color:' + COLORS[i % COLORS.length] + '">' + esc(initials) + '</span>' + esc(name || 'Name unavailable'), action, 'person', i);
}

function table(a, selectable = false) {
  if (!a.length) return '<p class="empty">No matches. Try a shorter search or clear filters.</p>';
  const t = net.contacts, dStr = today();
  const pageSelected = selectable && a.every(([, i]) => selectedRows.has(i));
  return '<div class="table"><table><thead><tr>' +
    (selectable ? '<th><input type="checkbox" id="selectPage" aria-label="Select page" ' + (pageSelected ? 'checked' : '') + '></th>' : '') +
    '<th>VIP</th><th>Connection</th><th>Organization</th><th>Role</th><th>Signal</th><th>Connected</th><th>Chats</th><th></th></tr></thead><tbody>' +
    a.map(([r, i], pos) => {
      const sc = signalScore(r, t, dStr);
      const cls = sc >= 70 ? 'score-hi' : sc >= 45 ? 'score-mid' : '';
      const starred = r[8]?.starred;
      const tags = (r[8]?.tags || []).slice(0, 2).map(tg => '<span class="pill-sm">' + esc(tg) + '</span>').join(' ');
      const kbdCls = selectable && pos === focusedRowPos ? ' class="kbd-focus"' : '';
      return '<tr' + kbdCls + ' data-row-idx="' + i + '">' +
        (selectable ? '<td><input type="checkbox" class="rowPick" data-pick="' + i + '" aria-label="Select ' + esc(r[0]) + '" ' + (selectedRows.has(i) ? 'checked' : '') + '></td>' : '') +
        '<td><button class="star-btn ' + (starred ? 'on' : '') + '" data-do="toggleStar" data-val="' + i + '" aria-label="Toggle VIP">' + (starred ? '★' : '☆') + '</button></td>' +
        '<td>' + person(r[0], i) + (tags ? '<div class="row tight" style="margin-top:4px">' + tags + '</div>' : '') + '</td>' +
        '<td>' + esc(r[1] || '—') + '</td>' +
        '<td class="muted">' + esc(r[2] || '—') + '</td>' +
        '<td><span class="score-pill ' + cls + '">' + sc + '</span></td>' +
        '<td class="date">' + day(r[3]) + '</td>' +
        '<td class="number">' + r[5] + '</td>' +
        '<td>' + (r[4] ? link('Profile', maskLink(r[4])) : '') + '</td></tr>';
    }).join('') + '</tbody></table></div>';
}

function directory() {
  main.innerHTML = header('People', 'Search, tag, score, and manage contacts locally. Use J/K, S, O, and Enter on rows.', B('＋ Add person', 'newPerson') + B(icon('download') + ' Export results', 'export')) +
    '<section class="panel"><div class="tools"><input type="search" id="search" placeholder="Search names, companies, roles, tags or notes" aria-label="Search people" value="' + esc(query) + '"><select aria-label="Sort people" id="sort">' + optionList(['Newest first', 'Signal score', 'Name A–Z', 'Most messages'], sort) + '</select><select id="chat" aria-label="Filter people">' + optionList(['All histories', 'Starred VIP', 'Fading warm ties', 'Has messages', 'No matched messages', 'Missing title or company', 'Has email', 'Warm & untracked'], chat) + '</select>' + B('Reset', 'reset') + '</div><div class="tools" id="tags"></div><div id="bulkBar"></div><div id="results"></div></section>';
  $('search').oninput = e => { query = e.target.value; offset = 0; focusedRowPos = -1; showRows(); };
  $('search').onchange = () => track('Search directory');
  $('sort').onchange = e => { sort = e.target.value; offset = 0; focusedRowPos = -1; showRows(); };
  $('chat').onchange = e => { chat = e.target.value; offset = 0; focusedRowPos = -1; showRows(); };
  showRows();
}

function filtered() {
  const t = net.contacts, dStr = today();
  const trackedKeys = new Set(t.map(c => c.url ? norm(c.url).replace(/\/$/, '') : norm(c.name)));
  const fadingSet = chat === 'Fading warm ties' ? new Set(fadingWarmTies(net.rows, t, dStr).map(x => x.index)) : null;
  const q = norm(query);
  return net.rows.map((r, i) => [r, i]).filter(([r, i]) => {
    if (filter && !r[6].includes(filter)) return false;
    if (company && r[1] !== company) return false;
    if (month && !r[3].startsWith(month)) return false;
    if (tagFilter && !(r[8]?.tags || []).includes(tagFilter)) return false;
    if (q) {
      const hay = norm([r[0], r[1], r[2], ...(r[8]?.tags || []), r[8]?.note || ''].join(' '));
      if (!hay.includes(q)) return false;
    }
    if (chat === 'Starred VIP') return Boolean(r[8]?.starred);
    if (chat === 'Fading warm ties') return fadingSet.has(i);
    if (chat === 'Has messages') return r[5] > 0;
    if (chat === 'No matched messages') return !r[5];
    if (chat === 'Has email') return Boolean(r[7]);
    if (chat === 'Missing title or company') return !r[1] || !r[2];
    if (chat === 'Warm & untracked') return r[5] > 0 && !trackedKeys.has(r[4] ? norm(r[4]).replace(/\/$/, '') : norm(r[0]));
    return true;
  }).sort(([a], [b]) => {
    if (sort === 'Signal score') return signalScore(b, t, dStr) - signalScore(a, t, dStr);
    if (sort === 'Name A–Z') return a[0].localeCompare(b[0]);
    if (sort === 'Most messages') return b[5] - a[5];
    return b[3].localeCompare(a[3]);
  });
}

function showRows() {
  const a = filtered();
  offset = Math.min(offset, Math.max(0, Math.floor((a.length - 1) / 25) * 25));
  const allCustomTags = [...new Set(net.rows.flatMap(r => r[8]?.tags || []))].slice(0, 8);
  $('tags').innerHTML = ['', ...GROUPS].map(g => B(esc(g || 'All') + ' · ' + num(g ? net.rows.filter(r => r[6].includes(g)).length : net.rows.length), 'tag', 'pill ' + (g === filter ? 'active' : ''), g)).join('') +
    allCustomTags.map(tg => B('#' + esc(tg), 'tagFilter', 'pill ' + (tg === tagFilter ? 'active' : ''), tg)).join('') +
    ((company || month) ? B(esc(company || month) + ' ×', 'clearScope', 'pill active') : '');

  $('bulkBar').innerHTML = selectedRows.size ? '<div class="bulk-bar"><strong>' + selectedRows.size + ' selected</strong><div class="row">' + B('Add tag', 'bulkTag') + B('Queue to Outreach', 'bulkOutreach') + B('Export selected CSV', 'exportSelected') + B('Clear', 'clearSelected', 'bare') + '</div></div>' : '';

  const pager = '<div class="between pager"><small>' + (a.length ? (offset + 1) + '–' + Math.min(offset + 25, a.length) + ' of ' + num(a.length) : '0 matches') + '</small><div class="row"><button data-do="prev" ' + (!offset ? 'disabled' : '') + '>Previous</button><button data-do="next" ' + (offset + 25 >= a.length ? 'disabled' : '') + '>Next</button></div></div>';
  $('results').innerHTML = table(a.slice(offset, offset + 25), true) + pager;

  const pageRows = a.slice(offset, offset + 25);
  if ($('selectPage')) {
    $('selectPage').onchange = e => {
      for (const [, idx] of pageRows) {
        if (e.target.checked) selectedRows.add(idx);
        else selectedRows.delete(idx);
      }
      showRows();
    };
  }
  for (const cb of $('results').querySelectorAll('.rowPick')) {
    cb.onchange = e => {
      const idx = Number(e.target.dataset.pick);
      if (e.target.checked) selectedRows.add(idx);
      else selectedRows.delete(idx);
      showRows();
    };
  }
}

function detail(i) {
  const r = net.rows[i] || ['', '', '', today(), '', 0, [], '', { tags: [], note: '', history: [], starred: false, source: 'Manual', firstMsgAt: '', lastMsgAt: '' }];
  const meta = ensureMeta(r);
  const sc = i < 0 ? 0 : signalScore(r, net.contacts, today());
  const quickTags = ['VIP', 'Hiring', 'Mentor', 'Target', 'Met IRL'];
  const historyHtml = meta.history.length ? '<details><summary>Role & company history (' + meta.history.length + ')</summary><div class="stack" style="margin-top:8px">' +
    meta.history.map(h => '<div class="timeline-item"><strong>' + esc(h.title || 'Unknown role') + '</strong> <small>at ' + esc(h.company || 'Unknown org') + '</small><br><small>Recorded ' + esc(h.at || '—') + ' · ' + esc(h.source || 'Update') + '</small></div>').join('') + '</div></details>' : '';
  const msgRange = meta.lastMsgAt ? ' · last chat ' + day(meta.lastMsgAt) : '';

  modal(i < 0 ? 'Add a person' : 'Contact inspector',
    '<div class="between box"><div><span class="score-pill score-hi">Signal ' + sc + '/100</span> <span class="pill-sm">' + esc(meta.source || net.mode) + '</span> <small style="display:inline;margin-left:6px">' + num(r[5]) + ' matched chats' + esc(msgRange) + '</small></div>' +
    '<div class="row">' + (r[4] ? link('LinkedIn', maskLink(r[4])) : '') + '</div></div>' +
    '<label class="row box"><input type="checkbox" id="pStar" ' + (meta.starred ? 'checked' : '') + '>Pin as VIP / High-Priority Contact</label>' +
    field('Full name', 'pName', r[0]) + field('Company', 'pCompany', r[1]) + field('Position', 'pTitle', r[2]) +
    field('Email shared with you', 'pEmail', r[7] || '', 'email') + field('LinkedIn profile URL', 'pUrl', r[4], 'url') + field('Connected on', 'pDate', r[3], 'date') +
    field('Tags (comma separated)', 'pTags', meta.tags.join(', ')) +
    '<div class="chip-list">' + quickTags.map(tg => B('+ ' + tg, 'addChipTag', 'pill', tg)).join('') + '</div>' +
    textarea('Private relationship notes', 'pNote', meta.note, 'Context on how you met, topics discussed, or follow-up reminders...') +
    historyHtml +
    '<div class="actions">' + B('Save contact', 'savePerson', 'primary', i) +
    (i < 0 ? '' : B('Track outreach', 'track', '', i) + B('Meeting brief', 'meetingBrief', '', i) + B('Copy safe summary', 'copyPerson', '', i) + B('Delete', 'deletePerson', '', i)) +
    '</div><small>Only keep details you have permission to store. Edits stay strictly local.</small>');
  track('Open contact');
}

function savePerson(i) {
  const old = net.rows[i], v = id => $(id).value.trim(), url = v('pUrl');
  if (!v('pName')) return fail('Enter a name.');
  if (url && !maskLink(url)) return fail('Use a full https://www.linkedin.com/in/ or /company/ URL without query parameters.');
  if (!$('pEmail').checkValidity()) return fail('Check the email address.');
  if (url && net.rows.some((x, j) => j !== i && norm(x[4]) === norm(url))) return fail('That profile already exists. Search for it to edit the record.');
  const tags = v('pTags').split(',').map(x => x.trim()).filter(Boolean).slice(0, 20);
  const oldMeta = old ? ensureMeta(old) : { history: [], source: 'Manual', firstMsgAt: '', lastMsgAt: '' };
  const history = oldMeta.history.slice();
  if (old && (norm(old[1]) !== norm(v('pCompany')) || norm(old[2]) !== norm(v('pTitle'))) && (old[1] || old[2])) {
    history.unshift({ company: old[1] || '', title: old[2] || '', at: today(), source: 'Manual edit' });
  }
  const meta = {
    tags: [...new Set(tags)],
    note: $('pNote').value.trim(),
    history: history.slice(0, 30),
    starred: $('pStar').checked,
    source: oldMeta.source || 'Manual',
    firstMsgAt: oldMeta.firstMsgAt || '',
    lastMsgAt: oldMeta.lastMsgAt || ''
  };
  const r = classify([v('pName'), v('pCompany'), v('pTitle'), v('pDate'), url, old?.[5] || 0, [], v('pEmail'), meta]);
  if (i < 0) {
    if (net.mode === 'Demo') { backup = net; net = { rows: [], contacts: [], mode: 'Local', categories: [], insights: [], snapshots: [], date: today() }; }
    net.rows.push(r);
  } else {
    net.rows[i] = r;
    if (old[4]) for (const c of net.contacts) if (c.url === old[4]) Object.assign(c, { name: r[0], company: r[1], title: r[2], url });
  }
  net.date = today();
  update('Save contact');
}

function outreach() {
  const dueList = net.contacts.map((c, i) => [c, i]).filter(([c]) => isDue(c));
  const list = net.contacts.map((c, i) => [c, i]).filter(([c]) => !statusFilter || (statusFilter === 'Due' ? isDue(c) : c.status === statusFilter))
    .sort(([a], [b]) => Number(!!isDue(b)) - Number(!!isDue(a)) || (a.due || 'z').localeCompare(b.due || 'z') || b.date.localeCompare(a.date));
  const weekly = computeWeeklyProgress(net.contacts, today(), weeklyGoal);
  const activeTheme = themes.find(t => t.id === themeId) || themes[0];
  const wCirc = 2 * Math.PI * 14, wDash = (weekly.pct / 100) * wCirc;
  const goalWidget = '<div class="goal-pill"><svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="14" fill="none" stroke="#1a2c40" stroke-width="4"/><circle cx="18" cy="18" r="14" fill="none" stroke="' + activeTheme.accent + '" stroke-width="4" stroke-linecap="round" stroke-dasharray="' + wDash.toFixed(1) + ' ' + wCirc.toFixed(1) + '" transform="rotate(-90 18 18)"/></svg><div><strong>' + weekly.completed + ' / ' + weekly.goal + '</strong><small>Weekly goal</small></div><div class="row tight">' + B('−', 'goalDelta', 'k-step', '-1') + B('+', 'goalDelta', 'k-step', '1') + '</div></div>';

  const triageStrip = dueList.length ? '<div class="triage-banner"><div><strong>' + dueList.length + ' follow-up' + (dueList.length === 1 ? '' : 's') + ' ready for triage</strong><small style="margin-left:8px">Manual check-in · nothing is sent automatically</small></div><div class="row">' + B('Safe OS Alert', 'notifyDue') + '</div></div>' : '';

  const boardHtml = '<div class="kanban">' + statuses.map(stage => {
    const cards = list.filter(([c]) => c.status === stage);
    const stageIdx = statuses.indexOf(stage);
    return '<div class="kanban-col" data-stage="' + esc(stage) + '"><div class="kanban-head"><strong>' + esc(stage) + '</strong><span class="pill-sm">' + cards.length + '</span></div>' +
      (!cards.length ? '<small class="empty" style="padding:18px 6px">Drop card here</small>' : cards.map(([c, i]) => {
        const due = isDue(c), over = isOverdue(c);
        return '<div class="k-card ' + (due ? 'due' : '') + '" draggable="true" data-card="' + i + '">' +
          '<div class="between"><strong>' + esc(c.name) + '</strong>' + (due ? '<span class="pill-sm warn">' + (over ? 'Overdue' : 'Due') + '</span>' : '') + '</div>' +
          '<small>' + esc(c.company || 'Independent') + (c.due && c.status !== 'Closed' ? ' · Due ' + day(c.due) : '') + (c.cadenceDays ? ' · ↻' + c.cadenceDays + 'd' : '') + '</small>' +
          (c.note ? '<small style="color:#b9cbe0">' + esc(c.note.slice(0, 72)) + (c.note.length > 72 ? '…' : '') + '</small>' : '') +
          '<div class="k-actions"><div class="row tight">' +
          (stageIdx > 0 ? '<button class="k-step" data-do="moveStage" data-val="' + i + ':' + statuses[stageIdx - 1] + '" title="Move back">←</button>' : '') +
          (stageIdx < statuses.length - 1 ? '<button class="k-step" data-do="moveStage" data-val="' + i + ':' + statuses[stageIdx + 1] + '" title="Advance stage">→</button>' : '') +
          '</div><div class="row tight">' + (due ? B('+7d', 'snooze', 'bare', i) : '') + B('Edit', 'edit', 'bare', i) + '</div></div></div>';
      }).join('')) + '</div>';
  }).join('') + '</div>';

  const tableHtml = !list.length ? '<p class="empty">No matching entries.</p>' :
    '<div class="table"><table><thead><tr><th>Contact</th><th>Organization</th><th>Stage</th><th>Logged</th><th>Cadence</th><th>Follow-up</th><th>Actions</th></tr></thead><tbody>' +
    list.map(([c, i]) => '<tr><td>' + person(c.name, i, 'edit') + '</td><td>' + esc(c.company || '—') + '</td><td class="green">' + esc(c.status) + '</td><td class="date">' + day(c.date) + '</td><td>' + (c.cadenceDays ? 'Every ' + c.cadenceDays + 'd' : esc(c.fee || 'One-off')) + '</td><td class="date ' + (isDue(c) ? 'warn' : '') + '">' + (c.status === 'Closed' ? '—' : day(c.due)) + '</td><td><div class="row">' + (isDue(c) ? B('+3d', 'snooze3', 'bare', i) + B('+7d', 'snooze', 'bare', i) : '') + B('Edit', 'edit', 'bare', i) + '</div></td></tr>').join('') +
    '</tbody></table></div>';

  main.innerHTML = header('Outreach pipeline', 'Manual follow-up board · Drag cards across stages, track recurring cadences, or switch to table view.',
    goalWidget + '<div class="segment">' + [['kanban', 'Board'], ['table', 'Table']].map(([v, lbl]) => B(lbl, 'outreachMode', v === outreachView ? 'active' : '', v)).join('') + '</div>' + B('＋ Log outreach', 'edit', 'primary', -1)) +
    triageStrip +
    '<section class="panel"><div class="tools">' + ['', 'Due', ...statuses].map(s => B((s || 'All') + ' · ' + net.contacts.filter(c => !s || (s === 'Due' ? isDue(c) : c.status === s)).length, 'status', 'pill ' + (s === statusFilter ? 'active' : ''), s)).join('') + '</div>' +
    (outreachView === 'kanban' && !statusFilter ? boardHtml : tableHtml) +
    '</section><div class="box">Outreach stages, touchpoint logs, and reminders are strictly local. Copying a draft never sends anything on LinkedIn.</div>';

  if (outreachView === 'kanban' && !statusFilter) bindKanban();
}

function bindKanban() {
  let dragged = null;
  for (const card of main.querySelectorAll('.k-card')) {
    card.addEventListener('dragstart', e => {
      dragged = Number(card.dataset.card);
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(dragged));
    });
  }
  for (const col of main.querySelectorAll('.kanban-col')) {
    col.addEventListener('dragover', e => { e.preventDefault(); col.classList.add('drag-over'); });
    col.addEventListener('dragleave', () => col.classList.remove('drag-over'));
    col.addEventListener('drop', e => {
      e.preventDefault();
      col.classList.remove('drag-over');
      const idx = dragged ?? Number(e.dataTransfer.getData('text/plain'));
      const stage = col.dataset.stage;
      if (Number.isInteger(idx) && net.contacts[idx] && statuses.includes(stage)) {
        net.contacts[idx].status = stage;
        update('Move outreach stage');
        toast('Moved ' + net.contacts[idx].name + ' to ' + stage + '.');
      }
      dragged = null;
    });
  }
}

function edit(i, r) {
  const c = net.contacts[i] || { name: r?.[0] || '', company: r?.[1] || '', title: r?.[2] || '', url: r?.[4] || '', date: today(), status: 'Saved', due: later(7), fee: 'Unknown', note: '', cadenceDays: 0, touchpoints: [] };
  const tps = Array.isArray(c.touchpoints) ? c.touchpoints : [];
  const cadenceOpts = [[0, 'None (one-off)'], [14, 'Every 14 days'], [30, 'Every 30 days'], [60, 'Every 60 days'], [90, 'Every 90 days']]
    .map(([v, l]) => '<option value="' + v + '" ' + ((Number(c.cadenceDays) || 0) === v ? 'selected' : '') + '>' + l + '</option>').join('');
  const tpHtml = tps.length ? '<div class="stack" style="margin-top:8px">' + tps.slice(0, 12).map(tp => '<div class="timeline-item"><strong>' + esc(tp.kind || 'Touchpoint') + '</strong> <small>· ' + day(tp.at) + '</small>' + (tp.note ? '<p style="margin-top:2px">' + esc(tp.note) + '</p>' : '') + '</div>').join('') + '</div>' : '<small>No individual touchpoints logged yet.</small>';
  const matchedRowIdx = net.rows.findIndex(row => (c.url && row[4] === c.url) || (norm(row[0]) === norm(c.name) && (!c.company || !row[1] || norm(row[1]) === norm(c.company))));

  modal('Outreach record', (c.url ? link('Open profile', maskLink(c.url)) : '') +
    field('Contact', 'oName', c.name) + field('Company', 'oOrg', c.company) +
    '<div class="mapper-grid"><label class="field">Stage<select id="stage">' + optionList(statuses, c.status) + '</select></label>' +
    '<label class="field">Recurring cadence<select id="cadence">' + cadenceOpts + '</select></label></div>' +
    '<div class="mapper-grid">' + field('Logged on', 'date', c.date, 'date') + field('Next follow-up', 'due', c.due || '', 'date') + '</div>' +
    '<label class="field">Fee policy<select id="fee">' + optionList(fees, c.fee || 'Unknown') + '</select></label>' +
    '<div class="row tight">' + B('Due +3d', 'setDueOffset', 'pill', 3) + B('Due +7d', 'setDueOffset', 'pill', 7) + B('Due +14d', 'setDueOffset', 'pill', 14) + B('Clear due', 'setDueOffset', 'pill', '') + '</div>' +
    textarea('Private notes', 'note', c.note || '') +
    (i >= 0 ? '<details open><summary>Touchpoint history (' + tps.length + ')</summary>' + tpHtml + '<div class="mapper-grid" style="margin-top:10px"><label class="field">Log touchpoint<select id="tpKind">' + optionList(['Check-in', 'Intro', 'Coffee chat', 'Referral', 'Thank-you'], 'Check-in') + '</select></label>' + field('Short note', 'tpNote', '') + '</div>' + B('＋ Log touchpoint & advance cadence', 'logTouchpoint', '', i) + '</details>' : '') +
    '<details><summary>Offline message draft helper</summary><label class="field">Template<select id="draftTpl"><option value="">Choose a template</option>' + Object.keys(draftTemplates).map(k => '<option>' + esc(k) + '</option>').join('') + '</select></label>' + textarea('Draft text (edit & copy manually)', 'draftBox', '') + B('Copy message draft', 'copyDraft') + '</details>' +
    '<div class="actions">' + B('Save entry', 'saveEntry', 'primary', i) + (matchedRowIdx >= 0 ? B('Meeting brief', 'meetingBrief', '', matchedRowIdx) : '') + (i < 0 ? '' : B('Remove', 'removeEntry', '', i)) + '</div>');
  $('oName').dataset.url = c.url || '';
  $('oName').dataset.title = c.title || '';
  if ($('draftTpl')) {
    $('draftTpl').onchange = e => {
      const fn = draftTemplates[e.target.value];
      if (!fn) return;
      $('draftBox').value = fn({ name: $('oName').value.trim() || 'there', company: $('oOrg').value.trim(), title: $('oName').dataset.title });
    };
  }
}

function entry(i) {
  if (!$('oName').value.trim() || !$('date').value) return fail('A name and date are required.');
  const existing = i >= 0 ? net.contacts[i] : null;
  const c = {
    name: $('oName').value.trim(),
    url: $('oName').dataset.url || '',
    title: $('oName').dataset.title || '',
    company: $('oOrg').value.trim(),
    status: $('stage').value,
    date: $('date').value,
    due: $('due').value,
    note: $('note').value,
    fee: $('fee').value,
    cadenceDays: Number($('cadence')?.value || 0),
    touchpoints: Array.isArray(existing?.touchpoints) ? existing.touchpoints : [{ at: $('date').value, kind: 'Initial log', note: '' }]
  };
  if (i === -1) net.contacts.unshift(c);
  else net.contacts[i] = c;
  statusFilter = '';
  update('Log outreach');
  go('outreach');
}

function insightsView() {
  const stats = computeAnalytics(net.rows, net.contacts, today());
  const dupes = findDuplicates(net.rows);
  const fading = fadingWarmTies(net.rows, net.contacts, today());
  const snapshots = Array.isArray(net.snapshots) ? net.snapshots : [];
  const circ = 2 * Math.PI * 42;
  const dash = (stats.completeness / 100) * circ;
  const activeTheme = themes.find(t => t.id === themeId) || themes[0];
  const maxQ = Math.max(1, ...stats.quarterly.map(([, n]) => n));
  const maxC = Math.max(1, ...stats.topCompanies.slice(0, 6).map(([, n]) => n));
  const topChat = net.rows.map((r, i) => [r, i]).filter(([r]) => r[5] > 0).sort((a, b) => b[0][5] - a[0][5]).slice(0, 6);
  const bridgeSeed = bridgeQuery || stats.topCompanies[0]?.[0] || '';
  const bridges = warmBridges(net.rows, net.contacts, bridgeSeed, today());

  main.innerHTML = header('Network insights', 'Local-only intelligence, fading ties, warm intro bridges, snapshot diffs, and duplicate radar.', B('Find & enrich gaps', 'filterChat', 'primary', 'Missing title or company')) +
    '<section class="grid half">' +
    '<article class="panel stack"><h2>Profile health & signal audit</h2><div class="gauge-wrap">' +
    '<svg class="gauge-svg" viewBox="0 0 100 100" aria-label="Profile completeness ' + stats.completeness + '%"><circle cx="50" cy="50" r="42" fill="none" stroke="#1a2c40" stroke-width="9"/><circle cx="50" cy="50" r="42" fill="none" stroke="' + activeTheme.accent + '" stroke-width="9" stroke-linecap="round" stroke-dasharray="' + dash.toFixed(1) + ' ' + circ.toFixed(1) + '" transform="rotate(-90 50 50)"/><text x="50" y="51" text-anchor="middle" fill="#fff" font-size="20" font-weight="700">' + stats.completeness + '%</text><text x="50" y="65" text-anchor="middle" fill="#97abbf" font-size="8">HEALTH</text></svg>' +
    '<div class="stack" style="flex:1;min-width:190px"><p>Average signal score: <strong class="green">' + stats.avgSignal + ' / 100</strong></p><p>Top 5 organizations hold <strong>' + stats.top5Share + '%</strong> of your network.</p><p><strong>' + num(stats.fadingCount) + '</strong> fading warm ties (2+ chats, 180d+ quiet).</p></div></div>' +
    '<div class="audit-grid">' +
    B('<span>Missing titles</span><strong class="warn">' + num(stats.missingTitle) + '</strong>', 'filterChat', 'audit-card', 'Missing title or company') +
    B('<span>Missing companies</span><strong class="warn">' + num(stats.missingCompany) + '</strong>', 'filterChat', 'audit-card', 'Missing title or company') +
    B('<span>Fading warm ties</span><strong class="green">' + num(stats.fadingCount) + '</strong>', 'filterChat', 'audit-card', 'Fading warm ties') +
    B('<span>Warm & untracked</span><strong class="green">' + num(stats.warmUntracked) + '</strong>', 'filterChat', 'audit-card', 'Warm & untracked') +
    '</div></article>' +
    '<article class="panel stack"><h2>Quarterly connection velocity</h2>' +
    (!stats.quarterly.length ? '<p class="empty">No connection dates found.</p>' :
      '<div class="trend">' + stats.quarterly.map(([q, n]) => '<button type="button" data-do="group" data-val=""><span class="number">' + n + '</span><i style="height:' + Math.max(6, Math.round((n / maxQ) * 145)) + 'px"></i><span>' + esc(q) + '</span></button>').join('') + '</div>') +
    '<small>Up to last 8 active quarters based on Connected On dates.</small></article></section>' +
    '<section class="grid half">' +
    '<article class="panel stack"><div class="between"><h2>Warm intro bridge finder</h2><span class="pill-sm">' + (bridges.direct.length + bridges.alumni.length) + ' paths</span></div>' +
    '<div class="tools" style="margin:4px 0"><input type="search" id="bridgeInput" placeholder="Target company (e.g. Orbit, Google, Acme)" value="' + esc(bridgeSeed) + '"></div>' +
    '<div class="row tight" style="flex-wrap:wrap">' + stats.topCompanies.slice(0, 4).map(([name]) => B(esc(name), 'setBridge', 'pill ' + (norm(bridgeSeed) === norm(name) ? 'active' : ''), name)).join('') + '</div>' +
    '<div id="bridgeList">' + renderBridgeList(bridges) + '</div></article>' +
    '<article class="panel stack"><div class="between"><h2>Fading warm ties · ' + fading.length + '</h2>' + (fading.length ? B('View all →', 'filterChat', 'bare', 'Fading warm ties') : '') + '</div>' +
    (!fading.length ? '<p class="muted">No dormant multi-message contacts right now.</p>' :
      fading.slice(0, 5).map(item => '<div class="box between" style="margin:4px 0;padding:10px 12px"><div>' + person(item.row[0], item.index) + '<small style="margin-left:42px">' + esc(item.row[1] || 'Independent') + ' · ' + item.messages + ' chats · ' + item.daysSilent + 'd quiet</small></div>' + B('Reconnect', 'track', 'bare', item.index) + '</div>').join('')) +
    '</article></section>' +
    '<section class="grid half">' +
    '<article class="panel"><h2>Organization concentration</h2><div class="bars">' +
    (!stats.topCompanies.length ? '<p class="empty">No companies recorded.</p>' :
      stats.topCompanies.slice(0, 6).map(([k, n]) => B('<span class="between"><span>' + esc(k) + '</span><span class="number">' + n + ' (' + Math.round((n / Math.max(1, stats.total)) * 100) + '%)</span></span><div class="track"><div style="width:' + (n / maxC * 100) + '%"></div></div>', 'company', '', k)).join('')) +
    '</div></article>' +
    '<article class="panel"><h2>Top message threads</h2><div class="bars">' +
    (!topChat.length ? '<p class="empty">Import a LinkedIn ZIP with messages.csv to rank active threads.</p>' :
      topChat.map(([r, i]) => '<div class="between box" style="margin:6px 0;padding:10px 12px"><div>' + person(r[0], i) + '<small style="margin-left:42px">' + esc(r[1] || 'Independent') + '</small></div><span class="badge">' + r[5] + ' chats</span></div>').join('')) +
    '</div></article></section>' +
    '<section class="panel stack"><h2>Snapshot diff & job changes · ' + snapshots.length + '</h2>' +
    (!snapshots.length ? '<p class="muted">Import a newer CSV or LinkedIn archive over an existing workspace to see newly added contacts, departures, and detected role/company changes.</p>' :
      snapshots.slice(0, 4).map(s => '<div class="box stack"><div class="between"><strong>Snapshot ' + day(s.date) + '</strong><span class="pill-sm">+' + s.addedCount + ' new · ' + s.roleChanges.length + ' role shifts · ' + s.missingCount + ' omitted</span></div>' +
        (s.roleChanges.length ? s.roleChanges.slice(0, 6).map(rc => '<small>• <strong>' + esc(rc.name) + '</strong>: ' + esc([rc.oldTitle, rc.oldCompany].filter(Boolean).join(' @ ')) + ' → ' + esc([rc.newTitle, rc.newCompany].filter(Boolean).join(' @ ')) + '</small>').join('') : '<small>No company or title shifts detected in this diff.</small>') +
        '</div>').join('')) +
    '</section>' +
    '<section class="panel stack"><div class="between"><div><h2>Duplicate radar · ' + dupes.length + ' cluster' + (dupes.length === 1 ? '' : 's') + '</h2><p>Detects potential duplicates in your current directory. Nothing merges automatically.</p></div></div>' +
    (!dupes.length ? '<p class="muted">No duplicate URLs, emails, or identical full names detected.</p>' :
      dupes.slice(0, 12).map(d => {
        const primary = d.indices[0], secondary = d.indices[1];
        const a = net.rows[primary], b = net.rows[secondary];
        return '<div class="box between"><div><span class="pill-sm">' + esc(d.reason) + '</span> <strong>' + esc(a[0]) + '</strong> <small>(' + esc(a[1] || 'No org') + ' · ' + esc(a[2] || 'No title') + ') ↔ (' + esc(b[1] || 'No org') + ' · ' + esc(b[2] || 'No title') + ')</small></div><div class="row">' + B('Inspect #1', 'detail', 'bare', primary) + B('Merge pair', 'mergePair', '', primary + ':' + secondary) + '</div></div>';
      }).join('')) +
    '</section>';

  if ($('bridgeInput')) {
    $('bridgeInput').oninput = e => {
      bridgeQuery = e.target.value;
      const b = warmBridges(net.rows, net.contacts, bridgeQuery, today());
      $('bridgeList').innerHTML = renderBridgeList(b);
    };
  }
}

function renderBridgeList(bridges) {
  const combined = [...bridges.direct.slice(0, 4), ...bridges.alumni.slice(0, 3)];
  if (!combined.length) return '<p class="muted">No direct connections or role-history alumni matched that organization.</p>';
  return combined.map(b => '<div class="box between" style="margin:4px 0;padding:10px 12px"><div>' + person(b.row[0], b.index) + '<small style="margin-left:42px">' + esc(b.row[2] || 'Role unlisted') + ' · ' + esc(b.relation) + ' · Signal ' + b.score + '</small></div><div class="row tight">' + B('Brief', 'meetingBrief', 'bare', b.index) + B('Track', 'track', 'bare', b.index) + '</div></div>').join('');
}

function feedback() {
  const rated = reviews.filter(x => x.kind === 'Review');
  main.innerHTML = header('Feedback & activity', 'Private on this device. Nothing is sent automatically.') +
    '<section class="grid half"><article class="panel stack"><h2>Leave a review</h2><p>Record a rating or feature note locally. Keep private contact details out of feedback.</p>' +
    '<label class="field">Type<select id="kind">' + optionList(['Review', 'Idea', 'Issue'], 'Review') + '</select></label><label class="field" id="scoreLabel">Rating<select id="score"><option value="">Choose a rating</option>' + [5, 4, 3, 2, 1].map(x => '<option value="' + x + '">' + '★'.repeat(x) + ' · ' + x + '/5</option>').join('') + '</select></label>' +
    textarea('Your feedback', 'review', '', 'What worked well? What could improve?') + B('Save on this device', 'addReview', 'primary') +
    '<p>Want to share feedback publicly? ' + link('Open a GitHub review issue', 'https://github.com/iamomer2707/signal-network/issues/new?template=review.yml') + '. Never paste real contact data.</p></article>' +
    '<article class="panel stack"><h2>Interaction log & safe diagnostics</h2><p>Optional · Keeps up to 500 timestamped action labels locally—zero names, emails, queries, or notes.</p><label class="row box"><input type="checkbox" id="opt" ' + (opt ? 'checked' : '') + '>Record interactions locally</label><div id="eventList"></div><div class="actions">' + B('Inspect & export activity', 'events') + B('Redacted diagnostics', 'diagnostics') + B('Clear activity', 'wipeEvents') + '</div></article></section>' +
    '<section class="panel"><div class="between"><h2>Local feedback · ' + reviews.length + '</h2>' + B('Preview & export', 'reviews') + '</div><p>' + (rated.length ? 'Your average rating is ' + (rated.reduce((a, v) => a + v.rating, 0) / rated.length).toFixed(1) + ' / 5.' : 'No ratings saved here yet.') + '</p>' + reviews.map((x, i) => '<div class="box"><div class="between"><strong>' + esc(x.kind) + ' ' + (x.rating ? '★'.repeat(x.rating) : '') + '</strong><small>' + day(x.date) + '</small>' + B('Delete', 'removeReview', 'bare', i) + '</div><p>' + esc(x.text) + '</p></div>').join('') + '</section>';
  $('kind').onchange = () => ($('scoreLabel').style.display = $('kind').value === 'Review' ? 'grid' : 'none');
  $('opt').onchange = e => { opt = e.target.checked; disk.put('opt', opt); if (opt) track('Enable activity log'); eventList(); };
  eventList();
}
function eventList() {
  if (!$('eventList')) return;
  $('eventList').innerHTML = '<p>' + events.length + ' events on this device</p>' + events.slice(-6).reverse().map(x => '<div class="between"><span>' + esc(x.action) + '</span><small>' + new Date(x.at).toLocaleString() + '</small></div>').join('');
}
function inspectLog(kind) {
  const data = kind === 'reviews' ? reviews : kind === 'diagnostics' ? buildDiagnosticBundle({ mode: net.mode, rows: net.rows, contacts: net.contacts, reviews, events, opt, theme: themeId }) : events;
  const title = kind === 'reviews' ? 'Review export' : kind === 'diagnostics' ? 'Redacted diagnostic bundle' : 'Activity export';
  const note = kind === 'diagnostics' ? 'All contact names, companies, emails, URLs, notes, and filenames are stripped. Only aggregate counts and action labels remain.' : 'Inspect this JSON before sharing. Written feedback includes exactly what you typed.';
  modal(title, '<p>' + note + '</p><pre class="box" id="diagJson">' + esc(JSON.stringify(data, null, 2)) + '</pre><div class="actions">' + B('Download JSON', 'exportLog', 'primary', kind) + B('Copy JSON', 'copyDiag') + '</div>');
}

function controls() {
  modal('Data & privacy', '<p>' + esc(net.mode) + ' · ' + num(net.rows.length) + ' records · ' + day(net.date) + '</p><div class="box stack"><h3>Browser persistence (IndexedDB)</h3><p>Imports stay in memory by default. Choose unencrypted IndexedDB for convenience, or lock your workspace in IndexedDB with AES-GCM encryption.</p>' +
    '<div class="row" style="flex-wrap:wrap">' +
    B(rememberMode === 'idb' ? 'Stop saving & wipe browser copy' : 'Save in IndexedDB (unencrypted)', 'remember') +
    B(rememberMode === 'locked' ? 'Re-lock / change passphrase' : 'Lock workspace with passphrase', 'lockBrowserVaultPrompt', 'primary') +
    (hasLockedVault && rememberMode !== 'locked' ? B('Unlock saved vault', 'unlockBrowserVaultPrompt', 'primary') : '') +
    (rememberMode === 'locked' ? B('Wipe browser vault', 'wipeBrowserStorage') : '') +
    '</div><small>Feedback and activity have separate controls. Removing browser storage does not erase exported backup files.</small></div>' +
    '<div class="actions">' + B('Encrypted Vault (.signal-enc.json)', 'vaultPrompt', 'primary') + B('Plain JSON backup', 'backup') + B('Open file', 'import') + (backup ? B('Undo last import', 'undo') : '') + B('Reset workspace', 'resetWorkspace') + '</div>' +
    '<p>Encrypted Vaults use Web Crypto PBKDF2-SHA256 + AES-GCM locally with your passphrase so sensitive notes and emails stay protected at rest.</p>' +
    '<h3>Coverage</h3><p>' + net.rows.filter(r => r[7]).length + ' shared emails · ' + net.rows.filter(r => !r[0]).length + ' unnamed connections. No data is inferred from external sources.</p>' +
    (net.categories.length ? '<div class="box"><h3>Last archive</h3>' + net.categories.map(x => '<div class="between"><span>' + esc(x.name) + '</span><span class="number">' + esc(x.count) + '</span></div>').join('') + '</div>' + net.insights.map(x => '<p>' + esc(x) + '</p>').join('') : '') +
    B('Manage activity, reviews & diagnostics', 'openFeedback', 'bare'));
}

function lockBrowserVaultPrompt() {
  modal('Lock browser workspace (AES-GCM)', '<p>Encrypt your current directory, outreach pipeline, notes, and snapshot history inside IndexedDB so nothing sits in plaintext in your browser.</p>' +
    field('Passphrase (6+ characters)', 'idbPass1', '', 'password') +
    field('Confirm passphrase', 'idbPass2', '', 'password') +
    '<div class="actions">' + B('Encrypt & store in IndexedDB', 'lockBrowserVault', 'primary') + B('Back', 'sources') + '</div>');
}

function unlockBrowserVaultPrompt() {
  modal('Unlock saved browser vault', '<p>Enter the passphrase for your AES-GCM encrypted workspace stored in IndexedDB.</p>' +
    field('Passphrase', 'idbUnlockPass', '', 'password') +
    '<div class="actions">' + B('Unlock workspace', 'unlockBrowserVault', 'primary') + B('Cancel', 'close') + '</div>');
}

function openMeetingBrief(idx) {
  const row = net.rows[idx];
  if (!row) return;
  const brief = buildMeetingBrief(row, idx, net.rows, net.contacts, today());
  modal('Meeting prep brief · ' + row[0],
    '<p>Pre-call context assembled locally on this device.</p>' +
    '<pre class="brief-pre" id="briefPre">' + esc(brief.markdown) + '</pre>' +
    '<div class="actions">' + B('Copy Markdown brief', 'copyBrief', 'primary') + B('Print / Save PDF', 'printBrief') + B('Close', 'close') + '</div>', true);
}

function shortcutsModal() {
  const rows = [
    ['Command palette', '⌘K / Ctrl+K'],
    ['Search directory', '/'],
    ['Close active modal', 'Esc'],
    ['Next / Prev row (People)', 'J / K or ↓ / ↑'],
    ['Toggle VIP star on row', 'S'],
    ['Track outreach on row', 'O'],
    ['Open Contact Inspector', 'Enter / I'],
    ['Show this guide', '?']
  ];
  modal('Keyboard shortcuts', '<p>Navigate Signal Network rapidly without touching the mouse.</p><div class="kbd-grid">' +
    rows.map(([lbl, keycap]) => '<div class="kbd-item"><span>' + esc(lbl) + '</span><span class="kbd">' + esc(keycap) + '</span></div>').join('') +
    '</div>');
}

function vaultPrompt() {
  modal('Export encrypted vault', '<p>Protect your network, outreach pipeline, notes, and emails with AES-GCM encryption before downloading.</p>' +
    field('Vault passphrase (6+ characters)', 'vaultPass1', '', 'password') +
    field('Confirm passphrase', 'vaultPass2', '', 'password') +
    '<div class="actions">' + B('Encrypt & download vault', 'exportVault', 'primary') + B('Cancel', 'sources') + '</div><small>Passphrases are never stored or recoverable. Keep yours safe.</small>');
}

function intake() {
  const canFolder = typeof window.showDirectoryPicker === 'function';
  modal('Add network data',
    '<p>Merge exports safely without overwriting existing titles, companies, notes, or reminders. Everything runs locally in your browser.</p>' +
    '<label class="row box"><input type="checkbox" id="includeEmail">Include email addresses shared with me</label>' +
    '<div class="dropzone" id="dropzone"><strong>Drop LinkedIn ZIP, CSV, vCard, .ics calendar, or Signal backup here</strong><small>Or select one or more files below (multiple CSV/vCard/ICS files merge in one batch)</small><input type="file" id="file" accept=".zip,.csv,.vcf,.ics,.json" multiple style="margin-top:10px"></div>' +
    '<div class="actions">' + B('Read & preview files', 'loadFile', 'primary') + B('Map CSV columns', 'mapCsv') + B('Explore ZIP only', 'archive') + B('Add one person', 'newPerson') + '</div>' +
    '<div class="box"><div class="between"><div><h3>Authorized local folder refresh</h3><small>' + (canFolder ? 'Pick a dedicated folder to scan new or updated CSV/vCard/ICS files using SHA-256 fingerprints.' : 'Folder picker requires a Chromium-based browser; use multi-file selection above.') + '</small></div>' +
    (canFolder ? '<div class="row">' + B('Pick folder', 'pickFolder') + (dirHandle ? B('Rescan folder', 'rescanFolder', 'primary') : '') + '</div>' : '') + '</div>' +
    (Object.keys(folderDigests).length ? '<small>' + Object.keys(folderDigests).length + ' file fingerprint(s) tracked for incremental skip ' + B('Reset folder cache', 'clearFolderCache', 'bare') + '</small>' : '') + '</div>' +
    '<details><summary>Paste contact updates <span id="pasteBadge" class="pill-sm">0 blocks</span></summary>' + textarea('One person per block, separated by a blank line', 'pasted', '', 'Full name\nML engineer at Example\nhttps://www.linkedin.com/in/example') + B('Preview pasted data', 'paste') + '</details>' +
    '<details id="direct"><summary>Connect LinkedIn · availability</summary><p>LinkedIn restricts the connections API to approved apps. The public site has no access to your account. The optional local connector retrieves only permitted names and IDs.</p><div id="oauth">' + link('Set up an approved local connector', 'https://github.com/iamomer2707/signal-network/blob/main/CONNECT.md') + '</div></details>' +
    '<p>' + link('LinkedIn data settings', 'https://www.linkedin.com/mypreferences/d/download-my-data') + ' · ' + link('Export help', 'https://www.linkedin.com/help/linkedin/answer/a566336/exporting-connections-from-linkedin') + '</p>');

  if ($('pasted')) {
    $('pasted').oninput = () => {
      const blocks = $('pasted').value.trim() ? $('pasted').value.trim().split(/\n\s*\n+/).length : 0;
      $('pasteBadge').textContent = blocks + ' block' + (blocks === 1 ? '' : 's');
    };
  }
  const dz = $('dropzone');
  if (dz) {
    dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('drag-over'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('drag-over'));
    dz.addEventListener('drop', e => {
      e.preventDefault();
      dz.classList.remove('drag-over');
      if (e.dataTransfer?.files?.length) {
        $('file').files = e.dataTransfer.files;
        loadFile().catch(err => fail(err.message));
      }
    });
  }
  if (location.hostname === '127.0.0.1' || (location.protocol === 'https:' && !location.hostname.endsWith('github.io'))) connector();
}

async function connector() {
  try {
    const a = await (await fetch('/api/status')).json();
    if (!a.configured || !$('oauth')) return;
    $('direct').open = true;
    $('direct').querySelector('p').textContent = a.canReadConnections ? 'Permission requested for accessible first-degree connection names only.' : 'Permission requested to display your own name only. Import connections separately.';
    $('oauth').innerHTML = a.connected ? ((a.canReadConnections ? B('Preview permitted connections', 'sync') : 'Linked as ' + esc(a.profileName) + ' ') + B('Disconnect', 'disconnect')) : '<a href="/auth/linkedin">Authorize with LinkedIn ↗</a>';
  } catch {}
}

function rowFromBackup(r, email) {
  if (!Array.isArray(r) || r.length < 5 || !r.slice(0, 5).every(x => typeof x === 'string')) throw Error('Invalid contact in backup.');
  return classify([r[0], r[1], r[2], /^\d{4}-\d\d-\d\d$/.test(r[3]) ? r[3] : '', maskLink(r[4]), Number.isSafeInteger(r[5]) ? r[5] : 0, [], email && typeof r[7] === 'string' ? r[7] : '', r[8]]);
}
function readBackup(text, email) {
  const x = JSON.parse(text);
  if (x.format !== 'signal-1' || !Array.isArray(x.rows) || !Array.isArray(x.contacts)) throw Error('Choose a Signal network backup.');
  const contacts = x.contacts.map(c => {
    if (typeof c.name !== 'string' || typeof c.date !== 'string' || !statuses.includes(c.status)) throw Error('Invalid outreach record.');
    return {
      name: c.name, date: c.date, due: String(c.due || ''), company: String(c.company || ''),
      title: String(c.title || ''), status: c.status, fee: String(c.fee || 'Unknown'),
      note: String(c.note || ''), url: maskLink(c.url),
      cadenceDays: Number(c.cadenceDays) || 0,
      touchpoints: Array.isArray(c.touchpoints) ? c.touchpoints : []
    };
  });
  return {
    rows: x.rows.map(r => rowFromBackup(r, email)),
    contacts,
    snapshots: Array.isArray(x.snapshots) ? x.snapshots : [],
    restore: true, categories: [], insights: []
  };
}

function promptVaultDecrypt(text, includeEmail) {
  modal('Unlock encrypted vault', '<p>Enter the passphrase used when exporting this <code>.signal-enc.json</code> backup.</p>' +
    field('Passphrase', 'unlockPass', '', 'password') +
    '<div class="actions">' + B('Unlock & preview', 'unlockVault', 'primary') + B('Cancel', 'import') + '</div>');
  dialog.dataset.vaultRaw = text;
  dialog.dataset.includeEmail = includeEmail ? '1' : '';
}

function openCsvMapper(text, includeEmail) {
  const info = NetworkCSV.inspect(text);
  const fields = [
    ['full', 'Full Name'], ['first', 'First Name'], ['last', 'Last Name'],
    ['company', 'Company / Organization'], ['title', 'Job Title / Position'],
    ['profile', 'LinkedIn Profile URL'], ['date', 'Connected Date'], ['email', 'Email Address']
  ];
  const headerOpts = sel => '<option value="-1">— Ignore —</option>' + info.headers.map((h, i) => '<option value="' + i + '" ' + (i === sel ? 'selected' : '') + '>' + esc(h) + '</option>').join('');
  const sampleTable = info.sampleRows.length ? '<div class="table" style="max-height:170px"><table><thead><tr>' + info.headers.map(h => '<th>' + esc(h) + '</th>').join('') + '</tr></thead><tbody>' + info.sampleRows.slice(0, 3).map(row => '<tr>' + info.headers.map((_, i) => '<td>' + esc(row[i] || '') + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>' : '';
  modal('Map CSV columns', '<p>Detected ' + num(info.totalRows) + ' rows and ' + info.headers.length + ' columns. Match headers to import cleanly.</p>' +
    sampleTable +
    '<div class="mapper-grid">' + fields.map(([k, lbl]) => '<label class="field">' + lbl + '<select id="map_' + k + '">' + headerOpts(info.autoMap[k]) + '</select></label>').join('') + '</div>' +
    '<div class="actions">' + B('Preview mapped rows', 'applyCsvMap', 'primary') + B('Back', 'import') + '</div>', true);
  dialog.dataset.csvRaw = text;
  dialog.dataset.includeEmail = includeEmail ? '1' : '';
}

async function parseSingleFile(f, opts) {
  if (!/\.zip$/i.test(f.name) && f.size > 16 * 1024 * 1024) throw Error('Choose files smaller than 16 MiB.');
  if (/\.zip$/i.test(f.name)) return NetworkArchive.read(f, opts);
  const text = await f.text();
  if (/\.json$/i.test(f.name)) {
    const parsed = JSON.parse(text);
    if (parsed?.format === 'signal-vault-1') return { vaultText: text };
    return readBackup(text, opts.includeEmail);
  }
  if (/\.vcf$/i.test(f.name)) return { rows: ContactCards.parse(text, opts), source: 'vCard' };
  if (/\.ics$/i.test(f.name)) return { rows: parseICS(text, opts), source: 'Calendar (.ics)' };
  try {
    return { rows: NetworkCSV.parse(text, opts), source: 'CSV' };
  } catch (err) {
    if (/Missing connection headers/i.test(err.message)) return { needsMap: text };
    throw err;
  }
}

async function loadFile(paste = false, forceMap = false) {
  const opts = { includeEmail: Boolean($('includeEmail')?.checked) };
  if (paste) return preview({ rows: ContactCards.parse($('pasted').value, opts), source: 'Paste' });
  const files = [...($('file')?.files || [])];
  if (!files.length) return fail('Select one or more files first.');
  $('error').textContent = 'Reading locally…';
  if (forceMap) {
    const csvFile = files.find(f => /\.csv$/i.test(f.name)) || files[0];
    if (/\.zip$/i.test(csvFile.name)) return fail('Choose a .csv file for column mapping.');
    return openCsvMapper(await csvFile.text(), opts.includeEmail);
  }
  if (files.length === 1) {
    const res = await parseSingleFile(files[0], opts);
    if (res.vaultText) return promptVaultDecrypt(res.vaultText, opts.includeEmail);
    if (res.needsMap) return openCsvMapper(res.needsMap, opts.includeEmail);
    return preview(res);
  }
  const merged = [];
  for (const f of files) {
    if (/\.zip$|\.json$/i.test(f.name)) return fail('Select one ZIP or JSON backup at a time, or multiple CSV/vCard/ICS files.');
    const res = await parseSingleFile(f, opts);
    if (res.needsMap) return openCsvMapper(res.needsMap, opts.includeEmail);
    merged.push(...res.rows);
  }
  return preview({ rows: merged, source: 'Multi-file (' + files.length + ')' });
}

async function scanAuthorizedFolder(pickNew = false) {
  if (typeof window.showDirectoryPicker !== 'function') return fail('Folder scanning is unavailable in this browser.');
  if (pickNew || !dirHandle) dirHandle = await window.showDirectoryPicker({ mode: 'read' });
  const opts = { includeEmail: Boolean($('includeEmail')?.checked) };
  const combined = [], nextDigests = { ...folderDigests };
  let scanned = 0, skippedUnchanged = 0;

  for await (const [name, entry] of dirHandle.entries()) {
    if (entry.kind !== 'file' || name.startsWith('.') || !/\.(csv|vcf|ics)$/i.test(name)) continue;
    const file = await entry.getFile();
    if (file.size > 16 * 1024 * 1024) continue;
    const buf = await file.arrayBuffer();
    const hashBuf = await crypto.subtle.digest('SHA-256', buf);
    const hex = Array.from(new Uint8Array(hashBuf)).map(b => b.toString(16).padStart(2, '0')).join('');
    if (folderDigests[name] === hex) { skippedUnchanged++; continue; }
    const text = new TextDecoder('utf-8', { fatal: false }).decode(buf);
    try {
      const rows = /\.vcf$/i.test(name) ? ContactCards.parse(text, opts) : /\.ics$/i.test(name) ? parseICS(text, opts) : NetworkCSV.parse(text, opts);
      combined.push(...rows);
      nextDigests[name] = hex;
      scanned++;
    } catch { /* skip incompatible CSVs safely */ }
  }
  if (!combined.length) {
    return fail(skippedUnchanged ? 'No new or modified contact files (' + skippedUnchanged + ' unchanged skipped).' : 'No readable CSV, vCard, or .ics contact files found in folder.');
  }
  preview({
    rows: combined,
    source: 'Folder scan',
    pendingDigests: nextDigests,
    insights: [scanned + ' new/modified file(s) parsed · ' + skippedUnchanged + ' unchanged file(s) skipped via SHA-256.']
  });
}

function preview(source) {
  if (source.rows.length > 100000) throw Error('Use a file with fewer than 100,000 contacts.');
  if (!source.rows.length) throw Error('No readable connections were returned.');
  if (Array.isArray(source.messageStats)) {
    source.rows.forEach((r, idx) => {
      const ms = source.messageStats[idx];
      if (!ms) return;
      const meta = ensureMeta(r);
      meta.firstMsgAt = ms.first || meta.firstMsgAt;
      meta.lastMsgAt = ms.last || meta.lastMsgAt;
    });
  }
  const old = net.mode === 'Demo' || source.restore ? [] : net.rows;
  const plan = source.restore || !old.length
    ? { rows: source.rows.map(r => classify(r)), added: source.rows.length, matched: 0, filled: Array(8).fill(0), pendingMatches: [], conflicts: [] }
    : planMerge(old, source.rows.map(r => classify(r)), { source: source.source || 'Import', today: today() });
  pending = { source, plan };
  const { added, matched, filled, pendingMatches, conflicts } = plan;
  modal('Preview import',
    '<p>' + num(source.rows.length) + ' rows · ' + num(added) + ' new · ' + num(matched) + ' matched by URL · ' + num(pendingMatches.length) + ' to review</p>' +
    '<div class="box">' + (source.restore ? 'Restoring replaces the current directory and outreach.' : old.length ? 'Existing companies, titles, emails, notes, and reminders are preserved by default.' : 'This replaces the demo. No sample contacts will be kept.') +
    '<p>' + num(filled[1]) + ' companies, ' + num(filled[2]) + ' positions and ' + num(filled[7]) + ' emails filled on known profiles.</p><p>' + num(source.rows.filter(r => r[7]).length) + ' emails in this batch.</p></div>' +
    (source.insights || []).map(x => '<small>' + esc(x) + '</small>').join('') +
    (pendingMatches.length ? '<h3>Review name matches</h3><p>Shared names require confirmation (best company/role matches listed first).</p>' + pendingMatches.map(({ r, options }, j) => '<label class="field">' + esc([r[0], r[2], r[1], r[7]].filter(Boolean).join(' · ')) + '<select id="choice' + j + '"><option value="">Skip</option><option value="add">Add separately</option>' + options.map(i => '<option value="' + i + '">Merge with ' + esc([plan.rows[i][0], plan.rows[i][2], plan.rows[i][1], plan.rows[i][4], plan.rows[i][7]].filter(Boolean).join(' · ')) + ' (#' + (i + 1) + ')</option>').join('') + '</select></label>').join('') : '') +
    (conflicts.length ? '<details><summary>' + conflicts.length + ' profile updates · keep current unless checked (checked updates archive old role in history)</summary>' + conflicts.map((c, k) => '<label class="row box"><input type="checkbox" id="replace' + k + '">' + esc(plan.rows[c.i][0] + ' (' + c.field + '): ' + c.oldValue + ' → ' + c.value) + '</label>').join('') + '</details>' : '') +
    '<div class="actions">' + B('Apply import', 'apply', 'primary') + B('Cancel', 'close') + '</div>');
}

function applyImport() {
  const { source, plan } = pending;
  const dStr = today();
  const prevRows = net.mode === 'Demo' ? [] : net.rows;
  for (const [k, c] of plan.conflicts.entries()) {
    if ($('replace' + k)?.checked) applyConflict(plan.rows, c, dStr);
  }
  for (const [j, m] of plan.pendingMatches.entries()) {
    const x = $('choice' + j).value;
    if (x === 'add') plan.add(m.r);
    else if (x !== '') plan.join(+x, m.r);
  }
  if (source.pendingDigests) folderDigests = source.pendingDigests;
  const nextRows = plan.rows.map(classify);
  const snapshots = Array.isArray(source.snapshots) ? source.snapshots.slice(0, 12) : (Array.isArray(net.snapshots) ? net.snapshots.slice(0, 12) : []);
  if (prevRows.length && !source.restore) {
    snapshots.unshift(computeSnapshotDiff(prevRows, nextRows, dStr));
  }
  backup = net;
  net = {
    rows: nextRows,
    contacts: source.contacts ?? (net.mode === 'Demo' ? [] : net.contacts),
    categories: source.categories || net.categories,
    insights: source.insights || net.insights,
    snapshots: snapshots.slice(0, 12),
    mode: 'Local',
    date: dStr
  };
  pending = null;
  clearFilters();
  update('Import contacts');
  go('overview');
  toast('Import applied. Undo is available in Data controls.');
}

function openPalette() {
  modal('Command palette',
    '<input type="search" id="cmdInput" class="wide" placeholder="Type a view, action, or contact name…" aria-label="Command search">' +
    '<div class="palette-list" id="cmdResults"></div>' +
    '<small>Tip: Press <span class="kbd">⌘K</span> or <span class="kbd">/</span> anywhere to search.</small>');
  const baseCmds = [
    { label: 'Go to Overview', hint: 'View', run: () => { dialog.close(); go('overview'); } },
    { label: 'Go to People Directory', hint: 'View', run: () => { dialog.close(); go('people'); } },
    { label: 'Go to Outreach Pipeline', hint: 'View', run: () => { dialog.close(); go('outreach'); } },
    { label: 'Go to Network Insights', hint: 'View', run: () => { dialog.close(); go('insights'); } },
    { label: 'Go to Feedback & Diagnostics', hint: 'View', run: () => { dialog.close(); go('feedback'); } },
    { label: 'Add Data / Import Contacts', hint: 'Action', run: () => intake() },
    { label: 'Explore LinkedIn Archive ZIP', hint: 'Action', run: () => archiveViewer() },
    { label: 'Data & Privacy / Encrypted Vault', hint: 'Action', run: () => controls() },
    { label: 'Switch Spectrum Theme', hint: 'Theme', run: () => { actions.themeCycle(); openPalette(); } },
    { label: 'Show Due Follow-Ups', hint: 'Triage', run: () => { dialog.close(); statusFilter = 'Due'; go('outreach'); } }
  ];
  let currentItems = [];
  const renderList = () => {
    const q = norm($('cmdInput').value);
    const cmds = baseCmds.filter(c => !q || norm(c.label + ' ' + c.hint).includes(q));
    const people = q ? net.rows.map((r, i) => [r, i]).filter(([r]) => norm(r.slice(0, 3).join(' ')).includes(q)).slice(0, 8) : [];
    currentItems = [
      ...people.map(([r, i]) => ({ label: r[0] + (r[1] ? ' · ' + r[1] : ''), hint: r[2] || 'Contact', run: () => detail(i) })),
      ...cmds
    ];
    $('cmdResults').innerHTML = !currentItems.length ? '<p class="empty">No matching commands or contacts.</p>' :
      currentItems.map((it, idx) => '<button type="button" class="palette-item ' + (idx === 0 ? 'selected' : '') + '" data-cmd-idx="' + idx + '"><span>' + esc(it.label) + '</span><span class="pill-sm">' + esc(it.hint) + '</span></button>').join('');
    for (const btn of $('cmdResults').querySelectorAll('[data-cmd-idx]')) {
      btn.onclick = () => currentItems[Number(btn.dataset.cmdIdx)]?.run();
    }
  };
  $('cmdInput').oninput = renderList;
  $('cmdInput').onkeydown = e => {
    if (e.key === 'Enter' && currentItems.length) {
      e.preventDefault();
      currentItems[0].run();
    }
  };
  renderList();
  setTimeout(() => $('cmdInput')?.focus(), 20);
}

let sheet = null, sheetOffset = 0, sheetFile = null;
function archiveViewer() {
  modal('Explore your archive', '<p>Open a LinkedIn ZIP to inspect raw CSV sheets locally in memory. Nothing is saved or added to the directory.</p><label class="field">Archive ZIP<input type="file" id="archive" accept=".zip"></label>' + B('List files', 'listFiles', 'primary') + '<div id="sheets"></div><small>Raw sheets stay in memory only while this dialog is open.</small>');
}
async function listFiles() {
  const file = $('archive').files[0];
  if (!file) return fail('Choose a ZIP archive.');
  const files = await NetworkArchive.list(file);
  if (!dialog.open || !$('sheets')) return;
  sheetFile = file;
  sheet = null;
  dialog.style.width = 'min(1060px,96vw)';
  $('sheets').innerHTML = '<label class="field">' + files.length + ' CSV files<select id="sheetSelect"><option value="">Choose a file to inspect</option>' + files.map(f => '<option value="' + Number(f.index) + '">' + esc(f.name) + '</option>').join('') + '</select></label><div id="sheetBody"></div>';
  $('sheetSelect').onchange = async e => {
    const index = e.target.value;
    $('sheetBody').replaceChildren();
    sheet = null;
    if (index === '') return;
    try {
      const current = await NetworkArchive.sheet(file, +index);
      if (!dialog.open || sheetFile !== file || $('sheetSelect')?.value !== index) return;
      sheet = current;
      sheetOffset = 0;
      $('sheetBody').innerHTML = '<div class="tools"><input aria-label="Find in this file" id="findSheet" placeholder="Find text in this file"></div><div id="sheetTable"></div>';
      $('findSheet').oninput = () => { sheetOffset = 0; showSheet(); };
      showSheet();
    } catch (err) { fail(err.message); }
  };
}
function showSheet() {
  const needle = norm($('findSheet').value);
  const matches = needle ? sheet.rows.filter(r => r.some(c => norm(c).includes(needle))) : sheet.rows;
  $('sheetTable').innerHTML = '<p>' + num(matches.length) + ' rows · ' + sheet.headers.length + ' fields</p><div class="table" style="max-height:46vh"><table id="csvTable"></table></div><div class="actions"><button data-do="sheetPrev" ' + (sheetOffset ? '' : 'disabled') + '>Previous</button> ' + (matches.length ? sheetOffset + 1 : 0) + '–' + Math.min(sheetOffset + 20, matches.length) + ' <button data-do="sheetNext" ' + (sheetOffset + 20 >= matches.length ? 'disabled' : '') + '>Next</button></div>';
  const tbl = $('csvTable');
  for (const [i, r] of [sheet.headers, ...matches.slice(sheetOffset, sheetOffset + 20)].entries()) {
    const tr = tbl.insertRow();
    for (const value of r) {
      const td = document.createElement(i ? 'td' : 'th');
      td.textContent = value;
      td.style.minWidth = '135px';
      tr.append(td);
    }
  }
}

function resetDetails() {
  sheetFile = sheet = pending = null;
  dialog.style.width = '';
  delete dialog.dataset.vaultRaw;
  delete dialog.dataset.csvRaw;
  dialog.replaceChildren();
}
dialog.addEventListener('close', () => { if (!dialog.open) resetDetails(); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && dialog.open) {
    e.preventDefault();
    dialog.close();
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openPalette();
    return;
  }
  if (dialog.open || e.target.matches('input,textarea,select')) return;
  if (e.key === '?' || (e.shiftKey && (e.key === '/' || e.code === 'Slash'))) {
    e.preventDefault();
    shortcutsModal();
    return;
  }
  if (e.key === '/') {
    e.preventDefault();
    clearFilters();
    go('people');
    setTimeout(() => $('search')?.focus(), 60);
    return;
  }
  if (page === 'people') {
    const pageRows = filtered().slice(offset, offset + 25);
    if (!pageRows.length) return;
    if (e.key === 'j' || e.key === 'ArrowDown') {
      e.preventDefault();
      if (document.activeElement?.matches('a,button')) document.activeElement.blur();
      focusedRowPos = Math.min(pageRows.length - 1, focusedRowPos + 1);
      showRows();
      $('results')?.querySelector('tr.kbd-focus .person')?.focus();
    } else if (e.key === 'k' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (document.activeElement?.matches('a,button')) document.activeElement.blur();
      focusedRowPos = Math.max(0, focusedRowPos <= 0 ? 0 : focusedRowPos - 1);
      showRows();
      $('results')?.querySelector('tr.kbd-focus .person')?.focus();
    } else if (focusedRowPos >= 0 && pageRows[focusedRowPos]) {
      const idx = pageRows[focusedRowPos][1];
      if (e.key === 'Enter' || e.key.toLowerCase() === 'i') { e.preventDefault(); detail(idx); }
      else if (e.key.toLowerCase() === 's') { e.preventDefault(); actions.toggleStar(idx); $('results')?.querySelector('tr.kbd-focus .person')?.focus(); }
      else if (e.key.toLowerCase() === 'o') { e.preventDefault(); actions.track(idx); }
    }
  }
});

const actions = {
  close: () => dialog.close(),
  palette: openPalette,
  import: intake,
  sources: controls,
  archive: archiveViewer,
  listFiles,
  sheetPrev: () => { sheetOffset -= 20; showSheet(); },
  sheetNext: () => { sheetOffset += 20; showSheet(); },
  themeCycle: () => {
    const idx = (themes.findIndex(t => t.id === themeId) + 1) % themes.length;
    themeId = themes[idx].id;
    disk.put('theme', themeId);
    applyTheme();
    if (page === 'overview') mountMap();
    if (page === 'insights') insightsView();
    toast('HUD spectrum set to ' + themes[idx].label + '.');
  },
  mapMode: v => { mapMode = v; overview(); track('Switch map mode'); },
  toggleMapMotion: () => { mapAnimate = !mapAnimate; overview(); },
  mapZoom: v => {
    if (!mapHandle) return;
    if (v === 'reset') mapHandle.resetView();
    else mapHandle.zoomBy(Number(v) || 1);
  },
  shortcutsModal,
  meetingBrief: v => openMeetingBrief(Number(v)),
  copyBrief: async () => {
    try { await navigator.clipboard.writeText($('briefPre')?.textContent || ''); toast('Meeting brief copied as Markdown.'); }
    catch { fail('Clipboard access unavailable.'); }
  },
  printBrief: () => window.print(),
  setBridge: v => { bridgeQuery = v; insightsView(); },
  goalDelta: v => {
    weeklyGoal = Math.max(1, Math.min(50, weeklyGoal + Number(v)));
    disk.put('weeklyGoal', weeklyGoal);
    outreach();
  },
  logTouchpoint: v => {
    const idx = Number(v), c = net.contacts[idx];
    if (!c) return;
    const kind = $('tpKind')?.value || 'Check-in';
    const note = $('tpNote')?.value?.trim() || '';
    if (!Array.isArray(c.touchpoints)) c.touchpoints = [];
    c.touchpoints.unshift({ at: today(), kind, note });
    c.date = today();
    const cad = Number($('cadence')?.value ?? c.cadenceDays ?? 0);
    c.cadenceDays = cad;
    if (cad > 0) c.due = later(cad);
    save();
    track('Log touchpoint');
    if (page === 'outreach') outreach();
    edit(idx);
    toast(cad > 0 ? 'Touchpoint logged · Next follow-up set +' + cad + 'd.' : 'Touchpoint logged.');
  },
  goInsights: () => go('insights'),
  dueTriage: () => { statusFilter = 'Due'; outreachView = 'table'; go('outreach'); },
  notifyDue: async () => {
    const count = net.contacts.filter(isDue).length;
    if (!count) return toast('No outreach follow-ups are due right now.');
    const msg = 'Signal Network: ' + count + ' outreach follow-up' + (count === 1 ? '' : 's') + ' due today.';
    if (typeof Notification === 'undefined') return toast(msg);
    const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (perm === 'granted') {
      new Notification('Signal Network', { body: msg });
      toast('Dispatched privacy-safe reminder (zero contact PII).');
    } else {
      toast(msg);
    }
  },
  group: v => { clearFilters(); filter = v; go('people'); },
  filterChat: v => { clearFilters(); chat = v; go('people'); },
  tag: v => { filter = v; offset = 0; showRows(); track('Filter roles'); },
  tagFilter: v => { tagFilter = tagFilter === v ? '' : v; offset = 0; showRows(); },
  pipeline: () => { statusFilter = ''; go('outreach'); },
  chart: v => { chart = v; bars(); track('Switch chart'); },
  company: v => { clearFilters(); company = v; go('people'); },
  month: v => { clearFilters(); month = v; go('people'); },
  clearScope: () => { company = month = ''; offset = 0; showRows(); },
  reset: () => { clearFilters(); directory(); },
  next: () => { offset += 25; showRows(); $('tags').scrollIntoView(); },
  prev: () => { offset -= 25; showRows(); $('tags').scrollIntoView(); },
  detail: v => detail(+v),
  newPerson: () => detail(-1),
  savePerson: v => savePerson(+v),
  deletePerson: v => {
    const idx = +v;
    if (!net.rows[idx]) return;
    if (confirm('Delete ' + net.rows[idx][0] + ' from this local directory?')) {
      net.rows.splice(idx, 1);
      selectedRows.clear();
      update('Delete contact');
    }
  },
  toggleStar: v => {
    const r = net.rows[+v];
    if (!r) return;
    const meta = ensureMeta(r);
    meta.starred = !meta.starred;
    save();
    track('Toggle VIP');
    if (page === 'people') showRows();
    else render();
  },
  addChipTag: v => {
    const inp = $('pTags');
    if (!inp) return;
    const cur = inp.value.split(',').map(x => x.trim()).filter(Boolean);
    if (!cur.includes(v)) cur.push(v);
    inp.value = cur.join(', ');
  },
  copyPerson: async v => {
    const r = net.rows[+v];
    if (!r) return;
    const summary = [r[0], [r[2], r[1]].filter(Boolean).join(' at '), r[4]].filter(Boolean).join(' · ');
    try { await navigator.clipboard.writeText(summary); toast('Copied safe contact summary (excludes private notes and email).'); }
    catch { fail('Clipboard access unavailable in this context.'); }
  },
  bulkTag: () => {
    const tag = prompt('Tag to add to ' + selectedRows.size + ' selected contact(s):')?.trim();
    if (!tag) return;
    for (const idx of selectedRows) {
      const r = net.rows[idx];
      if (!r) continue;
      const m = ensureMeta(r);
      if (!m.tags.includes(tag)) m.tags.push(tag);
    }
    selectedRows.clear();
    save();
    track('Bulk tag');
    showRows();
    toast('Tagged selected contacts.');
  },
  bulkOutreach: () => {
    let added = 0;
    for (const idx of selectedRows) {
      const r = net.rows[idx];
      if (!r) continue;
      const exists = net.contacts.some(c => r[4] ? c.url === r[4] : norm(c.name) === norm(r[0]) && norm(c.company) === norm(r[1]));
      if (!exists) {
        net.contacts.unshift({ name: r[0], company: r[1], title: r[2], url: r[4], date: today(), due: later(7), status: 'Saved', fee: 'Unknown', note: '' });
        added++;
      }
    }
    selectedRows.clear();
    save();
    track('Bulk outreach');
    showRows();
    toast('Queued ' + added + ' contact(s) into Outreach (Saved stage).');
  },
  exportSelected: () => {
    const rows = [...selectedRows].map(i => net.rows[i]).filter(Boolean).map(r => r.slice(0, 6));
    download('signal-selected.csv', NetworkCSV.stringify([['Name', 'Company', 'Position', 'Connected On', 'URL', 'Messages'], ...rows]), 'text/csv');
    toast('Exported ' + rows.length + ' selected contacts (emails & notes excluded).');
  },
  clearSelected: () => { selectedRows.clear(); showRows(); },
  track: v => {
    const r = net.rows[+v];
    edit(net.contacts.findIndex(c => r[4] ? c.url === r[4] : c.name === r[0] && c.company === r[1]), r);
  },
  outreachMode: v => { outreachView = v; outreach(); },
  moveStage: v => {
    const [idxStr, stage] = v.split(':');
    const c = net.contacts[Number(idxStr)];
    if (!c || !statuses.includes(stage)) return;
    c.status = stage;
    save();
    track('Move stage');
    outreach();
  },
  setDueOffset: v => {
    if ($('due')) $('due').value = v === '' ? '' : later(Number(v));
  },
  copyDraft: async () => {
    const text = $('draftBox')?.value?.trim();
    if (!text) return fail('Choose or write a draft first.');
    try { await navigator.clipboard.writeText(text); toast('Draft copied. Paste manually into LinkedIn or email.'); }
    catch { fail('Clipboard access unavailable.'); }
  },
  status: v => { statusFilter = v; outreach(); },
  edit: v => edit(+v),
  saveEntry: v => entry(+v),
  removeEntry: v => { if (confirm('Remove this entry from the outreach log?')) { net.contacts.splice(+v, 1); update('Remove outreach'); } },
  snooze: v => { net.contacts[+v].due = later(7); update('Snooze follow-up'); },
  snooze3: v => { net.contacts[+v].due = later(3); update('Snooze follow-up'); },
  mergePair: v => {
    const [a, b] = v.split(':').map(Number);
    if (!net.rows[a] || !net.rows[b]) return;
    if (confirm('Merge "' + net.rows[b][0] + '" into primary record "' + net.rows[a][0] + '"? Prior title/company will be preserved in history.')) {
      backup = net;
      net = { ...net, rows: mergeContacts(net.rows, a, b, today()), date: today() };
      update('Merge duplicate');
      toast('Merged duplicate pair. Undo available in Data controls.');
    }
  },
  openFeedback: () => { dialog.close(); go('feedback'); },
  events: () => inspectLog('activity'),
  reviews: () => inspectLog('reviews'),
  diagnostics: () => inspectLog('diagnostics'),
  copyDiag: async () => {
    try { await navigator.clipboard.writeText($('diagJson')?.textContent || ''); toast('Copied JSON to clipboard.'); }
    catch { fail('Clipboard access unavailable.'); }
  },
  exportLog: v => {
    const payload = v === 'reviews' ? reviews : v === 'diagnostics' ? buildDiagnosticBundle({ mode: net.mode, rows: net.rows, contacts: net.contacts, reviews, events, opt, theme: themeId }) : events;
    download('signal-' + v + '.json', JSON.stringify(payload, null, 2));
  },
  wipeEvents: () => { if (confirm('Clear all recorded actions on this device?')) { events = []; disk.clear('activity'); eventList(); } },
  addReview: () => {
    const kind = $('kind').value, rating = kind === 'Review' ? Number($('score').value) : 0, text = $('review').value.trim();
    if (!text || (kind === 'Review' && !rating)) return toast('Add feedback and choose a rating for reviews.');
    reviews.unshift({ date: today(), rating, kind, text });
    const ok = disk.put('reviews', reviews);
    track('Save feedback');
    feedback();
    toast(ok ? 'Saved locally. Nothing was published.' : 'Storage unavailable. Export before leaving.');
  },
  removeReview: v => { if (confirm('Remove this local entry?')) { reviews.splice(+v, 1); disk.put('reviews', reviews); feedback(); } },
  loadFile: () => loadFile(),
  mapCsv: () => loadFile(false, true),
  applyCsvMap: () => {
    const map = {};
    for (const k of ['full', 'first', 'last', 'company', 'title', 'profile', 'date', 'email']) {
      map[k] = Number($('map_' + k)?.value ?? -1);
    }
    const rows = NetworkCSV.parse(dialog.dataset.csvRaw, { includeEmail: dialog.dataset.includeEmail === '1', columnMap: map });
    preview({ rows, source: 'Mapped CSV' });
  },
  pickFolder: () => scanAuthorizedFolder(true),
  rescanFolder: () => scanAuthorizedFolder(false),
  clearFolderCache: () => { folderDigests = {}; save(); intake(); toast('Folder fingerprint cache cleared.'); },
  paste: () => loadFile(true),
  apply: applyImport,
  vaultPrompt,
  exportVault: async () => {
    const p1 = $('vaultPass1')?.value || '', p2 = $('vaultPass2')?.value || '';
    if (p1 !== p2) return fail('Passphrases do not match.');
    const cipher = await encryptVault({ format: 'signal-1', rows: net.rows, contacts: net.contacts, snapshots: net.snapshots || [] }, p1);
    download('signal-vault-' + today() + '.signal-enc.json', cipher);
    dialog.close();
    toast('Encrypted vault downloaded.');
  },
  unlockVault: async () => {
    const pass = $('unlockPass')?.value || '';
    const decrypted = await decryptVault(dialog.dataset.vaultRaw, pass);
    const includeEmail = dialog.dataset.includeEmail === '1';
    preview(readBackup(JSON.stringify(decrypted), includeEmail));
  },
  remember: async () => {
    if (rememberMode === 'idb') {
      rememberMode = 'memory';
      await SignalStorage.clear(key);
    } else {
      rememberMode = 'idb';
      lockedPassphrase = '';
      await save();
    }
    render();
    controls();
  },
  lockBrowserVaultPrompt,
  lockBrowserVault: async () => {
    const p1 = $('idbPass1')?.value || '', p2 = $('idbPass2')?.value || '';
    if (p1 !== p2) return fail('Passphrases do not match.');
    await SignalStorage.saveLocked(key, { format: 'signal-1', ...net, folderDigests }, p1);
    rememberMode = 'locked';
    lockedPassphrase = p1;
    hasLockedVault = true;
    dialog.close();
    render();
    toast('Workspace encrypted and stored in IndexedDB.');
  },
  unlockBrowserVaultPrompt,
  unlockBrowserVault: async () => {
    const pass = $('idbUnlockPass')?.value || '';
    const decrypted = await SignalStorage.unlock(key, pass);
    const loaded = readBackup(JSON.stringify({ format: 'signal-1', ...decrypted }), true);
    net = {
      rows: loaded.rows,
      contacts: loaded.contacts,
      snapshots: loaded.snapshots || [],
      categories: decrypted.categories || [],
      insights: decrypted.insights || [],
      mode: decrypted.mode || 'Local',
      date: decrypted.date || today()
    };
    if (decrypted.folderDigests) folderDigests = decrypted.folderDigests;
    rememberMode = 'locked';
    lockedPassphrase = pass;
    hasLockedVault = true;
    clearFilters();
    dialog.close();
    render();
    toast('Encrypted workspace unlocked.');
  },
  wipeBrowserStorage: async () => {
    if (confirm('Remove the saved browser copy from IndexedDB?')) {
      rememberMode = 'memory';
      lockedPassphrase = '';
      hasLockedVault = false;
      await SignalStorage.clear(key);
      render();
      controls();
    }
  },
  undo: () => {
    if (backup && confirm('Restore the previous snapshot? Changes since import will be lost.')) {
      net = backup;
      backup = null;
      clearFilters();
      update('Undo import');
    }
  },
  resetWorkspace: async () => {
    if (confirm('Remove workspace changes and return to the original data? Export a backup first.')) {
      net = structuredClone(window.privateSeed || sampleNetwork());
      net.rows.forEach(classify);
      backup = null;
      folderDigests = {};
      dirHandle = null;
      rememberMode = 'memory';
      lockedPassphrase = '';
      hasLockedVault = false;
      await SignalStorage.clear(key);
      clearFilters();
      update('Reset workspace');
    }
  },
  backup: () => download('signal-private-' + today() + '.json', JSON.stringify({ format: 'signal-1', rows: net.rows, contacts: net.contacts, snapshots: net.snapshots || [] })),
  export: () => {
    download('signal-directory.csv', NetworkCSV.stringify([['Name', 'Company', 'Position', 'Connected On', 'URL', 'Messages'], ...filtered().map(([r]) => r.slice(0, 6))]), 'text/csv');
    track('Export directory');
    toast('CSV excludes email addresses and private notes.');
  },
  sync: async () => {
    const x = await (await fetch('/api/connections')).json();
    if (x.error) return fail(x.error);
    preview({ rows: x.rows, insights: [x.rows.length + ' accessible names returned out of ' + x.total + ' connections.'] });
  },
  disconnect: async () => {
    const resp = await fetch('/api/disconnect', { method: 'POST' });
    if (!resp.ok) return fail('Could not disconnect.');
    intake();
  }
};

document.addEventListener('click', async e => {
  const button = e.target.closest('[data-do]');
  if (!button || button.disabled) return;
  try { await actions[button.dataset.do](button.dataset.val); }
  catch (err) { fail(err instanceof SyntaxError ? 'Check the format of the selected file.' : err.message); }
});
window.addEventListener('hashchange', () => { clearFilters(); openPage(); });
net.rows.forEach(classify);
openPage();
if (window.SignalStorage) {
  SignalStorage.load(key).then(rec => {
    if (!rec) return;
    if (rec.locked) {
      hasLockedVault = true;
      render();
    } else if (rec.data && Array.isArray(rec.data.rows)) {
      net = rec.data;
      net.rows.forEach(classify);
      if (net.folderDigests) folderDigests = net.folderDigests;
      rememberMode = 'idb';
      render();
    }
  }).catch(() => {});
}
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === '127.0.0.1' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
if (location.search.includes('linked=')) {
  intake();
  $('error').textContent = location.search.includes('linked=1') ? 'LinkedIn authorization complete.' : 'LinkedIn authorization was not completed.';
}
