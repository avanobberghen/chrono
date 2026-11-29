/* Chrono app, log.js: The event log: runs computed from it (rules in core.js), the lock rules, and emit() to record a tap.
   The app's files are plain scripts loaded in order by index.html (see README, "Files"): they share one scope,
   so a name declared in an earlier file can be used here. */
'use strict';

/* ---------- runs, computed from the event log ---------- */
// Taps cancelled by a 'void'. Undoing a correction voids its 'void' rows, which brings the original taps back.
// The rules (undo, DNF, laps) are in core.js.
/** @param {string} sid @returns {Run[]} */
function runsOf(sid) { const o = CORE.runsOf(db.events[sid] || []); ORPH = o.orph; return o.runs; }
const active = r => R.find(x => x.riderId === r && x.end == null && x.dnf == null);
const dnfs = r => R.filter(x => x.riderId === r && x.dnf != null).length;
// A session is frozen from the day after its date: no more timing, results can only be corrected
// by an admin who switches on "Edit" in the Results tab (corrections are logged like any tap).
/** @param {Session} s */
const locked = s => !!s && s.date < today();
const editing = s => locked(s) && isAdmin() && ui.editSid === s.id;
// Locked by an admin (competition, version 1.12): the database refuses every new tap until it is unlocked.
/** @param {Session} s */
const sealed = s => !!s && s.locked === true;
/** @param {Session} s */
const canChange = s => !sealed(s) && (!locked(s) || editing(s));
function guard() { const s = cur(); if (canChange(s)) return true; toast(t(sealed(s) ? 'seal.blocked' : 'lock.blocked')); return false; }
const sealTag = s => sealed(s) ? ` <span class="tag seal">${t('seal.tag')}</span>` : '';
const times = r => R.filter(x => x.riderId === r && x.end != null).map(x => x.end - x.start);
// Laps done by a rider: a finished run on a circuit is its laps (each "Lap" tap) plus the last one ended by "Finish"
// Lap times of a run: each "Lap" tap ends a lap; "Finish" ends the last one (an abandon has no last lap)
const lapTimes = x => { if (!x.laps.length) return []; const b = [x.start, ...x.laps, ...(x.end != null ? [x.end] : [])]; return b.slice(1).map((v, j) => v - b[j]); };
const lapsOf = r => R.filter(x => x.riderId === r && x.end != null && x.laps.length).reduce((a, x) => a + x.laps.length + 1, 0);
const runsLabel = (r, n) => { const l = lapsOf(r); return nRuns(n) + (l ? ' · ' + t('laps.count', { n: l }) : ''); };
const best = r => { const ts = times(r); return ts.length ? Math.min(...ts) : null; };

/* ---------- event log: record a tap ---------- */
/** Records a tap in the open session: kept on the phone and queued for the server.
 * @param {TapType} type @param {string} riderId @param {number} ts @param {string | null} [target] @param {TrialData} [data]
 * @returns {TapEvent} */
function emit(type, riderId, ts, target, data) {
  /** @type {TapEvent} */
  const ev = { id: uuid(), session_id: ui.sid, rider_id: riderId, type, ts: Math.round(ts), target: target || null };
  if (data) ev.data = data;   // trial passages only: other taps keep working on a database without the data column
  (db.events[ui.sid] = db.events[ui.sid] || []).push(ev);
  db.outbox.push({ k: 'ins', t: 'events', row: ev });
  save('events', 'outbox'); push();
  return ev;
}
let noCatCol = false;              // true when the riders table has no category column yet
let noGenderCol = false;           // true when it has no gender column yet (update-1.15.sql)
/** Gender as stored ('F', 'M' or ''), from what people type: F, M, fille, garçon, girl, boy, femme, homme… @param {string} v */
const toGender = v => { const x = String(v || '').trim().toLowerCase(); return /^(f|fille|femme|girl|woman|w)\b/.test(x) ? 'F' : /^(m|g|h|garçon|garcon|homme|boy|man)\b/.test(x) ? 'M' : ''; };
/** @param {string} g */
const genderName = g => g === 'F' || g === 'M' ? t('gender.' + g) : '';
const genderSelect = (id, v) => `<select id="${id}" aria-label="${t('gender.label')}">${['', 'F', 'M'].map(g => `<option value="${g}" ${g === (v || '') ? 'selected' : ''}>${g ? t('gender.' + g) : t('gender.none')}</option>`).join('')}</select>`;
const fresh = new Map();           // rows changed a moment ago: keep the local version for one minute
/** Queues a change for the server (insert, update or delete) and tries to send it. @param {OutboxOp} op */
function queue(op) { fresh.set(op.k === 'ins' ? op.row.id : op.id, Date.now()); db.outbox.push(op); save('outbox'); push(); }
