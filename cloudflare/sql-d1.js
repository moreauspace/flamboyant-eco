const CONFLICT_KEYS = {
  attendance: "employee_id, date",
  demand_history: "product_name, record_date",
  accounting_settings: "setting_key",
  inventory_valuation: "product_name",
};

const mysqlFormatToSqlite = (fmt) =>
  String(fmt || "")
    .replace(/%i/g, "%M")
    .replace(/%s/g, "%S")
    .replace(/%T/g, "%H:%M:%S");

const translateOnDuplicate = (sql) =>
  sql.replace(
    /INSERT\s+INTO\s+[`"]?(\w+)[`"]?([\s\S]*?)ON DUPLICATE KEY UPDATE\s+([\s\S]+)$/i,
    (full, table, middle, updates) => {
      const conflict = CONFLICT_KEYS[String(table || "").toLowerCase()];
      if (!conflict) return full;
      const setClause = String(updates)
        .replace(/VALUES\s*\(\s*[`"]?(\w+)[`"]?\s*\)/gi, "excluded.$1")
        .replace(/;\s*$/, "")
        .trim();
      return `INSERT INTO ${table}${middle}ON CONFLICT(${conflict}) DO UPDATE SET ${setClause}`;
    }
  );

function translateSql(sql) {
  let out = String(sql || "");
  out = out.replace(/\bINSERT\s+IGNORE\s+INTO\b/gi, "INSERT OR IGNORE INTO");
  out = out.replace(/\bNOW\(\)/gi, "datetime('now')");
  out = out.replace(/\bCURDATE\(\)/gi, "date('now')");
  out = out.replace(/\bLEAST\s*\(/gi, "MIN(");
  out = out.replace(/\bGREATEST\s*\(/gi, "MAX(");
  out = out.replace(
    /DATE_FORMAT\s*\(\s*([^,]+?)\s*,\s*'([^']+)'\s*\)/gi,
    (_, expr, fmt) => `strftime('${mysqlFormatToSqlite(fmt)}', ${expr})`
  );
  if (/ON DUPLICATE KEY UPDATE/i.test(out)) {
    out = translateOnDuplicate(out);
  }
  return out;
}

module.exports = { translateSql };
