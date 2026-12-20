const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');
const {parse} = require('./contacts.js');

const contacts = [
  'BEGIN:VCARD', 'VERSION:3.0', 'N:Lane;Ari;;;', 'FN:Ari J. Lane', 'ORG:Orbit\\, Inc.;Sales',
  'TITLE:Science\\; Engin', ' eering', 'EMAIL;TYPE=WORK:ari@example.org',
  'URL:https://other.example/', 'item1.X-SOCIALPROFILE;type=linkedin:https://uk.linkedin.com/in/ari-lane/?x=1',
  'NOTE:Do not export', 'TEL:1234567', 'END:VCARD', 'BEGIN:VCARD',
  'VERSION:4.0', 'N:Stone;Jo;A.;;', 'ORG:North Lab', 'EMAIL:invalid',
  'item2.EMAIL;TYPE=HOME:jo@example.org', 'URL:https://linkedin.com.evil.example/in/jo',
  'END:VCARD'
].join('\r\n');

test('handles folded and escaped vCard fields, grouped properties and named components', () => {
  assert.deepEqual(parse(contacts), [
    ['Ari J. Lane', 'Orbit, Inc.', 'Science; Engineering', '', 'https://www.linkedin.com/in/ari-lane', 0, [], ''],
    ['Jo A. Stone', 'North Lab', '', '', '', 0, [], '']
  ]);
  assert.equal(parse(contacts, {includeEmail: 'false'})[0][7], '');
  assert.deepEqual(parse(contacts, {includeEmail: true}).map(r => r[7]), ['ari@example.org', 'jo@example.org']);
});

test('interprets pasted connection cards, labels and dates', () => {
  const paste = [
    'Ari Lane’s profile picture', 'Ari Lane · 1st', '', 'Ari Lane', '', 'Analyst at North Lab',
    '', 'Connected on December 19, 2026', '', 'Message', 'Jo Stone', 'Developer @ Wave',
    'Connected on 12 Mar 2025', 'Message'
  ].join('\n');
  assert.deepEqual(parse(paste).map(r => r.slice(0, 4)), [
    ['Ari Lane', 'North Lab', 'Analyst', '2026-12-19'],
    ['Jo Stone', 'Wave', 'Developer', '2025-03-12']
  ]);
});

test('accepts separate plain blocks, ignores non-profile URLs and embedded email', () => {
  const paste = [
    'Ari Lane', 'Engineer at North Lab', 'ari@example.org', 'linkedin.com/in/ari-lane', '',
    'Name: Jo Stone', 'Title: Analyst jo.private@example.org', 'Company: Wave',
    'LinkedIn: https://linkedin.com/in/%2e%2e', 'Email: jo@example.org'
  ].join('\n');
  assert.deepEqual(parse(paste), [
    ['Ari Lane', 'North Lab', 'Engineer', '', 'https://www.linkedin.com/in/ari-lane', 0, [], ''],
    ['Jo Stone', 'Wave', 'Analyst', '', '', 0, [], '']
  ]);
  assert.deepEqual(parse(paste, {includeEmail: true}).map(r => r[7]), ['ari@example.org', 'jo@example.org']);
});

test('rejects incomplete cards, empty input and email-only input', () => {
  assert.throws(() => parse('BEGIN:VCARD\nFN:Lane'), /END:VCARD/);
  assert.throws(() => parse('   '), /UTF-8/);
  assert.throws(() => parse('ari@example.org'), /No named/);
});

test('loads in a browser-like script context', () => {
  const sandbox = vm.createContext({});
  for (const path of ['./csv.js', './contacts.js']) {
    vm.runInContext(readFileSync(require.resolve(path), 'utf8'), sandbox);
  }
  assert.equal(sandbox.ContactCards.parse(contacts)[0][1], 'Orbit, Inc.');
});

test('supports middot and pipe company separators in pasted cards', () => {
  const paste = 'Maya Chen\nPrincipal Engineer · Meridian AI\nhttps://www.linkedin.com/in/maya-chen\n\nLeo Vance\nDesigner | Forma Studio';
  assert.deepEqual(parse(paste).map(r => r.slice(0, 3)), [
    ['Maya Chen', 'Meridian AI', 'Principal Engineer'],
    ['Leo Vance', 'Forma Studio', 'Designer']
  ]);
});
