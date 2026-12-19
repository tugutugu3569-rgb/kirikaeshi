// 出題と記録。画面に依存しない。
(function (g) {
  const V = typeof module !== 'undefined' ? require('./vocab.js') : g.VOCAB;
  const ALL = 'すべて';

  function filterQuestions(qs, {kind = ALL, stage = ALL, group = ALL} = {}) {
    return qs.filter(q => (kind === ALL || q.kind === kind) && (stage === ALL || q.stage === stage) && (group === ALL || V.groupOf(q.scene) === group));
  }

  // 詰まった数が多いほど、出た数が少ないほど重くする。まだ出していない問題は少し重め。
  function weight(st) {
    if (!st) return 1.5;
    return Math.max(0.3, 1 + 1.5 * (st.ng || 0) - 0.5 * (st.ok || 0));
  }

  function pickNext(qs, stats, rand = Math.random, lastId) {
    if (!qs.length) return null;
    const pool = qs.length > 1 ? qs.filter(q => q.id !== lastId) : qs;
    const ws = pool.map(q => weight(stats[q.id]));
    let r = rand() * ws.reduce((a, b) => a + b, 0);
    for (let i = 0; i < pool.length; i++) { r -= ws[i]; if (r < 0) return pool[i]; }
    return pool[pool.length - 1];
  }

  function record(stats, id, ok, now = Date.now()) {
    const cur = stats[id] || {ok: 0, ng: 0};
    return {...stats, [id]: {ok: cur.ok + (ok ? 1 : 0), ng: cur.ng + (ok ? 0 : 1), last: now}};
  }

  function loadStats(raw, qs) {
    let o;
    try { o = JSON.parse(raw); } catch (e) { return {}; }
    if (!o || typeof o !== 'object') return {};
    const ids = new Set(qs.map(q => q.id)), out = {};
    for (const [id, v] of Object.entries(o)) if (ids.has(id) && v && typeof v === 'object') out[id] = {ok: +v.ok || 0, ng: +v.ng || 0, ...(v.last ? {last: v.last} : {})};
    return out;
  }

  function summarize(stats, qs) {
    const byKind = {}, byStage = {}, stuck = [];
    for (const q of qs) {
      const st = stats[q.id];
      if (!st) continue;
      for (const [m, k] of [[byKind, q.kind], [byStage, q.stage]]) { m[k] = m[k] || {ok: 0, ng: 0}; m[k].ok += st.ok; m[k].ng += st.ng; }
      if (st.ng > 0 && st.ng >= st.ok) stuck.push(q);
    }
    stuck.sort((a, b) => stats[b.id].ng - stats[a.id].ng);
    return {byKind, byStage, stuck};
  }

  const Core = {ALL, filterQuestions, pickNext, record, loadStats, summarize};
  if (typeof module !== 'undefined') module.exports = Core; else g.Core = Core;
})(this);
