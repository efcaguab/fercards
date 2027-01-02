# Fercards

Flashcards with spaced repetition, made for learning foreign words. A small web app that installs on a phone, works offline, and keeps everything on the device. It ships without any cards: make a deck, and add your own cards or open a file with a deck. Each deck has its own settings, such as what is read aloud and in which language.

## How it is put together

Plain JavaScript, no framework, no build step.

| File | What it does |
| --- | --- |
| `schedule.js` | The repetition rules: when a card comes back, and which cards are next. Start reading here. |
| `vendor/ts-fsrs/` | The FSRS formulas, an unchanged copy of a library. |
| `round.js` | Today's round: which card is on the screen, and what Undo takes back. |
| `languages.js` | What the app knows about languages, such as their names, and the genders of ten, ta and to in Czech. |
| `settings.js` | The settings of a deck: its name, what is read aloud, which directions are asked, and how many cards a day. |
| `store.js` | Keeps the decks and cards in the browser's database (IndexedDB), knows which deck is open, and merges two copies of the same card. |
| `format.js` | How decks are written in a file, and how files from before there were decks are read. |
| `import.js` | Reads Fercards files (`.json`), Mochi exports with history (`.mochi`) and Mochi markdown exports (`.zip`). |
| `sync.js` | Optional sync through a private GitHub repository, with one file for each deck. |
| `speech.js` | Reads a side aloud with a voice built into the device, and keeps what this device does by itself. |
| `sound.js` | Makes the short sound for “Knew it”. |
| `app.js` | Starts the app, and switches between the screens. |
| `screens/` | One file for each screen, one for the window to edit a card, `decks.js` for the menu, new decks and files, and `shared.js` with what they all use. |
| `sw.js` | Keeps a copy of the app's files on the device, so it opens offline. |

## The rules

When a card comes back is decided by [FSRS](https://github.com/open-spaced-repetition/awesome-fsrs/wiki/The-Algorithm). For every card it estimates two things from your answers:

- **Difficulty**, from 1 to 10. Forgetting raises it, and difficult cards get waits that grow more slowly.
- **Stability**, the number of days until the chance that you still know the card has dropped to 90%. Knowing a card raises it, more so when you were close to forgetting. Forgetting lowers it.

The card comes back when that chance reaches the target, 90%. A card you always know waits about 3, 14, 57 and 196 days, then a year, which is the longest wait. A card you forget the first time and then know waits about 1, 3, 8, 22 and 54 days.

What the app decides itself, all in `schedule.js`:

- “Didn’t know” is the FSRS answer Again, and “Knew it” is Good. FSRS also has Hard and Easy, which have no button here.
- A word from Mochi that you know the first time counts as Easy, because you studied it before. It waits about 8 days instead of 3.
- Forgotten cards come back at the end of the round, again and again, until you have recalled each one. Only the first answer of a day counts for the estimates.
- Waits of a week or more shift by up to 15%, so words learned together spread out.
- Each deck has its own rounds. The menu shows how many cards are left today in each.
- A day is 20 cards for each deck, unless you choose another number on the Settings screen. They are counted from the answers themselves, so closing the app or changing device doesn't start the count over. A forgotten card takes one place, however often it returns. After “Done for today”, a button such as “20 more cards” gives another round. The device remembers where that round began, so it goes on after closing the app. Another device doesn't know about it: there, the day is done until you ask for more cards.
- Due cards come first, the longest overdue ones before the others. New cards fill the places that are left, words you added yourself before the ones from Mochi, and cards with an `order` last, the lowest number first. Only a file can give a card an `order`, so that a long word list starts with its easiest words. So while many words are overdue, new ones wait. A word comes once in a round, so when both its directions are due, the second one waits for the next round, and a new card can take that place.
- Another number of cards counts at once, also halfway a day. With 12 cards answered, a change from 20 to 30 leaves 18, and a change to 10 ends the day after the card on the screen, apart from forgotten cards. The choice belongs to the deck, so it syncs too.
- Each word is asked in both directions, and each direction has its own schedule. A new word starts with its front as the question, because nobody can come up with a word that they have never seen. On the Settings screen you can choose to practise only one. The other one keeps its answers, and goes on from there when you switch it on again.

The app stores your answers, and works out every due date again from them when it opens. So after changing a rule, such as `TARGET`, all cards follow it at once. The estimates use the average settings that come with FSRS, not settings fitted to your own answers.

## The first time

Make your first deck, which only needs a name, open a file, or connect to the sync. In a browser on an iPhone or iPad, a tip below that says how to put the app on the Home Screen. It comes before the first deck, because the app there keeps its own decks, and what you make in the browser stays behind.

## Answering

Tap the card to show the answer. Swipe it right if you knew it, or left if you didn’t. You can also swipe without looking at the answer first. A stamp on the card says which answer that is, and turns solid once letting go counts; before that the card goes back. After 20 swipes on a device you know this, so the stamps stay away, and only the border of the card turns dark once letting go counts. The card also says that it can be swiped, until you have done that once or have given five answers on the device. The buttons do the same, and on a computer so do Space, → and ←, but only once the answer shows. The second half of a double tap doesn’t count for “Didn’t know” and “Knew it”, which come up where “Show answer” was, and neither for the buttons behind a window that closes. The first time that a card is asked, the buttons also say when it comes back, such as “Again today” and “Again in 3 days”. On a phone, Undo is only there while the answer is covered, so that the two answers have room. It brings a card back covered. Two fingers zoom in, and never answer. An iPhone may stay silent on swipes until the first tap after the app opens or comes back to the front.

## Reading aloud

A side with a language is read as soon as it shows. “Read aloud” in the menu has three choices: Off, On, which is the normal one, and Listen first. With Off, only a tap on the speaker reads it. That is for music: an iPhone stops music from other apps when it reads a word, and the app can't change that. The choice is for one device and all its decks, so it doesn't sync. It is only there when a deck is read aloud.

## Listen first

With “Listen first”, under “Read aloud” in the menu, you hear a question that is read aloud before you see it, to practise understanding by ear. The card is one face with a speaker then. A tap shows the word and its answer together, and “Show word” shows only the word. The colour of its gender waits too, because it would help.

Only a word that you knew the last time is hidden. A new one, and a forgotten one that comes back in the same round, shows its text, because that makes it easier to learn. Once you have recalled the forgotten word, it is hidden again the next time. The text also shows when the word can't be read at that moment: without a voice, when the voice fails or doesn't start within two seconds, and on the first card after the app opens, because a browser may stay silent until the first tap. The app can't know that a phone is in silent mode. While a word is hidden, it is read again when you come back to its card.

Knowing a word by ear counts the same as knowing it by sight.

## Changing a card

“Edit” above a card, or a tap on a row in Cards, opens a window with its text and history. Close and Save are at the top, where the keyboard of a phone doesn’t cover them. Save is grey until something has changed. Closing with a change that isn’t saved asks what to do with it, also with a tap next to the window or the Escape key.

## Words that you don't want to be asked

Tap “Don’t ask again” for a word that you know already, or don't want to learn. It is not asked in any direction, the next card takes its place in the round, and it keeps its text and its answers. The button is above a card whose direction is asked for the first time, so that someone who starts with many known words can go through them quickly. Undo brings them back one by one. For all other cards, it is in the window to edit the card.

The Cards screen shows only the words that are asked. A link above the list, such as “5 no longer asked”, opens the others, with the last one first. When no words are asked any more, they show at once. Tap “Ask again” to bring a word back. A search says how many of them it finds too. This syncs like a setting: the newest choice wins, apart from changes to the text. In the code and in files, these words are called archived.

## When a card is due

The list of cards says for each word when it is due, such as “Due in 3 days”, “Due today” or, when you are behind, “Due 3 days ago”. It goes by the direction that is due first. “Due first” puts the longest overdue words on top.

## Difficult words

“Most missed”, in the list of cards, puts the words first that may need a sentence or a better note. It counts how often you forgot a word in its last 10 answers in each direction that you practise, and every answer counts, also a second one on the same day. Older answers don’t count, so a word that you have learned since moves down by itself.

## History

How well you know your cards comes first, and below it everything about your reviews: the numbers, and a calendar. It has the last six months, each with its name and a row for every week. A darker day had more reviews: fewer than 15, fewer than 40, or more. Days that are still to come are dots. Touch a day to see its number, or rest the mouse on it. A newer deck begins with the month of its first review.

## The voice

On the Settings screen you choose a language for the front and one for the back, or none. A side with a language is read aloud as soon as it shows, and its speaker button repeats that. An iPhone stays silent until the first tap after the app opens, so the question on the first card is read at that tap. The voice comes with the phone or computer, so it differs between devices. Voices that work through the internet are not used. Without a voice for the language the app stays silent, and the speaker button says so.

## The colours

Czech words have the colour of their gender: blue with “ten”, red with “ta” and green with “to”. The card also names the gender in a corner, and the Settings screen has a key. A word without any of the three has no colour, and neither has one with two genders, such as “ten host, ta hostka”, or a text that ends like a sentence, with “.”, “!”, “?” or “…”.

Nothing else has a colour, so that blue, red and green can only mean a gender. The rest of the app is black, white and grey, apart from the word “Delete”, which is red.

The colours belong to the language that is chosen for a side, so a side without a language has none. The list of cards leaves “ten”, “ta” and “to” out when it sorts. Another language can get the same in `languages.js`, and a gender that isn’t there yet needs a colour in `style.css`.

## The sound

“Knew it” plays two short notes, and “Didn’t know” stays silent. If the next card starts with a side that is read aloud, the voice waits until the notes are over, about a third of a second after the tap. The app makes the notes itself, so there is no audio file. To change them, edit the numbers at the top of `sound.js`. On an iPhone, silent mode should mute them, and music from other apps keeps playing.

## Files

“Save backup” on the Settings screen puts all decks in one file, with their cards, answers and settings. “Open a deck file”, there or on the first screen, brings them back, on this device or another one. It also opens a deck that someone sent you. A file from “Save backup” has the answers of whoever saved it, so a friend who opens yours starts with your progress.

Both “Open a deck file” and “Add cards from a file” also read exports from [Mochi](https://mochi.cards), another flashcard app. The app recognises them by itself, and only mentions Mochi when something is wrong with such an export. “Open a deck file” makes a new deck of one, while “Add cards from a file” in the settings of a deck adds its cards to that deck. A Fercards file always brings its own decks, whichever button opens it. If a card is there already, the newest answers count, so opening a file twice does no harm.

## The sync

Connect the app to a private GitHub repository of your own on the Settings screen, and all your devices get the same decks, answers and settings. The app syncs when it opens, when you come back to it, and a quarter of a minute after your last change.

When GitHub refuses, for example because the token has expired, the sync stops. The menu button gets a dot then, the menu says “Sync has stopped”, and the Settings screen asks for a new token. Your changes wait on the device until the sync works again. Without a connection there is no dot, because that solves itself.

## Put it online

Settings → Pages → Deploy from a branch → `main`, folder `/ (root)`. On an iPhone, open the address in Safari and follow the steps on the screen.

## Change it

After changing a file, run `node --test`. It uses the whole app in a browser the way a person does, checks the rules, and says which `VERSION` to put in `sw.js`; without a new version, installed copies keep the old files. It takes less than a minute, and needs Node 22 and [Playwright](https://playwright.dev). To only check the rules and the version, which needs no browser, run `node --test tests/rules.test.js tests/version.test.js`.

GitHub also runs all tests for every pull request and every change to `main`, see `.github/workflows/tests.yml`. A pull request then shows a green tick or a red cross. A red cross doesn’t stop a merge.

The tests say what the app should do, and not how it is made. They press buttons and read the screen, so the code behind a screen can change without changing its test. Only `tests/helpers/device.js` knows where everything is on the screen. `tests/saved-2026-12.json` holds made-up words in the form in which the app saved them in December 2026, and every later version has to open them. A test marked `todo` describes something that should happen and doesn’t yet. It can’t make the run fail; take the mark away when the app does it.

Run it on a computer with `python3 -m http.server`, then open http://localhost:8000.

## Keep private things out

Never commit word lists or tokens. A sync token should reach only the private words repository. It is stored in the browser, where other pages on the same `github.io` address could read it, so only host pages there that you trust.

The repetition formulas are [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs) 5.4.2 (FSRS-6), under the MIT License. `vendor/ts-fsrs/ts-fsrs.js` is `dist/index.mjs` from its npm package.

The font is [Jost](https://github.com/indestructible-type/Jost), under the SIL Open Font License.
