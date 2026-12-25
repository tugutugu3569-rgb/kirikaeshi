// 「鍛える」の画面。進み方は train.js、AIへの依頼は train-ai.js。
// 記録はこの端末の中だけ。連動（KrSync）には渡さない。
(function (g) {
  const CONFIG = 'kr.train.config', WAIT = 90000, TALK_GOAL = 6, TALK_MAX = 10;
  const storage = (() => { try { return g.localStorage; } catch (e) { return null; } })() ||
    {getItem: () => null, setItem() { throw Error(); }, removeItem() {}};
  let root, state, saved = true, config, screen = 0, stopVoice = null;

  // ---- 部品 ----
  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v != null) n.setAttribute(k, v);
    n.append(...kids.flat().filter(x => x != null && x !== false));
    return n;
  }
  const p = (t, cls) => el('p', {class: cls}, t);
  const h2 = t => el('h2', {}, t);
  const card = (...kids) => el('section', {class: 'card'}, ...kids);
  const row = (...kids) => el('div', {class: 'row'}, ...kids);
  const more = (label, ...kids) => el('details', {}, el('summary', {}, label), ...kids);
  function btn(label, action, cls) {
    const b = el('button', {type: 'button', class: cls}, label);
    b.onclick = action;
    return b;
  }
  const home = () => btn('ホームへ', showHome);

  // 画面を替える。前の画面で待っていた返事は、番号が変わるので捨てられる。
  function show(...kids) {
    screen++;
    hush();
    root.replaceChildren(...[saved ? null : card(p('この端末に記録を保存できません。アプリを閉じると、ここまでの記録は消えます。')), ...kids].filter(Boolean));
    g.scrollTo(0, 0);
    return screen;
  }
  function hush() { if (stopVoice) { const s = stopVoice; stopVoice = null; s(); } }
  function update(s) { state = s; saved = Train.save(storage, s); }

  function loadConfig() {
    let c = null;
    try { c = JSON.parse(storage.getItem(CONFIG)); } catch (e) { /* 壊れていたら空から */ }
    return {apiKey: c && typeof c.apiKey === 'string' ? c.apiKey : '', model: c && AI.MODELS.some(m => m.id === c.model) ? c.model : TrainAI.DEFAULT_MODEL};
  }
  const skill = no => TRAIN.skills.find(s => s.no === no);
  const title = s => `${s.no} ${s.name}`;
  const call = req => AI.send((url, init) => fetch(url, {...init, signal: AbortSignal.timeout(WAIT)}), req);
  const ask = async (req, parse) => {
    try { const r = await call(req); return parse(r.error ? 0 : r.status, r.error || r.json); }
    catch (e) { return {ok: false, error: 'AIの返事が読めませんでした。もう一度送ってください'}; }
  };

  // 書く欄。使える端末では「話す」も付ける。端末の外へ出さない欄（メモ・自分の話）には付けない。
  function field(label, value, onInput, {rows = 2, voice = true, max = 400} = {}) {
    const id = 'f' + Math.random().toString(36).slice(2);
    const area = el('textarea', {id, rows, maxlength: max});
    area.value = value || '';
    let live = null;   // いま聞いている回。手で直したら、その回の続きは入れない
    area.oninput = () => { if (live) { live = null; hush(); } onInput(area.value); };
    const box = el('div', {class: 'field'}, el('label', {for: id}, label), area);
    if (voice && Voice.mode() === 'speech') {
      const mic = btn('話す', () => {
        if (stopVoice) return hush();
        const before = area.value, me = live = {};
        const put = t => { if (live === me && area.isConnected) { area.value = before + t; onInput(area.value); } };
        let over = false;
        const end = () => { over = true; stopVoice = null; mic.textContent = '話す'; mic.setAttribute('aria-pressed', 'false'); };
        mic.textContent = '止める'; mic.setAttribute('aria-pressed', 'true');
        const stop = Voice.listen({onInterim: put, onText: end, onFail: () => {
          end();
          if (!box.querySelector('.quiet')) mic.after(p('聞き取れませんでした。キーボードのマイクも使えます。', 'quiet'));
        }});
        if (!over) stopVoice = stop;
      });
      box.append(mic);
    }
    return {box, area};
  }
  const turn = (who, text) => el('div', {class: 'turn'}, el('small', {}, who), el('span', {}, text));

  // ---- 入口 ----
  function showHome() {
    const no = state.current, s = skill(no), se = Train.session(state, TRAIN, no), left = se.questions.length - se.done.length;
    const talk = se.kind === 'talk';
    show(card(
      p(`今の能力　${s.group}${se.round > 1 ? `　${se.round}回り目` : ''}`, 'quiet'),
      h2(title(s)),
      p(talk ? '仕上げの会話' : `${se.step}回目／${Train.STEPS}　${se.done.length ? `あと${Math.max(0, left)}問` : s.mode === 'talk' ? '3往復の会話1本' : `${se.questions.length}問`}${se.extra ? '（おかわり1問つき）' : ''}`),
      row(btn(talk ? '仕上げの会話へ' : se.done.length ? '続きから' : s.mode === 'talk' ? '今日の短い会話を始める' : `今日の${se.questions.length}問を始める`, () => (talk ? showTalk(no) : start(no)), 'primary')),
      row(btn('この能力の説明', () => showIntro(no)), Train.at(state, no).talkLeft && !talk ? btn('飛ばした会話をする', () => showTalk(no)) : null)),
    row(btn('能力の一覧', showList), btn('会う前のチェック表', showCheck), btn('実戦メモ', showNotes), btn('自分の話', showMine), btn('AIの設定', () => showSettings())),
    p(config.apiKey ? '採点はAIがします。' : 'いまは自分で採点します。「AIの設定」にキーを貼ると、AIが採点します。', 'quiet'));
  }
  function start(no) {
    const se = Train.session(state, TRAIN, no);
    if (se.kind === 'questions' && se.round === 1 && se.step === 1 && !se.done.length) showIntro(no, true);
    else play(no);
  }
  function showIntro(no, first) {
    const s = skill(no);
    show(card(p(s.group, 'quiet'), h2(title(s)), p(s.about),
      turn('相手', s.lead), turn('悪い', s.bad), el('div', {class: 'answer'}, turn('良い', s.good)),
      h2('見る点'), el('ul', {}, s.points.map(x => el('li', {}, x))),
      row(btn(first || state.current === no ? '練習へ' : 'この能力を鍛える', () => {
        update({...state, current: no});
        if (Train.session(state, TRAIN, no).kind === 'talk') showTalk(no); else play(no);
      }, 'primary'), home())));
  }

  // ---- 問題 ----
  function play(no) {
    const se = Train.session(state, TRAIN, no);
    if (se.kind === 'talk') return showTalk(no);
    const q = se.questions.find(x => !se.done.includes(x.id));
    if (!q) return finishSession(no, se);
    const extra = se.extra && q === se.questions[se.questions.length - 1];
    const ctx = {no, se, q, s: skill(extra ? se.extra : no), extra, first: true, place: `${se.questions.indexOf(q) + 1}／${se.questions.length}`};
    const kept = Train.draftOf(state, q.id, se.key);
    if (kept && kept.remix) return showQuestion({...ctx, q: {...q, ...kept.remix, remixed: true}});
    if (!kept && se.round > 1 && !extra && config.apiKey && ctx.s.mode !== 'length') return remix(ctx);
    showQuestion(ctx);
  }
  async function remix(ctx) {
    const mine = show(card(p('場面と相手を変えて、問題を作り直しています…', 'quiet'), row(btn('元の問題でやる', () => { update(Train.setDraft(state, ctx.q.id, {key: ctx.se.key, notice: '', reply: ''})); showQuestion(ctx); }), home())));
    const r = await ask(TrainAI.remixRequest(config, ctx.s, ctx.q), TrainAI.parseRemix);
    if (mine !== screen) return;
    if (!r.ok) return showQuestion({...ctx, note: '作り直せなかったので、元の問題を出しています。' + r.error});
    const {ok, ...fresh} = r;
    update(Train.setDraft(state, ctx.q.id, {key: ctx.se.key, notice: '', reply: '', remix: fresh}));
    showQuestion({...ctx, q: {...ctx.q, ...fresh, remixed: true}});
  }
  function scene(ctx) {
    return [p(`${title(ctx.s)}　${ctx.place}${ctx.extra ? '　おかわり' : ''}`, 'quiet'), p(ctx.q.scene, 'quiet'),
      ctx.q.flow ? p(ctx.q.flow) : null, el('div', {class: 'them'}, `「${ctx.q.them}」`)];
  }
  // 自分の返しと相手の反応を、順に並べる。
  const said = (past, reply) => [...past.flatMap(x => [turn('自分', x.reply), turn('相手', x.them)]), reply ? turn('自分', reply) : null].filter(Boolean);
  const LENGTH = {'3秒': ['3秒で話すと？（20字くらい。続きは言わずに止める）', 2], '30秒': ['同じ話を30秒で話すと？（150字くらい）', 6], '1分': ['同じ話を1分で話すと？（300字くらい）', 10]};
  function showQuestion(ctx) {
    const {q, s} = ctx, d = {notice: '', reply: '', past: [], ...Train.draftOf(state, q.id, ctx.se.key), key: ctx.se.key};
    const keep = () => update(Train.setDraft(state, q.id, d));
    const status = el('div', {role: 'status'});
    const last = d.past.length >= Train.turns(s) - 1, len = LENGTH[q.length];
    const notice = s.two ? field('① どこが引っかかった？', d.notice, v => { d.notice = v; keep(); }) : null;
    const reply = field(s.two ? '② それを一言で返すと？' : len ? len[0] : d.past.length ? 'もう一言返すと？' : '一言で返すと？', d.reply, v => { d.reply = v; keep(); }, len ? {rows: len[1], max: 800} : {});
    // 相手の反応を受け取って、次の返しへ進む。
    const step = (text, r) => { d.past = [...d.past, {reply: text, them: r.them, signal: r.signal}]; d.reply = ''; keep(); showQuestion({...ctx, note: null}); };
    const label = !last ? '相手の反応を見る' : config.apiKey ? '採点する' : '答え合わせ';
    let busy = false;
    const go = btn(label, async () => {
      if (busy) return;
      const text = d.reply.trim();
      if (!text) { status.replaceChildren(p('返しを書いてから押してください。')); reply.area.focus(); return; }
      hush();
      if (!config.apiKey) return last ? showSelf(ctx, d) : step(text, Train.prepared(q, d.past.length));
      busy = go.disabled = true;
      go.textContent = last ? '採点中…' : '反応を待っています…';
      status.replaceChildren();
      const mine = screen;
      const r = last ? await ask(TrainAI.gradeRequest(config, s, q.remixed ? {...q, examples: []} : q, {notice: d.notice, reply: text, past: d.past}), (a, b) => TrainAI.parseGrade(a, b, s))
        : await ask(TrainAI.reactRequest(config, s, q, d.past, text), TrainAI.parseReact);
      if (mine !== screen) return;
      if (r.ok && !last) return step(text, r);
      if (r.ok) { log(ctx, 'ai', r.marks.map(m => m.mark), d); return showResult(ctx, d, r); }
      busy = go.disabled = false;
      go.textContent = 'もう一度送る';
      status.replaceChildren(p(r.error), p('書いた文は残っています。', 'quiet'), last ? btn('自分で採点する', () => showSelf(ctx, d)) : q.remixed ? '' : btn('用意した反応で続ける', () => step(d.reply.trim() || text, Train.prepared(q, d.past.length))));
    }, 'primary');
    show(ctx.note ? p(ctx.note, 'quiet') : null, card(...scene(ctx), ...said(d.past), notice && notice.box, reply.box, status, row(go, home())),
      [2, 15, 17].includes(s.no) ? more('自分の話を見る', ...(state.mine.length ? state.mine.map(x => p(x)) : [p('まだありません。ホームの「自分の話」に書けます。', 'quiet')])) : null,
      Voice.mode() === 'speech' ? null : p('声で入れたい時は、キーボードのマイクを使えます。', 'quiet'));
  }
  function log(ctx, by, marks, d) {
    const reply = [...d.past.map(x => x.reply), d.reply.trim()].join(' → ');
    update(Train.record(state, {id: ctx.q.id, no: ctx.s.no, by, marks, reply, first: ctx.first, key: ctx.se.key}));
  }
  const markLine = (point, m, why) => el('div', {class: 'mark', 'data-mark': m}, el('b', {}, m), el('div', {}, el('span', {class: 'quiet'}, point), why ? p(why) : null));
  function after(ctx) {
    return row(btn('もう一度返す', () => {
      const {remixed, scene: sc, flow, them, notice} = ctx.q;
      update(Train.setDraft(state, ctx.q.id, {key: ctx.se.key, notice: '', reply: '', ...(remixed ? {remix: {scene: sc, flow, them, notice}} : {})}));
      showQuestion({...ctx, first: false, note: '2回目からは、割合に数えません。'});
    }), btn('次へ', () => { update(Train.setDraft(state, ctx.q.id, null)); play(ctx.no); }, 'primary'));
  }
  const mood = q => (q.mood ? p('相手の事情：' + q.mood + '。良い返しでも、乗れない日はあります。') : null);
  function showResult(ctx, d, r) {
    show(card(...scene(ctx), ...said(d.past, d.reply.trim()), mood(ctx.q), ...r.marks.map((m, i) => markLine(ctx.s.points[i], m.mark, m.why)),
      h2('別の返し'), ...r.better.map(x => el('div', {class: 'answer'}, x)), after(ctx)));
  }
  function showSelf(ctx, d) {
    const {q, s} = ctx, lines = () => said(d.past, d.reply.trim()), marks = s.points.map(() => null);
    const status = el('div', {role: 'status'});
    const groups = s.points.map((pt, i) => {
      const bs = Train.MARKS.map(m => btn(m, () => { marks[i] = m; bs.forEach(b => { const on = b.textContent === m; b.classList.toggle('primary', on); b.setAttribute('aria-pressed', String(on)); }); }));
      bs.forEach(b => b.setAttribute('aria-pressed', 'false'));
      return el('div', {class: 'self', role: 'group', 'aria-label': pt}, p(pt), row(...bs));
    });
    let done = false;
    const ok = btn('記録する', () => {
      if (done) return;
      if (marks.includes(null)) return status.replaceChildren(p('見る点を全部選んでください。'));
      done = true;
      log(ctx, 'self', marks, d);
      show(card(...scene(ctx), ...lines(), mood(q), ...marks.map((m, i) => markLine(s.points[i], m)), after(ctx)));
    }, 'primary');
    const pairs = q.next || (q.hot ? [q.hot, q.cold] : []);
    show(card(...scene(ctx), ...lines(), mood(q), s.two && q.notice ? p('手がかり：' + q.notice) : null,
      h2(q.remixed ? '元の問題の返しの例' : '返しの例'), q.remixed ? p('元の相手の一言：「' + skill(s.no).questions.find(x => x.id === q.id).them + '」', 'quiet') : null,
      ...q.examples.map(x => el('div', {class: 'answer'}, x)),
      p('惜しい返し：' + q.near.text), p(q.near.why, 'quiet'),
      ...(pairs.length ? [h2('続きの例'), ...pairs.flatMap(x => [turn('相手', x.them), el('div', {class: 'answer'}, x.reply)])] : [])),
    card(h2('自分の返しはどうだった？'), ...groups, status, row(ok, btn('書き直す', () => showQuestion(ctx)))));
  }
  const share = r => (r.total ? `${Math.round(r.hit / r.total * 100)}%（${r.hit}／${r.total}）` : 'まだ');
  function finishSession(no, se) {
    const ls = state.log.filter(l => l.key === se.key && l.first), all = ls.flatMap(l => l.marks);
    update(Train.finish(state, no));
    const nx = Train.session(state, TRAIN, no);
    show(card(h2('今日の分は終わり'), p(`「届いた」は ${all.filter(m => m === Train.MARKS[0]).length}／${all.length}`),
      p(nx.kind === 'talk' ? '次は、仕上げの会話です。' : `次は ${nx.step}回目。続きは明日でも大丈夫です。`),
      row(btn('ホームへ', showHome, 'primary'), btn(nx.kind === 'talk' ? '会話もやる' : 'もう1回分やる', () => play(no)))));
  }
  function roundEnd(no, lead) {
    const nx = skill(Train.next({...state, current: no}, TRAIN));
    show(...lead, card(h2(`${skill(no).name}、一回り終わり`), ...rates(no),
      row(btn(`次は「${nx.name}」へ`, () => { update({...state, current: nx.no}); showHome(); }, 'primary'), btn('同じ能力をもう一回り', showHome))));
  }

  // ---- 会話 ----
  function showTalk(no, error) {
    const s = skill(no), key = 'talk-' + no, d = state.draft[key];
    const last = Train.session(state, TRAIN, no).kind === 'talk';
    const skip = last ? btn('飛ばして次へ', () => { update(Train.skipTalk(state, no)); roundEnd(no, []); }) : null;
    if (!config.apiKey) return show(card(h2('仕上げの会話'), p('AIの相手と6〜10往復話します。キーがないと使えません。飛ばして、あとから戻れます。'),
      row(btn('キーを設定する', () => showSettings(), 'primary'), skip, home())));
    if (!d || !d.persona || !Array.isArray(d.history)) return show(card(h2('仕上げの会話'), p(`${s.name}を使いながら、相手と6〜10往復話します。使える手がかりが1つ、相手に隠れています。`), error ? p(error) : null,
      row(btn('始める', () => { update(Train.setDraft(state, key, {persona: TrainAI.talkPersona(s), history: [], input: ''})); showTalk(no); }, 'primary'), skip, home())));

    const n = d.history.filter(h => h.who === 'me').length, over = d.ended || n >= TALK_MAX;
    const keep = v => update(Train.setDraft(state, key, {...state.draft[key], ...v}));
    const status = el('div', {role: 'status'}, error ? p(error) : null);
    const lines = el('div', {class: 'talk'}, d.history.map(h => turn(h.who === 'me' ? '自分' : d.persona.name, h.text)));
    let busy = false;
    const wait = (b, label) => { busy = b.disabled = true; b.textContent = label; status.replaceChildren(); };
    async function say(text, b) {
      wait(b, '返事を待っています…');
      const mine = screen, before = text ? [...d.history, {who: 'me', text}] : d.history;
      const r = await ask(TrainAI.talkRequest(config, d.persona, s, before), AI.parseReply);
      if (mine !== screen) return;
      if (!r.ok) return showTalk(no, r.error + (text ? '（書いた文は残っています）' : ''));
      keep({history: [...before, {who: 'them', text: r.line}], input: '', ended: r.outcome !== 'continue'});
      showTalk(no);
    }
    async function review(b) {
      wait(b, '振り返っています…');
      const mine = screen, r = await ask(TrainAI.reviewRequest(config, d.persona, s, d.history), TrainAI.parseTalkReview);
      if (mine !== screen) return;
      if (!r.ok) return showTalk(no, r.error);
      close([card(h2('会話の振り返り'), p('隠れていた手がかり：' + d.persona.clue), h2('使えた所'), p(r.used), h2('逃した所'), p(r.missed), h2('相手の合図'), p(r.signals), more('会話を読み返す', lines))]);
    }
    function close(lead) {
      update(Train.setDraft(Train.talkDone(state, no), key, null));
      if (last) roundEnd(no, lead); else show(...lead, row(home()));
    }
    const head = p(`${title(s)}　${d.persona.scene}　${n}往復`, 'quiet');
    if (!d.history.length) {
      const b = btn('相手の一言を待つ', () => { if (!busy) say('', b); }, 'primary');
      show(card(head, p(`相手：${d.persona.name}（${d.persona.age}歳・${d.persona.job}）`), status, row(b, home())));
      if (!error) say('', b);
      return;
    }
    const end = btn(over ? '振り返りを見る' : '終える', () => { if (!busy) review(end); }, over || n >= TALK_GOAL ? 'primary' : '');
    if (over) return show(card(head, lines, p('会話はここまで。', 'quiet'), status, row(end, btn('振り返りなしで終える', () => { if (!busy) close([card(p('隠れていた手がかり：' + d.persona.clue))]); }), home())));
    const f = field('一言で返すと？', d.input, v => keep({input: v}));
    const send = btn('送る', () => {
      const t = f.area.value.trim();
      if (busy) return;
      if (!t) return status.replaceChildren(p('返しを書いてから押してください。'));
      hush();
      say(t, send);
    }, n >= TALK_GOAL ? '' : 'primary');
    show(card(head, lines, f.box, status, row(send, n ? end : null, home())));
    lines.lastChild.scrollIntoView({block: 'nearest'});
  }

  // ---- 一覧・チェック表・メモ・自分の話・設定 ----
  const rates = no => [['ai', 'AIの採点'], ['self', '自分の採点']].map(([by, label]) => [label, Train.rate(state, no, by)])
    .filter(([, r]) => r.first.total || r.recent.total).map(([label, r]) => p(`${label}：最初の一回り ${share(r.first)}　その後 ${share(r.recent)}`, 'quiet'));
  function showList() {
    let group = '';
    show(row(home()), p('割合は「届いた」が付いた数。数えるのは最初の返しだけです。', 'quiet'), ...TRAIN.skills.flatMap(s => {
      const head = s.group !== group ? h2(group = s.group) : null, v = Train.at(state, s.no);
      const b = btn('', () => showIntro(s.no), 'list-item');
      if (!s.questions.length) { b.disabled = true; b.append(el('span', {}, title(s)), el('span', {class: 'quiet'}, '準備中')); }
      else b.append(el('span', {}, title(s) + (state.current === s.no ? '　← いま' : '')), el('span', {class: 'quiet'}, `${v.round}回り目・${v.step === Train.TALK ? '仕上げの会話' : v.step + '回目'}`), ...rates(s.no));
      return [head, b].filter(Boolean);
    }));
  }
  function showCheck() {
    show(card(h2('会う前のチェック表'), ...TRAIN.checklist.map((t, i) => {
      const c = el('input', {type: 'checkbox'});
      c.checked = state.check.includes(i);
      c.onchange = () => update({...state, check: c.checked ? [...state.check, i] : state.check.filter(x => x !== i)});
      return el('label', {class: 'check'}, c, el('span', {}, t));
    }), row(btn('全部消す', () => { update({...state, check: []}); showCheck(); }), home())));
  }
  function showNotes() {
    const status = el('div', {role: 'status'});
    let result = '困った';
    const rs = ['困った', 'うまくいった'].map(r => btn(r, () => { result = r; paint(); }));
    const paint = () => rs.forEach(b => { const on = b.textContent === result; b.classList.toggle('primary', on); b.setAttribute('aria-pressed', String(on)); });
    paint();
    const pick = (label, none) => el('select', {'aria-label': label}, el('option', {value: ''}, none), TRAIN.skills.map(s => el('option', {value: s.no}, title(s) + (s.questions.length ? '' : '（準備中）'))));
    const a = pick('関係する能力', '能力を選ぶ'), b = pick('関係する能力（2つ目）', '2つ目（なくてもよい）');
    const d = state.draft.note || {}, f = field('どんな場面だった？（名前や連絡先は書かない）', d.text, v => update(Train.setDraft(state, 'note', v ? {text: v} : null)), {rows: 3, voice: false});
    show(card(h2('実戦メモ'), p('「困った」に選んだ能力は、次の練習に1問足されます。この端末の中だけに残り、AIにも送りません。', 'quiet'), row(...rs), el('div', {class: 'controls'}, a, b), f.box, status,
      row(btn('残す', () => {
        const nos = [...new Set([a.value, b.value].filter(Boolean).map(Number))], text = f.area.value.trim();
        if (!nos.length || !text) return status.replaceChildren(p('能力と、場面の一言を入れてください。'));
        update(Train.setDraft(Train.addNote(state, {result, skills: nos, text}), 'note', null));
        showNotes();
      }, 'primary'), home())),
    ...state.notes.map(n => card(p(`${new Date(n.at).toLocaleDateString('ja-JP')}　${n.result}　${n.skills.map(x => skill(x) && skill(x).name).filter(Boolean).join('・')}`, 'quiet'), p(n.text),
      btn('このメモを消す', () => { if (g.confirm('このメモを消しますか？ 元には戻せません。')) { update({...state, notes: state.notes.filter(x => x !== n)}); showNotes(); } }))));
  }
  function showMine() {
    const f = field('1行に1つ。好きな事、失敗、変わった経験など', state.mine.join('\n'), v => update({...state, mine: v.split('\n').map(x => x.trim()).filter(Boolean)}), {rows: 10, voice: false});
    f.area.removeAttribute('maxlength');
    show(card(h2('自分の話'), p('返す時の材料にする、本当の話のメモ。書くとすぐ残ります。この端末の中だけで、AIには送りません。', 'quiet'), f.box, row(home())));
  }
  function showSettings(message) {
    const key = el('input', {type: 'password', id: 'train-key', autocomplete: 'off', placeholder: config.apiKey ? '保存済み（変える時だけ貼る）' : 'sk-ant-…'});
    const model = el('select', {id: 'train-model'}, AI.MODELS.map(m => el('option', {value: m.id}, m.label + (m.id === TrainAI.DEFAULT_MODEL ? '（おすすめ）' : ''))));
    model.value = config.model;
    show(card(h2('AIの設定'), p('自分の Anthropic の API キーを貼ると、AIが採点と会話の相手をします。使った分だけ、自分の API の残高から引かれます。'),
      el('label', {for: 'train-key'}, 'API キー'), key, el('label', {for: 'train-model'}, 'モデル'), model,
      p('キーはこの端末の中だけに置き、Anthropic 以外には送りません。送るのは、問題・自分の返し・見る点と、会話の文です。', 'quiet'),
      Voice.mode() === 'speech' ? p('「話す」はブラウザの音声認識を使います。声はブラウザの会社（Google や Apple）で文字になることがあります。', 'quiet') : null,
      el('div', {role: 'status'}, message ? p(message) : null),
      row(btn('保存する', () => {
        if (!/^[\x21-\x7e]*$/.test(key.value.trim())) return showSettings('キーに全角の文字や空白が混ざっています。コピーし直してください。');
        const next = {apiKey: key.value.trim() || config.apiKey, model: model.value};
        try { storage.setItem(CONFIG, JSON.stringify(next)); } catch (e) { config = next; return showSettings('保存できませんでした。閉じるまでの間だけ使えます。'); }
        config = next;
        showSettings('保存しました。');
      }, 'primary'), config.apiKey ? btn('キーを消す', () => {
        config = {...config, apiKey: ''};
        try { storage.setItem(CONFIG, JSON.stringify(config)); } catch (e) { return showSettings('この端末から消せませんでした。'); }
        showSettings('キーを消しました。');
      }) : null, home())));
  }

  const TrainView = {
    open(content) {
      root = content;
      if (saved || !state) state = Train.load(storage);
      if (!skill(state.current).questions.length) state = {...state, current: 1};
      config = config || loadConfig();
      content.classList.add('train');
      showHome();
    },
    // ほかのタブへ移った時。待っている返事を捨てて、声を止める。
    close() { screen++; hush(); if (root) root.classList.remove('train'); },
  };
  // 同じアプリを2つ開いた時、もう片方の記録を古いもので上書きしない。
  g.addEventListener('storage', e => { if (e.key === 'kr.train.state' && state) state = Train.load(storage); });
  g.TrainView = TrainView;
})(this);
