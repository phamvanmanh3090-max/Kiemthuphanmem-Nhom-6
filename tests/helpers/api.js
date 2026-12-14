const http = require('node:http');
const { PassThrough } = require('node:stream');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const testDbPath = path.join(os.tmpdir(), `anhmen-jest-${process.pid}-${Math.random().toString(16).slice(2)}.db`);
let app;
let database;

async function setup() {
  process.env.DB_PATH = testDbPath;
  database = require('../../src/db/database');
  const { seedDatabase } = require('../../src/db/seed');
  ({ createApp: appFactory } = require('../../src/app'));
  seedDatabase(database.getDatabase(testDbPath), { force: true });
  app = appFactory();
}

let appFactory;

async function teardown() {
  database.closeDatabase();
  for (const suffix of ['', '-wal', '-shm']) {
    const file = testDbPath + suffix;
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
}

function req(method, urlPath, { token, body } = {}) {
  return new Promise((resolve, reject) => {
    const socket = new PassThrough();
    const rawReq = new http.IncomingMessage(socket);
    rawReq.method = method;
    rawReq.url = urlPath;
    rawReq.headers = { host: 'localhost', 'content-type': 'application/json' };
    if (token) rawReq.headers.authorization = `Bearer ${token}`;
    const payload = body !== undefined ? Buffer.from(JSON.stringify(body), 'utf8') : null;
    if (payload) rawReq.headers['content-length'] = String(payload.length);
    const res = new http.ServerResponse(rawReq);
    const chunks = [];
    res.assignSocket(new PassThrough());
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);
    res.write = (chunk, encoding, cb) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      return origWrite(chunk, encoding, cb);
    };
    res.end = (chunk, encoding, cb) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      const rawText = Buffer.concat(chunks).toString('utf8');
      const sepIdx = rawText.indexOf('\r\n\r\n');
      const bodyStr = sepIdx !== -1 && rawText.startsWith('HTTP/') ? rawText.slice(sepIdx + 4) : rawText;
      let data = null;
      try { data = bodyStr ? JSON.parse(bodyStr) : null; } catch (_) { data = bodyStr; }
      origEnd(chunk, encoding, cb);
      resolve({ status: res.statusCode, data });
    };
    app.handle(rawReq, res, (err) => { if (err) reject(err); });
    if (payload) rawReq.push(payload);
    rawReq.push(null);
  });
}

module.exports = { setup, teardown, req };
