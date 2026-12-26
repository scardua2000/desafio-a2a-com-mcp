const MS_POR_MINUTO = 60_000;
const MS_POR_HORA = 60 * MS_POR_MINUTO;
const MS_POR_DIA = 24 * MS_POR_HORA;

const DESLOCAMENTO_DE_USO_EM_MS = -3 * MS_POR_HORA;
const INICIO_DA_JANELA_EM_MS = 8 * MS_POR_HORA;
const FIM_DA_JANELA_EM_MS = 20 * MS_POR_HORA;
const DURACAO_MAXIMA_EM_MS = 2 * MS_POR_HORA;

export const MENSAGENS = {
  salaInexistente: (id) => `Sala inexistente: ${id}`,
  foraDaJanela: 'Fora da janela de uso: a politica permite reservas entre 08:00 e 20:00',
  duracaoAcimaDoLimite: 'Duracao acima do limite: a politica permite no maximo 2 horas',
  intervaloInvalido: 'Intervalo invalido: fim deve ser posterior a inicio',
  instanteIlegivel: (campo) => `Intervalo invalido: ${campo} deve ser uma data ISO 8601 com fuso horario`,
};

const INSTANTE_ISO = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-](\d{2}):(\d{2}))$/;

/**
 * Le um instante ISO 8601 que traga fuso explicito e devolve os milissegundos
 * desde a epoca, ou null. Nao consulta o relogio: nenhuma regra depende de hoje.
 */
export function lerInstante(texto) {
  if (typeof texto !== 'string') return null;
  const partes = INSTANTE_ISO.exec(texto);
  if (!partes) return null;
  const [, ano, mes, dia, hora, minuto, segundo = '0', , horaDoFuso = '0', minutoDoFuso = '0'] = partes;
  const diasDoMes = new Date(Date.UTC(Number(ano), Number(mes), 0)).getUTCDate();
  const valido =
    Number(mes) >= 1 && Number(mes) <= 12 &&
    Number(dia) >= 1 && Number(dia) <= diasDoMes &&
    Number(hora) <= 23 && Number(minuto) <= 59 && Number(segundo) <= 59 &&
    Number(horaDoFuso) <= 23 && Number(minutoDoFuso) <= 59;
  if (!valido) return null;
  const instante = Date.parse(texto);
  return Number.isNaN(instante) ? null : instante;
}

function emHorarioDeUso(instante) {
  const local = instante + DESLOCAMENTO_DE_USO_EM_MS;
  const dia = Math.floor(local / MS_POR_DIA);
  return { dia, msDoDia: local - dia * MS_POR_DIA };
}

/**
 * Regras de intervalo compartilhadas por consultar_disponibilidade e reservar_sala.
 * A ordem e a da mensagem mais basica para a mais especifica: formato, intervalo
 * invertido ou vazio, janela de uso, duracao. A janela vale por dia local (-03:00).
 */
export function validarIntervalo(inicio, fim) {
  const inicioEmMs = lerInstante(inicio);
  if (inicioEmMs === null) return { mensagem: MENSAGENS.instanteIlegivel('inicio') };
  const fimEmMs = lerInstante(fim);
  if (fimEmMs === null) return { mensagem: MENSAGENS.instanteIlegivel('fim') };
  if (fimEmMs <= inicioEmMs) return { mensagem: MENSAGENS.intervaloInvalido };

  const abertura = emHorarioDeUso(inicioEmMs);
  const encerramento = emHorarioDeUso(fimEmMs);
  const dentroDaJanela =
    abertura.dia === encerramento.dia &&
    abertura.msDoDia >= INICIO_DA_JANELA_EM_MS &&
    encerramento.msDoDia <= FIM_DA_JANELA_EM_MS;
  if (!dentroDaJanela) return { mensagem: MENSAGENS.foraDaJanela };

  if (fimEmMs - inicioEmMs > DURACAO_MAXIMA_EM_MS) return { mensagem: MENSAGENS.duracaoAcimaDoLimite };

  return { inicioEmMs, fimEmMs };
}

export function validarPedido(salas, { sala, inicio, fim }) {
  if (!salas.some((existente) => existente.id === sala)) {
    return { mensagem: MENSAGENS.salaInexistente(sala) };
  }
  return validarIntervalo(inicio, fim);
}

const MAXIMO_DE_ALTERNATIVAS = 3;

/**
 * Salas livres no intervalo com capacidade igual ou maior que a da sala pedida,
 * no maximo tres, por capacidade crescente e, em empate, por id alfabetico.
 * A sala pedida nunca e alternativa dela mesma: ela esta ocupada.
 */
export function calcularAlternativas(salas, agenda, { sala, inicioEmMs, fimEmMs }) {
  const pedida = salas.find((existente) => existente.id === sala);
  return salas
    .filter((candidata) => candidata.id !== sala && candidata.capacidade >= pedida.capacidade)
    .filter((candidata) => agenda.conflitosDe(candidata.id, inicioEmMs, fimEmMs).length === 0)
    .sort((a, b) => a.capacidade - b.capacidade || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, MAXIMO_DE_ALTERNATIVAS)
    .map(({ id }) => id);
}
