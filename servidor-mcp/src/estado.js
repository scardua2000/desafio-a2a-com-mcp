import { createRequestStateCodec } from '@modelcontextprotocol/server';

const BYTES_MINIMOS_DO_SEGREDO = 32;
export const NOME_DA_VARIAVEL_DO_SEGREDO = 'REQUEST_STATE_SECRET';
export const VALIDADE_DO_ESTADO_EM_SEGUNDOS = 10 * 60;

const VALIDADE_MINIMA_EM_SEGUNDOS = 5 * 60;
const VALIDADE_MAXIMA_EM_SEGUNDOS = 30 * 60;

export function lerSegredo(ambiente = process.env) {
  const segredo = ambiente[NOME_DA_VARIAVEL_DO_SEGREDO];
  if (!segredo) {
    throw new Error(
      `${NOME_DA_VARIAVEL_DO_SEGREDO} nao definida: exporte um segredo aleatorio de pelo menos ${BYTES_MINIMOS_DO_SEGREDO} bytes, ` +
        'por exemplo python -c "import secrets; print(secrets.token_hex(32))"',
    );
  }
  const bytes = Buffer.byteLength(segredo, 'utf8');
  if (bytes < BYTES_MINIMOS_DO_SEGREDO) {
    throw new Error(`${NOME_DA_VARIAVEL_DO_SEGREDO} tem ${bytes} bytes e o minimo e ${BYTES_MINIMOS_DO_SEGREDO}`);
  }
  return segredo;
}

/**
 * O estado e assinado (HMAC-SHA256), nao cifrado, e fica preso ao metodo e a
 * tool do request que o criou: o mesmo estado apresentado em outra tool e
 * recusado. O nome da tool vem do header Mcp-Name, que o SDK ja confere contra
 * params.name e recusa com -32020 quando divergem.
 */
export function criarCodecDoEstado(segredo, validadeEmSegundos = VALIDADE_DO_ESTADO_EM_SEGUNDOS) {
  if (validadeEmSegundos < VALIDADE_MINIMA_EM_SEGUNDOS || validadeEmSegundos > VALIDADE_MAXIMA_EM_SEGUNDOS) {
    throw new RangeError('a validade do requestState deve ficar entre 5 e 30 minutos');
  }
  return createRequestStateCodec({
    key: segredo,
    ttlSeconds: validadeEmSegundos,
    bind: (ctx) => `${ctx.mcpReq.method}\0${ctx.http?.req?.headers.get('mcp-name') ?? ''}`,
  });
}
