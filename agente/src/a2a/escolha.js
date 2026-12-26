const ESCOLHA = /^escolha=(\S+)$/;

export class EscolhaInvalida extends Error {
  constructor() {
    super('Resposta invalida. Formato: escolha=<id da sala> ou escolha=recusar');
    this.name = 'EscolhaInvalida';
  }
}

/** Le `escolha=<valor>` e devolve o valor. Qualquer outro texto e recusado. */
export function lerEscolha(texto) {
  const encontrada = ESCOLHA.exec(texto.trim());
  if (!encontrada) throw new EscolhaInvalida();
  return encontrada[1];
}

/** A linha que o avaliador compara byte a byte: sem prefixo, sem saudacao. */
export function linhaDeAlternativas(alternativas) {
  return `alternativas: ${alternativas.join(', ')}`;
}
