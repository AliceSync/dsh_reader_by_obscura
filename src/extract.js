/**
 * Reader 正文提取模块（零依赖，纯 ESM，只使用 ECMAScript 内置能力）。
 *
 * 职责：
 *  - 用自带的容错 HTML tokenizer/tree builder 解析 HTML（不使用 DOM / jsdom / cheerio）；
 *  - Readability 风格正文打分（标签基础分、段落文本长度、链接密度、class/id 正负词）；
 *  - 剔除 script/style/nav/aside/footer/header/form/iframe/svg 等噪声；
 *  - 提取 title/byline/siteName/publishedAt/lang；
 *  - 输出清洗后的正文 HTML、纯文本、Markdown（标题/段落/列表/代码块/引用/图片/表格）、
 *    wordCount 与 0..1 的 quality；
 *  - 相对链接/图片地址转绝对；HTML 实体解码；输出确定性（不引入时间戳/随机量）。
 *
 * 顶层无副作用：import 本模块不会读文件、发网络请求或做其他 I/O。
 */

/* ------------------------------------------------------------------ */
/* 实体解码                                                             */
/* ------------------------------------------------------------------ */

/** 常用命名实体表（非完整 HTML5 表，覆盖正文里绝大多数情况；未知实体原样保留）。 */
const NAMED_ENTITIES = Object.freeze({
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
  ensp: '\u2002', emsp: '\u2003', thinsp: '\u2009', shy: '\u00ad', zwj: '\u200d', zwnj: '\u200c',
  copy: '\u00a9', reg: '\u00ae', trade: '\u2122', hellip: '\u2026', mdash: '\u2014',
  ndash: '\u2013', lsquo: '\u2018', rsquo: '\u2019', ldquo: '\u201c', rdquo: '\u201d',
  sbquo: '\u201a', bdquo: '\u201e', laquo: '\u00ab', raquo: '\u00bb', lsaquo: '\u2039',
  rsaquo: '\u203a', bull: '\u2022', middot: '\u00b7', times: '\u00d7', divide: '\u00f7',
  plusmn: '\u00b1', minus: '\u2212', ne: '\u2260', le: '\u2264', ge: '\u2265', asymp: '\u2248',
  infin: '\u221e', sum: '\u2211', prod: '\u220f', radic: '\u221a', part: '\u2202',
  int: '\u222b', isin: '\u2208', forall: '\u2200', exist: '\u2203', empty: '\u2205',
  and: '\u2227', or: '\u2228', not: '\u00ac', there4: '\u2234', sim: '\u223c', cong: '\u2245',
  equiv: '\u2261', sub: '\u2282', sup: '\u2283', sube: '\u2286', supe: '\u2287',
  larr: '\u2190', uarr: '\u2191', rarr: '\u2192', darr: '\u2193', harr: '\u2194',
  lArr: '\u21d0', uArr: '\u21d1', rArr: '\u21d2', dArr: '\u21d3', hArr: '\u21d4',
  crarr: '\u21b5', larrhk: '\u21a9', rarrhk: '\u21aa',
  deg: '\u00b0', prime: '\u2032', Prime: '\u2033', micro: '\u00b5', para: '\u00b6',
  sect: '\u00a7', dagger: '\u2020', Dagger: '\u2021', permil: '\u2030', punct: '\u2039',
  frac12: '\u00bd', frac14: '\u00bc', frac34: '\u00be', sup1: '\u00b9', sup2: '\u00b2',
  sup3: '\u00b3', iexcl: '\u00a1', iquest: '\u00bf', cent: '\u00a2', pound: '\u00a3',
  yen: '\u00a5', euro: '\u20ac', curren: '\u00a4', brvbar: '\u00a6', uml: '\u00a8',
  ordf: '\u00aa', ordm: '\u00ba', not: '\u00ac', macr: '\u00af', acute: '\u00b4',
  cedil: '\u00b8', frac13: '\u2153', frac23: '\u2154', frac18: '\u215b',
  alpha: '\u03b1', beta: '\u03b2', gamma: '\u03b3', delta: '\u03b4', epsilon: '\u03b5',
  zeta: '\u03b6', eta: '\u03b7', theta: '\u03b8', iota: '\u03b9', kappa: '\u03ba',
  lambda: '\u03bb', mu: '\u03bc', nu: '\u03bd', xi: '\u03be', omicron: '\u03bf',
  pi: '\u03c0', rho: '\u03c1', sigma: '\u03c3', tau: '\u03c4', upsilon: '\u03c5',
  phi: '\u03c6', chi: '\u03c7', psi: '\u03c8', omega: '\u03c9',
  Alpha: '\u0391', Beta: '\u0392', Gamma: '\u0393', Delta: '\u0394', Omega: '\u03a9',
  heart: '\u2665', hearts: '\u2665', spades: '\u2660', clubs: '\u2663', diams: '\u2666',
  check: '\u2713', cross: '\u2717', star: '\u2606', starf: '\u2605',
  graveAccent: '`', period: '.', comma: ',', colon: ':', semi: ';',
  lpar: '(', rpar: ')', lsqb: '[', rsqb: ']', lcub: '{', rcub: '}', verbar: '|',
  num: '#', dollar: '$', percnt: '%', ast: '*', plus: '+', equals: '=', lowbar: '_',
  hat: '^', tilde: '~', commat: '@', excl: '!', quest: '?', sol: '/', bsol: '\\',
});

/**
 * 解码 HTML 实体（命名实体子集 + 十进制/十六进制数字实体）。
 * @param {string} s
 * @returns {string}
 */
export function decodeHtmlEntities(s) {
  if (typeof s !== 'string' || s.indexOf('&') === -1) return typeof s === 'string' ? s : '';
  return s.replace(/&(?:#([0-9]{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z][a-zA-Z0-9]{1,31}));?/g,
    (match, dec, hex, name) => {
      if (dec !== undefined) {
        const code = parseInt(dec, 10);
        return codePointToString(code, match);
      }
      if (hex !== undefined) {
        const code = parseInt(hex, 16);
        return codePointToString(code, match);
      }
      if (name && Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, name)) {
        return NAMED_ENTITIES[name];
      }
      return match;
    });
}

/** @param {number} code @param {string} fallback @returns {string} */
function codePointToString(code, fallback) {
  if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return fallback;
  if (code === 0) return '\uFFFD';
  try {
    return String.fromCodePoint(code);
  } catch {
    return fallback;
  }
}

/* ------------------------------------------------------------------ */
/* 轻量 HTML 解析（tokenizer + 容错 tree builder）                      */
/* ------------------------------------------------------------------ */

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta',
  'param', 'source', 'track', 'wbr',
]);

/** 内容按原始文本读取、不做标签解析的元素。 */
const RAW_TEXT_TAGS = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'plaintext', 'noembed', 'noframes']);

/** 这些标签开始时会自动闭合处于打开状态的 <p>。 */
const BLOCK_CLOSES_P = new Set([
  'address', 'article', 'aside', 'blockquote', 'details', 'div', 'dl', 'fieldset',
  'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'header', 'hgroup', 'hr', 'main', 'menu', 'nav', 'ol', 'p', 'pre', 'section',
  'table', 'ul', 'li', 'dt', 'dd', 'tbody', 'thead', 'tfoot', 'tr', 'td', 'th',
]);

/** 开标签出现时需要隐式关闭的栈顶标签集合。 */
const AUTO_CLOSE = {
  p: ['p'],
  li: ['li', 'p'],
  dt: ['dt', 'dd', 'p'],
  dd: ['dt', 'dd', 'p'],
  tr: ['tr', 'td', 'th'],
  td: ['td', 'th'],
  th: ['td', 'th'],
  thead: ['thead', 'tbody', 'tfoot', 'tr', 'td', 'th'],
  tbody: ['thead', 'tbody', 'tfoot', 'tr', 'td', 'th'],
  tfoot: ['thead', 'tbody', 'tfoot', 'tr', 'td', 'th'],
  option: ['option'],
  optgroup: ['option', 'optgroup'],
  h1: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p'],
  h2: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p'],
  h3: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p'],
  h4: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p'],
  h5: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p'],
  h6: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p'],
};

const MAX_HTML_LENGTH = 4_000_000;
const MAX_NODES = 400_000;
const MAX_DEPTH = 256;

/**
 * @typedef {{type:'text', value:string, parent?:any,
 *            __textLen?:number, __linkLen?:number, __score?:number, __index?:number}} TextNode
 * @typedef {{type:'element', tag:string, attrs:Record<string,string>, children:any[],
 *            parent?:any, __textLen?:number, __linkLen?:number, __score?:number, __index?:number}} ElementNode
 */

/** @param {string} tag @param {Record<string,string>} attrs @returns {ElementNode} */
function createElement(tag, attrs) {
  return { type: 'element', tag, attrs: attrs || Object.create(null), children: [], parent: null };
}

/**
 * 解析 HTML 为轻量节点树。容错：未闭合/错配标签被静默修正；超出长度/节点上限时截断。
 * @param {string} input
 * @returns {ElementNode} 根节点（tag 为 '#document'）
 */
function parseHtml(input) {
  const html = typeof input === 'string' ? input : String(input || '');
  const source = html.length > MAX_HTML_LENGTH ? html.slice(0, MAX_HTML_LENGTH) : html;
  const root = createElement('#document', Object.create(null));
  /** @type {ElementNode[]} */
  const stack = [root];
  let nodeCount = 0;
  let i = 0;
  const n = source.length;

  /** @param {string} raw */
  const addText = (raw) => {
    if (!raw) return;
    const decoded = decodeHtmlEntities(raw);
    if (!decoded) return;
    const parent = stack[stack.length - 1];
    const last = parent.children[parent.children.length - 1];
    if (last && last.type === 'text') last.value += decoded;
    else if (nodeCount < MAX_NODES) {
      parent.children.push({ type: 'text', value: decoded, parent });
      nodeCount++;
    }
  };

  /** @param {string} tag */
  const autoClose = (tag) => {
    if (BLOCK_CLOSES_P.has(tag)) {
      while (stack.length > 1 && stack[stack.length - 1].tag === 'p') stack.pop();
    }
    const closes = AUTO_CLOSE[tag];
    if (!closes) return;
    while (stack.length > 1 && closes.indexOf(stack[stack.length - 1].tag) !== -1) {
      stack.pop();
    }
  };

  while (i < n) {
    const lt = source.indexOf('<', i);
    if (lt === -1) {
      addText(source.slice(i));
      break;
    }
    if (lt > i) addText(source.slice(i, lt));

    // 注释 / CDATA / doctype / 预处理指令
    if (source.startsWith('<!--', lt)) {
      const end = source.indexOf('-->', lt + 4);
      i = end === -1 ? n : end + 3;
      continue;
    }
    if (source.startsWith('<![CDATA[', lt)) {
      const end = source.indexOf(']]>', lt + 9);
      const body = source.slice(lt + 9, end === -1 ? n : end);
      addText(body);
      i = end === -1 ? n : end + 3;
      continue;
    }
    if (source.startsWith('<!', lt) || source.startsWith('<?', lt)) {
      const end = source.indexOf('>', lt + 2);
      i = end === -1 ? n : end + 1;
      continue;
    }
    // 结束标签
    if (source[lt + 1] === '/') {
      const gt = source.indexOf('>', lt + 2);
      const nameMatch = /^<\/([a-zA-Z][a-zA-Z0-9:-]*)/.exec(source.slice(lt, lt + 160));
      if (!nameMatch) { addText('<'); i = lt + 1; continue; }
      const tag = nameMatch[1].toLowerCase();
      i = gt === -1 ? n : gt + 1;
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k].tag === tag) {
          stack.length = k;
          break;
        }
      }
      continue;
    }
    // 开始标签
    const startMatch = /^<([a-zA-Z][a-zA-Z0-9:-]*)/.exec(source.slice(lt, lt + 160));
    if (!startMatch) { addText('<'); i = lt + 1; continue; }
    const tag = startMatch[1].toLowerCase();
    const nameEnd = lt + startMatch[0].length;

    // 找到标签真正的 '>'（跳过引号内的 '>'）
    let j = nameEnd;
    let quote = '';
    let selfClosing = false;
    for (; j < n; j++) {
      const ch = source[j];
      if (quote) {
        if (ch === quote) quote = '';
        continue;
      }
      if (ch === '"' || ch === "'") { quote = ch; continue; }
      if (ch === '>') break;
    }
    if (j >= n) {
      // 未闭合的标签：把剩余内容视为文本，结束解析
      addText(source.slice(lt));
      break;
    }
    let attrRaw = source.slice(nameEnd, j);
    if (/\/\s*$/.test(attrRaw)) {
      selfClosing = true;
      attrRaw = attrRaw.replace(/\/\s*$/, '');
    }
    const attrs = parseAttributes(attrRaw);
    i = j + 1;

    if (RAW_TEXT_TAGS.has(tag)) {
      const closeRe = new RegExp('</' + tag + '[^>]*>', 'i');
      const rest = source.slice(i);
      const closeMatch = closeRe.exec(rest);
      const body = closeMatch ? rest.slice(0, closeMatch.index) : rest;
      // 仍建元素节点，便于后续按标签整体剔除 script/style 等；title 保留文本供元数据使用。
      const rawEl = createElement(tag, attrs);
      rawEl.parent = stack[stack.length - 1];
      rawEl.children.push({
        type: 'text',
        value: tag === 'script' || tag === 'style' ? body : decodeHtmlEntities(body),
        parent: rawEl,
      });
      stack[stack.length - 1].children.push(rawEl);
      nodeCount++;
      i = closeMatch ? i + closeMatch.index + closeMatch[0].length : n;
      continue;
    }

    autoClose(tag);
    const parent = stack[stack.length - 1];
    const el = createElement(tag, attrs);
    el.parent = parent;
    parent.children.push(el);
    nodeCount++;
    if (!VOID_TAGS.has(tag) && !selfClosing && stack.length < MAX_DEPTH && nodeCount < MAX_NODES) {
      stack.push(el);
    }
    if (nodeCount >= MAX_NODES) break;
  }
  return root;
}

/** @param {string} raw @returns {Record<string,string>} */
function parseAttributes(raw) {
  const attrs = Object.create(null);
  if (!raw) return attrs;
  const re = /([^\s"'=<>`/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(raw)) !== null) {
    const name = m[1].toLowerCase();
    if (name === '/' || !name) continue;
    const value = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : '';
    if (!(name in attrs)) attrs[name] = decodeHtmlEntities(value);
  }
  return attrs;
}

/* ------------------------------------------------------------------ */
/* DOM 小工具                                                           */
/* ------------------------------------------------------------------ */

/** @param {ElementNode} node @param {string} name @returns {string} */
function attr(node, name) {
  const v = node.attrs && node.attrs[name];
  return typeof v === 'string' ? v : '';
}

/** @param {any[]} children @returns {string} */
function textContent(children) {
  let out = '';
  for (const child of children || []) {
    if (child.type === 'text') out += child.value;
    else if (child.type === 'element') out += textContent(child.children);
  }
  return out;
}

/** 遍历所有元素节点（先序，文档顺序）。 @param {ElementNode} node @param {(el:ElementNode)=>void} fn */
function walkElements(node, fn) {
  for (const child of node.children || []) {
    if (child.type !== 'element') continue;
    fn(child);
    walkElements(child, fn);
  }
}

/** 按文档顺序记录 __index（确定性 tie-break 用）。 */
function indexNodes(root) {
  let idx = 0;
  walkElements(root, (el) => { el.__index = idx++; });
  root.__index = -1;
}

/* ------------------------------------------------------------------ */
/* 噪声剔除                                                             */
/* ------------------------------------------------------------------ */

/** 整体删除（含内容）的标签。 */
const REMOVE_TAGS = new Set([
  'script', 'style', 'noscript', 'nav', 'aside', 'footer', 'header', 'form',
  'iframe', 'svg', 'canvas', 'button', 'input', 'select', 'textarea', 'template',
  'link', 'meta', 'object', 'embed', 'video', 'audio', 'source', 'track', 'map',
  'area', 'dialog', 'base', 'param', 'noembed', 'noframes', 'applet', 'frame',
  'frameset', 'marquee', 'blink', 'basefont', 'bgsound', 'keygen', 'menuitem',
  'output', 'progress', 'meter', 'datalist', 'optgroup', 'option', 'colgroup',
  'col', 'title',
]);

/** 保留子节点、去掉自身标签的包装元素（body/html/head/main 必须保留在树上）。 */
const UNWRAP_TAGS = new Set([
  'span', 'font', 'label', 'picture', 'ins', 'u', 'abbr', 'acronym', 'bdi', 'bdo',
  'big', 'center', 'tt', 'var', 'samp', 'kbd', 'ruby', 'rt', 'rp', 'nobr', 'wbr',
  'hgroup', 'slot', 'data', 'time', 'caption',
]);

/** role 属性表示非正文的区域。 */
const REMOVE_ROLES = new Set([
  'navigation', 'banner', 'contentinfo', 'complementary', 'dialog', 'alertdialog',
  'menu', 'menubar', 'search', 'form', 'toolbar', 'tablist',
]);

const NEGATIVE_TOKENS = new Set([
  'nav', 'navbar', 'navigation', 'menu', 'menubar', 'sidebar', 'side', 'footer',
  'header', 'masthead', 'breadcrumb', 'breadcrumbs', 'pagination', 'pager',
  'paging', 'share', 'sharing', 'social', 'related', 'recommend', 'recommended',
  'recommendation', 'comments', 'comment', 'disqus', 'advert', 'advertisement',
  'advertising', 'ads', 'ad', 'adsense', 'adsbygoogle', 'banner', 'promo',
  'promotion', 'promoted', 'cookie', 'cookies', 'consent', 'newsletter',
  'subscribe', 'subscription', 'signup', 'popup', 'modal', 'overlay', 'widget',
  'sponsor', 'sponsored', 'trending', 'popular', 'tags', 'taglist', 'toolbar',
  'dropdown', 'search', 'login', 'signin', 'register', 'outbrain', 'taboola',
  'skyscraper', 'hidden', 'print', 'rating', 'ratings', 'byline', 'author',
  'authors', 'date', 'dateline', 'toolbar', 'skip', 'screenreader', 'sr',
  'lang', 'menu', 'navbar', 'navi', 'aside',
]);

const POSITIVE_TOKENS = new Set([
  'article', 'body', 'content', 'entry', 'hentry', 'main', 'page', 'post',
  'text', 'blog', 'story', 'prose', 'markdown', 'richtext', 'read', 'reader',
  'articlebody', 'entrycontent', 'postcontent', 'storybody', 'maincontent',
  'articlecontent', 'contentbody', 'postbody', 'blogpost', 'review', 'docs',
  'documentation', 'doc', 'tutorial', 'chapter',
]);

/** @param {ElementNode} el @returns {string} */
function classAndId(el) {
  return (attr(el, 'class') + ' ' + attr(el, 'id')).trim();
}

/** 把 class/id 拆成正负词 token（含 camelCase 拆分）。 @param {string} s @returns {string[]} */
function tokenizeNames(s) {
  if (!s) return [];
  const out = [];
  const parts = s.split(/[^A-Za-z0-9]+/);
  for (const part of parts) {
    if (!part) continue;
    const camel = part.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(' ');
    for (const c of camel) if (c) out.push(c.toLowerCase());
  }
  return out;
}

/** @param {ElementNode} el @param {Set<string>} dict @returns {number} 命中次数 */
function countNameHits(el, dict) {
  const tokens = tokenizeNames(classAndId(el));
  let hits = 0;
  for (const t of tokens) if (dict.has(t)) hits++;
  return hits;
}

/** 判断元素是否为隐藏节点（style/hidden/aria-hidden）。 @param {ElementNode} el */
function isHidden(el) {
  if ('hidden' in el.attrs) return true;
  const aria = attr(el, 'aria-hidden').toLowerCase();
  if (aria === 'true') return true;
  const style = attr(el, 'style').toLowerCase().replace(/\s+/g, '');
  if (style.indexOf('display:none') !== -1) return true;
  if (style.indexOf('visibility:hidden') !== -1) return true;
  return false;
}

/** @param {ElementNode} el @returns {boolean} */
function shouldRemove(el) {
  if (REMOVE_TAGS.has(el.tag)) return true;
  if (attr(el, 'role').toLowerCase() && REMOVE_ROLES.has(attr(el, 'role').toLowerCase())) return true;
  if (isHidden(el)) return true;
  // class/id 负词：出现 >= 1 个且没有正词命中时删除
  const neg = countNameHits(el, NEGATIVE_TOKENS);
  if (neg > 0 && countNameHits(el, POSITIVE_TOKENS) === 0) return true;
  return false;
}

/** 递归剔除噪声节点，返回是否保留。 @param {any} node */
function stripJunk(node) {
  if (!node.children) return true;
  const kept = [];
  for (const child of node.children) {
    if (child.type === 'text') { kept.push(child); continue; }
    if (child.type !== 'element') continue;
    if (shouldRemove(child)) continue;
    if (UNWRAP_TAGS.has(child.tag)) {
      stripJunk(child);
      for (const grand of child.children) {
        grand.parent = node;
        kept.push(grand);
      }
      continue;
    }
    stripJunk(child);
    kept.push(child);
  }
  node.children = kept;
  return true;
}

/* ------------------------------------------------------------------ */
/* 文本长度 / 统计                                                      */
/* ------------------------------------------------------------------ */

/** 归一化空白后的字符长度（全角/多空格视为 1）。 @param {string} s @returns {number} */
function normalizedLength(s) {
  return s.replace(/\s+/g, ' ').trim().length;
}

/** 后序遍历：为每个节点计算 __textLen（可见文本长度）与 __linkLen（链接内文本长度）。
 * @param {any} node
 */
function computeStats(node) {
  if (node.type === 'text') {
    node.__textLen = normalizedLength(node.value);
    node.__linkLen = 0;
    return;
  }
  let textLen = 0;
  let linkLen = 0;
  for (const child of node.children || []) {
    computeStats(child);
    textLen += child.__textLen || 0;
    linkLen += child.__linkLen || 0;
  }
  node.__textLen = textLen;
  node.__linkLen = node.tag === 'a' ? textLen : linkLen;
}

/** 空容器/纯链接列表剪枝。 @param {ElementNode} node */
function pruneJunkContainers(node) {
  const kept = [];
  for (const child of node.children || []) {
    if (child.type !== 'element') { kept.push(child); continue; }
    if (child.tag === 'a') {
      // 链接本身保留，由父级决定
      kept.push(child);
      continue;
    }
    pruneJunkContainers(child);
    const textLen = child.__textLen || 0;
    const linkDensity = textLen > 0 ? (child.__linkLen || 0) / textLen : 0;
    const hasMedia = containsMedia(child);
    const structural = child.tag === 'br' || child.tag === 'hr' || child.tag === 'img';
    if (!structural && textLen === 0 && !hasMedia) continue;
    if (!structural && textLen > 40 && linkDensity > 0.85 && !hasMedia && child.tag !== 'a') continue;
    kept.push(child);
  }
  node.children = kept;
}

/** @param {any} node @returns {boolean} */
function containsMedia(node) {
  if (!node.children) return false;
  for (const child of node.children) {
    if (child.type !== 'element') continue;
    if (child.tag === 'img' || child.tag === 'table' || child.tag === 'pre') return true;
    if (containsMedia(child)) return true;
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* 元数据提取                                                           */
/* ------------------------------------------------------------------ */

const ARTICLE_TYPES = new Set([
  'article', 'newsarticle', 'blogposting', 'techarticle', 'report', 'scholarlyarticle',
  'webpage', 'socialmediaposting', 'liveblogposting', 'review', 'recipe', 'howto',
  'faqpage', 'qapage', 'discussionforumposting', 'reportagenewsarticle',
  'analysisnewsarticle', 'backgroundnewsarticle', 'opinionnewsarticle',
  'reviewnewsarticle', 'specialreport', 'medicalscholarlyarticle',
]);

/** @param {ElementNode} root @param {string} [pageUrl] */
function extractMetadata(root, pageUrl) {
  /** @type {Record<string,string>} */
  const meta = Object.create(null);
  let titleTag = '';
  let lang = '';
  let h1Text = '';
  let canonical = '';
  /** @type {any[]} */
  const jsonLdScripts = [];
  let timeDates = [];
  let authorElems = [];

  walkElements(root, (el) => {
    if (el.tag === 'html') {
      lang = attr(el, 'lang') || lang;
    } else if (el.tag === 'title') {
      if (!titleTag) titleTag = textContent(el.children);
    } else if (el.tag === 'meta') {
      const key = (attr(el, 'property') || attr(el, 'name') || attr(el, 'itemprop')).toLowerCase();
      const content = attr(el, 'content');
      if (key && content && !(key in meta)) meta[key] = content;
    } else if (el.tag === 'script') {
      const type = attr(el, 'type').toLowerCase();
      if (type.indexOf('ld+json') !== -1) jsonLdScripts.push(textContent(el.children));
    } else if (el.tag === 'link') {
      if (attr(el, 'rel').toLowerCase().split(/\s+/).indexOf('canonical') !== -1 && !canonical) {
        canonical = attr(el, 'href');
      }
    } else if (el.tag === 'h1') {
      if (!h1Text) {
        const t = normalizeInline(textContent(el.children));
        if (t && t.length >= 3 && t.length <= 300) h1Text = t;
      }
    } else if (el.tag === 'time') {
      const dt = attr(el, 'datetime');
      if (dt) timeDates.push(dt);
    } else if (el.tag === 'a') {
      if (attr(el, 'rel').toLowerCase().split(/\s+/).indexOf('author') !== -1) {
        authorElems.push(normalizeInline(textContent(el.children)));
      }
    } else if (attr(el, 'itemprop').toLowerCase() === 'author') {
      const t = normalizeInline(textContent(el.children));
      if (t) authorElems.push(t);
    }
  });

  /** @type {Record<string, any>} */
  let ld = null;
  for (const raw of jsonLdScripts) {
    ld = findJsonLdArticle(raw);
    if (ld) break;
  }

  // title
  const rawTitle = normalizeInline(titleTag);
  let title = normalizeInline(meta['og:title'] || meta['twitter:title'] || '');
  if (!title && ld && ld.headline) title = normalizeInline(String(ld.headline));
  if (!title) title = rawTitle;
  if (!title) title = h1Text;

  // siteName
  let siteName = normalizeInline(meta['og:site_name'] || meta['application-name'] || '');
  if (!siteName && ld && ld.publisher && typeof ld.publisher.name === 'string') {
    siteName = normalizeInline(ld.publisher.name);
  }
  if (!siteName) siteName = titleSuffix(rawTitle, title);
  if (!siteName) siteName = titleSuffix(rawTitle, h1Text);

  // 去掉标题尾部的站点名（若与 title 相同则保留）
  if (siteName && title !== siteName) title = stripSiteSuffix(title, siteName);
  // 若原始 <title> 是「h1 标题 + 分隔符 + 站点名」，优先使用 h1
  if (rawTitle && h1Text && title === rawTitle) {
    const lowerRaw = rawTitle.toLowerCase();
    const lowerH1 = h1Text.toLowerCase();
    if (lowerRaw.indexOf(lowerH1) === 0) {
      const rest = rawTitle.slice(h1Text.length);
      for (const sep of TITLE_SEPARATORS) {
        if (rest.indexOf(sep.trim()) !== -1) { title = h1Text; break; }
      }
    }
  }
  // siteName 兜底：用页面主机名
  if (!siteName && pageUrl) {
    try {
      siteName = new URL(pageUrl).hostname.replace(/^(?:www|m|amp)\./i, '');
    } catch { /* ignore */ }
  }

  // byline
  let byline = normalizeInline(
    meta['author'] || meta['article:author'] || meta['byl'] || '',
  );
  if (!byline) {
    for (const candidate of authorElems) {
      const cleaned = cleanByline(candidate);
      if (cleaned) { byline = cleaned; break; }
    }
  }
  if (!byline && ld) {
    const a = ld.author;
    if (typeof a === 'string') byline = normalizeInline(a);
    else if (Array.isArray(a) && a.length && a[0]) {
      byline = normalizeInline(typeof a[0] === 'string' ? a[0] : a[0].name || '');
    } else if (a && typeof a.name === 'string') byline = normalizeInline(a.name);
  }
  byline = cleanByline(byline);

  // publishedAt
  let publishedAt = normalizeInline(
    meta['article:published_time'] || meta['datepublished'] || meta['pubdate'] ||
    meta['publishdate'] || meta['date'] || meta['parsely-pub-date'] || '',
  );
  if (!publishedAt && ld && typeof ld.datePublished === 'string') publishedAt = normalizeInline(ld.datePublished);
  if (!publishedAt && timeDates.length) publishedAt = normalizeInline(timeDates[0]);

  // lang
  if (!lang) {
    const contentLanguage = meta['content-language'] || '';
    if (contentLanguage) lang = contentLanguage.split(',')[0].trim();
  }

  return { title, byline, siteName, publishedAt, lang, canonical, ld };
}

/** @param {string} raw @returns {object|null} */
function findJsonLdArticle(raw) {
  if (!raw || raw.length > 500_000) return null;
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  const seen = new Set();
  /** @type {any[]} */
  const queue = [data];
  while (queue.length) {
    const cur = queue.shift();
    if (!cur || typeof cur !== 'object' || seen.has(cur)) continue;
    seen.add(cur);
    if (Array.isArray(cur)) {
      for (const v of cur) queue.push(v);
      continue;
    }
    const typeRaw = cur['@type'];
    const types = Array.isArray(typeRaw) ? typeRaw : typeRaw ? [typeRaw] : [];
    const isArticle = types.some((t) => {
      const s = String(t).toLowerCase();
      return ARTICLE_TYPES.has(s) || /article$|posting$|news|report$/.test(s);
    });
    if (isArticle && (cur.headline || cur.datePublished || cur.author)) return cur;
    for (const key of Object.keys(cur)) {
      const v = cur[key];
      if (v && typeof v === 'object') queue.push(v);
    }
  }
  return null;
}

const TITLE_SEPARATORS = [' | ', ' - ', ' — ', ' – ', ' · ', ' :: ', ' _ ', ' / '];

/** 若 title 尾部是站点名，去掉后缀。 @param {string} title @param {string} [siteName] */
function stripSiteSuffix(title, siteName) {
  if (!title) return '';
  const site = normalizeInline(siteName || '');
  if (site && title.toLowerCase().endsWith(site.toLowerCase())) {
    const cut = title.slice(0, title.length - site.length).replace(/[\s|\-—–·:_/]+$/, '').trim();
    if (cut.length >= 8) return cut;
  }
  return title;
}

/** 从原始 <title> 中按常见分隔符猜测站点名。 */
function titleSuffix(rawTitle, cleanedTitle) {
  const raw = normalizeInline(rawTitle || '');
  const clean = normalizeInline(cleanedTitle || '');
  if (!raw || !clean || raw === clean) return '';
  for (const sep of TITLE_SEPARATORS) {
    const idx = raw.lastIndexOf(sep);
    if (idx > 0 && idx + sep.length < raw.length) {
      const suffix = raw.slice(idx + sep.length).trim();
      if (suffix && suffix.length <= 60) return suffix;
    }
  }
  return '';
}

/** @param {string} s @returns {string} */
function cleanByline(s) {
  let out = normalizeInline(s || '');
  if (!out) return '';
  out = out.replace(/^(?:written\s+by|posted\s+by|by)\s+[:\-]?\s*/i, '').replace(/\s+/g, ' ').trim();
  if (out.length > 200) out = out.slice(0, 200).trim();
  return out;
}

/** 折叠文本内空白（保留单个空格）。 @param {string} s @returns {string} */
function normalizeInline(s) {
  return String(s || '').replace(/[\t\r\n\f\v\u00a0]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

/* ------------------------------------------------------------------ */
/* 正文打分与选择（Readability 风格）                                   */
/* ------------------------------------------------------------------ */

const BASE_TAG_SCORES = Object.create(null);
for (const tag of ['article', 'main']) BASE_TAG_SCORES[tag] = 10;
for (const tag of ['section', 'div']) BASE_TAG_SCORES[tag] = 5;
for (const tag of ['pre', 'td', 'blockquote', 'figure']) BASE_TAG_SCORES[tag] = 3;

const PARAGRAPH_TAGS = new Set(['p', 'pre', 'td', 'blockquote']);
const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const CANDIDATE_TAGS = new Set([
  'article', 'main', 'section', 'div', 'td', 'blockquote', 'pre', 'figure', 'body',
]);

/** 给候选元素打分（Readability 风格）。 @param {ElementNode} root */
function scoreNodes(root) {
  walkElements(root, (el) => {
    let base = BASE_TAG_SCORES[el.tag] || 0;
    if (attr(el, 'role').toLowerCase() === 'main') base += 10;
    if (attr(el, 'itemprop').toLowerCase() === 'articlebody') base += 15;
    const pos = countNameHits(el, POSITIVE_TOKENS);
    if (pos > 0) base += 25 * Math.min(pos, 2);
    if (base) el.__score = base;
    else el.__score = 0;
  });

  walkElements(root, (el) => {
    const isParagraph = PARAGRAPH_TAGS.has(el.tag);
    if (!isParagraph) return;
    const len = el.__textLen || 0;
    if (len < 25) return;
    const contentScore = 1 + Math.min(3, len / 100);
    let ancestor = el.parent;
    let depth = 0;
    while (ancestor && ancestor.type === 'element' && depth < 3) {
      const weight = depth === 0 ? 1 : depth === 1 ? 0.5 : 0.25;
      ancestor.__score = (ancestor.__score || 0) + contentScore * weight;
      ancestor = ancestor.parent;
      depth++;
    }
  });
}

/** 候选最终分：基础分经链接密度惩罚。 @param {ElementNode} el @returns {number} */
function candidateScore(el) {
  const base = el.__score || 0;
  if (base <= 0) return 0;
  const textLen = el.__textLen || 0;
  if (textLen <= 0) return 0;
  const linkDensity = (el.__linkLen || 0) / textLen;
  return base * (1 - Math.min(0.9, linkDensity));
}

/** @param {ElementNode} root @returns {ElementNode|null} */
function findTopCandidate(root) {
  let best = null;
  let bestScore = 0;
  walkElements(root, (el) => {
    if (!CANDIDATE_TAGS.has(el.tag)) return;
    const textLen = el.__textLen || 0;
    if (textLen < 25) return;
    const score = candidateScore(el);
    if (score > bestScore) {
      bestScore = score;
      best = el;
    }
  });
  if (!best) return null;
  // 文章正文过短且页面里存在更大的容器时，选择更大容器由 quality 兜底判断
  return best;
}

/**
 * 以 top 为中心，合并同层被拆分的兄弟节点（Readability 的 sibling 合并）。
 * @param {ElementNode} top
 * @returns {ElementNode[]}
 */
function selectContentNodes(top) {
  const parent = top.parent;
  if (!parent || parent.type !== 'element' || parent.tag === '#document') return [top];
  const parentText = parent.__textLen || 0;
  const topText = top.__textLen || 0;
  // top 已覆盖父容器大部分文本则不再合并兄弟，避免把侧栏/推荐位卷进来
  if (parentText <= topText * 1.6) return [top];

  const topScore = candidateScore(top);
  const threshold = Math.max(10, topScore * 0.2);
  const selected = [top];
  let added = 0;
  for (const sib of parent.children) {
    if (sib.type !== 'element' || sib === top) continue;
    if (!CANDIDATE_TAGS.has(sib.tag) && !HEADING_TAGS.has(sib.tag)) continue;
    const sibText = sib.__textLen || 0;
    if (sibText < 25) continue;
    const sibScore = candidateScore(sib);
    const sameClass = attr(top, 'class') !== '' && attr(top, 'class') === attr(sib, 'class');
    const linkDensity = (sib.__linkLen || 0) / Math.max(1, sibText);
    if ((sibScore >= threshold || sameClass) && linkDensity < 0.5 && added < 10) {
      selected.push(sib);
      added++;
    }
  }
  selected.sort((a, b) => (a.__index || 0) - (b.__index || 0));
  return selected;
}

/* ------------------------------------------------------------------ */
/* HTML 序列化（清洗后的 contentHtml）                                  */
/* ------------------------------------------------------------------ */

/** @param {string} s @returns {string} */
function escapeHtmlText(s) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\u0000/g, '');
}

/** @param {string} s @returns {string} */
function escapeHtmlAttr(s) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\u0000/g, '');
}

/**
 * 把 URL 转绝对；返回 null 表示该 URL 不安全/不可用。
 * @param {string} value
 * @param {string|undefined} baseUrl
 * @param {{allowData?:boolean}} [opts]
 * @returns {string|null}
 */
function resolveUrl(value, baseUrl, opts = {}) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  if (/^(?:javascript|vbscript):/i.test(raw)) return null;
  if (/^data:/i.test(raw)) {
    if (!opts.allowData) return null;
    return raw.length > 4000 ? null : raw;
  }
  if (/^(?:mailto|tel):/i.test(raw)) return raw;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)) {
    // 已经是绝对 URL，只接受 http(s)
    return /^https?:/i.test(raw) ? raw : null;
  }
  if (!baseUrl) return raw;
  try {
    const resolved = new URL(raw, baseUrl);
    return /^https?:$/.test(resolved.protocol) ? resolved.href : null;
  } catch {
    return raw;
  }
}

/** 取图片真实地址（兼容 lazy-load 属性）。 @param {ElementNode} el @returns {string} */
function imageSource(el) {
  const candidates = [
    attr(el, 'src'), attr(el, 'data-src'), attr(el, 'data-original'),
    attr(el, 'data-lazy-src'), attr(el, 'data-url'), attr(el, 'data-image'),
  ];
  for (const c of candidates) {
    const v = c.trim();
    if (v && !/^data:/i.test(v)) return v;
  }
  // 退化到 srcset 的第一项
  const srcset = attr(el, 'srcset');
  if (srcset) {
    const first = srcset.split(',')[0].trim().split(/\s+/)[0];
    if (first && !/^data:/i.test(first)) return first;
  }
  return '';
}

const KEEP_ATTRS = Object.freeze({
  a: ['href', 'title'],
  img: ['src', 'alt', 'title', 'width', 'height'],
  th: ['colspan', 'rowspan', 'scope'],
  td: ['colspan', 'rowspan'],
  ol: ['start'],
  pre: ['class'],
  code: ['class'],
  time: ['datetime'],
});

/**
 * 序列化选中的正文节点为清洗后的 HTML。
 * @param {ElementNode[]} nodes
 * @param {{baseUrl?:string, includeLinks?:boolean}} opts
 * @returns {string}
 */
function serializeContentHtml(nodes, opts = {}) {
  const includeLinks = opts.includeLinks !== false;
  /** @param {any} node @returns {string} */
  function ser(node) {
    if (node.type === 'text') return escapeHtmlText(node.value);
    if (node.type !== 'element') return '';
    const tag = node.tag;
    if (tag === 'a' && !includeLinks) return node.children.map(ser).join('');
    if (tag === 'img') {
      const rawSrc = imageSource(node);
      const src = resolveUrl(rawSrc, opts.baseUrl);
      if (!src) return '';
      const alt = attr(node, 'alt');
      return '<img src="' + escapeHtmlAttr(src) + '" alt="' + escapeHtmlAttr(alt) + '">';
    }
    if (tag === 'br') return '<br>';
    if (tag === 'hr') return '<hr>';
    if (VOID_TAGS.has(tag)) return '';
    if (tag === 'a') {
      const href = resolveUrl(attr(node, 'href'), opts.baseUrl);
      const inner = node.children.map(ser).join('');
      if (!href) return inner;
      const title = attr(node, 'title');
      return '<a href="' + escapeHtmlAttr(href) + '"' + (title ? ' title="' + escapeHtmlAttr(title) + '"' : '') + '>' + inner + '</a>';
    }

    const allowed = KEEP_ATTRS[tag];
    let attrsOut = '';
    if (allowed) {
      for (const name of allowed) {
        let value = attr(node, name);
        if (!value) continue;
        if (name === 'src') continue; // 已由 img 分支处理
        if (name === 'class') {
          const m = /(?:^|\s)((?:language|lang)-[\w+#-]+)/.exec(value);
          value = m ? m[1] : '';
          if (!value) continue;
        }
        if (name === 'href') {
          const resolved = resolveUrl(value, opts.baseUrl);
          if (!resolved) continue;
          value = resolved;
        }
        attrsOut += ' ' + name + '="' + escapeHtmlAttr(value) + '"';
      }
    }
    const inner = node.children.map(ser).join('');
    const safeTag = tag.replace(/[^a-z0-9]/g, '');
    if (!safeTag) return inner;
    return '<' + safeTag + attrsOut + '>' + inner + '</' + safeTag + '>';
  }

  let html = nodes.map(ser).join('');
  html = html
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return html;
}

/* ------------------------------------------------------------------ */
/* Markdown 序列化                                                      */
/* ------------------------------------------------------------------ */

const INLINE_TAGS = new Set([
  'a', 'strong', 'b', 'em', 'i', 'code', 'br', 'img', 'del', 's', 'strike',
  'sub', 'sup', 'u', 'ins', 'mark', 'small', 'abbr', 'cite', 'q', 'time',
  'span', 'font', 'bdi', 'bdo', 'var', 'samp', 'kbd', 'data', 'ruby', 'rt', 'rp',
]);

/** @param {string} s @returns {string} */
function escapeMarkdownInline(s) {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/`/g, '\\`')
    .replace(/\*/g, '\\*')
    .replace(/_/g, '\\_')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** @param {string} s @returns {string} */
function codeSpan(text) {
  const value = normalizeInline(text);
  if (!value) return '';
  const longest = (value.match(/`+/g) || ['']).reduce((a, b) => (a.length > b.length ? a : b), '');
  const fence = '`'.repeat(longest.length + 1);
  const pad = value.startsWith('`') || value.endsWith('`') ? ' ' : '';
  return fence + pad + value + pad + fence;
}

/**
 * @typedef {{baseUrl?:string, includeLinks?:boolean}} MdOptions
 */

/** @param {ElementNode} node @param {MdOptions} opts @returns {string} */
function inlineMd(node, opts) {
  if (node.type === 'text') {
    const incoming = node.value;
    // 文本节点间保留必要空格（原文有空白即可视为词间分隔）
    const collapsed = incoming.replace(/[\t\r\n\f\v\u00a0 ]+/g, ' ');
    const leading = /^[\t\r\n\f\v\u00a0 ]/.test(incoming) ? ' ' : '';
    const trailing = /[\t\r\n\f\v\u00a0 ]$/.test(incoming) ? ' ' : '';
    const core = escapeMarkdownInline(collapsed.trim());
    return leading + core + trailing;
  }
  if (node.type !== 'element') return '';
  const tag = node.tag;
  const children = node.children || [];
  if (tag === 'br') return '  \n';
  if (tag === 'img') return imageMd(node, opts, true);
  if (tag === 'a') {
    const inner = joinInline(children, opts).trim();
    const href = resolveUrl(attr(node, 'href'), opts.baseUrl);
    if (!href || opts.includeLinks === false) return inner;
    const title = attr(node, 'title');
    return '[' + (inner || href) + '](' + href + (title ? ' "' + title.replace(/"/g, '\\"') + '"' : '') + ')';
  }
  if (tag === 'code') return codeSpan(textContent(children));
  if (tag === 'strong' || tag === 'b') return wrapInline('**', children, opts);
  if (tag === 'em' || tag === 'i') return wrapInline('*', children, opts);
  if (tag === 'del' || tag === 's' || tag === 'strike') return wrapInline('~~', children, opts);
  if (tag === 'mark') return wrapInline('==', children, opts);
  return joinInline(children, opts);
}

/** @param {string} marker @param {any[]} children @param {MdOptions} opts */
function wrapInline(marker, children, opts) {
  const inner = joinInline(children, opts).trim();
  if (!inner) return '';
  return marker + inner + marker;
}

/** @param {any[]} children @param {MdOptions} opts @returns {string} */
function joinInline(children, opts) {
  let out = '';
  for (const child of children) {
    const piece = inlineMd(child, opts);
    if (!piece) continue;
    if (out && !/[\s]$/.test(out) && !/^[\s.,;:!?)\]}'"]/.test(piece)) out += ' ';
    out += piece;
  }
  return out;
}

/** @param {ElementNode} node @param {MdOptions} opts @param {boolean} inline @returns {string} */
function imageMd(node, opts, inline) {
  const src = resolveUrl(imageSource(node), opts.baseUrl);
  if (!src) return '';
  const alt = normalizeInline(attr(node, 'alt'));
  return '![' + alt.replace(/[\[\]]/g, '') + '](' + src + ')';
}

/** @param {any[]} children @param {MdOptions} opts @returns {string} */
function blockChildren(children, opts) {
  const blocks = [];
  let buffer = [];
  const flush = () => {
    const text = joinInline(buffer, opts).replace(/[ \t]+$/gm, '').trim();
    if (text) blocks.push(text);
    buffer = [];
  };
  for (const child of children) {
    if (child.type === 'text' || (child.type === 'element' && INLINE_TAGS.has(child.tag))) {
      buffer.push(child);
    } else if (child.type === 'element') {
      flush();
      const block = blockMd(child, opts);
      if (block) blocks.push(block);
    }
  }
  flush();
  return blocks.filter(Boolean).join('\n\n');
}

/** @param {ElementNode} node @param {MdOptions} opts @returns {string} */
function blockMd(node, opts) {
  if (node.type === 'text') {
    const text = normalizeInline(node.value);
    return text ? escapeMarkdownInline(text) : '';
  }
  if (node.type !== 'element') return '';
  const tag = node.tag;
  const children = node.children || [];
  if (HEADING_TAGS.has(tag)) {
    const level = Number(tag[1]) || 1;
    const text = joinInline(children, opts).trim();
    return text ? '#'.repeat(level) + ' ' + text : '';
  }
  if (tag === 'p') {
    return blockChildren(children, opts);
  }
  if (tag === 'pre') return codeBlockMd(node, opts);
  if (tag === 'blockquote') {
    const inner = blockChildren(children, opts);
    if (!inner) return '';
    return inner.split('\n').map((line) => (line ? '> ' + line : '>')).join('\n');
  }
  if (tag === 'ul' || tag === 'ol') return listMd(node, opts, 0);
  if (tag === 'table') return tableMd(node, opts);
  if (tag === 'hr') return '---';
  if (tag === 'br') return '';
  if (tag === 'img') return imageMd(node, opts, false);
  if (tag === 'figure') {
    const blocks = [];
    for (const child of children) {
      if (child.type === 'element' && child.tag === 'img') {
        const img = imageMd(child, opts, false);
        if (img) blocks.push(img);
      } else if (child.type === 'element' && child.tag === 'figcaption') {
        const cap = joinInline(child.children, opts).trim();
        if (cap) blocks.push('*' + cap + '*');
      } else {
        const b = blockChildren([child], opts);
        if (b) blocks.push(b);
      }
    }
    return blocks.join('\n\n');
  }
  if (tag === 'dl') {
    const lines = [];
    for (const child of children) {
      if (child.type !== 'element') continue;
      const inner = joinInline(child.children, opts).trim();
      if (!inner) continue;
      if (child.tag === 'dt') lines.push('**' + inner + '**');
      else if (child.tag === 'dd') lines.push(inner);
      else lines.push(inner);
    }
    return lines.join('\n');
  }
  if (INLINE_TAGS.has(tag)) return inlineMd(node, opts).trim();
  return blockChildren(children, opts);
}

/** 提取代码块文本：保留换行（<br> 与块级行容器均视为换行）。 @param {any} node @returns {string} */
function codeTextContent(node) {
  // CodeMirror 一类渲染器用 <div class="cm-line"> 表示行，行内还会有冗余 <br>；
  // 若存在行容器，则忽略 <br>，避免每行多出空行。
  let hasLineContainers = false;
  const detect = (cur) => {
    if (cur.type !== 'element') return;
    if (cur.tag === 'div' || cur.tag === 'p' || cur.tag === 'li' || cur.tag === 'tr') {
      hasLineContainers = true;
      return;
    }
    for (const child of cur.children || []) detect(child);
  };
  detect(node);
  let out = '';
  const walk = (cur) => {
    if (cur.type === 'text') { out += cur.value; return; }
    if (cur.type !== 'element') return;
    const tag = cur.tag;
    if (tag === 'br') { if (!hasLineContainers) out += '\n'; return; }
    const blockish = tag === 'div' || tag === 'p' || tag === 'li' || tag === 'tr';
    for (const child of cur.children || []) walk(child);
    if (blockish) out += '\n';
  };
  for (const child of node.children || []) walk(child);
  return out;
}

/** @param {ElementNode} node @param {MdOptions} opts @returns {string} */
function codeBlockMd(node, opts) {
  let lang = '';
  const preClass = attr(node, 'class');
  let m = /(?:language|lang)-([\w+#.-]+)/.exec(preClass);
  if (m) lang = m[1];
  const codeChild = (node.children || []).find((c) => c.type === 'element' && c.tag === 'code');
  let code = codeTextContent(codeChild || node);
  if (!lang && codeChild) {
    const cm = /(?:language|lang)-([\w+#.-]+)/.exec(attr(codeChild, 'class'));
    if (cm) lang = cm[1];
  }
  if (!lang) {
    // 常见高亮器：sp-javascript / highlight-source-js / lang-js 等
    const hint = (preClass + ' ' + (codeChild ? attr(codeChild, 'class') : '')).toLowerCase();
    const re = /(?:sp|highlight-source|brush|lang|language)[-:]([a-z0-9+#.-]+)/g;
    let hm;
    while ((hm = re.exec(hint)) !== null) {
      const mapped = mapLangAlias(hm[1]);
      if (mapped !== String(hm[1]).toLowerCase()) { lang = mapped; break; }
    }
  }
  code = code.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/\n+$/, '');
  if (!code.trim()) return '';
  const fenceChar = code.indexOf('```') === -1 ? '`' : '~';
  const fence = fenceChar.repeat(3);
  return fence + lang + '\n' + code + '\n' + fence;
}

/** @param {string} s @returns {string} */
function mapLangAlias(s) {
  const map = {
    javascript: 'js', typescript: 'ts', jsx: 'jsx', tsx: 'tsx', python: 'py',
    rust: 'rust', golang: 'go', csharp: 'cs', cpp: 'cpp', 'objective-c': 'objc',
    shell: 'bash', sh: 'bash', zsh: 'bash', html: 'html', css: 'css',
    json: 'json', yaml: 'yaml', yml: 'yaml', sql: 'sql', markdown: 'markdown',
    md: 'markdown', java: 'java', kotlin: 'kotlin', swift: 'swift', ruby: 'ruby',
    php: 'php', c: 'c', 'c++': 'cpp', plaintext: 'text', text: 'text', diff: 'diff',
    console: 'console', graphql: 'graphql', dockerfile: 'dockerfile', ini: 'ini',
  };
  const key = String(s || '').toLowerCase();
  return map[key] || key;
}

/** @param {ElementNode} node @param {MdOptions} opts @param {number} depth @returns {string} */
function listMd(node, opts, depth) {
  const ordered = node.tag === 'ol';
  const start = Number(attr(node, 'start')) || 1;
  const items = (node.children || []).filter((c) => c.type === 'element' && c.tag === 'li');
  const lines = [];
  let orderedIndex = start;
  for (const li of items) {
    const nested = [];
    const inlineChildren = [];
    for (const child of li.children || []) {
      if (child.type === 'element' && (child.tag === 'ul' || child.tag === 'ol')) nested.push(child);
      else inlineChildren.push(child);
    }
    const inline = blockChildren(inlineChildren, opts).replace(/\n\n+/g, ' ').trim();
    const marker = ordered ? orderedIndex++ + '.' : '-';
    const indent = '    '.repeat(depth);
    const first = indent + marker + ' ' + inline;
    lines.push(first);
    for (const sub of nested) {
      const subMd = listMd(sub, opts, depth + 1);
      if (subMd) lines.push(subMd);
    }
  }
  return lines.join('\n');
}

/** @param {ElementNode} node @param {MdOptions} opts @returns {string} */
function tableMd(node, opts) {
  /** @param {ElementNode} n @returns {ElementNode[]} */
  const collectRows = (n) => {
    const rows = [];
    for (const child of n.children || []) {
      if (child.type !== 'element') continue;
      if (child.tag === 'tr') rows.push(child);
      else if (child.tag === 'thead' || child.tag === 'tbody' || child.tag === 'tfoot') {
        rows.push(...collectRows(child));
      }
    }
    return rows;
  };
  const rows = collectRows(node);
  if (!rows.length) return blockChildren(node.children || [], opts);

  /** @param {ElementNode} row @returns {string[]} */
  const cellsOf = (row) => {
    const cells = [];
    for (const child of row.children || []) {
      if (child.type === 'element' && (child.tag === 'td' || child.tag === 'th')) {
        const text = blockChildren(child.children || [], opts).replace(/\n+/g, ' ').trim()
          .replace(/\|/g, '\\|');
        cells.push(text);
      }
    }
    return cells;
  };

  const header = cellsOf(rows[0]);
  const width = Math.max(header.length, ...rows.map((r) => cellsOf(r).length), 1);
  const pad = (cells) => {
    const out = cells.slice();
    while (out.length < width) out.push('');
    return out;
  };
  const lines = [];
  lines.push('| ' + pad(header).join(' | ') + ' |');
  lines.push('| ' + new Array(width).fill('---').join(' | ') + ' |');
  for (let r = 1; r < rows.length; r++) {
    const cells = cellsOf(rows[r]);
    if (!cells.length) continue;
    lines.push('| ' + pad(cells).join(' | ') + ' |');
  }
  return lines.join('\n');
}

/** 归一化 markdown：压缩多余空行、去行尾空白、去掉空码围栏残留。 @param {string} md */
function normalizeMarkdown(md) {
  return String(md || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+|\n+$/g, '')
    .trim();
}

/**
 * HTML → Markdown（正文转换；也会剔除 script/style/footer 等噪声）。
 * @param {string} html
 * @param {MdOptions} [options] baseUrl 用于相对 URL 转绝对；includeLinks=false 时链接退化为文本。
 * @returns {string}
 */
export function htmlToMarkdown(html, options = {}) {
  const root = parseHtml(html || '');
  indexNodes(root);
  computeStats(root);
  stripJunk(root);
  const body = findBody(root);
  const md = blockChildren(body.children || [], {
    baseUrl: options.baseUrl,
    includeLinks: options.includeLinks,
  });
  return normalizeMarkdown(md);
}

/** 找到 body 元素；没有则返回根。 @param {ElementNode} root @returns {ElementNode} */
function findBody(root) {
  let body = null;
  walkElements(root, (el) => {
    if (!body && el.tag === 'body') body = el;
  });
  return body || root;
}

/* ------------------------------------------------------------------ */
/* Markdown → 纯文本                                                    */
/* ------------------------------------------------------------------ */

/**
 * 把 Markdown 粗略还原为纯文本（用于 text 字段与 Obscura markdown 兜底）。
 * @param {string} md
 * @returns {string}
 */
export function markdownToText(md) {
  const lines = String(md || '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let inFence = false;
  for (let line of lines) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      out.push(line);
      continue;
    }
    // 表格分隔行
    if (/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line)) continue;
    if (/^\s*\|/.test(line)) {
      const cells = line.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split(/(?<!\\)\|/)
        .map((c) => c.trim().replace(/\\\|/g, '|'));
      out.push(cells.join(' | '));
      continue;
    }
    if (/^\s*-{3,}\s*$/.test(line)) { out.push(''); continue; }
    line = line.replace(/^\s*>\s?/, '');
    line = line.replace(/^\s*(?:[-+*]|\d+\.)\s+/, '');
    line = line.replace(/!\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, '$1');
    line = line.replace(/\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, '$1');
    line = line.replace(/`{1,3}([^`]*)`{1,3}/g, '$1');
    line = line.replace(/\*\*([^*]+)\*\*/g, '$1');
    line = line.replace(/__([^_]+)__/g, '$1');
    line = line.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1$2');
    line = line.replace(/(^|[^_])_([^_\n]+)_/g, '$1$2');
    line = line.replace(/~~([^~]+)~~/g, '$1');
    line = line.replace(/==([^=]+)==/g, '$1');
    line = line.replace(/^#{1,6}\s+/, '');
    line = line.replace(/\\([\\`*_[\]<>#+\-.!])/g, '$1');
    out.push(line);
  }
  const text = out.join('\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return decodeHtmlEntities(text);
}

/* ------------------------------------------------------------------ */
/* 词数统计                                                             */
/* ------------------------------------------------------------------ */

const CJK_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/g;

/**
 * 词数：拉丁词按空格切分，CJK 汉字/假名/谚文按字符计数。
 * @param {string} text
 * @returns {number}
 */
export function countWords(text) {
  const s = String(text || '');
  const cjk = (s.match(CJK_RE) || []).length;
  const latin = s.replace(CJK_RE, ' ').match(/[A-Za-z0-9\u00c0-\u024f'’-]+/g);
  return cjk + (latin ? latin.length : 0);
}

/* ------------------------------------------------------------------ */
/* 主入口                                                               */
/* ------------------------------------------------------------------ */

/**
 * @typedef {object} ExtractResult
 * @property {string} [title]
 * @property {string} [byline]
 * @property {string} [siteName]
 * @property {string} [publishedAt]
 * @property {string} [lang]
 * @property {string} contentHtml 清洗后的正文 HTML
 * @property {string} text        正文纯文本
 * @property {string} markdown    正文 Markdown
 * @property {number} wordCount
 * @property {number} quality     0..1
 */

/**
 * 从 HTML 中提取正文（Readability 风格）。
 * @param {string} html 原始 HTML
 * @param {{url?:string, includeLinks?:boolean}} [options]
 *   url 用于相对链接/图片转绝对；includeLinks=false 时 Markdown 中链接退化为纯文本。
 * @returns {ExtractResult}
 */
export function extractArticle(html, options = {}) {
  const source = typeof html === 'string' ? html : String(html || '');
  const baseUrl = options.url || '';
  const root = parseHtml(source);
  indexNodes(root);
  const meta = extractMetadata(root, baseUrl);
  const body = findBody(root);

  stripJunk(root);
  computeStats(root);
  pruneJunkContainers(body);
  computeStats(body);
  scoreNodes(body);

  const top = findTopCandidate(body);
  let nodes;
  if (top) {
    nodes = selectContentNodes(top);
  } else {
    nodes = [body];
  }
  // 防止选中节点全部被剪掉
  if (!nodes.length || nodes.every((n) => (n.__textLen || 0) === 0 && !containsMedia(n))) {
    nodes = [body];
  }

  const contentHtml = serializeContentHtml(nodes, {
    baseUrl,
    includeLinks: options.includeLinks !== false,
  });
  const markdown = normalizeMarkdown(blockChildren(nodes, {
    baseUrl,
    includeLinks: options.includeLinks !== false,
  }));
  const text = markdownToText(markdown);

  const contentTextLen = nodes.reduce((sum, n) => sum + (n.__textLen || 0), 0);
  const bodyTextLen = body.__textLen || 0;
  const ratio = bodyTextLen > 0 ? Math.min(1, contentTextLen / bodyTextLen) : 0;
  const lengthScore = Math.min(1, contentTextLen / 1500);
  const contentLinkLen = nodes.reduce((sum, n) => sum + (n.__linkLen || 0), 0);
  const linkDensity = contentTextLen > 0 ? Math.min(1, contentLinkLen / contentTextLen) : 0;
  const quality = clamp01((0.5 * ratio + 0.5 * lengthScore) * (1 - 0.5 * linkDensity));

  /** @type {ExtractResult} */
  const result = {
    contentHtml,
    text,
    markdown,
    wordCount: countWords(text),
    quality,
  };
  if (meta.title) result.title = meta.title;
  if (meta.byline) result.byline = meta.byline;
  if (meta.siteName) result.siteName = meta.siteName;
  if (meta.publishedAt) result.publishedAt = meta.publishedAt;
  if (meta.lang) result.lang = meta.lang;
  return result;
}

/** @param {number} n @returns {number} */
function clamp01(n) {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, Math.round(n * 10000) / 10000));
}
