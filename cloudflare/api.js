const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });

const toNumber = (value, fallback = 0) => {
  if (value === null || value === undefined || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

const extractSupplierCodeFromItemCode = (itemCode) => {
  const code = String(itemCode || "").trim();
  if (!code) return "";
  const dash = code.indexOf("-");
  return dash > 0 ? code.slice(0, dash).trim() : code;
};

const normalizeSupplierCode = (value) => extractSupplierCodeFromItemCode(value).toUpperCase();

const rowMatchesSupplierCode = (itemCode, supplierCode) => {
  const want = normalizeSupplierCode(supplierCode);
  if (!want) return true;
  return normalizeSupplierCode(itemCode) === want;
};

const normalizeIncomingStockRow = (row) => {
  if (!row) return row;
  let ongkosExtra = [];
  if (Array.isArray(row.ongkos_extra)) ongkosExtra = row.ongkos_extra;
  else if (typeof row.ongkos_extra === "string" && row.ongkos_extra) {
    try {
      const parsed = JSON.parse(row.ongkos_extra);
      ongkosExtra = Array.isArray(parsed) ? parsed : [];
    } catch {
      ongkosExtra = [];
    }
  }
  return {
    ...row,
    weight: toNumber(row.weight),
    price_per_kg: toNumber(row.price_per_kg),
    total_price: toNumber(row.total_price),
    price: toNumber(row.price),
    jumlah_karung: toNumber(row.jumlah_karung),
    potongan_persen: toNumber(row.potongan_persen),
    dp_awal: toNumber(row.dp_awal),
    sisa_dp: toNumber(row.sisa_dp),
    ongkos_total_berat: toNumber(row.ongkos_total_berat),
    ongkos_harga: toNumber(row.ongkos_harga),
    ongkos_total: toNumber(row.ongkos_total),
    ongkos_harga_tonase: toNumber(row.ongkos_harga_tonase),
    ongkos_harga_non_tonase: toNumber(row.ongkos_harga_non_tonase),
    payment_paid_amount: toNumber(row.payment_paid_amount),
    is_return_goods: row.is_return_goods === 1 || row.is_return_goods === true,
    return_type: row.return_type || null,
    supplier_return_taken_at: row.supplier_return_taken_at || null,
    ongkos_extra: ongkosExtra,
  };
};

const all = async (env, sql, params = []) => {
  const stmt = env.DB.prepare(sql);
  const result = params.length ? await stmt.bind(...params).all() : await stmt.all();
  return result.results || [];
};

const first = async (env, sql, params = []) => {
  const stmt = env.DB.prepare(sql);
  return params.length ? stmt.bind(...params).first() : stmt.first();
};

async function requireUser(request, env, verifyJwt, jwtSecret) {
  const header = request.headers.get("Authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return { error: json({ error: "Token tidak ditemukan" }, 401) };
  try {
    const payload = await verifyJwt(token, jwtSecret(env));
    const user = await first(env, "SELECT id, username, role FROM users WHERE id = ?", [payload.id]);
    if (!user) return { error: json({ error: "User tidak ditemukan" }, 404) };
    const extra = await all(env, "SELECT role FROM user_roles WHERE user_id = ?", [user.id]);
    const roles = Array.from(new Set([user.role, ...extra.map((row) => row.role)]));
    return { user: { ...user, roles } };
  } catch {
    return { error: json({ error: "Token tidak valid" }, 403) };
  }
}

function hasRole(user, allowed) {
  if (user.role === "manager" || user.roles.includes("manager")) return true;
  return allowed.some((role) => user.role === role || user.roles.includes(role));
}

async function incomingRows(env, whereSql = "", params = []) {
  return all(
    env,
    `SELECT i.*, u.username as created_by_name
     FROM incoming_stock i
     LEFT JOIN users u ON i.created_by = u.id
     ${whereSql}
     ORDER BY i.created_at DESC`,
    params
  );
}

function groupSuppliersByDate(rows) {
  const supplierMap = new Map();
  rows.forEach((row) => {
    const supplier = row.supplier_name;
    const supplierCode = extractSupplierCodeFromItemCode(row.code) || "";
    const groupKey = supplierCode ? `${supplier}::${supplierCode}` : supplier;
    if (!supplierMap.has(groupKey)) {
      supplierMap.set(groupKey, {
        supplier_name: supplier,
        supplier_code: supplierCode,
        code: row.code,
        items: [],
        total_bal: 0,
        total_kg: 0,
        total_amount: 0,
        is_barter: Boolean(row.barter_id),
        barter_id: row.barter_id || null,
        has_regular: false,
        has_factory_return: false,
      });
    }
    const group = supplierMap.get(groupKey);
    const normalized = normalizeIncomingStockRow(row);
    group.items.push(normalized);
    if (row.barter_id) {
      group.is_barter = true;
      group.barter_id = row.barter_id;
    }
    const isFactory = Boolean(normalized.is_return_goods) || normalized.return_type === "factory";
    const isSupplierReturn = normalized.return_type === "supplier";
    if (isFactory) group.has_factory_return = true;
    else if (!isSupplierReturn) group.has_regular = true;
    group.total_bal += toNumber(row.jumlah_karung);
    group.total_kg += toNumber(row.weight);
    group.total_amount += toNumber(row.total_price);
  });

  return Array.from(supplierMap.values()).map((group) => ({
    supplier_name: group.supplier_name,
    supplier_code: group.supplier_code || "",
    code: group.code,
    items: group.items,
    total_bal: group.total_bal,
    total_kg: group.total_kg,
    total_amount: group.total_amount,
    is_barter: group.is_barter,
    barter_id: group.barter_id,
    is_factory_return: group.has_factory_return && !group.has_regular,
  }));
}

async function stockSummary(env) {
  const incomingRows = await all(
    env,
    `SELECT goods_name, SUM(weight) as total_quantity,
            SUM(weight * COALESCE(price_per_kg, 0)) as weighted_price_sum
     FROM incoming_stock
     WHERE is_return_goods = 0 AND COALESCE(return_type, '') != 'supplier'
     GROUP BY goods_name`
  );
  const outgoingRows = await all(
    env,
    `SELECT product_name as goods_name, SUM(weight) as total_quantity
     FROM outgoing_stock
     WHERE COALESCE(bypass_warehouse, 0) = 0
     GROUP BY product_name`
  );
  const stockMap = new Map();
  incomingRows.forEach((item) => {
    const quantity = toNumber(item.total_quantity);
    const weightedSum = toNumber(item.weighted_price_sum);
    stockMap.set(item.goods_name, {
      goods_name: item.goods_name,
      total_quantity: quantity,
      average_price: quantity > 0 ? weightedSum / quantity : 0,
    });
  });
  outgoingRows.forEach((item) => {
    const quantity = toNumber(item.total_quantity);
    if (stockMap.has(item.goods_name)) stockMap.get(item.goods_name).total_quantity -= quantity;
    else {
      stockMap.set(item.goods_name, {
        goods_name: item.goods_name,
        total_quantity: -quantity,
        average_price: 0,
      });
    }
  });
  return Array.from(stockMap.values())
    .map((item) => ({
      goods_name: item.goods_name,
      total_quantity: Math.round((item.total_quantity || 0) * 1000) / 1000,
      average_price: Math.round(item.average_price || 0),
    }))
    .sort((a, b) => b.total_quantity - a.total_quantity);
}

export async function handleApi(request, env, { verifyJwt, jwtSecret }) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (!path.startsWith("/api/")) return null;

  const auth = await requireUser(request, env, verifyJwt, jwtSecret);
  if (auth.error) return auth.error;
  const user = auth.user;

  try {
    if (path === "/api/purchasing/incoming-stock" && request.method === "GET") {
      if (!hasRole(user, ["purchasing"])) return json({ error: "Akses ditolak. Role tidak sesuai." }, 403);
      const rows = await incomingRows(env);
      return json({ data: rows.map(normalizeIncomingStockRow) });
    }

    const byDate = path.match(/^\/api\/purchasing\/incoming-stock\/by-date\/([^/]+)$/);
    if (byDate && request.method === "GET") {
      if (!hasRole(user, ["purchasing"])) return json({ error: "Akses ditolak. Role tidak sesuai." }, 403);
      const rows = await all(
        env,
        `SELECT i.*, u.username as created_by_name
         FROM incoming_stock i
         LEFT JOIN users u ON i.created_by = u.id
         WHERE i.arrival_date = ?
         ORDER BY i.supplier_name, i.is_return_goods, i.created_at`,
        [decodeURIComponent(byDate[1])]
      );
      return json({ data: groupSuppliersByDate(rows) });
    }

    const byDateSupplier = path.match(/^\/api\/purchasing\/incoming-stock\/by-date-supplier\/([^/]+)\/(.+)$/);
    if (byDateSupplier && request.method === "GET") {
      if (!hasRole(user, ["purchasing"])) return json({ error: "Akses ditolak. Role tidak sesuai." }, 403);
      const date = decodeURIComponent(byDateSupplier[1]);
      const supplier = decodeURIComponent(byDateSupplier[2]);
      const supplierCode = normalizeSupplierCode(url.searchParams.get("supplier_code") || url.searchParams.get("code") || "");
      const rows = await all(
        env,
        `SELECT i.*, u.username as created_by_name
         FROM incoming_stock i
         LEFT JOIN users u ON i.created_by = u.id
         WHERE i.arrival_date = ? AND i.supplier_name = ?
         ORDER BY i.created_at`,
        [date, supplier]
      );
      const filtered = supplierCode ? rows.filter((row) => rowMatchesSupplierCode(row.code, supplierCode)) : rows;
      return json({ data: filtered.map(normalizeIncomingStockRow) });
    }

    if (path === "/api/purchasing/suppliers" && request.method === "GET") {
      if (!hasRole(user, ["purchasing"])) return json({ error: "Akses ditolak. Role tidak sesuai." }, 403);
      const rows = await all(
        env,
        `SELECT id, supplier_name, supplier_code, phone, address, account_owner, bank_name, account_number, information, created_at, updated_at
         FROM suppliers ORDER BY supplier_name ASC`
      );
      return json({ data: rows });
    }

    if ((path === "/api/purchasing/product-types" || path === "/api/sales/product-types") && request.method === "GET") {
      const rows = await all(
        env,
        `SELECT id, name, sort_order, latest_price, created_at, updated_at
         FROM product_types ORDER BY sort_order ASC, name ASC`
      );
      return json({ data: rows });
    }

    if (path === "/api/purchasing/factory-return-types" && request.method === "GET") {
      if (!hasRole(user, ["purchasing"])) return json({ error: "Akses ditolak. Role tidak sesuai." }, 403);
      const rows = await all(
        env,
        `SELECT id, name, sort_order, created_at, updated_at
         FROM factory_return_types ORDER BY sort_order ASC, name ASC`
      );
      return json({ data: rows });
    }

    if (path === "/api/purchasing/return-goods" && request.method === "GET") {
      if (!hasRole(user, ["purchasing"])) return json({ error: "Akses ditolak. Role tidak sesuai." }, 403);
      const rows = await incomingRows(env, "WHERE i.is_return_goods = 1");
      return json({ data: rows });
    }

    if (path === "/api/purchasing/supplier-returns" && request.method === "GET") {
      if (!hasRole(user, ["purchasing"])) return json({ error: "Akses ditolak. Role tidak sesuai." }, 403);
      const status = String(url.searchParams.get("status") || "pending").toLowerCase();
      let statusClause = "AND i.supplier_return_taken_at IS NULL";
      if (status === "taken") statusClause = "AND i.supplier_return_taken_at IS NOT NULL";
      else if (status === "all") statusClause = "";
      const rows = await all(
        env,
        `SELECT i.*, u.username as created_by_name
         FROM incoming_stock i
         LEFT JOIN users u ON i.created_by = u.id
         WHERE i.return_type = 'supplier' ${statusClause}
         ORDER BY i.arrival_date DESC, i.supplier_name ASC, i.created_at DESC`
      );
      return json({ data: rows.map(normalizeIncomingStockRow) });
    }

    if (path === "/api/purchasing/gelondong-stock" && request.method === "GET") {
      if (!hasRole(user, ["purchasing"])) return json({ error: "Akses ditolak. Role tidak sesuai." }, 403);
      const rows = await all(
        env,
        `SELECT g.*, u.username AS created_by_name
         FROM gelondong_stock g
         LEFT JOIN users u ON u.id = g.created_by
         ORDER BY COALESCE(g.departure_date, g.arrival_date) DESC, g.id DESC`
      );
      const summary = await all(
        env,
        `SELECT goods_name, COALESCE(SUM(weight), 0) AS total_weight, COALESCE(SUM(jumlah_karung), 0) AS total_karung
         FROM gelondong_stock WHERE status = 'at_mill'
         GROUP BY goods_name ORDER BY goods_name ASC`
      );
      return json({ data: rows, summary });
    }

    if (path === "/api/purchasing/gelondong-suppliers" && request.method === "GET") {
      return json({ data: await all(env, "SELECT * FROM gelondong_suppliers ORDER BY name ASC") });
    }
    if (path === "/api/purchasing/jasa-giling" && request.method === "GET") {
      return json({ data: await all(env, "SELECT * FROM jasa_giling ORDER BY name ASC") });
    }

    if (path === "/api/purchasing/supplier-dp" && request.method === "GET") {
      if (!hasRole(user, ["purchasing"])) return json({ error: "Akses ditolak. Role tidak sesuai." }, 403);
      const rows = await all(
        env,
        `SELECT sd.id, sd.supplier_name, sd.amount, sd.payment_date, sd.notes,
                COALESCE(sd.status, 'aktif') as status,
                COALESCE(sd.party_kind, 'supplier') as party_kind,
                COALESCE(sd.supplier_code, '') as supplier_code,
                sd.created_at, sd.updated_at, u.username as created_by_name
         FROM supplier_dp sd
         LEFT JOIN users u ON sd.created_by = u.id
         ORDER BY sd.payment_date DESC, sd.created_at DESC`
      );
      return json({ data: rows, summary: [] });
    }

    if (path === "/api/purchasing/stock/summary" && request.method === "GET") {
      return json({ data: await stockSummary(env) });
    }

    if (path === "/api/purchasing/stock/total" && request.method === "GET") {
      const incoming = await first(
        env,
        `SELECT SUM(weight) as total FROM incoming_stock
         WHERE is_return_goods = 0 AND COALESCE(return_type, '') != 'supplier'`
      );
      const outgoing = await first(
        env,
        `SELECT SUM(weight) as total FROM outgoing_stock WHERE COALESCE(bypass_warehouse, 0) = 0`
      );
      return json({ total: Math.max(0, toNumber(incoming?.total) - toNumber(outgoing?.total)) });
    }

    if (path === "/api/purchasing/dashboard/total-weight" && request.method === "GET") {
      const summary = await stockSummary(env);
      const newGoodsTotal = summary.reduce((sum, item) => sum + (item.total_quantity > 0 ? item.total_quantity : 0), 0);
      const returns = await first(env, "SELECT SUM(weight) as total FROM incoming_stock WHERE is_return_goods = 1");
      return json({ totalWeight: newGoodsTotal + Math.max(0, toNumber(returns?.total)) });
    }

    if (path === "/api/sales/outgoing-stock" && request.method === "GET") {
      const rows = await all(
        env,
        `SELECT o.*, u.username as created_by_name
         FROM outgoing_stock o
         LEFT JOIN users u ON o.created_by = u.id
         ORDER BY o.created_at DESC`
      );
      return json({ data: rows });
    }

    if (path === "/api/sales/customers" && request.method === "GET") {
      const rows = await all(
        env,
        `SELECT id, customer_name, phone, address, information, created_at, updated_at
         FROM customers ORDER BY customer_name ASC`
      );
      return json({ data: rows });
    }

    if (path === "/api/sales/payment-accounts" && request.method === "GET") {
      const rows = await all(
        env,
        `SELECT id, account_name, bank_name, account_number, COALESCE(is_invoice, 0) AS is_invoice, created_at, updated_at
         FROM payment_accounts ORDER BY account_name ASC`
      );
      return json({
        data: rows.map((row) => ({
          ...row,
          is_invoice: row.is_invoice === 1 || row.is_invoice === true || row.is_invoice === "1",
        })),
      });
    }

    if (path === "/api/manager/incoming-stock" && request.method === "GET") {
      if (!hasRole(user, ["manager"])) return json({ error: "Akses ditolak. Role tidak sesuai." }, 403);
      return json({ data: await incomingRows(env) });
    }
    if (path === "/api/manager/outgoing-stock" && request.method === "GET") {
      if (!hasRole(user, ["manager"])) return json({ error: "Akses ditolak. Role tidak sesuai." }, 403);
      const rows = await all(
        env,
        `SELECT o.*, u.username as created_by_name
         FROM outgoing_stock o
         LEFT JOIN users u ON o.created_by = u.id
         ORDER BY o.created_at DESC`
      );
      return json({ data: rows });
    }
    if (path === "/api/manager/dashboard" && request.method === "GET") {
      if (!hasRole(user, ["manager"])) return json({ error: "Akses ditolak. Role tidak sesuai." }, 403);
      const incoming = await first(env, "SELECT COUNT(*) as count FROM incoming_stock");
      const outgoing = await first(env, "SELECT COUNT(*) as count FROM outgoing_stock");
      return json({
        incoming_stock_count: incoming?.count || 0,
        outgoing_stock_count: outgoing?.count || 0,
      });
    }

    return json({ error: "Fitur ini belum dipindah ke Cloudflare" }, 501);
  } catch (error) {
    return json({ error: "Error mengambil data", details: error.message }, 500);
  }
}
