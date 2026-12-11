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
