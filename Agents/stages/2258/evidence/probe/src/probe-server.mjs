import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const port = Number(process.argv[2] || 6340);
const here = path.dirname(fileURLToPath(import.meta.url));
const logFile = path.join(here, `server-${port}.log`);

function log(line) {
  const s = `${new Date().toISOString()} ${line}`;
  console.log(s);
  fs.appendFileSync(logFile, s + '\n');
}

// The page is served from file://, so its origin is null and CORS must allow it.
const cors = { 'Access-Control-Allow-Origin': '*' };

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (!(url.pathname === '/log' && req.method === 'POST')) log(`req ${req.method} ${req.url}`);
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { ...cors, 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Allow-Headers': '*' });
    res.end();
  } else if (url.pathname === '/log' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => { log('devlog ' + body.trim()); res.writeHead(204, cors); res.end(); });
    return;
  } else if (url.pathname === '/ping') {
    res.writeHead(200, { ...cors, 'Content-Type': 'text/plain' });
    res.end('pong');
  } else if (url.pathname === '/stream') {
    res.writeHead(200, { ...cors, 'Content-Type': 'text/plain', 'Transfer-Encoding': 'chunked', 'Cache-Control': 'no-store' });
    let i = 0;
    const t = setInterval(() => {
      i++;
      res.write(`chunk ${i}\n`);
      if (i >= 60) { clearInterval(t); res.end(); log('stream done'); }
    }, 1000);
    res.on('close', () => { clearInterval(t); if (i < 60) log(`stream closed early at ${i}`); });
  } else {
    res.writeHead(404, cors);
    res.end('not found');
  }
}).listen(port, '127.0.0.1', () => log(`listening 127.0.0.1:${port}`));
