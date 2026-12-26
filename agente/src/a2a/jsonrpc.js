import { EscolhaInvalida, lerEscolha } from './escolha.js';
import { textoDaMensagem } from './processador.js';
import { criarTask, visaoPublica } from './tasks.js';

export const ERROS = Object.freeze({
  PARSE: { code: -32700, message: 'Parse error' },
  REQUEST_INVALIDO: { code: -32600, message: 'Invalid Request' },
  METODO_INEXISTENTE: { code: -32601, message: 'Method not found' },
  PARAMS_INVALIDOS: { code: -32602, message: 'Invalid params' },
  INTERNO: { code: -32603, message: 'Internal error' },
  TASK_INEXISTENTE: { code: -32001, message: 'Task not found' },
  TASK_TERMINAL: { code: -32002, message: 'Task is in a terminal state and cannot be continued' },
  TASK_NAO_PAUSADA: { code: -32003, message: 'Task is not waiting for input' },
});

export class ErroJsonRpc extends Error {
  constructor({ code, message }, detalhe) {
    super(detalhe ?? message);
    this.name = 'ErroJsonRpc';
    this.code = code;
    this.base = message;
  }
}

const ehObjeto = (valor) => valor !== null && typeof valor === 'object' && !Array.isArray(valor);

function validarMensagem(params) {
  const mensagem = params?.message;
  if (!ehObjeto(mensagem)) throw new ErroJsonRpc(ERROS.PARAMS_INVALIDOS, 'params.message e obrigatorio');
  if (typeof mensagem.messageId !== 'string' || mensagem.messageId === '') {
    throw new ErroJsonRpc(ERROS.PARAMS_INVALIDOS, 'params.message.messageId e obrigatorio');
  }
  if (mensagem.role !== 'ROLE_USER') throw new ErroJsonRpc(ERROS.PARAMS_INVALIDOS, 'params.message.role deve ser ROLE_USER');
  if (textoDaMensagem(mensagem) === undefined) {
    throw new ErroJsonRpc(ERROS.PARAMS_INVALIDOS, 'params.message.parts precisa de uma parte de texto');
  }
  if (mensagem.taskId !== undefined && typeof mensagem.taskId !== 'string') {
    throw new ErroJsonRpc(ERROS.PARAMS_INVALIDOS, 'params.message.taskId deve ser texto');
  }
  return mensagem;
}

export function criarMetodos({ repositorio, processador }) {
  async function enviarMensagem(params, { traceparent }) {
    const mensagem = validarMensagem(params);
    if (mensagem.taskId !== undefined) return continuarTask(mensagem);
    const registro = repositorio.adicionar(criarTask({ mensagemDoUsuario: mensagem, traceparent }));
    await processador.processar(registro);
    return { task: visaoPublica(registro.publica) };
  }

  /**
   * Todas as recusas acontecem antes de tocar na Task: terminal, nao pausada,
   * texto fora de escolha=<valor>. Task em atendimento (ocupada) tambem recusa,
   * entao duas continuacoes simultaneas nunca retomam a mesma pausa duas vezes.
   */
  async function continuarTask(mensagem) {
    const existente = repositorio.buscar(mensagem.taskId);
    if (!existente) throw new ErroJsonRpc(ERROS.TASK_INEXISTENTE, `Task ${mensagem.taskId} nao existe`);
    const estado = existente.publica.status.state;
    if (repositorio.terminal(existente)) {
      throw new ErroJsonRpc(ERROS.TASK_TERMINAL, `Task ${mensagem.taskId} esta em ${estado}`);
    }
    if (existente.privado.ocupada || !repositorio.pausada(existente)) {
      throw new ErroJsonRpc(ERROS.TASK_NAO_PAUSADA, `Task ${mensagem.taskId} esta em ${estado} e nao aguarda resposta`);
    }
    try {
      lerEscolha(textoDaMensagem(mensagem));
    } catch (erro) {
      if (erro instanceof EscolhaInvalida) throw new ErroJsonRpc(ERROS.PARAMS_INVALIDOS, erro.message);
      throw erro;
    }
    existente.privado.ocupada = true;
    try {
      await processador.continuar(existente, mensagem);
    } finally {
      existente.privado.ocupada = false;
    }
    return { task: visaoPublica(existente.publica) };
  }

  function obterTask(params) {
    const id = params?.id;
    if (typeof id !== 'string' || id === '') throw new ErroJsonRpc(ERROS.PARAMS_INVALIDOS, 'params.id e obrigatorio');
    const registro = repositorio.buscar(id);
    if (!registro) throw new ErroJsonRpc(ERROS.TASK_INEXISTENTE, `Task ${id} nao existe`);
    return { task: visaoPublica(registro.publica) };
  }

  return { SendMessage: enviarMensagem, GetTask: obterTask };
}

export function responderErro(id, erro) {
  return { jsonrpc: '2.0', id: id ?? null, error: { code: erro.code, message: erro.message } };
}

export async function despachar(corpo, metodos, contexto) {
  if (!ehObjeto(corpo) || corpo.jsonrpc !== '2.0' || typeof corpo.method !== 'string') {
    return { status: 400, resposta: responderErro(ehObjeto(corpo) ? corpo.id : null, new ErroJsonRpc(ERROS.REQUEST_INVALIDO)) };
  }
  const id = corpo.id;
  if (typeof id !== 'string' && typeof id !== 'number') {
    return { status: 400, resposta: responderErro(null, new ErroJsonRpc(ERROS.REQUEST_INVALIDO, 'id deve ser texto ou numero')) };
  }
  const metodo = Object.hasOwn(metodos, corpo.method) ? metodos[corpo.method] : undefined;
  if (!metodo) return { status: 200, resposta: responderErro(id, new ErroJsonRpc(ERROS.METODO_INEXISTENTE, `Method not found: ${corpo.method}`)) };
  try {
    const result = await metodo(corpo.params ?? {}, contexto);
    return { status: 200, resposta: { jsonrpc: '2.0', id, result } };
  } catch (erro) {
    if (erro instanceof ErroJsonRpc) return { status: 200, resposta: responderErro(id, erro) };
    contexto.log(`[agente] erro interno em ${corpo.method}: ${erro?.message}`);
    return { status: 200, resposta: responderErro(id, new ErroJsonRpc(ERROS.INTERNO)) };
  }
}
