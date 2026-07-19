const { spawn, spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const mode = process.argv[2];
const rootDir = path.resolve(__dirname, '..', '..');
const nodeExe = process.execPath;
const logsDir = path.join(rootDir, 'logs');
const clientBuildIndex = path.join(rootDir, 'client', 'build', 'index.html');

if (mode !== 'dev' && mode !== 'lan') {
  console.error('Mode tidak valid. Gunakan "dev" atau "lan".');
  process.exit(1);
}

if (!fs.existsSync(logsDir)) {
  fs.mkdirSync(logsDir, { recursive: true });
}

function ensureClientBuild() {
  if (fs.existsSync(clientBuildIndex)) {
    return;
  }

  console.log('client/build belum ada. Menjalankan npm run build:client ...');
  const result = spawnSync(
    process.env.ComSpec || 'cmd.exe',
    ['/d', '/s', '/c', 'npm run build:client'],
    {
      cwd: rootDir,
      env: { ...process.env, CI: '', GENERATE_SOURCEMAP: 'false' },
      stdio: 'inherit',
      windowsHide: true,
    }
  );

  if (result.status !== 0) {
    throw new Error(
      'Build frontend gagal. Periksa error di atas, lalu jalankan: npm run build:client'
    );
  }

  if (!fs.existsSync(clientBuildIndex)) {
    throw new Error(
      'Build selesai tapi client/build/index.html tetap tidak ada.'
    );
  }

  console.log('Build frontend selesai.');
}

/**
 * Start Node without a visible console window.
 * IMPORTANT: pass args as an array (shell:false) so paths with spaces
 * like "D:\\Cursor Code\\..." are not split.
 */
function startHidden(exe, args, options = {}) {
  const cwd = options.cwd || rootDir;
  const env = { ...process.env, ...(options.env || {}) };
  const outPath = options.outLog || path.join(logsDir, 'app-out.log');
  const errPath = options.errLog || path.join(logsDir, 'app-err.log');

  const outFd = fs.openSync(outPath, 'a');
  const errFd = fs.openSync(errPath, 'a');

  const stamp = `\n===== ${new Date().toISOString()} start ${path.basename(String(args[0] || exe))} =====\n`;
  fs.writeSync(outFd, stamp);
  fs.writeSync(errFd, stamp);

  const child = spawn(exe, args, {
    cwd,
    env,
    detached: true,
    windowsHide: true,
    shell: false,
    stdio: ['ignore', outFd, errFd],
  });

  child.unref();

  try {
    fs.closeSync(outFd);
  } catch (_) {}
  try {
    fs.closeSync(errFd);
  } catch (_) {}

  if (!child.pid) {
    throw new Error(`Gagal menjalankan: ${exe} ${args.join(' ')}`);
  }

  return child.pid;
}

function writePid(name, pid) {
  fs.writeFileSync(path.join(logsDir, `${name}.pid`), String(pid), 'utf8');
}

try {
  if (mode === 'lan') {
    ensureClientBuild();

    const pid = startHidden(nodeExe, [path.join(rootDir, 'server', 'index.js')], {
      env: {
        SERVE_CLIENT: 'true',
        HOST: '0.0.0.0',
      },
      outLog: path.join(logsDir, 'server-out.log'),
      errLog: path.join(logsDir, 'server-err.log'),
    });
    writePid('server', pid);
    console.log(`Aplikasi mode lan dijalankan di background (PID ${pid}).`);
    console.log(`Log: ${path.join(logsDir, 'server-out.log')}`);
    process.exit(0);
  }

  // mode === 'dev'
  const nodemonJs = path.join(rootDir, 'node_modules', 'nodemon', 'bin', 'nodemon.js');
  let serverPid;
  if (fs.existsSync(nodemonJs)) {
    serverPid = startHidden(nodeExe, [nodemonJs, path.join(rootDir, 'server', 'index.js')], {
      outLog: path.join(logsDir, 'server-out.log'),
      errLog: path.join(logsDir, 'server-err.log'),
    });
  } else {
    serverPid = startHidden(nodeExe, [path.join(rootDir, 'server', 'index.js')], {
      outLog: path.join(logsDir, 'server-out.log'),
      errLog: path.join(logsDir, 'server-err.log'),
    });
  }
  writePid('server', serverPid);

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

  const clientPid = startHidden(nodeExe, [reactStartJs], {
    cwd: path.join(rootDir, 'client'),
    env: {
      BROWSER: 'none',
      PORT: '3000',
      HOST: '0.0.0.0',
    },
    outLog: path.join(logsDir, 'client-out.log'),
    errLog: path.join(logsDir, 'client-err.log'),
  });
  writePid('client', clientPid);

  console.log(`Aplikasi mode dev dijalankan di background (server PID ${serverPid}, client PID ${clientPid}).`);
  console.log(`Log server: ${path.join(logsDir, 'server-out.log')}`);
  console.log(`Log client: ${path.join(logsDir, 'client-out.log')}`);
  process.exit(0);
} catch (err) {
  console.error('[ERROR]', err.message || err);
  process.exit(1);
}
