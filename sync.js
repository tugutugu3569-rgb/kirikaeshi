// 端末の間で記録をそろえるための計算。画面（index.html）と Apps Script（gas/）の両方で同じものを使う。
// 記録は「項目の名前 → [変えた時刻, 中身]」の表にして比べる。中身が null は「消した・外した」。
// 時刻のない古い記録は 0 として扱う。

// 記録を「項目の名前 → 中身」に開く。
function syncFlat(state) {
  var out = {};
  function each(obj, pre) { Object.keys(obj || {}).forEach(function (k) { out[pre + k] = obj[k]; }); }
  each(state.learned, 'l:');   // 覚えた
  each(state.deleted, 'x:');   // 消した単語
  each(state.edits, 'e:');     // 直した単語
  each(state.reading, 'r:');   // 長文の結果
  each(state.marks, 'm:');     // しおり
  each(state.grammar, 'g:');   // 文法の正誤
  (state.custom || []).forEach(function (c) { out['c:' + c.id] = c; });   // 足した単語
  return out;
}

// 前の中身（prev）と比べて、変わった項目に時刻を付ける。変えた項目があれば true。
function syncStamp(state, prev, now) {
  var cur = syncFlat(state), at = state.at || (state.at = {}), changed = false;
  Object.keys(cur).forEach(function (k) {
    if (JSON.stringify(cur[k]) !== JSON.stringify(prev[k])) { at[k] = now; changed = true; }
  });
  Object.keys(prev).forEach(function (k) {
    if (!(k in cur)) { at[k] = now; changed = true; }
  });
  return changed;
}

// 記録 → 送る表。
function syncItems(state) {
  var cur = syncFlat(state), at = state.at || {}, out = {};
  Object.keys(cur).forEach(function (k) { out[k] = [at[k] || 0, cur[k]]; });
  Object.keys(at).forEach(function (k) { if (!(k in cur)) out[k] = [at[k], null]; });
  return out;
}

// 2つの表を合わせる。項目ごとに新しいほう。同じ時刻なら中身のあるほう、どちらもあれば keep を残す。
function syncMerge(other, keep) {
  var out = {};
  Object.keys(keep).forEach(function (k) { out[k] = keep[k]; });
  Object.keys(other).forEach(function (k) {
    var a = other[k], b = out[k];
    if (!b || a[0] > b[0] || (a[0] === b[0] && b[1] === null && a[1] !== null)) out[k] = a;
  });
  return out;
}

// 表 → 記録。
function syncState(items) {
  var s = {learned: {}, custom: [], edits: {}, deleted: {}, reading: {}, marks: {}, grammar: {}, at: {}};
  var where = {l: 'learned', x: 'deleted', e: 'edits', r: 'reading', m: 'marks', g: 'grammar'};
  Object.keys(items).sort().forEach(function (k) {
    var t = items[k][0], v = items[k][1], kind = k.charAt(0), name = k.slice(2);
    if (t) s.at[k] = t;
    if (v === null || v === undefined) return;
    if (kind === 'c') s.custom.push(v);
    else if (where[kind]) s[where[kind]][name] = v;
  });
  return s;
}

// 受け取った表が正しい形かを確かめて、きれいな表にして返す。おかしければ null。未来の時刻は now に丸める。
function syncClean(items, now) {
  if (!items || typeof items !== 'object' || Array.isArray(items)) return null;
  var out = {}, keys = Object.keys(items);
  if (keys.length > 50000) return null;
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i], it = items[k];
    if (!/^[lxermgc]:./.test(k) || k.length > 300) return null;
    if (!Array.isArray(it) || it.length !== 2 || typeof it[0] !== 'number' || !(it[0] >= 0)) return null;
    out[k] = [Math.min(Math.floor(it[0]), now), it[1] === undefined ? null : it[1]];
  }
  return out;
}

if (typeof module !== 'undefined') module.exports = {syncFlat: syncFlat, syncStamp: syncStamp, syncItems: syncItems, syncMerge: syncMerge, syncState: syncState, syncClean: syncClean};
