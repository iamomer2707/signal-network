// ZIP import is entirely local. read() returns connections and aggregate counts.
// list() and sheet() are separate, on-demand calls for reviewing private CSVs.
(function () {
  'use strict';

  const MiB = 1024 * 1024;
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  const invalid = () => { throw new Error('Invalid or unsafe ZIP. Choose an intact LinkedIn archive or its Connections.csv.'); };
  const tooLarge = () => { throw new Error('This archive exceeds the local import limits. Choose Connections.csv instead.'); };
  const view = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunk = async (file, start, length) => {
    if (start < 0 || start + length > file.size) invalid();
    const bytes = new Uint8Array(await file.slice(start, start + length).arrayBuffer());
    if (bytes.length !== length) invalid();
    return bytes;
  };

  // The central directory supplies sizes even for streamed ZIPs using data descriptors.
  async function directory(file) {
    if (!file || !Number.isSafeInteger(file.size) || file.size < 22) invalid();
    if (file.size >= 0xffffffff) tooLarge();
    const tailSize = Math.min(file.size, 22 + 65535);
    const tail = view(await chunk(file, file.size - tailSize, tailSize));
    let end = tailSize - 22;
    for (; end >= 0; end--) {
      if (tail.getUint32(end, true) === 0x06054b50 &&
          end + 22 + tail.getUint16(end + 20, true) === tailSize) break;
    }
    if (end < 0) invalid();
    const count = tail.getUint16(end + 10, true);
    const size = tail.getUint32(end + 12, true);
    const start = tail.getUint32(end + 16, true);
    if (count > 8192 || size > 8 * MiB) tooLarge();
    if (tail.getUint32(end + 4, true) || tail.getUint16(end + 8, true) !== count ||
        start + size !== file.size - tailSize + end) invalid();

    const bytes = await chunk(file, start, size);
    const d = view(bytes);
    const paths = new Set();
    const entries = [];
    let pos = 0, budget = 128 * MiB;
    for (let i = 0; i < count; i++) {
      if (pos + 46 > size || d.getUint32(pos, true) !== 0x02014b50) invalid();
      const u16 = off => d.getUint16(pos + off, true);
      const u32 = off => d.getUint32(pos + off, true);
      const length = u16(28), next = pos + 46 + length + u16(30) + u16(32);
      if (!length || length > 4096 || next > size || u16(34) || (u16(8) & ~0x80e) ||
          (u32(38) >>> 28) === 10) invalid();
      const name = utf8.decode(bytes.subarray(pos + 46, pos + 46 + length));
      if (/^[a-z]:|^\/|[\\\x00-\x1f]|(?:^|\/)\.{1,2}(?:\/|$)/i.test(name)) invalid();
      const path = name.toLowerCase();
      if (paths.has(path)) invalid();
      paths.add(path);
      const entry = {
        name, flags: u16(8), method: u16(10), crc: u32(16),
        packed: u32(20), unpacked: u32(24), offset: u32(42)
      };
      if (/\.csv$/.test(path) && !path.startsWith('__macosx/') && !/(?:^|\/)\./.test(path)) {
        if (![0, 8].includes(entry.method)) invalid();
        if (entry.unpacked > 64 * MiB || entry.packed > 65 * MiB || (budget -= entry.unpacked) < 0) tooLarge();
        entry.key = path.split('/').pop().replace(/(?:_\d+)?\.csv$/, '').replace(/[_-]+/g, ' ');
      }
      entries.push(entry);
      pos = next;
    }
    if (pos !== size) invalid();
    entries.sort((a, b) => a.offset - b.offset);
    for (let i = 0; i < entries.length; i++) {
      const item = entries[i];
      item.bound = entries[i + 1]?.offset ?? start;
      if (item.offset + 30 + item.packed > item.bound) invalid();
    }
    return entries.filter(item => item.key);
  }

  // Standard ZIP CRC-32 checks for truncation or corruption, not authenticity.
  const table = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
    return n;
  });
  async function unpack(file, e) {
    const header = view(await chunk(file, e.offset, 30));
    const nameSize = header.getUint16(26, true);
    const start = e.offset + 30 + nameSize + header.getUint16(28, true);
    if (header.getUint32(0, true) !== 0x04034b50 || header.getUint16(8, true) !== e.method ||
        header.getUint16(6, true) !== e.flags || start + e.packed > e.bound ||
        utf8.decode(await chunk(file, e.offset + 30, nameSize)) !== e.name) invalid();
    if (!(e.flags & 8) && (header.getUint32(14, true) !== e.crc ||
        header.getUint32(18, true) !== e.packed || header.getUint32(22, true) !== e.unpacked)) invalid();
    let stream = file.slice(start, start + e.packed).stream();
    if (e.method === 8) {
      let inflater;
      try { inflater = new DecompressionStream('deflate-raw'); }
      catch { throw new Error('This browser cannot read compressed ZIPs. Choose Connections.csv instead.'); }
      stream = stream.pipeThrough(inflater);
    }
    const result = new Uint8Array(e.unpacked);
    const reader = stream.getReader();
    let pos = 0, crc = -1;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (pos + value.byteLength > result.byteLength) invalid();
        result.set(value, pos);
        pos += value.byteLength;
        for (const byte of value) crc = (crc >>> 8) ^ table[(crc ^ byte) & 255];
      }
    } catch {
      await reader.cancel().catch(() => {});
      invalid();
    } finally {
      reader.releaseLock();
    }
    if (pos !== e.unpacked || (~crc >>> 0) !== e.crc) invalid();
    return result;
  }

  // Count complete records (including multiline quoted fields). Only decode
  // participant URL columns and YYYY-MM-DD date prefixes in messages; discard all other payloads as bytes.
  function countRecords(bytes, participants, isContacts = false, msgDates = null) {
    let start = bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191 ? 3 : 0;
    let quoted = false, nonempty = false, column = 0, header = true, count = 0;
    let dateCol = -1, rowDate = '';
    const wanted = new Set(), matched = new Set();
    for (let i = start; i <= bytes.length; i++) {
      // Bound CSV field and column costs before handing text to the contact parser.
      if (isContacts && (column > 255 || i - start > 65536)) tooLarge();
      const ch = bytes[i];
      if (ch === 34) {
        if (quoted && bytes[i + 1] === 34) { i++; continue; }
        quoted = !quoted;
      }
      if (ch > 32) nonempty = true;
      if (quoted || (i < bytes.length && ch !== 10 && ch !== 13 && ch !== 44)) continue;
      if (participants && (header || wanted.has(column) || column === dateCol) && i > start) {
        if (i - start > MiB) tooLarge();
        const cell = utf8.decode(bytes.subarray(start, i)).trim().replace(/^"|"$/g, '');
        if (header) {
          if (/^(sender|recipient) profile urls?$/i.test(cell)) wanted.add(column);
          else if (msgDates && /^date$/i.test(cell)) dateCol = column;
        } else if (column === dateCol) {
          const m = /^(\d{4}-\d{2}-\d{2})/.exec(cell);
          if (m) rowDate = m[1];
        } else {
          for (const match of cell.matchAll(/https?:\/\/(?:(?:www|[a-z]{2})\.)?linkedin\.com\/in\/([^\s/?#,;"]+)/gi)) {
            const key = slug(match[1]);
            if (participants.has(key)) matched.add(key);
          }
        }
      }
      start = i + 1;
      if (ch === 44) { column++; continue; }
      if (nonempty && !header) {
        count++;
        for (const key of matched) {
          participants.set(key, participants.get(key) + 1);
          if (msgDates && rowDate) {
            const cur = msgDates.get(key) || { first: rowDate, last: rowDate };
            if (rowDate < cur.first) cur.first = rowDate;
            if (rowDate > cur.last) cur.last = rowDate;
            msgDates.set(key, cur);
          }
        }
      }
      if (nonempty) header = false;
      nonempty = false;
      column = 0;
      rowDate = '';
      matched.clear();
    }
    if (quoted) invalid();
    return count;
  }

  function slug(value) {
    try { return decodeURIComponent(value).toLowerCase(); }
    catch { return ''; }
  }

  // Fixed labels keep unusual member-supplied filenames out of the summary.
  const labels = new Map([
    ['messages', 'Messages'], ['invitations', 'Invitations'],
    ['job applications', 'Job applications'], ['saved jobs', 'Saved jobs'],
    ['savedjobalerts', 'Saved job alerts'], ['company follows', 'Company follows'],
    ['learning', 'Learning'], ['skills', 'Skills'], ['certifications', 'Certifications'],
    ['education', 'Education'], ['positions', 'Positions'], ['projects', 'Projects'],
    ['volunteering', 'Volunteering'], ['recommendations received', 'Recommendations received'],
    ['recommendations given', 'Recommendations given'], ['shares', 'Shares'],
    ['comments', 'Comments'], ['reactions', 'Reactions'], ['events', 'Events']
  ]);

  async function read(file, options) {
    const entries = await directory(file);
    const contactFiles = entries.filter(e => e.key === 'connections');
    if (!contactFiles.length) throw new Error('This ZIP has no Connections.csv. Choose an archive that includes connections.');
    const csv = typeof module !== 'undefined' && module.exports ? require('./csv.js') : globalThis.NetworkCSV;
    const rows = [], participants = new Map();
    for (const e of contactFiles) {
      if (e.unpacked > 16 * MiB) tooLarge();
      const content = await unpack(file, e);
      if (countRecords(content, null, true) > 100005) tooLarge();
      const text = utf8.decode(content);
      // Only an explicit opt-in can include addresses from Connections.csv.
      const parsed = options?.includeEmail === true ? csv.parse(text, { includeEmail: true }) : csv.parse(text);
      for (const row of parsed) {
        if (rows.length >= 100000) tooLarge();
        rows.push(row);
        if (row[4]) participants.set(slug(row[4].split('/').pop()), 0);
      }
    }
    const counts = new Map([['Connections', rows.length]]);
    const msgDates = new Map();
    for (const e of entries) {
      if (e.key === 'connections') continue;
      const label = labels.get(e.key) || 'Other records';
      const count = countRecords(
        await unpack(file, e),
        e.key === 'messages' ? participants : null,
        false,
        e.key === 'messages' ? msgDates : null
      );
      counts.set(label, (counts.get(label) || 0) + count);
    }
    let linked = 0, active = 0;
    const messageStats = new Array(rows.length).fill(null);
    for (let idx = 0; idx < rows.length; idx++) {
      const row = rows[idx];
      if (!row[4]) continue;
      linked++;
      const key = slug(row[4].split('/').pop());
      row[5] = participants.get(key) || 0;
      if (row[5]) active++;
      if (msgDates.has(key)) messageStats[idx] = msgDates.get(key);
    }
    const insights = [
      linked + ' of ' + rows.length + ' connections have a usable profile link.',
      new Set(rows.map(r => r[1].trim().toLowerCase()).filter(Boolean)).size + ' distinct company names appear in the network.'
    ];
    if (counts.has('Messages')) insights.push(active + ' connections matched a sender or recipient in the message archive, including group chats.');
    if (counts.has('Job applications')) insights.push(counts.get('Job applications') + ' application records appear in the archive.');
    return { rows, categories: Array.from(counts, ([name, count]) => ({ name, count })), insights, messageStats };
  }

  // Return display labels only. The index, never the truncated path, selects a CSV.
  async function list(file) {
    return (await directory(file)).map((entry, index) => {
      const label = entry.name.replace(/[\p{Cc}\p{Cf}\u2028\u2029<>]/gu, '\uFFFD');
      const name = label.length <= 150 ? label : label.slice(0, 149).replace(/[\uD800-\uDBFF]$/, '') + '…';
      return { name, index };
    });
  }

  // Read only the selected sheet. All values, including dates, URLs and formulas,
  // are inert strings. Callers must display them with textContent and never cache them.
  async function sheet(file, index) {
    if (!Number.isSafeInteger(index) || index < 0) throw new Error('Choose a CSV from this archive.');
    const entry = (await directory(file))[index];
    if (!entry) throw new Error('Choose a CSV from this archive.');
    const contacts = entry.key === 'connections';
    if (contacts && entry.unpacked > 16 * MiB) tooLarge();
    const bytes = await unpack(file, entry);
    // Apply the existing 256-column / 64 KiB field guards before allocating strings.
    if (countRecords(bytes, null, true) > 100005) tooLarge();
    const text = utf8.decode(bytes); // TextDecoder removes the initial UTF-8 BOM.
    const rows = [];
    let headers, preamble = false, cells = 0, row = [], start = 0, quoted = false;
    for (let i = 0; i <= text.length; i++) {
      const ch = text[i];
      if (ch === '"') {
        if (quoted && text[i + 1] === '"') { i++; continue; }
        quoted = !quoted;
      }
      if (quoted || (i < text.length && ch !== ',' && ch !== '\n' && ch !== '\r')) continue;
      if (++cells > 2000000) tooLarge();
      const raw = text.slice(start, i);
      row.push(raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1).replace(/""/g, '"') : raw);
      if (ch === '\r' && text[i + 1] === '\n') i++;
      start = i + 1;
      if (ch === ',') continue;
      const record = row;
      row = [];
      if (record.length === 1 && !raw.length) {
        preamble = false;
        continue;
      }
      if (!headers) {
        if (contacts && record.length === 1 && /^notes:$/i.test(record[0].trim())) {
          preamble = true;
          continue;
        }
        if (preamble && record.length === 1) continue;
        headers = record;
        continue;
      }
      if (rows.length >= 100000) tooLarge();
      while (headers.length < record.length) headers.push('Column ' + (headers.length + 1));
      rows.push(record);
    }
    return { headers: headers || [], rows };
  }

  const api = { read, list, sheet };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.NetworkArchive = api;
})();
