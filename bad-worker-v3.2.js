#!/usr/bin/env node

/**
 * ███████╗ █████╗ ██████╗     ██╗    ██╗ ██████╗ ██████╗ ██╗  ██╗███████╗██████╗ 
 * ██╔══██╗██╔══██╗██╔══██╗    ██║    ██║██╔═══██╗██╔══██╗██║ ██╔╝██╔════╝██╔══██╗
 * ██████╔╝███████║██║  ██║    ██║ █╗ ██║██║   ██║██████╔╝█████╔╝ █████╗  ██████╔╝
 * ██╔══██╗██╔══██║██║  ██║    ██║███╗██║██║   ██║██╔══██╗██╔═██╗ ██╔══╝  ██╔══██╗
 * ██████╔╝██║  ██║██████╔╝    ╚███╔███╔╝╚██████╔╝██║  ██║██║  ██╗███████╗██║  ██║
 * ╚═════╝ ╚═╝  ╚═╝╚═════╝      ╚══╝╚══╝  ╚═════╝ ╚═╝  ╚═╝╚═╝  ╚═╝╚══════╝╚═╝  ╚═╝
 * 
 * 🔥 ENTERPRISE ULTIMATE EDITION v3.2 🔥
 * + SharedWorker Hook | MessageChannel | BroadcastChannel
 * + AST listener-side detection | HTML Report | Latent score
 * + Unified scan() flow | Leak-safe browser handling
 */

import puppeteer from 'puppeteer';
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
  log('🔥 ENTERPRISE ULTIMATE EDITION v3.2 🔥', 'bright');
  log('Runtime + Static + Blob + AST + SharedWorker + MessageChannel + BroadcastChannel', 'magenta');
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
      autoDownload: options.autoDownload !== false,
      deepScan: options.deepScan || false,
      staticAnalysis: options.staticAnalysis !== false,
      verbose: options.verbose !== false,
      // [FIX] timeout individual do fuzzing por payload (era fixo em 500ms internamente)
      fuzzTimeout: options.fuzzTimeout || 800,
      // [NEW] incluir todos os scripts JS, não só bundles com nome óbvio
      scanAllScripts: options.scanAllScripts || false,
      // [NEW] gerar relatório HTML além de JSON
      htmlReport: options.htmlReport !== false
    };

    this.results = {
      scan_metadata: {
        tool: 'BadWorker Enterprise',
        version: '3.2.0',
        target: this.url,
        start_time: new Date().toISOString(),
        end_time: null,
        duration_ms: null,
        scan_mode: this.options.deepScan ? 'DEEP+AST' : (acorn ? 'AST+HYBRID' : 'REGEXP-FALLBACK')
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
      extracted_code: [],
      blob_workers: [],
      security_score: 100,
      risk_level: 'UNKNOWN'
    };
  }

  // ============================================================================
  // FUZZING ATIVO: INTERAÇÃO DINÂMICA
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

    for (let i = 0; i < workerCount; i++) {
      log(`Testando Worker #${i}...`, 'cyan', `  ${icons.worker} `);

      const fuzzPayloads = [
        { name: 'Null Payload',          value: null },
        { name: 'Empty Object',          value: {} },
        { name: 'Unexpected Array',      value: [] },
        { name: 'Malformed JSON String', value: '{"action": "test", ' },
        { name: 'Invalid Action Type',   value: { type: 'UNSUPPORTED_ACTION_XYZ_999' } },
        { name: 'Boundary Number',       value: 99999999999 },
        // [NEW] payloads adicionais de interesse para bug bounty
        { name: 'Proto Pollution',       value: { __proto__: { polluted: true } } },
        { name: 'XSS String',            value: { type: 'message', data: '<img src=x onerror=alert(1)>' } },
        { name: 'Oversized String',      value: 'A'.repeat(100_000) },
        { name: 'Unicode Bomb',          value: '\u0000'.repeat(1000) }
      ];

      for (const payload of fuzzPayloads) {
        log(`Enviando: ${payload.name}`, 'dim', `    ${icons.arrow} `);

        // [FIX] timeout configurável via options.fuzzTimeout
        const fuzzTimeoutMs = this.options.fuzzTimeout;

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
          log(`Falha detectada no Worker ao receber [${payload.name}]: ${result.error?.message}`, 'red', `    ${icons.vuln} `);
          this.results.vulnerabilities.active.push({
            id: 'CWE-755',
            title: 'Exceção não tratada no Worker durante interação ativa',
            severity: 'MEDIUM',
            cvss: 5.0,
            description: `O Worker #${i} falhou ao receber o payload: ${payload.name}.`,
            impact: 'Negação de Serviço (DoS) do Worker ou comportamento inconsistente da aplicação',
            cwe: 'CWE-755: Improper Handling of Exceptional Conditions',
            owasp: 'A04:2021 – Insecure Design',
            pattern: `postMessage(${JSON.stringify(payload.value)})`,
            exploitable: true
          });
        } else {
          log(`Worker processou [${payload.name}] com sucesso (estável).`, 'green', `    ${icons.safe} `);
        }
      }
    }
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
  // PHASE 1: DETECTION (Runtime)
  // ============================================================================
  async phase1_detection() {
    log('═'.repeat(80), 'cyan');
    log('PHASE 1: WORKER DETECTION (Runtime)', 'bright', `${icons.scan} `);
    log('═'.repeat(80), 'cyan');
    console.log('');

    log(`Target: ${this.url}`, 'white', `${icons.target} `);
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
      await page.setRequestInterception(true);

      let requestCount = 0;
      page.on('request', request => {
        const url = request.url();
        const type = request.resourceType();
        requestCount++;
        if (type === 'script') {
          this.results.sources.push({
            url,
            type: 'script',
            method: request.method(),
            headers: request.headers()
          });
          if (this.options.verbose) {
            log(`Script: ${basename(url)}`, 'dim', `  ${icons.file} `);
          }
        }
        request.continue();
      });

      page.on('console', msg => {
        const text = msg.text();
        if (text.includes('[WORKER]')) {
          log(text, 'blue', `${icons.info} `);
        }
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

        // ── Worker hook ────────────────────────────────────────────────────────
        window.Worker = function(...args) {
          const worker    = new OriginalWorker(...args);
          const workerUrl = args[0];
          window.__ACTIVE_WORKER_INSTANCES__.push(worker);
          const workerInfo = {
            url: workerUrl, options: args[1], timestamp: Date.now(),
            isBlob: workerUrl?.startsWith('blob:'),
            isDataURL: workerUrl?.startsWith('data:'),
            type: 'web-worker'
          };
          if (workerUrl?.startsWith('blob:')) {
            const blobData = window.__BLOB_WORKERS__?.get(workerUrl);
            if (blobData) { workerInfo.blobContent = blobData.content; workerInfo.blobSize = blobData.size; }
          }
          workers.push(workerInfo);
          window.__DETECTED_WORKERS__ = workers;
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
        if (typeof OriginalBroadcastChannel !== 'undefined') {
          window.BroadcastChannel = function(name) {
            const bc = new OriginalBroadcastChannel(name);
            window.__BROADCAST_CHANNELS__.push({ name, timestamp: Date.now(), type: 'BroadcastChannel' });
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
      });

      log(`Navigating to target...`, 'cyan', `${icons.arrow} `);
      await page.goto(this.url, { waitUntil: 'networkidle2', timeout: this.options.timeout });

      log(`Waiting ${this.options.waitTime}ms for workers...`, 'yellow', `${icons.time} `);
      await this.sleep(this.options.waitTime);

      const workerInfo = await page.evaluate(() => ({
        workers:          window.__DETECTED_WORKERS__  || [],
        serviceWorkers:   window.__SERVICE_WORKERS__   || [],
        sharedWorkers:    window.__SHARED_WORKERS__    || [],
        messageChannels:  window.__MESSAGE_CHANNELS__  || [],
        broadcastChannels:window.__BROADCAST_CHANNELS__|| [],
        blobWorkersMap:   Array.from((window.__BLOB_WORKERS__ || new Map()).entries())
                            .map(([url, data]) => ({ url, ...data }))
      }));

      this.results.workers.active   = workerInfo.workers;
      this.results.service_workers  = workerInfo.serviceWorkers;
      this.results.shared_workers   = workerInfo.sharedWorkers;
      this.results.message_channels = workerInfo.messageChannels;
      this.results.broadcast_channels = workerInfo.broadcastChannels;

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
        }
      }

      // Fuzzing ativo antes de fechar o browser
      await this.executeActiveFuzzing(page);

      this.identifyBundles();
    } finally {
      // [FIX] garante fechamento em qualquer cenário
      await browser.close();
    }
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

    if (this.results.bundles.length === 0) {
      log('No bundles to analyze', 'yellow', `${icons.warning} `);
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

        const outputPath = join(this.options.outputDir, 'bundles', bundle.filename);
        mkdirSync(join(this.options.outputDir, 'bundles'), { recursive: true });
        writeFileSync(outputPath, content);

        bundle.size       = content.length;
        bundle.local_path = outputPath;

        const latentWorkers = this.findLatentWorkers(content, bundle.filename);
        this.results.workers.latent.push(...latentWorkers);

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
        extracted.push({
          source_bundle: filename,
          line,
          type: `worker-pattern-${patternIdx + 1}`,
          code,
          size: code.length,
          vulnerabilities: this.analyzeWorkerCode(code, filename, line),
          status: 'EXTRACTED'
        });
      }
    });
    return extracted;
  }

  // ============================================================================
  // ANALYZER: AST OR REGEX SELECTION
  // ============================================================================
  analyzeWorkerCode(code, filename, line) {
    if (acorn && walk) return this.analyzeWorkerWithAST(code, filename, line);
    return this.analyzeWorkerWithRegex(code, filename, line);
  }

  analyzeWorkerWithAST(code, filename, line) {
    const vulnerabilities = [];
    try {
      const ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module' });
      let hasOriginCheck  = false;
      let hasPostMessage  = false;
      // [NEW] detectar se há listener de mensagem (addEventListener)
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

    this.calculateSecurityScore();
  }

  // [FIX] score agora penaliza achados latentes também
  calculateSecurityScore() {
    let score = 100;
    const activeHigh   = this.results.vulnerabilities.active.filter(v => v.severity === 'HIGH').length;
    const activeMedium = this.results.vulnerabilities.active.filter(v => v.severity === 'MEDIUM').length;
    const latentHigh   = this.results.workers.latent.filter(v => v.severity === 'HIGH').length;
    const latentMedium = this.results.vulnerabilities.latent.filter(v => v.severity === 'MEDIUM').length;

    score -= (activeHigh   * 30);
    score -= (activeMedium * 15);
    score -= (latentHigh   * 10);  // latentes pesam menos, mas pesam
    score -= (latentMedium *  5);

    this.results.security_score = Math.max(0, score);
    this.results.risk_level = this.results.security_score >= 80 ? 'LOW'
                            : this.results.security_score >= 50 ? 'MEDIUM'
                            : 'HIGH';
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

    // [NEW] HTML report
    if (this.options.htmlReport) {
      const htmlPath = join(this.options.outputDir, 'report.html');
      writeFileSync(htmlPath, this.generateHtmlReport());
      log(`HTML report: ${htmlPath}`, 'green', `${icons.check} `);
    }
  }

  // [NEW] Gerador de relatório HTML para apresentação em bug bounty
  generateHtmlReport() {
    const r = this.results;
    const allVulns = [...r.vulnerabilities.active, ...r.vulnerabilities.latent];
    const scoreColor = r.security_score >= 80 ? '#22c55e' : r.security_score >= 50 ? '#f59e0b' : '#ef4444';

    const vulnRows = allVulns.map(v => `
      <tr class="sev-${(v.severity || 'LOW').toLowerCase()}">
        <td><span class="badge badge-${(v.severity || 'LOW').toLowerCase()}">${v.severity || 'LOW'}</span></td>
        <td>${v.id || ''}</td>
        <td>${v.title || ''}</td>
        <td>${(v.cvss ?? '-')}</td>
        <td>${v.status || 'ACTIVE'}</td>
        <td class="desc">${v.description || ''}</td>
      </tr>`).join('');

    const workerRows = r.workers.active.map(w => `
      <tr>
        <td>${w.type}</td>
        <td class="mono">${w.url || ''}</td>
        <td>${w.isBlob ? '✓ Blob' : ''} ${w.isDataURL ? '✓ DataURL' : ''}</td>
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
  .badge-critical,.badge-high{background:#7f1d1d;color:#fca5a5}
  .badge-medium{background:#78350f;color:#fcd34d}
  .badge-low{background:#1e3a5f;color:#93c5fd}
  .mono{font-family:monospace;font-size:.78rem;word-break:break-all;color:#7dd3fc}
  .desc{color:#94a3b8;max-width:340px}
  .stat-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px;margin-bottom:28px}
  .stat{background:#1e293b;border:1px solid #334155;border-radius:8px;padding:14px;text-align:center}
  .stat-num{font-size:1.8rem;font-weight:800;color:#38bdf8}
  .stat-lbl{font-size:.75rem;color:#64748b;margin-top:2px}
  .footer{margin-top:32px;font-size:.75rem;color:#334155;text-align:center}
</style>
</head>
<body>
<h1>🔴 BadWorker Enterprise v3.2 – Security Report</h1>
<p class="meta">Target: <strong>${r.scan_metadata.target}</strong> &nbsp;|&nbsp; ${r.scan_metadata.start_time} &nbsp;|&nbsp; ${r.scan_metadata.scan_mode}</p>

<div class="score-box">
  <div>
    <div class="score-num">${r.security_score}</div>
    <div class="score-label">Security Score</div>
  </div>
  <div>
    <div class="risk">${r.risk_level} RISK</div>
    <div class="score-label">Overall Assessment</div>
  </div>
</div>

<div class="stat-grid">
  <div class="stat"><div class="stat-num">${r.workers.active.length}</div><div class="stat-lbl">Web Workers</div></div>
  <div class="stat"><div class="stat-num">${r.service_workers.length}</div><div class="stat-lbl">Service Workers</div></div>
  <div class="stat"><div class="stat-num">${r.shared_workers.length}</div><div class="stat-lbl">Shared Workers</div></div>
  <div class="stat"><div class="stat-num">${r.blob_workers.length}</div><div class="stat-lbl">Blob Workers</div></div>
  <div class="stat"><div class="stat-num">${r.message_channels.length}</div><div class="stat-lbl">MessageChannels</div></div>
  <div class="stat"><div class="stat-num">${r.broadcast_channels.length}</div><div class="stat-lbl">BroadcastChannels</div></div>
  <div class="stat"><div class="stat-num">${r.vulnerabilities.active.length}</div><div class="stat-lbl">Active Vulns</div></div>
  <div class="stat"><div class="stat-num">${r.vulnerabilities.latent.length}</div><div class="stat-lbl">Latent Findings</div></div>
</div>

<h2>Vulnerabilities</h2>
${allVulns.length === 0
  ? '<p style="color:#22c55e;padding:12px 0">✅ No vulnerabilities found.</p>'
  : `<table>
  <thead><tr><th>Severity</th><th>ID</th><th>Title</th><th>CVSS</th><th>Status</th><th>Description</th></tr></thead>
  <tbody>${vulnRows}</tbody>
</table>`}

<h2>Detected Workers</h2>
${r.workers.active.length === 0
  ? '<p style="color:#64748b;padding:12px 0">None detected.</p>'
  : `<table>
  <thead><tr><th>Type</th><th>URL / Script</th><th>Flags</th></tr></thead>
  <tbody>${workerRows}</tbody>
</table>`}

<div class="footer">Generated by BadWorker Enterprise v3.2 – FOR AUTHORIZED SECURITY TESTING ONLY</div>
</body>
</html>`;
  }

  // ============================================================================
  // UNIFIED SCAN (FIX: único método scan(), sem duplicata)
  // ============================================================================
  async scan() {
    try {
      await this.phase1_detection();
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
// ENTRY POINT & ARGUMENT PARSING
// ============================================================================
const rawArgs = process.argv.slice(2);
const targets = rawArgs.filter(arg => !arg.startsWith('--'));

if (targets.length === 0) {
  banner();
  console.log('Usage: node bad-worker.js <url> [options]\n');
  console.log('Options:');
  console.log('  --no-headless        Exibir browser');
  console.log('  --no-static          Pular análise estática');
  console.log('  --scan-all-scripts   Analisar todos os JS, não só bundles');
  console.log('  --no-html            Não gerar relatório HTML');
  console.log('  --deep               Modo deep scan');
  process.exit(0);
}

banner();

const scanner = new BadWorker(targets[0], {
  headless:       !rawArgs.includes('--no-headless'),
  staticAnalysis: !rawArgs.includes('--no-static'),
  scanAllScripts:  rawArgs.includes('--scan-all-scripts'),
  htmlReport:     !rawArgs.includes('--no-html'),
  deepScan:        rawArgs.includes('--deep')
});

await scanner.scan();
