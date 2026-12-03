/**
 * Reader 反爬/人机验证/同意墙识别模块（零依赖，纯 ESM）。
 *
 * 职责：根据 HTML 内容、HTTP 状态码与响应头判断当前页面是否是
 *  - Cloudflare 拦截/挑战页（cf-mitigated、cf-chl、challenge-platform、Just a moment 等）
 *  - reCAPTCHA / hCaptcha / Turnstile 等人机验证页
 *  - 403/429 限流或访问拒绝
 *  - 需要 JavaScript 才能渲染的提示页
 *  - Cookie/隐私同意墙
 *  - 极短的空壳页（SPA 挂载点）
 *
 * 只导出 detectChallengePage，无顶层副作用。
 */

import { decodeHtmlEntities } from './extract.js';

/** 触发“需要 JavaScript”提示的文案。 */
const JS_REQUIRED_RE = /(?:please\s+|you\s+(?:must|need\s+to)\s+)?(?:enable|turn\s+on|activate)\s+(?:your\s+)?(?:java\s*script|js)\b|(?:java\s*script|js)\s+(?:is\s+)?(?:required|disabled|not\s+enabled)|requires?\s+(?:java\s*script|js)\b|(?:java\s*script|js)\s+(?:is\s+)?(?:needed|necessary)/i;

/** 触发同意墙的文案。 */
const CONSENT_RE = /(?:we\s+value\s+your\s+privacy|before\s+you\s+continue|(?:we\s+use|this\s+(?:site|website)\s+uses)\s+cookies?|cookie\s+(?:consent|preferences|settings)|manage\s+(?:your\s+)?(?:cookie|privacy|consent)|accept\s+(?:all\s+)?(?:cookies|and\s+continue)|agree\s+to\s+(?:the\s+)?(?:use\s+of\s+)?cookies|gdpr\s+consent|your\s+privacy\s+choices)/i;

/** 人机验证文案/标记。 */
const CAPTCHA_MARKERS_RE = /g-recaptcha|grecaptcha|recaptcha\.net|google\.com\/recaptcha|hcaptcha\.com|h-captcha|cf-turnstile|challenges\.cloudflare\.com\/turnstile|arkoselabs|funcaptcha|geetest|yandexcaptcha|smartcaptcha/i;
const CAPTCHA_TEXT_RE = /(?:verify\s+(?:that\s+)?you\s+are\s+(?:a\s+)?human|i'?m\s+not\s+a\s+robot|are\s+you\s+(?:a\s+)?robot|complete\s+the\s+(?:security\s+)?(?:check|captcha)|unusual\s+traffic|checking\s+(?:your\s+)?browser|confirm\s+you\s+are\s+human|press\s+(?:&|and)\s+hold|slide\s+to\s+verify)/i;

/** Cloudflare 强标记。 */
const CLOUDFLARE_STRONG_RE = /cf-chl|cf_chl|__cf_chl|cf-browser-verification|cf-challenge|challenge-platform|_cf_chl_opt|see\s+you\s+in\s+a\s+few|checking\s+your\s+browser\s+before\s+accessing|attention\s+required/i;
const CLOUDFLARE_TITLE_PAGE_RE = /just\s+a\s+moment|attention\s+required|checking\s+your\s+browser/i;

/** 访问拒绝标题。 */
const ACCESS_DENIED_TITLE_RE = /access\s+denied|forbidden|\b403\b|request\s+blocked|not\s+acceptable/i;
const RATE_LIMIT_TEXT_RE = /too\s+many\s+requests|rate\s+limit|request\s+throttled|slow\s+down|try\s+again\s+later/i;

/**
 * 从 HTML 中粗取可见文本（去 script/style/noscript/注释/标签，解码实体并折叠空白）。
 * @param {string} html
 * @returns {string}
 */
function visibleText(html) {
  const source = typeof html === 'string' ? html : String(html || '');
  const withoutCode = source
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript\s*>/gi, ' ');
  const stripped = withoutCode.replace(/<[^>]*>/g, ' ');
  return decodeHtmlEntities(stripped).replace(/\s+/g, ' ').trim();
}

/** @param {string} html @returns {string} */
function extractTitle(html) {
  const m = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(html);
  if (!m) return '';
  return decodeHtmlEntities(m[1]).replace(/\s+/g, ' ').trim().slice(0, 300);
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

/**
 * 检测页面是否被反爬/人机验证/同意墙拦截。
 * @param {string} html 页面 HTML（也可以是 Markdown/纯文本，检测逻辑依然可用）
 * @param {{status?:number, headers?:Record<string,string>, url?:string}} [ctx]
 * @returns {{blocked:boolean, reason?: 'cloudflare'|'captcha'|'access-denied'|'js-required'|'consent'|'empty-shell'|'rate-limit'}}
 */
export function detectChallengePage(html, ctx = {}) {
  const source = typeof html === 'string' ? html : String(html || '');
  const status = Number(ctx.status) || 0;
  const headers = ctx.headers || {};
  const url = ctx.url || '';

  if (!source.trim()) {
    return { blocked: true, reason: status === 429 ? 'rate-limit' : 'empty-shell' };
  }

  const title = extractTitle(source);
  const text = visibleText(source);
  const textLen = text.length;
  const head = source.slice(0, 300_000);
  const titleLower = title.toLowerCase();
  const textLower = text.toLowerCase();
  const fingerprint = (titleLower + ' ' + textLower).slice(0, 4000);

  const cfMitigated = headerValue(headers, 'cf-mitigated').trim();
  if (cfMitigated) return { blocked: true, reason: 'cloudflare' };

  // 429 优先判定限流（Cloudflare 限流页也是 429）
  if (status === 429) return { blocked: true, reason: 'rate-limit' };

  // Cloudflare 强标记：正常 200 大页面上的 /cdn-cgi/challenge-platform/ 注入脚本不算拦截，
  // 只有在状态码异常或可见文本很少时才视为挑战页。
  if (CLOUDFLARE_STRONG_RE.test(source)) {
    if (status >= 400 || textLen < 1500) return { blocked: true, reason: 'cloudflare' };
  }
  if (CLOUDFLARE_TITLE_PAGE_RE.test(titleLower)) return { blocked: true, reason: 'cloudflare' };
  if (status >= 400 && headerValue(headers, 'server').toLowerCase().indexOf('cloudflare') !== -1) {
    return { blocked: true, reason: 'cloudflare' };
  }

  // 人机验证：正常长文页面里的评论表单也可能带 recaptcha，故要求页面短/状态异常/文案命中
  const captchaMarker = CAPTCHA_MARKERS_RE.test(head) || capsTurnstileInHead(head);
  if (
    (captchaMarker && (status >= 400 || textLen < 2500)) ||
    CAPTCHA_TEXT_RE.test(fingerprint) ||
    /captcha|robot|human\s+verification/i.test(titleLower)
  ) {
    return { blocked: true, reason: 'captcha' };
  }

  // 同意墙（Cookie/privacy）
  const consentMarker = CONSENT_RE.test(textLower) || /(?:id|class)\s*=\s*["'][^"']*(?:onetrust|cookie-consent|consent-banner|didomi|truste|gdpr-consent)/i.test(head);
  if (consentMarker && textLen < 3000) return { blocked: true, reason: 'consent' };
  if (/consent\.(?:google|youtube)\.com/i.test(url)) return { blocked: true, reason: 'consent' };

  // 需要 JavaScript
  const noscriptJs = /<noscript\b[^>]*>[\s\S]*?<\/noscript\s*>/i.test(source) &&
    JS_REQUIRED_RE.test(source);
  if (JS_REQUIRED_RE.test(fingerprint) && (textLen < 1200 || status >= 400)) {
    return { blocked: true, reason: 'js-required' };
  }
  if (noscriptJs && textLen < 1200) return { blocked: true, reason: 'js-required' };

  // 403/401/451：访问拒绝
  if (status === 401 || status === 403 || status === 451) {
    if (ACCESS_DENIED_TITLE_RE.test(titleLower) || RATE_LIMIT_TEXT_RE.test(fingerprint)) {
      return { blocked: true, reason: 'access-denied' };
    }
    return { blocked: true, reason: 'access-denied' };
  }
  if (title && ACCESS_DENIED_TITLE_RE.test(titleLower) && textLen < 2000) {
    return { blocked: true, reason: 'access-denied' };
  }
  if (status === 503 && RATE_LIMIT_TEXT_RE.test(fingerprint) && textLen < 2000) {
    return { blocked: true, reason: 'rate-limit' };
  }

  // 空壳页：文本极少且存在脚本 / SPA 挂载点（纯文本短页面不算空壳）
  if (textLen < 80) {
    const hasScript = /<script\b/i.test(head);
    const hasAppRoot = /(?:id|class)\s*=\s*["'][^"']*(?:^|[\s"'])(?:root|app|__next|__nuxt|svelte|ng-app|mount)(?:[\s"']|$)/i.test(head);
    if (hasScript || hasAppRoot) {
      return { blocked: true, reason: 'empty-shell' };
    }
  }

  return { blocked: false };
}

/**
 * 兼容旧版 Cloudflare Turnstile 的 class 标记（简单补充）。
 * @param {string} head
 * @returns {boolean}
 */
function capsTurnstileInHead(head) {
  return /class\s*=\s*["'][^"']*turnstile[^"']*["']/i.test(head);
}
