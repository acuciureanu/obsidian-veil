# obsidian-veil checker

Cloudflare Worker + D1 scoreboard. The flag is never stored in this directory.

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

4. Compute the flag digest and store only the digest as a Worker secret:

   ```bash
   printf '%s' '<the real flag>' | sha256sum
   npx wrangler secret put FLAG_SHA256
   ```

5. Optional: salt the rate-limit IP hashes.

   ```bash
   npx wrangler secret put IP_SALT
   ```

6. Deploy:

   ```bash
   npx wrangler deploy
   ```

7. Copy the Worker URL into `WORKER_URL` in `../index.html`, then commit and
   push the public repo.

`wrangler.toml` sets `ALLOWED_ORIGIN` to the GitHub Pages origin. Change it if
the challenge page moves to a custom domain.

The Worker limits submissions to 5/minute/IP. It stores only the handle, solve
time, and a salted IP hash for rate limiting; it never stores submitted flags.
