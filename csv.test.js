'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const { parse, stringify } = require('./csv.js');

const header = 'First Name,Last Name,URL,Email Address,Company,Position,Connected On';

test('skips LinkedIn export notes, strips email, and preserves quoted values', () => {
  const csv = [
    '\uFEFFNotes:',
    '"This example has commas, quotes like ""this"", and\na line break."',
    '',
    header,
    'Zoë,Örn,https://www.linkedin.com/in/sample-x/?trk=abc,test@example.invalid,"Fictional, Inc.","Data ""science""\nlead",09 Feb 2024',
    ' , , , , , ,19 Dec 2026',
    '',
    ',,,,,,'
  ].join('\r\n');
  assert.deepEqual(parse(csv), [
    ['Zoë Örn', 'Fictional, Inc.', 'Data "science"\nlead', '2024-02-09', 'https://www.linkedin.com/in/sample-x', 0, []],
    ['', '', '', '2026-12-19', '', 0, []]
  ]);
});

test('recognizes reordered columns, BOM, alternate headers and CR-only separators', () => {
  assert.deepEqual(parse('\uFEFF"JOB_TITLE",Full Name,Company Name,Connection Date\rML lead,山田 太郎,Fictional Works,"February 29, 2024"'), [
    ['山田 太郎', 'Fictional Works', 'ML lead', '2024-02-29', '', 0, []]
  ]);
});

test('handles partial rows, leap years and invalid dates without local time conversions', () => {
  const dates = ['2024-02-29', '2/29/2024', '31/12/2024', '29 Feb 2023', '2024-13-01', 'not a date', ''];
  const csv = ['Name,Connected On', ...dates.map(day => 'Example,' + day), 'Only name'].join('\n');
  assert.deepEqual(parse(csv).map(row => row[3]), ['2024-02-29', '2024-02-29', '2024-12-31', '', '', '', '', '']);
});

test('keeps only validated LinkedIn profile URLs', () => {
  const urls = [
    'https://fr.linkedin.com/in/Zo%C3%AB-Test/#about',
    'http://linkedin.com/in/sample-123',
    'https://linkedin.com.evil.invalid/in/abc',
    'javascript:alert(1)',
    'https://linkedin.com@evil.invalid/in/abc',
    'https://linkedin.com/in/%2e%2e',
    'https://linkedin.com/in/test%2Fbad',
    'https://linkedin.com/in/broken%zz',
    'https://www.linkedin.com/company/example'
  ];
  const data = parse(['Name,Profile URL', ...urls.map(url => 'A,' + url)].join('\n'));
  assert.deepEqual(data.map(row => row[4]), [
    'https://www.linkedin.com/in/Zo%C3%AB-Test',
    'https://www.linkedin.com/in/sample-123',
    '', '', '', '', '', '', ''
  ]);
});

test('rejects unrelated files and truncated records with actionable errors', () => {
  assert.throws(() => parse('   '), /nonempty/i);
  assert.throws(() => parse('PK\0'), /UTF-8/);
  assert.throws(() => parse('City,Score\nLondon,1'), /headers/);
  assert.throws(() => parse(header), /no connection/i);
  assert.throws(() => parse(header + '\n"Test,Person'), /unclosed quote/i);
  assert.throws(() => parse('Name,Position\n"A"foo,Test'), /closing quote/i);
});

test('encodes commas, quotes, newlines, nulls and literal zero', () => {
  assert.equal(stringify([['a,b', 'A "title"', 'two\nlines'], [0, null, undefined]]),
    '"a,b","A ""title""","two\nlines"\r\n"0","",""');
  assert.equal(stringify([]), '');
  assert.throws(() => stringify(['invalid']), /array/i);
});

test('guards spreadsheet formula prefixes, whitespace and hidden characters', () => {
  for (const cell of ['=1', '+2', '-3', '@SUM(A1)', '  =1', '\ttext', '\n=1', '\u200B@foo', '＝1']) {
    assert.equal(stringify([[cell]]), '"' + "'" + cell + '"');
  }
});

test('browser script exposes the same API without a module loader', () => {
  const context = {};
  vm.runInNewContext(readFileSync(require.resolve('./csv.js'), 'utf8'), context);
  const csv = context.NetworkCSV.stringify([['Name', 'Title'], ['Sample', 'Engineer']]);
  assert.equal(context.NetworkCSV.parse(csv)[0][2], 'Engineer');
});

test('only imports email when explicitly enabled, including partial updates', () => {
  const input = 'Name,Email\nSample Person, sample@example.invalid ';
  const expected = ['Sample Person', '', '', '', '', 0, []];
  assert.deepEqual(parse(input), [expected]);
  assert.deepEqual(parse(input, { includeEmail: 'false' }), [expected]);
  assert.deepEqual(parse(input, { includeEmail: true }), [[...expected, 'sample@example.invalid']]);
  assert.deepEqual(parse(header + '\nSample,Person,,sample@example.invalid,,,', { includeEmail: true }),
    [[...expected, 'sample@example.invalid']]);
});

test('supports fields in Google Contacts exports', () => {
  for (const emailHeader of ['E-mail 1 - Value', 'Email 1 - Value']) {
    const input = 'Given Name,Family Name,Organization 1 - Name,Organization 1 - Title,' + emailHeader +
      '\nExample,Contact,Example Company,Manager,example@example.invalid';
    const record = ['Example Contact', 'Example Company', 'Manager', '', '', 0, []];
    assert.deepEqual(parse(input), [record]);
    assert.deepEqual(parse(input, { includeEmail: true }), [[...record, 'example@example.invalid']]);
  }
});

test('normalizes registered trademark characters in valid profile paths', () => {
  for (const ending of ['®', '%C2%AE']) {
    const info = parse('Name,URL\nSample,https://www.linkedin.com/in/sample' + ending);
    assert.equal(info[0][4], 'https://www.linkedin.com/in/sample%C2%AE');
  }
});

test('inspects headers and parses custom column mappings safely', () => {
  const { inspect } = require('./csv.js');
  const raw = '\uFEFFNotes:\n"Exported custom sheet"\n\nMember,Org,Role,Added,Link,Mail\nAri Lane,Orbit Labs,ML Lead,2026-06-15,https://www.linkedin.com/in/ari-lane,ari@example.invalid';
  const info = inspect(raw);
  assert.deepEqual(info.headers, ['Member', 'Org', 'Role', 'Added', 'Link', 'Mail']);
  assert.equal(info.totalRows, 1);
  assert.equal(info.autoMap.full, -1);
  assert.throws(() => parse(raw), /headers/);
  const mapped = parse(raw, {
    includeEmail: true,
    columnMap: { full: 0, company: 1, title: 2, date: 3, profile: 4, email: 5 }
  });
  assert.deepEqual(mapped, [
    ['Ari Lane', 'Orbit Labs', 'ML Lead', '2026-06-15', 'https://www.linkedin.com/in/ari-lane', 0, [], 'ari@example.invalid']
  ]);
  assert.throws(() => parse(raw, { columnMap: { full: 0 } }), /detail column/i);
});
