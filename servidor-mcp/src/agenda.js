import { lerInstante } from './regras.js';

function normalizar(reserva) {
  const inicioEmMs = lerInstante(reserva.inicio);
  const fimEmMs = lerInstante(reserva.fim);
  if (inicioEmMs === null || fimEmMs === null) {
    throw new Error(`reserva ${reserva.id} tem inicio ou fim ilegivel`);
  }
  const { id, sala, inicio, fim, responsavel } = reserva;
  return { id, sala, inicio, fim, responsavel, inicioEmMs, fimEmMs };
}

function visivel({ id, inicio, fim, responsavel }) {
  return { id, inicio, fim, responsavel };
}

function proximoNumero(reservas) {
  return reservas.reduce((maior, { id }) => {
    const numero = /^res-(\d+)$/.exec(id)?.[1];
    return numero === undefined ? maior : Math.max(maior, Number(numero));
  }, 0);
}

/**
 * Reservas em memoria, vivas enquanto o processo viver. O intervalo e aberto
 * nas pontas: uma reserva que termina as 10:00 nao conflita com outra que
 * comeca as 10:00. As operacoes sao sincronas, entao conferir e gravar nao se
 * intercalam com outro request no mesmo processo.
 */
export function criarAgenda(reservasIniciais) {
  const reservas = reservasIniciais.map(normalizar);
  let ultimoNumero = proximoNumero(reservas);

  function conflitosDe(sala, inicioEmMs, fimEmMs) {
    return reservas
      .filter((r) => r.sala === sala && r.inicioEmMs < fimEmMs && inicioEmMs < r.fimEmMs)
      .sort((a, b) => a.inicioEmMs - b.inicioEmMs || a.id.localeCompare(b.id))
      .map(visivel);
  }

  function reservar({ sala, inicio, fim, responsavel, inicioEmMs, fimEmMs }) {
    ultimoNumero += 1;
    const id = `res-${String(ultimoNumero).padStart(4, '0')}`;
    reservas.push({ id, sala, inicio, fim, responsavel, inicioEmMs, fimEmMs });
    return id;
  }

  return { conflitosDe, reservar };
}
