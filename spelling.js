// Compares a typed Czech answer with the card, letter by letter. No screen code here.

// Lower case without accents, so "cist" finds "číst".
export const plain = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// Capitals and punctuation never count as mistakes.
const letters = s => s.normalize('NFC').toLowerCase().replace(/[-–]/g, ' ').replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim();
const withoutBrackets = s => s.replace(/\([^)]*\)/g, ' ');

// Every answer that is right for a card. "přijít, já přijdu" takes either form or both, and
// "ten", "ta", "to" or "já" in front, and the part in brackets, can be left out. A sentence,
// which ends in a full stop, question mark or exclamation mark, has to be complete.
function accepted(cs) {
  const text = cs.replace(/…|\.{2,}/g, ' ');
  const sentence = /[.?!]\s*$/.test(withoutBrackets(text));
  // Only a "/" separates two sentences. Nothing is separated inside brackets.
  const forms = text.split(sentence ? /\/(?![^(]*\))/ : /[,;/\n](?![^(]*\))/);
  const answers = [forms.map(withoutBrackets), forms].flatMap(version => {
    const full = version.map(letters).filter(Boolean);
    const short = sentence ? full : full.map(form => form.replace(/^(ten|ta|to|já) /, ''));
    return [full.join(' '), short.join(' '), ...full, ...short];
  });
  return [...new Set(answers)];
}

// What a difference costs. An accent is the smallest, so that "í" is matched with "i".
const ACCENT = 1, EXTRA = 2, OTHER = 3;
const change = (a, b) => a === b ? 0 : plain(a) === plain(b) ? ACCENT : OTHER;

// Finds the cheapest way to turn one text into the other (edit distance).
// Returns { cost, steps }, each step a pair [typed letter, right letter], where '' is none.
function align(typed, right) {
  const a = [...typed], b = [...right];
  // cost[i][j] is for what is left from letter i of the one and letter j of the other.
  const cost = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => EXTRA * (a.length - i + b.length - j)));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
    cost[i][j] = Math.min(change(a[i], b[j]) + cost[i + 1][j + 1], EXTRA + cost[i + 1][j], EXTRA + cost[i][j + 1]);
  }
  const steps = [];
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    if (i < a.length && j < b.length && cost[i][j] === change(a[i], b[j]) + cost[i + 1][j + 1]) steps.push([a[i++], b[j++]]);
    else if (i < a.length && cost[i][j] === EXTRA + cost[i + 1][j]) steps.push([a[i++], '']);
    else steps.push(['', b[j++]]);
  }
  return { cost: cost[0][0], steps };
}

// Returns null when nothing was typed, or { result, parts }:
//   result  'right', 'accents' (only accents are wrong), 'wrong', or 'different'
//           (mostly other letters, so perhaps another word that is also right)
//   parts   the typed text in pieces [text, whether it is wrong]; "_" is a missing letter
export function check(typed, cs) {
  const answer = letters(typed);
  if (!answer) return null;
  const { cost, steps } = accepted(cs).map(right => align(answer, right)).reduce((best, next) => next.cost < best.cost ? next : best);
  const wrong = steps.filter(([a, b]) => plain(a) !== plain(b)).length;
  if (wrong > steps.length / 2) return { result: 'different', parts: [[answer, false]] };
  const parts = [];
  for (const [a, b] of steps) {
    const last = parts.at(-1), bad = a !== b;
    if (!a && last?.[0].endsWith('_')) continue;  // one mark for a whole missing word
    if (last?.[1] === bad) last[0] += a || '_'; else parts.push([a || '_', bad]);
  }
  return { result: !cost ? 'right' : wrong ? 'wrong' : 'accents', parts };
}
