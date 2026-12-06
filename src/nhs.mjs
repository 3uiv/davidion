// NHS Edition question set. Waiting for the content: add prompts to the NHS list below.
//
// Format (one object per prompt):
//   { q: 'Name a ...', a: { plankton: ['most common answers'], tooclever: [...], schooler: [...], rare: [...], deepcut: [...], krillion: [...] } }
// Tiers run from most common to rarest: plankton, tooclever, schooler, rare, deepcut, krillion.
// An answer can be a plain string, or { answer: 'Name', aliases: ['other spelling'], quip: 'optional one-liner' }.
// Each NHS dive picks 7 different prompts at random, so add 7 or more. Until then the button shows "coming soon".
import { makeRandom } from './pool.mjs';

export const NHS = [];

export const NHS_SOURCE = 'Davidion NHS Edition';
export const nhsReady = (list = NHS) => list.length >= 7;

export function buildNhs(seed, list = NHS) {
  const rand = makeRandom('nhs' + seed), order = list.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  return { date: `n-${seed}`, dayNumber: 0, source: NHS_SOURCE, unlimited: true, nhs: true, prompts: order.slice(0, 7).map((i, n) => ({
    id: `n${n + 1}`, text: list[i].q,
    answers: Object.entries(list[i].a).flatMap(([tier, items]) => items.map(x => typeof x === 'string' ? { answer: x, tier } : { ...x, tier })),
  })) };
}
