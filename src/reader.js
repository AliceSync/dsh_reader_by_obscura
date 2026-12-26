/**
 * Reader 抓取编排模块（零依赖，纯 ESM）。
 *
 * 职责：
 *  1. 直连抓取（dev/net 的 proxy-fetch.fetchText）；
 *  2. 非 HTML（text/json/xml 等）直接返回文本；
 *  3. HTML 先做反爬/人机验证检测，再做 Readability 风格正文提取；
 *  4. 挑战页 / 质量过低 / 正文过短时回退到 Obscura（优先 --dump markdown，失败再 --dump text）；
 *  5. maxChars 截断、diagnostics 记录、非 2xx 不抛异常、网络错误抛带 code 的 Error。
 *
 * 依赖 dev/net 的 src/proxy-fetch.js 与 src/obscura.js（契约见 CONTRACT.md 模块一/二）。
 * 为避免单元测试联网，net 依赖按需动态 import，并允许通过 options._deps 注入测试替身。
 * 顶层无副作用。
 */

import { withBrowserRoute } from './browser-route.js';
import { extractArticle, htmlToMarkdown, markdownToText, countWords } from './extract.js';
import { detectChallengePage } from './challenge.js';

/** 默认 User-Agent（桌面 Chrome）。 */
export const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/** 正文纯文本低于该字符数时触发 Obscura 兜底。 */
const MIN_CONTENT_CHARS = 200;
const DEFAULT_MAX_BYTES = 4_000_000;

/** 动态加载 dev/net 模块的缓存。 */
let netDepsPromise = null;

/**
 * @typedef {object} NetDeps
 * @property {Function} fetchText
 * @property {Function} [obscuraFetch]
 * @property {Function} [resolveObscuraPath]
 */

/**
 * 按候选顺序 import 模块：最终插件包会把 proxy-fetch.js / obscura.js 内嵌到同目录，
 * 而共享开发区的实现在 ../../net/src/ 下，两种布局都支持。
 * @param {URL[]} candidates
 * @returns {Promise<any>}
 */
async function importFirst(candidates) {
  let lastError = null;
  for (const url of candidates) {
    try {
      return await import(url.href);
    } catch (err) {
      lastError = err;
      const notFound = err && (err.code === 'ERR_MODULE_NOT_FOUND' || err.code === 'MODULE_NOT_FOUND');
      if (!notFound) throw err;
    }
  }
  throw lastError || new Error('module not found');
}

/**
 * 加载 net 依赖（proxy-fetch.js / obscura.js）。缓存在模块级，失败后允许重试。
 * @returns {Promise<NetDeps>}
 */
async function loadNetDeps() {
  if (!netDepsPromise) {
    netDepsPromise = (async () => {
      const [proxyFetch, obscura] = await Promise.all([
        importFirst([
          new URL('./proxy-fetch.js', import.meta.url),
          new URL('../../net/src/proxy-fetch.js', import.meta.url),
        ]),
        importFirst([
          new URL('./obscura.js', import.meta.url),
          new URL('../../net/src/obscura.js', import.meta.url),
        ]),
      ]);
      if (typeof proxyFetch.fetchText !== 'function') {
        throw new Error('proxy-fetch.js 未导出 fetchText');
      }
      return {
        fetchText: proxyFetch.fetchText,
        obscuraFetch: obscura.obscuraFetch,
        resolveObscuraPath: obscura.resolveObscuraPath,
      };
    })().catch((err) => {
      netDepsPromise = null;
      const wrapped = new Error(
        'reader 无法加载 net 模块（proxy-fetch.js / obscura.js）：' +
        (err && err.message ? err.message : String(err)),
      );
      wrapped.code = 'DEPENDENCY_MISSING';
      wrapped.cause = err;
      throw wrapped;
    });
  }
  return netDepsPromise;
}

/**
 * @typedef {object} ReaderOptions
 * @property {string|null} [proxy]                     HTTP 代理；空=直连
 * @property {'auto'|'direct-only'|'obscura-only'} [mode] 默认 auto
 * @property {{path?:string, stealth?:boolean, timeoutSeconds?:number, enabled?:boolean}} [obscura]
 * @property {number} [timeoutMs]                      直连超时，默认 15000
 * @property {number} [maxChars]                       输出截断长度，默认 200000
 * @property {string} [userAgent]
 * @property {number} [fallbackQuality]                默认 0.35
 * @property {boolean} [includeLinks]                  默认 true
 * @property {number} [maxBytes]                       直连读取上限，默认 4_000_000
 */

/** @param {ReaderOptions} [raw] */
function normalizeOptions(raw = {}) {
  const obscura = raw.obscura || {};
  const mode = raw.mode === 'direct-only' || raw.mode === 'obscura-only' ? raw.mode : 'auto';
  return {
    proxy: raw.proxy == null ? '' : String(raw.proxy),
    mode,
    obscura: {
      path: typeof obscura.path === 'string' ? obscura.path : '',
      stealth: obscura.stealth !== false,
      timeoutSeconds: Number.isFinite(obscura.timeoutSeconds) && obscura.timeoutSeconds > 0
        ? obscura.timeoutSeconds : 30,
      enabled: obscura.enabled !== false,
    },
    timeoutMs: Number.isFinite(raw.timeoutMs) && raw.timeoutMs > 0 ? raw.timeoutMs : 15000,
    maxChars: Number.isFinite(raw.maxChars) && raw.maxChars > 0 ? Math.floor(raw.maxChars) : 200000,
    userAgent: typeof raw.userAgent === 'string' && raw.userAgent ? raw.userAgent : DEFAULT_USER_AGENT,
    fallbackQuality: Number.isFinite(raw.fallbackQuality)
      ? Math.max(0, Math.min(1, raw.fallbackQuality)) : 0.35,
    includeLinks: raw.includeLinks !== false,
    maxBytes: Number.isFinite(raw.maxBytes) && raw.maxBytes > 0 ? raw.maxBytes : DEFAULT_MAX_BYTES,
    deps: raw._deps || null,
  };
}

/**
 * @param {string} url
 * @throws {Error} code=BAD_URL
 * @returns {string}
 */
function validateHttpUrl(url) {
  let parsed;
  try {
    parsed = new URL(String(url));
  } catch {
    const err = new Error('无效的 URL：' + String(url));
    err.code = 'BAD_URL';
    throw err;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    const err = new Error('仅支持 http/https URL，收到：' + parsed.protocol);
    err.code = 'BAD_URL';
    throw err;
  }
  return parsed.href;
}

/** @param {any} err @returns {boolean} */
function isAbortError(err) {
  return !!err && (err.code === 'ABORTED' || err.name === 'AbortError');
}

/** @param {AbortSignal|undefined} signal @param {string} [msg] */
function throwIfAborted(signal, msg = '操作已取消') {
  if (signal && signal.aborted) {
    const err = new Error(msg);
    err.code = 'ABORTED';
    throw err;
  }
}

/**
 * 包装网络错误：统一抛 code=FETCH_FAILED（保留底层 code 到 causeCode）。
 * @param {any} err
 * @param {object} [extra]
 * @returns {Error}
 */
function toFetchError(err, extra = {}) {
  if (isAbortError(err)) {
    const abortErr = new Error('抓取被取消');
    abortErr.code = 'ABORTED';
    abortErr.cause = err;
    return abortErr;
  }
  const message = '抓取失败：' + (err && err.message ? err.message : String(err));
  const wrapped = new Error(message);
  wrapped.code = 'FETCH_FAILED';
  wrapped.causeCode = err && err.code ? String(err.code) : null;
  wrapped.cause = err;
  Object.assign(wrapped, extra);
  return wrapped;
}

/**
 * @param {Record<string,string>|undefined} headers
 * @param {string} name
 * @returns {string}
 */
function headerValue(headers, name) {
  if (!headers || typeof headers !== 'object') return '';
  const target = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === target) {
      const value = headers[key];
      if (value === undefined || value === null) return '';
      return Array.isArray(value) ? value.join(', ') : String(value);
    }
  }
  return '';
}

/** @param {string} body @returns {boolean} */
function looksLikeHtml(body) {
  const head = String(body || '').slice(0, 2000);
  return /<!doctype\s+html|<html[\s>]|<head[\s>]|<body[\s>]/i.test(head);
}

/**
 * 按 maxChars 截断 markdown / text。
 * @param {{markdown:string, text:string, truncated?:boolean}} result
 * @param {number} maxChars
 */
function applyMaxChars(result, maxChars) {
  let truncated = !!result.truncated;
  if (typeof result.markdown === 'string' && result.markdown.length > maxChars) {
    result.markdown = result.markdown.slice(0, maxChars).replace(/\s+\S*$/, '') + '\n\n…[内容已截断]';
    truncated = true;
  }
  if (typeof result.text === 'string' && result.text.length > maxChars) {
    result.text = result.text.slice(0, maxChars).replace(/\s+\S*$/, '') + '\n\n…[内容已截断]';
    truncated = true;
  }
  result.truncated = truncated;
  return result;
}

/**
 * 从 Markdown 中提取标题：优先标题行；否则退回第一行文本（标记 fromHeading=false）。
 * @param {string} markdown
 * @returns {{title:string, fromHeading:boolean}}
 */
function titleFromMarkdown(markdown) {
  const lines = String(markdown || '').split('\n');
  for (const line of lines) {
    const m = /^#{1,6}\s+(.+?)\s*$/.exec(line);
    if (m && m[1]) return { title: m[1].replace(/[*_`[\]]/g, '').trim().slice(0, 300), fromHeading: true };
  }
  for (const line of lines) {
    const text = line.trim();
    if (text && !/^[|\-`>]/.test(text)) {
      return { title: text.replace(/[*_`[\]]/g, '').slice(0, 300), fromHeading: false };
    }
  }
  return { title: '', fromHeading: false };
}

/**
 * 去掉 markdown 中的链接语法（保留文字与图片）。
 * @param {string} md
 * @returns {string}
 */
function stripMarkdownLinks(md) {
  return String(md || '')
    .replace(/!\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, '![$1]()')
    .replace(/\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, '$1');
}

const OBSCURA_CHALLENGE_RE = /just\s+a\s+moment|attention\s+required|checking\s+your\s+browser|verify\s+you\s+are\s+human|enable\s+(?:javascript|js)|captcha|access\s+denied/i;

/** 部分站点 Obscura 的 markdown/text dump 仍会给出 HTML 片段，这里统一清洗为 markdown。 */
const HTML_FRAGMENT_RE = /<\/?(?:p|div|h[1-6]|ul|ol|li|br|a|span|strong|em|table|thead|tbody|tr|td|th|pre|code|blockquote|img)\b[^>]*>/i;

/**
 * @param {string} output
 * @returns {{markdown:string, text:string}}
 */
function normalizeObscuraOutput(output) {
  const raw = String(output || '').replace(/\r\n?/g, '\n').trim();
  if (!HTML_FRAGMENT_RE.test(raw)) {
    return { markdown: raw, text: markdownToText(raw) };
  }
  const markdown = htmlToMarkdown(raw);
  return { markdown, text: markdownToText(markdown) };
}

/**
 * 解析直连结果（非 HTML 直接返回文本；HTML 做挑战检测 + 正文提取）。
 * @param {any} fetched fetchText 返回值
 * @param {ReturnType<typeof normalizeOptions>} opts
 * @param {object} diagnostics 会被就地更新
 * @returns {object} 中间结果
 */
function processDirect(fetched, opts, diagnostics) {
  const statusCode = Number(fetched && fetched.status) || 0;
  const finalUrl = (fetched && fetched.url) || '';
  const contentType = headerValue(fetched && fetched.headers, 'content-type');
  const body = typeof (fetched && fetched.body) === 'string' ? fetched.body : '';
  const elapsedMs = Number(fetched && fetched.elapsedMs) || 0;
  const isHtml = /text\/html|application\/xhtml\+xml/i.test(contentType) ||
    (!contentType && looksLikeHtml(body));

  if (!isHtml) {
    if (diagnostics.direct) {
      diagnostics.direct.ok = true;
      diagnostics.direct.status = statusCode;
      diagnostics.direct.challenge = false;
      diagnostics.direct.quality = null;
      diagnostics.direct.elapsedMs = elapsedMs;
      diagnostics.direct.contentType = contentType || '';
    }
    return {
      source: 'direct',
      isHtml: false,
      url: finalUrl,
      statusCode,
      contentType,
      title: '',
      markdown: body,
      text: body,
      truncated: !!(fetched && fetched.truncated),
      quality: null,
      meta: {},
    };
  }

  const challenge = detectChallengePage(body, {
    status: statusCode,
    headers: fetched.headers,
    url: finalUrl,
  });

  let extraction = null;
  let extractionError = null;
  try {
    extraction = extractArticle(body, { url: finalUrl, includeLinks: opts.includeLinks });
  } catch (err) {
    extractionError = err;
  }

  if (diagnostics.direct) {
    diagnostics.direct.ok = true;
    diagnostics.direct.status = statusCode;
    diagnostics.direct.challenge = !!challenge.blocked;
    diagnostics.direct.challengeReason = challenge.reason || null;
    diagnostics.direct.quality = extraction ? extraction.quality : 0;
    diagnostics.direct.elapsedMs = elapsedMs;
    diagnostics.direct.contentType = contentType || '';
    if (extractionError) diagnostics.direct.error = 'EXTRACT_FAILED';
    if (fetched && fetched.truncated) diagnostics.direct.truncated = true;
  }

  if (!extraction) {
    return {
      source: 'direct',
      isHtml: true,
      url: finalUrl,
      statusCode,
      contentType,
      title: '',
      markdown: '',
      text: '',
      truncated: false,
      quality: 0,
      challenge,
      extractionError,
      meta: {},
    };
  }

  const meta = {};
  if (extraction.byline) meta.byline = extraction.byline;
  if (extraction.siteName) meta.siteName = extraction.siteName;
  if (extraction.publishedAt) meta.publishedAt = extraction.publishedAt;
  if (extraction.lang) meta.lang = extraction.lang;
  meta.wordCount = extraction.wordCount;

  return {
    source: 'direct',
    isHtml: true,
    url: finalUrl,
    statusCode,
    contentType,
    title: extraction.title || '',
    markdown: extraction.markdown,
    text: extraction.text,
    truncated: !!(fetched && fetched.truncated),
    quality: extraction.quality,
    challenge,
    meta,
    contentHtml: extraction.contentHtml,
  };
}

/**
 * 用 Obscura 兜底抓取（markdown 优先，失败再 text）。
 * @param {string} url
 * @param {ReturnType<typeof normalizeOptions>} opts
 * @param {NetDeps} deps
 * @param {object} diagnostics
 * @param {AbortSignal|undefined} signal
 * @returns {Promise<object|null>} 成功返回中间结果，失败返回 null
 */
async function tryObscura(url, opts, deps, diagnostics, signal) {
  const startedAt = Date.now();
  const obscuraDiag = { ok: false, used: false, error: null, elapsedMs: 0 };
  diagnostics.obscura = obscuraDiag;

  if (typeof deps.obscuraFetch !== 'function') {
    obscuraDiag.error = 'OBSCURA_NOT_AVAILABLE';
    return null;
  }
  let resolvedPath = opts.obscura.path || '';
  if (typeof deps.resolveObscuraPath === 'function') {
    try {
      resolvedPath = deps.resolveObscuraPath(opts.obscura.path || undefined) || '';
    } catch {
      resolvedPath = '';
    }
  }
  if (!resolvedPath) {
    obscuraDiag.error = 'OBSCURA_NOT_FOUND';
    return null;
  }

  const baseOptions = {
    path: resolvedPath,
    stealth: opts.obscura.stealth,
    timeoutSeconds: opts.obscura.timeoutSeconds,
    maxBytes: opts.maxBytes,
    signal,
  };

  return withBrowserRoute(url, opts.proxy, (transport) =>
    readBrowserOutput(url, opts, deps, obscuraDiag, startedAt, { ...baseOptions, ...transport }));
}

async function readBrowserOutput(url, opts, deps, obscuraDiag, startedAt, baseOptions) {
  let lastError = null;
  let markdownResult = null;
  // 1) markdown 优先
  try {
    markdownResult = await deps.obscuraFetch(url, { ...baseOptions, dump: 'markdown' });
  } catch (err) {
    lastError = err;
    markdownResult = { ok: false, output: '', stderr: err && err.message ? err.message : String(err), code: null };
  }

  const consider = (result) => {
    if (!result || !result.ok) return null;
    const output = typeof result.output === 'string' ? result.output : '';
    if (!output.trim()) return null;
    if (output.length < MIN_CONTENT_CHARS && OBSCURA_CHALLENGE_RE.test(output)) return null;
    return output;
  };

  let markdown = consider(markdownResult);

  // 2) markdown 失败/空 → text
  if (!markdown) {
    let textResult = null;
    try {
      textResult = await deps.obscuraFetch(url, { ...baseOptions, dump: 'text' });
    } catch (err) {
      lastError = err;
      textResult = { ok: false, output: '', stderr: err && err.message ? err.message : String(err), code: null };
    }
    const textOutput = consider(textResult);
    if (textOutput) {
      const normalized = normalizeObscuraOutput(textOutput);
      const body = normalized.markdown;
      const plain = normalized.text || markdownToText(body);
      const mdTitle = titleFromMarkdown(body);
      obscuraDiag.ok = true;
      obscuraDiag.used = true;
      obscuraDiag.dump = 'text';
      obscuraDiag.elapsedMs = Date.now() - startedAt;
      return {
        source: 'obscura',
        url,
        statusCode: 0,
        contentType: 'text/plain',
        title: mdTitle.title,
        titleFromHeading: mdTitle.fromHeading,
        markdown: body,
        text: plain,
        truncated: !!(textResult && textResult.truncated),
        quality: null,
        meta: { wordCount: countWords(plain) },
      };
    }
    const errorText = (markdownResult && (markdownResult.stderr || markdownResult.code)) ||
      (lastError && lastError.message) || 'OBSCURA_FAILED';
    obscuraDiag.error = String(errorText).slice(0, 300) || 'OBSCURA_FAILED';
    obscuraDiag.elapsedMs = Date.now() - startedAt;
    return null;
  }

  let normalized = normalizeObscuraOutput(markdown);
  let body = normalized.markdown;
  if (opts.includeLinks === false) body = stripMarkdownLinks(body);
  const text = normalized.text || markdownToText(body);
  if (!text || text.length < 20) {
    obscuraDiag.error = 'OBSCURA_EMPTY';
    obscuraDiag.elapsedMs = Date.now() - startedAt;
    return null;
  }
  const mdTitle = titleFromMarkdown(body);
  obscuraDiag.ok = true;
  obscuraDiag.used = true;
  obscuraDiag.dump = 'markdown';
  obscuraDiag.elapsedMs = Date.now() - startedAt;
  return {
    source: 'obscura',
    url,
    statusCode: 0,
    contentType: 'text/markdown',
    title: mdTitle.title,
    titleFromHeading: mdTitle.fromHeading,
    markdown: body,
    text,
    truncated: !!(markdownResult && markdownResult.truncated),
    quality: null,
    meta: { wordCount: countWords(text) },
  };
}

/**
 * @typedef {object} FetchResult
 * @property {string} url
 * @property {number} statusCode
 * @property {string} contentType
 * @property {'direct'|'obscura'} source
 * @property {string} [title]
 * @property {string} markdown
 * @property {string} text
 * @property {boolean} truncated
 * @property {number} elapsedMs
 * @property {object} diagnostics
 * @property {{byline?:string, siteName?:string, publishedAt?:string, lang?:string, wordCount?:number}} meta
 */

/**
 * 抓取网页并提取正文。
 * @param {string} url
 * @param {ReaderOptions} [options]
 * @param {AbortSignal} [signal]
 * @returns {Promise<FetchResult>}
 */
export async function runFetch(url, options = {}, signal) {
  const startedAt = Date.now();
  const opts = normalizeOptions(options);
  const targetUrl = validateHttpUrl(url);
  throwIfAborted(signal);

  const deps = opts.deps || await loadNetDeps();
  if (typeof deps.fetchText !== 'function') {
    const err = new Error('reader 依赖缺少 fetchText');
    err.code = 'DEPENDENCY_MISSING';
    throw err;
  }

  /** @type {any} */
  const diagnostics = {};
  let directResult = null;
  let directFailed = false;
  let directError = null;

  if (opts.mode !== 'obscura-only') {
    diagnostics.direct = {
      ok: false,
      status: 0,
      challenge: false,
      quality: null,
      elapsedMs: 0,
    };
    try {
      const fetched = await deps.fetchText(targetUrl, {
        proxy: opts.proxy,
        timeoutMs: opts.timeoutMs,
        signal,
        userAgent: opts.userAgent,
        maxBytes: opts.maxBytes,
      });
      directResult = processDirect(fetched, opts, diagnostics);
    } catch (err) {
      if (isAbortError(err)) throw toFetchError(err);
      directFailed = true;
      directError = err;
      diagnostics.direct = {
        ok: false,
        status: (err && err.status) || 0,
        challenge: false,
        quality: 0,
        error: err && err.code ? String(err.code) : 'FETCH_FAILED',
        elapsedMs: Date.now() - startedAt,
      };
    }
  }
  throwIfAborted(signal);

  /** 判断直连结果是否需要 Obscura 兜底；返回原因字符串或 null。 */
  const getFallbackReason = () => {
    if (opts.mode === 'direct-only') return null;
    if (opts.mode === 'obscura-only') return 'obscura-only';
    if (!directResult) return 'direct-failed';
    if (directResult.isHtml === false) return null;
    if (directResult.challenge && directResult.challenge.blocked) return 'challenge';
    if (directResult.quality !== null && directResult.quality !== undefined &&
      directResult.quality < opts.fallbackQuality) return 'low-quality';
    if ((directResult.text || '').length < MIN_CONTENT_CHARS) return 'short-content';
    return null;
  };

  let obscuraResult = null;
  const fallbackReason = getFallbackReason();
  if (fallbackReason) {
    diagnostics.fallbackReason = fallbackReason;
    if (!opts.obscura.enabled) {
      diagnostics.obscura = {
        ok: false,
        used: false,
        error: 'OBSCURA_DISABLED',
        elapsedMs: 0,
      };
    } else {
      obscuraResult = await tryObscura(targetUrl, opts, deps, diagnostics, signal);
    }
    throwIfAborted(signal);
  }

  let chosen = obscuraResult || directResult;

  if (!chosen) {
    if (directFailed) {
      throw toFetchError(directError, {
        diagnostics,
        obscuraError: diagnostics.obscura ? diagnostics.obscura.error : null,
      });
    }
    // obscura-only 失败
    const obscuraError = diagnostics.obscura ? diagnostics.obscura.error : 'OBSCURA_FAILED';
    throw toFetchError(new Error('Obscura 抓取失败：' + obscuraError), {
      diagnostics,
      obscuraError,
    });
  }

  // 直连失败但 Obscura 成功：source=obscura 且 diagnostics.direct 记录失败原因
  const result = {
    url: chosen.url || targetUrl,
    statusCode: chosen.statusCode || (chosen.source === 'obscura' && directResult ? directResult.statusCode : 0),
    contentType: chosen.contentType || '',
    source: chosen.source,
    markdown: typeof chosen.markdown === 'string' ? chosen.markdown : '',
    text: typeof chosen.text === 'string' ? chosen.text : '',
    truncated: !!chosen.truncated,
    elapsedMs: Date.now() - startedAt,
    diagnostics,
    meta: chosen.meta || {},
  };
  if (chosen.title) result.title = chosen.title;

  if (chosen.source === 'obscura' && directResult) {
    // 直连结果作为元数据补充（title/byline/siteName/publishedAt/lang 等）
    const directChallenge = !!(directResult.challenge && directResult.challenge.blocked);
    if ((!result.title || !chosen.titleFromHeading) && !directChallenge && directResult.title) {
      result.title = directResult.title;
    }
    for (const key of ['byline', 'siteName', 'publishedAt', 'lang']) {
      if (!result.meta[key] && directResult.meta && directResult.meta[key]) {
        result.meta[key] = directResult.meta[key];
      }
    }
    if (!result.meta.wordCount) result.meta.wordCount = countWords(result.text);
  }
  if (!result.meta.wordCount) result.meta.wordCount = countWords(result.text);

  applyMaxChars(result, opts.maxChars);
  return result;
}
