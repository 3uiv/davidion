import test from 'node:test';
import assert from 'node:assert/strict';
import { NHS, buildNhs, nhsReady } from '../src/nhs.mjs';
import { TIERS, matchAnswer, shareText } from '../public/rules.mjs';

const prompt = word => { const p = NHS.find(p => p.q.toLowerCase().includes(word.toLowerCase())); assert.ok(p, word); return buildNhs('x', Array(7).fill(p)).prompts[0]; };
const suggests = (word, typed, expected) => {
  const p = prompt(word), m = matchAnswer(typed, p.answers);
  assert.ok(m, `"${typed}" should suggest ${expected}`);
  assert.equal(m.answer, expected, `"${typed}"`);
  assert.equal(m.correction, true, `"${typed}" should be a "did you mean" suggestion, not an instant answer`);
};

test('NHS Edition has enough prompts and every answer uses a real rarity', () => {
  assert.ok(nhsReady() && NHS.length >= 14);
  for (const p of NHS) for (const [tier, items] of Object.entries(p.a)) { assert.ok(TIERS[tier], tier); assert.ok(items.length); for (const i of items) assert.ok(i.answer); }
  assert.ok(Object.values(NHS).every(p => !JSON.stringify(p).includes('Rarity')));
});
test('first names, last names and titles all trigger "did you mean" suggestions', () => {
  suggests('football', 'Jace', 'Jace Jablonski'); suggests('football', 'DJ', 'Dekavion McGinty'); suggests('football', 'dj', 'Dekavion McGinty');
  suggests('football', 'QJ', 'Quincy Mclean'); suggests('football', 'Qj', 'Quincy Mclean'); suggests('football', 'jeff', 'Jeffery Clerkley');
  suggests('football', 'tryson', 'Tristian Martin'); suggests('football', 'Tristan', 'Tristian Martin'); suggests('football', 'Trystan', 'Trystan Cross');
  suggests('administrator', 'Mr Wesley', 'Donald Wesley Jr'); suggests('administrator', 'Mr. Wesley', 'Donald Wesley Jr'); suggests('administrator', 'Wesley', 'Donald Wesley Jr');
  suggests('administrator', 'Mrs Standley', 'Elizabeth Stanley'); suggests('administrator', 'Mrs. Williams', 'LeKeisha Williams');
  suggests('athletics employee', 'Coach Gates', 'Tommy Gates'); suggests('athletics employee', 'Mr.Edwards', 'Riley Edwards'); suggests('athletics employee', 'Barbary', 'Bryce Barbay');
  suggests('counselor', 'Mrs Trejo', 'Jennifer Trejo'); suggests('English teacher', 'Mrs. Gray', 'Stephanie Gray');
  suggests('fine arts', 'Fitzy', 'Stephanie FitzSimon'); suggests('fine arts', 'Fitz', 'Stephanie FitzSimon'); suggests('fine arts', 'Mrs Fitzsimon', 'Stephanie FitzSimon');
  suggests('mathematics', 'Smith', 'Chris Smith'); suggests('mathematics', 'Mr Smith', 'Chris Smith'); suggests('mathematics', 'Mrs Smith', 'Roxanne Smith'); suggests('mathematics', 'Mrs. Smith', 'Roxanne Smith');
  suggests('science teacher', 'Pitzer', 'Ted Pizter'); suggests('science teacher', 'Mr. Pitzer', 'Ted Pizter');
  suggests('Career and Technology', 'Boudreux', 'Erin Boudreaux'); suggests('Career and Technology', 'Mrs H', 'Felecia Hoelchele'); suggests('Career and Technology', 'Kupencheck', 'Micheal Kubacak');
  suggests('Career and Technology', 'Mrs Mcgil', 'Stacy McGuill'); suggests('Career and Technology', 'Mr Perez', 'Frank Perez Jr.');
  suggests('extracurricular', 'drill', 'Diamonettes'); suggests('extracurricular', 'dance', 'Diamonettes'); suggests('extracurricular', 'Agriculture', 'FFA');
  suggests('extracurricular', 'Pharmacy', 'HOSA'); suggests('extracurricular', 'physical therapy', 'HOSA'); suggests('extracurricular', 'public health', 'HOSA');
  suggests('extracurricular', 'FCA', 'Fellowship of Christian Athletes'); suggests('extracurricular', 'Christian Athletics', 'Fellowship of Christian Athletes');
  suggests('subject', 'PE', 'Physical Education (PE)');
});
test('the full name is accepted instantly, and two people sharing a name are never guessed between', () => {
  const p = prompt('football'); const m = matchAnswer('Jace Jablonski', p.answers); assert.equal(m.correction, false); assert.equal(m.tier, 'plankton');
  const soccer = prompt('soccer player');
  assert.equal(matchAnswer('Garcia', soccer.answers), null); assert.equal(matchAnswer('Jason', soccer.answers), null);
  suggests('soccer player', 'Hugo', 'Hugo Garcia');
});
test('rarities from the file are kept (including Uncharted)', () => {
  const tierOf = (word, typed) => matchAnswer(typed, prompt(word).answers).tier;
  assert.equal(tierOf('football', 'Mikai Myles'), 'uncharted'); assert.equal(tierOf('football', 'Langston Edwards'), 'krillion');
  assert.equal(tierOf('football', 'Trystan Cross'), 'tooclever'); assert.equal(tierOf('subject', 'Welding'), 'uncharted');
  assert.equal(TIERS.uncharted.secret, undefined);
});
test('secret rarities: Correct is +1000, Incorrect is -50, and both stay out of the visible ladder', () => {
  assert.equal(TIERS.correct.score, 1000); assert.equal(TIERS.incorrect.score, -50);
  assert.ok(TIERS.correct.secret && TIERS.incorrect.secret);
  const custom = [{ q: 'Name a test thing', a: { plankton: ['Plain'], correct: [{ answer: 'Jackpot', aliases: ['jp'] }], incorrect: ['Oops'] } }];
  const d = buildNhs('s', Array.from({ length: 7 }, () => custom[0]));
  const m = matchAnswer('jp', d.prompts[0].answers); assert.equal(m.answer, 'Jackpot'); assert.equal(m.tier, 'correct'); assert.equal(m.correction, true);
  assert.equal(TIERS[matchAnswer('Oops', d.prompts[0].answers).tier].score, -50);
  assert.equal(shareText(1, [{ score: 1000, tier: 'correct' }, { score: -50, tier: 'incorrect' }]).includes('/700'), false);
});
