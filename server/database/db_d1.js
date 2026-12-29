const { translateSql } = require("../../cloudflare/sql-d1");

const getD1 = () => {
  const binding = globalThis.__FLAMBOYANT_D1;
  if (!binding) {
    throw new Error("Cloudflare D1 binding is not available");
  }
  return binding;
};

const normalizeValue = (value) => {
  if (value === undefined) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value instanceof Date) {
    return value.toISOString().slice(0, 19).replace("T", " ");
  }
  return value;
};

const parseArgs = (params, cb) => {
  if (typeof params === "function") {
    return { params: [], cb: params };
  }
  return { params: Array.isArray(params) ? params : [], cb };
};

const invoke = (cb, err, value, context) => {
  if (typeof cb !== "function") return;
  try {
    if (context) cb.call(context, err, value);
    else cb(err, value);
  } catch (callbackErr) {
    console.error("D1 callback error:", callbackErr);
    throw callbackErr;
  }
};

const prepare = (sql, params) => {
  const stmt = getD1().prepare(translateSql(sql));
  const bound = (params || []).map(normalizeValue);
  return bound.length ? stmt.bind(...bound) : stmt;
};

const get = (sql, params, cb) => {
  const parsed = parseArgs(params, cb);
  (async () => {
    try {
      const row = await prepare(sql, parsed.params).first();
      invoke(parsed.cb, null, row || null);
    } catch (err) {
      invoke(parsed.cb, err);
    }
  })();
};

const all = (sql, params, cb) => {
  const parsed = parseArgs(params, cb);
  (async () => {
    try {
      const result = await prepare(sql, parsed.params).all();
      invoke(parsed.cb, null, result.results || []);
    } catch (err) {
      invoke(parsed.cb, err);
    }
  })();
};

const run = (sql, params, cb) => {
  const parsed = parseArgs(params, cb);
  (async () => {
    try {
      const result = await prepare(sql, parsed.params).run();
      const context = {
        lastID: result?.meta?.last_row_id || 0,
        changes: result?.meta?.changes || 0,
      };
      invoke(parsed.cb, null, result, context);
    } catch (err) {
      invoke(parsed.cb, err);
    }
  })();
};

const serialize = (fn) => {
  if (typeof fn === "function") fn();
};

const close = () => {};

module.exports = {
  get,
  all,
  run,
  serialize,
  close,
  adapterInfo: { type: "sqlite", path: "d1:flamboyant" },
};
