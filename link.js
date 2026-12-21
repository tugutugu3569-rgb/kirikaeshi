// 端末の連動。星（保存）・読んだ履歴・読みかけの位置を、ほかの端末とそろえる。
// 連動先（Apps Script の URL と合言葉）を貼った端末だけで動く。貼らなければ何も送らない。
// 計算は sync.js（単語帳と同じもの）。星＝learned、履歴＝reading、位置＝marks.pos として扱う。
// せりふ・音声・字幕の関連付けは送らない。
window.KrSync = (() => {
  'use strict';
  const CFG = 'kr.sync.config', AT = 'kr.sync.at', DONE = 'kr.sync.done', APP = 'kirikaeshi';
  const $ = id => document.getElementById(id);
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  let refs = null, prev = {}, at = read(AT, {}), busy = false, dirty = false, timer = 0, error = '';

  const config = () => { const c = read(CFG, null); return c && c.url && c.key ? c : null; };
  const state = () => ({learned: refs.stars, reading: refs.history,
    marks: refs.progress.key ? {pos: {key: refs.progress.key, unread: !!refs.progress.unread}} : {}, at});
  const signature = () => { const f = syncFlat(state()); return JSON.stringify(Object.keys(f).sort().map(k => [k, f[k]])); };
  const replace = (target, source) => { Object.keys(target).forEach(k => delete target[k]); Object.assign(target, source); };

  // reader.js が、保存している3つの入れ物と、画面を描き直す関数を渡す。
  function attach(r) {
    refs = r; prev = syncFlat(state());
    run();
  }
  // reader.js が保存するたびに呼ぶ。変わった項目に時刻を付け、数秒後に送る。
  function changed() {
    if (!refs) return;
    if (!syncStamp(state(), prev, Date.now())) return;
    prev = syncFlat(state()); write(AT, at);
    dirty = true;
    if (config()) { clearTimeout(timer); timer = setTimeout(run, 3000); }
  }
  async function run() {
    const c = config();
    if (!c || !refs || busy) return;
    busy = true; dirty = false; clearTimeout(timer); note();
    try {
      let r;
      try {
        const res = await fetch(c.url, {method: 'POST', headers: {'Content-Type': 'text/plain;charset=utf-8'},
          body: JSON.stringify({key: c.key, app: APP, items: syncItems(state())})});
        r = await res.json();
      } catch { throw new Error('通信できませんでした。URL と電波を確かめてください。'); }
      if (!r || !r.ok || !syncClean(r.items, Infinity)) throw new Error(r && r.error === 'key' ? '合言葉が違います。' : 'サーバーで失敗しました。');
      const before = signature(), position = refs.progress.key;
      const next = syncState(syncMerge(syncItems(state()), r.items));
      // 星は、付けた順（古い順）に並べ直す。保存の一覧が「新しい順」で出るようにするため。
      const stars = {};
      Object.keys(next.learned).sort((a, b) => (next.at['l:' + a] || 0) - (next.at['l:' + b] || 0)).forEach(k => { stars[k] = 1; });
      replace(refs.stars, stars); replace(refs.history, next.reading); replace(refs.progress, next.marks.pos || {});
      at = next.at; prev = syncFlat(state());
      write('kr.stars', refs.stars); write('kr.input.history', refs.history); write('kr.input.position', refs.progress); write(AT, at);
      write(DONE, Date.now()); error = '';
      if (signature() !== before) refs.refresh(refs.progress.key !== position);
    } catch (e) { error = e.message; }
    busy = false; note();
    if (dirty && !error) changed.again();
  }
  changed.again = () => { clearTimeout(timer); timer = setTimeout(run, 3000); };

  function note() {
    if (!$('sync-note')) return;
    const t = read(DONE, 0);
    $('sync-note').textContent = !config() ? 'まだ連動していません。' : busy ? 'そろえています…' : error ? error :
      t ? '最後にそろえた時刻：' + new Date(t).toLocaleString('ja-JP', {month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'}) : 'まだそろえていません。';
    $('sync-off').hidden = !config();
  }
  $('sync-open').onclick = () => {
    const c = config();
    $('sync-url').value = c ? c.url : ''; $('sync-key').value = c ? c.key : '';
    note(); $('sync-dialog').showModal();
  };
  $('sync-close').onclick = () => $('sync-dialog').close();
  $('sync-save').onclick = () => {
    const url = $('sync-url').value.trim(), key = $('sync-key').value.trim();
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) { $('sync-note').textContent = 'URL は https://script.google.com/macros/s/…/exec の形です。'; return; }
    if (!key) { $('sync-note').textContent = '合言葉を貼ってください。'; return; }
    write(CFG, {url, key});
    run();
  };
  $('sync-off').onclick = () => {
    if (!confirm('この端末の連動をやめます。記録はこの端末に残ります。よろしいですか？')) return;
    try { localStorage.removeItem(CFG); } catch {}
    error = ''; $('sync-url').value = ''; $('sync-key').value = ''; note();
  };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') run(); });
  addEventListener('online', run);
  return {attach, changed, run};
})();
