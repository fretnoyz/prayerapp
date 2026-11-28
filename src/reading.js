// Bible reading log: Old Testament straight through, a monthly New Testament portion,
// and a half-monthly Psalm portion. Storage lives in db.js (tables `readings` and `readingPlan`).
import { db, stamp, touch, live, iso, now, uuid, addRequest, addNote } from './db.js';
import {
  DEFAULT_NT_PORTIONS,
  DEFAULT_PSALM_PORTIONS,
  nextOt,
  otLabel,
  isValidOt,
  localDate,
  periodKey,
  periodEnd,
  nextPortionIndex,
} from './bible.js';

const PLAN = 'plan';

export async function getPlan() {
  const p = await db.readingPlan.get(PLAN);
  return p || null;
}

export async function savePlan(patch) {
  const p = (await getPlan()) || {};
  await db.readingPlan.put(touch({ ...p, ...patch, id: PLAN }));
}

const listFor = (plan, track) => (track === 'nt' ? plan.ntList : plan.psalmList);

/**
 * First-time setup: where you are today.
 * otNext: {book, chapter} — the next OT chapter to read.
 * nt / psalm: the portion being read in the current period (label from the list, or custom text).
 */
export async function setupReading({ otNext, nt, psalm, includePsalmsInOt = false }) {
  if (!isValidOt(otNext)) throw new Error('Choose a valid Old Testament chapter.');
  const t = now();
  const plan = stamp({
    id: PLAN,
    enabled: true,
    includePsalmsInOt,
    ntList: [...DEFAULT_NT_PORTIONS],
    psalmList: [...DEFAULT_PSALM_PORTIONS],
    otStart: { ...otNext, setAt: iso() },
    assignments: [],
  });
  plan.assignments = [
    assignment(plan, 'nt', periodKey('nt', t), nt, false),
    assignment(plan, 'psalm', periodKey('psalm', t), psalm, false),
  ];
  await db.readingPlan.put(plan);
}

function assignment(plan, track, period, label, auto) {
  const i = listFor(plan, track).indexOf(label);
  return { track, period, label, index: i >= 0 ? i : null, auto };
}

const findAssignment = (plan, track, period) =>
  plan.assignments.find((a) => a.track === track && a.period === period);

/** The portion that follows the most recent one assigned for this track. */
function proposeNext(plan, track) {
  const list = listFor(plan, track);
  const past = plan.assignments
    .filter((a) => a.track === track)
    .sort((a, b) => (a.period < b.period ? 1 : -1));
  // Walk back to the latest assignment that came from the list, so a custom portion doesn't lose our place.
  const anchor = past.find((a) => a.index !== null && a.index !== undefined);
  const i = nextPortionIndex(list, anchor ? anchor.index : null);
  return i === null ? null : list[i];
}

/** On the 1st and 16th, assign the next portion automatically (it can be changed). */
export async function ensureAssignments() {
  const plan = await getPlan();
  if (!plan) return null;
  const t = now();
  let changed = false;
  for (const track of ['nt', 'psalm']) {
    const period = periodKey(track, t);
    if (!findAssignment(plan, track, period)) {
      const label = proposeNext(plan, track);
      if (label) {
        plan.assignments.push(assignment(plan, track, period, label, true));
        changed = true;
      }
    }
  }
  if (changed) await db.readingPlan.put(touch(plan));
  return plan;
}

/** Change the portion for the current period of a track. */
export async function setPortion(track, label) {
  label = (label || '').trim();
  if (!label) return;
  const plan = await getPlan();
  const period = periodKey(track, now());
  plan.assignments = plan.assignments.filter((a) => !(a.track === track && a.period === period));
  plan.assignments.push(assignment(plan, track, period, label, false));
  await db.readingPlan.put(touch(plan));
}

/** Set the next OT chapter by hand (overrides what the log would suggest). */
export async function setOtNext(next) {
  if (!isValidOt(next)) throw new Error('Choose a valid Old Testament chapter.');
  await savePlan({ otStart: { ...next, setAt: await nextReadAt() } });
}

async function liveReadings(track) {
  return (await db.readings.where('track').equals(track).toArray()).filter(live);
}

/** The next OT chapter: after the most recent one logged, unless set by hand more recently. */
export async function otNextChapter(plan) {
  const ot = (await liveReadings('ot')).sort((a, b) => (a.readAt < b.readAt ? 1 : -1));
  const last = ot[0];
  if (!last || (plan.otStart && plan.otStart.setAt > last.readAt)) {
    const { book, chapter } = plan.otStart;
    return { book, chapter };
  }
  return nextOt({ book: last.book, chapter: last.chapter }, plan.includePsalmsInOt);
}

/** Everything the Today screen needs for the reading block, or null if reading isn't set up. */
export async function loadReadingToday() {
  const plan = await ensureAssignments();
  if (!plan) return null;
  const t = now();
  const today = localDate(t);
  const todays = (await db.readings.where('date').equals(today).toArray())
    .filter(live)
    .sort((a, b) => (a.readAt < b.readAt ? -1 : 1));
  const next = await otNextChapter(plan);
  const portion = (track) => {
    const a = findAssignment(plan, track, periodKey(track, t));
    return {
      assignment: a || null,
      entry: a ? todays.find((r) => r.track === track && r.passage === a.label) || null : null,
      end: periodEnd(track, t),
    };
  };
  return {
    plan,
    ot: { done: todays.filter((r) => r.track === 'ot'), next: { ...next, label: otLabel(next) } },
    nt: portion('nt'),
    psalm: portion('psalm'),
  };
}

// readAt must order readings even when two are logged in the same millisecond (or with a frozen
// clock), because the next OT chapter follows the most recent one.
async function nextReadAt() {
  const last = await db.readings.orderBy('readAt').last();
  const t = now();
  const lastMs = last ? new Date(last.readAt).getTime() : -Infinity;
  return new Date(Math.max(t, lastMs + 1)).toISOString();
}

export async function logReading(track, passage, extra = {}) {
  const t = now();
  const entry = stamp({
    id: uuid(),
    track,
    passage,
    date: localDate(t),
    readAt: await nextReadAt(),
    note: null,
    prayerRequestId: null,
    ...extra,
  });
  await db.readings.put(entry);
  return entry;
}

export async function logOt({ book, chapter }) {
  return logReading('ot', otLabel({ book, chapter }), { book, chapter });
}

export async function undoReading(id) {
  const r = await db.readings.get(id);
  if (r) await db.readings.put(touch({ ...r, deletedAt: iso() }));
}

export async function setReadingNote(id, text) {
  const r = await db.readings.get(id);
  if (!r) return;
  await db.readings.put(touch({ ...r, note: (text || '').trim() || null }));
}

/** Turn a reading's note into a prayer request (in Unsorted), linked back to the passage. */
export async function readingToPrayer(id) {
  const r = await db.readings.get(id);
  if (!r || !r.note) return null;
  const req = await addRequest(r.note);
  await db.requests.update(req.id, { sourceReadingId: r.id });
  await addNote(req.id, `From the reading of ${r.passage} on ${r.date}.`);
  await db.readings.put(touch({ ...r, prayerRequestId: req.id }));
  return req;
}

export async function getReading(id) {
  const r = await db.readings.get(id);
  return r && live(r) ? r : null;
}

/** All readings, newest first. */
export async function listReadings() {
  return (await db.readings.orderBy('readAt').reverse().toArray()).filter(live);
}
