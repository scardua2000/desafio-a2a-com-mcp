import { ErroDeTransporte, ErroMcp, EscolhaForaDasAlternativas, RespostaMcpInesperada } from './erros.js';
import { derivarTraceparent } from './traceparent.js';
import { urlDoServidorMcp } from '../config.js';

export const VERSAO_DO_PROTOCOLO = '2026-07-28';
export const FERRAMENTA_DE_RESERVA = 'reservar_sala';
export const URI_DA_POLITICA = 'politica://uso';
export const RECUSAR = 'recusar';

const INFO_DO_CLIENTE = { name: 'agente-central-de-salas', version: '1.0.0' };
const CAPABILITIES_DO_CLIENTE = { elicitation: { form: {} } };
const TIMEOUT_PADRAO_EM_MS = 30_000;
const TAMANHO_DO_TRECHO_DE_ERRO = 200;

let ultimoId = 0;
const proximoId = () => ++ultimoId;

export function extrairVersaoDaPolitica(texto) {
  const primeiraLinha = texto.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0];
  const encontrada = /^versao:\s*(\S+)\s*$/.exec(primeiraLinha);
  if (!encontrada) {
    throw new RespostaMcpInesperada('a primeira linha da politica nao declara "versao: <valor>"');
  }
  return encontrada[1];
}

function montarMeta(traceparentRecebido) {
  const meta = {
    'io.modelcontextprotocol/protocolVersion': VERSAO_DO_PROTOCOLO,
    'io.modelcontextprotocol/clientInfo': INFO_DO_CLIENTE,
    'io.modelcontextprotocol/clientCapabilities': CAPABILITIES_DO_CLIENTE,
  };
  const traceparent = derivarTraceparent(traceparentRecebido);
  if (traceparent) meta.traceparent = traceparent;
  return meta;
}

function nomeEspelhadoNoHeader(metodo, params) {
  if (metodo === 'tools/call') return params.name;
  if (metodo === 'resources/read') return params.uri;
  return undefined;
}

function extrairMensagemDeEventStream(texto) {
  for (const evento of texto.split(/\r?\n\r?\n/)) {
    const dados = evento
      .split(/\r?\n/)
      .filter((linha) => linha.startsWith('data:'))
      .map((linha) => linha.slice(5).trimStart())
      .join('\n');
    if (!dados) continue;
    const mensagem = JSON.parse(dados);
    if (mensagem?.result !== undefined || mensagem?.error !== undefined) return mensagem;
  }
  return undefined;
}

function lerCorpo(texto, tipoDeConteudo, httpStatus) {
  const trecho = () => texto.slice(0, TAMANHO_DO_TRECHO_DE_ERRO);
  try {
    const mensagem = tipoDeConteudo.includes('text/event-stream') ? extrairMensagemDeEventStream(texto) : JSON.parse(texto);
    if (mensagem !== null && typeof mensagem === 'object') return mensagem;
  } catch {
    // cai no erro abaixo, com o trecho do corpo recebido
  }
  throw new ErroDeTransporte(`resposta do servidor MCP nao e JSON-RPC (HTTP ${httpStatus}): ${JSON.stringify(trecho())}`);
}

function textoDoResultado(resultado) {
  return (resultado.content ?? [])
    .filter((bloco) => bloco?.type === 'text' && typeof bloco.text === 'string')
    .map((bloco) => bloco.text)
    .join('\n');
}

function classificarPausa(resultado, contexto) {
  const entradas = Object.entries(resultado.inputRequests ?? {});
  if (entradas.length !== 1) {
    throw new RespostaMcpInesperada('input_required deve trazer exatamente uma entrada em inputRequests');
  }
  const [chave, pedido] = entradas[0];
  if (pedido?.method !== 'elicitation/create' || pedido.params?.mode !== 'form') {
    throw new RespostaMcpInesperada(`a entrada ${JSON.stringify(chave)} nao e uma elicitation em form mode`);
  }
  if (typeof resultado.requestState !== 'string' || resultado.requestState === '') {
    throw new RespostaMcpInesperada('input_required sem requestState');
  }
  const campo = pedido.params.requestedSchema?.properties?.sala;
  const alternativas = Array.isArray(campo?.enum) ? [...campo.enum] : typeof campo?.const === 'string' ? [campo.const] : [];
  if (alternativas.length === 0 || !alternativas.every((alternativa) => typeof alternativa === 'string')) {
    throw new RespostaMcpInesperada('o requestedSchema nao restringe a propriedade "sala" a uma lista de salas');
  }
  return Object.freeze({
    tipo: 'input_required',
    chave,
    alternativas: Object.freeze(alternativas),
    mensagem: pedido.params.message ?? '',
    requestState: resultado.requestState,
    pedido: Object.freeze({ ferramenta: contexto.ferramenta, argumentos: Object.freeze({ ...contexto.argumentos }) }),
    idDoRequest: contexto.idDoRequest,
    bruto: resultado,
  });
}

function classificar(resultado, contexto) {
  const tipoDeResultado = resultado.resultType ?? 'complete';
  if (tipoDeResultado === 'input_required') return classificarPausa(resultado, contexto);
  if (tipoDeResultado !== 'complete') {
    throw new RespostaMcpInesperada(`resultType desconhecido: ${JSON.stringify(tipoDeResultado)}`);
  }
  const base = { idDoRequest: contexto.idDoRequest, bruto: resultado };
  if (resultado.isError === true) return { tipo: 'erro', mensagem: textoDoResultado(resultado), ...base };
  const dados = resultado.structuredContent;
  if (dados === null || typeof dados !== 'object') {
    throw new RespostaMcpInesperada('a ferramenta concluiu sem structuredContent');
  }
  if (dados.reservado === true) return { tipo: 'concluida', reserva: dados, ...base };
  if (dados.reservado === false) return { tipo: 'recusada', motivo: dados.motivo ?? null, ...base };
  throw new RespostaMcpInesperada('structuredContent sem o campo booleano "reservado"');
}

export function criarClienteMcp({ url = urlDoServidorMcp(), fetchImpl = globalThis.fetch, timeoutMs = TIMEOUT_PADRAO_EM_MS } = {}) {
  let descoberta;

  async function chamar(metodo, params, { traceparent } = {}) {
    const id = proximoId();
    const corpo = { jsonrpc: '2.0', id, method: metodo, params: { ...params, _meta: montarMeta(traceparent) } };
    const cabecalhos = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': VERSAO_DO_PROTOCOLO,
      'Mcp-Method': metodo,
    };
    const nome = nomeEspelhadoNoHeader(metodo, params);
    if (nome !== undefined) cabecalhos['Mcp-Name'] = nome;

    let resposta;
    let texto;
    try {
      resposta = await fetchImpl(url, {
        method: 'POST',
        headers: cabecalhos,
        body: JSON.stringify(corpo),
        signal: AbortSignal.timeout(timeoutMs),
      });
      texto = await resposta.text();
    } catch (causa) {
      throw new ErroDeTransporte(`falha ao falar com o servidor MCP em ${url}: ${causa.message}`, { cause: causa });
    }

    const mensagem = lerCorpo(texto, resposta.headers.get('content-type') ?? '', resposta.status);
    if (mensagem.error) {
      throw new ErroMcp(mensagem.error.message ?? 'erro JSON-RPC sem mensagem', {
        codigo: mensagem.error.code,
        httpStatus: resposta.status,
        dados: mensagem.error.data,
      });
    }
    if (mensagem.result === null || typeof mensagem.result !== 'object') {
      throw new RespostaMcpInesperada(`resposta sem result (HTTP ${resposta.status})`);
    }
    if (mensagem.id !== id) {
      throw new RespostaMcpInesperada(`a resposta traz o id ${JSON.stringify(mensagem.id)} e o request tinha ${id}`);
    }
    return { id, resultado: mensagem.result };
  }

  async function listarTodasAsTools(opcoes) {
    const tools = new Map();
    let cursor;
    do {
      const { resultado } = await chamar('tools/list', cursor ? { cursor } : {}, opcoes);
      if (!Array.isArray(resultado.tools)) throw new RespostaMcpInesperada('tools/list sem a lista "tools"');
      for (const tool of resultado.tools) tools.set(tool.name, tool);
      cursor = resultado.nextCursor;
    } while (cursor);
    return tools;
  }

  function descobrir(opcoes) {
    descoberta ??= listarTodasAsTools(opcoes).catch((erro) => {
      descoberta = undefined;
      throw erro;
    });
    return descoberta;
  }

  async function exigirFerramenta(nome, argumentos, opcoes) {
    const tool = (await descobrir(opcoes)).get(nome);
    if (!tool) throw new RespostaMcpInesperada(`o servidor MCP nao oferece a ferramenta ${JSON.stringify(nome)}`);
    const ausentes = (tool.inputSchema?.required ?? []).filter((campo) => argumentos[campo] === undefined);
    if (ausentes.length > 0) throw new TypeError(`argumentos obrigatorios ausentes para ${nome}: ${ausentes.join(', ')}`);
  }

  async function executar(argumentos, extra, opcoes) {
    const { id, resultado } = await chamar('tools/call', { name: FERRAMENTA_DE_RESERVA, arguments: argumentos, ...extra }, opcoes);
    return classificar(resultado, { ferramenta: FERRAMENTA_DE_RESERVA, argumentos, idDoRequest: id });
  }

  async function lerPolitica(opcoes) {
    const { resultado } = await chamar('resources/read', { uri: URI_DA_POLITICA }, opcoes);
    const texto = resultado.contents?.[0]?.text;
    if (typeof texto !== 'string') throw new RespostaMcpInesperada('resources/read sem contents[0].text');
    return { versao: extrairVersaoDaPolitica(texto), texto };
  }

  async function reservar({ sala, inicio, fim, responsavel }, opcoes) {
    const argumentos = { sala, inicio, fim, responsavel };
    await exigirFerramenta(FERRAMENTA_DE_RESERVA, argumentos, opcoes);
    return executar(argumentos, {}, opcoes);
  }

  async function retomar(pausa, escolha, opcoes) {
    if (pausa?.tipo !== 'input_required') throw new TypeError('retomar exige a pausa devolvida por reservar');
    let resposta;
    if (escolha === RECUSAR) {
      resposta = { action: 'decline' };
    } else {
      if (!pausa.alternativas.includes(escolha)) throw new EscolhaForaDasAlternativas(escolha, [...pausa.alternativas]);
      resposta = { action: 'accept', content: { sala: escolha } };
    }
    await descobrir(opcoes);
    return executar(pausa.pedido.argumentos, { inputResponses: { [pausa.chave]: resposta }, requestState: pausa.requestState }, opcoes);
  }

  return { descobrir, lerPolitica, reservar, retomar };
}
