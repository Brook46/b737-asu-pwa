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
