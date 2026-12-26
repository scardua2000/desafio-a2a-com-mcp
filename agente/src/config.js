export const URL_PADRAO_DO_SERVIDOR_MCP = 'http://127.0.0.1:7301/mcp';

export function urlDoServidorMcp(ambiente = process.env) {
  const configurada = ambiente.MCP_SERVER_URL ?? URL_PADRAO_DO_SERVIDOR_MCP;
  try {
    const url = new URL(configurada);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('protocolo nao suportado');
    return url.href;
  } catch (causa) {
    throw new Error(`MCP_SERVER_URL invalida (${JSON.stringify(configurada)}): ${causa.message}`);
  }
}
