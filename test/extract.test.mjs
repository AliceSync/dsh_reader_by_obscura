import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  extractArticle,
  htmlToMarkdown,
  markdownToText,
  countWords,
  decodeHtmlEntities,
} from '../src/extract.js';

/** @param {string} name */
function fixture(name) {
  return readFile(new URL('../fixtures/' + name, import.meta.url), 'utf8');
}

const DEMO_HTML = `<!doctype html>
<html lang="en">
<head>
  <title>Demo Article | Example Site</title>
  <meta property="og:site_name" content="Example Site">
  <meta name="author" content="Jane Doe">
  <meta property="article:published_time" content="2024-01-02T03:04:05Z">
  <style>.x { color: red }</style>
  <script>window.secret = "SHOULD_NOT_APPEAR";</script>
</head>
<body>
  <header><nav>NAV_JUNK <a href="/nav">nav link</a></nav></header>
  <main><article>
    <h1>Demo Article</h1>
    <p>First paragraph with a <a href="/relative/path">relative link</a> and an <img src="images/pic.png" alt="pic"> image.</p>
    <h2>Section</h2>
    <ul><li>One</li><li>Two<ol><li>Nested</li></ol></li></ul>
    <blockquote>Quote text</blockquote>
    <pre><code class="language-js">const a = 1;
if (a) {
  console.log(a);
}</code></pre>
    <table><thead><tr><th>Name</th><th>Value</th></tr></thead>
      <tbody><tr><td>A</td><td>1</td></tr><tr><td>B</td><td>2</td></tr></tbody></table>
    <p>Last paragraph <strong>bold</strong> and <em>em</em> and <code>inline</code>.</p>
    <figure><img src="/images/figure.png" alt="figure"><figcaption>Caption</figcaption></figure>
  </article></main>
  <aside>ASIDE_JUNK</aside>
  <footer>FOOTER_JUNK</footer>
  <form><input type="text"><button>BUTTON_JUNK</button></form>
  <script>var x = 1;</script>
</body>
</html>`;

test('decodeHtmlEntities: 命名实体/十进制/十六进制/未知实体', () => {
  assert.equal(decodeHtmlEntities('a &amp; b &lt;c&gt; &quot;d&quot; &apos;e&apos;'), 'a & b <c> "d" \'e\'');
  assert.equal(decodeHtmlEntities('&#65;&#x42;&#x1F600;'), 'AB\u{1F600}');
  assert.equal(decodeHtmlEntities('&hellip; &mdash; &nbsp;'), '\u2026 \u2014 \u00a0');
  assert.equal(decodeHtmlEntities('&unknownentity; &amp;'), '&unknownentity; &');
  assert.equal(decodeHtmlEntities('plain text'), 'plain text');
  assert.equal(decodeHtmlEntities(''), '');
});

test('countWords: 拉丁词 + CJK 字符', () => {
  assert.equal(countWords('hello world'), 2);
  assert.equal(countWords('你好世界'), 4);
  assert.equal(countWords("It's a test, isn't it?"), 5);
  assert.equal(countWords(''), 0);
});

test('extractArticle: 真实维基百科页面元数据/正文/质量', async () => {
  const html = await fixture('wikipedia-readability.html');
  const result = extractArticle(html, { url: 'https://en.wikipedia.org/wiki/Readability' });

  assert.equal(result.title, 'Readability');
  assert.equal(result.siteName, 'Wikimedia Foundation, Inc.');
  assert.equal(result.byline, 'Contributors to Wikimedia projects');
  assert.equal(result.publishedAt, '2003-11-02T19:34:16Z');
  assert.equal(result.lang, 'en');
  assert.ok(result.quality > 0.7, `quality=${result.quality}`);
  assert.ok(result.wordCount > 3000, `wordCount=${result.wordCount}`);
  assert.ok(result.text.includes('Readability is the ease with which a reader'));
  // 正文中不应残留脚本/CSS/导航
  assert.ok(!result.text.includes('mw-parser-output .hatnote'));
  assert.ok(!result.contentHtml.includes('<script'));
  assert.ok(!result.contentHtml.includes('<nav'));
  // 图片与链接转绝对
  assert.ok(result.markdown.includes('[reader](https://en.wikipedia.org/wiki/Reading_(process)'));
  assert.ok(result.markdown.includes('!['));
  // 表格尽力输出 GFM
  assert.ok(result.markdown.includes('| --- |'));
});

test('extractArticle: 真实新闻页面元数据与正文', async () => {
  const html = await fixture('bbc-article.html');
  const result = extractArticle(html, {
    url: 'https://www.bbc.com/news/articles/cj5y12ge4rd3o',
  });

  assert.ok(result.title && result.title.startsWith('Jensen Huang tells US Congress'));
  assert.ok(result.byline && result.byline.length > 2);
  assert.match(result.publishedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(result.lang, 'en-GB');
  assert.ok(result.quality >= 0.6, `quality=${result.quality}`);
  assert.ok(result.text.length > 1500, `textLen=${result.text.length}`);
  assert.ok(result.text.includes('Nvidia'));
  assert.ok(result.markdown.startsWith('# '));
});

test('extractArticle: React 文档页代码块保留换行/语言，图片与段落正常', async () => {
  const html = await fixture('react-learn.html');
  const result = extractArticle(html, { url: 'https://react.dev/learn' });

  assert.equal(result.title, 'Quick Start');
  assert.equal(result.siteName, 'React');
  assert.ok(result.quality > 0.7, `quality=${result.quality}`);
  assert.ok(result.text.includes('React components are JavaScript functions'));

  // 代码块：```js 之前带语言，并保留 CodeMirror 行容器换行
  assert.ok(result.markdown.includes('```js'));
  assert.ok(result.markdown.includes('function MyButton() {\n  return ('));
  assert.ok(!result.markdown.includes('function MyButton() {\n\n  return'));

  // 图片输出为 markdown
  assert.ok(result.markdown.includes('!['));
  // 多个代码块
  assert.ok((result.markdown.match(/^```js$/gm) || []).length >= 5);
});

test('extractArticle: 空壳 SPA 页质量极低', async () => {
  const html = await fixture('telegram-shell.html');
  const result = extractArticle(html, { url: 'https://web.telegram.org/' });
  assert.ok(result.quality < 0.1, `quality=${result.quality}`);
  assert.equal(result.wordCount, 0);
  assert.equal(result.text, '');
});

test('extractArticle: 噪声标签/脚本/CSS 被剔除', () => {
  const result = extractArticle(DEMO_HTML, { url: 'https://example.com/blog/post' });
  assert.ok(!result.text.includes('SHOULD_NOT_APPEAR'));
  assert.ok(!result.text.includes('NAV_JUNK'));
  assert.ok(!result.text.includes('ASIDE_JUNK'));
  assert.ok(!result.text.includes('FOOTER_JUNK'));
  assert.ok(!result.text.includes('BUTTON_JUNK'));
  assert.ok(!result.markdown.includes('color: red'));
  assert.ok(!result.contentHtml.includes('SHOULD_NOT_APPEAR'));
});

test('extractArticle: 元数据提取（title/siteName/byline/publishedAt/lang）', () => {
  const result = extractArticle(DEMO_HTML, { url: 'https://example.com/blog/post' });
  assert.equal(result.title, 'Demo Article');
  assert.equal(result.siteName, 'Example Site');
  assert.equal(result.byline, 'Jane Doe');
  assert.equal(result.publishedAt, '2024-01-02T03:04:05Z');
  assert.equal(result.lang, 'en');
});

test('extractArticle: 相对链接/图片转绝对', () => {
  const result = extractArticle(DEMO_HTML, { url: 'https://example.com/blog/post' });
  assert.ok(result.markdown.includes('https://example.com/relative/path'));
  assert.ok(result.markdown.includes('https://example.com/blog/images/pic.png'));
  assert.ok(result.markdown.includes('https://example.com/images/figure.png'));
  assert.ok(result.contentHtml.includes('href="https://example.com/relative/path"'));
});

test('extractArticle: 标题/段落/列表/引用/代码/表格/图片/强调', () => {
  const result = extractArticle(DEMO_HTML, { url: 'https://example.com/blog/post' });
  const md = result.markdown;
  assert.ok(md.includes('# Demo Article'));
  assert.ok(md.includes('## Section'));
  assert.ok(md.includes('- One'));
  assert.ok(md.includes('1. Nested'));
  assert.ok(md.includes('> Quote text'));
  assert.ok(md.includes('```js\nconst a = 1;'));
  assert.ok(md.includes('| Name | Value |'));
  assert.ok(md.includes('| A | 1 |'));
  assert.ok(md.includes('**bold**'));
  assert.ok(md.includes('*em*'));
  assert.ok(md.includes('`inline`'));
  assert.ok(md.includes('Caption'));
});

test('extractArticle: 输出确定性（同输入两次结果一致）', () => {
  const first = extractArticle(DEMO_HTML, { url: 'https://example.com/blog/post' });
  const second = extractArticle(DEMO_HTML, { url: 'https://example.com/blog/post' });
  assert.deepEqual(first, second);
});

test('extractArticle: includeLinks=false 时链接退化为文本', () => {
  const result = extractArticle(DEMO_HTML, {
    url: 'https://example.com/blog/post',
    includeLinks: false,
  });
  assert.ok(!result.markdown.includes('](https://example.com/relative/path)'));
  assert.ok(result.markdown.includes('relative link'));
});

test('htmlToMarkdown: 嵌套列表/引用/标题/链接', () => {
  const md = htmlToMarkdown(
    '<ul><li>a<ul><li>b</li></ul></li></ul><blockquote><p>q</p></blockquote>' +
    '<h3>H</h3><p>t <a href="https://x.test">l</a></p>',
  );
  assert.ok(md.includes('- a\n    - b'));
  assert.ok(md.includes('> q'));
  assert.ok(md.includes('### H'));
  assert.ok(md.includes('[l](https://x.test)'));
});

test('htmlToMarkdown: 表格转 GFM（含空单元格补齐）', () => {
  const md = htmlToMarkdown(
    '<table><tr><th>A</th><th>B</th></tr><tr><td>1</td></tr><tr><td>2</td><td>3</td></tr></table>',
  );
  assert.ok(md.includes('| A | B |'));
  assert.ok(md.includes('| --- | --- |'));
  assert.ok(md.includes('| 1 |  |'));
});

test('markdownToText: 链接（URL 内含括号）/表格/列表/代码围栏', () => {
  const text = markdownToText(
    '# Title\n\nA [reader](https://en.wikipedia.org/wiki/Reading_(process)) link.\n\n' +
    '| A | B |\n| --- | --- |\n| 1 | 2 |\n\n- item one\n- item two\n\n```js\nconst x = 1;\n```',
  );
  assert.ok(text.startsWith('Title'));
  assert.ok(text.includes('A reader link.'));
  assert.ok(text.includes('A | B'));
  assert.ok(text.includes('item one'));
  assert.ok(text.includes('const x = 1;'));
});

test('extractArticle: 纯文本实体解码', () => {
  const result = extractArticle(
    '<html><body><article><p>' + '&amp; &#38; &#x26; &lt;tag&gt; &quot;q&quot; '.repeat(20) + '</p></article></body></html>',
  );
  assert.ok(result.text.includes('& & & <tag> "q"'));
});

test('extractArticle: 短页面正文仍可提取但 quality 较低', () => {
  const result = extractArticle(
    '<html><head><title>Short</title></head><body><p>Just one short sentence here.</p></body></html>',
  );
  assert.ok(result.text.includes('Just one short sentence here.'));
  assert.ok(result.quality < 0.6, `quality=${result.quality}`);
});
