// Read only text the user supplies. No clipboard access, requests, or storage.
(function () {
  'use strict';
  const csv = typeof module !== 'undefined' && module.exports ? require('./csv.js') : globalThis.NetworkCSV;

  function address(value) {
    const email = value.replace(/^mailto:/i, '').trim();
    return email.length <= 254 && /^[^\s<>@,;:]+@[^\s<>@,;:]+\.[^\s<>@,;:]+$/.test(email) ? email : '';
  }

  function plainText(value) {
    // An email pasted in a headline must not leak into the default import.
    return value.split(/\s+/).filter(part => !(part.indexOf('@') > 0 || /^(?:https?:\/\/|www\.)/i.test(part))).join(' ').trim();
  }

  function record(card, includeEmail) {
    const name = plainText(card.name || '');
    if (!name) return null;
    // Reuse the same allowlist and date parser as the CSV importer.
    let url = '', date = '';
    for (const candidate of card.urls.length ? card.urls : ['']) {
      const row = csv.parse(csv.stringify([
        ['Name', 'URL', 'Connected On'], ['Contact', candidate, card.date || '']
      ]))[0];
      date = row[3];
      url = row[4];
      if (url) break;
    }
    return [name, plainText(card.company || ''), plainText(card.title || ''), date,
      url, 0, [], includeEmail ? card.email || '' : ''];
  }

  function unescapeField(text) {
    return text.replace(/\\([nN,;\\])/g, (_, ch) => /[nN]/.test(ch) ? ' ' : ch).trim();
  }

  function vCards(text, includeEmail) {
    const rows = [];
    let card;
    for (const line of text.replace(/\n[ \t]/g, '').split('\n')) {
      const keyEnd = line.indexOf(':');
      if (keyEnd < 0) continue;
      const meta = line.slice(0, keyEnd);
      const key = meta.split(';', 1)[0].split('.').pop().toUpperCase();
      const raw = line.slice(keyEnd + 1).trim();
      if (key === 'BEGIN' && /^vcard$/i.test(raw)) {
        if (card) throw new Error('Missing END:VCARD. Check the contact file.');
        card = {urls: []};
      } else if (card && key === 'END' && /^vcard$/i.test(raw)) {
        const row = record(card, includeEmail);
        if (row) rows.push(row);
        card = null;
      } else if (card && !/;ENCODING=(?:B|BASE64|QUOTED-PRINTABLE)(?:;|$)/i.test(meta)) {
        switch (key) {
          case 'FN': card.name = unescapeField(raw); break;
          case 'N': {
            const [last, first, middle] = raw.split(/(?<!\\);/).map(unescapeField);
            card.name ||= [first, middle, last].filter(Boolean).join(' ');
            break;
          }
          case 'ORG': card.company ||= unescapeField(raw.split(/(?<!\\);/, 1)[0]); break;
          case 'TITLE': card.title ||= unescapeField(raw); break;
          case 'EMAIL':
            if (includeEmail) card.email ||= address(raw);
            break;
          case 'URL':
          case 'X-SOCIALPROFILE':
            if (/linkedin\.com\/in\//i.test(raw)) card.urls.push(unescapeField(raw));
            break;
        }
      }
    }
    if (card) throw new Error('Missing END:VCARD. Check the contact file.');
    return rows;
  }

  function pastedCards(text, includeEmail) {
    const rows = [];
    let card = {urls: []};
    const finish = () => {
      const row = record(card, includeEmail);
      if (row) rows.push(row);
      card = {urls: []};
    };
    // LinkedIn often inserts blank lines inside a single card when copying.
    const hasButtons = /^[ \t]*Message[ \t]*$/im.test(text);
    for (const raw of text.split('\n')) {
      let line = raw.trim();
      if (line.length > 4096) throw new Error('Paste short contact lines or upload a vCard.');
      if (/^Message$/i.test(line) || (!line && !hasButtons)) {
        finish();
        continue;
      }
      if (!line || /^(?:More|Follow|Connect|Pending|Remove connection|View profile|Show more)$/i.test(line)
        || /(?:profile photo|profile picture|’s profile|'s profile)$/i.test(line)) continue;
      if (/^Connected (?:on|since)\b/i.test(line)) {
        card.date = line.replace(/^Connected (?:on|since)[:\s]*/i, '');
        continue;
      }
      if (/^(?:URL:|Profile URL:|LinkedIn(?: URL)?:|https?:\/\/|www\.|(?:[a-z]{2}\.)?linkedin\.com\/in\/)/i.test(line)) {
        const url = line.replace(/^(?:URL|Profile URL|LinkedIn(?: URL)?):\s*/i, '');
        if (/linkedin\.com\/in\//i.test(url)) card.urls.push(url);
        continue;
      }
      if (/^(?:e-?mail|mailto):/i.test(line) || address(line)) {
        if (includeEmail) card.email ||= address(line.replace(/^e-?mail:\s*/i, ''));
        continue;
      }
      if (/^(?:company|organization):/i.test(line)) {
        card.company = line.slice(line.indexOf(':') + 1).trim();
        continue;
      }
      if (/^(?:title|position):/i.test(line)) {
        card.title = line.slice(line.indexOf(':') + 1).trim();
        continue;
      }
      if (/^\w+:/.test(line) && !/^name:/i.test(line)) continue;
      line = plainText(line.replace(/^name:\s*/i, '').replace(/\s*[·•]\s*(?:1st|2nd|3rd)\+?$/i, ''));
      if (!line) continue;
      if (card.date && card.name && !hasButtons) finish();
      if (!card.name) card.name = line;
      else if (!card.title && line !== card.name) {
        const match = /^(.+?)\s+(?:at|@|[·•|])\s+(.+)$/i.exec(line);
        if (match) {
          card.title = match[1].trim();
          card.company = match[2].trim();
        } else {
          card.title = line;
        }
      }
    }
    finish();
    return rows;
  }

  function parse(text, options = {}) {
    if (typeof text !== 'string' || !text.trim() || text.includes('\0')) {
      throw new Error('Choose a UTF-8 vCard or paste one or more contact cards.');
    }
    if (text.length > 16 * 1024 * 1024) throw new Error('Contact text is too large. Import a smaller batch.');
    text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
    const reader = /^BEGIN:VCARD\s*$/im.test(text) ? vCards : pastedCards;
    const rows = reader(text, options.includeEmail === true);
    if (!rows.length) throw new Error('No named contacts found. Include a full name for each contact.');
    return rows;
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = {parse};
  else globalThis.ContactCards = {parse};
})();
