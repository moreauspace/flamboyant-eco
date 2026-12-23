import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mysql from "mysql2/promise";
import dotenv from "dotenv";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
dotenv.config({ path: path.join(root, ".env") });

const outFile = path.join(root, "cloudflare", "flamboyant-d1.sql");
const MAX_STATEMENT_BYTES = 80_000;

const sqliteType = (mysqlType) => {
  const type = String(mysqlType || "").toLowerCase();
  if (/(int|bool|bit)/.test(type)) return "INTEGER";
  if (/(decimal|numeric|float|double|real)/.test(type)) return "REAL";
  if (/(blob|binary)/.test(type)) return "BLOB";
  return "TEXT";
};

const quoteIdent = (name) => `"${String(name).replaceAll('"', '""')}"`;

const sqlValue = (value) => {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "NULL";
  if (typeof value === "bigint") return value.toString();
  if (Buffer.isBuffer(value)) return `X'${value.toString("hex")}'`;
  if (value instanceof Date) {
    const iso = value.toISOString().slice(0, 19).replace("T", " ");
    return `'${iso}'`;
  }
  return `'${String(value).replaceAll("'", "''")}'`;
};

const convertDefault = (column) => {
  if (column.COLUMN_DEFAULT === null || column.COLUMN_DEFAULT === undefined) return "";
  const raw = String(column.COLUMN_DEFAULT);
  if (/^CURRENT_TIMESTAMP/i.test(raw)) return " DEFAULT CURRENT_TIMESTAMP";
  if (/^-?\d+(\.\d+)?$/.test(raw)) return ` DEFAULT ${raw}`;
  return ` DEFAULT ${sqlValue(raw.replace(/^'|'$/g, ""))}`;
};

const convertCreateTable = (table, columns, indexes) => {
  const pkCols = indexes
    .filter((index) => index.INDEX_NAME === "PRIMARY")
    .sort((a, b) => a.SEQ_IN_INDEX - b.SEQ_IN_INDEX)
    .map((index) => index.COLUMN_NAME);
  const autoCol = columns.find((column) => String(column.EXTRA || "").includes("auto_increment"));
  const singleIntegerPk =
    pkCols.length === 1 &&
    autoCol &&
    autoCol.COLUMN_NAME === pkCols[0] &&
    sqliteType(autoCol.DATA_TYPE) === "INTEGER";

  const lines = columns.map((column) => {
    const parts = [quoteIdent(column.COLUMN_NAME)];
    if (singleIntegerPk && column.COLUMN_NAME === pkCols[0]) {
      parts.push("INTEGER PRIMARY KEY AUTOINCREMENT");
    } else {
      parts.push(sqliteType(column.DATA_TYPE));
      if (column.IS_NULLABLE === "NO") parts.push("NOT NULL");
      const defaultSql = convertDefault(column);
      if (defaultSql) parts.push(defaultSql.trim());
    }
    return `  ${parts.join(" ")}`;
  });

  if (!singleIntegerPk && pkCols.length) {
    lines.push(`  PRIMARY KEY (${pkCols.map(quoteIdent).join(", ")})`);
  }

  const uniqueIndexes = new Map();
  for (const index of indexes) {
    if (index.INDEX_NAME === "PRIMARY" || Number(index.NON_UNIQUE) !== 0) continue;
    if (!uniqueIndexes.has(index.INDEX_NAME)) uniqueIndexes.set(index.INDEX_NAME, []);
    uniqueIndexes.get(index.INDEX_NAME).push(index);
  }
  for (const cols of uniqueIndexes.values()) {
    const names = cols
      .sort((a, b) => a.SEQ_IN_INDEX - b.SEQ_IN_INDEX)
      .map((col) => quoteIdent(col.COLUMN_NAME));
    lines.push(`  UNIQUE (${names.join(", ")})`);
  }

  return `CREATE TABLE ${quoteIdent(table)} (\n${lines.join(",\n")}\n);`;
};

const convertIndexes = (table, indexes) => {
  const grouped = new Map();
  for (const index of indexes) {
    if (index.INDEX_NAME === "PRIMARY" || Number(index.NON_UNIQUE) === 0) continue;
    if (!grouped.has(index.INDEX_NAME)) grouped.set(index.INDEX_NAME, []);
    grouped.get(index.INDEX_NAME).push(index);
  }
  return [...grouped.entries()].map(([name, cols]) => {
    const names = cols
      .sort((a, b) => a.SEQ_IN_INDEX - b.SEQ_IN_INDEX)
      .map((col) => quoteIdent(col.COLUMN_NAME));
    return `CREATE INDEX ${quoteIdent(`${table}_${name}`)} ON ${quoteIdent(table)} (${names.join(", ")});`;
  });
};

const insertStatements = (table, columns, rows) => {
  if (!rows.length) return [];
  const colSql = columns.map(quoteIdent).join(", ");
  const statements = [];
  let batch = [];
  let batchBytes = 0;

  const flush = () => {
    if (!batch.length) return;
    statements.push(
      `INSERT INTO ${quoteIdent(table)} (${colSql}) VALUES\n${batch.join(",\n")};`
    );
    batch = [];
    batchBytes = 0;
  };

  for (const row of rows) {
    const values = `(${columns.map((column) => sqlValue(row[column])).join(", ")})`;
    const nextBytes = Buffer.byteLength(values, "utf8") + 2;
    if (batch.length && batchBytes + nextBytes > MAX_STATEMENT_BYTES) flush();
    if (nextBytes > MAX_STATEMENT_BYTES) {
      throw new Error(`Row in ${table} exceeds D1 statement limit`);
    }
    batch.push(`  ${values}`);
    batchBytes += nextBytes;
  }
  flush();
  return statements;
};

const main = async () => {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME || "flamboyant",
    dateStrings: true,
  });

  const [tables] = await conn.query(
    `SELECT TABLE_NAME AS name
     FROM information_schema.tables
     WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'
     ORDER BY TABLE_NAME`
  );

  const chunks = [
    "-- Flamboyant MySQL export for Cloudflare D1",
    "PRAGMA defer_foreign_keys = true;",
  ];

  for (const { name } of tables) {
    const [columns] = await conn.query(
      `SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE, COLUMN_DEFAULT, EXTRA
       FROM information_schema.columns
       WHERE table_schema = DATABASE() AND table_name = ?
       ORDER BY ORDINAL_POSITION`,
      [name]
    );
    const [indexes] = await conn.query(
      `SELECT INDEX_NAME, NON_UNIQUE, SEQ_IN_INDEX, COLUMN_NAME
       FROM information_schema.statistics
       WHERE table_schema = DATABASE() AND table_name = ?
       ORDER BY INDEX_NAME, SEQ_IN_INDEX`,
      [name]
    );
    const [rows] = await conn.query(`SELECT * FROM \`${name}\``);
    chunks.push(`DROP TABLE IF EXISTS ${quoteIdent(name)};`);
    chunks.push(convertCreateTable(name, columns, indexes));
    chunks.push(...insertStatements(name, columns.map((column) => column.COLUMN_NAME), rows));
    chunks.push(...convertIndexes(name, indexes));
    console.error(`${name}: ${rows.length}`);
  }

  fs.writeFileSync(outFile, `${chunks.join("\n\n")}\n`, "utf8");
  await conn.end();
  console.error(`Wrote ${outFile}`);
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
