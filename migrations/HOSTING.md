# Hosting Davidion on several hosts

One **Cloudflare Worker** runs the game server (timer, scoring, database). The website itself is a
static copy (`dist/`) that you can publish on as many static hosts as you like. Every copy talks to the same Worker.

```
Netlify  ─┐
GitHub   ─┤
Surge    ─┼──►  Cloudflare Worker (API + D1 + R2)
CF Pages ─┘
```

## 1. Deploy the server (once)
Follow the "Deploy your own copy" steps in README.md, then note your Worker address, e.g.
`https://davidion.YOURNAME.workers.dev`.

## 2. Build the static site
```
API_BASE=https://davidion.YOURNAME.workers.dev npm run build:static
```
This writes `dist/` (it also runs `npm run build` first). Windows PowerShell:
`$env:API_BASE="https://davidion.YOURNAME.workers.dev"; npm run build:static`

## 3. Publish `dist/` wherever you want
| Host | Command / steps |
|---|---|
| **Netlify** | `npx netlify deploy --dir=dist --prod` (or connect the repo; `netlify.toml` is included; add `API_BASE` under Site settings > Environment variables) |
| **Surge** | `npx surge dist davidion.surge.sh` (pick your own name) |
| **Cloudflare Pages** | `npx wrangler pages deploy dist --project-name davidion` |
| **GitHub Pages** | Repo must be named `YOURNAME.github.io` (or use a custom domain). Add a repository **variable** `API_BASE` (Settings > Secrets and variables > Actions > Variables), set Settings > Pages > Source to "GitHub Actions", and push to `main`. `.github/workflows/pages.yml` does the rest. |

The site expects to sit at the root of its address, so GitHub *project* pages (`USER.github.io/repo/`) won't work.

## 4. Tell the server which sites may call it
Put every address from step 3 in `wrangler.production.jsonc`, comma-separated, no paths:
```
"ALLOWED_ORIGINS": "https://davidion.netlify.app,https://davidion.surge.sh,https://davidion.pages.dev,https://YOURNAME.github.io"
```
then run `npm run deploy` again. Sites not on this list get a 403, which stops strangers from using your server.

## Good to know
- All copies share one database, so daily puzzles, scores and comparisons are shared.
- A player's identity is a token saved in that site's browser storage, so history is **per address**: someone who plays on Netlify and then on Surge starts fresh on Surge.
- The token is readable by page scripts (unlike the old HttpOnly cookie). It only identifies a game history, not a person.
- Chinese help is at `/zh/` on static copies. The Worker's own address still works as a full site too.
- Re-run step 2 and re-publish whenever you change the front end; run `npm run deploy` when you change `src/worker.mjs`.

## Using the reference puzzles (REFERENCE_SYNC)
By default the game only has its 7 built-in sample questions. To pull each day's puzzle from krillion.io instead:

1. In `wrangler.production.jsonc`, set `"REFERENCE_SYNC": "true"`, and set `SITE_URL` to your real address (it is sent as the contact URL when the Worker asks krillion.io for the puzzle).
2. Optional but recommended, so the puzzle is fetched right after New York midnight, add this to `wrangler.production.jsonc`:
   ```
   "triggers": { "crons": ["5 4 * * *", "5 5 * * *"] }
   ```
3. `npm run deploy`.

Notes:
- The Worker fetches **once per day** and stores the result in your database, so players never hit krillion.io directly.
- If a day's puzzle was already saved as a sample (someone opened the site before sync was on), it stays a sample until the next day. To reset it:
  `npx wrangler d1 execute openkrillion --remote --config wrangler.production.jsonc --command "DELETE FROM puzzles"`
- If krillion.io is unreachable or changes its format, the game falls back to the sample questions, so keep the sample set as a safety net.
- The puzzle content belongs to the original game's creators, not to this project's MIT license. The privacy page already says puzzles may come from krillion.io; keep "not affiliated with krillion.io" visible.

### Trying it on your own computer first
1. Create a file named `.dev.vars` in the project folder containing one line: `REFERENCE_SYNC=true`
2. Clear the sample that local testing already saved:
   `npx wrangler d1 execute openkrillion --local --command "DELETE FROM puzzles"`
3. Stop and restart `npm run dev`, then reload the game. The day number and prompts should now differ from the sample set. If they don't, the Worker window will print "Puzzle synchronization failed" with the reason.
