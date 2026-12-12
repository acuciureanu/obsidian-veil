const DEFAULT_ORIGIN = "https://acuciureanu.github.io";
const SCORES_SQL =
  "SELECT handle, solved_at FROM solves ORDER BY solved_at ASC, handle ASC LIMIT 50";

function cors(env) {
  return {
    "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN || DEFAULT_ORIGIN,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    Vary: "Origin",
  };
}

function reply(data, status, env) {
  return Response.json(data, { status, headers: cors(env) });
}

async function sha256hex(value) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function verifyTurnstile(env, token, ip) {
  const body = new URLSearchParams({
    secret: env.TURNSTILE_SECRET,
    response: token,
    remoteip: ip,
  });
  const res = await fetch(
    "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    },
  );
  const outcome = await res.json().catch(() => null);
  return Boolean(
    outcome && outcome.success && outcome.action === "submit",
  );
}

export default {
  async fetch(req, env, ctx) {
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors(env) });
    }

    const url = new URL(req.url);

    try {
      if (req.method === "GET" && url.pathname === "/scores") {
        const cache = caches.default;
        const cacheUrl = new URL(req.url);
        cacheUrl.search = "";
        const cacheKey = new Request(cacheUrl.toString(), { method: "GET" });
        const hit = await cache.match(cacheKey);
        if (hit) return hit;

        const { results } = await env.DB.prepare(SCORES_SQL).all();
        const res = new Response(JSON.stringify(results), {
          headers: {
            ...cors(env),
            "Content-Type": "application/json",
            "Cache-Control": "public, max-age=10",
          },
        });
        ctx.waitUntil(cache.put(cacheKey, res.clone()));
        return res;
      }

      if (req.method !== "POST" || url.pathname !== "/submit") {
        return reply({ ok: false, error: "not_found" }, 404, env);
      }
      if (!env.FLAG_SHA256 || !env.TURNSTILE_SECRET) {
        return reply({ ok: false, error: "not_configured" }, 503, env);
      }

      const body = await req.json().catch(() => null);
      const rawHandle = body && body.handle;
      const flag = body && body.flag;
      const token = body && body.token;
      const handle =
        typeof rawHandle === "string" ? rawHandle.trim().toLowerCase() : "";
      if (
        !/^[a-z0-9_-]{3,24}$/.test(handle) ||
        typeof flag !== "string" ||
        flag.length > 200 ||
        typeof token !== "string" ||
        !token ||
        token.length > 2048
      ) {
        return reply({ ok: false, error: "bad_request" }, 400, env);
      }

      const ip = req.headers.get("CF-Connecting-IP") || "unknown";
      if (!(await verifyTurnstile(env, token, ip))) {
        return reply({ ok: false, error: "turnstile_failed" }, 403, env);
      }

      // 5 submissions/minute/IP. Only a salted IP hash is stored.
      const ipHash = await sha256hex((env.IP_SALT || "") + ":" + ip);
      const now = Date.now();
      await env.DB.prepare("DELETE FROM attempts WHERE ts < ?")
        .bind(now - 60_000)
        .run();
      const recent = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM attempts WHERE ip_hash = ? AND ts >= ?",
      )
        .bind(ipHash, now - 60_000)
        .first();
      if (recent && recent.n >= 5) {
        return reply({ ok: false, error: "rate_limited" }, 429, env);
      }
      await env.DB.prepare(
        "INSERT INTO attempts (ip_hash, ts) VALUES (?, ?)",
      )
        .bind(ipHash, now)
        .run();

      const digest = await sha256hex(flag.trim());
      if (digest !== env.FLAG_SHA256.toLowerCase()) {
        return reply({ ok: false, error: "wrong_flag" }, 200, env);
      }

      const inserted = await env.DB.prepare(
        "INSERT OR IGNORE INTO solves (handle, solved_at) VALUES (?, ?)",
      )
        .bind(handle, new Date(now).toISOString())
        .run();
      if (!inserted.meta || inserted.meta.changes === 0) {
        return reply({ ok: false, error: "handle_taken" }, 409, env);
      }

      const rankRow = await env.DB.prepare(
        "SELECT COUNT(*) AS rank FROM solves " +
          "WHERE rowid <= (SELECT rowid FROM solves WHERE handle = ?)",
      )
        .bind(handle)
        .first();
      const { results } = await env.DB.prepare(SCORES_SQL).all();

      return reply(
        { ok: true, rank: rankRow ? rankRow.rank : null, solves: results },
        200,
        env,
      );
    } catch (e) {
      return reply({ ok: false, error: "server_error" }, 500, env);
    }
  },
};
