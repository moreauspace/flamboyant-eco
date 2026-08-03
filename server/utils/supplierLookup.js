const db = require('../database/db');

const extractSupplierCodeFromItemCode = (itemCode) => {
  const code = String(itemCode || '').trim();
  if (!code) return '';
  const dash = code.indexOf('-');
  return dash > 0 ? code.slice(0, dash).trim() : code;
};

const normalizeSupplierCode = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  // Item code "NUR1-03" → "NUR1"
  return extractSupplierCodeFromItemCode(raw).toUpperCase();
};

const lookupSupplierAddress = (supplierName, supplierCodeHint, callback) => {
  const name = String(supplierName || '').trim();
  const code = normalizeSupplierCode(supplierCodeHint);

  if (!name && !code) {
    callback(null, '');
    return;
  }

  // Utamakan supplier_code unik; nama hanya fallback jika unik / tanpa kode.
  if (code) {
    db.get(
      `SELECT address, supplier_name, supplier_code FROM suppliers
       WHERE TRIM(IFNULL(supplier_code, '')) = ?
          OR UPPER(TRIM(IFNULL(supplier_code, ''))) = ?
       LIMIT 1`,
      [code, code],
      (err, row) => {
        if (err) {
          callback(err, '');
          return;
        }
        if (row) {
          callback(null, String(row.address || '').trim());
          return;
        }
        // Kode tidak ketemu → jangan tebak dari nama ganda
        if (!name) {
          callback(null, '');
          return;
        }
        lookupAddressByUniqueName(name, callback);
      },
    );
    return;
  }

  lookupAddressByUniqueName(name, callback);
};

const lookupAddressByUniqueName = (name, callback) => {
  db.all(
    `SELECT address, supplier_code FROM suppliers
     WHERE TRIM(supplier_name) = TRIM(?)
        OR LOWER(TRIM(supplier_name)) = LOWER(TRIM(?))`,
    [name, name],
    (err, rows) => {
      if (err) {
        callback(err, '');
        return;
      }
      const list = rows || [];
      if (list.length === 1) {
        callback(null, String(list[0].address || '').trim());
        return;
      }
      // Nama ganda tanpa kode → jangan ambil sembarang alamat
      callback(null, '');
    },
  );
};

const resolveSupplierCanonicalName = (inputName, callback) => {
  const name = String(inputName || '').trim();
  if (!name) {
    callback(null, '');
    return;
  }

  db.get(
    `SELECT supplier_name FROM supplier_dp
     WHERE TRIM(supplier_name) = TRIM(?)
        OR LOWER(TRIM(supplier_name)) = LOWER(TRIM(?))
     ORDER BY
       CASE
         WHEN TRIM(supplier_name) = TRIM(?) THEN 0
         WHEN LOWER(TRIM(supplier_name)) = LOWER(TRIM(?)) THEN 1
         ELSE 2
       END
     LIMIT 1`,
    [name, name, name, name],
    (err, dpRow) => {
      if (err) {
        callback(err, name);
        return;
      }
      if (dpRow?.supplier_name) {
        callback(null, String(dpRow.supplier_name).trim());
        return;
      }

      db.get(
        `SELECT supplier_name FROM suppliers
         WHERE TRIM(supplier_name) = TRIM(?)
            OR LOWER(TRIM(supplier_name)) = LOWER(TRIM(?))
         ORDER BY
           CASE
             WHEN TRIM(supplier_name) = TRIM(?) THEN 0
             WHEN LOWER(TRIM(supplier_name)) = LOWER(TRIM(?)) THEN 1
             ELSE 2
           END
         LIMIT 1`,
        [name, name, name, name],
        (supErr, supRow) => {
          if (supErr) {
            callback(supErr, name);
            return;
          }
          callback(null, supRow?.supplier_name ? String(supRow.supplier_name).trim() : name);
        },
      );
    },
  );
};

/** Filter helper: baris stok masuk milik kode supplier tertentu. */
const rowMatchesSupplierCode = (itemCode, supplierCode) => {
  const want = normalizeSupplierCode(supplierCode);
  if (!want) return true;
  const got = normalizeSupplierCode(itemCode);
  return got === want;
};

module.exports = {
  extractSupplierCodeFromItemCode,
  normalizeSupplierCode,
  lookupSupplierAddress,
  resolveSupplierCanonicalName,
  rowMatchesSupplierCode,
};
