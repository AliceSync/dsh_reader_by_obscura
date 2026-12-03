# Obscura reader

Reads a page as clean Markdown and falls back to the [Obscura](https://github.com/h4ckf0r0day/obscura) headless browser when a site blocks direct requests. Direct HTTP runs first, through your configured proxy.

- Registers the `obscura-reader` provider for `ctx.web`; `web_fetch` uses it once selected.
- Configure the proxy, output limit, timeouts, strategy and fallback quality on this page or the row's **Configure** page.
- Requires DeepSeek Harness with the Web GUI and Node.js 20+. Obscura is optional and installed separately from its official releases (Apache-2.0).
- License: MIT. No third-party code is bundled; see `THIRD_PARTY_NOTICES.md` and `README.md`.
