# Reader 解析回归夹具（fixtures）

这些 HTML 是 2026-12-02 通过代理 `http://192.168.8.1:8889`、使用桌面 Chrome UA
（`curl -x ... -A '<Chrome UA>' --compressed`）抓取的真实页面，用于**离线**单测与回归。
所有夹具均 < 1MB。页面内容会随线上更新而变化，测试断言只依赖页面中稳定的结构/文案。

| 文件 | 来源 URL | 大小 | 用途 |
| --- | --- | --- | --- |
| `wikipedia-readability.html` | https://en.wikipedia.org/wiki/Readability | 358,673 B | 长文/表格/图片/大量链接、`<style>` 混入正文、title 带站点后缀 |
| `bbc-article.html` | https://www.bbc.com/news/articles/cj5y12ge4rd3o | 300,651 B | Next.js 新闻文章：JSON-LD 元数据、byline、`article:published_time`、正文容器 |
| `react-learn.html` | https://react.dev/learn | 245,584 B | 文档页：React Server Component flight 数据、CodeMirror 行容器代码块、GFM 表格/图片 |
| `glassdoor-403.html` | https://www.glassdoor.com/ | 11,696 B | 真实 403 反爬拦截页（人机验证/安全提示） |
| `g2-403.html` | https://www.g2.com/ | 1,880 B | 真实 403 拦截页（`Please enable JS and disable any ad blocker`） |
| `telegram-shell.html` | https://web.telegram.org/ | 1,587 B | 真实 SPA 空壳页（`<div ng-view>` + script，无可见文本） |

说明：

- 文件保存的是 **解压后** 的响应正文，因此大于 `curl` 报告的 `size_download`。
- 重抓命令示例：

```bash
UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
curl -sS -x http://192.168.8.1:8889 -A "$UA" --compressed \
  -o obscura-plugins/dev/reader/fixtures/wikipedia-readability.html \
  https://en.wikipedia.org/wiki/Readability
```

- 夹具内容只用于解析测试，不代表对站点内容的再分发许可；请勿提交到公开产物。
