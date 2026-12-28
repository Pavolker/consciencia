import {
  getStats,
  searchExperiments,
  getExperiment,
  getGraph,
  queryIndex,
  evaluateDecision,
} from '../../web/api-core.mjs';

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function jsonResponse(status, data) {
  return new Response(JSON.stringify(data), {
    status,
    headers: CORS_HEADERS,
  });
}

export default async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(req.url);
  const pathname = url.pathname.replace(/^\/\.netlify\/functions\/api/, '/api');

  try {
    if (req.method === 'GET' && pathname === '/api/stats') {
      return jsonResponse(200, getStats());
    }

    if (req.method === 'GET' && pathname === '/api/search') {
      return jsonResponse(200, searchExperiments(url.searchParams));
    }

    if (req.method === 'GET' && pathname.startsWith('/api/experiments/')) {
      const id = Number(pathname.split('/')[3]);
      if (!Number.isInteger(id) || id < 1 || id > 700) {
        return jsonResponse(400, { error: 'ID de experimento inválido (1..700).' });
      }
      const exp = getExperiment(id);
      if (!exp) return jsonResponse(404, { error: 'Experimento não encontrado.' });
      return jsonResponse(200, exp);
    }

    if (req.method === 'GET' && pathname.startsWith('/api/graph/')) {
      const id = Number(pathname.split('/')[3]);
      if (!Number.isInteger(id) || id < 1 || id > 700) {
        return jsonResponse(400, { error: 'ID de experimento inválido (1..700).' });
      }
      const hops = Number(url.searchParams.get('hops') || 2);
      const graph = getGraph(id, hops);
      if (!graph) return jsonResponse(404, { error: 'Experimento não encontrado.' });
      return jsonResponse(200, graph);
    }

    if (req.method === 'GET' && pathname.startsWith('/api/indices/')) {
      const type = decodeURIComponent(pathname.split('/')[3] || '');
      const q = (url.searchParams.get('q') || '').trim();
      const limit = Number(url.searchParams.get('limit') || 50);
      const offset = Number(url.searchParams.get('offset') || 0);
      const result = queryIndex(type, q, limit, offset);
      if (!result) return jsonResponse(404, { error: `Índice desconhecido: ${type}` });
      return jsonResponse(200, result);
    }

    if (req.method === 'POST' && pathname === '/api/decision/evaluate') {
      const raw = await req.text();
      const body = raw.trim() ? JSON.parse(raw) : {};
      return jsonResponse(200, evaluateDecision(body));
    }

    return jsonResponse(404, { error: 'Rota da API não encontrada.' });
  } catch (err) {
    console.error('Netlify API error:', err);
    return jsonResponse(500, { error: err.message || 'Erro interno no servidor.' });
  }
};

export const config = {
  path: '/api/*',
};
