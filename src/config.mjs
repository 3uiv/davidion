export const SITE = {
  name: 'Davidion', origin: 'https://davidion.bootddpr.workers.dev',
  description: 'Play Krillion online with Davidion, an independent daily trivia game. Seven prompts, 25 seconds each. Think rare, dive deeper, and share your score.',
  title: 'Davidion',
  // Every address Davidion is published at. The reminder popup lists these; add or remove a line to change it.
  mirrors: ['https://davidion.codeberg.page/', 'https://3uiv.gitlab.io/davidion/', 'https://davidion.vercel.app/', 'https://davidion.bootddpr.workers.dev/', 'https://davidion.surge.sh/', 'https://davidion.onrender.com/', 'https://3uiv.github.io/davidion/', 'https://davidion.web.app/', 'https://1davidion1.netlify.app/'],
  languages: ['en', 'zh'], gameplayLanguage: 'en',
  price: { amount: 0, currency: 'USD', label: 'Free to play', checkout: false },
  rounds: 7, previewSeconds: 3, answerSeconds: 25, maxScore: 700, metresPerPoint: 10,
  models: [], credits: false, accounts: false,
  modes: ['daily', 'unlimited'],
  features: ['Daily seven-prompt trivia', 'Unlimited dives from a large question bank', 'Six rarity tiers', 'Typo correction with confirmation', 'Animated ocean descent', 'Synthesized sound effects', 'Score and depth report', 'Answer review', 'Local history and streaks', 'Shareable results', 'Low-power and colorblind modes'],
};
export const publicConfig = site => ({ name: site.name, origin: site.origin, price: site.price, rounds: site.rounds, previewSeconds: site.previewSeconds, answerSeconds: site.answerSeconds, maxScore: site.maxScore, metresPerPoint: site.metresPerPoint, models: site.models, credits: site.credits, accounts: site.accounts, modes: site.modes, features: site.features, languages: site.languages, gameplayLanguage: site.gameplayLanguage });
