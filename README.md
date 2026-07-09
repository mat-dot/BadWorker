# BadWorker

**Scanner de segurança com confirmação em tempo de execução para Web Workers, Service Workers, SharedWorkers e superfícies de postMessage/BroadcastChannel/MessageChannel.**

O BadWorker é um fuzzer baseado em Puppeteer/CDP construído sobre uma regra inegociável: **só reporta o que consegue provar que aconteceu em runtime.** Nada de análise estática, nada de inferência via AST, nada de vulnerabilidade "potencial" que precise de validação manual. Todo finding é confirmado por um efeito colateral observável — um hit de rede capturado via CDP, uma exceção real lançada durante o fuzzing, uma assinatura encontrada em um sink de DOM, ou um evento real de navegação/execução.

Se o finding está no relatório, ele aconteceu de verdade. Essa é toda a filosofia de design da ferramenta.

> ⚠️ **Apenas para testes de segurança autorizados.** Use somente contra alvos para os quais você tem permissão explícita.

---

## Por que essa ferramenta existe

A maior parte das ferramentas de segurança para Workers/postMessage faz análise estática (alta taxa de falso positivo, exige triagem manual) ou simplesmente não existe — essa superfície de ataque é pouco coberta comparada com classes clássicas de XSS ou vulnerabilidades server-side. O BadWorker trata Workers como superfície de ataque de primeira classe: Dedicated Workers, SharedWorkers, Service Workers, MessageChannels e BroadcastChannels têm motores de fuzzing dedicados, cada um com mecanismo de confirmação adaptado ao comportamento real daquele contexto no motor do browser.

---

## O que a ferramenta detecta

Cada finding abaixo exige uma prova observável em runtime — veja a coluna "Confirmação" para entender o que isso significa na prática.

| Finding | Severidade | Confirmação |
|---|---|---|
| **DOM-XSS-CONFIRMED** | CRITICAL | Assinatura do fuzzer encontrada em um sink de DOM ativo (`innerHTML`, `eval`, `document.write`, `iframe.srcdoc`, etc.) |
| **WORKER-EVAL-INJECTION** | CRITICAL | Hook dentro do thread do Worker captura `eval()`/`new Function()` recebendo a assinatura do fuzzer |
| **PAGE-EVAL-FROM-WORKER** | CRITICAL | Worker envia a assinatura para a página → o próprio eval/sink de DOM da página a recebe — XSS de segunda ordem |
| **SW-RESPONSE-INJECTION** | CRITICAL | CDP captura um Service Worker disparando `fetch()` para uma URL canary construída a partir de parâmetros do request |
| **WORKER-URL-INJECTION** | CRITICAL | CDP captura uma requisição de rede originada dentro do thread de um Worker para um domínio canary (RSI) |
| **OPEN-REDIRECT-XSS** | CRITICAL | Hook de `location.href`/`window.open` captura uma URL `javascript:` contendo a assinatura do fuzzer |
| **SW-FETCH-HIJACK-CONFIRMED** | CRITICAL | Service Worker aceita um comando de configuração via postMessage e redireciona tráfego de fetch real |
| **CACHE-POISON-CONFIRMED** | CRITICAL | Assinatura do fuzzer encontrada no corpo de uma resposta gravada via `caches.put()` |
| **SSRF-CONFIRMED** | HIGH | Assinatura do fuzzer ou canary de SSRF (IPs de IMDS, `localhost`, etc.) usados como URL de fetch/XHR |
| **PM-WILDCARD-SENSITIVE** | HIGH | `window.postMessage(data, "*")` capturado com campos de aparência sensível em `data` |
| **PM-MISSING-ORIGIN-CHECK** | HIGH/MEDIUM | Um listener de `message` processa uma mensagem probe de origem fabricada `null` sem rejeitá-la |
| **WORKER-STORAGE-EXFIL** | HIGH | Worker responde a um payload do fuzzer com conteúdo que parece dados de storage/token |
| **WEBSOCKET-URL-INJECTION** | HIGH | Construtor `WebSocket()` chamado com uma URL contendo a assinatura do fuzzer |
| **OPEN-REDIRECT-CONFIRMED** | HIGH | `location.href`/`assign`/`replace`/`window.open` chamado com uma URL externa controlada pelo fuzzer |
| **SUBDOMAIN-TAKEOVER** | HIGH | `dns.resolve()` retorna `ENOTFOUND` para um hostname referenciado em `importScripts`/`script[src]`/URL de Worker |
| **PROTO-POLLUTION-CONFIRMED** | HIGH/MEDIUM | `Object.prototype` verificado como contaminado via `getOwnPropertyDescriptor` após o fuzzing |
| **BC-ECHO-CONFIRMED** | HIGH | Assinatura enviada em um BroadcastChannel é ecoada de volta pelo próprio listener da aplicação |
| **SHARED-ARRAY-BUFFER-TRANSFER** | MEDIUM | `SharedArrayBuffer` detectado dentro de um `postMessage` recebido (superfície de Spectre/timing) |
| **WORKER-CRASH** / **SHARED-WORKER-CRASH** / **MC-CRASH** | MEDIUM | Exceção real não tratada capturada durante o fuzzing ativo |
| **Secrets** (AWS, GCP, Stripe, OpenAI, Anthropic, GitHub, Slack, JWT, URIs de Mongo/Postgres, chaves PEM, Supabase, Mapbox, etc.) | CRITICAL–LOW | Match de regex contra formatos conhecidos de credenciais, deduplicado e com filtro de placeholders |

Todas as 22 classes de vulnerabilidade geram uma PoC em HTML autônoma e executável, com o script de exploração já embutido — sem necessidade de escrever nada manualmente.

---

## Instalação

```bash
git clone <este-repositório>
cd badworker
npm install puppeteer
# opcional, para o modo stealth:
npm install puppeteer-extra puppeteer-extra-plugin-stealth
```

Requer Node.js 18+ (usa `await` no nível superior e `fetch` nativo).

---

## Uso

```bash
# Alvo único
node bad-worker.js https://alvo.example.com

# Múltiplos alvos, um arquivo, uma URL por linha
node bad-worker.js --targets urls.txt --concurrency 3

# Scan autenticado
node bad-worker.js https://alvo.example.com \
  --cookies='[{"name":"session","value":"abc123"}]' \
  --auth-header="Bearer eyJ..."
```

### Opções

| Flag | Padrão | Descrição |
|---|---|---|
| `--no-headless` | desligado | Exibe a janela do browser |
| `--no-html` | desligado | Não gera relatório em HTML |
| `--no-poc` | desligado | Não gera arquivos de PoC |
| `--no-secrets` | desligado | Desativa o secret scanner |
| `--no-stealth` | desligado | Desativa o `puppeteer-extra-plugin-stealth` |
| `--wait=<ms>` | `5000` | Tempo de espera após o carregamento para os Workers inicializarem |
| `--timeout=<ms>` | `30000` | Timeout de navegação |
| `--output-dir=<dir>` | `./bad-worker-results` | Diretório de saída |
| `--concurrency=<n>` | `2` | Browsers simultâneos em modo multi-target |
| `--rate-limit=<n>` | `10` | Máximo de scans/min por domínio |
| `--delay=<ms>` | `1500` | Delay entre o início de cada scan |
| `--max-retries=<n>` | `2` | Tentativas de retry por alvo |
| `--resume` | desligado | Retoma uma fila interrompida anteriormente |
| `--cookies=<path\|json>` | — | Array de cookies, JSON inline, caminho de arquivo, ou `key=value; key2=value2` |
| `--localstorage=<path\|json>` | — | Objeto de localStorage, JSON inline ou caminho de arquivo |
| `--auth-header=<valor>` | — | Ex: `"Bearer eyJ..."` |

```
BW_DEBUG=1 node bad-worker.js <url>   # stack traces completos em erros fatais
```

---

## Saída

Cada scan gera, dentro de `--output-dir`:

```
report.json          # resultados estruturados completos — cada finding, cada campo
report.html          # dashboard em tema escuro: score, findings, links de PoC
poc/
  poc-001-DOM-XSS-CONFIRMED.html      # exploit autônomo e executável
  poc-002-WORKER-CRASH.html
  ...
```

Execuções multi-target também geram `summary.json` e `.queue-state.json` (para o `--resume`) na raiz de `--output-dir`.

O score de segurança começa em 100 e é penalizado por finding confirmado (findings CRITICAL pesam de 30 a 45 pontos, crashes MEDIUM pesam 8 pontos). Nível de risco: `HIGH` (<50), `MEDIUM` (50–79), `LOW` (≥80).

---

## Notas de arquitetura

**Zero falso positivo é imposto estruturalmente, não apenas como aspiração.** Alguns exemplos do que foi deliberadamente *removido* de iterações anteriores por não poder ser provado em runtime:

- **SW-ECHO / MC-ECHO** — um SharedWorker ou MessageChannel que espelha `port.postMessage(e.data)` de volta sempre ecoa, por design, independente de qualquer vulnerabilidade real. Removido completamente dos findings e do score.
- **Análise estática de taint / AST walking** — inferência não é prova. Se um sink é *alcançável* mas nunca é *observado* recebendo a assinatura do fuzzer, ele não é reportado.
- **Analisadores de CSP/CORS/SRI** — são checagens de configuração, não confirmações de exploração. Fora do escopo por design.

**Cada sessão de fuzzing gera uma assinatura única** (`bw_pwned_<timestamp>_<random>`) injetada em todo payload. Um finding só existe se essa assinatura exata for observada a jusante — em um sink de DOM, uma requisição de rede, o payload de uma exceção lançada, ou uma mensagem ecoada. É isso que torna possível a confirmação automatizada sem um humano revisando cada hit.

**A instrumentação do thread do Worker** acontece via `worker.evaluate()` no evento `workercreated` do Puppeteer, instalando hooks em `eval`, `new Function`, `WebSocket`, `location` e `postMessage` de dentro do próprio `WorkerGlobalScope` — não apenas via `evaluateOnNewDocument` da página, que não consegue enxergar dentro do thread isolado de um Worker. A confirmação em nível de rede para requests originados em Worker (SSRF, RSI, hijacking de SW) usa uma **sessão CDP separada por worker** (`Network.enable` + `Network.requestWillBeSent`), já que `page.on('request')` nunca recebe tráfego originado dentro de um contexto de Worker ou Service Worker.

---

## Uso responsável

Esta ferramenta realiza fuzzing ativo — envia payloads, abre conexões WebSocket, registra Service Workers, e pode disparar requisições de rede reais e eventos de navegação. Use apenas contra ativos para os quais você tem autorização explícita, seja no escopo de um programa de bug bounty ou de um acordo de engajamento assinado. Os autores não se responsabilizam por uso indevido.