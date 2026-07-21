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

module.exports = {
  extractSupplierCodeFromItemCode,
  lookupSupplierAddress,
};
