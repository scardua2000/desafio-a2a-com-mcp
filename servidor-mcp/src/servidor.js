import { McpServer, fromJsonSchema, inputRequired, inputResponse } from '@modelcontextprotocol/server';
import { calcularAlternativas, validarPedido } from './regras.js';

export const INFO_DO_SERVIDOR = { name: 'central-de-salas', version: '1.0.0' };
export const URI_DA_POLITICA = 'politica://uso';

const texto = (titulo) => ({ type: 'string', title: titulo });
const textoOuNulo = (titulo) => ({ anyOf: [{ type: 'string' }, { type: 'null' }], default: null, title: titulo });

const SCHEMA_SEM_PARAMETROS = {
  type: 'object',
  properties: {},
  additionalProperties: false,
};

const SCHEMA_DA_LISTA_DE_SALAS = {
  type: 'object',
  title: 'ListaDeSalas',
  $defs: {
    SalaOut: {
      type: 'object',
      title: 'SalaOut',
      properties: {
        id: texto('Id'),
        nome: texto('Nome'),
        capacidade: { type: 'integer', title: 'Capacidade' },
        recursos: { type: 'array', title: 'Recursos', items: { type: 'string' } },
      },
      required: ['id', 'nome', 'capacidade', 'recursos'],
    },
  },
  properties: {
    salas: { type: 'array', title: 'Salas', items: { $ref: '#/$defs/SalaOut' } },
  },
  required: ['salas'],
};

const SCHEMA_DE_ENTRADA_DA_CONSULTA = {
  type: 'object',
  title: 'consultar_disponibilidadeArguments',
  properties: { sala: texto('Sala'), inicio: texto('Inicio'), fim: texto('Fim') },
  required: ['sala', 'inicio', 'fim'],
};

const SCHEMA_DE_SAIDA_DA_CONSULTA = {
  type: 'object',
  title: 'Disponibilidade',
  $defs: {
    ConflitoOut: {
      type: 'object',
      title: 'ConflitoOut',
      properties: { id: texto('Id'), inicio: texto('Inicio'), fim: texto('Fim'), responsavel: texto('Responsavel') },
      required: ['id', 'inicio', 'fim', 'responsavel'],
    },
  },
  properties: {
    sala: texto('Sala'),
    livre: { type: 'boolean', title: 'Livre' },
    conflitos: { type: 'array', title: 'Conflitos', items: { $ref: '#/$defs/ConflitoOut' } },
  },
  required: ['sala', 'livre', 'conflitos'],
};

const SCHEMA_DE_ENTRADA_DA_RESERVA = {
  type: 'object',
  title: 'reservar_salaArguments',
  properties: { sala: texto('Sala'), inicio: texto('Inicio'), fim: texto('Fim'), responsavel: texto('Responsavel') },
  required: ['sala', 'inicio', 'fim', 'responsavel'],
};

const SCHEMA_DE_SAIDA_DA_RESERVA = {
  type: 'object',
  title: 'ReservaOut',
  properties: {
    reserva: textoOuNulo('Reserva'),
    reservado: { type: 'boolean', default: true, title: 'Reservado' },
    sala: textoOuNulo('Sala'),
    inicio: textoOuNulo('Inicio'),
    fim: textoOuNulo('Fim'),
    responsavel: textoOuNulo('Responsavel'),
    politica: textoOuNulo('Politica'),
    motivo: textoOuNulo('Motivo'),
  },
};

function resultadoDeErro(mensagem) {
  return { content: [{ type: 'text', text: mensagem }], isError: true };
}

function resultadoComStructuredContent(saida) {
  return { content: [{ type: 'text', text: JSON.stringify(saida, null, 2) }], structuredContent: saida };
}

function registrarListarSalas(servidor, { salas }) {
  servidor.registerTool(
    'listar_salas',
    {
      description: 'Lista todas as salas com capacidade e recursos.',
      inputSchema: fromJsonSchema(SCHEMA_SEM_PARAMETROS),
      outputSchema: fromJsonSchema(SCHEMA_DA_LISTA_DE_SALAS),
    },
    () => resultadoComStructuredContent({ salas }),
  );
}

function registrarConsultarDisponibilidade(servidor, { salas, agenda }) {
  servidor.registerTool(
    'consultar_disponibilidade',
    {
      description: 'Diz se uma sala esta livre no intervalo, e quais reservas conflitam.',
      inputSchema: fromJsonSchema(SCHEMA_DE_ENTRADA_DA_CONSULTA),
      outputSchema: fromJsonSchema(SCHEMA_DE_SAIDA_DA_CONSULTA),
    },
    ({ sala, inicio, fim }) => {
      const pedido = validarPedido(salas, { sala, inicio, fim });
      if (pedido.mensagem) return resultadoDeErro(pedido.mensagem);
      const conflitos = agenda.conflitosDe(sala, pedido.inicioEmMs, pedido.fimEmMs);
      return resultadoComStructuredContent({ sala, livre: conflitos.length === 0, conflitos });
    },
  );
}

export const CHAVE_DA_ESCOLHA = '__main__:escolha_de_sala';
const MENSAGEM_DA_PERGUNTA = 'A sala pedida esta ocupada nesse intervalo. Escolha uma alternativa.';
const MENSAGEM_SEM_ALTERNATIVAS = 'Sem alternativas disponiveis no intervalo';
const VERSAO_DO_ESTADO = 1;

function esquemaDaEscolha(alternativas) {
  const sala = alternativas.length === 1
    ? { type: 'string', const: alternativas[0], title: 'Sala', description: 'Sala alternativa escolhida' }
    : { type: 'string', enum: alternativas, title: 'Sala', description: 'Sala alternativa escolhida' };
  return { type: 'object', properties: { sala }, required: ['sala'] };
}

function reservaConcluida(reserva, selado, sala, versaoDaPolitica) {
  return resultadoComStructuredContent({
    reserva,
    reservado: true,
    sala,
    inicio: selado.inicio,
    fim: selado.fim,
    responsavel: selado.responsavel,
    politica: versaoDaPolitica,
    motivo: null,
  });
}

function reservaRecusada(motivo) {
  return resultadoComStructuredContent({
    reserva: null,
    reservado: false,
    sala: null,
    inicio: null,
    fim: null,
    responsavel: null,
    politica: null,
    motivo,
  });
}

function registrarReservarSala(servidor, { salas, agenda, versaoDaPolitica, codec }) {
  /** Conflito: oferece as alternativas e sela o pedido inteiro no requestState. */
  async function pedirEscolha(pedido, ctx) {
    const alternativas = calcularAlternativas(salas, agenda, pedido);
    if (alternativas.length === 0) return resultadoDeErro(MENSAGEM_SEM_ALTERNATIVAS);
    const { sala, inicio, fim, responsavel } = pedido;
    const requestState = await codec.mint(
      { v: VERSAO_DO_ESTADO, sala, inicio, fim, responsavel, chave: CHAVE_DA_ESCOLHA, alternativas },
      ctx,
    );
    return inputRequired({
      inputRequests: {
        [CHAVE_DA_ESCOLHA]: inputRequired.elicit({ message: MENSAGEM_DA_PERGUNTA, requestedSchema: esquemaDaEscolha(alternativas) }),
      },
      requestState,
    });
  }

  /**
   * Retry: tudo o que vale vem do estado selado. Os arguments reenviados pelo
   * cliente sao ignorados, entao adultera-los nao muda a reserva.
   */
  async function retomar(selado, ctx) {
    const pedido = validarPedido(salas, selado);
    if (pedido.mensagem) return resultadoDeErro(pedido.mensagem);
    const resposta = inputResponse(ctx.mcpReq.inputResponses, selado.chave);
    if (resposta.kind === 'elicit' && resposta.action === 'decline') return reservaRecusada('recusado');
    if (resposta.kind === 'elicit' && resposta.action === 'cancel') return reservaRecusada('cancelado');

    const pedidoSelado = { ...selado, inicioEmMs: pedido.inicioEmMs, fimEmMs: pedido.fimEmMs };
    const escolhida = resposta.kind === 'elicit' ? resposta.content?.sala : undefined;
    const valida = typeof escolhida === 'string' && selado.alternativas.includes(escolhida);
    if (!valida || agenda.conflitosDe(escolhida, pedido.inicioEmMs, pedido.fimEmMs).length > 0) {
      return pedirEscolha(pedidoSelado, ctx);
    }
    const reserva = agenda.reservar({ ...pedidoSelado, sala: escolhida });
    return reservaConcluida(reserva, selado, escolhida, versaoDaPolitica);
  }

  servidor.registerTool(
    'reservar_sala',
    {
      description: 'Reserva uma sala. Se o intervalo estiver ocupado, pergunta qual alternativa usar.',
      inputSchema: fromJsonSchema(SCHEMA_DE_ENTRADA_DA_RESERVA),
      outputSchema: fromJsonSchema(SCHEMA_DE_SAIDA_DA_RESERVA),
    },
    async (argumentos, ctx) => {
      const selado = ctx.mcpReq.requestState();
      if (selado !== undefined) return retomar(selado, ctx);

      const { sala, inicio, fim, responsavel } = argumentos;
      const pedido = validarPedido(salas, { sala, inicio, fim });
      if (pedido.mensagem) return resultadoDeErro(pedido.mensagem);
      const pedidoCompleto = { sala, inicio, fim, responsavel, inicioEmMs: pedido.inicioEmMs, fimEmMs: pedido.fimEmMs };
      if (agenda.conflitosDe(sala, pedido.inicioEmMs, pedido.fimEmMs).length > 0) {
        return pedirEscolha(pedidoCompleto, ctx);
      }
      const reserva = agenda.reservar(pedidoCompleto);
      return reservaConcluida(reserva, pedidoCompleto, sala, versaoDaPolitica);
    },
  );
}

function registrarPoliticaDeUso(servidor, { textoDaPolitica }) {
  servidor.registerResource(
    'politica-de-uso',
    URI_DA_POLITICA,
    {
      title: 'Politica de uso das salas',
      description: 'Regras de uso das salas de reuniao, com a versao na primeira linha.',
      mimeType: 'text/markdown',
    },
    (uri) => ({
      contents: [{ uri: uri.href, mimeType: 'text/markdown', text: textoDaPolitica }],
    }),
  );
}

export function criarServidorMcp(contexto) {
  const servidor = new McpServer(INFO_DO_SERVIDOR, {
    capabilities: { tools: {}, resources: {} },
    requestState: { verify: (estado, ctx) => contexto.codec.verify(estado, ctx) },
  });
  registrarListarSalas(servidor, contexto);
  registrarConsultarDisponibilidade(servidor, contexto);
  registrarReservarSala(servidor, contexto);
  registrarPoliticaDeUso(servidor, contexto);
  return servidor;
}
