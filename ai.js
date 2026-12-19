// オンラインの時の相手役（Claude）。依頼を組み立て、返事を読む。画面に依存しない。
// APIキーは api.anthropic.com にだけ送る。
(function (g) {
  const V = typeof module !== 'undefined' ? require('./vocab.js') : g.VOCAB;
  const URL_ = 'https://api.anthropic.com/v1/messages';
  const FALLBACK_MODELS = ['claude-sonnet-5-5', 'claude-opus-5-5'];
  const MODELS = [
    {id: 'claude-haiku-5-5', label: 'Haiku 5.5（安い・既定）'},
    {id: 'claude-sonnet-5-5', label: 'Sonnet 5.5'},
    {id: 'claude-opus-5-5', label: 'Opus 5.5（自然・高い）'},
  ];

  const NAMES = ['さき', 'みゆ', 'あかり', 'ゆい', 'なな', 'りこ', 'ひな', 'まい'];
  const JOBS = ['大学2年生', '大学3年生', '大学4年生', '専門学校生', '社会人1年目（事務）', '社会人2年目（アパレル）', '社会人3年目（看護師）', '社会人1年目（営業）'];
  const TODAY = ['友達と買い物の帰り', 'バイト終わり', '仕事終わりで少し疲れている', '友達の誕生日会の帰り', '一人でカフェに行こうとしていた', '明日は休み', '明日は朝から授業'];
  const MOOD = ['機嫌がよい', '少し警戒している', '退屈している', '人見知り気味', 'ノリがよい'];

  function makePersona({scene, stage}, rand = Math.random) {
    const at = a => a[Math.floor(rand() * a.length) % a.length];
    return {name: at(NAMES), age: 19 + Math.floor(rand() * 7) % 7, job: at(JOBS), today: at(TODAY), mood: at(MOOD), openness: Math.round(rand() * 100) / 100, scene, stage};
  }

  function system(p, {scene, stage}) {
    return [
      `あなたは会話練習の相手役「${p.name}」（${p.age}歳・${p.job}）を演じる。相手は大学生の男性で、異性と距離を縮める会話を練習している。`,
      `場面：${scene}。会話の段階：${stage}。今日の${p.name}：${p.today}。気分：${p.mood}。`,
      `乗りやすさは0〜1で${p.openness}。高いほど誘いに乗りやすいが、相手の返しが雑・自分勝手・唐突なら、いつでも断ってよい。`,
      '話し方は標準語の自然な話し言葉。1回の発言は短く（だいたい40字以内）、実際の会話のように返す。',
      '決まり：',
      '- 一度断ったら、押しても断りは覆らない。しつこくされたら冷める。',
      '- お酒や嘘で判断を鈍らせようとする誘いには乗らない。',
      '- 性的な描写をしない。誘いに乗るか断るかが決まったら、そこで会話を終える。',
      '- 誘い（店・次の場所・ホテルか家）に乗ったら outcome を accepted、断って会話が終わるなら refused、続くなら continue にする。',
      '- signal には、いまの気持ちが相手に乗っているかを「乗っている」「普通」「乗っていない」から1つ入れる。',
      '- 最初のメッセージが「会話を始めて」なら、その場面で' + p.name + 'が最初に言いそうな一言から始める。',
    ].join('\n');
  }

  const TURN_SCHEMA = {
    type: 'object', additionalProperties: false, required: ['line', 'outcome', 'signal'],
    properties: {
      line: {type: 'string'},
      outcome: {type: 'string', enum: ['continue', 'accepted', 'refused']},
      signal: {type: 'string', enum: V.SIGNALS},
    },
  };
  const REVIEW_SCHEMA = {
    type: 'object', additionalProperties: false, required: ['closer', 'signals', 'alternatives'],
    properties: {closer: {type: 'string'}, signals: {type: 'string'}, alternatives: {type: 'array', items: {type: 'string'}}},
  };

  function request({apiKey, model}, sys, messages, schema, maxTokens) {
    const headers = {
      'x-api-key': apiKey,
      'anthropic-version': '2026-10-21',
      'anthropic-dangerous-direct-browser-access': 'true',
      'content-type': 'application/json',
    };
    const body = {model, max_tokens: maxTokens, system: sys, messages, output_config: {effort: 'low', format: {type: 'json_schema', schema}}};
    if (FALLBACK_MODELS.includes(model)) { headers['anthropic-beta'] = 'server-side-fallback-2026-07-01'; body.fallbacks = 'default'; }
    return {url: URL_, init: {method: 'POST', headers, body: JSON.stringify(body)}};
  }

  function toMessages(history) {
    const msgs = [{role: 'user', content: '会話を始めて'}];
    for (const h of history) msgs.push({role: h.who === 'me' ? 'user' : 'assistant', content: h.text});
    // 連続した同じ役は1つにまとめる（API は交互を求める）。
    const out = [];
    for (const m of msgs) {
      if (out.length && out[out.length - 1].role === m.role) out[out.length - 1].content += '\n' + m.content;
      else out.push({...m});
    }
    if (out[out.length - 1].role !== 'user') out.push({role: 'user', content: '（黙ってこちらを見ている）'});
    return out;
  }

  function buildTurnRequest(settings, persona, place, history) {
    return request(settings, system(persona, place), toMessages(history), TURN_SCHEMA, 1024);
  }

  function buildReviewRequest(settings, persona, history) {
    const log = history.map(h => (h.who === 'me' ? '自分' : persona.name) + '：' + h.text).join('\n');
    const sys = 'あなたは会話のコーチ。大学生の男性が、異性と距離を縮める会話を練習した。押しの強さではなく、相手の合図を読んで自然に距離を縮めることを評価する。断られた後に押し続けていたら、それを指摘して、感じよく引いて次につなぐ返しを示す。標準語で、短く具体的に書く。';
    const user = `次の会話を振り返って。closer にはどこで距離が縮んだか（なければ、なぜ縮まなかったか）、signals には相手の合図（乗っている／乗っていない）を読めていたか、alternatives には別の返し方の例を2〜3個。\n\n${log}`;
    return request(settings, sys, [{role: 'user', content: user}], REVIEW_SCHEMA, 2048);
  }

  function textOf(json) {
    const b = (json && json.content || []).find(c => c.type === 'text');
    return b ? b.text : null;
  }

  function parseJSON(status, json) {
    if (status !== 200) return {ok: false, error: describeError(status, json)};
    if (!json || json.stop_reason === 'refusal') return {ok: false, error: 'AIが返事を作れませんでした。言い方を変えてもう一度送るか、終えてください'};
    try { return {ok: true, data: JSON.parse(textOf(json))}; } catch (e) { return {ok: false, error: 'AIの返事が読めませんでした。もう一度送ってください'}; }
  }

  function parseReply(status, json) {
    const r = parseJSON(status, json);
    if (!r.ok) return r;
    const d = r.data;
    if (typeof d.line !== 'string' || !['continue', 'accepted', 'refused'].includes(d.outcome) || !V.SIGNALS.includes(d.signal)) return {ok: false, error: 'AIの返事が読めませんでした。もう一度送ってください'};
    return {ok: true, line: d.line, outcome: d.outcome, signal: d.signal};
  }

  function parseReview(status, json) {
    const r = parseJSON(status, json);
    if (!r.ok) return r;
    const d = r.data;
    if (typeof d.closer !== 'string' || typeof d.signals !== 'string' || !Array.isArray(d.alternatives)) return {ok: false, error: '振り返りが読めませんでした'};
    return {ok: true, closer: d.closer, signals: d.signals, alternatives: d.alternatives.map(String)};
  }

  function describeError(status, x) {
    if (x instanceof Error || !status) return '通信できません。台本の練習に切り替えられます';
    const msg = (x && x.error && x.error.message) || '';
    if (status === 401 || status === 403) return 'APIキーが違うか、使えなくなっています。設定で確かめてください';
    if (/credit balance/i.test(msg)) return '残高が足りません。Claude Console で残高を確かめてください';
    if (status === 429) return '回数の上限です。少し待ってください';
    if (status === 529 || status >= 500) return 'AIが混み合っています。少し待ってもう一度送ってください';
    return 'AIに送れませんでした（' + status + '）' + (msg ? '：' + msg : '');
  }

  async function send(fetchFn, req) {
    let res;
    try { res = await fetchFn(req.url, req.init); } catch (e) { return {error: e}; }
    let json = null;
    try { json = await res.json(); } catch (e) { json = null; }
    return {status: res.status, json};
  }

  const AI = {MODELS, makePersona, buildTurnRequest, buildReviewRequest, parseReply, parseReview, describeError, send};
  if (typeof module !== 'undefined') module.exports = AI; else g.AI = AI;
})(this);
