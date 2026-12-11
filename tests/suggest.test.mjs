import test from 'node:test';
import assert from 'node:assert/strict';
import { matchAnswer } from '../public/rules.mjs';

const answers = [
  { answer: 'Wagyu beef', tier: 'plankton' }, { answer: 'Kagoshima wagyu', tier: 'deepcut' },
  { answer: 'Black pepper', tier: 'plankton' }, { answer: 'Black truffle', tier: 'rare' },
  { answer: 'The Beatles', tier: 'plankton' }, { answer: 'If Beale Street', tier: 'deepcut' }, { answer: 'Caviar', tier: 'plankton' },
];
test('the first word of a two-word answer gives a "did you mean" suggestion', () => {
  const m = matchAnswer('wagyu', answers);
  assert.equal(m.answer, 'Wagyu beef'); assert.equal(m.correction, true);
  assert.equal(matchAnswer('Wagyu beef', answers).correction, false);
});
test('simple words and shared first words never produce a suggestion', () => {
  assert.equal(matchAnswer('the', answers), null);
  assert.equal(matchAnswer('if', answers), null);
  assert.equal(matchAnswer('black', answers), null);   // Black pepper and Black truffle: no guessing between them
});

const pick = (typed, list) => matchAnswer(typed, list.map(answer => ({ answer, tier: 'rare' })));
test('obvious shortenings trigger a suggestion in both directions, for one or many words', () => {
  for (const [typed, answer] of [['hippo', 'Hippopotamus'], ['Hippopotamus', 'Hippo'], ['mario bros', 'Mario Brothers'], ['Mario Brothers', 'Mario Bros'],
    ['the pygmy hippo', 'The Pygmy Hippopotamus'], ['pygmy hippopotamus', 'Pygmy Hippo'], ['govt', 'Government']]) {
    const m = pick(typed, [answer, 'Something else']);
    assert.equal(m?.answer, answer, typed); assert.equal(m.correction, true, typed);
  }
});
test('a missing "the" (or other small word) still suggests the full answer', () => {
  const m = pick('democratic republic of the congo', ['The Democratic Republic of the Congo', 'Republic of the Congo']);
  assert.equal(m.answer, 'The Democratic Republic of the Congo'); assert.equal(m.correction, true);
  assert.equal(pick('beatles', ['The Beatles', 'Rolling Stones']).answer, 'The Beatles');
  assert.equal(pick('the congo', ['Congo']).answer, 'Congo');
});
test('unrelated words and ambiguous shortenings stay unmatched', () => {
  assert.equal(pick('rat', ['Rabbit', 'Raccoon']), null);
  assert.equal(pick('hippo', ['Hippopotamus', 'Hippogriff']), null);       // two answers fit: no guessing
  assert.equal(pick('mario cart', ['Mario Brothers']), null);
  assert.equal(pick('the', ['The Beatles']), null);
});

test('plural and singular forms trigger a suggestion in both directions', () => {
  assert.equal(pick('shipleys', ['Shipley Do-Nuts', 'Krispy Kreme']).answer, 'Shipley Do-Nuts');
  assert.equal(pick('shipleys', ['Shipley Do-Nuts']).correction, true);
  for (const [typed, answer] of [['cat', 'Cats'], ['cats', 'Cat'], ['boxes', 'Box'], ['city', 'Cities'], ['wolves', 'Wolf'], ['women', 'Woman'],
    ['pygmy hippos', 'Pygmy Hippo'], ['red pandas', 'Red Panda'], ['donut shop', 'Donut Shops']]) {
    const m = pick(typed, [answer, 'Something else']);
    assert.equal(m?.answer, answer, typed); assert.equal(m.correction, true, typed);
  }
  assert.equal(pick('bus', ['Bu']), null);          // "bus" is not "bu" + s
});
