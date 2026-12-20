'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const core = require('./network.js');

test('classifies titles across clusters and preserves user metadata', () => {
  const row = core.classify([
    'Ari Lane', 'Orbit Labs', 'Staff ML Platform Engineer', '2026-06-01',
    'https://www.linkedin.com/in/ari-lane', 5, [], '', { tags: ['VIP', 'VIP', ' Mentor '], starred: true, note: 'Met at summit' }
  ]);
  assert.ok(row[6].includes('AI & data'));
  assert.ok(row[6].includes('Engineering'));
  assert.deepEqual(row[8].tags, ['VIP', 'Mentor']);
  assert.equal(row[8].starred, true);
  assert.equal(row[8].note, 'Met at summit');

  const other = core.classify(['Sam Lee', 'Studio', 'Account Executive', '', '', 0, []]);
  assert.deepEqual(other[6], ['Other']);
});

test('ranks fuzzy name matches without auto-merging and logs role history on conflict approval', () => {
  const existing = [
    core.classify(['Jordan Lee', 'Acme Corp', 'Product Manager', '2025-01-10', 'https://www.linkedin.com/in/jordan-a', 2, []]),
    core.classify(['Jordan Lee', 'Brightpath', 'Senior PM', '2025-04-01', '', 4, [], '', { note: 'Keep private note' }]),
    core.classify(['Priya Nair', 'Northstar', 'Staff Engineer', '2025-02-01', 'https://www.linkedin.com/in/priya-nair', 7, []])
  ];
  const incoming = [
    core.classify(['Jordan Lee', 'Brightpath', 'Product Lead', '2026-01-05', '', 0, []]),
    core.classify(['Priya Nair', 'Meridian AI', 'Principal Engineer', '2026-02-10', 'https://www.linkedin.com/in/priya-nair', 1, []])
  ];

  const plan = core.planMerge(existing, incoming, { source: 'Paste', today: '2026-12-19' });
  assert.equal(plan.matched, 1); // Only exact URL match auto-joins
  assert.equal(plan.pendingMatches.length, 1);
  assert.equal(plan.pendingMatches[0].options[0], 1); // Brightpath record ranked first!
  assert.equal(plan.conflicts.length, 2); // Company & Title conflict for Priya

  for (const c of plan.conflicts) core.applyConflict(plan.rows, c, '2026-12-19');
  assert.equal(plan.rows[2][1], 'Meridian AI');
  assert.equal(plan.rows[2][2], 'Principal Engineer');
  assert.equal(plan.rows[2][5], 7); // Max message count preserved
  assert.ok(plan.rows[2][8].history.length >= 1);
  assert.equal(plan.rows[2][8].history[0].company, 'Meridian AI'); // Note: Company updated first then title, both prior states saved
  assert.equal(plan.rows[1][8].note, 'Keep private note');
});

test('parses ICS calendar attendees cleanly with email opt-in', () => {
  const ics = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    'DTSTART:20261114T170000Z',
    'ORGANIZER;CN="Elena Vance":mailto:elena@example.invalid',
    'ATTENDEE;CN=Marcus Hill:mailto:marcus@example.invalid',
    'ATTENDEE;CN=NoReply Bot:mailto:noreply@example.invalid',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');

  const noEmail = core.parseICS(ics);
  assert.equal(noEmail.length, 2);
  assert.equal(noEmail[0][0], 'Elena Vance');
  assert.equal(noEmail[0][3], '2026-11-14');
  assert.equal(noEmail[0][7], '');

  const withEmail = core.parseICS(ics, { includeEmail: true });
  assert.deepEqual(withEmail.map(r => r[7]), ['elena@example.invalid', 'marcus@example.invalid']);
});

test('detects and safely merges duplicate records while keeping role history', () => {
  const rows = [
    core.classify(['Alex Kim', 'Orbit', 'Engineer', '2025-01-01', '', 3, [], '', { tags: ['AI'], note: 'First note' }]),
    core.classify(['Alex Kim', 'Vertex', 'Staff Engineer', '2026-01-01', 'https://www.linkedin.com/in/alex-kim', 8, [], 'alex@example.invalid', { tags: ['Mentor'], note: 'Second note', starred: true }])
  ];
  const dupes = core.findDuplicates(rows);
  assert.equal(dupes.length, 1);
  assert.equal(dupes[0].reason, 'Shared name');

  const merged = core.mergeContacts(rows, 0, 1, '2026-12-19');
  assert.equal(merged.length, 1);
  assert.equal(merged[0][4], 'https://www.linkedin.com/in/alex-kim');
  assert.equal(merged[0][5], 8);
  assert.equal(merged[0][7], 'alex@example.invalid');
  assert.equal(merged[0][8].starred, true);
  assert.deepEqual(merged[0][8].tags, ['AI', 'Mentor']);
  assert.match(merged[0][8].note, /First note/);
  assert.match(merged[0][8].note, /Second note/);
  assert.equal(merged[0][8].history[0].company, 'Vertex');
});

test('computes deterministic signal scores, analytics, and redacted diagnostics without PII', () => {
  const rows = [
    core.classify(['Priya Nair', 'Meridian AI', 'ML Engineer', '2026-12-01', 'https://www.linkedin.com/in/priya', 10, [], 'priya@secret.invalid', { starred: true, note: 'Confidential note' }]),
    core.classify(['Sam Rivera', '', '', '2025-01-01', '', 0, [], ''])
  ];
  const contacts = [{ name: 'Priya Nair', url: 'https://www.linkedin.com/in/priya', status: 'Sent', date: '2026-12-10', due: '2026-12-18' }];
  const s1 = core.signalScore(rows[0], contacts, '2026-12-19');
  const s2 = core.signalScore(rows[1], contacts, '2026-12-19');
  assert.ok(s1 > 80 && s2 < 30);

  const stats = core.computeAnalytics(rows, contacts, '2026-12-19');
  assert.equal(stats.missingTitle, 1);
  assert.equal(stats.missingCompany, 1);
  assert.equal(stats.dueCount, 1);
  assert.equal(stats.overdueCount, 1);

  const diag = core.buildDiagnosticBundle({
    mode: 'Local',
    rows,
    contacts,
    reviews: [{ text: 'Sensitive feedback text', rating: 5 }],
    events: [{ at: '2026-12-19T00:00:00Z', action: 'View Overview' }, { at: '2026-12-19T00:01:00Z', action: 'View Overview' }],
    opt: true
  });
  const serialized = JSON.stringify(diag);
  assert.doesNotMatch(serialized, /Priya|Sam|Meridian|secret\.invalid|Confidential|Sensitive/);
  assert.equal(diag.aggregates.totalConnections, 2);
  assert.equal(diag.actionCounts['View Overview'], 2);
});

test('encrypts and decrypts vault backups with AES-GCM and rejects wrong passphrases', async () => {
  const payload = { format: 'signal-1', rows: [['Ari Lane', 'Orbit', 'Lead', '2026-01-01', '', 2, []]], contacts: [] };
  const encrypted = await core.encryptVault(payload, 'correct-horse-battery', 10000);
  assert.doesNotMatch(encrypted, /Ari Lane|Orbit/);
  const parsed = JSON.parse(encrypted);
  assert.equal(parsed.format, 'signal-vault-1');

  const decrypted = await core.decryptVault(encrypted, 'correct-horse-battery');
  assert.deepEqual(decrypted, payload);

  await assert.rejects(() => core.decryptVault(encrypted, 'wrong-passphrase'), /Incorrect passphrase/);
  await assert.rejects(() => core.encryptVault(payload, '123'), /at least 6/);
});

test('loads in a browser-like script context', () => {
  const sandbox = vm.createContext({});
  vm.runInContext(readFileSync(require.resolve('./network.js'), 'utf8'), sandbox);
  assert.ok(Array.isArray(sandbox.NetworkCore.GROUPS));
});
