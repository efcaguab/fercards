// Typing Czech, and comparing what was typed with the card. No screen code here.

// Lower case without accents, so "cist" finds "číst".
export const plain = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// ---------- One key ----------

// The two accent keys change the letter before them, as on the iPhone's own Czech keyboard.
const ACCENTED = {
  '´': { a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú', y: 'ý' },
  'ˇ': { c: 'č', d: 'ď', e: 'ě', n: 'ň', r: 'ř', s: 'š', t: 'ť', u: 'ů', z: 'ž' },
};

// The text after pressing a key: a letter, a space, "⌫", or an accent. The same accent
// twice takes it off again, and one that does not fit the letter does nothing.
export function press(text, key) {
  const last = text.slice(-1), before = text.slice(0, -1);
  if (key === '⌫') return before;
  if (key === ' ') return last && last !== ' ' ? text + key : text;
  if (!ACCENTED[key]) return text + key;
  const accented = ACCENTED[key][plain(last)];
  return !accented ? text : before + (accented === last ? plain(last) : accented);
}

// ---------- Right or not ----------

// The letters of a text, each with its place in it. Capitals never count, brackets are
// left out, and anything else is a space, also digits, which have no key.
const letters = (list, out = []) => {
  for (const { c, at } of list) {
    if ('()'.includes(c)) continue;
    const letter = /\p{L}/u.test(c) ? c.toLowerCase() : ' ';
    if (letter !== ' ' || out.length && out.at(-1).c !== ' ') out.push({ c: letter, at });
  }
  while (out.at(-1)?.c === ' ') out.pop();
  return out;
};
const read = list => list.map(l => l.c).join('');
const places = text => [...text.normalize('NFC')].map((c, at) => ({ c, at }));

// Whether a card is a sentence: it, or a part before a "/" or a new line, ends in a full stop, question
// mark or exclamation mark. Its commas are then part of it, and only those two are between answers.
const isSentence = cs => /[^.][.?!]\s*(\/|$)/m.test(cs.replace(/\([^)]*\)/g, ' '));

// The card's Czech with one more right answer.
export const also = (cs, typed) => cs.trim() + (isSentence(cs) ? ' / ' : ', ') + typed.trim();

// Every answer that is right for a card. "přijít, já přijdu" takes either form or both, and
// "ten", "ta", "to" or "já" in front, and the part in brackets, can be left out. A sentence
// has to be complete.
function accepted(cs) {
  const sentence = isSentence(cs);
  const forms = [[]];
  let brackets = 0;
  for (const l of places(cs)) {
    if (l.c === '(') brackets++;
    if (!brackets && (sentence ? '/\n' : ',;/\n').includes(l.c)) forms.push([]);
    else forms.at(-1).push({ ...l, extra: brackets > 0 });
    if (l.c === ')') brackets--;
  }
  const short = form => sentence ? form : form.slice(read(form).match(/^(ten|ta|to|já) |/)[0].length);
  const together = list => list.flatMap((form, i) => i ? [{ c: ' ', at: -1 }, ...form] : form);
  return [false, true].flatMap(withExtra => {
    const full = forms.map(form => letters(form.filter(l => withExtra || !l.extra))).filter(form => form.length);
    return [together(full), together(full.map(short)), ...full, ...full.map(short)];
  });
}

// What a difference costs. An accent is the smallest, so that "í" is matched with "i".
const ACCENT = 1, EXTRA = 2, OTHER = 3;
const change = (a, b) => a.c === b.c ? 0 : plain(a.c) === plain(b.c) ? ACCENT : OTHER;

// Finds the cheapest way to turn one text into the other (edit distance).
// Returns { cost, steps }, each step a pair [typed letter, right letter], where null is none.
function align(a, b) {
  // cost[i][j] is for what is left from letter i of the one and letter j of the other.
  const cost = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => EXTRA * (a.length - i + b.length - j)));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
    cost[i][j] = Math.min(change(a[i], b[j]) + cost[i + 1][j + 1], EXTRA + cost[i + 1][j], EXTRA + cost[i][j + 1]);
  }
  const steps = [];
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    if (i < a.length && j < b.length && cost[i][j] === change(a[i], b[j]) + cost[i + 1][j + 1]) steps.push([a[i++], b[j++]]);
    else if (i < a.length && cost[i][j] === EXTRA + cost[i + 1][j]) steps.push([a[i++], null]);
    else steps.push([null, b[j++]]);
  }
  return { cost: cost[0][0], steps };
}

// Letters with the same mark in one piece: [["r", true], ["eka", false]].
function pieces(list) {
  const out = [];
  for (const [text, marked] of list) if (out.at(-1)?.[1] === marked) out.at(-1)[0] += text; else out.push([text, marked]);
  return out;
}

// Returns null when nothing was typed, or:
//   right   whether it is right, to the last accent
//   other   whether most letters differ, so that marking each of them would not help
//   typed   what was typed, in pieces [text, whether it is wrong]; "_" stands for what is missing
//   answer  the card's Czech, in pieces [text, whether that part was wrong or missing]
export function check(typed, cs) {
  const mine = letters(places(typed));
  if (!mine.length) return null;
  const { cost, steps } = accepted(cs).map(answer => align(mine, answer)).reduce((best, next) => next.cost < best.cost ? next : best);
  const other = steps.filter(([a, b]) => !a || !b || change(a, b) > ACCENT).length > steps.length / 2;
  if (other) return { right: false, other, typed: [[typed.trim(), true]], answer: [[cs, false]] };
  // Places in both texts: letters that are wrong, letters to look at, and where some are missing.
  const wrong = new Set(), look = new Set(), gaps = new Set();
  let next = 0;
  for (const [a, b] of steps) {
    if (a) next = a.at + 1; else gaps.add(next);
    if (a && a.c !== b?.c) wrong.add(a.at);
    if (b && a?.c !== b.c) look.add(b.at);
  }
  return {
    right: !cost,
    other,
    typed: pieces([...places(typed.trimEnd()), { c: '', at: -1 }].flatMap(({ c, at }, i) => [...gaps.has(i) ? [['_', true]] : [], [c, wrong.has(at)]])).filter(([text]) => text),
    answer: pieces(places(cs).map(({ c, at }) => [c, look.has(at)])),
  };
}
