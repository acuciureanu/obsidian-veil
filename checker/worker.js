const DEFAULT_ORIGIN = "https://acuciureanu.github.io";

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

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors(env) });
    }

    const url = new URL(req.url);

    try {
      if (req.method === "GET" && url.pathname === "/scores") {
        const { results } = await env.DB.prepare(
          "SELECT handle, solved_at FROM solves " +
            "ORDER BY solved_at ASC, handle ASC LIMIT 50",
        ).all();
        return reply(results, 200, env);
      }

      if (req.method !== "POST" || url.pathname !== "/submit") {
        return reply({ ok: false, error: "not_found" }, 404, env);
      }
      if (!env.FLAG_SHA256) {
        return reply({ ok: false, error: "not_configured" }, 503, env);
      }

      const body = await req.json().catch(() => null);
      const handle = body && body.handle;
      const flag = body && body.flag;
      if (
        typeof handle !== "string" ||
        !/^[A-Za-z0-9_-]{3,24}$/.test(handle) ||
        typeof flag !== "string" ||
        flag.length > 200
      ) {
        return reply({ ok: false, error: "bad_request" }, 400, env);
      }

      // 5 submissions/minute/IP. Only a salted IP hash is stored.
      const ip = req.headers.get("CF-Connecting-IP") || "unknown";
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

      await env.DB.prepare(
        "INSERT OR IGNORE INTO solves (handle, solved_at) VALUES (?, ?)",
      )
        .bind(handle, new Date(now).toISOString())
        .run();

      const rankRow = await env.DB.prepare(
        "SELECT COUNT(*) AS rank FROM solves " +
          "WHERE rowid <= (SELECT rowid FROM solves WHERE handle = ?)",
      )
        .bind(handle)
        .first();

      return reply({ ok: true, rank: rankRow ? rankRow.rank : null }, 200, env);
    } catch (e) {
      return reply({ ok: false, error: "server_error" }, 500, env);
    }
  },
};
