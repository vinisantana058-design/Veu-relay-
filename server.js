// Véu Relay — servidor de mensagens do app Véu.
//
// O que ele faz: guarda envelopes cifrados nas "caixas postais" (tópicos)
// de cada usuário e entrega quando o app pede. Ele NUNCA vê o conteúdo:
// as mensagens chegam cifradas de ponta a ponta (ECDH + AES-GCM no app)
// e o tópico é o hash do ID do destinatário, então nem quem conversa com
// quem aparece em claro.
//
// API (compatível com o que o app já usa):
//   POST /<topico>                      publica um envelope (corpo = texto)
//   GET  /<topico>/json?poll=1&since=N  lê envelopes desde o instante N (segundos)
//   GET  /v1/health                     saúde do servidor
//
// Sem dependências: só Node.js >= 18. Rode com: node server.js
// Variáveis: PORT (padrão 8080), VEU_DATA (arquivo de dados),
//            VEU_TTL_DAYS (dias que um envelope fica guardado, padrão 7)

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = parseInt(process.env.PORT || '8080', 10);
const DATA_FILE = process.env.VEU_DATA || path.join(__dirname, 'veu-relay-data.json');
const TTL_MS = parseInt(process.env.VEU_TTL_DAYS || '7', 10) * 24 * 3600 * 1000;
const MAX_BODY = 64 * 1024;          // envelope máximo: 64 KB
const MAX_PER_TOPIC = 1000;          // envelopes guardados por caixa postal
const TOPIC_RE = /^[A-Za-z0-9_-]{8,64}$/;

// ---------- armazenamento (arquivo JSON, escrita atômica) ----------
let store = { topics: {} };
try {
  store = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  if (!store.topics) store = { topics: {} };
} catch (e) { /* primeiro uso */ }

let saveTimer = null;
function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const tmp = DATA_FILE + '.tmp';
    fs.writeFile(tmp, JSON.stringify(store), err => {
      if (!err) fs.rename(tmp, DATA_FILE, () => {});
    });
  }, 500);
}

function prune() {
  const cutoff = Date.now() - TTL_MS;
  for (const topic of Object.keys(store.topics)) {
    store.topics[topic] = store.topics[topic].filter(m => m.time * 1000 > cutoff);
    if (!store.topics[topic].length) delete store.topics[topic];
  }
}
setInterval(() => { prune(); scheduleSave(); }, 3600 * 1000).unref();
prune();

// ---------- limite simples de requisições por IP ----------
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const win = (hits.get(ip) || []).filter(t => now - t < 60000);
  win.push(now);
  hits.set(ip, win);
  return win.length > 240; // 240 req/min por IP (o app consulta a cada 5 s)
}

// ---------- servidor ----------
function send(res, code, body, type) {
  res.writeHead(code, {
    'Content-Type': type || 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const parts = url.pathname.split('/').filter(Boolean);
  const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '?';

  if (req.method === 'OPTIONS') return send(res, 204, '');
  if (rateLimited(ip)) return send(res, 429, JSON.stringify({ error: 'muitas requisicoes' }));

  if (url.pathname === '/v1/health' || url.pathname === '/') {
    const topics = Object.keys(store.topics).length;
    const msgs = Object.values(store.topics).reduce((n, a) => n + a.length, 0);
    return send(res, 200, JSON.stringify({
      ok: true, service: 'veu-relay', topics, messages: msgs,
      uptime_s: Math.floor(process.uptime())
    }));
  }

  const topic = parts[0] || '';
  if (!TOPIC_RE.test(topic)) return send(res, 400, JSON.stringify({ error: 'topico invalido' }));

  // publicar envelope na caixa postal
  if (req.method === 'POST' && parts.length === 1) {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > MAX_BODY) { send(res, 413, JSON.stringify({ error: 'envelope grande demais' })); req.destroy(); }
    });
    req.on('end', () => {
      if (!body) return send(res, 400, JSON.stringify({ error: 'corpo vazio' }));
      const msg = {
        id: crypto.randomBytes(8).toString('hex'),
        time: Math.floor(Date.now() / 1000),
        event: 'message',
        topic,
        message: body
      };
      const box = store.topics[topic] || (store.topics[topic] = []);
      box.push(msg);
      if (box.length > MAX_PER_TOPIC) box.splice(0, box.length - MAX_PER_TOPIC);
      scheduleSave();
      send(res, 200, JSON.stringify({ id: msg.id, time: msg.time }));
    });
    return;
  }

  // ler a caixa postal (polling)
  if (req.method === 'GET' && parts.length === 2 && parts[1] === 'json') {
    let since = parseInt(url.searchParams.get('since') || '0', 10);
    if (Number.isNaN(since)) since = 0;
    const box = store.topics[topic] || [];
    const lines = box.filter(m => m.time >= since).map(m => JSON.stringify(m));
    return send(res, 200, lines.join('\n') + (lines.length ? '\n' : ''),
      'application/x-ndjson; charset=utf-8');
  }

  send(res, 404, JSON.stringify({ error: 'rota nao encontrada' }));
});

server.listen(PORT, () => {
  console.log('Véu Relay ouvindo na porta ' + PORT);
  console.log('Dados em ' + DATA_FILE + ' · envelopes guardados por ' + (TTL_MS / 86400000) + ' dias');
});
