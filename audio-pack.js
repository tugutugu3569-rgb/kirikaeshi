// このアプリ用に作った、無圧縮ZIPのデータをファイルのまま切り出す。
const AudioPack = (() => {
  const subtitleName = 'transcript.json';
  const nameDecoder = new TextDecoder('utf-8',{fatal:true});
  const signature = {end:0x06054b50, central:0x02014b50, local:0x04034b50};
  const fail = () => {throw new Error('「音声と文字起こし127本.zip」を選んでください。');};
  const view = bytes => new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const read = async (file,at,length) => new Uint8Array(await file.slice(at,at+length).arrayBuffer());

  async function directory(file) {
    if (file.size<22 || file.size>250*1024*1024) fail();
    const end = view(await read(file,file.size-22,22));
    if (end.byteLength!==22 || end.getUint32(0,true)!==signature.end ||
        end.getUint16(4,true) || end.getUint16(6,true) || end.getUint16(20,true)) fail();
    const count=end.getUint16(10,true), length=end.getUint32(12,true), offset=end.getUint32(16,true);
    if (count!==128 || end.getUint16(8,true)!==count || length>64000 ||
        offset+length!==file.size-22) fail();
    const bytes=await read(file,offset,length), list=view(bytes);
    const entries=new Map();
    let at=0;
    while (at<length) {
      if (at+46>length || list.getUint32(at,true)!==signature.central) fail();
      const flag=list.getUint16(at+8,true), method=list.getUint16(at+10,true);
      const size=list.getUint32(at+24,true), compressed=list.getUint32(at+20,true);
      const nameSize=list.getUint16(at+28,true), extra=list.getUint16(at+30,true), note=list.getUint16(at+32,true);
      const header=list.getUint32(at+42,true), next=at+46+nameSize+extra+note;
      if (next>length || (flag & ~0x800) || method!==0 || size!==compressed || !size ||
          header+30+size>offset || list.getUint16(at+34,true)) fail();
      const name=nameDecoder.decode(bytes.subarray(at+46,at+46+nameSize));
      const allowed = name===subtitleName || /^kirikaeshi-\d{3}-[\w-]{11}\.mp3$/.test(name);
      if (!allowed || entries.has(name) || size>12*1024*1024) fail();
      entries.set(name,{header,size,flag,checksum:list.getUint32(at+16,true),limit:offset});
      at=next;
    }
    if (entries.size!==count || !entries.has(subtitleName)) fail();
    return entries;
  }

  async function payload(file,name,entry,type) {
    const {header,size,flag,checksum,limit}=entry;
    const bytes=await read(file,header,30+name.length);
    const info=view(bytes);
    if (info.byteLength!==30+name.length || info.getUint32(0,true)!==signature.local ||
        info.getUint16(6,true)!==flag || info.getUint16(8,true)!==0 ||
        info.getUint32(14,true)!==checksum || info.getUint32(18,true)!==size ||
        info.getUint32(22,true)!==size) fail();
    const nameSize=info.getUint16(26,true), extra=info.getUint16(28,true);
    const start=header+30+nameSize+extra;
    if (nameSize!==name.length || start+size>limit) fail();
    if (nameDecoder.decode(bytes.subarray(30,30+nameSize))!==name) fail();
    return file.slice(start,start+size,type);
  }
  async function unpack(file) {
    const entries=await directory(file);
    const subtitle=await payload(file,subtitleName,entries.get(subtitleName),'application/json');
    const library=Core.parseLines(await subtitle.text());
    if (Object.keys(library.videos).length!==127) fail();
    const files=[];
    for (const [number,video] of Object.entries(library.videos)) {
      const name='kirikaeshi-'+number.padStart(3,'0')+'-'+video.id+'.mp3';
      const entry=entries.get(name);
      if (!entry) fail();
      const blob=await payload(file,name,entry,'audio/mpeg');
      files.push({name,size:entry.size,lastModified:0,blob});
    }
    return {library,files};
  }
  return {unpack};
})();
