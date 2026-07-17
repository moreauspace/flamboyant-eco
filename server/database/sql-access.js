const readline = require('readline');

// Uses the same adapter as the backend (SQLite by default, MySQL if DB_TYPE=mysql or DB_HOST is set)
const db = require('./db');

const DB_TYPE = (process.env.DB_TYPE || '').toLowerCase();
const isMySql = DB_TYPE === 'mysql' || Boolean(process.env.DB_HOST);
const DB_NAME = process.env.DB_NAME || 'flamboyant';

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  prompt: 'SQL> '
});

console.log('========================================');
console.log('  SQL Access Tool - Flamboyant Database');
console.log('========================================');
console.log('');
console.log('Commands:');
console.log('  - Type SQL queries and press Enter');
console.log('  - Type .tables to list all tables');
console.log('  - Type .schema <table> to see table structure');
console.log('  - Type .exit or .quit to exit');
console.log('  - Type .help to show this help');
console.log('');
console.log('Examples:');
console.log('  SELECT * FROM users;');
console.log('  SELECT COUNT(*) FROM incoming_stock;');
console.log('  .tables');
console.log('  .schema users');
console.log('');
console.log('========================================');
console.log('');

// Helper function to execute SQL query
function executeQuery(sql) {
  return new Promise((resolve, reject) => {
    // Remove trailing semicolon if exists
    sql = sql.trim().replace(/;$/, '');
    
    db.all(sql, [], (err, rows) => {
      if (err) {
        reject(err);
      } else {
        resolve(rows);
      }
    });
  });
}

// Helper function to execute SQL command (INSERT, UPDATE, DELETE)
function executeCommand(sql) {
  return new Promise((resolve, reject) => {
    sql = sql.trim().replace(/;$/, '');
    
    db.run(sql, [], function(err) {
      if (err) {
        reject(err);
      } else {
        resolve({
          changes: this.changes,
          lastID: this.lastID
        });
      }
    });
  });
}

// Helper function to get table names
function getTables() {
  return new Promise((resolve, reject) => {
    if (isMySql) {
      db.all(
        `SELECT table_name as name
         FROM information_schema.tables
         WHERE table_schema = ?
         ORDER BY table_name`,
        [DB_NAME],
        (err, rows) => {
          if (err) return reject(err);
          resolve(rows.map(row => row.name));
        }
      );
      return;
    }

    db.all("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name", [], (err, rows) => {
      if (err) return reject(err);
      resolve(rows.map(row => row.name));
    });
  });
}

// Helper function to get table schema
function getSchema(tableName) {
  return new Promise((resolve, reject) => {
    if (isMySql) {
      db.all(
        `SELECT
           COLUMN_NAME,
           COLUMN_TYPE,
           IS_NULLABLE,
           COLUMN_DEFAULT,
           EXTRA
         FROM information_schema.columns
         WHERE table_schema = ? AND table_name = ?
         ORDER BY ORDINAL_POSITION`,
        [DB_NAME, tableName],
        (err, rows) => {
          if (err) return reject(err);
          // Normalize to match sqlite-like output used below
          resolve(
            rows.map(r => ({
              name: r.COLUMN_NAME,
              type: r.COLUMN_TYPE,
              notnull: r.IS_NULLABLE === 'NO' ? 1 : 0,
              dflt_value: r.COLUMN_DEFAULT,
            }))
          );
        }
      );
      return;
    }

    db.all(`PRAGMA table_info(${tableName})`, [], (err, rows) => {
      if (err) return reject(err);
      resolve(rows);
    });
  });
}

// Format and display results
function displayResults(rows) {
  if (!rows || rows.length === 0) {
    console.log('(no rows)');
    return;
  }

  // Get column names
  const columns = Object.keys(rows[0]);
  
  // Calculate column widths
  const widths = columns.map(col => {
    const headerWidth = col.length;
    const dataWidth = Math.max(...rows.map(row => {
      const value = row[col];
      return value !== null && value !== undefined ? String(value).length : 4;
    }));
    return Math.max(headerWidth, dataWidth, 10);
  });

  // Print header
  const header = columns.map((col, i) => col.padEnd(widths[i])).join(' | ');
  console.log(header);
  console.log(columns.map((_, i) => '-'.repeat(widths[i])).join('-+-'));

  // Print rows
  rows.forEach(row => {
    const line = columns.map((col, i) => {
      const value = row[col];
      const str = value !== null && value !== undefined ? String(value) : 'NULL';
      return str.padEnd(widths[i]);
    }).join(' | ');
    console.log(line);
  });

  console.log(`\n(${rows.length} row${rows.length !== 1 ? 's' : ''})`);
}

rl.prompt();

let multiLine = '';
let inMultiLine = false;

rl.on('line', async (input) => {
  input = input.trim();

  // Skip empty lines
  if (!input && !inMultiLine) {
    rl.prompt();
    return;
  }

  // Handle multi-line SQL (if line doesn't end with semicolon)
  if (input && !input.endsWith(';') && !input.startsWith('.')) {
    multiLine += input + ' ';
    inMultiLine = true;
    rl.prompt();
    return;
  }

  // Combine multi-line
  if (inMultiLine) {
    input = multiLine + input;
    multiLine = '';
    inMultiLine = false;
  }

  // Handle commands
  if (input.startsWith('.')) {
    const command = input.substring(1).toLowerCase().trim();
    
    if (command === 'exit' || command === 'quit') {
      console.log('Goodbye!');
      db.close();
      rl.close();
      return;
    }
    
    if (command === 'help') {
      console.log('');
      console.log('Commands:');
      console.log('  .tables              - List all tables');
      console.log('  .schema <table>      - Show table structure');
      console.log('  .exit / .quit        - Exit SQL access tool');
      console.log('  .help                - Show this help');
      console.log('');
      rl.prompt();
      return;
    }
    
    if (command === 'tables') {
      try {
        const tables = await getTables();
        console.log('');
        console.log('Tables:');
        tables.forEach(table => console.log('  -', table));
        console.log('');
      } catch (err) {
        console.error('Error:', err.message);
      }
      rl.prompt();
      return;
    }
    
    if (command.startsWith('schema ')) {
      const tableName = command.substring(7).trim();
      if (!tableName) {
        console.error('Usage: .schema <table_name>');
        rl.prompt();
        return;
      }
      try {
        const schema = await getSchema(tableName);
        console.log('');
        console.log(`Schema for table "${tableName}":`);
        console.log('');
        schema.forEach(col => {
          console.log(`  ${col.name.padEnd(20)} ${col.type.padEnd(15)} ${col.notnull ? 'NOT NULL' : ''} ${col.dflt_value ? `DEFAULT ${col.dflt_value}` : ''}`);
        });
        console.log('');
      } catch (err) {
        console.error('Error:', err.message);
      }
      rl.prompt();
      return;
    }
    
    console.error(`Unknown command: ${command}`);
    rl.prompt();
    return;
  }

  // Handle SQL queries
  try {
    const upperInput = input.toUpperCase().trim();
    
    // Determine if it's a SELECT query or a command (INSERT, UPDATE, DELETE)
    if (upperInput.startsWith('SELECT')) {
      const rows = await executeQuery(input);
      console.log('');
      displayResults(rows);
      console.log('');
    } else {
      // For INSERT, UPDATE, DELETE, etc.
      const result = await executeCommand(input);
      console.log('');
      if (result.lastID) {
        console.log(`✅ Success. Last insert ID: ${result.lastID}`);
      } else {
        console.log(`✅ Success. Rows affected: ${result.changes}`);
      }
      console.log('');
    }
  } catch (err) {
    console.error('');
    console.error('❌ Error:', err.message);
    console.error('');
  }

  rl.prompt();
});

rl.on('close', () => {
  console.log('\nGoodbye!');
  db.close();
  process.exit(0);
});

// Handle Ctrl+C gracefully
process.on('SIGINT', () => {
  console.log('\n\nGoodbye!');
  db.close();
  rl.close();
  process.exit(0);
});