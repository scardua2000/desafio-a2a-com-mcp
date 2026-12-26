import { createServer } from 'node:http';
import { CAMINHO_A2A, CAMINHO_DO_CARD, montarCard } from './a2a/card.js';
import { ERROS, ErroJsonRpc, criarMetodos, despachar, responderErro } from './a2a/jsonrpc.js';
import { criarProcessador } from './a2a/processador.js';
import { criarRepositorioDeTasks } from './a2a/tasks.js';
import { criarClienteMcp } from './mcp/cliente.js';

const HOST = process.env.AGENT_HOST ?? '127.0.0.1';
const PORT = Number(process.env.AGENT_PORT ?? 7300);
const URL_BASE = (process.env.AGENT_PUBLIC_URL ?? `http://${HOST}:${PORT}`).replace(/\/+$/, '');
const TAMANHO_MAXIMO_DO_CORPO = 1024 * 1024;

const log = (linha) => console.error(linha);
const clienteMcp = criarClienteMcp();
const repositorio = criarRepositorioDeTasks();
const metodos = criarMetodos({ repositorio, processador: criarProcessador({ clienteMcp, log }) });
const card = montarCard({ urlBase: URL_BASE });

function responderJson(res, status, corpo) {
  const texto = JSON.stringify(corpo);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(texto) });
  res.end(texto);
}

function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    const partes = [];
    let total = 0;
    req.on('data', (parte) => {
      total += parte.length;
      if (total > TAMANHO_MAXIMO_DO_CORPO) {
        reject(Object.assign(new Error('corpo acima do limite'), { status: 413 }));
        req.destroy();
        return;
      }
      partes.push(parte);
    });
    req.on('end', () => resolve(Buffer.concat(partes).toString('utf8')));
    req.on('error', reject);
  });
}

async function atenderA2a(req, res) {
  if (req.method !== 'POST') {
    res.writeHead(405, { Allow: 'POST' });
    res.end();
    return;
  }
  let corpo;
  try {
    corpo = JSON.parse(await lerCorpo(req));
  } catch (erro) {
    if (erro.status === 413) {
      responderJson(res, 413, responderErro(null, new ErroJsonRpc(ERROS.REQUEST_INVALIDO, 'corpo acima do limite')));
      return;
    }
    responderJson(res, 400, responderErro(null, new ErroJsonRpc(ERROS.PARSE)));
    return;
  }
  const traceparent = req.headers.traceparent;
  const { status, resposta } = await despachar(corpo, metodos, { traceparent, log });
  responderJson(res, status, resposta);
}

const servidor = createServer((req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');
  if (pathname === CAMINHO_DO_CARD) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      res.end();
      return;
    }
    responderJson(res, 200, card);
    return;
  }
  if (pathname === CAMINHO_A2A) {
    atenderA2a(req, res).catch((erro) => {
      log(`[agente] erro: ${erro.message}`);
      if (!res.headersSent) responderJson(res, 500, responderErro(null, new ErroJsonRpc(ERROS.INTERNO)));
    });
    return;
  }
  responderJson(res, 404, { error: 'not found' });
});

servidor.listen(PORT, HOST, () => {
  log(`[agente] A2A em ${URL_BASE}${CAMINHO_A2A}; card em ${URL_BASE}${CAMINHO_DO_CARD}`);
});

function encerrar() {
  servidor.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on('SIGINT', encerrar);
process.on('SIGTERM', encerrar);
