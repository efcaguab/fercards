# Fercards

Flashcards with spaced repetition for learning foreign words. A small web app that installs on a phone, works offline, and keeps everything on the device. It ships without any words: add your own, or import a Mochi export.

## How it is put together

Plain JavaScript, no framework, no build step.

| File | What it does |
| --- | --- |
| `schedule.js` | The repetition rules: when a card comes back, and which cards are next. Start reading here. |
| `store.js` | Keeps the words in the browser's database (IndexedDB) and merges two copies of the same word. |
| `import.js` | Reads Fercards files (`.json`), Mochi exports with history (`.mochi`) and Mochi markdown exports (`.zip`). |
| `sync.js` | Optional sync through one file in a private GitHub repository. |
| `app.js` | The screens and buttons. |
| `sw.js` | Keeps a copy of the app's files on the device, so it opens offline. |

## The rules

A card you know comes back after 1, 3, 7, 14, 30, 60, 120, then 240 days, with waits of a week or more shifted by up to 15%. A forgotten card returns in the same round and again the next day, then goes on from halfway down. Each word is asked in both directions, and each direction has its own schedule.

## Put it online

Settings → Pages → Deploy from a branch → `main`, folder `/ (root)`. On an iPhone, open the address in Safari, tap Share, then Add to Home Screen.

## Change it

After changing a file, run `node tests/run.js`. It checks the rules and says which `VERSION` to put in `sw.js`; without a new version, installed copies keep the old files. `python3 tests/browser.py` uses the whole app in a browser (needs Playwright).

Run it on a computer with `python3 -m http.server`, then open http://localhost:8000.

## Keep private things out

Never commit word lists or tokens. A sync token should reach only the private words repository. It is stored in the browser, where other pages on the same `github.io` address could read it, so only host pages there that you trust.

The font is [Jost](https://github.com/indestructible-type/Jost), under the SIL Open Font License.
