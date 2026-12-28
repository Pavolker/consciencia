import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getStats,
  searchExperiments,
  getExperiment,
  getGraph,
  queryIndex,
  evaluateDecision,
} from './api-core.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT || 3456);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    return res.end();
  }

  const url = new URL(req.url || '/', `http://localhost:${PORT}`);
  const pathname = url.pathname;

  try {
    if (req.method === 'GET' && pathname === '/api/stats') {
      return sendJson(res, 200, getStats());
    }

    if (req.method === 'GET' && pathname === '/api/search') {
      return sendJson(res, 200, searchExperiments(url.searchParams));
    }

    if (req.method === 'GET' && pathname.startsWith('/api/experiments/')) {
      const id = Number(pathname.split('/')[3]);
      if (!Number.isInteger(id) || id < 1 || id > 700) {
        return sendJson(res, 400, { error: 'ID de experimento inválido (1..700).' });
      }
      const exp = getExperiment(id);
      if (!exp) return sendJson(res, 404, { error: 'Experimento não encontrado.' });
      return sendJson(res, 200, exp);
    }

    if (req.method === 'GET' && pathname.startsWith('/api/graph/')) {
      const id = Number(pathname.split('/')[3]);
      if (!Number.isInteger(id) || id < 1 || id > 700) {
        return sendJson(res, 400, { error: 'ID de experimento inválido (1..700).' });
      }
      const hops = Number(url.searchParams.get('hops') || 2);
      const graph = getGraph(id, hops);
      if (!graph) return sendJson(res, 404, { error: 'Experimento não encontrado.' });
      return sendJson(res, 200, graph);
    }

    if (req.method === 'GET' && pathname.startsWith('/api/indices/')) {
      const type = decodeURIComponent(pathname.split('/')[3] || '');
      const q = (url.searchParams.get('q') || '').trim();
      const limit = Number(url.searchParams.get('limit') || 50);
      const offset = Number(url.searchParams.get('offset') || 0);
      const result = queryIndex(type, q, limit, offset);
      if (!result) return sendJson(res, 404, { error: `Índice desconhecido: ${type}` });
      return sendJson(res, 200, result);
    }

    if (req.method === 'POST' && pathname === '/api/decision/evaluate') {
      const body = await readJsonBody(req);
      return sendJson(res, 200, evaluateDecision(body));
    }

    // Static files
    let relPath = pathname === '/' ? '/index.html' : pathname;
    const safePath = path.normalize(path.join(PUBLIC_DIR, relPath));
    if (!safePath.startsWith(PUBLIC_DIR)) {
      return sendJson(res, 403, { error: 'Forbidden' });
    }

    let filePath = safePath;
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(PUBLIC_DIR, 'index.html');
    }

    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    console.error('Server error:', err);
    sendJson(res, 500, { error: err.message || 'Erro interno no servidor.' });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Consciencia Web API & Portal listening at http://localhost:${PORT}`);
});
