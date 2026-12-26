const TAMANHO_MAXIMO_DO_CAMPO = 200;

function campo(valor) {
  if (valor === undefined || valor === null) return '-';
  const texto = typeof valor === 'string' ? valor.slice(0, TAMANHO_MAXIMO_DO_CAMPO) : valor;
  return JSON.stringify(texto);
}

export function descreverRequest(mensagem) {
  const corpo = mensagem !== null && typeof mensagem === 'object' ? mensagem : {};
  const traceparent = corpo.params?._meta?.traceparent;
  return `metodo=${campo(corpo.method)} id=${campo(corpo.id)} traceparent=${campo(traceparent)}`;
}

export function registrarRequest(corpo) {
  const mensagens = Array.isArray(corpo) ? corpo : [corpo];
  for (const mensagem of mensagens) {
    console.error(`[servidor-mcp] request ${descreverRequest(mensagem)}`);
  }
}
