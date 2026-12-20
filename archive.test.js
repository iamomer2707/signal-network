'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { deflateRawSync } = require('node:zlib');
const vm = require('node:vm');
const { readFileSync } = require('node:fs');
const { read } = require('./archive.js');

// Build tiny synthetic fixtures for both stored and streamed-deflate ZIP entries.
function zip(entries) {
  const parts = [], directory = [];
  let offset = 0;
  for (const [path, text, options = {}] of entries) {
    const name = Buffer.from(path), input = Buffer.from(text);
    const packed = options.store ? input : deflateRawSync(input);
    const local = Buffer.alloc(30), central = Buffer.alloc(46), descriptor = Buffer.alloc(options.store ? 0 : 16);
    const fields = Buffer.alloc(12);
    let crc = -1;
    for (const byte of input) {
      crc ^= byte;
      for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    fields.writeUInt32LE(options.badCRC ? 0 : ~crc >>> 0);
    fields.writeUInt32LE(packed.length, 4);
    fields.writeUInt32LE(options.size ?? input.length, 8);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(options.flags ?? (options.store ? 0 : 2056), 6);
    local.writeUInt16LE(options.store ? 0 : 8, 8);
    local.writeUInt16LE(name.length, 26);
    if (options.store) fields.copy(local, 14);
    else {
      descriptor.writeUInt32LE(0x08074b50);
      fields.copy(descriptor, 4);
    }
    central.writeUInt32LE(0x02014b50);
    local.copy(central, 6, 4);
    fields.copy(central, 16);
    central.writeUInt32LE(offset, 42);
    parts.push(local, name, packed, descriptor);
    directory.push(central, name);
    offset += local.length + name.length + packed.length + descriptor.length;
  }
  const end = Buffer.alloc(22), cd = Buffer.concat(directory);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Blob([...parts, cd, end]);
}

const contacts = ['Connections.csv', 'Name,Company,URL,Email Address\nAlpha,Example,https://www.linkedin.com/in/alpha,secret@example.invalid\nBeta,example,https://linkedin.com/in/beta,\nGamma,,,' ];
test('groups split files, honors quoted newlines, counts each participant once per message', async () => {
  const result = await read(zip([
    ['messages.csv', '\uFEFF"SENDER PROFILE URL","RECIPIENT PROFILE URLS","CONTENT"\r\n' +
      'https://www.linkedin.com/in/alpha,"https://linkedin.com/in/ALPHA, https://linkedin.com/in/beta/","secret\nsecret ""text"""\r\n' +
      'https://linkedin.com/in/test,https://www.linkedin.com/in/alpha?trk=t,"https://linkedin.com/in/beta"\r\n'],
    contacts,
    ['Invitations.csv', 'Name,Notes\nsecret,"private\ntext"\n', { store: true }],
    ['Jobs/Job Applications.csv', 'Company\rA\rB'],
    ['Jobs/Job Applications_1.csv', 'Company\nC\n'],
    ['secret.csv', 'Name\nsecret'],
    ['secret.jpg', 'data']
  ]));
  assert.deepEqual(result.rows.map(row => row[5]), [2, 1, 0]);
  assert.deepEqual(Object.fromEntries(result.categories.map(c => [c.name, c.count])), {
    Connections: 3, Messages: 2, Invitations: 1, 'Job applications': 3, 'Other records': 1
  });
  assert.equal(result.insights.length, 4);
  assert.doesNotMatch(JSON.stringify(result), /secret|private|example.invalid/);
});

test('extracts first and last message date bounds without exposing message text', async () => {
  const result = await read(zip([
    ['messages.csv', 'SENDER PROFILE URL,RECIPIENT PROFILE URLS,DATE,CONTENT\n' +
      'https://www.linkedin.com/in/alpha,https://www.linkedin.com/in/beta,2024-03-10 12:00:00 UTC,"secret message 1"\n' +
      'https://www.linkedin.com/in/alpha,https://www.linkedin.com/in/beta,2025-11-22 08:30:00 UTC,"secret message 2"\n'],
    contacts
  ]));
  assert.deepEqual(result.messageStats[0], { first: '2024-03-10', last: '2025-11-22' });
  assert.deepEqual(result.messageStats[1], { first: '2024-03-10', last: '2025-11-22' });
  assert.equal(result.messageStats[2], null);
  assert.doesNotMatch(JSON.stringify(result), /secret message/);
});

test('browser global works with a stored Connections CSV and no messages', async () => {
  const context = vm.createContext({ TextDecoder, NetworkCSV: require('./csv.js') });
  vm.runInContext(readFileSync(require.resolve('./archive.js'), 'utf8'), context);
  const result = await context.NetworkArchive.read(zip([[...contacts, { store: true }]]));
  assert.equal(result.rows.length, 3);
  assert.equal(result.insights.length, 2);
  assert.equal(result.rows[0][5], 0);
});

test('only an explicit boolean opt-in forwards the email option to the connections parser', async () => {
  const calls = [];
  const context = vm.createContext({ TextDecoder, NetworkCSV: {
    parse(text, options) {
      calls.push(options?.includeEmail);
      const rows = require('./csv.js').parse(text);
      if (options?.includeEmail) rows[0][7] = 'contact@example.invalid';
      return rows;
    }
  } });
  vm.runInContext(readFileSync(require.resolve('./archive.js'), 'utf8'), context);
  const file = zip([[...contacts, { store: true }], ['Email Addresses.csv', 'Email\nprivate@example.invalid', { store: true }]]);
  for (const opt of [undefined, false, 'true', true]) {
    const result = await context.NetworkArchive.read(file, { includeEmail: opt });
    assert.equal(result.rows[0][7], opt === true ? 'contact@example.invalid' : undefined);
    assert.doesNotMatch(JSON.stringify(result), /private@example\.invalid/);
  }
  assert.deepEqual(calls, [undefined, undefined, undefined, true]);
});

test('rejects malformed, unsafe or unsupported archives before returning data', async () => {
  for (const input of [
    new Blob(['not a zip']),
    zip([contacts]).slice(0, -2),
    zip([['../Connections.csv', contacts[1]]]),
    zip([contacts, ['connections.csv', 'junk']]),
    zip([[...contacts, { badCRC: true }]]),
    zip([[...contacts, { flags: 1 }]]),
    zip([[...contacts, { size: 3 }]]),
    zip([[...contacts, { size: 128 * 1024 * 1024 }]]),
    zip([['Other.csv', 'header\nvalue']])
  ]) await assert.rejects(read(input), /ZIP|limit|Connections\.csv/);
});

test('lists only available CSVs, with bounded display labels and stable numeric selections', async () => {
  const { list, sheet } = require('./archive.js');
  const file = zip([
    ['recording.aac', 'skip'],
    ['Jobs/App Requests_1.csv', 'Name,Value\na,1'],
    ['private/' + '🚀'.repeat(90) + '.CSV', 'Label\nsecret'],
    ['<tag>\u202e.csv', 'test\n2'],
    ['__MACOSX/._test.csv', 'ignored']
  ]);
  const files = await list(file);
  assert.deepEqual(files.map(f => f.index), [0, 1, 2]);
  assert.equal(files[0].name, 'Jobs/App Requests_1.csv');
  assert.ok(files[1].name.length <= 150);
  assert.ok(files[1].name.endsWith('…'));
  assert.doesNotMatch(files[1].name, /[\ud800-\udfff]/u);
  assert.doesNotMatch(files[2].name, /[<>\u202e]/u);
  assert.deepEqual(await sheet(file, 1), { headers: ['Label'], rows: [['secret']] });
  for (const index of [-1, '0', 0.5, 3, NaN]) await assert.rejects(sheet(file, index), /Choose a CSV/);
});

test('private sheet review preserves raw fields, UTF-8, multiline content, blank values and quoted commas', async () => {
  const { sheet } = require('./archive.js');
  const file = zip([
    ['Connections.csv', '\uFEFFNotes:\r\n"One note,\nand a second"\r\n\r\n' + contacts[1]],
    ['messages.csv', '\uFEFF"Subject","Text",Flag,Footer\r\n"東京, ☀","a\r\nb ""quote""",001,\r\n,=1+1,<tag>,  x  '],
    ['Notes.csv', 'Notes:\nsecret', { store: true }],
    ['Other.csv', ''],
    ['Unknown.csv', 'Tag\nvalue,second']
  ]);
  const conn = await sheet(file, 0);
  assert.deepEqual(conn.headers, ['Name', 'Company', 'URL', 'Email Address']);
  assert.equal(conn.rows.length, 3);
  assert.equal(conn.rows[0][3], 'secret@example.invalid');
  assert.deepEqual(await sheet(file, 1), {
    headers: ['Subject', 'Text', 'Flag', 'Footer'],
    rows: [['東京, ☀', 'a\r\nb "quote"', '001', ''], ['', '=1+1', '<tag>', '  x  ']]
  });
  assert.deepEqual(await sheet(file, 2), { headers: ['Notes:'], rows: [['secret']] });
  assert.deepEqual(await sheet(file, 3), { headers: [], rows: [] });
  assert.deepEqual(await sheet(file, 4), { headers: ['Tag', 'Column 2'], rows: [['value', 'second']] });
  assert.doesNotMatch(JSON.stringify(await read(file)), /secret|quote|<tag>|example.invalid|Notes.csv/);
  assert.equal((await read(file, {includeEmail: true})).rows[0][7], 'secret@example.invalid');
});

test('sheet checks limits and inflates only the requested CSV in a browser-like environment', async () => {
  const context = vm.createContext({ TextDecoder });
  vm.runInContext(readFileSync(require.resolve('./archive.js'), 'utf8'), context);
  const { list, sheet } = context.NetworkArchive;
  const file = zip([
    ['good.csv', 'a\nb', { store: true }],
    ['bad.csv', 'secret', { store: true, badCRC: true }],
    ['too-wide.csv', 'x,'.repeat(256) + 'x', { store: true }],
    ['too-long.csv', 'a\n' + 'b\n'.repeat(100001), { store: true }],
    ['big-field.csv', 'a\n' + 'b'.repeat(65537), { store: true }],
    ['unfinished.csv', 'a\n"unfinished', { store: true }]
  ]);
  assert.equal((await list(file)).length, 6);
  assert.equal((await sheet(file, 0)).rows[0][0], 'b');
  for (let i = 1; i < 6; i++) await assert.rejects(sheet(file, i), /ZIP|limits/);
});
