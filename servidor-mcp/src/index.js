import { createServer } from 'node:http';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { criarAgenda } from './agenda.js';
import { POLITICA_DE_USO, RESERVAS_INICIAIS, SALAS, VERSAO_DA_POLITICA } from './dados.js';
import { criarCodecDoEstado, lerSegredo } from './estado.js';
import { registrarRequest } from './log.js';
import { criarServidorMcp } from './servidor.js';

const HOST = process.env.MCP_HOST ?? '127.0.0.1';
const PORT = Number(process.env.MCP_PORT ?? 7301);
const CAMINHO_MCP = '/mcp';
const TAMANHO_MAXIMO_DO_CORPO = 4 * 1024 * 1024;

const contexto = {
  salas: SALAS,
  textoDaPolitica: POLITICA_DE_USO,
  versaoDaPolitica: VERSAO_DA_POLITICA,
  agenda: criarAgenda(RESERVAS_INICIAIS),
  codec: criarCodecDoEstado(lerSegredo()),
};

const mcp = createMcpHandler(() => criarServidorMcp(contexto), {
  legacy: 'reject',
  onerror: (erro) => console.error(`[servidor-mcp] erro: ${erro.message}`),
});
const atenderMcp = toNodeHandler(mcp, {
  onerror: (erro) => console.error(`[servidor-mcp] erro: ${erro.message}`),
});

function responderJson(res, status, corpo) {
  const texto = JSON.stringify(corpo);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(texto),
  });
  res.end(texto);
}

function erroJsonRpc(code, message) {
  return { jsonrpc: '2.0', id: null, error: { code, message } };
}

function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    const partes = [];
    let total = 0;
    req.on('data', (parte) => {
      total += parte.length;
      if (total > TAMANHO_MAXIMO_DO_CORPO) {
        reject(Object.assign(new Error('corpo acima do limite'), { status: 413 }));
        return;
      }
      partes.push(parte);
    });
    req.on('end', () => resolve(Buffer.concat(partes).toString('utf8')));
    req.on('error', reject);
  });
}

async function atender(req, res) {
  if (req.method !== 'POST') {
    await atenderMcp(req, res);
    return;
  }
  let corpo;
  try {
    corpo = JSON.parse(await lerCorpo(req));
  } catch (erro) {
    if (erro.status === 413) {
      responderJson(res, 413, erroJsonRpc(-32600, 'Request body too large'));
      return;
    }
    console.error('[servidor-mcp] request metodo=- id=- traceparent=- (corpo nao e JSON valido)');
    responderJson(res, 400, erroJsonRpc(-32700, 'Parse error'));
    return;
  }
  registrarRequest(corpo);
  await atenderMcp(req, res, corpo);
}

const servidor = createServer((req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');
  if (pathname !== CAMINHO_MCP) {
    responderJson(res, 404, { error: 'not found' });
    return;
  }
  atender(req, res).catch((erro) => {
    console.error(`[servidor-mcp] erro: ${erro.message}`);
    if (!res.headersSent) responderJson(res, 500, erroJsonRpc(-32603, 'Internal error'));
  });
});

servidor.listen(PORT, HOST, () => {
  console.error(`[servidor-mcp] ouvindo em http://${HOST}:${PORT}${CAMINHO_MCP}`);
});

function encerrar() {
  servidor.close();
  void mcp.close().finally(() => process.exit(0));
}
process.on('SIGINT', encerrar);
process.on('SIGTERM', encerrar);
