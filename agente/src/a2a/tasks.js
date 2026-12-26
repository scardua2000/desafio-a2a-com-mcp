import { randomUUID } from 'node:crypto';
import { ESTADOS, TransicaoInvalida, ehTerminal, podeTransitar } from './estados.js';

const novoId = (prefixo) => `${prefixo}-${randomUUID().replaceAll('-', '').slice(0, 12)}`;

export const novaMensagemId = () => novoId('msg');

export function criarMensagem({ papel, texto, task }) {
  return {
    messageId: novaMensagemId(),
    role: papel,
    parts: [{ text: texto }],
    taskId: task.id,
    contextId: task.contextId,
  };
}

/**
 * Task em memoria. `privado` guarda o que nunca pode sair numa resposta A2A:
 * o traceparent e a pausa do cliente MCP (com o requestState). `visaoPublica`
 * so enxerga `publica`, entao nada de `privado` chega ao cliente A2A.
 */
export function criarTask({ mensagemDoUsuario, traceparent }) {
  const task = {
    id: novoId('task'),
    contextId: novoId('ctx'),
    status: { state: ESTADOS.SUBMITTED },
    history: [],
    artifacts: [],
  };
  task.history.push({ ...mensagemDoUsuario, taskId: task.id, contextId: task.contextId });
  return { publica: task, privado: { traceparent, pausa: undefined, ocupada: false } };
}

export function registrarMensagemDoUsuario(task, mensagem) {
  task.history.push({ ...mensagem, taskId: task.id, contextId: task.contextId });
}

export function transitar(task, para, texto) {
  const de = task.status.state;
  if (!podeTransitar(de, para)) throw new TransicaoInvalida(de, para);
  const status = { state: para };
  if (texto !== undefined) {
    const mensagem = criarMensagem({ papel: 'ROLE_AGENT', texto, task });
    status.message = mensagem;
    task.history.push(mensagem);
  }
  task.status = status;
}

export function anexarArtifact(task, { nome, texto }) {
  task.artifacts.push({
    artifactId: novoId('art'),
    name: nome,
    parts: [{ text: texto }],
  });
}

export function visaoPublica(task) {
  return structuredClone(task);
}

export function criarRepositorioDeTasks() {
  const tasks = new Map();
  return {
    adicionar(registro) {
      tasks.set(registro.publica.id, registro);
      return registro;
    },
    buscar: (id) => tasks.get(id),
    terminal: (registro) => ehTerminal(registro.publica.status.state),
    pausada: (registro) => registro.publica.status.state === ESTADOS.INPUT_REQUIRED && registro.privado.pausa !== undefined,
  };
}
