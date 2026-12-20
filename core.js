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

  // Import is isolated from the chat, statistics and network code.
  function parseLines(text) {
    const bad = () => { throw new Error('せりふ_読み込み用.json を選んでください。'); };
    if (typeof text !== 'string' || text.length > 12000000) bad();
    let data;
    try { data = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { bad(); }
    if (data?.version !== 1 || !data.videos || typeof data.videos !== 'object' || Array.isArray(data.videos)) bad();
    const videos = {};
    let count = 0;
    for (const [key,v] of Object.entries(data.videos)) {
      if (!/^[1-9]\d{0,4}$/.test(key) || typeof v?.id !== 'string' || !/^[\w-]{11}$/.test(v.id) ||
          typeof v.title !== 'string' || !v.title.trim() || !Array.isArray(v.lines) || !v.lines.length) bad();
      let prev = -1;
      for (const line of v.lines) {
        if (!Array.isArray(line) || line.length !== 3) bad();
        const [s,who,u] = line;
        if (!Number.isFinite(s) || s < 0 || s < prev || !['男性','相手','相手2','不明','注記'].includes(who) ||
            typeof u !== 'string' || !u.trim()) bad();
        prev = s; count++;
      }
      const moments = v.moments ?? [];
      if (!Array.isArray(moments) || !moments.every(m => Array.isArray(m) && m.length===6 &&
          Number.isFinite(m[0]) && Number.isFinite(m[1]) && m[0]>=0 && m[1]>m[0] &&
          m.slice(2).every(x=>typeof x==='string'))) bad();
      videos[key] = {id:v.id,title:v.title,lines:v.lines,moments};
    }
    if (!count) bad();
    return {videos,count,date:Date.now()};
  }
  function excerpt(db,src) {
    const v = db?.videos?.[src?.no];
    if (!v || !Number.isFinite(src.sec) || (src.url && new URL(src.url).searchParams.get('v') !== v.id)) return [];
    return v.lines.filter(([s]) => s >= src.sec-10 && s <= src.sec+20);
  }
  function privateLines(action,value) {
    return new Promise((resolve,reject) => {
      const request = indexedDB.open('kirikaeshi-private-v1',1);
      request.onupgradeneeded = () => request.result.createObjectStore('records');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        try {
          const tx = db.transaction('records',action === 'get' ? 'readonly' : 'readwrite');
          const table = tx.objectStore('records');
          const op = action === 'put' ? table.put(value,'lines') : table[action]('lines');
          tx.oncomplete = () => resolve(op.result);
          tx.onabort = () => reject(tx.error);
        } catch(e) { reject(e); } finally { db.close(); }
      };
    });
  }
  const Core = {parseLines, excerpt, privateLines, ALL, filterQuestions, pickNext, record, loadStats, summarize};
  if (typeof module !== 'undefined') module.exports = Core; else g.Core = Core;
})(this);
