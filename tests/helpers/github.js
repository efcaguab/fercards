// Stands in for api.github.com. It has one repository, me/words, and one token that works: "good".
import { answered, file } from './words.js';

export class GitHub {
  text = null;         // what is in fercards.json, or null while there is no file
  version = 0;
  writes = 0;
  private = true;
  online = true;
  big = false;         // GitHub leaves out the content of files over 1 MB
  beforeWrite = null;  // runs once, just before a device writes

  get words() { return this.text ? JSON.parse(this.text).words : []; }

  // What another device does. It changes the words in the file...
  change(edit) {
    const words = this.words;
    edit(id => words.find(w => w.id === id));
    this.text = file(words);
    this.version++;
  }
  // ...or answers a card, such as "w3 f".
  answer(card, knew, date) {
    const [id, direction] = card.split(' ');
    this.change(find => { find(id)[direction] = answered({ [date]: knew }); });
  }

  async handle(route) {
    if (!this.online) return route.abort();
    const request = route.request(), path = request.url().split('/repos/')[1], sha = `v${this.version}`;
    const content = this.text && Buffer.from(this.text).toString('base64');
    const reply = (status, body = {}) => route.fulfill({ status, body: JSON.stringify(body), contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });

    if (request.method() === 'OPTIONS') return reply(200);
    if (request.headers().authorization !== 'Bearer good') return reply(401);
    if (path === 'me/words/') return reply(200, { private: this.private });
    if (path === `me/words/git/blobs/${sha}`) return reply(200, { content });
    if (path !== 'me/words/contents/fercards.json') return reply(404);
    if (request.method() === 'GET') return content ? reply(200, { sha, content: this.big ? '' : content }) : reply(404);

    this.beforeWrite?.();
    this.beforeWrite = null;
    const sent = request.postDataJSON();
    if (this.text && sent.sha !== `v${this.version}`) return reply(409);  // it was changed since it was read
    this.text = Buffer.from(sent.content, 'base64').toString();
    this.version++;
    this.writes++;
    return reply(200);
  }
}
