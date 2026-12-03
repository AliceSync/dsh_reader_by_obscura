import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { detectChallengePage } from '../src/challenge.js';

/** @param {string} name */
function fixture(name) {
  return readFile(new URL('../fixtures/' + name, import.meta.url), 'utf8');
}

test('detectChallengePage: 正常文章页不误报', async () => {
  for (const [name, url] of [
    ['wikipedia-readability.html', 'https://en.wikipedia.org/wiki/Readability'],
    ['bbc-article.html', 'https://www.bbc.com/news/articles/cj5y12ge4rd3o'],
    ['react-learn.html', 'https://react.dev/learn'],
  ]) {
    const result = detectChallengePage(await fixture(name), { status: 200, url });
    assert.equal(result.blocked, false, `${name} 被误判为 ${result.reason}`);
  }
});

test('detectChallengePage: 真实 403 拦截页（g2/glassdoor）', async () => {
  for (const name of ['g2-403.html', 'glassdoor-403.html']) {
    const result = detectChallengePage(await fixture(name), { status: 403 });
    assert.equal(result.blocked, true, `${name} 未识别为拦截页`);
    assert.ok(
      ['cloudflare', 'captcha', 'access-denied', 'js-required', 'empty-shell', 'rate-limit'].includes(result.reason),
      `未知 reason: ${result.reason}`,
    );
  }
});

test('detectChallengePage: 真实 SPA 空壳页', async () => {
  const result = detectChallengePage(await fixture('telegram-shell.html'), { status: 200 });
  assert.deepEqual(result, { blocked: true, reason: 'empty-shell' });
});

test('detectChallengePage: Cloudflare Just a moment', () => {
  const html =
    '<html><head><title>Just a moment...</title></head><body>' +
    '<div id="cf-chl-widget">Checking your browser before accessing</div></body></html>';
  assert.deepEqual(detectChallengePage(html, { status: 403 }), { blocked: true, reason: 'cloudflare' });
  // cf-mitigated 响应头直接判定
  assert.deepEqual(
    detectChallengePage('<html><body>whatever normal content here</body></html>', {
      status: 403,
      headers: { 'cf-mitigated': 'challenge' },
    }),
    { blocked: true, reason: 'cloudflare' },
  );
  // server: cloudflare + 4xx
  assert.deepEqual(
    detectChallengePage('<html><body>blocked by edge</body></html>', {
      status: 403,
      headers: { server: 'cloudflare' },
    }),
    { blocked: true, reason: 'cloudflare' },
  );
});

test('detectChallengePage: reCAPTCHA / hCaptcha / Turnstile', () => {
  const captcha =
    '<html><head><title>Security check</title></head><body>' +
    '<div class="g-recaptcha" data-sitekey="x"></div><p>Verify you are human</p></body></html>';
  assert.deepEqual(detectChallengePage(captcha, { status: 200 }), { blocked: true, reason: 'captcha' });

  const hcaptcha =
    '<html><body><div class="h-captcha"></div><p>Please complete the security check</p></body></html>';
  assert.equal(detectChallengePage(hcaptcha, { status: 200 }).reason, 'captcha');

  const turnstile =
    '<html><head><title>Just a moment</title></head><body>' +
    '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script></body></html>';
  assert.equal(detectChallengePage(turnstile, { status: 200 }).blocked, true);
});

test('detectChallengePage: 403/429 状态码', () => {
  assert.deepEqual(
    detectChallengePage('<html><body>no access</body></html>', { status: 403 }),
    { blocked: true, reason: 'access-denied' },
  );
  assert.deepEqual(
    detectChallengePage('<html><body>no access</body></html>', { status: 401 }),
    { blocked: true, reason: 'access-denied' },
  );
  assert.deepEqual(
    detectChallengePage('<html><body>Too many requests</body></html>', { status: 429 }),
    { blocked: true, reason: 'rate-limit' },
  );
  assert.equal(
    detectChallengePage('<html><head><title>Access Denied</title></head><body>blocked</body></html>', { status: 200 }).reason,
    'access-denied',
  );
});

test('detectChallengePage: 需要 JavaScript 的提示页', () => {
  const html =
    '<html><head><title>Loading</title></head><body><p>Please enable JS and disable any ad blocker</p>' +
    '<script src="/app.js"></script></body></html>';
  assert.deepEqual(detectChallengePage(html, { status: 200 }), { blocked: true, reason: 'js-required' });

  const noscript =
    '<html><head><title>App</title></head><body><noscript>You need to enable JavaScript to run this app.</noscript></body></html>';
  assert.equal(detectChallengePage(noscript, { status: 200 }).reason, 'js-required');
});

test('detectChallengePage: Cookie/隐私同意墙', () => {
  const consent =
    '<html><body><div id="onetrust-banner"><p>We value your privacy. Before you continue, ' +
    'please accept all cookies.</p></div></body></html>';
  assert.deepEqual(detectChallengePage(consent, { status: 200 }), { blocked: true, reason: 'consent' });

  const googleConsent = '<html><body><p>Before you continue to Google</p></body></html>';
  assert.equal(
    detectChallengePage(googleConsent, { status: 200, url: 'https://consent.google.com/ml?continue=x' }).reason,
    'consent',
  );
});

test('detectChallengePage: 极短空壳页', () => {
  assert.deepEqual(
    detectChallengePage('<html><head><title>App</title></head><body><div id="root"></div><script src="/x.js"></script></body></html>', { status: 200 }),
    { blocked: true, reason: 'empty-shell' },
  );
  assert.deepEqual(detectChallengePage('', { status: 200 }), { blocked: true, reason: 'empty-shell' });
});

test('detectChallengePage: 长文页面中带 recaptcha 表单不误报', () => {
  const normal =
    '<html><head><title>A long article</title></head><body><article><h1>A long article</h1><p>' +
    'This is a long normal article with plenty of text. '.repeat(100) +
    '</p></article><form><div class="g-recaptcha"></div></form></body></html>';
  assert.deepEqual(detectChallengePage(normal, { status: 200 }), { blocked: false });
});

test('detectChallengePage: 大页面上的 Cloudflare 脚本注入不误报', () => {
  const normal =
    '<html><head><title>Normal page</title></head><body><article><p>' +
    'Real readable content sentence with enough words. '.repeat(80) +
    '</p></article><script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script></body></html>';
  assert.deepEqual(detectChallengePage(normal, { status: 200 }), { blocked: false });
});
