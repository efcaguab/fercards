# Fercards

Flashcards with spaced repetition for learning foreign words. A small web app that installs on a phone, works offline, and keeps everything on the device. It ships without any words: add your own, or import a Mochi export.

## How it is put together

Plain JavaScript, no framework, no build step.

| File | What it does |
| --- | --- |
| `schedule.js` | The repetition rules: when a card comes back, and which cards are next. Start reading here. |
| `vendor/ts-fsrs/` | The FSRS formulas, an unchanged copy of a library. |
| `store.js` | Keeps the words in the browser's database (IndexedDB) and merges two copies of the same word. |
| `spelling.js` | Compares a typed answer with the card, letter by letter. |
| `import.js` | Reads Fercards files (`.json`), Mochi exports with history (`.mochi`) and Mochi markdown exports (`.zip`). |
| `sync.js` | Optional sync through one file in a private GitHub repository. |
| `speech.js` | Reads the Czech aloud with the voice built into the device. |
| `app.js` | The screens and buttons. |
| `sw.js` | Keeps a copy of the app's files on the device, so it opens offline. |

## The rules

When a card comes back is decided by [FSRS](https://github.com/open-spaced-repetition/awesome-fsrs/wiki/The-Algorithm). For every card it estimates two things from your answers:

- **Difficulty**, from 1 to 10. Forgetting raises it, and difficult cards get waits that grow more slowly.
- **Stability**, the number of days until the chance that you still know the card has dropped to 90%. Knowing a card raises it, more so when you were close to forgetting. Forgetting lowers it.

The card comes back when that chance reaches the target, 90%. A card you always know waits about 3, 14, 57 and 196 days, then a year, which is the longest wait. A card you forget the first time and then know waits about 1, 3, 8, 22 and 54 days.

What the app decides itself, all in `schedule.js`:

- “Forgot” is the FSRS answer Again, and “Knew it” is Good. FSRS also has Hard and Easy, which have no button here.
- A word from Mochi that you know the first time counts as Easy, because you studied it before. It waits about 8 days instead of 3.
- Forgotten cards come back at the end of the round, again and again, until you have recalled each one. Only the first answer of a day counts for the estimates.
- A card typed with only its accents wrong counts as known, and comes back once at the end of the round, among the missed ones. If you forget it then, it comes back until recalled, but the first answer still decides the wait.
- Waits of a week or more shift by up to 15%, so words learned together spread out.
- A day is 20 cards, counted from the answers themselves, so closing the app or changing device doesn't start the count over. A forgotten card takes one place, however often it returns. “Next round” gives 20 more.
- Up to 5 cards a day are new ones from words you added yourself. They come first, so they don't wait behind the due cards. New words from Mochi come after the due cards.
- Each word is asked in both directions, and each direction has its own schedule.

The app stores your answers, and works out every due date again from them when it opens. So after changing a rule, such as `TARGET`, all cards follow it at once. The estimates use the average settings that come with FSRS, not settings fitted to your own answers.

## Typing the answer

From English to Czech you can tap the lower half of the card and type the answer there, or just show it. The typed text then appears above the right one with the wrong letters marked, and “_” where letters are missing. A mostly different word gets no marks. If it is right, or only its accents are wrong, “Next” counts it as known. Otherwise “Next” counts it as forgotten, and “I was right” overrules that, because another word can be right too.

Capitals and punctuation don't count. “ten”, “ta”, “to” or “já” in front can be left out, but a wrong one is marked. So can a part in brackets. A card with several forms, such as “přijít, já přijdu”, accepts any one of them. A sentence, which ends in a full stop, question mark or exclamation mark, has to be complete.

On a computer, Enter goes to the box, Enter again shows the answer, and then Enter is “Next”.

## The voice

The Czech is read aloud as soon as it shows: with the question from Czech to English, and with the answer from English to Czech. The speaker button on the Czech side repeats it. An iPhone stays silent until the first tap after the app opens, so a Czech question on the first card is read at that tap. The voice comes with the phone or computer, so it differs between devices. Voices that work through the internet are not used. Without a Czech voice the app stays silent, and the speaker button says so.

## Put it online

Settings → Pages → Deploy from a branch → `main`, folder `/ (root)`. On an iPhone, open the address in Safari, tap Share, then Add to Home Screen.

## Change it

After changing a file, run `node tests/run.js`. It checks the rules and says which `VERSION` to put in `sw.js`; without a new version, installed copies keep the old files. `python3 tests/browser.py` uses the whole app in a browser (needs Playwright).

Run it on a computer with `python3 -m http.server`, then open http://localhost:8000.

## Keep private things out

Never commit word lists or tokens. A sync token should reach only the private words repository. It is stored in the browser, where other pages on the same `github.io` address could read it, so only host pages there that you trust.

The repetition formulas are [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs) 5.4.2 (FSRS-6), under the MIT License. `vendor/ts-fsrs/ts-fsrs.js` is `dist/index.mjs` from its npm package.

The font is [Jost](https://github.com/indestructible-type/Jost), under the SIL Open Font License.
