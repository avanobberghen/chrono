/* Chrono app, sync.js: Synchronisation with Supabase: the outbox of changes to send, pulling data, realtime, the server clock and sign-in.
   The app's files are plain scripts loaded in order by index.html (see README, "Files"): they share one scope,
   so a name declared in an earlier file can be used here. */
'use strict';

/* ---------- synchronisation ---------- */
const isNetErr = e => !e || (!e.code && /fetch|network|load failed|timeout|abort/i.test(e.message || ''));
const isAuthErr = res => res.status === 401 || res.status === 403 || (res.error && /^(42501|PGRST30[0-3])$/.test(res.error.code || ''));
function setNet(v) { netOK = v; paintNet(); }
function netLabel() {
  const n = db.outbox.length, pend = n ? ' · ' + t('net.pending', { n }) : '';
  if (db.me && sb && !authed && netOK) return ['off', t('net.reconnect') + pend];
  if (!netOK) return ['off', t('net.offline') + pend];
  if (n) return ['off', t('net.sending') + pend];
  return ['', t('net.synced')];
}
function paintNet() { const [c, l] = netLabel(); document.querySelectorAll('[data-net]').forEach(el => { el.className = 'net ' + c; el.innerHTML = '<i></i>' + esc(l); }); }

/** Sends the queued changes, oldest first, by batches of inserts. Stops at the first network error. */
async function push() {
  if (!sb || !authed || pushing || !db.outbox.length) { paintNet(); return; }
  pushing = true;
  try {
    while (db.outbox.length) {
      const op = db.outbox[0]; let n = 1, res;
      if (op.k === 'ins') {
        while (n < db.outbox.length && n < 200 && db.outbox[n].k === 'ins' && db.outbox[n].t === op.t) n++;
        res = await sb.from(op.t).upsert(db.outbox.slice(0, n).map(o => o.row), { onConflict: 'id', ignoreDuplicates: true });
      } else if (op.k === 'upd') res = await sb.from(op.t).update(op.patch).eq('id', op.id);
      else res = await sb.from(op.t).delete().eq('id', op.id);
      if (res.error) {
        if (isNetErr(res.error)) { setNet(false); break; }
        if (op.t === 'events' && res.error.code === '42501' && await dropSealed(db.outbox.slice(0, n))) continue;
        if (isAuthErr(res)) { authed = false; toast(t('toast.sessionExpired')); break; }
        console.warn('change rejected', op, res.error);
        db.failed.push(...db.outbox.slice(0, n).map(o => ({ op: o, error: res.error.message }))); save('failed');
        toast(t('toast.rejected', { msg: res.error.message }));
      } else netOK = true;
      db.outbox.splice(0, n); save('outbox'); paintNet();
    }
  } catch (e) { setNet(false); } finally { pushing = false; paintNet(); }
}

// Taps refused because an admin locked their session: set aside (in db.failed) instead of blocking the queue.
/** @param {OutboxOp[]} ops @returns {Promise<boolean>} true if some ops were set aside */
async function dropSealed(ops) {
  if (noLiveCol) return false;
  const sids = [...new Set(ops.map(o => o.row.session_id))];
  const { data, error } = await sb.from('sessions').select('id,locked').in('id', sids);
  if (error || !data) return false;
  const shut = new Set(data.filter(x => x.locked).map(x => x.id)); if (!shut.size) return false;
  const out = db.outbox.filter(o => o.t === 'events' && o.k === 'ins' && shut.has(o.row.session_id)), gone = new Set(out.map(o => o.row.id));
  db.failed.push(...out.map(o => ({ op: o, error: 'session locked' }))); db.outbox = db.outbox.filter(o => !out.includes(o));
  shut.forEach(id => { const s = db.sessions.find(x => x.id === id); if (s) s.locked = true; if (db.events[id]) db.events[id] = db.events[id].filter(e => !gone.has(e.id)); });
  save('failed', 'outbox', 'sessions', 'events'); toast(t('seal.refused', { n: out.length })); render(true);
  return true;
}
const pendIds = (tb, k) => new Set(db.outbox.filter(o => o.t === tb && (!k || o.k === k)).map(o => o.k === 'ins' ? o.row.id : o.id));
/** Rows from the server, except those changed on this phone a moment ago or still queued. @template {{ id: string }} T @param {T[]} local @param {T[]} server @param {string} tb table @returns {T[]} */
function mergeRows(local, server, tb) {
  const keep = pendIds(tb), gone = pendIds(tb, 'del'), m = new Map(server.map(x => [x.id, x]));
  local.forEach(x => { if (keep.has(x.id) || Date.now() - (fresh.get(x.id) || 0) < 60000) m.set(x.id, x); });
  return [...m.values()].filter(x => !gone.has(x.id));
}
async function pull() {
  if (!sb || !authed) return;
  try {
    const [r, s] = await Promise.all([
      sb.from('riders').select('id,name,grp,active' + (noCatCol ? '' : ',category') + (noGenderCol ? '' : ',gender')).order('name'),
      sb.from('sessions').select('id,name,date,archived,rider_ids' + (noTrialCol ? '' : ',trial') + (noKindCol ? '' : ',kind') + (noLiveCol ? '' : ',locked,mode')).order('date', { ascending: false })
    ]);
    if (r.error && r.error.code === '42703') {   // columns added by update-1.4.sql (category) and update-1.15.sql (gender) not there yet
      if (/gender/.test(r.error.message) && !noGenderCol) { noGenderCol = true; return pull(); }
      if (!noCatCol) { noCatCol = true; return pull(); }
    }
    if (s.error && s.error.code === '42703') {   // columns added by update-1.9.sql (trial) and update-1.10.sql (kind) not there yet
      if (/locked|mode/.test(s.error.message) && !noLiveCol) { noLiveCol = true; return pull(); }   // update-1.12.sql not run yet
      if (/kind/.test(s.error.message) && !noKindCol) { noKindCol = true; return pull(); }
      if (!noTrialCol) { noTrialCol = true; return pull(); }
      if (!noKindCol) { noKindCol = true; return pull(); }
    }   // database not updated for categories yet (see README)
    const err = r.error || s.error;
    if (err) { if (isNetErr(err)) setNet(false); else if (isAuthErr(r.error ? r : s)) authed = false; paintNet(); return; }
    setNet(true);
    db.riders = mergeRows(db.riders, r.data, 'riders'); const was = new Map(db.sessions.map(x => [x.id, x])); db.sessions = mergeRows(db.sessions, s.data, 'sessions'); db.sessions.forEach(x => { const o = was.get(x.id); if (o) ['trial', 'kind', 'locked', 'mode'].forEach(k => { if (!(k in x) && o[k]) x[k] = o[k]; }); });
    save('riders', 'sessions');
    if (ui.view === 'session' && !cur()) { ui.view = 'home'; toast(t('toast.sessionGone')); }
    if (ui.view === 'session') await pullEvents(ui.sid);
    if (isAdmin()) { await pullCoaches(); await pullScreens(); await pullLayouts(); }   // screens: also for the side menu (computer layout)
    render(true);
  } catch (e) { setNet(false); }
}
/** Loads a session's whole event log (the log only grows: local taps not on the server yet are kept). @param {string} sid */
async function pullEvents(sid) {
  if (!sb || !authed || !sid) return;
  try {
    let all = [], from = 0;
    for (;;) {
      const { data, error } = await sb.from('events').select(noDataCol ? 'id,session_id,rider_id,type,ts,target' : 'id,session_id,rider_id,type,ts,target,data').eq('session_id', sid).order('created_at').order('id').range(from, from + 999);
      if (error && error.code === '42703' && !noDataCol) { noDataCol = true; return pullEvents(sid); }
      if (error) { if (isNetErr(error)) setNet(false); return; }
      all = all.concat(data); if (data.length < 1000) break; from += 1000;
    }
    setNet(true);
    const have = new Set(all.map(e => e.id));     // the log only grows: keep everything known locally too
    (db.events[sid] || []).forEach(e => { if (!have.has(e.id)) all.push(e); });
    const changed = all.length !== (db.events[sid] || []).length;
    db.events[sid] = all.map(e => ({ ...e, ts: Number(e.ts) })); save('events');
    if (changed) render(true);
  } catch (e) { setNet(false); }
}
async function pullCoaches() {
  if (!sb) return null;
  const { data, error } = await sb.from('allowed_users').select('email,name,role,user_id').order('name');
  if (!error) { db.coaches = data; save('coaches'); }
  return error;
}
async function pullGpx(sid) {
  if (!sb || !authed || pendIds('sessions').has(sid)) return;
  const { data, error } = await sb.from('sessions').select('gpx').eq('id', sid).maybeSingle();
  if (error || !data) return;
  if (data.gpx) db.gpx[sid] = data.gpx; else delete db.gpx[sid];
  save('gpx'); render(true);
}
async function syncClock() {
  if (!sb) return;
  try {
    let bestS = null;
    for (let i = 0; i < 5; i++) {
      const t0 = Date.now(), { data, error } = await sb.rpc('server_time'), t1 = Date.now();
      if (error || data == null) return;
      if (!bestS || t1 - t0 < bestS.rtt) bestS = { rtt: t1 - t0, off: Number(data) - (t0 + t1) / 2 };
    }
    db.offset = Math.round(bestS.off); save('offset');
  } catch (e) {}
}

/* realtime: taps from other coaches arrive without waiting */
let chanSession = null, chanMeta = null, pullTimer = null;
function subscribeSession(sid) {
  if (!sb) return;
  if (chanSession) { sb.removeChannel(chanSession); chanSession = null; }
  if (!sid) return;
  chanSession = sb.channel('session-' + sid)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'events', filter: 'session_id=eq.' + sid }, p => {
      const e = p.new, list = db.events[sid] = db.events[sid] || [];
      if (!e || list.some(x => x.id === e.id)) return;
      list.push({ id: e.id, session_id: e.session_id, rider_id: e.rider_id, type: e.type, ts: Number(e.ts), target: e.target, data: e.data || null });
      save('events'); render(true);
    })
    .subscribe(st => { if (st === 'SUBSCRIBED') pullEvents(sid); });
}
function subscribeMeta() {
  if (!sb || chanMeta) return;
  const soon = () => { clearTimeout(pullTimer); pullTimer = setTimeout(pull, 600); };
  chanMeta = sb.channel('meta')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'sessions' }, soon)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'riders' }, soon)
    .subscribe();
}

/* ---------- sign-in ---------- */
async function afterLogin(user) {
  authed = true;
  const { data, error } = await sb.from('allowed_users').select('email,name,role').eq('user_id', user.id).maybeSingle();
  if (error) { if (isNetErr(error)) setNet(false); if (!db.me || db.me.id !== user.id) { authed = false; toast(t('toast.serverUnreachable')); } paintNet(); return; }
  if (!data) { authed = false; db.me = null; save('me'); await sb.auth.signOut(); ui.view = 'login'; render(); toast(t('toast.notCoach')); return; }
  if (data.role === 'screen') { location.replace('screen.html'); return; }   // a display account: open the result screen
  if (data.role === 'sync') { authed = false; db.me = null; save('me'); await sb.auth.signOut(); ui.view = 'login'; render(); toast(t('seal.syncAccount')); return; }
  db.me = { id: user.id, email: data.email, name: data.name, role: data.role }; save('me');
  if (ui.view === 'login') ui.view = 'home';
  render(); subscribeMeta(); syncClock(); await push(); await pull();
  if (ui.view === 'session') subscribeSession(ui.sid);
}
function initAuth() {
  if (!sb) return;
  sb.auth.onAuthStateChange((event, session) => {
    setTimeout(() => {
      if (event === 'PASSWORD_RECOVERY') { ui.view = 'newpass'; render(); return; }
      if (session && session.user && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || event === 'TOKEN_REFRESHED')) {
        if (!authed || !db.me || db.me.id !== session.user.id) afterLogin(session.user);
      } else if (event === 'INITIAL_SESSION' && !session && navigator.onLine !== false && ui.view !== 'newpass') {
        authed = false; if (db.me) { ui.view = 'login'; render(); toast(t('toast.signInAgain')); }
      } else if (event === 'SIGNED_OUT') { authed = false; paintNet(); }
    }, 0);
  });
}
const authMsg = e => /invalid login/i.test(e.message) ? t('auth.wrong')
  : /not confirmed/i.test(e.message) ? t('auth.notConfirmed')
  : /already registered/i.test(e.message) ? t('auth.exists')
  : /rate limit/i.test(e.message) ? t('auth.rateLimit')
  : isNetErr(e) ? t('auth.noNetwork')
  : null;
