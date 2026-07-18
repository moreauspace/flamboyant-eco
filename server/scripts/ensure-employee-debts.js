require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const mysql = require('mysql2/promise');

(async () => {
  const c = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'flamboyant',
    port: Number(process.env.DB_PORT || 3306),
  });

  await c.query(`
    CREATE TABLE IF NOT EXISTS employee_debts (
      id INT NOT NULL AUTO_INCREMENT,
      employee_id INT NOT NULL,
      amount DECIMAL(18,3) NOT NULL,
      remaining_amount DECIMAL(18,3) NOT NULL,
      description TEXT,
      debt_date DATE NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'open',
      created_by INT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_employee_debts_employee (employee_id),
      KEY idx_employee_debts_created_by (created_by),
      CONSTRAINT fk_employee_debts_employee
        FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
      CONSTRAINT fk_employee_debts_created_by
        FOREIGN KEY (created_by) REFERENCES users(id)
    ) ENGINE=InnoDB
  `);
  console.log('employee_debts OK');

  await c.query(`
    CREATE TABLE IF NOT EXISTS employee_debt_payments (
      id INT NOT NULL AUTO_INCREMENT,
      debt_id INT NOT NULL,
      amount DECIMAL(18,3) NOT NULL,
      payment_date DATE NOT NULL,
      method VARCHAR(20) NOT NULL DEFAULT 'manual',
      weekly_payroll_id INT NULL,
      notes TEXT,
      created_by INT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_edp_debt (debt_id),
      KEY idx_edp_payroll (weekly_payroll_id),
      KEY idx_edp_created_by (created_by),
      CONSTRAINT fk_employee_debt_payments_debt
        FOREIGN KEY (debt_id) REFERENCES employee_debts(id) ON DELETE CASCADE,
      CONSTRAINT fk_employee_debt_payments_payroll
        FOREIGN KEY (weekly_payroll_id) REFERENCES weekly_payroll(id) ON DELETE SET NULL,
      CONSTRAINT fk_employee_debt_payments_created_by
        FOREIGN KEY (created_by) REFERENCES users(id)
    ) ENGINE=InnoDB
  `);
  console.log('employee_debt_payments OK');

  const [t] = await c.query("SHOW TABLES LIKE 'employee_debt%'");
  console.log('tables:', t);

  // smoke insert
  const [emps] = await c.query('SELECT id FROM employees LIMIT 1');
  const [users] = await c.query('SELECT id FROM users LIMIT 1');
  const [r] = await c.query(
    `INSERT INTO employee_debts
     (employee_id, amount, remaining_amount, description, debt_date, status, created_by)
     VALUES (?, ?, ?, ?, ?, 'open', ?)`,
    [emps[0].id, 1000000, 1000000, 'test', '2026-07-17', users[0].id]
  );
  console.log('insert ok', r.insertId);
  await c.query('DELETE FROM employee_debts WHERE id = ?', [r.insertId]);
  console.log('cleanup ok');

  await c.end();
})().catch((e) => {
  console.error('FAILED:', e.message);
  process.exit(1);
});
