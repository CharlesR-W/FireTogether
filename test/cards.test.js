import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeCards, toTSV, fillStatement, cardFor, experimentCard, entriesOf, ANKI_HEADER } from '../src/game/cards.js';

const chapters = [
  { chapter: { n: 2 }, levels: [{ id: '2-1', notebook: [
    { id: '2-1-a', text: 'AMPA is {0}, NMDA is {1}.', blanks: [{ answer: 'fast', options: ['fast', 'slow'] }, { answer: 'slow', options: ['fast', 'slow'] }],
      card: { q: 'Which is faster, AMPA or NMDA?', a: 'AMPA (ms)\tvs NMDA' } },
    { id: '2-1-b', text: 'A cell uses {0} transmitter.', blanks: [{ answer: 'one', options: ['one', 'two'] }] },
  ] }] },
  { chapter: { n: 3 }, levels: [{ id: '3-4', notebook: [{ id: '3-4-a', text: 'x {0}', blanks: [{ answer: 'y', options: ['y'] }], card: { q: 'q', a: 'a' } }] }] },
];

test('only completed, not excluded statements become cards', () => {
  const cards = makeCards(chapters, { '2-1-a': true, '2-1-b': true, '3-4-a': true }, { exclude: ['2-1-b'] });
  assert.deepEqual(cards.map((c) => c.id), ['2-1-a', '3-4-a']);
  assert.equal(cards[0].tags, 'Biology::Neuro::FireTogether::Ch2');
  assert.equal(cards[1].tags, 'Biology::Neuro::FireTogether::Ch3');
  assert.deepEqual(makeCards(chapters, {}), []);
});

test('TSV has three clean columns', () => {
  const tsv = toTSV(makeCards(chapters, { '2-1-a': true }));
  assert.ok(tsv.startsWith(ANKI_HEADER));
  const rows = tsv.slice(ANKI_HEADER.length).trim().split('\n');
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].split('\t'), ['Which is faster, AMPA or NMDA?', 'AMPA (ms) vs NMDA', 'Biology::Neuro::FireTogether::Ch2']);
  assert.equal(toTSV([], { header: false }), '');
});

test('fill and fallback card', () => {
  const st = chapters[0].levels[0].notebook[1];
  assert.equal(fillStatement(chapters[0].levels[0].notebook[0], (x) => `[${x}]`), 'AMPA is [fast], NMDA is [slow].');
  assert.deepEqual(cardFor(st), { q: 'A cell uses ___ transmitter.', a: 'one' });
});

test('an observed experiment becomes a card after the level\'s statements', () => {
  const lv = { id: '3-4', notebook: [{ id: '3-4-a', text: 'x {0}', blanks: [{ answer: 'y', options: ['y'] }] }],
    experiment: { id: '3-4-x', question: 'Slower inhibition: the rhythm…', options: ['stops', 'slows'], answer: 1, card: { q: 'Longer GABA-A?', a: 'It slows' } } };
  const ch = [{ chapter: { n: 3 }, levels: [lv] }];
  assert.deepEqual(entriesOf(lv).map((e) => [e.kind, e.id]), [['statement', '3-4-a'], ['experiment', '3-4-x']]);
  assert.deepEqual(makeCards(ch, { '3-4-a': true }).map((c) => c.id), ['3-4-a']);
  const cards = makeCards(ch, { '3-4-a': true, '3-4-x': true });
  assert.deepEqual(cards[1], { id: '3-4-x', q: 'Longer GABA-A?', a: 'It slows', tags: 'Biology::Neuro::FireTogether::Ch3' });
  assert.deepEqual(makeCards(ch, { '3-4-x': true }, { exclude: ['3-4-x'] }), []);
  // without its own card: the question and the right option
  assert.deepEqual(experimentCard({ question: 'Q?', options: ['a', 'b'], answer: 0 }), { q: 'Q?', a: 'a' });
});

test('a told statement is marked, and left out of the export unless asked for', () => {
  const lv = { id: '6-1', notebook: [
    { id: '6-1-a', text: 'Seen {0}.', blanks: [{ answer: 'x' }] },
    { id: '6-1-b', text: 'Told {0}.', blanks: [{ answer: 'y' }], told: true },
  ] };
  const ch = [{ chapter: { n: 6 }, levels: [lv] }];
  assert.deepEqual(entriesOf(lv).map((e) => e.told), [false, true]);
  const nb = { '6-1-a': true, '6-1-b': true };
  assert.deepEqual(makeCards(ch, nb).map((c) => c.id), ['6-1-a']);
  assert.deepEqual(makeCards(ch, nb, { includeTold: true }).map((c) => c.id), ['6-1-a', '6-1-b']);
  assert.deepEqual(makeCards(ch, nb, { includeTold: true, exclude: ['6-1-b'] }).map((c) => c.id), ['6-1-a']);
});

test('toTSV quotes a field with a double quote and doubles the quotes inside', () => {
  const tsv = toTSV([{ q: '"Fire together" means {…}', a: 'wire\ttogether', tags: 't' }], { header: false });
  assert.equal(tsv, '"""Fire together"" means {…}"\twire together\tt\n');
});
