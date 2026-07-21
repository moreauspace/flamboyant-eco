const db = require('../database/db');

const extractSupplierCodeFromItemCode = (itemCode) => {
  const code = String(itemCode || '').trim();
  if (!code) return '';
  const dash = code.indexOf('-');
  return dash > 0 ? code.slice(0, dash).trim() : '';
};

const lookupSupplierAddress = (supplierName, supplierCodeHint, callback) => {
  const name = String(supplierName || '').trim();
  const code = String(supplierCodeHint || '').trim();

  if (!name && !code) {
    callback(null, '');
    return;
  }

  db.get(
    `SELECT address FROM suppliers
     WHERE TRIM(supplier_name) = TRIM(?)
        OR LOWER(TRIM(supplier_name)) = LOWER(TRIM(?))
        OR (? <> '' AND TRIM(IFNULL(supplier_code, '')) = TRIM(?))
     ORDER BY
       CASE
         WHEN TRIM(supplier_name) = TRIM(?) THEN 0
         WHEN LOWER(TRIM(supplier_name)) = LOWER(TRIM(?)) THEN 1
         ELSE 2
       END
     LIMIT 1`,
    [name, name, code, code, name, name],
    (err, row) => {
      if (err) {
        callback(err, '');
        return;
      }
      callback(null, row ? String(row.address || '').trim() : '');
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

module.exports = {
  extractSupplierCodeFromItemCode,
  lookupSupplierAddress,
  resolveSupplierCanonicalName,
};
