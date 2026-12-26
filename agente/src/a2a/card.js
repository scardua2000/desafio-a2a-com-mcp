export const VERSAO_DO_PROTOCOLO_A2A = '1.0';
export const CAMINHO_A2A = '/a2a';
export const CAMINHO_DO_CARD = '/.well-known/agent-card.json';

export function montarCard({ urlBase }) {
  return {
    name: 'Central de Salas',
    description: 'Reserva salas de reuniao da Hill Valley Tech.',
    provider: { organization: 'Hill Valley Tech', url: 'https://hillvalley.example' },
    version: '1.0.0',
    supportedInterfaces: [
      {
        url: `${urlBase}${CAMINHO_A2A}`,
        protocolBinding: 'JSONRPC',
        protocolVersion: VERSAO_DO_PROTOCOLO_A2A,
      },
    ],
    capabilities: { streaming: false, pushNotifications: false, extendedAgentCard: false },
    defaultInputModes: ['text/plain'],
    defaultOutputModes: ['text/plain'],
    skills: [
      {
        id: 'reservar-sala',
        name: 'Reservar sala',
        description: 'Reserva uma sala em um intervalo. Se houver conflito, pergunta qual alternativa usar.',
        tags: ['salas', 'agenda'],
        inputModes: ['text/plain'],
        outputModes: ['text/plain'],
        examples: [
          'reservar sala=sala-garagem inicio=2026-11-03T14:00:00-03:00 fim=2026-11-03T15:00:00-03:00 responsavel=Marty',
        ],
      },
    ],
  };
}
