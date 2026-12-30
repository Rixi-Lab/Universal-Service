require('dotenv').config();
const fs = require('fs');
const net = require('net');
const axios = require('axios');
const path = require('path');
const { spawn } = require('child_process');
const connectDB = require('./config/db');

const urlIn = "https://universalservice.rixilab.in";

const interval = 60000;

function reloadWebsite() {
  axios
    .get(urlIn)
    .then((response) => {
      // console.log("website reloded rixilab.in");
    })
    .catch((error) => {
      console.error(`Error (.in) : ${error.message}`);
    });
}

setInterval(reloadWebsite, interval);

const PORT = process.env.PORT || 3000;
let managedMongod = null;

function isPortOpen(host, port, timeout = 400) {
  return new Promise(resolve => {
    const socket = net.createConnection({ host, port });
    const done = ok => { socket.destroy(); resolve(ok); };
    socket.setTimeout(timeout);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

function findCachedMongod() {
  const cacheDir = path.join(__dirname, 'node_modules', '.cache', 'mongodb-memory-server');
  if (!fs.existsSync(cacheDir)) return null;
  const bin = fs.readdirSync(cacheDir).find(f =>
    process.platform === 'win32' ? /^mongod.*\.exe$/i.test(f) : /^mongod/.test(f)
  );
  return bin ? path.join(cacheDir, bin) : null;
}

async function ensureLocalMongo() {
  if (process.env.NODE_ENV === 'production') return;
  if (connectDB.getDbMode() === 'atlas') return;
  const uri = connectDB.getMongoUri();
  const match = uri.match(/^mongodb:\/\/(127\.0\.0\.1|localhost)(?::(\d+))?(?:\/|$|\?)/i);
  if (!match) return;
  const port = Number(match[2] || 27017);
  if (await isPortOpen('127.0.0.1', port)) return;

  const mongodPath = findCachedMongod();
  if (!mongodPath) return;

  const dbPath = process.env.MONGODB_DBPATH || (process.platform === 'win32' ? 'C:\\data\\db' : path.join(__dirname, '.data-db'));
  fs.mkdirSync(dbPath, { recursive: true });
  console.log(`Local MongoDB not running on port ${port}; starting cached mongod (${dbPath})...`);

  managedMongod = spawn(mongodPath, ['--dbpath', dbPath, '--bind_ip', '127.0.0.1', '--port', String(port)], {
    stdio: 'ignore',
    windowsHide: true
  });
  managedMongod.on('error', err => console.error('Failed to start local MongoDB:', err.message));

  const stopMongod = () => {
    if (managedMongod && !managedMongod.killed) {
      managedMongod.kill();
      managedMongod = null;
    }
  };
  process.on('exit', stopMongod);
  process.on('SIGINT', () => { stopMongod(); process.exit(0); });
  process.on('SIGTERM', () => { stopMongod(); process.exit(0); });

  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (managedMongod.exitCode !== null) throw new Error(`Local mongod exited with code ${managedMongod.exitCode}`);
    if (await isPortOpen('127.0.0.1', port)) return;
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for local MongoDB on port ${port}`);
}

ensureLocalMongo()
  .then(() => connectDB())
  .then(() => {
    const app = require('./app');
    app.listen(PORT, () => console.log(`Universal Service running: http://localhost:${PORT}  Admin: http://localhost:${PORT}/admin/login`));
  })
  .catch(err => {
    console.error('DB connection failed:', err.message);
    process.exit(1);
  });
