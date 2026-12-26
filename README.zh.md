# dsh-obscura-reader（中文）

[English](README.md) | 中文

DeepSeek Harness 插件：用 Readability 风格提取网页正文并输出干净的 Markdown，站点拦截直连时回退到 [Obscura](https://github.com/h4ckf0r0day/obscura) 无头浏览器。优先通过 HTTP 请求页面，代理设置也适用于 Obscura。

## 功能

- **正文输出**：对正文打分、清洗并转成 Markdown（标题、列表、代码、引用、图片、表格）。
- **反爬兜底**：Cloudflare、验证码、`403`/`429`、同意墙、纯 JS 空壳页改用 Obscura 重试。
- **代理**：直连抓取与 Obscura 子进程都支持 HTTP/HTTPS/SOCKS5/SOCKS5H。
- **零运行时依赖**：只用 Node.js 内置模块，无 DOM 库、无构建步骤。
- **控制界面**：Plugins 页面上的 bundle 配置区与该行的 **Configure** 页。

## 环境要求

- 带 Web GUI 的 DeepSeek Harness（使用官方 `ctx.web`、`ctx.webServer`、`ctx.configEditor` API）。
- Node.js 20 或更高版本。
- 可选：官方 Obscura 二进制，Apache-2.0，需单独安装（见下）。

## 安装 Obscura

只使用官方发布：<https://github.com/h4ckf0r0day/obscura/releases>，并用 `SHA256SUMS` 校验：

```bash
VERSION=v0.2.8   # 最新版本
curl -LO "https://github.com/h4ckf0r0day/obscura/releases/download/${VERSION}/obscura-x86_64-linux.tar.gz"
curl -LO "https://github.com/h4ckf0r0day/obscura/releases/download/${VERSION}/SHA256SUMS"
sha256sum -c <(grep 'obscura-x86_64-linux.tar.gz' SHA256SUMS)
tar xzf obscura-x86_64-linux.tar.gz
install -m 755 obscura obscura-worker ~/.local/bin/
```

ARM64 用 `aarch64-linux` 包，macOS 用 `macos` 包；需要反检测时用 `-stealth` 变体。插件查找顺序：面板 **Binary path** → `OBSCURA_PATH`/`OBSCURA_BIN` → `PATH` → `~/.local/bin/obscura` 等常见位置。

## 安装插件

**Web 界面**：**Plugins → Add plugin**，填写本目录的绝对路径（或 Git 地址），安装后 **Enable now**。

**命令行**：

```bash
dsh plugin add /absolute/path/to/dsh-obscura-reader
```

**Discover（可选）**：在 **Plugins → Discover → Add index source** 添加 `https://raw.githubusercontent.com/AliceSync/dsh_search_by_obscura/main/plugin-index.json`，即可同时列出两个 Obscura 插件。


## 打包与发布

打包是手动执行的，且一定发布 GitHub Release；不会在 push 或 pull request 时触发，也不会运行测试。

1. 发布新版本前先在 `package.json` 改好 `version`。
2. **Actions → Package plugin → Run workflow**：
   - `tag` 留空则使用 `v<version>`；该 tag 已存在就直接按该 tag 打包，不存在就用所选分支/提交的最新代码创建它；
   - 或填写 tag：已存在就按该 tag 打包，不存在就用所选的最新代码创建它。
3. 运行结束后上传 `dsh-obscura-*.tgz` 与 `SHA256SUMS.txt` 作为 artifact，并创建/更新同名 GitHub Release，附上同样文件。
4. DSH 中用 **Plugins → Add plugin** 填 Release 附件 URL 或下载后的 `.tgz` 路径即可安装。

该 tarball 是 `npm pack` 包，不是源码 ZIP；工作流发布前会检查其中包含 `dsh.bundle.patch`、Web 客户端、locale 与图标。

## 控制界面

打开 **Plugins → dsh-obscura-reader** 查看 bundle 页面上的配置区，或该行的 **Configure** 页。插件自身配置按约定位于 Plugins 页面，而不是 Settings。

面板可配置代理、输出上限、超时、策略与回退阈值，检测 Obscura 二进制，并运行 **测试抓取**。**Use Obscura reader** 通过 Harness 的 `web` 设置表单写入 `web.fetchProvider`（与官方 Web search 页面同一机制）。宿主提供官方服务时，**Restore DeepSeek fetch** 写回 `deepseek-fetch-api`。

## 配置项

标准 DSH 上，代理留空时插件直连。在提供全局代理的发行版中，留空时遵循宿主代理和直连列表。填写插件代理后，HTTP 请求和 Obscura 都使用该代理，包括重定向时的请求，忽略宿主直连列表。

代理地址示例为 `http://127.0.0.1:7890` 或 `socks5h://127.0.0.1:1080`。端口范围为 1–65535，不支持路径、查询串或片段。Obscura 子进程会清空代理环境变量。显式代理通过 `--proxy` 传入，含凭据的地址可能被有权查看进程参数的用户看到。

| 字段 | 默认值 | 含义 |
| --- | --- | --- |
| `proxy` | 空 | 可选的 HTTP、HTTPS、SOCKS5 或 SOCKS5H 代理地址。 |
| `obscuraPath` | 空 | 显式指定 Obscura 二进制路径。 |
| `stealth` | `true` | Obscura 使用 `--stealth`。 |
| `obscuraTimeoutSeconds` | `20` | Obscura 单页超时（5–120 秒）。 |
| `timeoutMs` | `12000` | 直连抓取超时（1–120 秒）。 |
| `maxChars` | `200000` | 返回的最大字符数，超出截断。 |
| `mode` | `auto` | `auto` / `direct-only` / `obscura-only`。 |
| `fallbackQuality` | `0.35` | 正文质量低于此值时回退 Obscura（0–1）。 |
| `userAgent` | 空 | 自定义 User-Agent；空=桌面 Chrome UA。 |

## 抓取流程

1. 先直连抓取；`text`/JSON 直接返回。
2. HTML 先检测是否挑战页，再做正文提取与质量打分。
3. 被拦截、空壳或质量低于 `fallbackQuality` 时用 Obscura（`--dump markdown`）重抓。
4. 输出按 `maxChars` 截断；非 2xx 状态作为数据返回，不抛异常。

## 实测

官方 Obscura v0.2.8 + HTTP 代理（2026-12-02，Node 26）：

| 页面 | 来源 | 状态 | 正文质量 | 词数 | 耗时 |
| --- | --- | --- | --- | --- | --- |
| example.com | obscura（短正文兜底） | 200 | 0.55 | 122 | 2.8 s |
| BBC 新闻 | direct | 200 | 0.996 | 561 | 1.3 s |
| React 文档 | direct | 200 | 0.990 | 2112 | 1.1 s |
| Excalidraw（SPA 空壳） | obscura（空壳兜底） | 200 | — | 83 | 7.5 s |
| G2（Cloudflare） | direct（被拦截，兜底也被拦截） | 403 | 0.51 | 8 | 9.6 s |

离线单测 133 个（`node --test`）。

## 限制

- 不解析 PDF、图片与二进制内容；只处理 HTML 与文本页面。
- Cloudflare 硬挑战无法保证绕过；被拦截时返回直连结果与诊断信息。
- 纯 Obscura 抓取时 `statusCode = 0`，因为 CLI 不暴露 HTTP 状态码。

## 开源标注与许可证

- **Obscura** — <https://github.com/h4ckf0r0day/obscura>，Apache-2.0。它是可选的外部可执行文件，由用户安装；本包既不分发也不修改它，不包含其代码。
- **DeepSeek Harness** — <https://github.com/deepseek-ai/deepseek-harness>，MIT。本插件只使用其文档化的扩展点，未复制其源码。
- **React** — MIT，由 Harness Web 客户端在运行时提供，本包不分发。
- **Node.js** — 仅作为运行时使用；插件只使用内置模块。

本包采用 MIT 许可证（见 [LICENSE](LICENSE)）；完整声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

## 开发

```bash
node --check index.js client.js src/*.js
node --test                 # 离线单测
node scripts/live-reader.mjs     # 联网探测；读取 OBSCURA_PROXY / OBSCURA_PATH
```

`index.js` 注册宿主插件与路由；`client.js` 是浏览器面板；`src/` 包含零依赖代理客户端、Obscura 封装、HTML 提取、反爬检测、读取编排、配置与控制路由。
