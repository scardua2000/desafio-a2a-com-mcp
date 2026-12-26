# A Ponte: um agente A2A com MCP por dentro

Entrega do desafio "A Ponte" (MBA Engenharia de Software com IA, curso de MCP e A2A).
Dois processos Node.js separados, falando entre si só por HTTP:

| Processo | Pasta | Porta (padrão) | Endpoint | O que é |
|---|---|---|---|---|
| Servidor MCP | `servidor-mcp/` | `7301` | `POST /mcp` | Streamable HTTP, revisão `2026-07-28`. Três tools, um resource, MRTR em `reservar_sala` |
| Agente | `agente/` | `7300` | `POST /a2a`, `GET /.well-known/agent-card.json` | Host MCP por dentro, servidor A2A v1.0 (JSON-RPC) por fora. Sem LLM |

`dados/`, `validador/` e `exemplos/` são os do starter, sem nenhuma alteração.

## Como rodar

Requisitos: Node.js 20 ou superior e Python 3.10 ou superior (só para o validador).

> **Windows:** o comando é `python` (ou `py`), não `python3`. Em uma instalação padrão do Windows,
> `python3` é só um atalho da Microsoft Store e não executa nada. Nos exemplos abaixo, use `python3`
> em Linux e macOS e `python` ou `py` no Windows.

Os três blocos abaixo usam terminais diferentes. A partir de um clone limpo:

```bash
git clone https://github.com/scardua2000/desafio-a2a-com-mcp.git
cd desafio-a2a-com-mcp
```

### 1. Instalar as dependências (uma vez)

O agente não tem dependências (usa só o Node). Só o servidor MCP instala pacotes, com as versões
travadas em `servidor-mcp/package.json` e `servidor-mcp/package-lock.json`:

```bash
cd servidor-mcp
npm ci
cd ..
```

### 2. Gerar o segredo do `requestState` (nunca publique o valor)

O servidor MCP **não sobe** sem a variável de ambiente `REQUEST_STATE_SECRET`, que precisa ter pelo
menos 32 bytes. Ela assina o `requestState`; o valor nunca vai para o repositório (`.env` está no
`.gitignore`). Gere um valor novo a cada ambiente e exporte-o só na sessão do terminal.

Linux e macOS (bash ou zsh), e Git Bash no Windows:

```bash
export REQUEST_STATE_SECRET="$(python3 -c 'import secrets,sys; sys.stdout.write(secrets.token_hex(32))')"
```

No Git Bash, troque `python3` por `python`. O `sys.stdout.write` (em vez de `print`) é de propósito:
no Windows o `print` termina a linha com `\r\n`, e o shell só remove o `\n`, deixando um `\r` colado no
segredo (65 caracteres em vez de 64).

Windows, PowerShell:

```powershell
$env:REQUEST_STATE_SECRET = (python -c "import secrets; print(secrets.token_hex(32))")
```

Windows, cmd.exe:

```bat
for /f %i in ('python -c "import secrets; print(secrets.token_hex(32))"') do set REQUEST_STATE_SECRET=%i
```

Sem Python, o Node gera o mesmo (64 caracteres hexadecimais, 32 bytes de aleatoriedade):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

A variável vale só para o terminal onde foi exportada: **exporte no terminal do servidor MCP**. O
agente e o validador não a usam.

### 3. Subir o servidor MCP (terminal 1)

```bash
cd servidor-mcp
npm start
```

Deve imprimir `[servidor-mcp] ouvindo em http://127.0.0.1:7301/mcp`. O stderr desse terminal é o log
dos requests: cada linha traz método, id e `traceparent`. Deixe-o visível.

### 4. Subir o agente (terminal 2)

```bash
cd agente
npm start
```

Deve imprimir `[agente] A2A em http://127.0.0.1:7300/a2a; card em http://127.0.0.1:7300/.well-known/agent-card.json`.

### 5. Rodar o validador (terminal 3, na raiz do repositório)

```bash
python3 validador/validar.py --agente http://localhost:7300 --mcp http://localhost:7301
```

No Windows: `python validador/validar.py ...` (ou `py validador/validar.py ...`).

Suba os dois processos **do zero** antes de cada execução: as reservas criadas pelo validador ficam
em memória e mudam o resultado da execução seguinte. O validador termina com código de saída 0
somente se as 36 verificações passarem.

### Configuração por variável de ambiente

Todos os valores têm padrão; só `REQUEST_STATE_SECRET` é obrigatória.

| Variável | Processo | Padrão | Para quê |
|---|---|---|---|
| `REQUEST_STATE_SECRET` | servidor MCP | (obrigatória, mínimo 32 bytes) | Chave HMAC do `requestState` |
| `MCP_PORT` | servidor MCP | `7301` | Porta |
| `MCP_HOST` | servidor MCP | `127.0.0.1` | Interface |
| `AGENT_PORT` | agente | `7300` | Porta |
| `AGENT_HOST` | agente | `127.0.0.1` | Interface |
| `AGENT_PUBLIC_URL` | agente | `http://<AGENT_HOST>:<AGENT_PORT>` | URL que o Agent Card anuncia |
| `MCP_SERVER_URL` | agente | `http://127.0.0.1:7301/mcp` | Onde o agente encontra o servidor MCP |

Se mudar uma porta, passe-a também ao validador (`--agente`, `--mcp`) e, para o agente, ajuste
`MCP_SERVER_URL`.

## Onde a ponte acontece

A ponte está em `agente/src/a2a/processador.js`. No conflito, o cliente MCP
(`agente/src/mcp/cliente.js`, função `classificarPausa`) recebe o `input_required` cru do servidor,
sem callback de elicitation, e o devolve como uma pausa com a chave do `inputRequests`, as
alternativas do `enum` e o `requestState`. Em `aplicarResultado` (caso `'input_required'`), essa
pausa é guardada em `registro.privado.pausa`, ligada àquela Task, e a Task vai para
`TASK_STATE_INPUT_REQUIRED` com a mensagem `alternativas: <ids na ordem do enum>`. Quando chega o
`SendMessage` com `taskId` e `escolha=<id>`, `continuar()` no mesmo arquivo chama
`clienteMcp.retomar(pausa, escolha)`, e é em `retomar` (`agente/src/mcp/cliente.js`) que o
`requestState` volta ao servidor: um novo `tools/call` com id JSON-RPC novo, `inputResponses` na
mesma chave e o `requestState` ecoado sem modificação. No servidor, o `requestState` é selado em
`pedirEscolha` e lido, já verificado, em `retomar` (`servidor-mcp/src/servidor.js`).

O agente só traduz protocolo. Conflito, política e alternativas são decisão do servidor MCP, e o
agente trata o `requestState` como opaco: guarda e repete, nunca abre, interpreta nem reconstrói.

## Decisões técnicas

**Como o `requestState` é protegido.** O servidor usa o `createRequestStateCodec` do SDK
(`servidor-mcp/src/estado.js`): HMAC-SHA256 com a chave de `REQUEST_STATE_SECRET`, no formato
`v1.<corpo em base64url>.<mac>`. A verificação roda antes do handler, em tempo constante, e qualquer
falha (MAC trocado, corpo reescrito, lixo, prefixo desconhecido, expirado) responde `-32602`
(`Invalid or expired requestState`). O estado também é preso ao método e à tool do request que o
criou (`bind` com `tools/call` e o nome da tool vindo de `Mcp-Name`): o estado da reserva
apresentado em outra tool é recusado.

**Validade.** 10 minutos. O código aceita só valores entre 5 e 30 minutos e recusa subir fora dessa
faixa. A chave vem exclusivamente de `REQUEST_STATE_SECRET`, e o servidor recusa subir sem ela ou
com menos de 32 bytes. Não há segredo no código nem em arquivo do repositório.

**O que o estado carrega.** O pedido inteiro (sala, início, fim, responsável), a chave da
elicitation e as alternativas oferecidas. O servidor não guarda nada entre a pausa e o retry, então
um retry válido funciona mesmo depois de reiniciar o servidor MCP (testado: processo A emite o
estado, é encerrado, o processo B, com memória vazia e o mesmo segredo, conclui a reserva). No retry
valem só os valores selados: os `arguments` reenviados pelo cliente são ignorados, então adulterá-los
não muda a reserva.

**Estado assinado e legível.** O `requestState` é assinado, não cifrado: qualquer um que o receba
consegue ler o conteúdo em base64url (sala, horário, responsável), mas não consegue alterá-lo sem
invalidar o MAC. O enunciado aceita isso. Como o estado passa pelo agente, ele nunca entra no card,
no artifact nem em mensagem da Task.

**Reuso de estado válido.** O mesmo `requestState` válido, reapresentado dentro da validade,
funciona de novo e pode criar outra reserva (observado: uma segunda `res-` na outra alternativa). O
enunciado não exige uso único, e o requisito de "nada em memória entre a pausa e o retry" impede
registrar estados já usados. A mitigação sem memória é o que o código já faz: no retry o servidor
confere de novo se a sala escolhida continua livre no intervalo, e se não estiver, pergunta de novo
em vez de reservar. Uso único exigiria um registro de estados consumidos, que não sobreviveria a um
restart.

**Onde ficam as Tasks.** Em memória, no processo do agente (`agente/src/a2a/tasks.js`), um registro
por Task com uma parte pública (`id`, `contextId`, `status`, `history`, `artifacts`) e uma parte
privada (`traceparent` e a pausa do cliente MCP, com o `requestState`). Só a parte pública sai nas
respostas. Reiniciar o agente perde as Tasks pausadas. O estado pausado é por Task, então duas
Tasks pausadas ao mesmo tempo concluem cada uma com a sua reserva, sem trocar de `requestState`. Uma
Task em atendimento recusa uma segunda continuação simultânea (`-32003`), para que a mesma pausa
nunca seja retomada duas vezes ao mesmo tempo.

**Propagação do `traceparent`.** O agente lê o header `traceparent` do `SendMessage` que abre a
Task, mantém o trace-id e sorteia um span-id novo em cada request MCP daquela Task. O valor fica na
parte privada da Task e nunca volta ao cliente A2A. Um `traceparent` fora do formato W3C não é
repassado. A continuação usa o trace-id do primeiro pedido.

**Sem sessão.** Nenhum dos lados infere versão, capabilities ou contexto de request anterior. Todo
request MCP do agente leva o `_meta` completo (`protocolVersion`, `clientInfo`,
`clientCapabilities` com `{"elicitation":{"form":{}}}` e `traceparent`) e os headers espelhados do
corpo (`MCP-Protocol-Version`, `Mcp-Method` e, em `tools/call` e `resources/read`, `Mcp-Name`). O
`tools/list` roda uma vez, antes da primeira chamada de tool, e as tools não estão hardcoded.

**Limitações e comportamentos do SDK que registrei** (`@modelcontextprotocol/server` 2.6.0):

- A constante `LATEST_PROTOCOL_VERSION` exportada vale `2025-11-25` (caminho legado). A revisão
  `2026-07-28` é servida pelo `createMcpHandler`, e o servidor roda com `legacy: 'reject'`, só no modo
  moderno. Quem consultar a constante acha que `2026-07-28` não é suportada.
- Request sem `_meta` e **sem nenhum header** `MCP-Protocol-Version` recebe `-32022` (versão de
  protocolo não suportada) com HTTP 400, não `-32602`. Com o header presente e o `_meta` incompleto, o
  resultado é `-32602` com HTTP 400, como o enunciado pede. Não contornei o comportamento do SDK.
- A checagem de `-32021` é feita pelo SDK quando o handler devolve `input_required`. A capability
  `{"elicitation":{}}` (sem `form`) é aceita e `{"elicitation":{"url":{}}}` é recusada com `-32021`.
- Argumento ausente ou de tipo errado em uma tool vira `isError: true` com `Input validation error`,
  HTTP 200, e não `-32602`.
- `resources/read` de URI inexistente responde `-32602` com HTTP 200 (o enunciado só exige HTTP 400
  para o `_meta`).
- `GET /mcp` responde `405` e `Content-Type` diferente de JSON responde `415`.

**Escolhas do domínio onde o enunciado é omisso.** A janela de uso é avaliada sempre em -03:00 e
início e fim precisam cair no mesmo dia local. Data sem fuso, texto qualquer ou data impossível
voltam como erro de execução `Intervalo invalido: inicio deve ser uma data ISO 8601 com fuso
horario`. O intervalo das reservas é aberto nas pontas (uma reserva que termina às 15:00 não conflita
com uma que começa às 15:00). Nenhuma regra usa a data atual.

**Agente síncrono.** `SendMessage` só responde quando a Task chega a um estado final ou à pausa, então
`TASK_STATE_SUBMITTED` e `TASK_STATE_WORKING` existem na máquina de estados e no histórico interno,
mas não são observáveis numa resposta.

**Sem LLM.** O agente não usa LLM nem SDK de provedor de LLM. O mesmo pedido produz sempre o mesmo
resultado. O `package.json` do agente não tem dependências.

## Saída do validador

Última execução, feita em um clone limpo do repositório seguindo só este README, com os dois
processos recém-iniciados e uma `REQUEST_STATE_SECRET` nova. O trace-id da primeira linha muda a cada
execução:

```text
trace-id desta execucao: 833a0f7a17beb9159e8822f37d3b8086
procure esse valor no stderr do servidor MCP para conferir a propagacao do traceparent.

PASS 01 tools/list traz as tres tools
PASS 02 toda tool tem inputSchema de objeto
PASS 03 listar_salas devolve structuredContent e o mesmo JSON em texto
PASS 04 _meta sem protocolVersion devolve -32602 e HTTP 400
PASS 05 _meta sem clientCapabilities devolve -32602 e HTTP 400
PASS 06 tool inexistente e recusada, por -32602 ou por isError
PASS 07 resources/read de politica://uso devolve a politica
PASS 08 resources/read de URI inexistente devolve -32602
PASS 09 sala inexistente devolve isError com a mensagem exata
PASS 10 fora da janela devolve isError com a mensagem exata
PASS 11 duracao acima de 2h devolve isError com a mensagem exata
PASS 12 intervalo invertido devolve isError com a mensagem exata
PASS 13 conflito devolve input_required com inputRequests e requestState
PASS 14 a elicitation e form mode e oferece as alternativas na ordem certa
PASS 15 conflito sem a capability elicitation devolve -32021 e HTTP 400
PASS 16 retry com inputResponses e requestState conclui a reserva
PASS 17 requestState adulterado e rejeitado com -32602
PASS 18 argumentos adulterados no retry nao tomam efeito
PASS 19 recusa conclui sem reservar e sem isError
PASS 20 conflito sem alternativa possivel devolve isError com a mensagem exata

PASS 21 agent card responde 200 no well-known com JSON
PASS 22 o card declara a interface JSON-RPC com url e versao 1.0
PASS 23 o card declara a skill reservar-sala
PASS 24 SendMessage com sala livre conclui a Task
PASS 25 o artifact chama reserva e traz a versao da politica
PASS 26 GetTask devolve id, contextId e estado corrente
PASS 27 SendMessage com sala ocupada pausa a Task
PASS 28 a Task pausada lista as alternativas na ordem certa
PASS 29 escolha fora do enum mantem a Task pausada
PASS 30 a continuacao conclui a Task na sala escolhida
PASS 31 SendMessage em Task terminal e recusado
PASS 32 a recusa termina a Task em CANCELED
PASS 33 duas Tasks pausadas ao mesmo tempo concluem cada uma com a sua reserva
PASS 34 nenhuma resposta A2A carrega o requestState
PASS 35 sala inexistente termina a Task em FAILED com a mensagem da tool
PASS 36 o agente e deterministico: o mesmo pedido produz a mesma pausa

resumo: 36 passaram, 0 falharam, de 36 verificacoes
```

O validador terminou com **código de saída 0**: 36 verificações, 36 passaram.
