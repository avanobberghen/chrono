// Shared test data
module.exports = function seed(now) {
  const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
  const today = new Date(now).toISOString().slice(0, 10);
  const names = ['Léo Martin','Emma Bernard','Hugo Petit','Chloé Durand','Lucas Moreau','Inès Laurent','Nathan Simon','Jade Michel','Tom Lefèvre','Lina Garcia','Noah Roux','Manon Fournier','Ethan Girard','Zoé Bonnet'];
  const riders = names.map((n, i) => ({ id: id(100 + i), name: n, grp: '', category: i % 2 ? 'U13' : 'U11', gender: ['Emma','Chloé','Inès','Jade','Lina','Manon','Zoé'].some(f => n.startsWith(f)) ? 'F' : 'M', active: true }));
  const T = id(1), K = id(2), events = [];
  let k = 0, t0 = now - 3600e3;
  riders.forEach((r, i) => { for (let run = 0; run < 2; run++) { const st = t0 + (i * 2 + run) * 90e3, ms = 60000 + ((i * 7919 + run * 104729) % 30000);
    events.push({ id: id(1000 + k++), session_id: T, rider_id: r.id, type: 'start', ts: st, target: null, data: null, created_at: new Date(st).toISOString() });
    events.push({ id: id(1000 + k++), session_id: T, rider_id: r.id, type: 'finish', ts: st + ms, target: null, data: null, created_at: new Date(st + ms).toISOString() }); } });
  const zones = [{ id: 'z1', name: 'Zone 1', gates: [3, 3, 5, 5, 10, 5], pen: 5, time: 120000 }, { id: 'z2', name: 'Zone 2', gates: [3, 5, 5, 10], pen: 5, time: 120000 }];
  riders.slice(0, 10).forEach((r, i) => zones.forEach((z, j) => { const ts = now - 1800e3 + (i * 2 + j) * 60e3;
    events.push({ id: id(5000 + k++), session_id: K, rider_id: r.id, type: 'trial', ts, target: null, created_at: new Date(ts).toISOString(),
      data: { z: z.id, zn: z.name, g: z.gates.map((p, q) => [p, (i + q + j) % 3 ? 1 : 0]), pen: (i + j) % 4, max: 5, lim: 120000, ms: 40000 + i * 3000, over: null } }); }));
  return {
    T, K, riders, LAYOUT: id(9),
    tables: {
      allowed_users: [{ email: 'admin@x.fr', name: 'Alexandre', role: 'admin', user_id: id(1) + 'a' }, { email: 'coach@x.fr', name: 'Coach', role: 'coach', user_id: id(3) }, { email: 'ecran@x.fr', name: 'Écran 1', role: 'screen', user_id: id(4) }, { email: 'sync@x.fr', name: 'PC', role: 'sync', user_id: id(5) }],
      riders,
      sessions: [{ id: T, name: 'Entraînement descente', date: today, archived: false, rider_ids: riders.map(r => r.id), kind: 'course', trial: null, locked: false, mode: 'training' },
                 { id: K, name: 'Trial du club', date: today, archived: false, rider_ids: riders.slice(0, 10).map(r => r.id), kind: 'trial', trial: { zones }, locked: false, mode: 'competition' }],
      events,
      screens: [{ id: 'ecran1', name: 'TV buvette', session_id: T, view: 'general', options: { rotate_s: 10 }, live: true, orientation: 'landscape', layout_id: null, updated_at: new Date(now).toISOString() }],
      layouts: [{ id: id(9), name: 'U11 et U13 par genre', orientation: 'portrait', kind: null, updated_at: new Date(now).toISOString(), grid: { rows: [
        { h: 1, cols: [{ w: 1, zone: { type: 'ranking', category: 'U11', gender: 'M', title: '' } }, { w: 1, zone: { type: 'ranking', category: 'U11', gender: 'F', title: '' } }] },
        { h: 1, cols: [{ w: 2, zone: { type: 'ranking', category: 'U13', gender: '', title: '' } }, { w: 1, zone: { type: 'logo', title: '' } }] },
        { h: 0.4, cols: [{ w: 1, zone: { type: 'message', message: 'Remise des prix à 16 h', title: '' } }] }] } }],
      published_results: []
    },
    accounts: { 'admin@x.fr': { id: id(1) + 'a', password: 'pw' }, 'coach@x.fr': { id: id(3), password: 'pw' }, 'ecran@x.fr': { id: id(4), password: 'pw' }, 'sync@x.fr': { id: id(5), password: 'pw' } }
  };
};
