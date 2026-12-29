# Fercards

Flashcards with spaced repetition for learning foreign words. A small web app that installs on a phone, works offline, and keeps everything on the device. It ships without any words: add your own, or import a Mochi export.

## How it is put together

Plain JavaScript, no framework, no build step.

| File | What it does |
| --- | --- |
| `schedule.js` | The repetition rules: when a card comes back, and which cards are next. Start reading here. |
| `vendor/ts-fsrs/` | The FSRS formulas, an unchanged copy of a library. |
| `round.js` | Today's round: which card is on the screen, and what Undo takes back. |
| `languages.js` | What the app knows about each language, such as the voice, and the articles that give a card its colour. |
| `settings.js` | What you chose on this device: the two languages, and which directions are asked. |
| `store.js` | Keeps the words in the browser's database (IndexedDB) and merges two copies of the same word. |
| `import.js` | Reads Fercards files (`.json`), Mochi exports with history (`.mochi`) and Mochi markdown exports (`.zip`). |
| `sync.js` | Optional sync through one file in a private GitHub repository. |
| `speech.js` | Reads the language you learn aloud with the voice built into the device. |
| `sound.js` | Makes the short sound for “Knew it”. |
| `app.js` | Starts the app, and switches between the screens. |
| `screens/` | One file for each screen, one for the window to edit a word, and `shared.js` with what they all use. |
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
- Waits of a week or more shift by up to 15%, so words learned together spread out.
- A day is 20 cards, counted from the answers themselves, so closing the app or changing device doesn't start the count over. A forgotten card takes one place, however often it returns. “Next round” gives 20 more.
- Up to 5 cards a day are new ones from words you added yourself. They come first, so they don't wait behind the due cards. New words from Mochi come after the due cards.
- Each word is asked in both directions, and each direction has its own schedule. On the Data screen you can choose to practise only one. The other one keeps its answers, and goes on from there when you switch it on again. The choice is for one device and doesn't sync.

The app stores your answers, and works out every due date again from them when it opens. So after changing a rule, such as `TARGET`, all cards follow it at once. The estimates use the average settings that come with FSRS, not settings fitted to your own answers.

## The languages

On the Data screen you choose the language you learn and the one you know, at first Czech and English. The app then shows only the words in those two, with their own round, history and 20 cards a day. Words in other languages are kept, and are still in the saved file and the sync. The choice is for one device and doesn't sync.

A look at other languages starts the round again: the day's answers still count, but an extra round and Undo are gone. When you swap the two languages, the words and their answers stay, and the other side is read aloud. New words from Mochi count as words in the chosen languages, with the language you learn on the front, so choose those first. The same Mochi card imported under other languages is another word, so it can't change the first one.

To add a language, add a line to `languages.js`. A device with a version of the app that doesn't know a language yet, or is from before the choice, can't read a synced file with words in it. Its sync stops with a message, and leaves the file on GitHub alone, until the device has the new version.

## Answering

Tap the card to show the answer. Swipe it right if you knew it, or left if you forgot. You can also swipe without looking at the answer first. The border turns green or red once letting go counts; before that the card goes back. The buttons do the same, and on a computer so do Space, → and ←, but only once the answer shows. An iPhone may stay silent on swipes until the first tap after the app opens or comes back to the front.

## The voice

The language you learn is read aloud as soon as it shows. With Czech and English, that is with the question from Czech to English, and with the answer from English to Czech. The speaker button on that side repeats it. An iPhone stays silent until the first tap after the app opens, so a question in that language on the first card is read at that tap. The voice comes with the phone or computer, so it differs between devices. Voices that work through the internet are not used. Without a voice for the language the app stays silent, and the speaker button says so.

## The sound

“Knew it” plays two short notes, and “Forgot” stays silent. If the next card starts with the language you learn, the voice waits until the notes are over, about a third of a second after the tap. The app makes the notes itself, so there is no audio file. To change them, edit the numbers at the top of `sound.js`. On an iPhone, silent mode should mute them, and music from other apps keeps playing.

## Put it online

Settings → Pages → Deploy from a branch → `main`, folder `/ (root)`. On an iPhone, open the address in Safari, tap Share, then Add to Home Screen.

## Change it

After changing a file, run `node --test`. It uses the whole app in a browser the way a person does, checks the rules, and says which `VERSION` to put in `sw.js`; without a new version, installed copies keep the old files. It takes less than a minute, and needs Node 22 and [Playwright](https://playwright.dev). To only check the rules and the version, which needs no browser, run `node --test tests/rules.test.js tests/version.test.js`.

GitHub also runs all tests for every pull request and every change to `main`, see `.github/workflows/tests.yml`. A pull request then shows a green tick or a red cross. A red cross doesn’t stop a merge.

The tests say what the app should do, and not how it is made. They press buttons and read the screen, so the code behind a screen can change without changing its test. Only `tests/helpers/device.js` knows where everything is on the screen. `tests/saved-2026-12.json` holds made-up words in the form in which the app saved them in December 2026, and every later version has to open them. A test marked `todo` describes something that should happen and doesn’t yet. It can’t make the run fail; take the mark away when the app does it.

Run it on a computer with `python3 -m http.server`, then open http://localhost:8000.

## Keep private things out

Never commit word lists or tokens. A sync token should reach only the private words repository. It is stored in the browser, where other pages on the same `github.io` address could read it, so only host pages there that you trust.

The repetition formulas are [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs) 5.4.2 (FSRS-6), under the MIT License. `vendor/ts-fsrs/ts-fsrs.js` is `dist/index.mjs` from its npm package.

The font is [Jost](https://github.com/indestructible-type/Jost), under the SIL Open Font License.
