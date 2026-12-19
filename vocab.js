// 分け方の言葉。アプリと組み立て道具（_tools/build.js）の両方が読む。
(function (g) {
  const VOCAB = {
    KINDS: ['誘い・オファーの拒否', '悩み・愚痴', '自慢・うれしい話', 'からかい・ツッコミ', '質問された', '疑い・警戒', '沈黙・短い返事', '雑談'],
    STAGES: ['声かけ', '雑談', '店に誘う', '次の場所に誘う', 'ホテルか家に誘う'],
    SCENES: [
      {name: '街で声をかける', group: '初対面・出会いの場'},
      {name: '合コン・飲み会', group: '初対面・出会いの場'},
      {name: 'マッチングアプリ', group: '初対面・出会いの場'},
      {name: 'デート', group: 'デート'},
    ],
    GROUPS: ['初対面・出会いの場', 'デート'],
    CHOICES: ['共感', '質問', '冗談', '話を変える', '誘う', '引く'],
    SIGNALS: ['乗っている', '普通', '乗っていない'],
    // 線引きに触れる言葉。問題と台本に入っていたら組み立てを止める。
    NG_WORDS: ['酔わせ', '飲ませ', '潰す', '潰れる', '嘘つ', '嘘をつ', '押し切', 'しつこく', '断られても', '無理やり'],
  };
  VOCAB.groupOf = name => (VOCAB.SCENES.find(s => s.name === name) || {}).group;
  if (typeof module !== 'undefined') module.exports = VOCAB; else g.VOCAB = VOCAB;
})(this);
