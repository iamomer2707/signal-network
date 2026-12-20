// Browser script and CommonJS module. No network or storage access.
(function () {
  'use strict';

  // Scan whole records so quoted commas, newlines and escaped quotes survive.
  function* records(text) {
    let row = [], value = '', quoted = false, closed = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch !== '"') value += ch;
        else if (text[i + 1] === '"') { value += '"'; i++; }
        else { quoted = false; closed = true; }
      } else if (ch === ',' || ch === '\n' || ch === '\r') {
        row.push(value);
        value = '';
        closed = false;
        if (ch !== ',') {
          if (ch === '\r' && text[i + 1] === '\n') i++;
          yield row;
          row = [];
        }
      } else if (closed) {
        if (!/\s/.test(ch)) throw new Error('Unexpected text after a closing quote in the CSV.');
      } else if (ch === '"' && !value.trim()) {
        value = '';
        quoted = true;
      } else {
        value += ch;
      }
    }
    if (quoted) throw new Error('An unclosed quote was found. Check that the CSV download is complete.');
    if (row.length || value || closed) yield [...row, value];
  }

  const aliases = {
    first: ['first name', 'given name', 'firstname'],
    last: ['last name', 'surname', 'family name', 'lastname'],
    full: ['name', 'full name', 'connection name'],
    company: ['company', 'company name', 'current company', 'organization', 'employer', 'organization 1 name', 'organization name'],
    title: ['position', 'title', 'job title', 'current position', 'headline', 'organization 1 title', 'organization title'],
    email: ['email', 'e mail', 'email address', 'e mail address', 'email 1 value', 'e mail 1 value', 'primary email'],
    profile: ['url', 'profile url', 'linkedin url', 'linkedin profile url', 'profile link'],
    date: ['connected on', 'connected date', 'connection date', 'date connected', 'connected since']
  };

  function header(row) {
    const keys = row.map(cell => cell.trim().toLowerCase().replace(/[\s_-]+/g, ' '));
    const cols = {};
    for (const [key, names] of Object.entries(aliases)) {
      cols[key] = keys.findIndex(name => names.includes(name));
    }
    if (cols.first < 0 && cols.last < 0 && cols.full < 0) return null;
    if (cols.company < 0 && cols.title < 0 && cols.profile < 0 && cols.date < 0 && cols.email < 0) return null;
    return cols;
  }

  // Keep only the public profile path. Discard tracking parameters and fragments.
  function profileUrl(value) {
    const match = /^(?:https?:\/\/)?(?:(?:www|[a-z]{2})\.)?linkedin\.com\/in\/([^/?#\\]+)\/?(?:[?#].*)?$/i.exec(value);
    if (!match) return '';
    try {
      const slug = decodeURIComponent(match[1]);
      if (!/^[\p{L}\p{M}\p{N}\u00ae_-]+$/u.test(slug)) return '';
      return 'https://www.linkedin.com/in/' + encodeURIComponent(slug);
    } catch {
      return '';
    }
  }

  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  function isoDate(value) {
    const parts = value.toLowerCase().split(/[\s,./-]+/);
    if (parts.length !== 3) return '';
    let [day, month, year] = parts;
    if (day.length === 4 && /^\d{4}$/.test(day)) [year, day] = [day, year];
    else if (/^[a-z]/.test(day)) [day, month] = [month, day];
    else if (value.includes('/') && +day <= 12) [day, month] = [month, day];
    if (/^[a-z]+$/.test(month)) month = String(months.indexOf(month.slice(0, 3)) + 1);
    if (!/^\d{4}$/.test(year) || !/^\d{1,2}$/.test(month) || !/^\d{1,2}$/.test(day)) return '';
    const result = [year, month.padStart(2, '0'), day.padStart(2, '0')].join('-');
    return new Date(Date.UTC(+year, +month - 1, +day)).toISOString().slice(0, 10) === result ? result : '';
  }

  function parse(text, { includeEmail = false } = {}) {
    if (typeof text !== 'string' || !text.trim()) throw new Error('Choose a nonempty Connections.csv file.');
    if (text.includes('\0')) throw new Error('Choose a UTF-8 CSV file extracted from your LinkedIn archive.');
    const result = [];
    let cols;
    for (const row of records(text.replace(/^\uFEFF/, ''))) {
      if (!cols) {
        cols = header(row);
        continue;
      }
      if (row.every(cell => !cell.trim())) continue;
      const read = key => (row[cols[key]] || '').trim();
      const name = read('full') || [read('first'), read('last')].filter(Boolean).join(' ');
      const company = read('company'), title = read('title');
      const date = isoDate(read('date')), profile = profileUrl(read('profile'));
      const email = includeEmail === true ? read('email') : '';
      if (name || company || title || date || profile || email) {
        const record = [name, company, title, date, profile, 0, []];
        if (includeEmail === true) record.push(email);
        result.push(record);
      }
    }
    if (!cols) throw new Error('Missing connection headers. Choose LinkedIn’s Connections.csv file.');
    if (!result.length) throw new Error('The CSV contains headers but no connection records.');
    return result;
  }

  function encodeCell(value) {
    let text = String(value ?? '');
    // Quote delimiters and escape spreadsheet formulas, including hidden prefixes.
    if (/^[\s\p{Cc}\p{Cf}]*[=+@\-＝＋＠－]|^[\t\r\n]/u.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  }

  function stringify(rows) {
    if (!Array.isArray(rows) || !rows.every(Array.isArray)) throw new TypeError('Expected an array of CSV rows.');
    return rows.map(row => row.map(encodeCell).join(',')).join('\r\n');
  }

  const api = { parse, stringify };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.NetworkCSV = api;
})();
