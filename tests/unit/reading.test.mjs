// Unit tests for the Bible reading rules (src/bible.js, src/reading.js).
import 'fake-indexeddb/auto';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../../src/db.js';
import * as R from '../../src/reading.js';
import * as B from '../../src/bible.js';

const { db } = P;
const at = (y, m, d, h = 7) => new Date(y, m - 1, d, h).getTime();
let t = at(2026, 11, 28);
P.setClock(() => t);

beforeEach(async () => {
  t = at(2026, 11, 28);
  await db.delete();
  await db.open();
  await P.init();
});

const setup = () =>
  R.setupReading({ otNext: { book: 'Proverbs', chapter: 30 }, nt: 'Romans 5–7', psalm: 'Psalm 91' });

// ---------- pure rules ----------

test('OT sequence: next chapter, next book, skips Psalms by default, wraps Malachi → Genesis', () => {
  assert.deepEqual(B.nextOt({ book: 'Proverbs', chapter: 30 }), { book: 'Proverbs', chapter: 31 });
  assert.deepEqual(B.nextOt({ book: 'Proverbs', chapter: 31 }), { book: 'Ecclesiastes', chapter: 1 });
  assert.deepEqual(B.nextOt({ book: 'Job', chapter: 42 }), { book: 'Proverbs', chapter: 1 });
  assert.deepEqual(B.nextOt({ book: 'Job', chapter: 42 }, true), { book: 'Psalms', chapter: 1 });
  assert.deepEqual(B.nextOt({ book: 'Malachi', chapter: 4 }), { book: 'Genesis', chapter: 1 });
  assert.deepEqual(B.nextOt({ book: 'Psalms', chapter: 150 }, false), { book: 'Proverbs', chapter: 1 });
  assert.equal(B.otLabel({ book: 'Psalms', chapter: 23 }), 'Psalm 23');
  const total = B.OT_BOOKS.reduce((n, b) => n + b.chapters, 0);
  assert.equal(total, 929);
});

test('calendar periods: NT by month, Psalms by 1st–15th / 16th–end', () => {
  assert.equal(B.periodKey('nt', at(2026, 11, 30)), '2026-11');
  assert.equal(B.periodKey('nt', at(2026, 12, 1)), '2026-12');
  assert.equal(B.periodKey('psalm', at(2026, 12, 15)), '2026-12-a');
  assert.equal(B.periodKey('psalm', at(2026, 12, 16)), '2026-12-b');
  assert.equal(B.periodEnd('psalm', at(2026, 12, 3)).getDate(), 15);
  assert.equal(B.periodEnd('psalm', at(2026, 12, 20)).getDate(), 31);
  assert.equal(B.periodEnd('nt', at(2027, 2, 10)).getDate(), 28);
});

test('default lists: combined short books, split long Psalms, book grouping', () => {
  assert.ok(B.DEFAULT_NT_PORTIONS.includes('Titus & Philemon'));
  assert.ok(B.DEFAULT_NT_PORTIONS.includes('2 John, 3 John & Jude'));
  const i = B.DEFAULT_NT_PORTIONS.indexOf('Romans 5–7');
  assert.equal(B.DEFAULT_NT_PORTIONS[i + 1], 'Romans 8–10');
  assert.ok(B.DEFAULT_PSALM_PORTIONS.includes('Psalm 119:97–144'));
  assert.equal(B.DEFAULT_PSALM_PORTIONS[B.DEFAULT_PSALM_PORTIONS.indexOf('Psalm 91') + 1], 'Psalm 92');
  assert.equal(B.bookOf('1 Corinthians 1–4'), '1 Corinthians');
  assert.equal(B.bookOf('Psalm 119:1–48'), 'Psalms');
  assert.equal(B.bookOf('Proverbs 30'), 'Proverbs');
  assert.equal(B.bookOf('Galatians'), 'Galatians');
  assert.equal(B.bookOf('2 John, 3 John & Jude'), '2 John, 3 John & Jude');
  assert.deepEqual(B.parsePortionList(' a \n\n b\n'), ['a', 'b']);
});

// ---------- stored plan ----------

test('not set up: Today has no reading block', async () => {
  assert.equal(await R.loadReadingToday(), null);
});

test('setup seeds today: Proverbs 30, Romans 5–7, Psalm 91', async () => {
  await setup();
  const d = await R.loadReadingToday();
  assert.equal(d.ot.next.label, 'Proverbs 30');
  assert.equal(d.nt.assignment.label, 'Romans 5–7');
  assert.equal(d.nt.assignment.auto, false);
  assert.equal(d.psalm.assignment.label, 'Psalm 91');
  assert.equal(d.nt.end.getDate(), 30);
});

test('OT: reading advances; doubling up the next day; undo steps back', async () => {
  await setup();
  let d = await R.loadReadingToday();
  await R.logOt(d.ot.next); // Proverbs 30
  d = await R.loadReadingToday();
  assert.deepEqual(d.ot.done.map((r) => r.passage), ['Proverbs 30']);
  assert.equal(d.ot.next.label, 'Proverbs 31');

  // miss a day: two days later the next chapter is still Proverbs 31
  t = at(2026, 11, 30);
  d = await R.loadReadingToday();
  assert.equal(d.ot.done.length, 0);
  assert.equal(d.ot.next.label, 'Proverbs 31');
  await R.logOt(d.ot.next);
  t += 60000;
  d = await R.loadReadingToday();
  assert.equal(d.ot.next.label, 'Ecclesiastes 1');
  const e = await R.logOt(d.ot.next); // doubled up
  t += 60000;
  d = await R.loadReadingToday();
  assert.deepEqual(d.ot.done.map((r) => r.passage), ['Proverbs 31', 'Ecclesiastes 1']);
  assert.equal(d.ot.next.label, 'Ecclesiastes 2');

  await R.undoReading(e.id);
  d = await R.loadReadingToday();
  assert.equal(d.ot.next.label, 'Ecclesiastes 1');
});

test('OT: setting the next chapter by hand overrides the log', async () => {
  await setup();
  await R.logOt({ book: 'Proverbs', chapter: 30 });
  t += 60000;
  await R.setOtNext({ book: 'Isaiah', chapter: 1 });
  assert.equal((await R.loadReadingToday()).ot.next.label, 'Isaiah 1');
  t += 60000;
  await R.logOt({ book: 'Isaiah', chapter: 1 });
  assert.equal((await R.loadReadingToday()).ot.next.label, 'Isaiah 2');
  await assert.rejects(() => R.setOtNext({ book: 'Ruth', chapter: 9 }));
});

test('NT and Psalm portions turn over on the 1st and the 16th', async () => {
  await setup();
  t = at(2026, 12, 1);
  let d = await R.loadReadingToday();
  assert.equal(d.nt.assignment.label, 'Romans 8–10');
  assert.equal(d.nt.assignment.auto, true);
  assert.equal(d.psalm.assignment.label, 'Psalm 92');
  t = at(2026, 12, 15);
  d = await R.loadReadingToday();
  assert.equal(d.psalm.assignment.label, 'Psalm 92');
  t = at(2026, 12, 16);
  d = await R.loadReadingToday();
  assert.equal(d.psalm.assignment.label, 'Psalm 93');
  assert.equal(d.nt.assignment.label, 'Romans 8–10');
  // skipping a period (app not opened) still moves one step from the last assigned portion
  t = at(2027, 2, 3);
  d = await R.loadReadingToday();
  assert.equal(d.nt.assignment.label, 'Romans 11–13');
  assert.equal(d.psalm.assignment.label, 'Psalm 94');
});

test('changing a portion: from the list moves the place; custom keeps the place', async () => {
  await setup();
  t = at(2026, 12, 1);
  await R.loadReadingToday();
  await R.setPortion('nt', 'Ephesians');
  assert.equal((await R.loadReadingToday()).nt.assignment.label, 'Ephesians');
  t = at(2027, 1, 1);
  assert.equal((await R.loadReadingToday()).nt.assignment.label, 'Philippians');
  // January's Philippians is swapped for a custom portion, so Philippians comes up next instead
  await R.setPortion('nt', 'Romans 8 (again)');
  t = at(2027, 2, 1);
  assert.equal((await R.loadReadingToday()).nt.assignment.label, 'Philippians');
});

test('Psalm 119 is read in four parts; the list wraps after Psalm 150', async () => {
  await R.setupReading({ otNext: { book: 'Genesis', chapter: 1 }, nt: 'Matthew 1–4', psalm: 'Psalm 118' });
  const seen = [];
  for (const [m, day] of [[12, 1], [12, 16], [1, 1], [1, 16], [2, 1]]) {
    t = at(m === 12 ? 2026 : 2027, m, day);
    seen.push((await R.loadReadingToday()).psalm.assignment.label);
  }
  assert.deepEqual(seen, ['Psalm 119:1–48', 'Psalm 119:49–96', 'Psalm 119:97–144', 'Psalm 119:145–176', 'Psalm 120']);
  await R.setPortion('psalm', 'Psalm 150');
  t = at(2027, 2, 16);
  assert.equal((await R.loadReadingToday()).psalm.assignment.label, 'Psalm 1');
});

test('NT/Psalm read today; undo; notes; note becomes a prayer request', async () => {
  await setup();
  let d = await R.loadReadingToday();
  const nt = await R.logReading('nt', d.nt.assignment.label);
  d = await R.loadReadingToday();
  assert.equal(d.nt.entry.id, nt.id);
  await R.setReadingNote(nt.id, '  Where sin increased, grace abounded all the more.  ');
  const r = await R.getReading(nt.id);
  assert.equal(r.note, 'Where sin increased, grace abounded all the more.');

  const req = await R.readingToPrayer(nt.id);
  assert.equal(req.text, r.note);
  const bundle = await P.getRequestBundle(req.id);
  assert.equal(bundle.req.sourceReadingId, nt.id);
  assert.match(bundle.notes[0].text, /From the reading of Romans 5–7/);
  assert.equal((await R.getReading(nt.id)).prayerRequestId, req.id);

  await R.undoReading(nt.id);
  d = await R.loadReadingToday();
  assert.equal(d.nt.entry, null);
  // the next day it's a fresh, unread entry for the same portion
  t = at(2026, 11, 29);
  await R.logReading('nt', 'Romans 5–7');
  t = at(2026, 11, 30);
  assert.equal((await R.loadReadingToday()).nt.entry, null);
});

test('readings and plan survive export → import', async () => {
  await setup();
  await R.logOt({ book: 'Proverbs', chapter: 30 });
  const data = JSON.parse(JSON.stringify(await P.exportData()));
  assert.equal(data.readings.length, 1);
  assert.equal(P.validateBackup(data).readings, 1);
  await db.delete();
  await db.open();
  await P.init();
  assert.equal(await R.loadReadingToday(), null);
  await P.importData(data);
  const d = await R.loadReadingToday();
  assert.equal(d.ot.next.label, 'Proverbs 31');
  assert.equal(d.nt.assignment.label, 'Romans 5–7');
  // damaged reading rows are rejected
  data.readings[0].track = 'apocrypha';
  assert.throws(() => P.validateBackup(data), /reading 1 is incomplete/);
});
