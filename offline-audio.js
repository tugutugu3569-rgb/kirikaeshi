const OfflineAudio = (() => {
  const $ = id => document.getElementById(id);
  const audio = $('audio-element');
  const message = $('audio-message');
  const loop = $('audio-loop');
  const progressKey = 'kr.audio.position';
  let tracks = [], current, url, dbPromise, busy = false, ready, selection = 0;
  const captionsKey = 'kr.audio.captions';
  const cuesBox = $('audio-cues');
  let savePackTranscript;
  let videos = {}, captions = {}, cues = [], cueButtons = [], activeCue = -1;
  try { captions = JSON.parse(localStorage.getItem(captionsKey)) || {}; } catch {}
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
      let request;
      try {request=action(tx);} catch(error) {tx.abort();reject(error);return;}
      tx.oncomplete=()=>resolve(request?.result);
      tx.onabort=()=>reject(request?.failure||tx.error||new DOMException('Storage transaction aborted','AbortError'));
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
    $('audio-pack-import').disabled=busy;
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
  function saveCaptions() {
    try {localStorage.setItem(captionsKey,JSON.stringify(captions));} catch {}
  }
  function captionForTrack(track) {
    if (!track) return undefined;
    if (Object.hasOwn(captions,track.id)) return captions[track.id];
    const match=/^kirikaeshi-(\d{3})-([\w-]{11})\.mp3$/i.exec(track.name);
    const video=match&&videos[String(Number(match[1]))];
    if (video?.id===match?.[2] && video) return {video:video.id,offset:0};
  }
  function transcript() {
    activeCue=-1;
    cues=[];
    cueButtons=[];
    cuesBox.replaceChildren();
    const menu=$('audio-caption-video'), setup=$('audio-transcript-setup'), note=$('audio-transcript-note');
    const data=captionForTrack(current);
    const video=Object.values(videos).find(v=>v.id===data?.video);
    menu.replaceChildren(new Option('文字起こしを表示しない',''),
      ...Object.entries(videos).map(([no,v])=>new Option('#'+no+'　'+v.title,v.id)));
    menu.value=video?.id||'';
    $('audio-offset').value=data?.offset||0;
    setup.hidden=!Object.keys(videos).length;
    $('audio-follow-label').hidden=true;
    if (!current || setup.hidden) {
      note.textContent='「せりふ管理」で従来のJSONを読み込むと、音声に関連付けられます。';
      return;
    }
    if (!video) {
      note.textContent='この音声に対応する動画を選ぶと、文字をタップして再生位置へ移動できます。';
      return;
    }
    const duration=audio.duration;
    if (!Number.isFinite(duration)) {
      note.textContent='音声の時間を読み込んでいます。';
      return;
    }
    cues=video.lines.map(([sec,who,text])=>({time:sec-data.offset,who,text}))
      .filter(cue=>cue.time>=0&&cue.time<duration);
    for (const cue of cues) {
      const button=makeButton('',()=>{
        audio.currentTime=cue.time;
        cachePosition();
        highlightCue();
        if (audio.paused) playAudio();
      });
      const stamp=document.createElement('span');stamp.className='quiet';
      stamp.textContent=Math.floor(cue.time/60)+':'+String(Math.floor(cue.time%60)).padStart(2,'0');
      const text=document.createElement('span');text.textContent=(cue.who==='男性'?'本人':cue.who)+'　'+cue.text;
      button.append(stamp,text);
      cueButtons.push(button);
    }
    cuesBox.replaceChildren(...cueButtons);
    $('audio-follow-label').hidden=!cues.length;
    note.textContent=cues.length ? '行をタップすると、その位置から聴けます。' : 'この音声の範囲に字幕がありません。動画と開始位置を確認してください。';
    highlightCue();
  }
  function highlightCue() {
    let left=0,right=cues.length;
    while (left<right) {
      const middle=Math.floor((left+right)/2);
      if (cues[middle].time<=audio.currentTime+0.001) left=middle+1;
      else right=middle;
    }
    const index=left-1;
    if (index===activeCue) return;
    cueButtons[activeCue]?.removeAttribute('aria-current');
    activeCue=index;
    const button=cueButtons[index];
    if (!button) return;
    button.setAttribute('aria-current','true');
    if (!$('audio-follow').checked || !cuesBox.clientHeight) return;
    const delta=button.getBoundingClientRect().top-cuesBox.getBoundingClientRect().top;
    if (delta<0 || delta+button.offsetHeight>cuesBox.clientHeight) cuesBox.scrollTop+=delta;
  }
  $('audio-caption-save').onclick=()=>{
    if (!current) return;
    const id=$('audio-caption-video').value;
    const offset=$('audio-offset').valueAsNumber;
    if (id && (!Number.isFinite(offset)||offset<0)) {
      $('audio-transcript-note').textContent='音声の開始位置を0秒以上で入力してください。';return;
    }
    captions[current.id]=id ? {video:id,offset} : null;
    saveCaptions();transcript();$('audio-transcript-setup').open=false;
  };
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
      const audioData=file instanceof Blob ? file : new Blob([file.bytes],{type:file.type});
      url=URL.createObjectURL(audioData);
      audio.onloadedmetadata=()=>{
        if (time>0 && time<audio.duration) audio.currentTime=time;
        cachePosition();
        transcript();
      };
      audio.src=url;
      message.textContent='';
      $('audio-transcript-setup').open=false;
      transcript();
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
  async function add(files, fromPack) {
    let count=0, skipped=0;
    for (const file of files) {
      const duplicate=tracks.some(track=>track.name===file.name && track.size===file.size &&
        (fromPack || track.modified===file.lastModified));
      if (!file.size || duplicate) {skipped++;continue;}
      const track={name:file.name,size:file.size,modified:file.lastModified};
      const position=(count+skipped+1)+' / '+files.length;
      message.textContent='音声を読み取り中　'+position;
      let audioData;
      try {
        // Androidのファイル提供元への参照を、IndexedDBへ渡す前に1本ずつ実データにする。
        const source=file.blob||file;
        const data=await source.arrayBuffer();
        if (data.byteLength!==file.size) throw new DOMException('Length mismatch','NotReadableError');
        audioData={bytes:data,type:source.type||'audio/mpeg'};
      } catch(error) {throw new ImportError('音声の読み取り',error);}
      message.textContent='端末に保存中　'+position;
      let id;
      try {
        id=await transaction(['tracks','audio'],'readwrite',tx=>{
          const req=tx.objectStore('tracks').add(track);
          req.onsuccess=()=>{
            try {tx.objectStore('audio').put(audioData,req.result);}
            catch(error) {req.failure=error;tx.abort();}
          };
          return req;
        });
      } catch(error) {throw new ImportError('音声の保存',error);}
      tracks.push({...track,id});count++;
    }
    if (!current&&tracks.length) await select(tracks[0],false);
    const heading=fromPack?'一括読み込み完了。文字起こしと音声'+files.length+'本を関連付けました。':'';
    message.textContent=heading+count+'件追加。'+(skipped?' 保存済みなど '+skipped+'件。':'');
  }
  class ImportError extends Error {
    constructor(stage,cause) {super(stage,{cause});this.stage=stage;}
  }
  function importMessage(error, stage, saved, fromPack) {
    const code=error?.name||'Error';
    const status=saved>0?saved+'本まで保存しました。':'';
    const retry=fromPack?' 同じZIPを選び直すと、保存済みの音声を飛ばして再開できます。':'';
    if (code==='QuotaExceededError') {
      return status+stage+'に必要な保存容量が足りません。端末の空き容量を確保してください。'+retry;
    }
    if (code==='NotReadableError' || code==='NotFoundError') {
      return status+stage+'で元のファイルを開けませんでした。Androidの「ダウンロード」に保存したZIPを選んでください。';
    }
    if (code==='SecurityError' || code==='InvalidStateError') {
      return status+stage+'で端末への保存を利用できませんでした。Chromeの通常タブで開き直してください。';
    }
    if (code==='Error' && stage==='ZIPの確認') return error.message||'ZIPを開けませんでした。';
    if (code==='Error' && stage==='文字起こしの保存') return error.message||'文字起こしを保存できませんでした。';
    return status+stage+'で止まりました（'+code+'）。'+retry;
  }
  async function importFiles(files, fromPack) {
    if (busy || !files.length) return;
    busy=true;render();
    const before=tracks.length;
    let stage='端末の保存領域を確認';
    try {
      await ready;
      if (fromPack) {
        stage='ZIPの確認';
        message.textContent='ZIPの中身を確認中…';
        const pack=await AudioPack.unpack(files[0]);
        stage='文字起こしの保存';
        message.textContent=stage+'中…';
        const combined=await savePackTranscript(pack.library);
        videos=combined.videos;
        files=pack.files;
      }
      stage='音声の取り込み';
      await add(files,fromPack);
      transcript();
    } catch(error) {
      const saved=Math.max(0,tracks.length-before);
      if (!current&&tracks.length) await select(tracks[0],false);
      message.textContent=importMessage(error?.cause||error,error?.stage||stage,saved,fromPack);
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
      delete captions[track.id];saveCaptions();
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
    highlightCue();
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
  $('audio-pack-import').onclick=()=>$('audio-pack-file').click();
  for (const [id, fromPack] of [['audio-files',false],['audio-pack-file',true]]) {
    $(id).onchange=e=>{
      const files=Array.from(e.target.files);e.target.value='';
      importFiles(files,fromPack);
    };
  }
  function open(library,onPackTranscript) {
    savePackTranscript=onPackTranscript;
    videos=library?.videos||{};
    if (ready) {transcript();return;}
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
