const OfflineAudio = (() => {
  const $ = id => document.getElementById(id);
  const audio = $('audio-element');
  const message = $('audio-message');
  const loop = $('audio-loop');
  const progressKey = 'kr.audio.position';
  let tracks = [], current, url, dbPromise, busy = false, ready, selection = 0;
  let progress = {};
  try { progress = JSON.parse(localStorage.getItem(progressKey)) || {}; } catch {}
  loop.checked = !!progress.loop;

  function database() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open('kirikaeshi-offline-audio',1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('tracks', {keyPath:'id',autoIncrement:true});
        request.result.createObjectStore('audio');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    dbPromise.catch(()=>{dbPromise=undefined;});
    return dbPromise;
  }
  async function transaction(stores, mode, action) {
    const db = await database();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(stores, mode);
      const request=action(tx);
      tx.oncomplete=()=>resolve(request?.result);
      tx.onabort=()=>reject(tx.error);
      tx.onerror=()=>reject(tx.error);
    });
  }
  function cachePosition() {
    if (current) {
      progress.id=current.id;
      progress.time=Number.isFinite(audio.currentTime)?audio.currentTime:0;
    }
    progress.loop=loop.checked;
    try {localStorage.setItem(progressKey,JSON.stringify(progress));} catch {}
  }
  function discardSource() {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    if (url) URL.revokeObjectURL(url);
    url=undefined;
  }
  function makeButton(text, action) {
    const el=document.createElement('button');
    el.type='button';el.textContent=text;el.onclick=action;
    return el;
  }
  function render() {
    $('audio-player').hidden=!tracks.length;
    $('audio-title').textContent=current?.name || '音声を選ぶ';
    const index=tracks.findIndex(t=>t.id===current?.id);
    $('audio-previous').disabled=index<=0&&!loop.checked;
    $('audio-next').disabled=index>=tracks.length-1&&!loop.checked;
    $('audio-import').disabled=busy;
    const rows=tracks.map((track,i)=>{
      const row=document.createElement('div');row.className='track';
      const play=makeButton((i+1)+'　'+track.name,()=>select(track,true));
      play.setAttribute('aria-current',String(current?.id===track.id));
      const remove=makeButton('外す',()=>removeTrack(track));
      remove.setAttribute('aria-label',track.name+'を外す');remove.disabled=busy;
      row.append(play,remove);return row;
    });
    $('audio-queue').replaceChildren(...rows);
  }
  async function select(track, play, time=0) {
    if (!track) return;
    const token=++selection;
    if (current?.id===track.id && url) {
      if (play) await playAudio();
      return;
    }
    try {
      const file=await transaction(['audio'],'readonly',tx=>tx.objectStore('audio').get(track.id));
      if (token!==selection) return;
      if (!file) throw Error();
      discardSource();
      current=track;
      url=URL.createObjectURL(file);
      audio.onloadedmetadata=()=>{
        if (time>0 && time<audio.duration) audio.currentTime=time;
        cachePosition();
      };
      audio.src=url;
      message.textContent='';
      render();
      if (play) await playAudio();
    } catch {
      if (token===selection) message.textContent='音声を開けませんでした。';
    }
  }
  async function playAudio() {
    try { await audio.play(); }
    catch (error) {
      if (error.name==='AbortError') return;
      message.textContent=error.name==='NotAllowedError'
        ? '再生ボタンをタップしてください。' : '再生できませんでした。別の音声形式か、次の音声をお試しください。';
    }
  }
  function step(delta, automatic=false) {
    if (!tracks.length) return;
    const i=tracks.findIndex(t=>t.id===current?.id);
    let j=i+delta;
    if (loop.checked) j=(j+tracks.length)%tracks.length;
    if (j<0 || j>=tracks.length) {
      if (automatic) message.textContent='最後の音声まで再生しました。';
      return;
    }
    if (i===j && audio.ended) audio.currentTime=0;
    select(tracks[j],true);
  }
  async function add(files) {
    busy=true;render();
    let count=0, skipped=0;
    try {
      for (const file of files) {
        if (!file.size || tracks.some(t=>t.name===file.name&&t.size===file.size&&t.modified===file.lastModified)) {
          skipped++;continue;
        }
        const track={name:file.name,size:file.size,modified:file.lastModified};
        message.textContent='音声を保存中　'+(count+skipped+1)+' / '+files.length;
        const id=await transaction(['tracks','audio'],'readwrite',tx=>{
          const req=tx.objectStore('tracks').add(track);
          req.onsuccess=()=>tx.objectStore('audio').put(file,req.result);
          return req;
        });
        tracks.push({...track,id});count++;
      }
      if (!current&&tracks.length) await select(tracks[0],false);
      message.textContent=count+'件追加しました。'+(skipped?' 重複や空ファイル '+skipped+'件。':'');
    } catch (error) {
      message.textContent=count+'件追加しました。残りを保存できませんでした。'+
        (error?.name==='QuotaExceededError'?' 端末の空き容量を確認してください。':'');
    } finally {busy=false;render();}
  }
  async function removeTrack(track) {
    if (busy || !confirm('「'+track.name+'」をアプリから外しますか？')) return;
    busy=true;render();
    try {
      await transaction(['tracks','audio'],'readwrite',tx=>{
        tx.objectStore('tracks').delete(track.id);
        tx.objectStore('audio').delete(track.id);
      });
      tracks=tracks.filter(t=>t.id!==track.id);
      if (current?.id===track.id) {
        selection++;discardSource();current=undefined;
        delete progress.id;delete progress.time;cachePosition();
        if (tracks.length) await select(tracks[0],false);
      }
    } catch {message.textContent='音声を外せませんでした。';}
    finally {busy=false;render();}
  }
  audio.addEventListener('ended',()=>step(1,true));
  audio.addEventListener('pause',cachePosition);
  audio.addEventListener('seeked',cachePosition);
  audio.addEventListener('timeupdate',()=>{
    if (Math.abs(audio.currentTime-(progress.time||0))>=5) cachePosition();
  });
  audio.addEventListener('error',()=>{
    message.textContent='この端末で再生できない音声です。MP3やM4Aをお試しください。';
  });
  window.addEventListener('pagehide',cachePosition);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cachePosition();});
  loop.onchange=()=>{cachePosition();render();};
  $('audio-previous').onclick=()=>step(-1);
  $('audio-next').onclick=()=>step(1);
  $('audio-import').onclick=()=>$('audio-files').click();
  $('audio-files').onchange=async e=>{
    const files=Array.from(e.target.files);e.target.value='';
    if (busy||!files.length) return;
    await add(files);
  };
  function open() {
    if (ready) return;
    ready=transaction(['tracks'],'readonly',tx=>tx.objectStore('tracks').getAll()).then(async data=>{
      tracks=data;render();
      const resume=tracks.find(t=>t.id===progress.id);
      await select(resume||tracks[0],false,resume?progress.time:0);
    }).catch(()=>{
      ready=undefined;
      message.textContent='端末の音声データを開けませんでした。';
    });
  }
  return {open};
})();
