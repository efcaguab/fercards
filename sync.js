// Optional sync between devices, through a private GitHub repository. Each deck is one file there, decks/<id>.json.
// Each sync reads the files that changed, merges them with what is on this device (see store.js), and writes the
// ones for which this device has news. The key is a GitHub token that can only reach that repository.
// It is kept on this device and sent only to api.github.com.
import * as store from './store.js';
import { makeBackup, readBackup, same } from './format.js';

const KEY = 'fercards-sync', JOINED = KEY + '-repo';  // the second one stays after disconnecting
let settings = JSON.parse(localStorage.getItem(KEY) || 'null');  // { repo, token }
let running = null, timer, refused = false;  // refused: the last sync didn't get as far as the decks
let meeting = false;  // whether this device still has to meet the others
let checked = false;  // whether the repository was looked at
let seen = new Map();  // path → { sha, deck }: what is in each file, so that only files that changed have to be read

// `stopped` is true when GitHub refuses, so that the sync only goes on once you do something about it.
export const status = { on: Boolean(settings), repo: settings?.repo ?? '', busy: false, last: Number(localStorage.getItem(KEY + '-last')) || 0, problem: '', stopped: false };
let onStatus = () => {};
export const watch = fn => { onStatus = fn; };

const toBase64 = text => { let s = ''; for (const b of new TextEncoder().encode(text)) s += String.fromCharCode(b); return btoa(s); };
const fromBase64 = b64 => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), c => c.charCodeAt(0)));

const problem = code => Object.assign(new Error(), { code });

const offline = () => { throw problem('offline'); };

async function call(path, options = {}) {
  if (!settings) throw problem('disconnected');  // meanwhile
  const reply = await fetch(`https://api.github.com/repos/${settings.repo}${path && `/${path}`}`, {
    cache: 'no-store', ...options,
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${settings.token}` },
  }).catch(offline);
  if (reply.ok) return reply.json().catch(offline);  // the connection can also drop halfway
  // After too many requests GitHub refuses for a while, often with the same number as for a wrong token. That passes by itself.
  const text = await reply.text().catch(() => '');
  throw problem(reply.status === 429 || reply.status === 403 && /rate limit/i.test(text) ? 'wait' : reply.status);
}

const pathOf = id => `decks/${id}.json`;
const deckAt = path => path.match(/^decks\/([\w-]+)\.json$/)?.[1];

// The files with decks in the repository: path → sha, which changes when the file does.
async function list() {
  const folder = await call('contents/decks').catch(e => { if (e.code === 404) return []; throw e; });  // there are none yet
  const files = new Map(folder.filter(f => deckAt(f.path)).map(f => [f.path, f.sha]));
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
    if (others.length || deck?.id !== deckAt(path)) throw new Error(`The file ${path} should have only this deck. Import it in the app instead.`);
    seen.set(path, { sha, deck });
  }
  await store.mergeIn([seen.get(path).deck], 'sync');
}

async function write(path, sha, { id, settings, cards }) {
  const theirs = sha && seen.get(path).deck, known = new Map(theirs?.cards.map(c => [c.id, c]));
  const bare = ({ deck, ...card }) => card;
  if (theirs && same(theirs.settings, settings) && cards.every(c => same(bare(c), known.get(c.id)))) return;
  const data = makeBackup([{ id, settings, cards }]);
  const reply = await call(`contents/${path}`, { method: 'PUT', body: JSON.stringify({ message: 'Sync', content: toBase64(JSON.stringify(data)), ...(sha && { sha }) }) });
  seen.set(path, { sha: reply.content.sha, deck: { id, settings, cards: cards.map(bare) } });
}

// Returns what went wrong: the id of a deck → the error. A deck with a problem doesn't stop the others.
async function once() {
  const files = await list(), problems = new Map();
  if (meeting) await store.meetOthers();  // only now that the repository can be reached
  meeting = false;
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
    await attempt(id, () => write(pathOf(id), files.get(pathOf(id)), store.everything().find(d => d.id === id)));
  }
  return problems;
}

const BUSY = [409, 422];  // another device wrote in between: a file changed, or is new
const REFUSED = [401, 403, 404, 'public'];
const PASSES = ['offline', 'wait'];  // by itself
const REASONS = {
  401: 'GitHub no longer accepts the token. It may have expired. Make a new one and paste it below.',
  403: 'GitHub refused. The token needs “Contents: read and write” for this repository.',
  404: 'Repository not found. Check its name, and that the token can reach it.',
  409: 'Another device was writing at the same time. Try again.',
  offline: 'No connection.',
  wait: 'GitHub asks to wait for a while.',
  public: 'That repository is public, so anyone could read your cards. Make it private first.',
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
      if (!settings) throw problem('disconnected');
      refused = status.stopped = false;
      const [failed] = problems;
      status.problem = failed ? `Sync failed for “${store.nameOf(failed[0])}”. ${BUSY.includes(failed[1].code) ? REASONS[409] : failed[1].message}` : '';
      if (!failed) localStorage.setItem(KEY + '-last', status.last = Date.now());
    } catch (e) {
      refused = true;
      if (REFUSED.includes(e.code)) status.stopped = status.on;  // after another problem, such as no connection, it is as it was before
      status.problem = e.code === 'disconnected' ? '' : REASONS[e.code] ?? `Sync failed${e.code ? ` (GitHub answered ${e.code})` : `. ${e.message}`}`;
      if (PASSES.includes(e.code)) status.problem += status.on && !status.stopped ? ' Your changes are safe on this device and will sync later.' : ' Try again later.';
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

// From now on, or again, the sync is with this repository, about which nothing is known yet.
function use(repository, isNew = false) {
  settings = repository;
  meeting = isNew;
  checked = false;
  seen = new Map();
}

export async function connect(repo, token) {
  await running;
  const before = settings, now = { repo: repo.trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$|\/$/g, ''), token: token.trim() };
  // Connecting again, such as with a new token, is no first meeting.
  use(now, nameOf(now.repo) !== nameOf(localStorage.getItem(JOINED) ?? ''));
  await sync();
  if (settings !== now) return false;  // disconnected meanwhile
  if (refused) { use(before); return false; }
  localStorage.setItem(KEY, JSON.stringify(settings));
  localStorage.setItem(JOINED, nameOf(settings.repo));
  Object.assign(status, { on: true, repo: settings.repo });
  return true;
}

export function disconnect() {
  if (status.on) localStorage.setItem(JOINED, nameOf(status.repo));  // it may have been connected by an older version
  clearTimeout(timer);
  use(null);
  localStorage.removeItem(KEY);
  Object.assign(status, { on: false, problem: '', stopped: false });
  onStatus();
}
