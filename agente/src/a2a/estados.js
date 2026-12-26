export const ESTADOS = Object.freeze({
  SUBMITTED: 'TASK_STATE_SUBMITTED',
  WORKING: 'TASK_STATE_WORKING',
  INPUT_REQUIRED: 'TASK_STATE_INPUT_REQUIRED',
  COMPLETED: 'TASK_STATE_COMPLETED',
  CANCELED: 'TASK_STATE_CANCELED',
  FAILED: 'TASK_STATE_FAILED',
});

const TERMINAIS = new Set([ESTADOS.COMPLETED, ESTADOS.CANCELED, ESTADOS.FAILED]);

const TRANSICOES = Object.freeze({
  [ESTADOS.SUBMITTED]: [ESTADOS.WORKING],
  [ESTADOS.WORKING]: [ESTADOS.INPUT_REQUIRED, ESTADOS.COMPLETED, ESTADOS.CANCELED, ESTADOS.FAILED],
  [ESTADOS.INPUT_REQUIRED]: [ESTADOS.INPUT_REQUIRED, ESTADOS.WORKING, ESTADOS.COMPLETED, ESTADOS.CANCELED, ESTADOS.FAILED],
});

export const ehTerminal = (estado) => TERMINAIS.has(estado);

export class TransicaoInvalida extends Error {
  constructor(de, para) {
    super(`transicao de Task invalida: ${de} -> ${para}`);
    this.name = 'TransicaoInvalida';
  }
}

export function podeTransitar(de, para) {
  return TRANSICOES[de]?.includes(para) ?? false;
}
