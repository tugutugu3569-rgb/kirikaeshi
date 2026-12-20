// 私用の字幕と録音は端末内に限定。送信はプレビューで明示した本文のみ。
const Coach=(()=>{
 let dispose=()=>{},target=null;
 function close(){dispose();dispose=()=>{}}
 function match(v,i){
   const m=v.moments?.[i],t=Decisions.index[v.id]?.[3][i],a=Evidence.scenes[v.id]?.[i];
   if(!m||!a||!t||m[0]!==t[0]||m[1]!==t[1]||v.lines.length!==a[3])return;
   const l=v.lines[a[1]];
   if(a[1]<0||l&&l[0]===a[4]&&l[1]==='男性'&&l[0]>=m[0]&&l[0]<=m[1])return a;
 }
 const field=name=>el('textarea',{'aria-label':name,placeholder:name,rows:2,maxlength:240});
 const title=t=>el('h3',{},t),box=(...nodes)=>el('div',{class:'card'},...nodes);
 function select(label,arr,draw){
   const s=el('select',{'aria-label':label},arr.map((x,i)=>el('option',{value:i},x)));
   s.onchange=()=>draw(+s.value);return s
 }
 function review(context,fields){
   const area=el('div');
   return el('details',{},el('summary',{},'AIで添削する（任意）'),hint('字幕・録音は自動で送りません。入力に個人情報や原文を含めないでください。'),
    button('送信内容を確認',()=>{
      const text=[context,...fields.map(x=>x.placeholder+'：'+x.value.trim())].join('\n');
      if(!fields.some(x=>x.value.trim()))return put(area,hint('先に自分の案を書いてください。'));
      if(!settings().apiKey)return put(area,hint('設定でAPIキーを登録してください。'));
      const send=button('上の内容をAnthropicへ送る',async()=>{
        send.disabled=true;
        const r=await AI.send(fetch.bind(window),AI.buildCoachRequest(settings(),text));
        const a=AI.parseReview(r.status,r.json);send.disabled=false;
        put(area,...(a.ok?[title('発想'),a.closer,title('合図'),a.signals,...a.alternatives.map(t=>hint(t))]:[hint(a.error)]));
      });
      put(area,hint('会話添削の指示と以下の本文を送信します。API料金がかかります。'),el('pre',{},text),send);
    }),area)
 }
 // 端末で録音した音量の変化から区間を推定。話者識別・意味の判定はしない。
 function timing(samples,rate){
   const size=Math.max(1,Math.round(rate*.02)),levels=[];
   for(let i=0;i<samples.length;i+=size){
     let sum=0;for(let j=i;j<Math.min(i+size,samples.length);j++)sum+=samples[j]**2;
     levels.push(Math.sqrt(sum/size))
   }
   const peak=levels.reduce((a,b)=>Math.max(a,b),0),cut=Math.max(.009,peak*.13);
   const active=levels.flatMap((x,i)=>x>cut?[i]:[]);
   if(active.length<4)return '音量が小さく計測できません';
   const start=active[0],span=active[active.length-1]-start+1;
   let pause=0;for(let i=1;i<active.length;i++)pause=Math.max(pause,active[i]-active[i-1]-1);
   const sec=n=>(n*.02).toFixed(2);
   return '音量から推定 ・ 出だし '+sec(start)+'秒 / 発話区間 '+sec(span)+'秒 / 最長の間 '+sec(pause)+'秒。同じ文なら区間が短い方が速め。'
 }
 async function measure(url,out){
   let ctx;
   try{
     ctx=new AudioContext();
     const buf=await ctx.decodeAudioData(await (await fetch(url)).arrayBuffer());
     out.append(hint(timing(buf.getChannelData(0),buf.sampleRate)));
   }catch{out.append(hint('この端末では再生で間を確認してください。'))}
   finally{ctx?.close().catch(()=>{})}
 }
 function voice(tip){
   close();
   let stop,limit,alive=true;const urls=[],panel=box(title('同じ一言を二度録る'),hint(tip),hint('端末内のみ、最長30秒。最初は普段通り、次は一拍待って語尾だけ変える。再生時間と間を聴き比べよう。'));
   const buttons=[];
   for(const label of ['普段通り','一拍待つ']){
     const out=el('div');
     const idle=()=>{clearTimeout(limit);stop=null;buttons.forEach(b=>b.disabled=false);b.textContent=label+'を録音'};
     const b=button(label+'を録音',()=>{
       if(stop){stop();idle();return}
       if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)return put(out,hint('録音には対応ブラウザとHTTPSが必要です。'));
       buttons.forEach(x=>x.disabled=x!==b);b.textContent='停止';
       const begin=performance.now();let elapsed;
       const end=Voice.recordOnce({onDone:url=>{
         if(!alive)return URL.revokeObjectURL(url);
         urls.push(url);const meter=el('div');put(out,meter,hint(label+' ・ 操作時間 '+elapsed+'秒'),el('audio',{controls:true,src:url}));measure(url,meter);
       },onFail:()=>{idle();put(out,hint('録音できません。マイクの許可を確認してください。'))}});
       stop=()=>{elapsed=((performance.now()-begin)/1000).toFixed(1);end()};limit=setTimeout(()=>{if(stop){stop();idle()}},30000);
     });buttons.push(b);panel.append(b,out)
   }
   dispose=()=>{alive=false;clearTimeout(limit);stop?.();panel.querySelectorAll('audio').forEach(a=>a.pause());urls.forEach(u=>URL.revokeObjectURL(u))};
   return panel
 }
 function open(){
   const host=$('lab'),nav=el('div'),view=el('div'),saved=readObj('kr.lab8');
   const pool=Object.entries(library?.videos||{}).flatMap(([no,v])=>(v.moments||[]).flatMap((m,i)=>{
     const a=match(v,i);return a?[{no,v,m,i,a,id:v.id+':'+i}]:[]
   }));
   function switchTo(fn){
     close();put(nav);put(view);
     tabs.forEach(([f,b])=>{b.classList.toggle('primary',f===fn);b.setAttribute('aria-pressed',f===fn)});
     fn()
   }
   function scenes(){
     if(!pool.length)return put(view,box('設定で「せりふ_読み込み用.json」を読み込んでください。',button('設定を開く',()=>go('settings')),button('創作で練習',()=>switchTo(play))));
     const filters=['全場面','復習','観察のみ',...Object.values(Decisions.rules).map(r=>r[0])];
     const filter=select('練習の絞り込み',filters,n=>list(n));
     function list(n){
       const items=pool.filter(x=>!n||(n===1?saved[x.id]==='復習':n===2?x.a[1]<0:Decisions.rules[x.a[0]]?.[0]===filters[n]));
       const sel=select('練習場面',items.map(x=>'#'+x.no+' ・ '+(x.i+1)+'　'+stamp(x.m[0])+'　'+x.m[2]),draw);
       const start=Math.max(0,items.findIndex(x=>x.id===(target||store.get('kr.last8',''))));target=null;
       put(nav,filter,hint(items.length+'場面 ・ '+pool.filter(x=>saved[x.id]==='完了').length+'件完了'),sel);
       if(!items.length){close();return put(view,hint('該当なし'))}
       function draw(j,override){
         close();sel.selectedIndex=j;
         const {id,v,i,m,a}=items[j], [k,defaultH,status]=a,r=Decisions.rules[k],h=override??defaultH,state=override==null?status:'自分で指定';
         store.set('kr.last8',id);
         const lines=v.lines.map((l,g)=>({l,g})).filter(({l})=>l[0]>=m[0]&&l[0]<=m[1]);
         const card=box(hint((j+1)+' / '+items.length+'　自動字幕 ・ '+(saved[id]||'未練習')));
         const move=d=>{draw((j+d+items.length)%items.length);nav.scrollIntoView()};
         const grade=t=>{saved[id]=t;store.set('kr.lab8',JSON.stringify(saved));store.set('kr.last8',items[(j+1)%items.length].id);list(n);nav.scrollIntoView()};
         put(view,row(button('前へ',()=>move(-1)),button('次へ',()=>move(1))),card);
         const source=el('a',{class:'src',target:'_blank',rel:'noopener',href:'https://youtu.be/'+v.id+'?t='+Math.floor(m[0])},'元動画で確かめる');
         const finish=()=>card.append(source,row(button('復習に残す',()=>grade('復習')),button('完了して次へ',()=>grade('完了'),'primary')));
         if(h<0){card.append(title('観察のみ ・ '+state),m[3],...lines.map(x=>lineRow(x.l)),hint(m[4]),hint(m[5]),hint('発話の帰属や解説との対応を断定しません。'));finish();return}
         const options=lines.filter(x=>x.l[1]==='男性');
         if(options.length>1){
           const where=select('止める位置',options.map(x=>stamp(x.l[0])+'　男性の発話前'+(x.g===defaultH?' ・ 推奨':'')),idx=>draw(j,options[idx].g));
           where.selectedIndex=options.findIndex(x=>x.g===h);card.append(where)
         }
         const fields=['見えた事実を一つ','拾う言葉か動作','何を狙い、何ならやめる？','自分ならどう言う？','次に続ける？ ここで終える？'].map(field);
         const first=lines.filter(x=>x.g<h);
         if(!first.length)for(let g=h-1;g>=0&&g>=h-3&&v.lines[g][0]>=m[0]-12;g--)first.unshift({l:v.lines[g],g});
         if(first.some(x=>x.l[0]<m[0]))card.append(hint('場面直前の字幕を含みます。'));
         card.append(title('1　観察'),...first.map(x=>lineRow(x.l)),first.length?hint('推測は後で。まず字幕にある事実だけ。'):hint('場面の冒頭です。元動画で話し始める前の状況を確認。'),source,fields[0]);
         function step(label,fn){const b=button(label,()=>{b.remove();fn()},'primary wide');card.append(b)}
         step('着眼点を選ぶ',()=>{
           card.append(title('2　着眼点'),hint('相手の言葉、自分の状態、二人に見える物のどれを使う？'),fields[1]);
           step('発想を組み立てる',()=>{
             card.append(title('3　発想'),hint('参考にする仮説 ・ '+r[0]),fields[2]);
             step('言葉にする',()=>{
               card.append(title('4　言語化'),fields[3]);
               const next=lines.find(x=>x.g>h&&x.l[1].startsWith('相手'));
               const rest=lines.filter(x=>x.g>=h&&(!next||x.g<=next.g));
               step('実際の字幕と比べる',()=>{
                 card.append(title('5　余韻'),hint((override==null?'練習位置は字幕順から自動選択 ・ ':'')+state),...rest.map(x=>lineRow(x.l)),fields[4]);
                 step('続きと解説を見る',()=>{
                   const f=Evidence.files[+r[1]-1],entry=Decisions.index[v.id];
                   card.append(...lines.filter(x=>next&&x.g>next.g).map(x=>lineRow(x.l)),title(m[3]),m[4],hint(m[5]),title('この場面の読み（仮説）'),entry[0]===i?entry[2]:hint('解説を別の場面に当てはめた練習です。'),principle(k),title('解説映像の観察 '+stamp(+f[2])),f[3],hint('自分の案と字幕の長さ　'+fields[3].value.trim().length+'字 / '+v.lines[h][2].length+'字。字幕の分割に注意。'),voice(f[6]),review('判断基準 '+r.join(' / ')+'\n解説映像の観察 '+f[3]+'\n練習上の解釈 '+f[9],fields));
                   const similar=pool.find(x=>x.id!==id&&x.v.id!==v.id&&x.a[0]===k&&x.a[1]>=0&&saved[x.id]!=='完了');
                   if(similar)card.append(button('同じ判断を別の動画で試す',()=>{target=similar.id;switchTo(scenes);nav.scrollIntoView()},'wide'));
                   finish()
                 })
               })
             })
           })
         })
       }
       draw(start)
     }
     list(0)
   }
   function films(){
     const sel=select('映像ノート',Decisions.chapters.map(([t],i)=>'FILE '+(i+1)+'　'+t),draw);
     put(nav,sel);draw(0);
     function draw(i){
       const f=Evidence.files[i];
       const check={3:'198秒からの実演。話を一度そらす理由は約217秒。',4:'58秒からの実演。先回りする意図は約76秒。',5:'冒頭の呼びかけの解説は再認識で約23秒。'}[i];
       put(view,box(title(f[8]),hint('解説動画 '+stamp(+f[7])+' 付近 ・ 本人の説明の要約'),[0,2,4].map(j=>el('p',{},el('b',{},stamp(+f[j])+'　'),f[j+1])),title('練習に置き換えると'),f[9],check?hint(check):null,el('details',{},el('summary',{},'関連する解説を時系列で読む'),Decisions.chapters[i][1].map(([t,w,c])=>el('div',{},title(stamp(t)),w,hint(c))))),voice(f[6]))
     }
   }
   function play(){
     const situations=[
       ['慣れてるでしょ','E','いま一瞬、何言うか忘れました','慣れてたらもっとスムーズにいってますよ','え、どの辺が？ ちょっと教えてください','いや、普通にしゃべってるじゃん','ほんと？ 最初のほう聞いてました？','緊張してたんですよ、ちょっと。'],
       ['それ、一個くれるんですか？','D','あ、もう選んでる。','いいですよ。そっち俺が狙ってたやつだけど','え、じゃあ俺どれ食べたらいいですか？','じゃ、半分こで','あ、そうしよ。どっちがいい？','あ、ごめん。好きなのどうぞ。'],
       ['なんで傘二本持ってるの？','F','今、俺も気づきました','一本目買ったとき、もう一本持ってたんですよ','一本いります？ ちょうど余ってて','え、忘れて買ったの？','そう。しかも同じ色。','家のと会社の。返すの忘れてて。'],
       ['友達もうすぐ来るよ','K','あ、今めっちゃ時計見ましたね、俺が。','来るまでに自己紹介終わるかな','じゃあ俺、第一印象だけ聞いて帰ろうかな','まだあと五分あるよ','じゃちょっとだけ。今日はどこ行くんですか？','ごめん、待ち合わせ中に。じゃあね。'],
       ['このあと靴見に行くんだ','M','あ、今ちょうど足元見ちゃった','買わないつもりで行くと買いません？','俺が店員なら今の靴も売っちゃいそう','そう、見るだけのつもりなんだけど','俺もそれで二足買いました。','そっか。いいのあるといいね。']
     ];
     const sel=select('反応の練習',situations.map(x=>x[0]),draw);
     put(nav,sel);draw(0);
     function draw(i){
       const [q,k,a,b,c,reply,yes,no]=situations[i],r=Decisions.rules[k];
       const response=field('まず一言'),next=field('この反応にどう返す？'),branch=el('div'),result=el('div');
       const names=[['実況','仮定','立場を逆に'],['先回り','軽い逆','立場を逆に'],['実況','違和感','身近な物'],['実況','時間で区切る','役を変える'],['実況','先回り','店員の役']][i];
       const item=box(hint('創作例 ・ 3案を比べて一つ選ぶ。断りや用事が優先。'),title(q),response);
       const buttons=[a,b,c].map((x,j)=>button(names[j]+'　'+x,()=>{
         buttons.forEach((bt,t)=>bt.classList.toggle('primary',t===j));
         response.value=x;next.value='';put(result);
         put(branch,title('相手の反応を変えてみる'),...[[reply,yes],['え、どういうこと？',no],['もう行きます','はい、じゃあね。']].map(([line,model],n)=>button(line,()=>{
           next.value='';
           put(result,title(line),next,button('返しを比べる',()=>put(result,title(line),next,title('練習例'),model,hint(n===2?'ここで終了。別の話を出さない。':n?'冗談を説明せず、短く普通の言葉に戻す。':'返答で出た材料を一つ使い、次の冗談は足さない。'),principle(k),review([q,line,r[3],model].join('\n'),[response,next]))))
         })))
       },'wide'));
       item.append(...buttons,branch,result);put(view,item)
     }
   }
   function bridge(){
     const paths=[
       ['周囲','雨が上がっている','あ、やんでる。歩いて帰れそうですね。'],
       ['持ち物','手に傘が二本ある','ていうか俺、傘二本も持ってきてる。'],
       ['名詞','「パン屋に寄った」と言った','パン屋って、駅の下の？'],
       ['伏線回収','最初は「靴は見るだけ」。別れ際になった','じゃ、見るだけね。両手に袋とかなしですよ。'],
       ['自分の経験','「方向音痴なんだよね」と笑う','俺もさっき同じとこ二回通りました。'],
       ['反応を読む','時計を見て「そろそろ」と言う','あ、時間だね。じゃあまた。'],
       ['間を置く','返事が短く、視線が戻らない','（一拍待つ。反応がなければ）じゃあね。']
     ];
     const sel=select('つなぎ方',paths.map(x=>x[0]),draw);
     put(nav,sel);draw(0);
     function draw(i){
       const [,scene,model]=paths[i],key=field('後で拾う具体語'),draft=field('話が一段落したら？'),out=el('div');
       const card=box(hint('話題のつなぎ方 ・ 創作'),title(scene),out);
       function answer(){
         put(out,draft,button('つなぎ方を見る',()=>put(out,draft,title('一例'),model,i===3?hint('覚えた語「'+key.value+'」を一度だけ戻す。報告を求めず見送る。'):hint(i>=5?'終える判断も正解。':'急に別の質問を重ねず、直前の材料に一つ足す。'),button('次の練習',()=>{sel.selectedIndex=(i+1)%paths.length;sel.onchange()}))))
       }
       if(i===3)put(out,key,button('別の話へ',()=>{put(card,title('途中で駅の話になった。どの出口か聞かれたら？'),field('一言で案内'),button('別れ際へ',()=>{put(card,title('じゃ、買い物行ってくるね'),out);answer()}))}));
       else answer();put(view,card)
     }
   }
   function remix(){
     const sel=select('応用問題',QUESTIONS.map((q,i)=>(i+1)+'　'+q.them),draw);
     put(nav,sel);draw(0);
     function draw(i){
       const q=QUESTIONS[i],out=el('div');
       const stop=q.kind==='誘い・オファーの拒否';
       const fields=(stop?['一言で受け止める','予定を優先して見送る','お礼を言って終える']:['今の自分を実況','逆だったら？ と仮定','相手の一語を拾う']).map(field);
       const tools=el('details',{},el('summary',{},'発想を変える10のヒント'),[
        '立場を逆にする　教える側から教わる側へ。','実況　今つまった自分をそのまま言う。','違和感　見た目と実際のずれを一つ。','仮定　慣れていたらどうなるか。','先回り　自分の唐突さに先に触れる。','役を借りる　店員ならどう勧めるか。','誇張　自分の緊張だけ一段大きくする。','伏線　最初の具体語を別れ際に戻す。','助詞　「俺が？」と「俺も？」を言い比べる。','身近な物　目の前の二人に見える色を拾う。'
       ].map(t=>hint(t)));
       const card=box(hint('創作 ・ 3方向から言い直す。断りには冗談を使わず終える。'),title(q.them),stop?null:tools,fields,out);
       put(out,button('例と比べる',()=>{
         const second=field('一番口に出しやすい一言に直す');
         put(out,title('元の練習例'),...q.examples.map(x=>el('p',{},x)),hint('次へ　'+q.next),hint('切り上げる合図　'+q.stop),second,review([q.them,q.next,q.stop].join('\n'),[...fields,second]),button('次の問題',()=>{sel.selectedIndex=(i+1)%QUESTIONS.length;sel.onchange();nav.scrollIntoView()}))
       }));put(view,card)
     }
   }
   const tabs=[[scenes,'実例'],[films,'映像と声'],[play,'反応別'],[bridge,'話題と伏線'],[remix,'3案練習']].map(([fn,name])=>[fn,button(name,()=>switchTo(fn))]);
   put(host,row(...tabs.map(t=>t[1])),nav,view);switchTo(scenes)
 }
 return {open,close,match,timing,jump(id,i){target=id+':'+i;go('lab')}}
})();
if(typeof module!=='undefined')module.exports=Coach;
