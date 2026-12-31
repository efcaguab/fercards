// Stands in for api.github.com. It has one repository, me/words, and one token that works.
import { createHash } from 'node:crypto';
import { answered, asWords } from './words.js';

const shaOf = text => createHash('sha1').update(text).digest('hex');
const DECK = 'decks/czech.json';

export class GitHub {
  files = {};          // path → text
  writes = [];         // the paths that devices wrote, in order
  reads = [];          // and the ones they read
  token = 'good';
  private = true;
  online = true;
  limited = false;     // whether there were too many requests
  beforeWrite = null;  // runs once, just before a device writes

  // The words of the first deck.
  get words() { return this.files[DECK] ? asWords(this.files[DECK]) : []; }
  deck = (id = 'czech') => JSON.parse(this.files[`decks/${id}.json`]).decks[0];

  // What another device does. It changes the cards in a file...
  change(edit, path = DECK) {
    const data = JSON.parse(this.files[path]), cards = data.words ?? data.decks[0].cards;
    edit(id => cards.find(w => w.id === id), data.decks?.[0]);
    this.files[path] = JSON.stringify(data);
  }
  // ...or answers a card, such as "w3 f".
  answer(card, knew, date, path) {
    const [id, direction] = card.split(' ');
    this.change(find => { find(id)[direction] = answered({ [date]: knew }); }, path);
  }
  async handle(route) {
    if (!this.online) return route.abort();
    const request = route.request(), path = request.url().split('/repos/')[1].replace(/^me\/words/i, 'me/words');
    const reply = (status, body = {}) => route.fulfill({ status, body: JSON.stringify(body), contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });

    if (request.method() === 'OPTIONS') return reply(200);
    if (this.limited) return reply(403, { message: 'You have exceeded a secondary rate limit. Please wait a few minutes before you try again.' });
    if (request.headers().authorization !== `Bearer ${this.token}`) return reply(401);
    if (path === 'me/words') return reply(200, { private: this.private });
    const paths = Object.keys(this.files), blob = path.match(/^me\/words\/git\/blobs\/(\w+)$/)?.[1];
    if (blob) {
      const found = paths.find(p => shaOf(this.files[p]) === blob);
      this.reads.push(found);
      return found ? reply(200, { content: Buffer.from(this.files[found]).toString('base64') }) : reply(404);
    }
    const [, name] = path.match(/^me\/words\/contents\/?(.*)$/) ?? [];
    if (name === undefined) return reply(404);
    if (request.method() === 'GET') {
      const entries = new Map(paths.filter(p => !name || p.startsWith(`${name}/`)).map(p => {
        const [part, ...more] = p.slice(name && name.length + 1).split('/'), full = name ? `${name}/${part}` : part;
        return [part, { name: part, path: full, type: more.length ? 'dir' : 'file', sha: more.length ? 'folder' : shaOf(this.files[full]) }];
      }));
      return entries.size ? reply(200, [...entries.values()]) : reply(404);
    }

    this.beforeWrite?.(name);
    this.beforeWrite = null;
    const { sha, content } = request.postDataJSON(), now = this.files[name];
    if (now !== undefined && !sha) return reply(422);  // it was made since the list was read
    if (now !== undefined && sha !== shaOf(now)) return reply(409);  // it was changed since it was read
    this.files[name] = Buffer.from(content, 'base64').toString();
    this.writes.push(name);
    return reply(200, { content: { sha: shaOf(this.files[name]) } });
  }
}
