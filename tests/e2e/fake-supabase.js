// In-page stand-in for supabase-js: in-memory tables, a query builder, auth and realtime.
// Tests seed it through window.FAKE (set before the page scripts run) and inspect it the same way.
(() => {
  const F = self.FAKE = self.FAKE || {};
  F.tables = F.tables || {}; F.user = F.user || null; F.listeners = []; F.calls = []; F.rules = F.rules || {};
  const T = n => (F.tables[n] = F.tables[n] || []);
  const clone = x => JSON.parse(JSON.stringify(x));
  function emit(table, type, row, old) {
    F.listeners.forEach(l => { if (l.table !== table || (l.event !== '*' && l.event !== type)) return;
      if (l.filter) { const [k, v] = l.filter.split('=eq.'); if (String((row || old)[k]) !== v) return; }
      setTimeout(() => l.cb({ eventType: type, new: clone(row || {}), old: clone(old || {}) }), 5); });
  }
  F.insert = (table, row) => { T(table).push(clone(row)); emit(table, 'INSERT', row); };
  F.update = (table, id, patch, key) => { const r = T(table).find(x => x[key || 'id'] === id); if (!r) return; const old = clone(r); Object.assign(r, patch); emit(table, 'UPDATE', r, old); };
  class Q {
    constructor(table) { this.t = table; this.f = []; this.op = 'select'; this.one = null; this.ord = []; this.rg = null; }
    select(cols) { if (this.op === 'select') this.cols = cols; return this; }
    eq(k, v) { this.f.push(r => String(r[k]) === String(v)); return this; }
    in(k, vs) { this.f.push(r => vs.map(String).includes(String(r[k]))); return this; }
    order(k, o) { this.ord.push([k, !(o && o.ascending === false)]); return this; }
    range(a, b) { this.rg = [a, b]; return this; }
    maybeSingle() { this.one = 'maybe'; return this; }
    single() { this.one = 'single'; return this; }
    insert(rows) { this.op = 'insert'; this.rows = [].concat(rows); return this; }
    upsert(rows, o) { this.op = 'upsert'; this.rows = [].concat(rows); this.o = o || {}; return this; }
    update(p) { this.op = 'update'; this.patch = p; return this; }
    delete() { this.op = 'delete'; return this; }
    then(res, rej) { return Promise.resolve().then(() => this.run()).then(res, rej); }
    run() {
      F.calls.push({ t: this.t, op: this.op, rows: this.rows && clone(this.rows), patch: this.patch && clone(this.patch) });
      const rule = F.rules[this.t + ':' + this.op]; if (rule) { const e = rule(this); if (e) return { data: null, error: e, status: 403 }; }
      if (F.offline) return { data: null, error: { message: 'Failed to fetch' } };
      const tb = T(this.t), m = r => this.f.every(f => f(r));
      if (this.op === 'insert' || this.op === 'upsert') {
        for (const r of this.rows) { const k = this.t === 'allowed_users' ? 'email' : 'id';
          if (tb.some(x => x[k] === r[k])) { if (this.op === 'insert') return { data: null, error: { code: '23505', message: 'duplicate key' } }; continue; }
          F.insert(this.t, Object.assign({ created_at: new Date().toISOString() }, r)); }
        return { data: null, error: null };
      }
      if (this.op === 'update') { tb.filter(m).forEach(r => F.update(this.t, r.id, this.patch)); return { data: null, error: null }; }
      if (this.op === 'delete') { F.tables[this.t] = tb.filter(r => !m(r)); return { data: null, error: null }; }
      let out = tb.filter(m).map(clone);
      this.ord.forEach(([k, asc]) => out.sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * (asc ? 1 : -1)));
      if (this.rg) out = out.slice(this.rg[0], this.rg[1] + 1);
      if (this.one) return { data: out[0] || null, error: null };
      return { data: out, error: null };
    }
  }
  const authCbs = [];
  self.supabase = { createClient() { return {
    from: t => new Q(t),
    rpc: async () => ({ data: Date.now(), error: null }),
    auth: {
      onAuthStateChange(cb) { authCbs.push(cb); setTimeout(() => cb('INITIAL_SESSION', F.user ? { user: F.user } : null), 0); return { data: { subscription: { unsubscribe() {} } } }; },
      async getSession() { return { data: { session: F.user ? { user: F.user } : null } }; },
      async signInWithPassword({ email, password }) { const u = (F.accounts || {})[email]; if (!u || u.password !== password) return { error: { message: 'Invalid login credentials' } }; F.user = { id: u.id, email }; authCbs.forEach(cb => cb('SIGNED_IN', { user: F.user })); return { data: {}, error: null }; },
      async signOut() { F.user = null; authCbs.forEach(cb => cb('SIGNED_OUT', null)); return {}; }
    },
    channel(name) { const ch = { name, on(kind, o, cb) { F.listeners.push({ ch: name, table: o.table, event: o.event, filter: o.filter, cb }); return ch; }, subscribe(cb) { setTimeout(() => cb && cb('SUBSCRIBED'), 5); return ch; } }; return ch; },
    removeChannel(ch) { F.listeners = F.listeners.filter(l => l.ch !== ch.name); }
  }; } };
})();
