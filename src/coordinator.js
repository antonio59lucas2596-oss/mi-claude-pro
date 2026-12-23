// Coordinador: varias IA contestan juntas y una «jueza» escribe la respuesta final.
// - Consenso: cada IA responde por su cuenta (a la vez) y la jueza resume en qué coinciden y en qué no.
// - Debate: 2 rondas; en la segunda cada IA lee a las demás, corrige lo que haga falta y da su versión final.
// Devuelve códigos de error (no frases): la interfaz los traduce al idioma elegido.
const MODES = ['consensus', 'debate'];
const MAX_MEMBERS = 4;
const ANSWER_TOKENS = 900;
const FINAL_TOKENS = 1200;
const CLIP = 5000;                           // lo que se enseña de cada respuesta a la jueza y a las demás IA
const ID = /^(local|[a-z0-9-]{1,30})$/;

const P = {
  es: {
    round2: 'Estás en un debate con otras IA sobre la última pregunta de la persona. Abajo tienes sus respuestas. Señala con respeto los errores o dudas que veas en ellas, corrige lo tuyo si hace falta y escribe tu respuesta final, clara y completa. Responde en español.',
    judge: 'Eres un coordinador imparcial. Tienes la pregunta de la persona y las respuestas de varias IA. Escribe en español: 1) «Respuesta recomendada»: la mejor respuesta final, clara y completa. 2) «En qué coinciden». 3) «En qué difieren o se contradicen»: di cuál parece más fiable y por qué. 4) «A verificar»: datos que conviene comprobar. No inventes datos que no aparezcan en las respuestas.',
    q: 'Pregunta de la persona', a: 'Respuesta de {name}', others: 'Respuestas de las otras IA',
    ais: 'IA', title: { consensus: 'CONSENSO', debate: 'DEBATE' }, final: 'Respuesta del coordinador', single: 'Solo respondió una IA ({name}); esta es su respuesta, sin comparar.',
    ind: 'Respuestas individuales', failed: 'no respondió', judgeLine: 'Coordinadora: {name}', judgeFailed: 'La coordinadora no pudo resumir ({why}); aquí están las respuestas individuales.'
  },
  en: {
    round2: 'You are in a debate with other AIs about the person’s last question. Below are their answers. Respectfully point out any errors or doubts you see in them, correct your own answer if needed and write your final answer, clear and complete. Answer in English.',
    judge: 'You are an impartial coordinator. You have the person’s question and the answers of several AIs. Write in English: 1) “Recommended answer”: the best final answer, clear and complete. 2) “Where they agree”. 3) “Where they differ or contradict each other”: say which seems more reliable and why. 4) “To verify”: facts worth checking. Do not invent facts that do not appear in the answers.',
    q: 'The person’s question', a: 'Answer from {name}', others: 'Answers from the other AIs',
    ais: 'AIs', title: { consensus: 'CONSENSUS', debate: 'DEBATE' }, final: 'Coordinator’s answer', single: 'Only one AI answered ({name}); this is its answer, with nothing to compare.',
    ind: 'Individual answers', failed: 'did not answer', judgeLine: 'Coordinator: {name}', judgeFailed: 'The coordinator could not summarize ({why}); here are the individual answers.'
  }
};
const WHY = {
  es: { 'provider-auth': 'clave rechazada', 'provider-rate': 'demasiadas peticiones o sin saldo', 'provider-unreachable': 'sin conexión con el servicio', 'provider-timeout': 'tardó demasiado',
    'provider-not-ready': 'sin configurar', 'provider-no-key': 'falta la clave', 'provider-not-found': 'modelo o dirección no encontrados', 'provider-error': 'error del servicio',
    'provider-bad-url': 'dirección no válida', 'engine-missing': 'falta el motor local', 'model-missing': 'falta el modelo local', 'engine-crashed': 'el motor local se cerró', 'engine-timeout': 'el motor local tardó demasiado',
    'engine-error': 'error del motor local', empty: 'respuesta vacía', other: 'error' },
  en: { 'provider-auth': 'key rejected', 'provider-rate': 'too many requests or no credit', 'provider-unreachable': 'could not reach the service', 'provider-timeout': 'took too long',
    'provider-not-ready': 'not set up', 'provider-no-key': 'missing key', 'provider-not-found': 'model or address not found', 'provider-error': 'service error',
    'provider-bad-url': 'invalid address', 'engine-missing': 'local engine missing', 'model-missing': 'local model missing', 'engine-crashed': 'local engine closed', 'engine-timeout': 'local engine took too long',
    'engine-error': 'local engine error', empty: 'empty answer', other: 'error' }
};
const why = (code, L) => WHY[L][code] || WHY[L].other;
const fail = (c) => new Error(c);
const aborted = () => Object.assign(new Error('aborted'), { name: 'AbortError' });
const clip = (s) => String(s || '').trim().slice(0, CLIP);
const lastUser = (msgs) => { for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].role === 'user') return msgs[i].content; return ''; };

// cfg: { mode, members: [ids], judge: id }  ·  deps: { complete(id, messages, maxTokens, {signal}), name(id) }
async function run(messages, cfg, deps, { lang = 'es', onProgress = () => {}, signal } = {}) {
  const L = lang === 'en' ? 'en' : 'es', T = P[L];
  if (!Array.isArray(messages) || !messages.length || !cfg || !MODES.includes(cfg.mode)) throw fail('invalid-request');
  const members = [...new Set(Array.isArray(cfg.members) ? cfg.members.filter((m) => typeof m === 'string' && ID.test(m)) : [])];
  if (members.length < 2 || members.length > MAX_MEMBERS || !ID.test(String(cfg.judge || ''))) throw fail('coord-members');
  const judge = String(cfg.judge);
  const check = () => { if (signal && signal.aborted) throw aborted(); };
  const ask = (id, msgs, max) => { check(); return deps.complete(id, msgs, max, { signal, timeoutMs: 240000 }); };
  const answers = members.map((id) => ({ id, name: deps.name(id), text: '', error: null }));
  const total = cfg.mode === 'debate' ? members.length * 2 + 1 : members.length + 1;
  let done = 0;
  const step = (phase, who) => { done++; onProgress({ phase, who, done, total }); };

  // Ronda 1: todas a la vez
  await Promise.all(answers.map(async (a) => {
    try { a.text = (await ask(a.id, messages, ANSWER_TOKENS)).trim(); if (!a.text) a.error = 'empty'; }
    catch (e) { if (e.name === 'AbortError') throw e; a.text = ''; a.error = e.message || 'other'; }
    step('answer', a.name);
  }));
  check();
  let ok = answers.filter((a) => a.text);
  if (!ok.length) throw fail('coord-no-answers');

  // Ronda 2 (solo debate): cada IA lee a las demás y da su versión final
  if (cfg.mode === 'debate' && ok.length > 1) {
    const q = lastUser(messages);
    await Promise.all(ok.map(async (a) => {
      const others = ok.filter((x) => x !== a).map((x) => `### ${T.a.replace('{name}', x.name)}\n${clip(x.text)}`).join('\n\n');
      const msgs = [...messages.filter((m) => m.role === 'system'), { role: 'user', content: `${T.round2}\n\n## ${T.q}\n${clip(q)}\n\n## ${T.a.replace('{name}', a.name)}\n${clip(a.text)}\n\n## ${T.others}\n${others}` }];
      try { const t = (await ask(a.id, msgs, ANSWER_TOKENS)).trim(); if (t) { a.round1 = a.text; a.text = t; } } catch (e) { if (e.name === 'AbortError') throw e; /* se conserva la primera respuesta */ }
      step('rebuttal', a.name);
    }));
    check();
  }
  ok = answers.filter((a) => a.text);

  // Respuesta final
  let final = '', note = '';
  if (ok.length === 1) { note = T.single.replace('{name}', ok[0].name); final = ok[0].text; }
  else {
    const body = `## ${T.q}\n${clip(lastUser(messages))}\n\n` + ok.map((a) => `## ${T.a.replace('{name}', a.name)}\n${clip(a.text)}`).join('\n\n');
    try { final = (await ask(judge, [{ role: 'system', content: T.judge }, { role: 'user', content: body }], FINAL_TOKENS)).trim(); }
    catch (e) { if (e.name === 'AbortError') throw e; note = T.judgeFailed.replace('{why}', why(e.message, L)); }
  }
  done = total - 1; step('final', deps.name(judge));          // si alguna IA falló, el avance igualmente termina en «n de n»
  return { text: format({ final, note, answers, cfg, judgeName: deps.name(judge) }, L), answers, used: ok.length, mode: cfg.mode };
}

function format({ final, note, answers, cfg, judgeName }, L) {
  const T = P[L], out = [];
  out.push(`${T.title[cfg.mode]} · ${answers.length} ${T.ais} · ${T.judgeLine.replace('{name}', judgeName)}`);
  if (note) out.push(note);
  if (final) out.push('', `${T.final}:`, final);
  out.push('', `— ${T.ind} —`);
  for (const a of answers) out.push('', `[${a.name}]`, a.text || `(${T.failed}: ${why(a.error, L)})`);
  return out.join('\n');
}

module.exports = { run, MODES, MAX_MEMBERS };
