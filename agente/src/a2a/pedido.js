const CAMPOS_DO_PEDIDO = ['sala', 'inicio', 'fim', 'responsavel'];
const PEDIDO = /^reservar(?:\s+(\S+=.*))?$/s;

export class PedidoInvalido extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = 'PedidoInvalido';
  }
}

/**
 * Formato fixo: `reservar sala=<id> inicio=<iso8601> fim=<iso8601> responsavel=<nome>`.
 * O agente so separa os campos; o que cada valor significa e decisao do servidor MCP.
 * O responsavel e o ultimo campo e pode conter espacos: vale ate o fim do texto.
 */
export function lerPedidoDeReserva(texto) {
  const encontrado = PEDIDO.exec(texto.trim());
  if (!encontrado || encontrado[1] === undefined) throw new PedidoInvalido(formatoEsperado());
  const resto = encontrado[1];
  const argumentos = {};
  let cursor = 0;
  for (const [indice, campo] of CAMPOS_DO_PEDIDO.entries()) {
    const prefixo = `${campo}=`;
    if (!resto.startsWith(prefixo, cursor)) throw new PedidoInvalido(formatoEsperado());
    const inicioDoValor = cursor + prefixo.length;
    if (indice === CAMPOS_DO_PEDIDO.length - 1) {
      argumentos[campo] = resto.slice(inicioDoValor).trim();
    } else {
      const fimDoValor = resto.slice(inicioDoValor).search(/\s/);
      if (fimDoValor === -1) throw new PedidoInvalido(formatoEsperado());
      argumentos[campo] = resto.slice(inicioDoValor, inicioDoValor + fimDoValor);
      cursor = inicioDoValor + fimDoValor + resto.slice(inicioDoValor + fimDoValor).search(/\S/);
    }
  }
  if (CAMPOS_DO_PEDIDO.some((campo) => argumentos[campo] === '')) throw new PedidoInvalido(formatoEsperado());
  return argumentos;
}

function formatoEsperado() {
  return 'Pedido invalido. Formato: reservar sala=<id> inicio=<iso8601> fim=<iso8601> responsavel=<nome>';
}
