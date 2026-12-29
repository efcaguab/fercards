// Reads words from a file: a Fercards export (.json), a Mochi export (.mochi),
// or a Mochi markdown export (.zip).
import { directionFrom, idFor, source, target, textKey } from './languages.js';
import { today } from './schedule.js';
import { readBackup } from './store.js';

// Returns { words, skipped } or throws an Error with a message to show.
export async function readFile(file) {
  const start = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  if (start[0] !== 0x50 || start[1] !== 0x4b) {  // zip files start with "PK"
    let data;
    try { data = JSON.parse(await file.text()); } catch { throw new Error('This file can’t be read. Use a Fercards file or a Mochi export.'); }
    return { words: readBackup(data), skipped: 0 };
  }
  const files = await listZip(file);
  const data = files.find(f => /(^|\/)data\.json$/.test(f.name));
  if (data) return fromMochi(decodeTransit(JSON.parse(await data.text())));
  if (files.some(f => /(^|\/)data\.edn$/.test(f.name))) throw new Error('This Mochi export is in the EDN format. In Mochi, export again and choose JSON.');
  const cards = files.filter(f => f.name.endsWith('.md'));
  if (!cards.length) throw new Error('No cards found in this file.');
  return fromMarkdown(cards);
}

// ---------- Zip ----------

// Lists the files in a zip. Only the ones that are asked for get unpacked.
async function listZip(blob) {
  const tailStart = Math.max(0, blob.size - 65557);
  const tail = new DataView(await blob.slice(tailStart).arrayBuffer());
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('This zip file is damaged.');
  const count = tail.getUint16(end + 10, true), size = tail.getUint32(end + 12, true), offset = tail.getUint32(end + 16, true);
  const bytes = await blob.slice(offset, offset + size).arrayBuffer(), dir = new DataView(bytes);
  const files = [];
  for (let i = 0, p = 0; i < count; i++) {
    const nameLength = dir.getUint16(p + 28, true);
    const packed = dir.getUint32(p + 20, true), method = dir.getUint16(p + 10, true), at = dir.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(bytes, p + 46, nameLength));
    files.push({
      name,
      async text() {
        const head = new DataView(await blob.slice(at, at + 30).arrayBuffer());
        const from = at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
        const body = blob.slice(from, from + packed);
        return new Response(method === 8 ? body.stream().pipeThrough(new DecompressionStream('deflate-raw')) : body).text();
      },
    });
    p += 46 + nameLength + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
  }
  return files;
}

// ---------- Transit, the JSON dialect that Mochi writes ----------

// Turns it into plain values: maps become objects, ":remembered?" becomes
// "remembered?", dates become milliseconds. Repeated strings are written once
// and then referred to by a short code such as "^4", hence the cache.
export function decodeTransit(json) {
  let cache = [];
  const text = (s, isKey) => {
    if (s[0] === '^' && s !== '^ ') {
      const n = s.length === 2 ? s.charCodeAt(1) - 48 : (s.charCodeAt(1) - 48) * 44 + s.charCodeAt(2) - 48;
      return plain(cache[n]);
    }
    if (s.length > 3 && (isKey || /^~[:$#]/.test(s))) {
      if (cache.length === 44 * 44) cache = [];
      cache.push(s);
    }
    return plain(s);
  };
  const plain = s => {
    if (s[0] !== '~') return s;
    const rest = s.slice(2);
    switch (s[1]) {
      case ':': case '$': case 'u': return rest;
      case '#': return { tag: rest };
      case 't': case 'm': return /^-?\d+$/.test(rest) ? Number(rest) : Date.parse(rest);
      case 'i': case 'n': case 'd': case 'f': return Number(rest);
      case '?': return rest === 't';
      case '_': return null;
      default: return s.slice(1);  // "~~" and "~^" are an escaped ~ and ^
    }
  };
  const tagged = (tag, value) => tag === 'cmap' ? Object.fromEntries(value.flatMap((k, i) => i % 2 ? [] : [[k, value[i + 1]]])) : value;
  const walk = (v, isKey = false) => {
    if (typeof v === 'string') return text(v, isKey);
    if (Array.isArray(v)) {
      if (v[0] === '^ ') {
        const map = {};
        for (let i = 1; i < v.length; i += 2) { const k = walk(v[i], true); map[k] = walk(v[i + 1]); }
        return map;
      }
      if (!v.length) return [];
      const first = walk(v[0]);
      return first?.tag && v.length === 2 ? tagged(first.tag, walk(v[1])) : [first, ...v.slice(1).map(x => walk(x))];
    }
    if (v && typeof v === 'object') {
      const map = {};
      for (const [key, value] of Object.entries(v)) {
        const k = walk(key, true);
        if (k?.tag) return tagged(k.tag, walk(value));
        map[k] = walk(value);
      }
      return map;
    }
    return v;
  };
  return walk(json);
}

// ---------- Mochi cards ----------

const newWord = (id, text) => ({ id, ...text, from: 'mochi', added: 0, changed: 0, f: null, r: null });

// Splits the text of a card into the two chosen languages and a note, or null if it has no two sides.
export function parseCard(markdown) {
  const sides = markdown.replace(/<speech[^>]*>[^]*?<\/speech>/g, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').split(/\n\s*---\s*\n/);
  if (sides.length < 2) return null;
  const notes = [];
  const clean = side => side.split('\n').map(l => l.trim()).filter(l => {
    const tag = l.match(/^`(.+)`$/);
    if (tag) notes.push(tag[1]);
    return l && !tag;
  }).join('\n');
  let front = clean(sides[0]).replace(/^#+\s*/gm, '');
  if (front.includes('_coll._')) { front = front.replace('_coll._', '').trim(); notes.push('colloquial'); }
  const back = clean(sides.slice(1).join('\n'));
  return front && back ? { [target]: front, [source]: back, note: notes.join(', ') } : null;
}

// Mochi's review dates are whole days, so rounding finds the day in any time zone.
const dayOf = ms => Math.min(Math.round(ms / 864e5), today());

export function fromMochiReviews(reviews) {
  const list = (reviews || []).filter(r => Number.isFinite(r.date)).sort((a, b) => a.date - b.date);
  if (!list.length) return null;
  // Only the answers are taken over. When the card is due follows from them, see schedule.js.
  return { at: list.at(-1).date, log: list.map(r => [dayOf(r.date), r['remembered?'] ? 1 : 0]) };
}

function fromMochi(data) {
  const cards = [];
  const collect = decks => { for (const d of decks || []) if (!d['trashed?']) { cards.push(...(d.cards || [])); collect(d.decks); } };
  collect(data.decks);
  cards.push(...(data.cards || []));
  const words = new Map(), texts = new Set();
  let skipped = 0;
  for (const card of cards) {
    // Cards made from a template keep their sides in fields, with "name" as the front.
    const fields = Object.entries(card.fields || {}).map(([key, f]) => [f?.id ?? key, f?.value ?? f]).filter(([, v]) => typeof v === 'string' && v.trim());
    const front = fields.find(([id]) => id === 'name')?.[1] ?? card.name;
    const back = fields.filter(([id]) => id !== 'name').map(([, v]) => v).join('\n');
    const text = parseCard(card.content || '') || (front && back ? parseCard(`${front}\n---\n${back}`) : null);
    const key = text && textKey(text);
    if (!text || card['trashed?'] || card['archived?'] || texts.has(key)) { skipped++; continue; }
    texts.add(key);
    const id = idFor(String(card.id ?? `${text[target]}\n${text[source]}`.toLowerCase()).replace(/^:/, ''));
    // The front of a Mochi card is in the language you learn.
    words.set(id, { ...newWord(id, text), [directionFrom(target)]: fromMochiReviews(card.reviews), [directionFrom(source)]: fromMochiReviews(card['reverse-reviews']) });
  }
  if (!words.size) throw new Error('No cards with two sides found in this Mochi export.');
  return { words: [...words.values()], skipped };
}

async function fromMarkdown(files) {
  const words = [], texts = new Set();
  let skipped = 0;
  for (const file of files) {
    const text = parseCard(await file.text());
    const key = text && textKey(text);
    if (!text || texts.has(key)) { skipped++; continue; }
    texts.add(key);
    words.push(newWord(idFor(file.name.split('/').pop().split(' - ')[0].replace(/\.md$/, '')), text));
  }
  return { words, skipped };
}
