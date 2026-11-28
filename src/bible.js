// Bible data and pure reading-plan rules (no storage). Used by reading.js and the unit tests.

// [name, chapters]
export const OT_BOOKS = [
  ['Genesis', 50], ['Exodus', 40], ['Leviticus', 27], ['Numbers', 36], ['Deuteronomy', 34],
  ['Joshua', 24], ['Judges', 21], ['Ruth', 4], ['1 Samuel', 31], ['2 Samuel', 24],
  ['1 Kings', 22], ['2 Kings', 25], ['1 Chronicles', 29], ['2 Chronicles', 36], ['Ezra', 10],
  ['Nehemiah', 13], ['Esther', 10], ['Job', 42], ['Psalms', 150], ['Proverbs', 31],
  ['Ecclesiastes', 12], ['Song of Solomon', 8], ['Isaiah', 66], ['Jeremiah', 52], ['Lamentations', 5],
  ['Ezekiel', 48], ['Daniel', 12], ['Hosea', 14], ['Joel', 3], ['Amos', 9],
  ['Obadiah', 1], ['Jonah', 4], ['Micah', 7], ['Nahum', 3], ['Habakkuk', 3],
  ['Zephaniah', 3], ['Haggai', 2], ['Zechariah', 14], ['Malachi', 4],
].map(([name, chapters]) => ({ name, chapters }));

// Monthly New Testament portions (about the size of Ephesians; short books combined).
export const DEFAULT_NT_PORTIONS = [
  'Matthew 1–4', 'Matthew 5–7', 'Matthew 8–10', 'Matthew 11–13', 'Matthew 14–17', 'Matthew 18–20',
  'Matthew 21–23', 'Matthew 24–25', 'Matthew 26–28',
  'Mark 1–3', 'Mark 4–6', 'Mark 7–9', 'Mark 10–12', 'Mark 13–16',
  'Luke 1–2', 'Luke 3–5', 'Luke 6–8', 'Luke 9–11', 'Luke 12–14', 'Luke 15–17', 'Luke 18–20',
  'Luke 21–22', 'Luke 23–24',
  'John 1–3', 'John 4–6', 'John 7–9', 'John 10–12', 'John 13–17', 'John 18–21',
  'Acts 1–4', 'Acts 5–8', 'Acts 9–12', 'Acts 13–16', 'Acts 17–20', 'Acts 21–24', 'Acts 25–28',
  'Romans 1–4', 'Romans 5–7', 'Romans 8–10', 'Romans 11–13', 'Romans 14–16',
  '1 Corinthians 1–4', '1 Corinthians 5–8', '1 Corinthians 9–12', '1 Corinthians 13–16',
  '2 Corinthians 1–5', '2 Corinthians 6–9', '2 Corinthians 10–13',
  'Galatians', 'Ephesians', 'Philippians', 'Colossians', '1 Thessalonians', '2 Thessalonians',
  '1 Timothy', '2 Timothy', 'Titus & Philemon',
  'Hebrews 1–4', 'Hebrews 5–8', 'Hebrews 9–10', 'Hebrews 11–13',
  'James', '1 Peter', '2 Peter', '1 John', '2 John, 3 John & Jude',
  'Revelation 1–3', 'Revelation 4–7', 'Revelation 8–11', 'Revelation 12–16', 'Revelation 17–19',
  'Revelation 20–22',
];

// Psalms over ~40 verses are split; everything else is read whole.
const PSALM_SPLITS = {
  18: ['1–24', '25–50'],
  37: ['1–20', '21–40'],
  78: ['1–39', '40–72'],
  89: ['1–37', '38–52'],
  105: ['1–22', '23–45'],
  106: ['1–23', '24–48'],
  107: ['1–22', '23–43'],
  119: ['1–48', '49–96', '97–144', '145–176'],
};
export const DEFAULT_PSALM_PORTIONS = [];
for (let n = 1; n <= 150; n++) {
  if (PSALM_SPLITS[n]) PSALM_SPLITS[n].forEach((v) => DEFAULT_PSALM_PORTIONS.push(`Psalm ${n}:${v}`));
  else DEFAULT_PSALM_PORTIONS.push(`Psalm ${n}`);
}

// ---------- Old Testament sequence ----------

export const otBooks = (includePsalms) => OT_BOOKS.filter((b) => includePsalms || b.name !== 'Psalms');

export function otLabel({ book, chapter }) {
  return `${book === 'Psalms' ? 'Psalm' : book} ${chapter}`;
}

/** The chapter after {book, chapter}; wraps from Malachi to Genesis 1. */
export function nextOt({ book, chapter }, includePsalms = false) {
  const books = otBooks(includePsalms);
  let i = books.findIndex((b) => b.name === book);
  if (i < 0) {
    // e.g. was in Psalms but Psalms are now excluded: continue at the next included book
    const all = OT_BOOKS.findIndex((b) => b.name === book);
    const after = OT_BOOKS.slice(all + 1).find((b) => books.includes(b));
    return { book: (after || books[0]).name, chapter: 1 };
  }
  if (chapter < books[i].chapters) return { book, chapter: chapter + 1 };
  return { book: books[(i + 1) % books.length].name, chapter: 1 };
}

export function isValidOt({ book, chapter }) {
  const b = OT_BOOKS.find((x) => x.name === book);
  return !!b && Number.isInteger(chapter) && chapter >= 1 && chapter <= b.chapters;
}

// ---------- calendar periods ----------

const pad = (n) => String(n).padStart(2, '0');

/** Local calendar date 'YYYY-MM-DD' for a timestamp. */
export function localDate(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** NT changes on the 1st ('2026-12'); Psalms on the 1st and 16th ('2026-12-a' / '2026-12-b'). */
export function periodKey(track, ms) {
  const d = new Date(ms);
  const month = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  if (track === 'nt') return month;
  return `${month}-${d.getDate() <= 15 ? 'a' : 'b'}`;
}

/** Last day of the period containing ms, as a local Date at midnight. */
export function periodEnd(track, ms) {
  const d = new Date(ms);
  const lastOfMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  if (track === 'psalm' && d.getDate() <= 15) return new Date(d.getFullYear(), d.getMonth(), 15);
  return lastOfMonth;
}

/** The portion that follows `index` in `list` (wrapping), or the first if index is unknown. */
export function nextPortionIndex(list, index) {
  if (!list.length) return null;
  if (index === null || index === undefined || index < 0) return 0;
  return (index + 1) % list.length;
}

/** Book name for grouping history: 'Romans 5–7' → 'Romans', 'Psalm 119:1–48' → 'Psalms'. */
export function bookOf(label) {
  const m = /^(.+?)\s+\d+(?=[:–\-]|$)/.exec(label);
  const name = m ? m[1] : label;
  return name === 'Psalm' ? 'Psalms' : name;
}

/** Clean a user-edited portion list: one per line, trimmed, blanks dropped. */
export function parsePortionList(text) {
  return String(text || '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}
