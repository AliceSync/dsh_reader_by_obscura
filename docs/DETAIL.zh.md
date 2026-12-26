# Obscura 网页读取

把网页读取为干净的 Markdown；站点拦截直连时，自动回退到 [Obscura](https://github.com/h4ckf0r0day/obscura) 无头浏览器重试。优先通过 HTTP 请求页面，代理设置也适用于 Obscura。

- 为 `ctx.web` 注册 `obscura-reader` 提供者；选中后内置 `web_fetch` 使用本插件。
- 在本页或该行的 **Configure** 页配置代理、输出上限、超时、策略与回退阈值。
- 需要带 Web GUI 的 DeepSeek Harness 与 Node.js 20+。Obscura 可选，需从官方 Release 单独安装（Apache-2.0）。
- 许可证：MIT。不捆绑任何第三方代码；详见 `THIRD_PARTY_NOTICES.md` 与 `README.md`。
