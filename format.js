// How cards are written in a file: the one that “Save a file” makes, and fercards.json on GitHub.
//
// Files still have the form from before there were decks, so that a device with an older version of the
// app can read them too. In that form a card is called a word, its front is `cs`, and its back is `en`.

export function toCard({ deck, front, back, ...word }) {  // a word has none of these three; a damaged file might
  if (word.deleted) return word;
  const { id, cs, en, ...rest } = word;
  return { id, front: cs, back: en, ...rest };
}

// Keeps everything in the same order, because the sync compares the text of two words.
export function toWord({ deck, ...card }) {
  if (card.deleted) return card;
  const { id, front, back, ...rest } = card;
  return { id, cs: front, en: back, ...rest };
}

// Checks that a file really holds words, and returns them as cards.
export function readBackup(data) {
  if (data?.app !== 'fercards' || !Array.isArray(data.words)) throw new Error('This is not a Fercards file.');
  const okAnswer = a => Array.isArray(a) && Number.isInteger(a[0]) && [0, 1, 2].includes(a[1]);
  const okState = s => s == null || (Array.isArray(s.log) && s.log.every(okAnswer) && Number.isFinite(s.at));
  for (const w of data.words) {
    if (typeof w?.id !== 'string' || !Number.isFinite(w.changed) ||
        !(w.deleted || (typeof w.cs === 'string' && typeof w.en === 'string' && okState(w.f) && okState(w.r)))) {
      throw new Error('This Fercards file is damaged.');
    }
  }
  return data.words.map(toCard);
}
export const makeBackup = cards => ({ app: 'fercards', version: 1, words: cards.map(toWord) });
