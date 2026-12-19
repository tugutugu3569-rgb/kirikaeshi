// オフライン用の台本で会話を進める。画面に依存しない。
(function (g) {
  const V = typeof module !== 'undefined' ? require('./vocab.js') : g.VOCAB;

  function pickScript(scripts, {group, stage}, rand = Math.random) {
    const inGroup = scripts.filter(s => V.groupOf(s.scene) === group);
    const exact = inGroup.filter(s => s.stage === stage);
    const pool = exact.length ? exact : inGroup;
    return pool.length ? pool[Math.floor(rand() * pool.length)] : null;
  }

  function node(state) { return state.script.nodes[state.nid]; }

  function start(script) {
    const n = script.nodes[script.start];
    return {script, nid: script.start, log: [{them: n.them, signal: n.signal}]};
  }

  function answer(state, mine, choice) {
    const n = node(state);
    if (n.end) return state;
    const next = n.choices[choice] || n.choices['*'];
    const m = state.script.nodes[next];
    const log = state.log.slice(0, -1).concat({...state.log[state.log.length - 1], mine, choice}, {them: m.them, signal: m.signal});
    return {...state, nid: next, log};
  }

  function isEnd(state) { return node(state).end || null; }

  function review(state) {
    const lines = [];
    // 通った節の振り返りを順に集める（終わりの節に書くのが基本）。
    const path = [state.script.start];
    for (const l of state.log) if (l.choice) { const n = state.script.nodes[path[path.length - 1]]; path.push(n.choices[l.choice] || n.choices['*']); }
    for (const id of path) lines.push(...(state.script.nodes[id].review || []));
    return {lines, signals: state.log.map(l => l.signal)};
  }

  const ScriptRun = {pickScript, start, answer, isEnd, review};
  if (typeof module !== 'undefined') module.exports = ScriptRun; else g.ScriptRun = ScriptRun;
})(this);
