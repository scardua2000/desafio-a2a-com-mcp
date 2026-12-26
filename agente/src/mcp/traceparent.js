import { randomBytes } from 'node:crypto';

const TRACEPARENT = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;
const TUDO_ZERO = /^0+$/;

/**
 * Mantem o trace-id recebido e sorteia um span-id novo. Devolve undefined
 * quando nao ha traceparent ou ele nao esta no formato W3C, para que um valor
 * malformado do cliente nunca seja repassado adiante.
 */
export function derivarTraceparent(recebido) {
  if (typeof recebido !== 'string') return undefined;
  const partes = TRACEPARENT.exec(recebido.trim());
  if (!partes) return undefined;
  const [, traceId, , flags] = partes;
  if (TUDO_ZERO.test(traceId)) return undefined;
  const spanId = randomBytes(8).toString('hex');
  if (TUDO_ZERO.test(spanId)) return derivarTraceparent(recebido);
  return `00-${traceId}-${spanId}-${flags}`;
}

export function traceIdDe(traceparent) {
  return TRACEPARENT.exec(traceparent ?? '')?.[1];
}
