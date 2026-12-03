#!/usr/bin/env node
/**
 * live-reader.mjs —— Reader 联网验证脚本（可重跑）。
 *
 * 覆盖 CONTRACT.md 模块四要求的三类站点：
 *   1. 基础页：example.com（内容极短 → 会走 Obscura 兜底）
 *   2. 新闻/博客/文档：BBC 新闻文章、React 文档
 *   3. SPA 空壳：Excalidraw（直连 HTML 为空壳，Obscura 渲染后取正文）
 *   4. 可能反爬站点：G2（Cloudflare 拦截，直连 403；Obscura 可能也被挡，记录为已知限制）
 *
 * 用法：
 *   node scripts/live-reader.mjs                         # auto 模式，代理默认 http://192.168.8.1:8889
 *   node scripts/live-reader.mjs --mode=direct-only      # 只看直连结果
 *   node scripts/live-reader.mjs --mode=obscura-only     # 只走 Obscura
 *   node scripts/live-reader.mjs --proxy= --preview      # 直连（空代理）+ 打印正文预览
 *   node scripts/live-reader.mjs --json                  # 输出机器可读 JSON
 *
 * 环境变量：READER_PROXY / OBSCURA_PATH / READER_TIMEOUT_MS
 */

import { runFetch } from '../src/reader.js';
import { resolveObscuraPath, obscuraVersion } from '../src/obscura.js';

const DEFAULT_PROXY = 'http://192.168.8.1:8889';

/** @type {Array<{category:string, name:string, url:string}>} */
const CASES = [
  { category: 'baseline', name: 'example.com', url: 'https://example.com/' },
  { category: 'news', name: 'BBC News article', url: 'https://www.bbc.com/news/articles/cj5y12ge4rd3o' },
  { category: 'docs/blog', name: 'React docs', url: 'https://react.dev/learn' },
  { category: 'spa', name: 'Excalidraw (SPA shell)', url: 'https://excalidraw.com/' },
  { category: 'anti-bot', name: 'G2 (Cloudflare)', url: 'https://www.g2.com/' },
];

/** @param {string[]} argv */
function parseArgs(argv) {
  const args = {
    proxy: process.env.READER_PROXY !== undefined ? process.env.READER_PROXY : DEFAULT_PROXY,
    obscuraPath: process.env.OBSCURA_PATH || '',
    mode: 'auto',
    timeoutMs: Number(process.env.READER_TIMEOUT_MS) || 20000,
    maxChars: 60000,
    json: false,
    preview: false,
  };
  for (const raw of argv) {
    if (raw === '--json') args.json = true;
    else if (raw === '--preview') args.preview = true;
    else if (raw.startsWith('--proxy=')) args.proxy = raw.slice('--proxy='.length);
    else if (raw.startsWith('--mode=')) args.mode = raw.slice('--mode='.length);
    else if (raw.startsWith('--obscura=')) args.obscuraPath = raw.slice('--obscura='.length);
    else if (raw.startsWith('--timeout=')) args.timeoutMs = Number(raw.slice('--timeout='.length)) || args.timeoutMs;
    else if (raw.startsWith('--max-chars=')) args.maxChars = Number(raw.slice('--max-chars='.length)) || args.maxChars;
    else if (raw === '--help' || raw === '-h') {
      console.log('用法: node scripts/live-reader.mjs [--mode=auto|direct-only|obscura-only] [--proxy=URL] [--obscura=PATH] [--timeout=MS] [--max-chars=N] [--preview] [--json]');
      process.exit(0);
    }
  }
  if (!['auto', 'direct-only', 'obscura-only'].includes(args.mode)) {
    console.error('非法 mode: ' + args.mode);
    process.exit(2);
  }
  return args;
}

/** @param {string} s @param {number} width */
function pad(s, width) {
  const str = String(s === undefined || s === null ? '' : s);
  const w = [...str].reduce((n, ch) => n + (ch.charCodeAt(0) > 0x2e80 ? 2 : 1), 0);
  return str + ' '.repeat(Math.max(0, width - w));
}

/** @param {number} ms */
function fmtMs(ms) {
  return ms >= 1000 ? (ms / 1000).toFixed(2) + 's' : Math.round(ms) + 'ms';
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const resolvedObscura = resolveObscuraPath(args.obscuraPath || undefined) || '';
  let version = null;
  if (resolvedObscura) {
    try { version = await obscuraVersion(resolvedObscura, { timeoutMs: 8000 }); } catch { version = null; }
  }

  if (!args.json) {
    console.log('== live-reader ==');
    console.log('node            : ' + process.version);
    console.log('mode            : ' + args.mode);
    console.log('proxy           : ' + (args.proxy || '(direct)'));
    console.log('obscura path    : ' + (resolvedObscura || '(not found)'));
    console.log('obscura version : ' + (version || 'n/a'));
    console.log('timeoutMs       : ' + args.timeoutMs);
    console.log('');
  }

  const rows = [];
  for (const testCase of CASES) {
    const startedAt = Date.now();
    /** @type {any} */
    const row = { ...testCase };
    try {
      const result = await runFetch(testCase.url, {
        proxy: args.proxy || '',
        mode: args.mode,
        timeoutMs: args.timeoutMs,
        maxChars: args.maxChars,
        obscura: {
          path: resolvedObscura,
          stealth: true,
          timeoutSeconds: Math.max(15, Math.ceil(args.timeoutMs / 1000) + 15),
        },
      });
      const direct = result.diagnostics.direct || {};
      row.ok = true;
      row.source = result.source;
      row.status = result.statusCode;
      row.contentType = result.contentType;
      row.quality = direct.quality === undefined || direct.quality === null ? '-' : direct.quality;
      row.challenge = direct.challenge === undefined ? '-' : direct.challenge;
      row.challengeReason = direct.challengeReason || '-';
      row.fallback = result.diagnostics.fallbackReason || '-';
      row.obscuraOk = result.diagnostics.obscura ? result.diagnostics.obscura.ok : '-';
      row.obscuraError = result.diagnostics.obscura && result.diagnostics.obscura.error
        ? String(result.diagnostics.obscura.error).slice(0, 60) : '-';
      row.title = (result.title || '').slice(0, 70);
      row.wordCount = result.meta.wordCount || 0;
      row.markdownLen = result.markdown.length;
      row.truncated = result.truncated;
      row.elapsedMs = result.elapsedMs || Date.now() - startedAt;
      row.preview = result.text.slice(0, 200).replace(/\s+/g, ' ');
      row.diagnostics = result.diagnostics;
    } catch (err) {
      row.ok = false;
      row.source = 'error';
      row.status = '-';
      row.quality = '-';
      row.challenge = '-';
      row.challengeReason = '-';
      row.fallback = '-';
      row.obscuraOk = '-';
      row.obscuraError = '-';
      row.title = '';
      row.wordCount = 0;
      row.markdownLen = 0;
      row.truncated = false;
      row.elapsedMs = Date.now() - startedAt;
      row.error = (err && err.code ? err.code + ': ' : '') + (err && err.message ? err.message : String(err));
      row.diagnostics = err && err.diagnostics ? err.diagnostics : null;
    }
    rows.push(row);

    if (!args.json) {
      console.log(
        '[' + pad(testCase.category, 10) + '] ' + pad(testCase.name, 24) +
        ' source=' + pad(row.source, 9) +
        ' status=' + pad(row.status, 4) +
        ' quality=' + pad(row.quality, 7) +
        ' words=' + pad(row.wordCount, 6) +
        ' fallback=' + pad(row.fallback, 13) +
        ' elapsed=' + fmtMs(row.elapsedMs),
      );
      if (row.error) console.log('    error: ' + row.error);
      if (row.title) console.log('    title: ' + row.title);
      if (args.preview && row.preview) console.log('    text : ' + row.preview);
    }
  }

  if (args.json) {
    console.log(JSON.stringify({ mode: args.mode, proxy: args.proxy || null, obscura: resolvedObscura || null, version, rows }, null, 2));
    return;
  }

  console.log('');
  console.log('== 汇总（' + args.mode + '） ==');
  const header = ['category', 'source', 'status', 'quality', 'words', 'challenge', 'fallback', 'obscura', 'elapsed', 'ok'];
  console.log(header.map((h) => pad(h, h === 'category' ? 10 : 10)).join(' '));
  for (const row of rows) {
    console.log([
      pad(row.category, 10),
      pad(row.source, 10),
      pad(row.status, 6),
      pad(row.quality, 7),
      pad(row.wordCount, 6),
      pad(row.challenge, 9),
      pad(row.fallback, 13),
      pad(row.obscuraError && row.obscuraError !== '-' ? row.obscuraError.slice(0, 12) : row.obscuraOk, 12),
      pad(fmtMs(row.elapsedMs), 8),
      pad(row.ok ? 'yes' : 'NO', 3),
    ].join(' '));
  }
  const failures = rows.filter((r) => !r.ok);
  console.log('');
  console.log('完成：' + (rows.length - failures.length) + '/' + rows.length + ' 成功');
  if (failures.length) {
    console.log('失败用例：' + failures.map((r) => r.name).join(', '));
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('live-reader 崩溃：' + (err && err.stack ? err.stack : String(err)));
  process.exit(1);
});
