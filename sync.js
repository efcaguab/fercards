// Optional sync between devices. The whole word list is one file,
// fercards.json, in a private GitHub repository. Each sync reads it, merges it
// with this device's words (see mergeWord in store.js), and writes it back if
// anything is new. The key is a GitHub token that can only reach that repository.
// It is kept on this device and sent only to api.github.com.
import * as store from './store.js';
import { makeBackup, readBackup } from './format.js';

const KEY = 'fercards-sync';
let settings = JSON.parse(localStorage.getItem(KEY) || 'null');  // { repo, token }
let running = null, timer;

export const status = { on: Boolean(settings), repo: settings?.repo ?? '', busy: false, last: Number(localStorage.getItem(KEY + '-last')) || 0, problem: '' };
let onStatus = () => {};
export const watch = fn => { onStatus = fn; };

const toBase64 = text => { let s = ''; for (const b of new TextEncoder().encode(text)) s += String.fromCharCode(b); return btoa(s); };
const fromBase64 = b64 => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), c => c.charCodeAt(0)));

async function call(path, options = {}) {
  const reply = await fetch(`https://api.github.com/repos/${settings.repo}/${path}`, {
    cache: 'no-store', ...options,
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${settings.token}` },
  });
  if (reply.ok) return reply.json();
  throw Object.assign(new Error(), { code: reply.status });
}

async function once() {
  let file = null, remote = [];
  try { file = await call('contents/fercards.json'); } catch (e) {
    if (e.code !== 404) throw e;
    // No file yet. Check that it is the file that is missing and not the repository, and that nobody else can read it.
    if (!(await call('')).private) throw Object.assign(new Error(), { code: 'public' });
  }
  if (file) {
    // GitHub leaves the content out for files over 1 MB; those are read another way.
    const content = file.content || (await call(`git/blobs/${file.sha}`)).content;
    const data = JSON.parse(fromBase64(content));
    await store.mergeIn(readBackup(data), 'sync');
    remote = data.words;
  }
  const mine = makeBackup(store.everything()), theirs = new Map(remote.map(w => [w.id, JSON.stringify(w)]));
  if (mine.words.some(w => theirs.get(w.id) !== JSON.stringify(w))) {
    await call('contents/fercards.json', { method: 'PUT', body: JSON.stringify({ message: 'Sync', content: toBase64(JSON.stringify(mine)), ...(file && { sha: file.sha }) }) });
  }
}

const REASONS = {
  401: 'GitHub no longer accepts the token. It may have expired. Make a new one and connect again.',
  403: 'GitHub refused. The token needs “Contents: read and write” for this repository.',
  404: 'Repository not found. Check its name, and that the token can reach it.',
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
      // 409 means another device wrote in between: read again and retry.
      for (let tries = 0; ; tries++) {
        try { await once(); break; } catch (e) { if (e.code !== 409 || tries === 2) throw e; }
      }
      status.last = Date.now();
      status.problem = '';
      localStorage.setItem(KEY + '-last', status.last);
    } catch (e) {
      status.problem = REASONS[e.code] ?? (e.code || !(e instanceof TypeError) ? `Sync failed${e.code ? ` (GitHub answered ${e.code})` : `. ${e.message}`}` : 'No connection. Your changes are safe on this device and will sync later.');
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

export async function connect(repo, token) {
  const before = settings;
  settings = { repo: repo.trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$|\/$/g, ''), token: token.trim() };
  await running;
  await sync();
  if (status.problem) { settings = before; return false; }
  localStorage.setItem(KEY, JSON.stringify(settings));
  Object.assign(status, { on: true, repo: settings.repo });
  return true;
}

export function disconnect() {
  clearTimeout(timer);
  settings = null;
  localStorage.removeItem(KEY);
  Object.assign(status, { on: false, problem: '' });
  onStatus();
}
