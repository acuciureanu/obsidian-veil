# obsidian-veil checker

Cloudflare Worker + D1 scoreboard with Turnstile and a short edge cache.

## Deploy

1. Create the database:

   ```bash
   npx wrangler d1 create obsidian-veil
   ```

2. Copy the returned `database_id` into `wrangler.toml`.

3. Apply the schema:

   ```bash
   npx wrangler d1 execute obsidian-veil --remote --file=schema.sql
   ```

4. Store the flag digest as a Worker secret:

   ```bash
   printf '%s' '<the real flag>' | sha256sum
   npx wrangler secret put FLAG_SHA256
   ```

5. Optional: salt the rate-limit IP hashes.

   ```bash
   npx wrangler secret put IP_SALT
   ```

6. Create a Turnstile widget for `acuciureanu.github.io`, put its **site key**
   in the `cf-turnstile` element in `../index.html`, and store its **secret**:

   ```bash
   npx wrangler secret put TURNSTILE_SECRET
   ```

7. Deploy:

   ```bash
   npx wrangler deploy
   ```

8. Put the Worker URL into `WORKER_URL` in `../index.html`.

`wrangler.toml` sets `ALLOWED_ORIGIN` to the GitHub Pages origin. Change it if
the challenge page moves to a custom domain.

## Behavior

- `POST /submit` verifies the Turnstile token first (`action=submit`), then
  applies a 5/minute/IP limit, then checks the flag digest.
- `GET /scores` is cached at the edge for 10 seconds. A successful submit
  returns the fresh `solves` list directly, so the page updates immediately.
- Handles are trimmed, lowercased, and unique (case-insensitive). A duplicate
  handle returns `409 handle_taken`.
- The Worker stores only handle, solve time, and a salted IP hash. It never
  stores submitted flags.
