// 「鍛える」の進み方と記録の計算。画面にも通信にも触らない。
// 状態はいつも新しいものを返し、渡されたものは変えない。
(function (g) {
  const KEY = 'kr.train.state', STEPS = 6, TALK = 7;
  const MARKS = ['届いた', 'あと少し', '外した'];

  const fresh = () => ({current: 1, skills: {}, log: [], notes: [], mine: [], check: [], draft: {}});
  const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
  const whole = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;

  // 項目ごとに確かめ、おかしい項目だけ最初の形に戻す。
  function load(storage) {
    const s = fresh();
    let raw;
    try { raw = JSON.parse(storage.getItem(KEY)); } catch (e) { return s; }
    if (!isObj(raw)) return s;
    if (whole(raw.current, 1, 22)) s.current = raw.current;
    if (isObj(raw.skills)) for (const [no, v] of Object.entries(raw.skills))
      if (isObj(v) && whole(+no, 1, 22) && whole(v.round, 1, 1e6) && whole(v.step, 1, TALK)) s.skills[no] = v;
    const list = (k, ok) => { if (Array.isArray(raw[k])) s[k] = raw[k].filter(ok); };
    list('log', x => isObj(x) && typeof x.id === 'string' && Array.isArray(x.marks) && typeof x.key === 'string');
    list('notes', x => isObj(x) && Array.isArray(x.skills) && typeof x.text === 'string');
    list('mine', x => typeof x === 'string');
    list('check', x => whole(x, 0, 99));
    if (isObj(raw.draft)) for (const [k, v] of Object.entries(raw.draft)) if (isObj(v)) s.draft[k] = v;
    return s;
  }
  function save(storage, state) {
    try { storage.setItem(KEY, JSON.stringify(state)); return true; } catch (e) { return false; }
  }

  const at = (state, no) => state.skills[no] || {round: 1, step: 1};
  const skillOf = (data, no) => data.skills.find(s => s.no === no);

  // 種が同じなら同じ順になる並べ替え。開き直しても問題が入れ替わらないようにする。
  function shuffled(list, seed) {
    const out = list.slice();
    let x = seed * 2654435761 >>> 0 || 1;
    for (let i = out.length - 1; i > 0; i--) {
      x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
      const j = x % (i + 1);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  // 実戦メモの「困った」から、いちばん新しいものの能力を選ぶ。あとで「うまくいった」なら外れる。
  function troubled(state, data) {
    const seen = new Set();
    for (const n of state.notes.slice().sort((a, b) => b.at - a.at)) for (const no of n.skills) {
      if (seen.has(no)) continue;
      seen.add(no);
      const sk = skillOf(data, no);
      if (n.result === '困った' && sk && sk.questions.length) return sk;
    }
    return null;
  }

  function session(state, data, no) {
    const {round, step} = at(state, no), key = `${no}.${round}.${step}`;
    if (step === TALK) return {kind: 'talk', round, step, key, questions: [], done: [], extra: null};
    const sk0 = skillOf(data, no), all = sk0.questions, per = Math.ceil(all.length / STEPS);   // ふつうは3問、短い会話は1本
    const part = i => all.slice(i * per, (i + 1) * per), seed = no * 1000 + round;
    // 長さ別は3問で1つの話なので、二回り目も組のまま順だけ変える
    const base = round === 1 ? part(step - 1) : sk0.mode === 'length' ? part(shuffled([0, 1, 2, 3, 4, 5], seed)[step - 1]) : shuffled(all, seed).slice((step - 1) * per, step * per);
    const done = state.log.filter(l => l.key === key && l.first).map(l => l.id);
    const baseIds = base.map(q => q.id), extraId = done.find(id => !baseIds.includes(id));
    let more = null, extra = null;
    if (extraId) {
      const sk = data.skills.find(s => s.questions.some(q => q.id === extraId));
      if (sk) { more = sk.questions.find(q => q.id === extraId); extra = sk.no; }
    } else {
      const sk = troubled(state, data);
      if (sk) {
        const used = id => state.log.filter(l => l.id === id && l.first).length;
        more = sk.questions.filter(q => !baseIds.includes(q.id) && (!q.length || q.length === '3秒'))   // 長さ別の続きは、1問だけでは出せない
         .reduce((a, b) => (used(b.id) < used(a.id) ? b : a));
        extra = sk.no;
      }
    }
    return {kind: 'questions', round, step, key, questions: more ? [...base, more] : base, done, extra};
  }

  function setDraft(state, id, value) {
    const draft = {...state.draft};
    if (value) draft[id] = value; else delete draft[id];
    return {...state, draft};
  }
  // 書きかけは、書いた回（key）の中だけで使う。前の一回りの残りは出さない。
  const draftOf = (state, id, key) => { const d = state.draft[id]; return d && d.key === key ? d : null; };
  function record(state, {id, no, by, marks, reply, first, key}) {
    const s = setDraft(state, id, null);
    return {...s, log: [...s.log, {id, no, by, marks, reply, first, key, at: Date.now()}]};
  }

  const put = (state, no, v) => ({...state, skills: {...state.skills, [no]: v}});
  function finish(state, no) {
    const v = at(state, no);
    return put(state, no, v.step === TALK ? {...v, round: v.round + 1, step: 1} : {...v, step: v.step + 1});
  }
  const skipTalk = (state, no) => { const s = finish(state, no); return put(s, no, {...at(s, no), talkLeft: true}); };
  // 会話を終えた時。7回目なら次の一回りへ。飛ばしたものを後からしただけなら印を外す。
  function talkDone(state, no) {
    const {talkLeft, ...v} = at(state, no);
    const s = put(state, no, v);
    return v.step === TALK ? finish(s, no) : s;
  }
  function next(state, data) {
    const ready = data.skills.filter(s => s.questions.length).map(s => s.no);
    return ready.find(n => n > state.current) || ready[0];
  }
  function addNote(state, {result, skills, text}, now = Date.now()) {
    return {...state, notes: [{at: now, result, skills, text}, ...state.notes]};
  }

  // 「届いた」の割合。最初の一回りと、それより後の新しい18回分。
  function rate(state, no, by) {
    const logs = state.log.filter(l => l.no === no && l.by === by && l.first);
    const count = ls => ls.reduce((a, l) => ({hit: a.hit + l.marks.filter(m => m === MARKS[0]).length, total: a.total + l.marks.length}), {hit: 0, total: 0});
    const early = l => l.key.startsWith(no + '.1.');
    return {first: count(logs.filter(early)), recent: count(logs.filter(l => !early(l)).slice(-18))};
  }

  // 1問で返す回数と、キーがない時に出す相手の反応。
  const turns = skill => ({react: 2, talk: 3})[skill.mode] || 1;
  const prepared = (q, i) => (q.next ? q.next[i] : q.mood ? q.cold : q.hot);

  const Train = {MARKS, turns, prepared, STEPS, TALK, fresh, load, save, at, session, setDraft, draftOf, record, finish, skipTalk, talkDone, next, addNote, rate};
  if (typeof module !== 'undefined') module.exports = Train; else g.Train = Train;
})(this);
