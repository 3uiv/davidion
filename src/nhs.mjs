// NHS Edition question set (Navasota High School).
//
// Each prompt is { q, a: { tier: [answers] } }. An answer is a plain string, or { answer, aliases, quip }.
// Tiers: plankton, tooclever, schooler, uncharted, rare, deepcut, krillion
//   plus two SECRET tiers: correct (+1000 points) and incorrect (-50 points).
//   To use a secret tier just list an answer under it, e.g.  a: { correct: ['Some Answer'], incorrect: [...] }
// Anything in `aliases` is a "did you mean" suggestion: the player types it, Davidion offers the full answer,
// and they press enter to accept. Every person also gets their first name and last name suggested automatically.
import { makeRandom } from './pool.mjs';
import { normalize } from '../public/rules.mjs';

const SUFFIX = /^(jr\.?|sr\.?|ii|iii)$/i;
const key = normalize;

// A person. opts: titles (['Mr'], ['Mrs','Coach'] ...), first/last (set false to skip that automatic suggestion), also (extra spellings)
function person(name, titles = [], opts = {}) {
  const answer = name.replace(/\s*,\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const parts = answer.split(' '), first = parts[0], last = opts.last || parts.filter(p => !SUFFIX.test(p)).at(-1);
  const aliases = [];
  if (opts.first !== false) aliases.push(first);
  if (opts.last !== false) aliases.push(last);
  for (const t of titles) aliases.push(`${t} ${last}`);
  aliases.push(...(opts.also || []));
  return { answer, aliases };
}
const thing = (answer, ...aliases) => ({ answer, aliases });
const group = (rows) => {            // rows: [tier, item][]  ->  { tier: [items] }
  const out = {};
  for (const [tier, item] of rows) (out[tier] ||= []).push(item);
  return out;
};
// An alias that would point at two different answers in one question is ambiguous, so it is dropped
// (for example "Garcia" when two players share that last name).
function disambiguate(prompt) {
  const items = Object.values(prompt.a).flat(), owners = new Map();
  for (const item of items) for (const k of new Set([key(item.answer), ...item.aliases.map(key)])) owners.set(k, (owners.get(k) || new Set()).add(item));
  for (const item of items) item.aliases = [...new Set(item.aliases)].filter(al => key(al) !== key(item.answer) && owners.get(key(al)).size === 1);
  return prompt;
}
const P = (q, rows) => disambiguate({ q, a: group(rows) });
const [Mr, Mrs, Coach] = ['Mr', 'Mrs', 'Coach'];

export const NHS = [
  P('Name a Navasota High School (NHS) football player', [
    ['plankton', person('Jace Jablonski')], ['plankton', person('Dekavion McGinty', [], { also: ['DJ'] })],
    ['schooler', person('Evan Magallon')], ['uncharted', person('Mikai Myles')],
    ['rare', person('Quincy Mclean', [], { also: ['QJ'] })], ['schooler', person('Jayden Spriggs')],
    ['deepcut', person('Jabrell Joyce')], ['deepcut', person('Khelton Hunt')], ['rare', person('Silas Spinks')],
    ['uncharted', person('Jeffery Clerkley', [], { also: ['Jeff', 'Jeff Clerkley'] })],
    ['deepcut', person('Tristian Martin', [], { also: ['Tryson', 'Tryson Martin', 'Tristan', 'Tristan Martin', 'Tristen', 'Tristin', 'Tryston', 'Trison', 'Tristion'] })],
    ['deepcut', person('Jose Luna')], ['krillion', person('Langston Edwards')], ['deepcut', person('Johnny Ruvalcaba')],
    ['rare', person('Mason Warren')], ['deepcut', person('Davyn Torres')], ['tooclever', person('Trystan Cross')],
    ['deepcut', person('Hugo Garcia')], ['rare', person('Jaydon Thomas')],
  ]),
  P('Name an intelligent or intellectually capable NHS (Navasota High School) student', [
    ['correct', person('David Davis')],
    ['plankton', person('Kiano Varges')], ['rare', person('Avery Stevens')],
    ['incorrect', person('Lucas Smith', [], { also: ['JP'] })], ['incorrect', person('Bentley Flores')],
    ['tooclever', person('Naomi Munoz')], ['krillion', person('Kirby Caldwell')], ['rare', person('John Arbuckle')],
    ['uncharted', person('Isaiahs Meza', [], { also: ['Isaiah', 'Isaiah Meza'] })], ['deepcut', person('Harlym Perkins')],
    ['schooler', thing('Yonathan')], ['schooler', person('Jayden Rodriguez')], ['uncharted', thing('Corbin')],
    ['rare', person('Tyler Green')], ['schooler', person('Daniel Suara')], ['krillion', person('Luis Cruz')],
  ]),
  P('Name a school subject, class or course that NHS (Navasota High School) offers', [
    ['plankton', thing('Math', 'Mathematics')], ['plankton', thing('Reading')], ['plankton', thing('Science')], ['plankton', thing('History')],
    ['uncharted', thing('Engineering')], ['rare', thing('Physics')], ['uncharted', thing('Chemistry')], ['krillion', thing('Robotics')],
    ['rare', thing('Culinary Arts', 'Culinary')], ['tooclever', thing('Spanish')],
    ['rare', thing('Government and Economics', 'Government', 'Economics', 'Gov', 'Econ')], ['deepcut', thing('Floral Design', 'Floral')],
    ['rare', thing('Geometry')], ['rare', thing('Calculus')], ['schooler', thing('Algebra')], ['rare', thing('Algebra II', 'Algebra 2', 'Algebra two')],
    ['schooler', thing('Biology')], ['deepcut', thing('Environmental Science', 'Environmental')], ['schooler', thing('Geography')],
    ['uncharted', thing('U.S. History', 'US History', 'United States History')], ['schooler', thing('World History')], ['plankton', thing('Art')],
    ['schooler', thing('Theatre Arts', 'Theater Arts', 'Theatre', 'Theater')], ['tooclever', thing('Agriculture', 'Ag')],
    ['schooler', thing('Dollars and Sense')], ['tooclever', thing('Physical Education (PE)', 'Physical Education', 'PE', 'P.E.')],
    ['tooclever', thing('Athletics')], ['deepcut', thing('Yearbook')], ['uncharted', thing('Welding')], ['deepcut', thing('Child Development')],
    ['rare', thing('Anatomy')], ['rare', thing('Forensics')],
  ]),
  P('Name an NHS (Navasota High School) administrator', [
    ['plankton', person('Donald Wesley Jr', [Mr])],
    ['schooler', person('Elizabeth Stanley', [Mrs], { also: ['Standley', 'Mrs Standley'] })],
    ['uncharted', person('LeKeisha Williams', [Mrs])], ['tooclever', person('Nikki Robinson', [Mrs])], ['rare', person('Robert Hagan', [Mr])],
  ]),
  P('Name an NHS (Navasota High School) athletics employee', [
    ['schooler', person('Tommy Gates', [Mr, Coach])], ['uncharted', person('Trey Allen', [Mr, Coach])],
    ['rare', person('Alysia Pennartz', [Mrs, Coach])], ['rare', person('Kayleigh Pringle', [Mrs, Coach])],
    ['schooler', person('Lucas Snoe', [Mr, Coach])], ['uncharted', person('Riley Edwards', [Mr, Coach])],
    ['tooclever', person('Christopher Randolph', [Mr, Coach])], ['rare', person('Grant Glendening', [Mr, Coach])],
    ['plankton', person('Lee Lipscomb', [Mr, Coach])], ['rare', person('Mason Pruitt', [Mr, Coach])],
    ['krillion', person('Dakota Davila', [Mr, Coach])], ['deepcut', person('Nikki Robinson', [Mrs, Coach])],
    ['rare', person('Ian Day', [Mr, Coach])], ['plankton', person('Johnny Jernigan', [Mr, Coach])],
    ['rare', person('Bryce Barbay', [Mr, Coach], { also: ['Barbary'] })], ['deepcut', person('Chase Copeland', [Mr, Coach])],
    ['rare', person('Marcos Solis', [Mr, Coach])],
  ]),
  P('Name a counselor at NHS (Navasota High School)', [
    ['plankton', person('Jennifer Trejo', [Mrs])], ['plankton', person('Stacy Holliman', [Mrs])],
    ['deepcut', person('Meggan Allen', [Mrs])], ['krillion', person('Laura Mendez', [Mrs])],
  ]),
  P('Name an English teacher at NHS (Navasota High School)', [
    ['rare', person('Cornelia Wilson', [Mrs])], ['deepcut', person('Kaycee Gates', [Mrs])], ['schooler', person('Michael Darmitzel', [Mr])],
    ['plankton', person('Nichole Perrault', [Mrs])], ['tooclever', person('Rusel Smith', [Mr])], ['uncharted', person('Sherry Bean', [Mrs])],
    ['krillion', person('Stephanie Gray', [Mrs])], ['rare', person("Te'Asmine Carey", [Mrs])],
  ]),
  P('Name a fine arts teacher at NHS (Navasota High School)', [
    ['schooler', person('Jesse Lockwood', [Mrs, Mr])],
    ['uncharted', person('Stephanie FitzSimon', [Mrs], { also: ['Fitzy', 'Fitz'] })],
    ['rare', person('Preston Long', [Mr])], ['deepcut', person('David Holland', [Mr])], ['deepcut', person('Jason Mincy', [Mr])],
    ['krillion', person('Nichole Phillips', [Mrs])],
  ]),
  P('Name a mathematics teacher at NHS (Navasota High School)', [
    ['schooler', person('Andrew Mcdonald', [Mr])], ['uncharted', person('Chris Smith', [Mr])], ['uncharted', person('Crystal Simpson', [Mrs])],
    ['plankton', person('Jaison Joseph', [Mr])], ['rare', person('Roxanne Smith', [Mrs], { last: false })],
    ['tooclever', person('Tara Hall', [Mrs])], ['deepcut', person('Grace Lowry', [Mrs])],
  ]),
  P('Name a science teacher at NHS (Navasota High School)', [
    ['plankton', person('Caley Lee', [Mrs])], ['schooler', person('Bryan Bryant', [Mr])],
    ['rare', person('Kylee Shirley', [Mrs])],
    ['uncharted', person('Ted Pizter', [Mr], { also: ['Pitzer', 'Mr Pitzer', 'Ted Pitzer'] })],
    ['rare', person('Sasha Webster', [Mrs])], ['deepcut', person('Sarah Faust', [Mrs])], ['deepcut', person('Jeff Wolfe', [Mr])],
    ['rare', person('Rebekah Stallings', [Mrs])],
  ]),
  P('Name a social studies teacher at NHS (Navasota High School)', [
    ['schooler', person('Cam Burrell', [Mr])], ['plankton', person('Grant Glendening', [Mr, Coach])],
    ['schooler', person('Christopher Randolph', [Mr, Coach])], ['uncharted', person('Lucas Snoe', [Mr, Coach])],
    ['deepcut', person('Kathy Shedd', [Mrs])], ['krillion', person('Heather Watkins', [Mrs])],
    ['schooler', person('Robert Rapp', [Mr])], ['rare', person('Zach Harrison', [Mr])],
  ]),
  P('Name a soccer player on the NHS (Navasota High School) 2026–2027 soccer team', [
    ['rare', person('Jose Aguayo')], ['deepcut', person('Hugo Garcia')], ['uncharted', person('Demetrio Garcia')],
    ['uncharted', person('Devyn Colunga')], ['schooler', person('Fabian Castillo')], ['plankton', person('Robert Sanchez')],
    ['deepcut', person('Eric Gonzalez')], ['tooclever', person('Isreal Puebla')], ['uncharted', person('Miguel Maldonado')],
    ['rare', person('Khriztian Perez')], ['rare', person('Edwin Santibanez')], ['rare', person('Jason Sanchez')],
    ['schooler', person('Ezequiel Navarrete')], ['uncharted', person('Anthony Murillo')], ['schooler', person('Jonathan Baca')],
    ['krillion', person('Jason Roan')], ['deepcut', person('Gabriel Castaneda')],
  ]),
  P('Name an FFA teacher at NHS (Navasota High School)', [
    ['plankton', person('Colton Stallings', [Mr])], ['schooler', person('Braeden Stork', [Mr])], ['rare', person('Greg Morris', [Mr])],
    ['deepcut', person('Katie Mouton', [Mrs])], ['krillion', person('Kristyn Copeland', [Mrs])],
  ]),
  P('Name a Career and Technology teacher at NHS (Navasota High School)', [
    ['deepcut', person('Alysia Pennartz', [Mrs])], ['uncharted', person('Braeden Stork', [Mr])], ['schooler', person('Brooke Mott', [Mrs])],
    ['schooler', person('Colton Stallings', [Mr])], ['rare', person('Erica Garcia', [Mrs])],
    ['deepcut', person('Erin Boudreaux', [Mrs], { also: ['Boudreux', 'Mrs Boudreux'] })],
    ['deepcut', person('Dara Smith', [Mrs])], ['krillion', person('Eric Williams', [Mr])],
    ['uncharted', person('Felecia Hoelchele', [Mrs], { also: ['Hoechele', 'Mrs Hoechele', 'Mrs H'] })],
    ['krillion', person('Frank Perez, Jr.', [Mr])], ['rare', person('Greg Morris', [Mr])], ['deepcut', person('Jessie Mercer', [Mrs])],
    ['rare', person('Katie Mouton', [Mrs])], ['deepcut', person('Kayleigh Pringle', [Mrs])], ['rare', person('Kristyn Copeland', [Mrs])],
    ['rare', person('Leonard Abke', [Mr])],
    ['deepcut', person('Micheal Kubacak', [Mr], { also: ['Kuback', 'Kupencheck', 'Mr Kupencheck'] })],
    ['rare', person('Michele Steinhauser', [Mrs])], ['schooler', person('Salomon Corona', [Mr])],
    ['uncharted', person('Stacy McGuill', [Mrs], { also: ['Mcguill', 'Mrs Mcgil', 'McgGuill'] })],
    ['rare', person('Tara Crider', [Mrs])],
  ]),
  P('Name an extracurricular activity that NHS (Navasota High School) offers', [
    ['plankton', thing('Band')], ['schooler', thing('Cheer')], ['uncharted', thing('Choir')],
    ['rare', thing('Diamonettes', 'Drill', 'Dance')], ['uncharted', thing('FFA', 'Agriculture')],
    ['rare', thing('HOSA', 'Nursing', 'Medicine', 'Dentistry', 'Pharmacy', 'Physical Therapy', 'Public Health')],
    ['deepcut', thing('Student Council')], ['schooler', thing('Theatre', 'Theater')], ['rare', thing('Yearbook')], ['plankton', thing('Sports')],
    ['schooler', thing('Baseball')], ['schooler', thing('Basketball')], ['uncharted', thing('Cross Country')], ['tooclever', thing('Football')],
    ['uncharted', thing('Golf')], ['uncharted', thing('Powerlifting')], ['schooler', thing('Soccer')], ['schooler', thing('Softball')],
    ['schooler', thing('Track and Field', 'Track')], ['uncharted', thing('Volleyball')], ['tooclever', thing('UIL')], ['rare', thing('Robotics')],
    ['krillion', thing('Chess Club', 'Chess')], ['schooler', thing('Kickstart')], ['rare', thing('Tennis')],
    ['deepcut', thing('Fellowship of Christian Athletes', 'FCA', 'Christian Athletics', 'Christian Athletes')], ['krillion', thing('BBQ Team', 'BBQ', 'Barbecue Team')],
  ]),
];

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
