// 声の入力。文字にできれば文字に、できなければ録音して聞き返す。録音は保存しない。
(function (g) {
  function mode(env = g) {
    const Rec = env.SpeechRecognition || env.webkitSpeechRecognition;
    if (Rec && env.navigator && env.navigator.onLine) return 'speech';
    if (env.MediaRecorder) return 'record';
    return 'none';
  }

  // 聞き取りの結果を1つの文にする。Android は同じ文を伸ばしながら何度も確定で返すことがあるので、前の文を含む時は置き換える。
  function joined(results) {
    let text = '';
    for (const r of results) { const t = r[0].transcript; text = text && t.startsWith(text) ? t : text + t; }
    return text;
  }

  // 声を文字にする。止めると、それまでの文字で onText を呼ぶ。
  function listen({lang = 'ja-JP', onText, onFail, onInterim}) {
    const Rec = g.SpeechRecognition || g.webkitSpeechRecognition;
    let rec, done = false, text = '';
    try { rec = new Rec(); } catch (e) { onFail && onFail('unsupported'); return () => {}; }
    rec.lang = lang; rec.interimResults = true; rec.continuous = true;
    rec.onresult = e => {
      const all = Array.from(e.results);
      text = joined(all.filter(r => r.isFinal)); onInterim && onInterim(joined(all));
    };
    rec.onerror = e => { if (done) return; done = true; onFail && onFail(e.error || 'error'); };
    rec.onend = () => { if (done) return; done = true; onText && onText(text); };
    try { rec.start(); } catch (e) { done = true; onFail && onFail('start'); }
    return () => { try { rec.stop(); } catch (e) { /* 止まっている */ } };
  }

  // 1回録音して、聞き返し用の URL を返す。
  function recordOnce({onDone, onFail}) {
    let mr, stream, stopped = false;
    navigator.mediaDevices.getUserMedia({audio: true}).then(s => {
      stream = s;
      if (stopped) { s.getTracks().forEach(t => t.stop()); return; }
      const chunks = [];
      mr = new MediaRecorder(s);
      mr.ondataavailable = e => chunks.push(e.data);
      mr.onstop = () => { s.getTracks().forEach(t => t.stop()); onDone(URL.createObjectURL(new Blob(chunks, {type: mr.mimeType}))); };
      mr.start();
    }).catch(e => onFail && onFail(e.name || 'error'));
    return () => { stopped = true; if (mr && mr.state !== 'inactive') mr.stop(); else if (stream) stream.getTracks().forEach(t => t.stop()); };
  }

  const Voice = {mode, joined, listen, recordOnce};
  if (typeof module !== 'undefined') module.exports = Voice; else g.Voice = Voice;
})(this);
