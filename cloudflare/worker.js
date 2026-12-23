import bcrypt from "bcryptjs";
import { handleApi } from "./api.js";

const JWT_SECRET_FALLBACK = "flamboyant-secret-key-2024";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });

const jwtSecret = (env) => env.JWT_SECRET || JWT_SECRET_FALLBACK;

const base64Url = (bytes) => {
  let binary = "";
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (const value of arr) binary += String.fromCharCode(value);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
};

const encodeJson = (value) => base64Url(new TextEncoder().encode(JSON.stringify(value)));

async function signJwt(payload, secret) {
  const header = encodeJson({ alg: "HS256", typ: "JWT" });
  const body = encodeJson(payload);
  const data = `${header}.${body}`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return `${data}.${base64Url(signature)}`;
}

async function verifyJwt(token, secret) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new Error("invalid token");
  const data = `${parts[0]}.${parts[1]}`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const fromBase64Url = (value) => {
    const padded = value.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - (value.length % 4)) % 4);
    return atob(padded);
  };
  const signature = Uint8Array.from(fromBase64Url(parts[2]), (c) => c.charCodeAt(0));
  const ok = await crypto.subtle.verify("HMAC", key, signature, new TextEncoder().encode(data));
  if (!ok) throw new Error("invalid token");
  const payload = JSON.parse(fromBase64Url(parts[1]));
  if (payload.exp && payload.exp * 1000 < Date.now()) throw new Error("expired token");
  return payload;
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

async function userRoles(env, userId, primaryRole) {
  const result = await env.DB.prepare("SELECT role FROM user_roles WHERE user_id = ?")
    .bind(userId)
    .all();
  const extra = (result.results || []).map((row) => row.role);
  return Array.from(new Set([primaryRole, ...extra]));
}

async function handleHealth(env) {
  try {
    const incoming = await env.DB.prepare("SELECT COUNT(*) AS n FROM incoming_stock").first();
    const outgoing = await env.DB.prepare("SELECT COUNT(*) AS n FROM outgoing_stock").first();
    const stock = await env.DB.prepare("SELECT COUNT(*) AS n FROM stock").first();
    const users = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first();
    return json({
      status: "OK",
      message: "Cloudflare Worker is running",
      database: {
        type: "d1",
        name: "flamboyant",
        connected: true,
        incoming_stock: incoming?.n ?? 0,
        outgoing_stock: outgoing?.n ?? 0,
        stock: stock?.n ?? 0,
        users: users?.n ?? 0,
      },
    });
  } catch (error) {
    return json(
      {
        status: "ERROR",
        message: "Database connection failed",
        database: { type: "d1", connected: false, error: error.message },
      },
      500
    );
  }
}

async function handleLogin(request, env) {
  const { username, password } = await readJson(request);
  if (!username || !password) {
    return json({ error: "Username dan password diperlukan" }, 400);
  }

  const user = await env.DB.prepare("SELECT * FROM users WHERE username = ?").bind(username).first();
  if (!user) return json({ error: "Username atau password salah" }, 401);

  const match = await bcrypt.compare(password, user.password);
  if (!match) return json({ error: "Username atau password salah" }, 401);

  const roles = await userRoles(env, user.id, user.role);
  const now = Math.floor(Date.now() / 1000);
  const token = await signJwt(
    { id: user.id, username: user.username, role: user.role, iat: now, exp: now + 24 * 60 * 60 },
    jwtSecret(env)
  );

  return json({
    message: "Login berhasil",
    token,
    user: {
      id: user.id,
      username: user.username,
      role: user.role,
      roles,
    },
  });
}

async function handleMe(request, env) {
  const header = request.headers.get("Authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return json({ error: "Token tidak ditemukan" }, 401);

  let payload;
  try {
    payload = await verifyJwt(token, jwtSecret(env));
  } catch {
    return json({ error: "Token tidak valid" }, 403);
  }

  const user = await env.DB.prepare(
    "SELECT id, username, role, phone_number FROM users WHERE id = ?"
  )
    .bind(payload.id)
    .first();
  if (!user) return json({ error: "User tidak ditemukan" }, 404);

  const roles = await userRoles(env, user.id, user.role);
  return json({ user: { ...user, roles } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") return handleHealth(env);
    if (url.pathname === "/api/auth/login" && request.method === "POST") {
      return handleLogin(request, env);
    }
    if (url.pathname === "/api/auth/me" && request.method === "GET") {
      return handleMe(request, env);
    }
    if (url.pathname.startsWith("/api/")) {
      const apiResponse = await handleApi(request, env, { verifyJwt, jwtSecret });
      if (apiResponse) return apiResponse;
      return json({ error: "Fitur ini belum dipindah ke Cloudflare" }, 501);
    }

    return env.ASSETS.fetch(request);
  },
};
