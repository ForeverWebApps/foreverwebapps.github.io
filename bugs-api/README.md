# Known issues API

The backend for [foreverwebapps.github.io/bugs](https://foreverwebapps.github.io/bugs/): a Cloudflare Worker with a D1 database (free tier).

- **Public:** approved issues, the bug report form, and the "Is it fixed?" poll.
- **Pending queue:** website reports, plus new issues on the `s1f-web`, `s2a-web` and `foreverwebapps.github.io` repos. The repos are checked every 15 minutes, and pull requests are skipped.
- **Approval:** nothing is public until it's approved on [`bugs/admin.html`](https://foreverwebapps.github.io/bugs/admin.html).

## First-time setup

Run these from this folder (`bugs-api/`):

```bash
npm install
npx wrangler login                                # opens Cloudflare in the browser
npx wrangler d1 create foreverwebapps-bugs        # copy the database_id it prints into wrangler.toml
npx wrangler d1 execute foreverwebapps-bugs --remote --file=schema.sql
npx wrangler d1 execute foreverwebapps-bugs --remote --file=seed.sql
npx wrangler secret put ADMIN_KEY                 # type a long passphrase for the admin page
npx wrangler deploy                               # prints the Worker's URL
```

After deploying, put the Worker's URL in `../bugs/config.js` (`api`).

## Optional

- **Spam check:** create a Turnstile widget for `foreverwebapps.github.io` in the Cloudflare dashboard. Put its site key in `../bugs/config.js` (`turnstileSiteKey`), then run `npx wrangler secret put TURNSTILE_SECRET` and enter its secret key.
- **Salt:** run `npx wrangler secret put HASH_SALT` and enter any random text. It salts the hashed rate-limit and vote keys.

## Local testing

```bash
printf 'ADMIN_KEY=local-test-admin-key-123456\nALLOWED_ORIGINS=http://localhost:8098\n' > .dev.vars
npx wrangler d1 execute foreverwebapps-bugs --local --file=schema.sql
npx wrangler d1 execute foreverwebapps-bugs --local --file=seed.sql
npx wrangler dev --port 8787
```

Then serve the site on port 8098 and open `http://localhost:8098/bugs/?api=http://localhost:8787`.
