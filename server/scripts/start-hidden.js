const { spawn } = require('child_process');
const path = require('path');

const mode = process.argv[2];
const rootDir = path.resolve(__dirname, '..', '..');

const commands = {
  dev: 'npm run dev',
  lan: 'set SERVE_CLIENT=true&& set HOST=0.0.0.0&& node server/index.js',
};

if (!commands[mode]) {
  console.error('Mode tidak valid. Gunakan "dev" atau "lan".');
  process.exit(1);
}

const child = spawn(
  process.env.ComSpec || 'cmd.exe',
  ['/d', '/s', '/c', commands[mode]],
  {
    cwd: rootDir,
    detached: true,
    windowsHide: true,
    stdio: 'ignore',
  }
);

child.unref();
console.log(`Aplikasi mode ${mode} dijalankan di background.`);
