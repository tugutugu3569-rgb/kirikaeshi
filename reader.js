// せりふの本文は既存のIndexedDBから読み込む。
(() => {
  const $ = id => document.getElementById(id);
  const content = $('content'), dock = $('dock');
  function node(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
    el.append(...children.flat().filter(v => v != null));
    return el;
  }
  function button(label, action, cls = '') {
    const el = node('button', {class:cls, type:'button'}, label);
    el.onclick = action;
    return el;
  }
  const p = (s, cls = '') => node('p', {class:cls}, s);
  const row = (...children) => node('div', {class:'row'}, children);
  const card = (...children) => node('section', {class:'card'}, children);
  const details = (label, ...children) => node('details', {}, node('summary', {}, label), children);
  function read(key) {
    try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 端末保存が利用できない場合は現在の画面だけで保持 */ }
    window.KrSync?.changed();
  }
  const stars = read('kr.stars'), history = read('kr.input.history'), progress = read('kr.input.position');
  let libraryNote = '';
  let library, entries = [], byKey = new Map(), queue = [], position = 0, active = '', busy = false, unread = false;
  let term = '', category = '', sort = 'おすすめ順', scope = '読みやすい実例', offset = 0, shelfMode = '保存';
  const time = t => Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
  const at = x => '#'+x.no+' ・ '+time(x.s);
  const source = (x,start=x.p.s) => node('a', {href:'https://youtu.be/'+x.v.id+'?t='+Math.floor(start),target:'_blank',rel:'noopener'}, '元動画で聴く ↗');
  const normalize = s => s.normalize('NFKC').toLowerCase().replace(/[\s、。！？!?]/g,'');
  function rebuild() {
    const deck = Core.exchanges(library);
    Study.build(deck);
    const notes = new Map(Dialogue.build(deck,Prosody).map(z=>[z.key,z]));
    entries = deck.map(x => {
      const z = notes.get(x.key);
      const rule = Decisions.rules[z?.rule];
      return {x,z,rule,featured:!!(z?.checked || x.lesson), selected:!!z?.good,
        category:z?.note ? Dialogue.groups[z.note[2]] : (x.lesson?.[2] || rule?.[0] || x.skill),
        query:normalize([x.p.text,x.t.text,x.reaction?.text,x.next?.t.text,x.v.title,x.no,rule?.[0],z?.note ? Dialogue.groups[z.note[2]] : x.skill].join(' '))};
    });
    byKey = new Map(entries.map(e=>[e.x.key,e]));
    queue = [];
    unread = false;
  }
  function page(tab, reset = true) {
    active = tab;
    $('offline').hidden = tab!=='audio';
    content.hidden = tab==='audio';
    dock.hidden = true;
    document.querySelectorAll('[data-tab]').forEach(b=>{
      const on = b.dataset.tab===tab;
      b.classList.toggle('primary',on); b.setAttribute('aria-pressed',String(on));
    });
    if (reset) window.scrollTo(0,0);
    if (tab==='train') return TrainView.open(content);
    window.TrainView?.close();
    if (tab==='audio') return OfflineAudio.open(library,savePackTranscript);
    if (tab==='settings') return settings(library?'':libraryNote);
    if (tab==='notes') return notes();
    if (!entries.length) return content.replaceChildren(card(
      node('h2',{},'本人の掛け合いを読む'),
      p('音声と文字起こしの専用ZIPを選ぶと、両方をまとめて読み込めます。'),
      row(button('ZIPの読み込みへ',()=>page('audio'),'primary'),
        button('せりふJSONだけ読み込む',()=>page('settings')),button('解説から読む',()=>page('notes')))));
    if (tab==='reader') {
      if (!queue.length) {
        queue = ordered(entries.filter(e=>e.selected));
        const savedPosition = byKey.get(progress.key);
        if (!queue.length || (savedPosition && !queue.includes(savedPosition))) queue = ordered(entries);
        if (progress.unread && savedPosition?.selected) {
          queue = [savedPosition,...queue.filter(e=>e.selected&&!history[e.x.key])];
          unread = true;
        }
        position = Math.max(0,queue.findIndex(e=>e.x.key===progress.key));
      }
      showReader();
    } else if (tab==='browse') browse();
    else shelf();
  }
  function ordered(list) {
    return list.slice().sort((a,b)=>Number(b.featured)-Number(a.featured)||Number(b.selected)-Number(a.selected));
  }
  function lines(x, span) {
    const groups = [];
    for (const [,speaker,text] of x.v.lines.slice(span.i,span.to)) {
      const previous = groups.at(-1);
      if (previous?.speaker===speaker) previous.text.push(text);
      else groups.push({speaker,text:[text]});
    }
    return groups.map(({speaker,text})=>node('div',{class:'turn'},
      node('small',{},speaker==='男性'?'本人':speaker),node('span',{},text.join(' '))));
  }
  function nearby(x,boundary,direction,seconds,turns) {
    const rows=x.v.lines, anchor=direction===1?boundary-1:boundary;
    let edge=boundary, last=rows[anchor], speaker=null, count=0;
    for (let i=direction===1?boundary:boundary-1; i>=0&&i<rows.length; i+=direction) {
      const line=rows[i], [t,w,u]=line;
      if (Math.abs(t-last[0])>10 || Math.abs(t-rows[anchor][0])>seconds ||
          w==='不明' || (w==='注記' && /場面転換|場面が変|別の(女性|相手)|カット|中略/.test(u))) break;
      if (w!=='注記' && w!==speaker) {
        if (++count>turns) break;
        speaker=w;
      }
      edge=direction===1?i+1:i;
      last=line;
    }
    return direction===1 ? {i:boundary,to:edge} : {i:edge,to:boundary};
  }
  function remember(x) {
    history[x.key] = Date.now();
    save('kr.input.history',history);
  }
  function toggleStar(x, b) {
    if (stars[x.key]) delete stars[x.key]; else stars[x.key] = 1;
    save('kr.stars',stars);
    updateStar(x,b);
  }
  function updateStar(x,b) {
    b.textContent = stars[x.key] ? '★ 保存済み' : '☆ 保存';
    b.setAttribute('aria-pressed',String(!!stars[x.key]));
  }
  function similar(e) {
    if (!e.z?.note) return [];
    return ordered(entries.filter(s=>s.x.v!==e.x.v && s.z?.note?.[2]===e.z.note[2])).slice(0,4);
  }
  function showReader() {
    const e = queue[position];
    if (!e) return content.replaceChildren(card(p('表示できる掛け合いがありません。'),button('解説を読む',()=>page('notes'))));
    const {x,z,rule} = e;
    progress.key=x.key; progress.unread=unread; save('kr.input.position',progress); remember(x);
    const mark = button('',()=>toggleStar(x,mark)); updateStar(x,mark);
    const before=nearby(x,x.p.i,-1,24,4);
    const earlier=nearby(x,x.p.i,-1,55,10);
    const after=nearby(x,x.t.to,1,38,6);
    const later=nearby(x,x.t.to,1,75,14);
    const start=x.v.lines[before.i][0];
    const annotation = z?.note?.[6] || z?.extra?.[3] || x.lesson?.[4];
    const comparison = similar(e);
    const view=card(
      node('div',{class:'meta'},node('span',{class:'quiet'},at(x)+'　'+(position+1)+' / '+queue.length+(unread?'　未読から':'')),mark),
      node('div',{class:'flow'},
        earlier.i<before.i ? details('さらに前を読む',...lines(x,{i:earlier.i,to:before.i})):null,
        node('section',{class:'phase','aria-label':'直前の流れ'},node('h2',{},'直前の流れ'),
          ...lines(x,{i:before.i,to:x.i})),
        node('section',{class:'phase answer','aria-label':'本人の切り返し'},node('h2',{},'本人の切り返し'),...lines(x,x.t)),
        node('section',{class:'phase','aria-label':'その後の掛け合い'},node('h2',{},'その後の掛け合い'),
          ...(after.to>after.i ? lines(x,after) : [p('この場面の続きは字幕で確認できません。','quiet')])),
        later.to>after.to ? details('さらに続きを読む',...lines(x,{i:after.to,to:later.to})):null),
      (annotation || rule) ? details('何を拾って返したか',
        annotation ? p(annotation):null,rule?p(rule[0]+'　'+rule[3]):null,p('字幕をもとにした解釈です。','quiet')):null,
      comparison.length?details('同じ問いにどう返したか',...comparison.map((s,i)=>entryButton(s,()=>openQueue([e,...comparison],i+1)))):null,
      row(source(x,start),node('a',{href:'https://youtu.be/'+x.v.id+'?t='+Math.floor(x.s),target:'_blank',rel:'noopener'},'切り返しから聴く ↗')),
      p('保存済みの字幕。誤読や抜けは元動画で確認できます。','quiet'));
    content.replaceChildren(view);
    const previous = button('前へ',()=>move(-1)); previous.disabled = position===0;
    const next = button('次の実例',()=>move(1),'primary'); next.disabled = position>=queue.length-1;
    dock.replaceChildren(row(previous,next,unread?null:button('未読の実例を読む',readUnread,'unread'))); dock.hidden=false;
  }
  function openQueue(items, index=0, unreadOnly=false) {
    queue=items; position=index; unread=unreadOnly; page('reader');
  }
  function readUnread() {
    const remaining=ordered(entries.filter(e=>e.selected&&!history[e.x.key]));
    if (remaining.length) openQueue(remaining,0,true);
    else {
      dock.hidden=true;
      content.replaceChildren(card(node('h2',{},'おすすめを読み終えました'),
        button('すべての実例を探す',()=>{scope='検索対象すべて';offset=0;page('browse')}),
        button('おすすめを読み直す',()=>openQueue(ordered(entries.filter(e=>e.selected))))));
    }
  }
  function move(delta) {
    const next=position+delta;
    if (next<0 || next>=queue.length) return;
    position=next; showReader(); window.scrollTo(0,0);
  }
  function entryButton(e,action) {
    const b=button('',action,'list-item');
    b.append(node('span',{class:'quiet'},at(e.x)+'　'+e.category+(stars[e.x.key]?'　★':'')),
      node('span',{class:history[e.x.key]?'read':''},e.x.p.text.slice(-45)));
    return b;
  }
  function browse() {
    const controls=node('div',{class:'controls'}), results=node('div');
    const search=node('input',{type:'search',placeholder:'相手の言葉・返し・動画番号','aria-label':'せりふを検索'});
    search.value=term;
    const select=(label,values,current,change)=>{
      const e=node('select',{'aria-label':label},values.map(s=>node('option',{value:s},s)));
      e.value=current;e.onchange=()=>{offset=0; change(e.value);draw()};return e;
    };
    const categories=[...new Set(entries.map(e=>e.category).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ja'));
    controls.append(search,select('テーマ',['すべてのテーマ',...categories],category||'すべてのテーマ',v=>category=v==='すべてのテーマ'?'':v),
      select('表示範囲',['読みやすい実例','検索対象すべて','映像照合・厳選','未読'],scope,v=>scope=v),
      select('並べ替え',['おすすめ順','動画順','シャッフル'],sort,v=>sort=v));
    search.oninput=()=>{term=search.value;offset=0;draw()};
    content.replaceChildren(controls,results);draw();
    function draw() {
      const tokens=term.trim().split(/\s+/).map(normalize).filter(Boolean);
      let items=entries.filter(e=>(!category || e.category===category) &&
        (tokens.length || scope!=='読みやすい実例' || e.selected) &&
        (scope!=='映像照合・厳選' || e.featured) && (scope!=='未読' || !history[e.x.key]) &&
        tokens.every(t=>/^#?[0-9]+$/.test(t) ? e.x.no===t.replace(/^#/,'') : e.query.includes(t)));
      if (sort==='おすすめ順') items=ordered(items);
      if (sort==='シャッフル') {
        for (let i=items.length-1;i>0;i--) {const j=Math.floor(Math.random()*(i+1));[items[i],items[j]]=[items[j],items[i]]}
      }
      function slice() {
        const from=offset;
        results.replaceChildren(p(items.length.toLocaleString('ja-JP')+'件'+(items.length?'　'+(from+1)+'–'+Math.min(items.length,from+30):''),'quiet'),
          ...items.slice(from,from+30).map((e,i)=>entryButton(e,()=>openQueue(items,from+i))),
          row(from?button('前の30件',()=>{offset-=30;slice();results.scrollIntoView()}):null,
            from+30<items.length?button('次の30件',()=>{offset+=30;slice();results.scrollIntoView()}):null));
      }
      slice();
    }
  }
  function shelf() {
    const saved=Object.keys(stars).reverse().map(k=>byKey.get(k)).filter(Boolean);
    const recent=Object.keys(history).sort((a,b)=>history[b]-history[a]).map(k=>byKey.get(k)).filter(Boolean);
    const list=shelfMode==='保存'?saved:recent;
    content.replaceChildren(row(...['保存','履歴'].map(m=>button(m,()=>{shelfMode=m;shelf()},shelfMode===m?'primary':''))),
      p(list.length+'件','quiet'),...list.slice(0,100).map((e,i)=>entryButton(e,()=>openQueue(list,i))),
      !list.length?p(shelfMode==='保存'?'実例の「☆ 保存」からここに追加できます。':'開いた実例をここから読み直せます。'):'',
      list.length>100?button('すべてを順に読む',()=>openQueue(list)):'');
  }
  function notes() {
    content.replaceChildren(...Decisions.chapters.map(([title,parts],i)=>card(node('h2',{},'FILE '+(i+1)+'　'+title),
      ...parts.map(([s,why,check])=>details(time(s)+'　'+why,p(check))))));
  }
  async function savePackTranscript(data) {
    const merged={...data.videos};
    for (const [number,video] of Object.entries(library?.videos||{})) {
      if (merged[number] && merged[number].id!==video.id) {
        throw new Error('取り込み済みの動画と番号が重なっています。せりふ管理で現在のデータを確認してください。');
      }
      merged[number]=video;
    }
    const combined=Core.parseLines(JSON.stringify({version:1,videos:merged}));
    await Core.privateLines('put',combined);
    library=combined;
    rebuild();
    return combined;
  }
  function settings(message='') {
    const input=node('input',{type:'file',accept:'.json,application/json','aria-label':'せりふJSON',id:'lineFile',hidden:''});
    const load=button('JSONを選ぶ',()=>input.click(),'primary');
    load.disabled=busy;
    input.onchange=async()=>{
      const f=input.files[0]; if (!f) return;
      busy=true; load.disabled=true;
      try {
        if (f.size>12000000) throw Error();
        const data=Core.parseLines(await f.text());
        await Core.privateLines('put',data);
        library=data; rebuild(); busy=false; page('reader');
      } catch {busy=false;settings('読み込めませんでした。「せりふ_読み込み用.json」を確認してください。')}
    };
    const options=[node('h2',{},'端末のせりふ'),p(library?Object.keys(library.videos).length+'本 ・ '+library.count.toLocaleString('ja-JP')+'行を読み込み済み':'せりふを読み込んでいません。'),p('本文と閲覧履歴は端末内に保存されます。','quiet'),message?p(message):null,input,load];
    if (library) options.push(details('読み込んだせりふを端末から外す',button('端末から外す',async()=>{
      if(!confirm('この端末に読み込んだせりふを外しますか？ 手元のJSONファイルは残ります。'))return;
      try {await Core.privateLines('delete');library=undefined;rebuild();settings('せりふを外しました。')}
      catch {settings('せりふを外せませんでした。')}
    })));
    content.replaceChildren(card(...options));
  }
  document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>page(b.dataset.tab));
  $('settings').onclick=()=>page('settings');
  let swipe;
  content.addEventListener('touchstart',e=>{
    if (active!=='reader'||dock.hidden||e.touches.length!==1||e.target.closest('a,button,summary,input,select')) {
      swipe=undefined;return;
    }
    const finger=e.touches[0];
    swipe={x:finger.clientX,y:finger.clientY,t:performance.now()};
  },{passive:true});
  content.addEventListener('touchcancel',()=>{swipe=undefined},{passive:true});
  content.addEventListener('touchend',e=>{
    const start=swipe;swipe=undefined;
    if (!start || e.changedTouches.length!==1 || getSelection()?.toString()) return;
    const finger=e.changedTouches[0];
    const dx=finger.clientX-start.x,dy=finger.clientY-start.y;
    if (start.x<24 || start.x>innerWidth-24 || performance.now()-start.t>650 || Math.abs(dx)<68 || Math.abs(dx)<Math.abs(dy)*1.7) return;
    move(dx<0?1:-1);
  },{passive:true});
  document.addEventListener('keydown',e=>{
    if (active!=='reader'||dock.hidden||e.altKey||e.metaKey||e.ctrlKey||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (e.key==='ArrowRight') move(1);
    if (e.key==='ArrowLeft') move(-1);
  });
  // 連動（link.js）。ほかの端末の記録が入ったら描き直す。読みかけの位置が変わった時は、その場面から読み直す。
  const syncRefresh = moved => {
    if (moved) queue = [];
    if (active==='reader' ? moved : active==='browse'||active==='shelf') page(active,false);
  };
  // 「鍛える」はせりふがなくても使えるので、読み込みを待たずに開く。
  page(window.TrainView ? 'train' : 'reader');
  Core.privateLines('get').then(data=>{library=data;rebuild()}).catch(()=>{libraryNote='このブラウザでは端末のデータを開けませんでした。'})
    .then(()=>{if (active!=='train') page(libraryNote?'settings':active,false)})
    .finally(()=>window.KrSync?.attach({stars,history,progress,refresh:syncRefresh}));
  if ('serviceWorker' in navigator && location.protocol!=='file:') navigator.serviceWorker.register('sw.js').catch(()=>{});
})();
