import test from 'node:test';
import assert from 'node:assert/strict';
import { runFetch } from '../src/reader.js';

/** 生成一篇质量足够高的假文章 HTML。 */
function goodArticleHtml(title = 'Good Article') {
  const paragraph =
    'This is a realistic article paragraph with enough words to pass the minimum content ' +
    'threshold and keep the readability quality high for the direct fetch path. ';
  return (
    '<!doctype html><html lang="zh"><head><title>' + title + ' | Test Site</title>' +
    '<meta property="og:site_name" content="Test Site"><meta name="author" content="Alice Writer">' +
    '<meta property="article:published_time" content="2024-05-06T07:08:09Z"></head>' +
    '<body><article><h1>' + title + '</h1>' +
    [0, 1, 2, 3, 4].map((i) => '<p>' + paragraph.repeat(3) + 'Paragraph ' + i + '.</p>').join('') +
    '</article></body></html>'
  );
}

const CHALLENGE_HTML =
  '<html><head><title>Just a moment...</title></head><body>' +
  '<div id="cf-chl">Checking your browser before accessing</div></body></html>';

const OBSCURA_MARKDOWN =
  '# Real Obscura Article\n\n' + 'Obscura fetched body content sentence. '.repeat(60) + '\n';

/**
 * 构造注入用的假 deps，并记录调用。
 * @param {{direct?: any, obscura?: any, path?: string|null, calls?: any[]}} config
 */
function makeDeps(config = {}) {
  const calls = config.calls || [];
  const deps = {
    calls,
    fetchText: async (url, options) => {
      calls.push({ kind: 'direct', url, options });
      if (config.direct instanceof Error) throw config.direct;
      const cfg = config.direct || {};
      return {
        status: 200,
        url,
        headers: { 'content-type': 'text/html; charset=utf-8' },
        body: goodArticleHtml(),
        bytes: 100,
        truncated: false,
        elapsedMs: 3,
        ...cfg,
      };
    },
    obscuraFetch: async (url, options) => {
      calls.push({ kind: 'obscura', url, options });
      const value = config.obscura;
      if (typeof value === 'function') return value(url, options);
      if (value instanceof Error) throw value;
      const cfg = value || {};
      return {
        ok: true,
        code: 0,
        output: options.dump === 'markdown' ? OBSCURA_MARKDOWN : 'Plain text from obscura dump. '.repeat(40),
        stderr: '',
        elapsedMs: 5,
        timedOut: false,
        truncated: false,
        aborted: false,
        ...cfg,
      };
    },
    resolveObscuraPath: () => config.path === undefined ? '/fake/bin/obscura' : config.path,
  };
  return deps;
}

test('runFetch: 直连高质量 HTML 不触发 Obscura', async () => {
  const deps = makeDeps();
  const result = await runFetch('https://example.com/article', { _deps: deps });

  assert.equal(result.source, 'direct');
  assert.equal(result.statusCode, 200);
  assert.match(result.contentType, /text\/html/);
  assert.equal(result.title, 'Good Article');
  assert.ok(result.markdown.length > 500);
  assert.ok(result.text.length > 500);
  assert.equal(result.truncated, false);
  assert.ok(result.meta.wordCount > 100);
  assert.equal(result.meta.siteName, 'Test Site');
  assert.equal(result.meta.lang, 'zh');
  assert.equal(result.diagnostics.direct.ok, true);
  assert.equal(result.diagnostics.direct.challenge, false);
  assert.ok(result.diagnostics.direct.quality > 0.5);
  assert.equal(result.diagnostics.obscura, undefined);
  assert.ok(!deps.calls.some((c) => c.kind === 'obscura'));
});

test('runFetch: 非 HTML（JSON）直接返回文本，不提取也不兜底', async () => {
  const deps = makeDeps({
    direct: {
      status: 200,
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: '{"hello":"world"}',
    },
  });
  const result = await runFetch('https://api.example.com/data', { _deps: deps });
  assert.equal(result.source, 'direct');
  assert.equal(result.markdown, '{"hello":"world"}');
  assert.equal(result.text, '{"hello":"world"}');
  assert.match(result.contentType, /application\/json/);
  assert.equal(result.diagnostics.direct.quality, null);
  assert.ok(!deps.calls.some((c) => c.kind === 'obscura'));
});

test('runFetch: 挑战页触发 Obscura markdown 兜底', async () => {
  const deps = makeDeps({
    direct: { status: 403, body: CHALLENGE_HTML },
  });
  const result = await runFetch('https://protected.example.com/', { _deps: deps });

  assert.equal(result.source, 'obscura');
  assert.equal(result.diagnostics.direct.challenge, true);
  assert.equal(result.diagnostics.direct.status, 403);
  assert.equal(result.diagnostics.fallbackReason, 'challenge');
  assert.equal(result.diagnostics.obscura.ok, true);
  assert.equal(result.diagnostics.obscura.used, true);
  assert.equal(result.diagnostics.obscura.dump, 'markdown');
  assert.equal(result.title, 'Real Obscura Article');
  assert.ok(result.markdown.includes('Real Obscura Article'));
  assert.ok(!result.markdown.includes('Just a moment'));
  const obscuraCall = deps.calls.find((c) => c.kind === 'obscura');
  assert.equal(obscuraCall.options.dump, 'markdown');
  assert.equal(obscuraCall.options.stealth, true);
});

test('runFetch: 正文 <200 字触发 Obscura 兜底', async () => {
  const deps = makeDeps({
    direct: {
      status: 200,
      body: '<html><head><title>Short</title></head><body><p>Too short.</p></body></html>',
    },
  });
  const result = await runFetch('https://example.com/short', { _deps: deps });
  assert.equal(result.source, 'obscura');
  assert.equal(result.diagnostics.fallbackReason, 'short-content');
});

test('runFetch: quality < fallbackQuality 触发兜底', async () => {
  const html =
    '<html><head><title>Link farm</title></head><body><div>' +
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => '<a href="/l' + i + '">link ' + i + '</a>').join(' ') +
    '</div></body></html>';
  const deps = makeDeps({ direct: { status: 200, body: html } });
  const result = await runFetch('https://example.com/links', {
    _deps: deps,
    fallbackQuality: 0.9,
  });
  assert.equal(result.source, 'obscura');
  assert.equal(result.diagnostics.fallbackReason, 'low-quality');
});

test('runFetch: Obscura markdown 失败时回退 text dump', async () => {
  const deps = makeDeps({
    direct: { status: 403, body: CHALLENGE_HTML },
    obscura: (url, options) => {
      if (options.dump === 'markdown') {
        return { ok: false, code: 1, output: '', stderr: 'markdown dump failed', elapsedMs: 1, timedOut: false, truncated: false, aborted: false };
      }
      return {
        ok: true,
        code: 0,
        output: 'Plain text fallback content. '.repeat(40),
        stderr: '',
        elapsedMs: 2,
        timedOut: false,
        truncated: false,
        aborted: false,
      };
    },
  });
  const result = await runFetch('https://protected.example.com/', { _deps: deps });
  assert.equal(result.source, 'obscura');
  assert.equal(result.diagnostics.obscura.dump, 'text');
  assert.ok(result.markdown.includes('Plain text fallback content.'));
  assert.match(result.contentType, /text\/plain/);
  const obscuraCalls = deps.calls.filter((c) => c.kind === 'obscura');
  assert.deepEqual(obscuraCalls.map((c) => c.options.dump), ['markdown', 'text']);
});

test('runFetch: Obscura 也失败时返回直连结果并记录 diagnostics', async () => {
  const deps = makeDeps({
    direct: { status: 403, body: CHALLENGE_HTML },
    obscura: (url, options) => ({
      ok: false,
      code: 1,
      output: '',
      stderr: 'boom',
      elapsedMs: 1,
      timedOut: false,
      truncated: false,
      aborted: false,
    }),
  });
  const result = await runFetch('https://protected.example.com/', { _deps: deps });
  assert.equal(result.source, 'direct');
  assert.equal(result.statusCode, 403);
  assert.equal(result.diagnostics.obscura.ok, false);
  assert.equal(result.diagnostics.obscura.used, false);
  assert.ok(result.diagnostics.obscura.error);
});

test('runFetch: 直连网络错误后 Obscura 成功兜底', async () => {
  const timeout = new Error('socket timed out');
  timeout.code = 'TIMEOUT';
  const deps = makeDeps({ direct: timeout });
  const result = await runFetch('https://slow.example.com/', { _deps: deps });
  assert.equal(result.source, 'obscura');
  assert.equal(result.diagnostics.direct.ok, false);
  assert.equal(result.diagnostics.direct.error, 'TIMEOUT');
  assert.equal(result.diagnostics.fallbackReason, 'direct-failed');
});

test('runFetch: 直连网络错误且 Obscura 不可用 → 抛 FETCH_FAILED', async () => {
  const timeout = new Error('socket timed out');
  timeout.code = 'TIMEOUT';
  const deps = makeDeps({ direct: timeout, obscura: { ok: false, output: '', stderr: 'nope', code: 1 } });
  await assert.rejects(
    () => runFetch('https://slow.example.com/', { _deps: deps }),
    (err) => {
      assert.equal(err.code, 'FETCH_FAILED');
      assert.equal(err.causeCode, 'TIMEOUT');
      assert.ok(err.diagnostics);
      assert.equal(err.diagnostics.direct.ok, false);
      return true;
    },
  );
});

test('runFetch: mode=direct-only 不调用 Obscura，挑战页照实返回', async () => {
  const deps = makeDeps({ direct: { status: 403, body: CHALLENGE_HTML } });
  const result = await runFetch('https://protected.example.com/', { _deps: deps, mode: 'direct-only' });
  assert.equal(result.source, 'direct');
  assert.equal(result.statusCode, 403);
  assert.equal(result.diagnostics.direct.challenge, true);
  assert.ok(!deps.calls.some((c) => c.kind === 'obscura'));
});

test('runFetch: mode=obscura-only 跳过直连', async () => {
  const deps = makeDeps();
  const result = await runFetch('https://example.com/article', { _deps: deps, mode: 'obscura-only' });
  assert.equal(result.source, 'obscura');
  assert.equal(result.statusCode, 0);
  assert.ok(!deps.calls.some((c) => c.kind === 'direct'));
  assert.ok(result.markdown.includes('Real Obscura Article'));
});

test('runFetch: obscura.enabled=false 时挑战页返回直连并记录 OBSCURA_DISABLED', async () => {
  const deps = makeDeps({ direct: { status: 403, body: CHALLENGE_HTML } });
  const result = await runFetch('https://protected.example.com/', {
    _deps: deps,
    obscura: { enabled: false },
  });
  assert.equal(result.source, 'direct');
  assert.equal(result.diagnostics.obscura.error, 'OBSCURA_DISABLED');
  assert.ok(!deps.calls.some((c) => c.kind === 'obscura'));
});

test('runFetch: Obscura 二进制不存在时记录 OBSCURA_NOT_FOUND', async () => {
  const deps = makeDeps({ direct: { status: 403, body: CHALLENGE_HTML }, path: null });
  const result = await runFetch('https://protected.example.com/', { _deps: deps });
  assert.equal(result.source, 'direct');
  assert.equal(result.diagnostics.obscura.error, 'OBSCURA_NOT_FOUND');
});

test('runFetch: maxChars 截断 markdown 与 text 并置 truncated', async () => {
  const deps = makeDeps();
  const result = await runFetch('https://example.com/article', { _deps: deps, maxChars: 120 });
  assert.equal(result.truncated, true);
  assert.ok(result.markdown.length < 400);
  assert.ok(result.markdown.includes('内容已截断'));
  assert.ok(result.text.length < 400);
  assert.ok(result.text.includes('内容已截断'));
});

test('runFetch: 非 2xx（404）带正文不抛异常，照实返回 statusCode', async () => {
  const deps = makeDeps({ direct: { status: 404 } });
  const result = await runFetch('https://example.com/missing', { _deps: deps });
  assert.equal(result.source, 'direct');
  assert.equal(result.statusCode, 404);
  assert.ok(result.text.length > 200);
  // 质量足够高，不应触发兜底
  assert.equal(result.diagnostics.obscura, undefined);
});

test('runFetch: 非法 URL 抛 BAD_URL', async () => {
  const deps = makeDeps();
  await assert.rejects(() => runFetch('not a url', { _deps: deps }), (err) => err.code === 'BAD_URL');
  await assert.rejects(() => runFetch('ftp://example.com/x', { _deps: deps }), (err) => err.code === 'BAD_URL');
});

test('runFetch: 已 abort 的 signal 抛 ABORTED', async () => {
  const deps = makeDeps();
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    () => runFetch('https://example.com/', { _deps: deps }, controller.signal),
    (err) => err.code === 'ABORTED',
  );
});

test('runFetch: includeLinks=false 时 Obscura markdown 中的链接被去除', async () => {
  const md = '# T\n\nA [link text](https://example.com/target) and ' + 'more content words here. '.repeat(40);
  const deps = makeDeps({
    direct: { status: 403, body: CHALLENGE_HTML },
    obscura: { ok: true, code: 0, output: md, stderr: '', elapsedMs: 1 },
  });
  const result = await runFetch('https://protected.example.com/', {
    _deps: deps,
    includeLinks: false,
  });
  assert.ok(result.markdown.includes('link text'));
  assert.ok(!result.markdown.includes('](https://example.com/target)'));
});

test('runFetch: 结果包含 url/statusCode/contentType/source/elapsedMs/diagnostics/meta 契约字段', async () => {
  const deps = makeDeps();
  const result = await runFetch('https://example.com/article', { _deps: deps });
  for (const key of ['url', 'statusCode', 'contentType', 'source', 'markdown', 'text', 'truncated', 'elapsedMs', 'diagnostics', 'meta']) {
    assert.ok(key in result, `缺少字段 ${key}`);
  }
  assert.equal(typeof result.elapsedMs, 'number');
  assert.ok(result.elapsedMs >= 0);
  assert.equal(typeof result.meta, 'object');
});
