import { useState } from 'preact/hooks';
import * as R from './reading.js';
import { OT_BOOKS, DEFAULT_NT_PORTIONS, DEFAULT_PSALM_PORTIONS, bookOf, parsePortionList } from './bible.js';
import { notify, toast, useData, go } from './store.js';
import { run, fmtDate, Sheet, ConfirmSheet } from './ui.jsx';

const TRACK_NAME = { ot: 'Old Testament', nt: 'New Testament', psalm: 'Psalm' };
const DISMISS_KEY = 'prayer.readingDismissed';
const dismissed = () => {
  try {
    return localStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    return false;
  }
};
const shortDate = (d) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const dateOf = (ymd) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d);
};

// ---------- Today: the reading block ----------

export function ReadingBlock() {
  const loaded = useData(async () => ({ today: await R.loadReadingToday() }));
  const [sheet, setSheet] = useState(null);
  const [hide, setHide] = useState(dismissed);
  if (!loaded) return null; // still loading
  const data = loaded.today;

  if (!data) {
    if (hide) return null;
    return (
      <div class="reading-setup no-print">
        <p>
          <strong>Bible reading</strong>
          <span class="meta"> — keep your daily reading log here, alongside your prayers.</span>
        </p>
        <div class="row-btns wrap">
          <button class="primary" onClick={() => setSheet({ kind: 'setup' })}>Set up</button>
          <button
            class="ghost"
            onClick={() => {
              try {
                localStorage.setItem(DISMISS_KEY, '1');
              } catch {}
              setHide(true);
            }}
          >
            Not now
          </button>
        </div>
        {sheet?.kind === 'setup' && <SetupSheet onClose={() => setSheet(null)} />}
      </div>
    );
  }
  if (!data.plan.enabled) return null;

  const { ot, nt, psalm } = data;
  const afterRead = (entry) =>
    toast('Read', { label: 'Add note', run: () => setSheet({ kind: 'note', id: entry.id }) }, 5000);
  const readOt = async () => {
    const e = await R.logOt(ot.next);
    notify();
    afterRead(e);
  };
  const toggle = (track, p) => async () => {
    if (p.entry) await R.undoReading(p.entry.id);
    else afterRead(await R.logReading(track, p.assignment.label));
    notify();
  };
  const lastOt = ot.done[ot.done.length - 1];

  return (
    <div class="reading no-print">
      <h3>Morning reading</h3>
      <ul class="list">
        {ot.done.map((r) => (
          <ReadingRow
            key={r.id}
            done
            label={r.passage}
            meta={TRACK_NAME.ot}
            note={r.note}
            undoable={r === lastOt}
            onCheck={run(() => R.undoReading(r.id))}
            onOpen={() => setSheet({ kind: 'note', id: r.id })}
          />
        ))}
        <ReadingRow
          label={ot.done.length ? `+ ${ot.next.label}` : ot.next.label}
          meta={ot.done.length ? 'Read another chapter' : TRACK_NAME.ot}
          extra={ot.done.length > 0}
          onCheck={readOt}
        />
        {nt.assignment && (
          <PortionRow
            track="nt"
            p={nt}
            onCheck={toggle('nt', nt)}
            onOpen={() => nt.entry && setSheet({ kind: 'note', id: nt.entry.id })}
            onChange={() => setSheet({ kind: 'portion', track: 'nt', current: nt.assignment.label })}
          />
        )}
      </ul>
      <h3>Evening Psalm</h3>
      <ul class="list">
        {psalm.assignment && (
          <PortionRow
            track="psalm"
            p={psalm}
            onCheck={toggle('psalm', psalm)}
            onOpen={() => psalm.entry && setSheet({ kind: 'note', id: psalm.entry.id })}
            onChange={() => setSheet({ kind: 'portion', track: 'psalm', current: psalm.assignment.label })}
          />
        )}
      </ul>
      {sheet?.kind === 'note' && <ReadingNoteSheet id={sheet.id} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'portion' && <PortionSheet {...sheet} onClose={() => setSheet(null)} />}
    </div>
  );
}

function ReadingRow({ label, meta, note, done, extra, undoable = true, onCheck, onOpen, onChange }) {
  return (
    <li class={(done ? 'done' : '') + (extra ? ' extra' : '')}>
      <button
        class="check"
        aria-label={done ? `Read ${label} (tap to undo)` : `Mark ${label.replace(/^\+ /, '')} read`}
        aria-pressed={!!done}
        disabled={done && !undoable}
        onClick={onCheck}
      >
        <span>{done ? '✓' : ''}</span>
      </button>
      <button class="item reading-item" onClick={done ? onOpen : onCheck} aria-label={done ? `Note for ${label}` : undefined}>
        <span class="text">{label}</span>
        <span class="meta">{meta}</span>
        {note && <span class="reading-note">{note}</span>}
      </button>
      {onChange && (
        <button class="link change" onClick={onChange}>
          Change
        </button>
      )}
    </li>
  );
}

function PortionRow({ track, p, onCheck, onOpen, onChange }) {
  const until = `through ${shortDate(p.end)}`;
  const meta = `${track === 'nt' ? 'New Testament' : 'Psalm'} · ${until}${p.assignment.auto ? ' · new' : ''}`;
  return (
    <ReadingRow
      label={p.assignment.label}
      meta={meta}
      note={p.entry && p.entry.note}
      done={!!p.entry}
      onCheck={onCheck}
      onOpen={onOpen}
      onChange={onChange}
    />
  );
}

// ---------- sheets ----------

function ReadingNoteSheet({ id, onClose }) {
  const r = useData(() => R.getReading(id), [id]);
  const [text, setText] = useState(null);
  if (!r) return null;
  const value = text ?? (r.note || '');
  const save = async () => {
    await R.setReadingNote(id, value);
    notify();
  };
  return (
    <Sheet title={r.passage} onClose={onClose}>
      <p class="meta">
        {TRACK_NAME[r.track]} · read {fmtDate(r.readAt)}
      </p>
      <textarea
        rows={4}
        aria-label="Reading note"
        placeholder="What struck you? (tap the mic to speak)"
        value={value}
        onInput={(e) => setText(e.target.value)}
      />
      <div class="row-btns wrap">
        {r.prayerRequestId ? (
          <button
            class="link"
            onClick={() => {
              onClose();
              go('request/' + r.prayerRequestId);
            }}
          >
            On the prayer list ›
          </button>
        ) : (
          <button
            class="ghost"
            disabled={!value.trim()}
            onClick={async () => {
              await save();
              await R.readingToPrayer(id);
              notify();
              toast('Added to prayer list');
              onClose();
            }}
          >
            Pray about this
          </button>
        )}
        <span class="spacer" />
        <button class="ghost" onClick={onClose}>Cancel</button>
        <button
          class="primary"
          onClick={async () => {
            await save();
            onClose();
          }}
        >
          Save
        </button>
      </div>
    </Sheet>
  );
}

function PortionSheet({ track, current, onClose }) {
  const plan = useData(R.getPlan);
  const [pick, setPick] = useState(current);
  const [custom, setCustom] = useState('');
  if (!plan) return null;
  const list = track === 'nt' ? plan.ntList : plan.psalmList;
  const choice = custom.trim() || pick;
  return (
    <Sheet title={track === 'nt' ? "This month's New Testament" : 'Psalm for this half of the month'} onClose={onClose}>
      <label class="field">
        From the list
        <select value={list.includes(pick) ? pick : ''} onChange={(e) => setPick(e.target.value)}>
          {!list.includes(pick) && <option value="">{pick}</option>}
          {list.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <label class="field">
        Or type your own
        <input placeholder={track === 'nt' ? 'e.g. Romans 8' : 'e.g. Psalm 23'} value={custom} onInput={(e) => setCustom(e.target.value)} />
      </label>
      <div class="row-btns">
        <button class="ghost" onClick={onClose}>Cancel</button>
        <button
          class="primary"
          onClick={run(async () => {
            await R.setPortion(track, choice);
            onClose();
          })}
        >
          Use {choice}
        </button>
      </div>
    </Sheet>
  );
}

function OtPicker({ value, onChange }) {
  const book = OT_BOOKS.find((b) => b.name === value.book) || OT_BOOKS[0];
  return (
    <div class="ot-picker">
      <select aria-label="Old Testament book" value={book.name} onChange={(e) => onChange({ book: e.target.value, chapter: 1 })}>
        {OT_BOOKS.map((b) => (
          <option key={b.name} value={b.name}>
            {b.name}
          </option>
        ))}
      </select>
      <select aria-label="Chapter" value={value.chapter} onChange={(e) => onChange({ book: book.name, chapter: Number(e.target.value) })}>
        {Array.from({ length: book.chapters }, (_, i) => (
          <option key={i} value={i + 1}>
            {i + 1}
          </option>
        ))}
      </select>
    </div>
  );
}

function SetupSheet({ onClose }) {
  const [ot, setOt] = useState({ book: 'Genesis', chapter: 1 });
  const [nt, setNt] = useState(DEFAULT_NT_PORTIONS[0]);
  const [psalm, setPsalm] = useState(DEFAULT_PSALM_PORTIONS[0]);
  const [incl, setIncl] = useState(false);
  return (
    <Sheet title="Set up Bible reading" onClose={onClose}>
      <p class="meta">Where are you today? The app moves you along from here.</p>
      <label class="field">Next Old Testament chapter</label>
      <OtPicker value={ot} onChange={setOt} />
      <label class="field">
        New Testament portion this month
        <select value={nt} onChange={(e) => setNt(e.target.value)}>
          {DEFAULT_NT_PORTIONS.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
      </label>
      <label class="field">
        Psalm for this half of the month
        <select value={psalm} onChange={(e) => setPsalm(e.target.value)}>
          {DEFAULT_PSALM_PORTIONS.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
      </label>
      <label class="never">
        <input type="checkbox" checked={incl} onChange={(e) => setIncl(e.target.checked)} />
        Include Psalms in the Old Testament reading
      </label>
      <div class="row-btns">
        <button class="ghost" onClick={onClose}>Cancel</button>
        <button
          class="primary"
          onClick={run(async () => {
            await R.setupReading({ otNext: ot, nt, psalm, includePsalmsInOt: incl });
            toast('Bible reading set up');
            onClose();
          })}
        >
          Start
        </button>
      </div>
    </Sheet>
  );
}

// ---------- history ----------

const BOOK_ORDER = [
  ...OT_BOOKS.map((b) => b.name),
  ...[...new Set(DEFAULT_NT_PORTIONS.map(bookOf))],
];
const bookRank = (b) => {
  const i = BOOK_ORDER.indexOf(b);
  return i < 0 ? BOOK_ORDER.length : i;
};

export function ReadingHistory() {
  const items = useData(R.listReadings);
  const [view, setView] = useState('date');
  const [noteFor, setNoteFor] = useState(null);
  if (!items) return null;

  let groups;
  if (view === 'date') {
    const map = new Map();
    for (const r of items) (map.get(r.date) || map.set(r.date, []).get(r.date)).push(r);
    groups = [...map].map(([date, rows]) => ({
      key: date,
      title: dateOf(date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }),
      rows: rows.reverse(),
    }));
  } else {
    const map = new Map();
    for (const r of items) {
      const b = bookOf(r.passage);
      (map.get(b) || map.set(b, []).get(b)).push(r);
    }
    groups = [...map]
      .sort((a, b) => bookRank(a[0]) - bookRank(b[0]) || (a[0] < b[0] ? -1 : 1))
      .map(([book, rows]) => ({ key: book, title: `${book} · ${rows.length}`, rows }));
  }

  return (
    <section class="reading-history">
      <header class="page-head">
        <h1>Reading</h1>
        <p class="sub">{items.length ? `${items.length} readings logged` : 'Your Bible reading log'}</p>
      </header>
      <div class="chips">
        <button class={'chip' + (view === 'date' ? ' on' : '')} onClick={() => setView('date')}>By date</button>
        <button class={'chip' + (view === 'book' ? ' on' : '')} onClick={() => setView('book')}>By book</button>
      </div>
      {items.length === 0 && <p class="empty meta">Nothing logged yet. Mark a reading on Today.</p>}
      {groups.map((g) => (
        <div class="group" key={g.key}>
          <h3>{g.title}</h3>
          <ul class="list archive-list">
            {g.rows.map((r) => (
              <li key={r.id}>
                <button class="item reading-item" onClick={() => setNoteFor(r.id)}>
                  <span class="text">{r.passage}</span>
                  <span class="meta">
                    {view === 'date' ? TRACK_NAME[r.track] : fmtDate(r.readAt)}
                    {r.prayerRequestId ? ' · on the prayer list' : ''}
                  </span>
                  {r.note && <span class="reading-note">{r.note}</span>}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {noteFor && <ReadingNoteSheet id={noteFor} onClose={() => setNoteFor(null)} />}
    </section>
  );
}

// ---------- settings ----------

export function ReadingSettings() {
  const data = useData(async () => {
    const plan = await R.ensureAssignments();
    return { plan, today: plan ? await R.loadReadingToday() : null };
  });
  const [sheet, setSheet] = useState(null);
  const [ot, setOt] = useState(null);
  const [lists, setLists] = useState(null);
  if (!data) return null;
  const { plan, today } = data;

  if (!plan) {
    return (
      <>
        <h3>Bible reading</h3>
        <p class="meta">Log your daily Old Testament, New Testament and Psalm reading on Today.</p>
        <button class="ghost" onClick={() => setSheet('setup')}>Set up Bible reading</button>
        {sheet === 'setup' && <SetupSheet onClose={() => setSheet(null)} />}
      </>
    );
  }

  const otValue = ot || { book: today.ot.next.book, chapter: today.ot.next.chapter };
  const listText = lists || { nt: plan.ntList.join('\n'), psalm: plan.psalmList.join('\n') };

  return (
    <>
      <h3>Bible reading</h3>
      <label class="never">
        <input type="checkbox" checked={plan.enabled} onChange={run((e) => R.savePlan({ enabled: e.target.checked }))} />
        Show reading on Today
      </label>

      <label class="field">Next Old Testament chapter</label>
      <div class="ot-row">
        <OtPicker value={otValue} onChange={setOt} />
        <button
          class="ghost"
          disabled={!ot}
          onClick={run(async () => {
            await R.setOtNext(ot);
            setOt(null);
            toast('Next chapter set');
          })}
        >
          Set
        </button>
      </div>
      <label class="never">
        <input
          type="checkbox"
          checked={plan.includePsalmsInOt}
          onChange={run((e) => R.savePlan({ includePsalmsInOt: e.target.checked }))}
        />
        Include Psalms in the Old Testament reading
      </label>

      <p class="portion-line">
        New Testament this month: <strong>{today.nt.assignment?.label || '—'}</strong>{' '}
        <button class="link" onClick={() => setSheet({ kind: 'portion', track: 'nt', current: today.nt.assignment?.label || '' })}>Change</button>
      </p>
      <p class="portion-line">
        Psalm through {shortDate(today.psalm.end)}: <strong>{today.psalm.assignment?.label || '—'}</strong>{' '}
        <button class="link" onClick={() => setSheet({ kind: 'portion', track: 'psalm', current: today.psalm.assignment?.label || '' })}>Change</button>
      </p>

      <details class="portion-lists">
        <summary>Portion lists</summary>
        <p class="meta">One portion per line, in order. On the 1st (and the 16th for Psalms) the next one is chosen automatically.</p>
        <label class="field">
          New Testament (monthly)
          <textarea rows={8} value={listText.nt} onInput={(e) => setLists({ ...listText, nt: e.target.value })} />
        </label>
        <label class="field">
          Psalms (twice a month)
          <textarea rows={8} value={listText.psalm} onInput={(e) => setLists({ ...listText, psalm: e.target.value })} />
        </label>
        <div class="row-btns wrap">
          <button
            class="primary"
            disabled={!lists}
            onClick={run(async () => {
              const nt = parsePortionList(listText.nt);
              const psalm = parsePortionList(listText.psalm);
              if (!nt.length || !psalm.length) return toast('Each list needs at least one portion.');
              await R.savePlan({ ntList: nt, psalmList: psalm });
              setLists(null);
              toast('Portion lists saved');
            })}
          >
            Save lists
          </button>
          <button class="ghost" onClick={() => setSheet({ kind: 'reset' })}>Restore defaults</button>
        </div>
      </details>

      {sheet?.kind === 'portion' && <PortionSheet {...sheet} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'reset' && (
        <ConfirmSheet
          title="Restore the default portion lists?"
          body="Your edits to the lists are replaced. Your reading log and this month's portions are kept."
          okLabel="Restore"
          onOk={run(async () => {
            await R.savePlan({ ntList: [...DEFAULT_NT_PORTIONS], psalmList: [...DEFAULT_PSALM_PORTIONS] });
            setLists(null);
          })}
          onClose={() => setSheet(null)}
        />
      )}
    </>
  );
}
