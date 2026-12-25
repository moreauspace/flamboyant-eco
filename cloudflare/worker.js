import { env } from "cloudflare:workers";
import { handleAsNodeRequest } from "cloudflare:node";
import INDEX_SQL from "./d1-index-sql.js";

const WORKER_PORT = 8080;

globalThis.__FLAMBOYANT_WORKER = true;
globalThis.__FLAMBOYANT_D1 = env.DB;

let indexesReady = false;
let indexesPromise = null;

async function ensureWorkerIndexes(db) {
  if (indexesReady) return;
  if (!indexesPromise) {
    indexesPromise = db
      .batch(INDEX_SQL.map((sql) => db.prepare(sql)))
      .then(() => {
        indexesReady = true;
      })
      .catch((err) => {
        indexesPromise = null;
        console.error("Gagal menyiapkan index D1:", err);
      });
  }
  await indexesPromise;
}

const ENV_KEYS = [
  "JWT_SECRET",
  "RESEND_API_KEY",
  "RESEND_FROM",
  "OTP_EMAIL_TO",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_USER",
  "SMTP_PASS",
  "SMTP_FROM",
  "TWILIO_ACCOUNT_SID",
  "TWILIO_AUTH_TOKEN",
  "TWILIO_PHONE_NUMBER",
  "ALLOWED_ORIGINS",
];

for (const key of ENV_KEYS) {
  if (env[key]) process.env[key] = env[key];
}

await import("../server/index.js");

export default {
  async fetch(request, env) {
    globalThis.__FLAMBOYANT_D1 = env.DB;
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      await ensureWorkerIndexes(env.DB);
      return handleAsNodeRequest(WORKER_PORT, request);
    }
    return env.ASSETS.fetch(request);
  },
};
