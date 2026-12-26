import { ESTADOS, ehTerminal } from './estados.js';
import { lerEscolha, linhaDeAlternativas } from './escolha.js';
import { PedidoInvalido, lerPedidoDeReserva } from './pedido.js';
import { anexarArtifact, registrarMensagemDoUsuario, transitar } from './tasks.js';

const TEXTO_DA_MENSAGEM_ILEGIVEL = 'A mensagem precisa ter uma parte de texto.';

export function textoDaMensagem(mensagem) {
  const partes = Array.isArray(mensagem?.parts) ? mensagem.parts : [];
  const textos = partes.filter((parte) => typeof parte?.text === 'string').map((parte) => parte.text);
  return textos.length > 0 ? textos.join('\n') : undefined;
}

function conteudoDoArtifact(reserva) {
  const { reserva: id, sala, inicio, fim, responsavel, politica } = reserva;
  return JSON.stringify({ reserva: id, sala, inicio, fim, responsavel, politica });
}

function mensagemDeFalha(erro) {
  if (erro?.name === 'ErroMcp') return `Servidor MCP recusou o pedido (${erro.codigo}): ${erro.message}`;
  if (erro?.name === 'ErroDeTransporte') return 'Servidor MCP indisponivel.';
  return 'Falha ao processar o pedido.';
}

/**
 * A ponte. Traduz o resultado do cliente MCP em estado de Task. Nenhuma regra
 * de sala mora aqui: conflito, politica e alternativas sao decididos pelo
 * servidor. O `input_required` vira TASK_STATE_INPUT_REQUIRED, e a pausa do
 * cliente MCP (com o requestState, que o agente nunca abre) fica em
 * `registro.privado.pausa`, fora de qualquer coisa que a Task devolva.
 */
function aplicarResultado(registro, resultado, versaoDaPolitica) {
  const task = registro.publica;
  switch (resultado.tipo) {
    case 'input_required':
      registro.privado.pausa = resultado;
      transitar(task, ESTADOS.INPUT_REQUIRED, linhaDeAlternativas(resultado.alternativas));
      return;
    case 'concluida': {
      registro.privado.pausa = undefined;
      const reserva = { ...resultado.reserva, politica: versaoDaPolitica };
      anexarArtifact(task, { nome: 'reserva', texto: conteudoDoArtifact(reserva) });
      transitar(task, ESTADOS.COMPLETED, `Reserva ${reserva.reserva} confirmada na ${reserva.sala}.`);
      return;
    }
    case 'recusada':
      registro.privado.pausa = undefined;
      transitar(task, ESTADOS.CANCELED, 'Reserva recusada.');
      return;
    case 'erro':
      registro.privado.pausa = undefined;
      transitar(task, ESTADOS.FAILED, resultado.mensagem);
      return;
    default:
      registro.privado.pausa = undefined;
      transitar(task, ESTADOS.FAILED, 'Resposta inesperada do servidor MCP.');
  }
}

function falhar(registro, erro, log) {
  const task = registro.publica;
  if (erro instanceof PedidoInvalido) {
    registro.privado.pausa = undefined;
    transitar(task, ESTADOS.FAILED, erro.message);
    return;
  }
  log(`[agente] task ${task.id}: ${erro?.name ?? 'Error'}: ${erro?.message}`);
  registro.privado.pausa = undefined;
  if (!ehTerminal(task.status.state)) transitar(task, ESTADOS.FAILED, mensagemDeFalha(erro));
}

export function criarProcessador({ clienteMcp, log = console.error }) {
  /** Executa o pedido inicial ate um estado final ou ate a pausa. Nunca lanca. */
  async function processar(registro) {
    const { publica: task, privado } = registro;
    const opcoes = { traceparent: privado.traceparent };
    transitar(task, ESTADOS.WORKING);
    try {
      const texto = textoDaMensagem(task.history[0]);
      if (texto === undefined) throw new PedidoInvalido(TEXTO_DA_MENSAGEM_ILEGIVEL);
      const pedido = lerPedidoDeReserva(texto);
      const politica = await clienteMcp.lerPolitica(opcoes);
      const resultado = await clienteMcp.reservar(pedido, opcoes);
      aplicarResultado(registro, resultado, politica.versao);
    } catch (erro) {
      falhar(registro, erro, log);
    }
  }

  /**
   * Continuacao de uma Task pausada: `escolha=<id>` ou `escolha=recusar`.
   * Uma escolha fora das alternativas oferecidas mantem a Task pausada e nao
   * chama o servidor. O traceparent da Task e o do primeiro pedido; a
   * continuacao nao troca o trace-id da Task.
   */
  async function continuar(registro, mensagem) {
    const { publica: task, privado } = registro;
    const texto = textoDaMensagem(mensagem);
    const escolha = lerEscolha(texto);
    const pausa = privado.pausa;
    registrarMensagemDoUsuario(task, mensagem);

    if (escolha !== 'recusar' && !pausa.alternativas.includes(escolha)) {
      transitar(task, ESTADOS.INPUT_REQUIRED, linhaDeAlternativas(pausa.alternativas));
      return;
    }

    const opcoes = { traceparent: privado.traceparent };
    transitar(task, ESTADOS.WORKING);
    try {
      const politica = await clienteMcp.lerPolitica(opcoes);
      const resultado = await clienteMcp.retomar(pausa, escolha, opcoes);
      aplicarResultado(registro, resultado, politica.versao);
    } catch (erro) {
      falhar(registro, erro, log);
    }
  }

  return { processar, continuar };
}
