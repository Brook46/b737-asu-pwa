// Ask the manuals — the pure parts (no real manual text here: synthetic only).
//   node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';

const ch = await import('../manual-ask/modules/chunk.js');

const PAGE = `AIR SYSTEMS
Pack Operation
The packs supply conditioned air to the cabin and flight deck. Each pack is controlled by its own switch on the overhead panel.
With both packs off, the cabin is ventilated by the recirculation fans only and pressurization is lost gradually.
Isolation Valve
The isolation valve separates the left and right bleed ducts. It closes automatically when both pack switches are on.
Copyright The Example Company
2.20.4`;

test('page label from the footer, heading from the page', () => {
  assert.equal(ch.pageLabel(PAGE), '2.20.4');
  assert.equal(ch.pageLabel('NP.21.4\nNormal procedures text'), 'NP.21.4');
  assert.equal(ch.pageLabel('Wind 7.20 knots\nno label here'), '', 'a bare number is not a label');
  assert.ok(ch.isHeading('AIR SYSTEMS'));
  assert.ok(!ch.isHeading('Pack Operation'));
  assert.ok(!ch.isHeading('Copyright The Example Company'));
});

test('passages stay within the page and carry section and label', () => {
  const ps = ch.buildPassages([{ pageNum: 5, text: PAGE }, { pageNum: 6, text: 'More about the packs and the isolation valve.\n2.20.5' }], { fileId: 'f1', manual: 'FCOM' });
  assert.ok(ps.length >= 2);
  assert.ok(ps.every(p => p.section === 'AIR SYSTEMS'), 'heading carries over to the next page');
  assert.equal(ps[0].label, '2.20.4');
  assert.equal(ps.at(-1).page, 6);
  assert.equal(ps.at(-1).label, '2.20.5');
  assert.ok(ps.every(p => p.text.split(/\s+/).length <= 230));
});

test('long text splits into ~220-word passages', () => {
  const long = Array.from({ length: 60 }, (_, i) => `Sentence number ${i} about the hydraulic system pressure and the standby pump.`).join(' ');
  const parts = ch.splitPage(long);
  assert.ok(parts.length >= 2);
  assert.ok(parts.every(p => p.split(/\s+/).length <= 230));
});

test('best sentence for the result line', () => {
  const s = ch.bestSentence(PAGE.replace(/\n/g, ' '), ['both', 'packs', 'off']);
  assert.match(s, /both packs off/);
});

// ---- Precision and the answer (synthetic text only) ----
const rank = await import('../manual-ask/modules/rank.js');
import { createRequire } from 'node:module';
const MiniSearch = createRequire(import.meta.url)('../manual-ask/vendor/minisearch.min.js');
const search = await import('../manual-ask/modules/search.js');
search.useMiniSearch(MiniSearch);

const P = (id, page, section, text, label = '') => ({ id, fileId: 'f', manual: 'FCOM', page, label, section, text });
const CORPUS = [
  P('a', 10, 'AIR SYSTEMS', 'With both packs off, the cabin is ventilated by the recirculation fans only and pressurization is lost gradually. The crew should descend to a lower altitude when both packs are inoperative and cabin altitude cannot be kept. Each pack is controlled by its own switch on the overhead panel and supplied by bleed air from its engine.', '2.20.4'),
  P('b', 11, 'AIR SYSTEMS', 'The isolation valve separates the left and right bleed ducts. It closes automatically when both pack switches are on and opens when a pack switch is set to high with the other one off. The valve position is shown on the overhead panel by a light.', '2.20.5'),
  P('c', 2, 'CONTENTS', 'Packs ........ 2.20.4 Isolation valve ........ 2.20.5 Bleed air ........ 2.20.6 Pressurization ........ 2.30.1 Packs off ........ 2.20.4 Recirculation fans ........ 2.20.7', ''),
  P('d', 40, 'HYDRAULICS', 'The standby hydraulic system is used when system A or B pressure is lost. The standby pump is electrically driven and powers the rudder, the thrust reversers and the leading edge devices. The system is pressurized when the alternate flaps switch is armed.', '3.10.2'),
  P('e', 55, 'ELECTRICAL', 'The APU generator can supply both transfer buses on the ground. In flight the APU generator can supply one bus. The battery provides standby power when all generators are lost, and the crew should land at the nearest suitable airport.', '6.10.1'),
];

test('question words are dropped, plurals folded', () => {
  assert.deepEqual(rank.queryTerms('What happens if both packs are off?'), ['both', 'pack', 'off']);
  assert.equal(rank.stem('switches'), 'switch');
  assert.equal(rank.stem('batteries'), 'battery');
  assert.equal(rank.stem('bus'), 'bus');
  assert.ok(rank.tocLike(CORPUS[2].text), 'a contents page is recognised');
  assert.ok(!rank.tocLike(CORPUS[0].text));
});

test('a question finds its page first, without unrelated pages', async () => {
  await search.build(CORPUS);
  const r = search.search('what happens if both packs are off');
  assert.equal(r[0].passage.id, 'a');
  assert.ok(!r.some(h => h.passage.id === 'd' || h.passage.id === 'e'), 'hydraulics / electrical not shown');
  assert.ok(!r.slice(0, 2).some(h => h.passage.id === 'c'), 'the contents page is not on top');
  const iso = search.search('isolaton valve');          // a typo
  assert.equal(iso[0].passage.id, 'b');
  assert.equal(search.search('standby pump')[0].passage.id, 'd');
  assert.deepEqual(search.search('what is the'), [], 'only question words: nothing');
});

test('the answer quotes the manual with its source, and the quote is found on the page', async () => {
  await search.build(CORPUS);
  const r = search.search('both packs off');
  const pts = rank.insight(r);
  assert.ok(pts.length >= 1);
  assert.match(pts[0].quote, /both packs off/);
  assert.equal(r[pts[0].source].passage.id, 'a');
  // Page words as pdf.js gives them, split in items.
  const items = ['AIR SYSTEMS', 'Pack Operation', 'With both packs off, the cabin is', 'ventilated by the recirculation fans only and', 'pressurization is lost gradually. The crew should'];
  const words = items.flatMap((s, item) => rank.tokenize(s).map(w => ({ w, item })));
  const span = rank.locate(words, pts[0].quote);
  assert.ok(span, 'located');
  const its = new Set(words.slice(span[0], span[1]).map(x => x.item));
  assert.ok(its.has(2) && its.has(3) && !its.has(0), 'yellow on the quote lines only');
});

// ---- Hebrew and the AI's answer (synthetic; no model runs here) ----
const heb = await import('../manual-ask/modules/hebrew.js');
const ans = await import('../manual-ask/modules/answer.js');

test('a Hebrew question becomes the manual’s English words', async () => {
  assert.ok(heb.isHebrew('מה קורה'));
  const t = heb.toEnglish('מה קורה כששני הפקים כבויים?');
  assert.match(t.english, /both packs|pack/);
  assert.match(t.english, /off/);
  assert.equal(heb.toEnglish('נחיתה ברוח צד').english.includes('crosswind'), true, 'two-word term, prefix ב');
  assert.match(heb.toEnglish('והמנוע').english, /engine/, 'prefixes peeled');
  assert.match(heb.toEnglish('אש ב-APU').english, /fire/);
  await search.build(CORPUS);
  const r = search.search(heb.toEnglish('מה קורה כששני הפקים כבויים?').english);
  assert.equal(r[0].passage.id, 'a');
  // Hebrew text in a manual is indexed too (prefixes folded).
  assert.deepEqual(rank.tokenize('המנוע כבה'), ['המנוע', 'כבה']);
  assert.equal(rank.stem('המנוע'), rank.stem('מנוע'.length > 3 ? 'ומנוע' : 'מנוע'));
});

test('the AI gets only the numbered sources; its [n] become references', () => {
  const m = ans.messages('What if both packs are off?', [{ manual: 'FCOM', label: '2.20.4', section: 'AIR SYSTEMS', text: 'With both packs off…' }]);
  assert.equal(m.length, 4, 'rules, one worked example, the question');
  assert.match(m[0].content, /ONLY the numbered excerpts/);
  assert.match(m.at(-1).content, /\[1\] FCOM 2\.20\.4 — AIR SYSTEMS\nWith both packs off/);
  assert.match(m.at(-1).content, /Question: What if both packs are off\?$/);
  assert.match(ans.messages('מה קורה?', [])[0].content, /answer in Hebrew/);
  const btn = (i) => `<b data-r="${i}"></b>`;
  const html = ans.citeHtml('Pressurization is lost gradually [1]. Descend [2, 3]. Ignore [9]. <script>', 2, btn);
  assert.match(html, /gradually <b data-r="0"><\/b>\./);
  assert.match(html, /Descend <b data-r="1"><\/b>\./, 'only 1..max kept');
  assert.ok(!/data-r="8"/.test(html) && !/<script>/.test(html), 'out-of-range and markup dropped');
  assert.match(ans.citeHtml('Steps:\n- One [1]\n- Two [2]', 2, btn), /<ul><li>One/);
  assert.equal(ans.speakable('Lost gradually [1]. **Descend** [2, 3].'), 'Lost gradually. Descend.');
});

test('sentences without a reference get the source they come from', () => {
  const srcs = [{ text: 'With both packs off, the cabin is ventilated by the recirculation fans only and pressurization is lost gradually.' }, { text: 'The isolation valve separates the left and right bleed ducts.' }];
  const out = ans.attachCites('[1] [2]\n- If both packs are off, the cabin is ventilated by the recirculation fans only.\n- The isolation valve separates the bleed ducts.\n- Have a nice flight.', srcs);
  assert.ok(!/^\[1\] \[2\]/.test(out), 'bare numbers line removed');
  assert.match(out, /recirculation fans only \[1\]\./);
  assert.match(out, /bleed ducts \[2\]\./);
  assert.match(out, /nice flight\.$/m, 'unsupported sentence gets no number');
});

test('a reference put in front of a sentence moves after it', () => {
  const out = ans.attachCites('[1] The isolation valve separates the left and right bleed ducts.', [{ text: 'x' }, { text: 'The isolation valve separates the left and right bleed ducts.' }]);
  assert.equal(out, 'The isolation valve separates the left and right bleed ducts [2].');
});

test('page furniture is learnt and never quoted; the AI reads only the relevant sentences', () => {
  const furn = 'Boeing 737 Operations Manual Example Airline.';
  const ps = Array.from({ length: 10 }, (_, i) => ({ text: `${furn} Unrelated page ${i} talks about the galley and coffee maker settings for the cabin crew.` }));
  ps.push({ text: `${furn} With both packs off, the cabin is ventilated by the recirculation fans only. Pressurization is lost gradually. The galley chiller is not affected. Coffee makers work normally.` });
  assert.ok(rank.learnBoilerplate(ps) >= 1);
  const f = rank.focus(ps.at(-1).text, ['both', 'pack', 'off']);
  assert.ok(!f.includes('Operations Manual'), 'the running header is gone');
  assert.match(f, /^With both packs off/);
  assert.ok(!/Coffee makers/.test(f), 'unrelated sentences left out');
  assert.ok(!rank.bestQuote(ps.at(-1).text, ['manual']).includes('Operations Manual'));
  rank.learnBoilerplate([]);
});

test('AI: NOT_FOUND is understood, made-up sentences dropped, Hebrew kept', () => {
  assert.ok(ans.notFound('NOT_FOUND'));
  assert.ok(!ans.notFound('The valve closes [1].'));
  const srcs = [{ text: 'The isolation valve separates the left and right bleed ducts.' }];
  const out = ans.attachCites('The isolation valve separates the bleed ducts. Pilots should always consult the airline training department for guidance.', srcs);
  assert.match(out, /bleed ducts \[1\]\./);
  assert.ok(!/training department/.test(out), 'unsupported sentence dropped');
  assert.match(ans.attachCites('השסתום מפריד בין הצינורות.', srcs), /השסתום/);
  assert.match(ans.messages('q', [])[0].content, /first sentence answers the question directly/);
});

test('an echoed excerpt title is not part of the answer', () => {
  const out = ans.attachCites('FCOM 2.20.5 — AIR SYSTEMS\nThe isolation valve closes when both pack switches are ON [1].', [{ text: 'x' }]);
  assert.equal(out, 'The isolation valve closes when both pack switches are ON [1].');
});

test('a long, complex question still finds its pages', async () => {
  await search.build(CORPUS);
  const r = search.search('Can you explain what happens to the pressurization and the recirculation fans when both packs are inoperative during cruise?');
  assert.ok(r.length >= 1, 'not empty');
  assert.equal(r[0].passage.id, 'a');
  assert.ok(!r.some(h => h.passage.id === 'd'), 'hydraulics not shown');
});

test('the pilot’s words find the manual’s words (gear question, synthetic page)', async () => {
  const C2 = [...CORPUS,
    P('g', 70, 'LANDING GEAR', 'Landing gear transfer unit. Hydraulic system A normally raises the landing gear. If the No. 1 engine RPM drops below a set value while airborne with the gear lever UP, the transfer unit supplies the fluid volume needed for gear retraction from hydraulic system B.', '14.20.3'),
    P('h', 71, 'ENGINE', 'Engine failure on takeoff: maintain directional control with rudder and continue the takeoff when above V1.', '7.10.1'),
  ];
  await search.build(C2);
  const r = search.search('After takeoff, engine number 1 failure, what happens to the hydraulic when I retract the landing gear?');
  assert.ok(r.length, 'an answer, not nothing');
  assert.equal(r[0].passage.id, 'g', 'the transfer unit page first');
  // The AI's rewordings, merged with the plain search.
  assert.deepEqual(ans.parseQueries('1. landing gear transfer unit\n- "hydraulic system B"\nengine failure after V1'), ['landing gear transfer unit', 'hydraulic system B', 'engine failure after V1']);
  const fused = search.fuse([search.search('engine failure takeoff'), search.search('landing gear transfer unit'), search.search('hydraulic system B gear retraction')]);
  assert.equal(fused[0].passage.id, 'g', 'found by more searches → first');
  assert.ok(rank.likeAny('raise', 'retract') && rank.likeAny('loss', 'failure'));
});

// v24 — the answer box: clean answer, the right reference, the right sentence lit.
test('locate lights the sentence that matches, not an earlier one sharing common words', () => {
  const page = 'The valve opens when the switch is ON and the duct has pressure. Electrical power is needed to open the valve. ' +
    'The isolation valve closes automatically when both packs are switched OFF and the APU bleed valve is open.';
  const words = rank.tokenize(page).map((w, i) => ({ w, item: i }));
  const span = rank.locate(words, 'The isolation valve closes automatically when both packs are switched OFF.');
  assert.ok(span);
  const lit = words.slice(span[0], span[1]).map(x => x.w).join(' ');
  assert.match(lit, /^the isolation valve closes/);
});
test('support finds the page sentence behind an answer sentence', () => {
  const text = 'The transfer unit supplies the volume of fluid needed to raise the landing gear at the normal rate. It operates when system B engine-driven pump pressure drops. The brakes use system B.';
  assert.match(rank.support(text, 'If engine No. 1 fails, the transfer unit gives the fluid to raise the gear.'), /transfer unit supplies/);
});
test('quotes come without revision, dates or document numbers', () => {
  assert.equal(rank.cleanQuote('The pack valve closes. Revision 57 D6-27370-858-ELA 05/15/2025'), 'The pack valve closes.');
});
test('usedSources lists the cited sources in order with what they back', () => {
  const u = ans.usedSources('The standby supply takes over [2]. The light comes on below 1,000 psi [1][2].');
  assert.deepEqual(u.map(x => x.n), [1, 0]);
  assert.match(u[0].said, /standby supply/);
});
test('"No. 1" does not end a sentence', () => {
  assert.equal(rank.sentences('If the No. 1 engine fails, the transfer unit works. Next.').length, 2);
});
test('the highlight starts at the quote\'s first word', () => {
  const page = 'Hydraulic system A normally raises the gear. If the No. 1 engine RPM drops, the transfer unit supplies the fluid. It works automatically.';
  const words = rank.tokenize(page).map((w, i) => ({ w, item: i }));
  const span = rank.locate(words, 'If the No. 1 engine RPM drops, the transfer unit supplies the fluid.');
  assert.equal(words.slice(span[0], span[1]).map(x => x.w).join(' '), 'if the no 1 engine rpm drops the transfer unit supplies the fluid');
});
test('a heading glued to its own sentence is said once', () => {
  assert.equal(rank.cleanQuote('Engine Failure Recognition Engine failure recognition is done by the PF.'), 'Engine failure recognition is done by the PF.');
  assert.equal(rank.dedupe('both packs off'), 'both packs off');
});
test('the AI saying the same sentence twice shows it once', () => {
  const out = ans.attachCites('Engine failure recognition is done by the PF [1].\nEngine failure recognition is done by the PF [1].\nThe PM confirms [1].', [{ text: 'Engine failure recognition is done by the PF. The PM confirms.' }]);
  assert.equal(out.match(/recognition/g).length, 1);
  assert.match(out, /PM confirms/);
});

// v31 — online AI with the pilot's own key (fake provider, no network).
test('online: models ranked, answer streamed, key never needed in the code', async () => {
  const mem = {};
  globalThis.localStorage ??= { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
  const real = globalThis.fetch;
  globalThis.fetch = async (url, opt) => {
    if (/\/models\?/.test(url)) return new Response(JSON.stringify({ models: [
      { name: 'models/gemini-1.5-pro', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-2.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] }] }));
    assert.equal(opt.headers['x-goog-api-key'], 'TEST-KEY');
    assert.ok(!url.includes('TEST-KEY'), 'key not in the URL');
    const body = JSON.parse(opt.body);
    assert.match(body.contents.at(-1).parts[0].text, /Question: why/);
    return new Response('data: {"candidates":[{"content":{"parts":[{"text":"The pump stops "}]}}]}\n\ndata: {"candidates":[{"content":{"parts":[{"text":"[1]."}]}}]}\n\n');
  };
  try {
    const online = await import('../manual-ask/modules/online.js');
    const models = await online.listModels('gemini', 'TEST-KEY');
    assert.equal(models[0], 'gemini-2.5-flash');
    assert.ok(!models.some(m => /embedding/.test(m)));
    online.setSettings({ provider: 'gemini', key: 'TEST-KEY', model: models[0], on: true });
    assert.ok(online.ready());
    let seen = '';
    const out = await online.write('why', [{ manual: 'FCOM', label: '9.9', section: 'X', text: 'The pump stops.' }], (t) => { seen = t; });
    assert.equal(out, 'The pump stops [1].'); assert.equal(seen, out);
  } finally { globalThis.fetch = real; }
});
test('online: Gemini thinking kept short, and an empty reply says why instead of showing nothing', async () => {
  const real = globalThis.fetch; let body;
  globalThis.fetch = async (url, opt) => { body = JSON.parse(opt.body); return new Response('data: {"candidates":[{"content":{"parts":[]},"finishReason":"MAX_TOKENS"}]}\n\n'); };
  try {
    const online = await import('../manual-ask/modules/online.js');
    online.setSettings({ provider: 'gemini', key: 'TEST-KEY', model: 'gemini-2.5-flash', on: true });
    await assert.rejects(online.write('why', [{ manual: 'FCOM', text: 'x' }], () => {}), /no answer \(max tokens\)/);
    assert.deepEqual(body.generationConfig.thinkingConfig, { thinkingBudget: 0 });
    assert.equal(body.generationConfig.maxOutputTokens, undefined);
  } finally { globalThis.fetch = real; }
});
test('online: a silent model gives up in seconds, a busy one is tried on the next model', async () => {
  const real = globalThis.fetch;
  const online = await import('../manual-ask/modules/online.js');
  const keep = { ...online.LIMITS };
  Object.assign(online.LIMITS, { first: 80, gap: 80, total: 300, qFirst: 80, qTotal: 150 });
  try {
    // Never answers: the fetch only ends when aborted.
    globalThis.fetch = (url, opt) => new Promise((_, rej) => opt.signal.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))));
    online.setSettings({ provider: 'gemini', key: 'TEST-KEY', model: 'gemini-2.5-flash', models: ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-pro'], on: true });
    const t0 = Date.now();
    await assert.rejects(online.queries('why'), /no reply in time/);
    assert.ok(Date.now() - t0 < 400, 'query rewrite: one try only');
    // 503 on Flash → Flash-Lite answers; never the slow Pro.
    const asked = [];
    globalThis.fetch = async (url) => {
      asked.push(url.match(/models\/([^:]+)/)[1]);
      if (asked.length === 1) return new Response('{"error":{"message":"overloaded"}}', { status: 503 });
      return new Response('data: {"candidates":[{"content":{"parts":[{"text":"OK [1]."}]}}]}\n\n');
    };
    let retried = '';
    const out = await online.write('why', [{ manual: 'FCOM', text: 'x' }], () => {}, null, (m) => { retried = m; });
    assert.equal(out, 'OK [1].');
    assert.deepEqual(asked, ['gemini-2.5-flash', 'gemini-2.5-flash-lite']);
    assert.equal(retried, 'gemini-2.5-flash-lite');
    // A refused key is not retried.
    asked.length = 0;
    globalThis.fetch = async (url) => { asked.push(url); return new Response('{"error":{"message":"API key not valid"}}', { status: 400 }); };
    await assert.rejects(online.write('why', [{ manual: 'FCOM', text: 'x' }], () => {}));
    assert.equal(asked.length, 2, 'a 400 is tried once more only without the thinking setting');
  } finally { globalThis.fetch = real; Object.assign(online.LIMITS, keep); }
});
test('an online model’s own wording is kept (no sentence dropped)', () => {
  const src = [{ text: 'The transfer unit supplies fluid for gear retraction from system B when engine No. 1 RPM drops.' }];
  const said = 'Pilots should always brief carefully before every single departure in poor weather.';
  assert.equal(ans.attachCites(said, src, { drop: true }), '');
  assert.match(ans.attachCites(said, src, { drop: false }), /brief carefully/);
});

// v36 — search both languages; never only page links.
test('an English question also gets its Hebrew words (for a Hebrew OM A)', async () => {
  const heb = await import('../manual-ask/modules/hebrew.js');
  const h = heb.toHebrew('Engine fire on both packs?');
  assert.match(h, /אש במנוע|מנוע/);
  assert.match(h, /שני הפקים|פק/);
  assert.equal(heb.toHebrew('zzz qqq'), '');
  assert.match(heb.toEnglish('אש במנוע').english, /engine fire/);
});
test('no strict quote → the closest sentence still shows', async () => {
  const rank = await import('../manual-ask/modules/rank.js');
  const terms = rank.queryTerms('what happens to cabin pressure with both packs off');
  const r = [{ passage: { text: 'With both packs off the cabin altitude rises slowly. The recirculation fans keep running.' }, cover: 0.5, terms }];
  assert.equal(rank.insight(r).length, 0);
  assert.ok(rank.insight(r, { min: 0.34 }).length >= 1);
});
