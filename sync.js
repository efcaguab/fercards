// Optional sync between devices, through a private GitHub repository. Each deck is one file there, decks/<id>.json.
// Each sync reads the files that changed, merges them with what is on this device (see store.js), and writes the
// ones for which this device has news. The key is a GitHub token that can only reach that repository.
// It is kept on this device and sent only to api.github.com.
import * as store from './store.js';
import { FIRST, makeBackup, makeWords, readBackup, same } from './format.js';

// The only file from before there were decks. Devices with an older version of the app still use it for the first deck,
// so while it is there, that deck goes into both. They would drop the settings and other decks, so those never go in it.
const OLD = 'fercards.json';

const KEY = 'fercards-sync', JOINED = KEY + '-repo';  // the second one stays after disconnecting
// { repo, token, joining }. joining is there until everything in the repository was read once: the ids of the decks with
// cards that this device had before.
let settings = JSON.parse(localStorage.getItem(KEY) || 'null');
let running = null, timer, refused = false;  // refused: the last sync didn't get as far as the decks
let checked = false;  // whether the repository was looked at
let seen = new Map();  // path → { sha, deck }: what is in each file, so that only files that changed have to be read

export const status = { on: Boolean(settings), repo: settings?.repo ?? '', busy: false, last: Number(localStorage.getItem(KEY + '-last')) || 0, problem: '' };
let onStatus = () => {};
export const watch = fn => { onStatus = fn; };

const toBase64 = text => { let s = ''; for (const b of new TextEncoder().encode(text)) s += String.fromCharCode(b); return btoa(s); };
const fromBase64 = b64 => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), c => c.charCodeAt(0)));

const problem = code => Object.assign(new Error(), { code });

const offline = () => { throw problem('offline'); };

async function call(path, options = {}) {
  if (!settings) throw problem('stopped');  // disconnected meanwhile
  const reply = await fetch(`https://api.github.com/repos/${settings.repo}${path && `/${path}`}`, {
    cache: 'no-store', ...options,
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${settings.token}` },
  }).catch(offline);
  if (reply.ok) return reply.json().catch(offline);  // the connection can also drop halfway
  throw problem(reply.status);
}

const pathOf = id => `decks/${id}.json`;
const deckAt = path => path === OLD ? FIRST : path.match(/^decks\/([\w-]+)\.json$/)?.[1];

// The files with decks in the repository: path → sha, which changes when the file does.
async function list() {
  const read = path => call(path).catch(e => { if (e.code === 404) return []; throw e; });  // GitHub also says 404 for an empty repository
  const root = await read('contents'), folder = root.some(f => f.name === 'decks' && f.type === 'dir') ? await read('contents/decks') : [];
  const files = new Map([...folder, ...root].filter(f => deckAt(f.path)).map(f => [f.path, f.sha]));
  // The first time, and before anything is written to an empty repository: does it exist, and can nobody else read it?
  if (!(checked && files.size) && !(await call('')).private) throw problem('public');
  checked = true;
  return files;
}

async function read(path, sha) {
  if (seen.get(path)?.sha !== sha) {
    const data = JSON.parse(fromBase64((await call(`git/blobs/${sha}`)).content));  // this also works for files over 1 MB
    const [deck, ...others] = readBackup(data);
    // Such as a backup that was put there by hand. Writing it again would lose the rest.
    if (others.length || deck?.id !== deckAt(path) || (path === OLD && deck.settings)) throw new Error(`The file ${path} should have only this deck. Import it in the app instead.`);
    seen.set(path, { sha, deck });
  }
  let { deck } = seen.get(path);
  if (settings?.joining) {
    // What was deleted before they were connected was not meant for the other side, so then the deck stays.
    const there = seen.get(pathOf(deck.id))?.deck.settings.deleted;
    if (there?.value ? settings.joining.includes(deck.id) : store.wasDeleted(deck.id)) {
      deck = { ...deck, settings: { ...deck.settings, deleted: { value: false, at: Math.max(store.timeFor(deck.id, 'deleted'), (there?.at ?? 0) + 1) } } };
    }
  }
  await store.mergeIn([deck], 'sync');
}

async function write(path, sha, { id, settings, cards }) {
  const theirs = sha && seen.get(path).deck, known = new Map(theirs?.cards.map(c => [c.id, c]));
  const bare = ({ deck, ...card }) => card;
  if (theirs && (path === OLD || same(theirs.settings, settings)) && cards.every(c => same(bare(c), known.get(c.id)))) return;
  const data = path === OLD ? makeWords(cards) : makeBackup([{ id, settings, cards }]);
  const reply = await call(`contents/${path}`, { method: 'PUT', body: JSON.stringify({ message: 'Sync', content: toBase64(JSON.stringify(data)), ...(sha && { sha }) }) });
  seen.set(path, { sha: reply.content.sha, deck: { id, settings, cards: cards.map(bare) } });
}

// Returns what went wrong: the id of a deck → the error. A deck with a problem doesn't stop the others.
async function once() {
  const files = await list(), problems = new Map();
  const attempt = async (id, action) => {
    if (problems.has(id)) return;
    try { await action(); } catch (e) {
      if (e.code && !BUSY.includes(e.code)) throw e;  // no connection, or GitHub refuses
      problems.set(id, e);
    }
  };
  for (const [path, sha] of files) await attempt(deckAt(path), () => read(path, sha));
  // One after the other, because GitHub refuses changes that come at the same time.
  for (const { id } of store.everything()) {
    for (const path of [pathOf(id), ...(id === FIRST && files.has(OLD) ? [OLD] : [])]) {
      await attempt(id, () => write(path, files.get(path), store.everything().find(d => d.id === id)));
    }
  }
  return problems;
}

const BUSY = [409, 422];  // another device wrote in between: a file changed, or is new
const REASONS = {
  401: 'GitHub no longer accepts the token. It may have expired. Make a new one and connect again.',
  403: 'GitHub refused. The token needs “Contents: read and write” for this repository.',
  404: 'Repository not found. Check its name, and that the token can reach it.',
  409: 'Another device was writing at the same time. Try again.',
  offline: 'No connection. Your changes are safe on this device and will sync later.',
  public: 'That repository is public, so anyone could read your words. Make it private first.',
};

export function sync() {
  if (!settings) return Promise.resolve();
  if (running) return running;
  clearTimeout(timer);
  status.busy = true;
  onStatus();
  running = (async () => {
    try {
      let problems;
      for (let tries = 0; tries < 3; tries++) {
        problems = await once();
        if (![...problems.values()].some(e => BUSY.includes(e.code))) break;
      }
      if (!settings) throw problem('stopped');
      refused = false;
      const [failed] = problems;
      status.problem = failed ? `Sync failed for “${store.nameOf(failed[0])}”. ${BUSY.includes(failed[1].code) ? REASONS[409] : failed[1].message}` : '';
      if (!failed) {
        localStorage.setItem(KEY + '-last', status.last = Date.now());
        localStorage.setItem(JOINED, nameOf(settings.repo));
        delete settings.joining;
        if (status.on) localStorage.setItem(KEY, JSON.stringify(settings));
      }
    } catch (e) {
      refused = true;
      status.problem = e.code === 'stopped' ? '' : REASONS[e.code] ?? `Sync failed${e.code ? ` (GitHub answered ${e.code})` : `. ${e.message}`}`;
    }
    status.busy = false;
    running = null;
    onStatus();
  })();
  return running;
}

// After changes, wait for a quiet moment so that one round makes one upload.
export function soon() {
  if (!settings) return;
  clearTimeout(timer);
  timer = setTimeout(sync, 15000);
}

const nameOf = repo => repo.toLowerCase();  // for GitHub, capitals make no difference

export async function connect(repo, token) {
  const before = settings;
  await running;
  checked = false;
  seen = new Map();
  settings = { repo: repo.trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$|\/$/g, ''), token: token.trim() };
  // Not when it connects again, such as with a new token.
  const known = [localStorage.getItem(JOINED), status.on && nameOf(status.repo)].includes(nameOf(settings.repo));
  if (!known) settings.joining = store.list().filter(d => store.cardsIn(d.id).size).map(d => d.id);
  await sync();
  if (refused) { settings = before; return false; }
  localStorage.setItem(KEY, JSON.stringify(settings));
  Object.assign(status, { on: true, repo: settings.repo });
  return true;
}

export function disconnect() {
  if (settings && !settings.joining) localStorage.setItem(JOINED, nameOf(settings.repo));  // it may have been connected by an older version
  clearTimeout(timer);
  settings = null;
  localStorage.removeItem(KEY);
  Object.assign(status, { on: false, problem: '' });
  onStatus();
}
