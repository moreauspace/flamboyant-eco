const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const mode = process.argv[2];
const rootDir = path.resolve(__dirname, '..', '..');
const nodeExe = process.execPath;

if (mode !== 'dev' && mode !== 'lan') {
  console.error('Mode tidak valid. Gunakan "dev" atau "lan".');
  process.exit(1);
}

function escapePsSingleQuotes(value) {
  return String(value).replace(/'/g, "''");
}

/**
 * Start a process with no visible console window on Windows.
 * Using PowerShell Start-Process -WindowStyle Hidden is more reliable than
 * spawn(..., { windowsHide: true }) when the child is node.exe (console app).
 */
function startHidden(exe, args, options = {}) {
  const cwd = options.cwd || rootDir;
  const envExtra = options.env || {};

  const envAssignments = Object.entries(envExtra)
    .map(([key, value]) => `$env:${key}='${escapePsSingleQuotes(value)}';`)
    .join(' ');

  const argList = args.map((arg) => `'${escapePsSingleQuotes(arg)}'`).join(',');

  const psCommand = [
    envAssignments,
    `Start-Process -FilePath '${escapePsSingleQuotes(exe)}'`,
    `-ArgumentList @(${argList})`,
    `-WorkingDirectory '${escapePsSingleQuotes(cwd)}'`,
    '-WindowStyle Hidden',
  ]
    .filter(Boolean)
    .join(' ');

  const child = spawn(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command', psCommand],
    {
      cwd: rootDir,
      detached: true,
      windowsHide: true,
      stdio: 'ignore',
    }
  );

  child.unref();
}

if (mode === 'lan') {
  startHidden(nodeExe, [path.join(rootDir, 'server', 'index.js')], {
    env: {
      SERVE_CLIENT: 'true',
      HOST: '0.0.0.0',
    },
  });
  console.log('Aplikasi mode lan dijalankan di background (tanpa jendela Node).');
  process.exit(0);
}

// mode === 'dev'
const nodemonJs = path.join(rootDir, 'node_modules', 'nodemon', 'bin', 'nodemon.js');
if (fs.existsSync(nodemonJs)) {
  startHidden(nodeExe, [nodemonJs, path.join(rootDir, 'server', 'index.js')]);
} else {
  startHidden(nodeExe, [path.join(rootDir, 'server', 'index.js')]);
}

const reactStartJs = path.join(
  rootDir,
  'client',
  'node_modules',
  'react-scripts',
  'scripts',
  'start.js'
);

if (!fs.existsSync(reactStartJs)) {
  console.error('react-scripts tidak ditemukan. Jalankan npm install di folder client.');
  process.exit(1);
}

startHidden(nodeExe, [reactStartJs], {
  cwd: path.join(rootDir, 'client'),
  env: {
    BROWSER: 'none',
    PORT: '3000',
    HOST: '0.0.0.0',
  },
});

console.log('Aplikasi mode dev dijalankan di background (tanpa jendela Node).');
process.exit(0);
