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
  // 話者不明・長い間は会話をつなげない。注記は表示には残す。
  function exchanges(db) {
    const deck=[];
    for(const [no,v] of Object.entries(db?.videos||{})){
      const turns=[];
      v.lines.forEach(([s,who,u],i)=>{
        if(who==='注記')return;
        const last=turns.at(-1);
        if(last && last.who===who && s-last.end<=10){
          last.end=s; last.text+=u; last.to=i+1;
        }else turns.push({who,s,end:s,text:u,i,to:i+1});
      });
      let previous;
      turns.forEach((t,j)=>{
        const p=turns[j-1], r=turns[j+1];
        if(t.who!=='男性'||!p?.who.startsWith('相手')||t.s-p.end>12||!t.text.replace(/[笑wWｗ!?！？…・。\s]/g,''))return;
        const reaction=r?.who.startsWith('相手')&&r.s-t.end<=12?r:null;
        const kind=/[?？]/.test(p.text)?'質問を返す':/笑|ｗ|w/.test(p.text)?'笑いのあとをつなぐ':p.text.length<=8?'短い反応を拾う':'その他';
        const moments=(v.moments||[]).filter(m=>m[0]<=t.s && m[1]>=t.s);
        const x={no,v,i:t.i,s:t.s,key:v.id+'-'+t.i,kind,moments,p,t,reaction,to:reaction?.to??t.to};
        if(previous?.reaction===p)previous.next=x;
        previous=x;deck.push(x);
      });
    }
    return deck;
  }

  // 相手の発言を対象に、話題が共通する場面だけを候補にする。
  const topics=['荷物','どうしよ','そうなんだ','おいし|美味し','忙し|バタバタ','なんで私|なんで声|なんで話し','上手|うまい|得意','お兄さん|お姉さん','下手','何系','何人目|何回目|三回目','練習','何話|何を話|何喋','雨降|傘','暑い|暑く','早くない|早すぎ|急すぎ','初めて|初対面|初回','すっぴん','人見知り','写真撮|カメラ','買った|買い物','試験|テスト','お腹す|腹減','朝早|朝から|一限','連れ出|連れて','二次会|二軒目','話しかけ|話し掛け','楽しかった|楽しい','うちに|家には|家んち','帰り|帰れ','寝て|眠い','寂し|さみし','お疲れ','嘘|うそ','髪型|髪切','何飲|何食','住んで|住み','暇','慣れて|慣れた|手慣れ','ナンパ|なんぱ','仕事|職業|働い|何してる人','キャッチ|勧誘|宗教','声かけ|声をかけ','チャラ|ちゃら','怖い|こわい|怖く','急い|時間ない','彼氏','彼女','何歳|いくつ|何才','大学|学生|専門学校','バイト','地元|出身|田舎','一人暮らし|実家','兄弟|姉妹|お姉ちゃん|弟いる','タイプ|好きな人','休み|休日','友達|友だち','待ち合わせ|待ち合せ|もうすぐ来る','予定|用事','終電|電車','帰りた|帰る|帰ろ','ライン|LINE|連絡先','インスタ|SNS','写真|撮影','カラオケ','ラーメン','お茶|カフェ|コーヒー|スタバ','お酒|飲み|飲ん|ビール','お腹|おなか','ご飯|ごはん','寒い|寒く|さむい','甘い|ケーキ|パフェ','映画','料理','趣味','可愛い|かわいい','服装|おしゃれ|ファッション','疲れ','喋る|喋り|しゃべる|しゃべり','緊張','久しぶり','誕生日','美容|ネイル','メイク|化粧','アプリ','デート','犬|猫','ホテル','家に|家行|家来','どこ行|どこに行|どこ向|どこまで','どのくらい|どれくらい','何時','二人で|２人で','おいしい|美味しい','好きな食べ物|何が好き','明日','何してる|何してん','遊び|遊ん','お店|どこの店'].map(s=>new RegExp(s,'i'));
  function related(deck,q){
    const tags=topics.filter(r=>r.test(q.them));
    const focus=['終電','慣れ','彼氏','彼女','ナンパ','カラオケ','ラーメン','バイト','ネイル','一人暮らし','二次会','映画','家には'].find(w=>q.them.includes(w));
    const scored=[];
    for(const x of deck){
      const distance=q.src && x.no==q.src.no && new URL(q.src.url).searchParams.get('v')===x.v.id ? Math.abs(x.p.s-q.src.sec):Infinity;
      const hits=tags.filter(r=>r.test(x.p.text)).length;
      if(!hits || (focus && !x.p.text.includes(focus)))continue;
      scored.push({x,score:(distance<=4?12-distance:0)+hits*5+Number(!!x.next)+Number(!!x.reaction)});
    }
    return scored.sort((a,b)=>b.score-a.score).map(o=>o.x);
  }
  const Core = {exchanges, related, parseLines, excerpt, privateLines, ALL, filterQuestions, pickNext, record, loadStats, summarize};
  if (typeof module !== 'undefined') module.exports = Core; else g.Core = Core;
})(this);
