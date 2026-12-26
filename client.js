/**
 * Browser half of `dsh-obscura-reader`.
 *
 * Registers the bundle and row configuration panels in Plugins.
 * The panel calls /api/obscura-reader on the same origin and uses `react` plus host theme tokens.
 */
window.__ModuleLoader__.load({
  id: 'dsh-obscura-reader',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'obscuraReader'
    // 使用页面相对地址，兼容直接打开和网关的 /dsh/ 子路径。
    const API = './api/obscura-reader'
    const ROW_KEY = 'dsh-obscura-reader#obscura-reader'

    const en = {
      title: 'Obscura reader',
      intro: 'Read a page as clean Markdown. Blocked or script-only pages fall back to Obscura.',
      providerTitle: 'Fetch provider',
      pinned: 'Active provider',
      auto: 'Auto (single provider)',
      providerUnavailable: 'Provider switching needs the Harness settings service.',
      providerRefused: 'The provider switch was refused. Check that the profile configuration is writable.',
      useMine: 'Use Obscura reader',
      restoreOfficial: 'Restore DeepSeek fetch',
      providerHint: 'Pins the Harness web service to this fetch provider; the web_fetch tool then runs through it.',
      obscuraTitle: 'Obscura engine',
      found: 'Found',
      on: 'on',
      missing: 'Not found',
      obscuraPath: 'Binary path (optional)',
      obscuraPathHint: 'Empty = detect OBSCURA_PATH, then PATH and ~/.local/bin/obscura.',
      recheck: 'Re-check',
      netTitle: 'Network and limits',
      proxy: 'HTTP / SOCKS proxy',
      hostProxyHint: 'Leave blank to use the host proxy and bypass list. A plugin proxy overrides both, including for Obscura.',
      proxyHint: 'Empty = direct connection. Example: http://127.0.0.1:7890 or socks5h://127.0.0.1:1080.',
      timeoutMs: 'Direct timeout (ms)',
      maxChars: 'Maximum output characters',
      userAgent: 'Custom User-Agent',
      userAgentHint: 'Empty = built-in desktop Chrome UA.',
      extractTitle: 'Extraction',
      mode: 'Strategy',
      modeAuto: 'Direct first, then Obscura',
      modeDirect: 'Direct only',
      modeObscura: 'Obscura only',
      stealth: 'Obscura stealth mode',
      stealthHint: 'Recommended. Anti-fingerprinting plus tracker blocking.',
      obscuraTimeout: 'Obscura page timeout (s)',
      fallbackQuality: 'Extraction quality threshold',
      fallbackQualityHint: 'Below this score the page falls back to Obscura (0–1).',
      save: 'Save',
      saving: 'Saving…',
      saved: 'Saved. The plugin reloads with the new configuration.',
      saveFailed: 'Save failed',
      testTitle: 'Test fetch',
      testHint: 'Fetch one URL with the saved configuration and show extraction statistics.',
      testPlaceholder: 'URL, e.g. https://example.com',
      runTest: 'Fetch',
      testing: 'Fetching…',
      source: 'Source',
      status: 'Status',
      words: 'Words',
      chars: 'Characters',
      elapsed: 'Elapsed',
      titleLabel: 'Title',
      preview: 'Markdown preview',
      diagnostics: 'Diagnostics',
      error: 'Error',
      loading: 'Loading configuration…',
      reload: 'Reload',
      direct: 'Direct',
      obscura: 'Obscura',
    }

    const zh = {
      title: 'Obscura 网页读取',
      intro: '把网页读取为干净的 Markdown。被拦截或纯脚本页回退 Obscura。',
      providerTitle: '抓取提供者',
      pinned: '当前生效',
      auto: '自动（仅注册了一个时）',
      providerUnavailable: '切换提供者需要 Harness 的 settings 服务。',
      providerRefused: '提供者切换被拒绝，请检查 profile 配置是否可写。',
      useMine: '使用 Obscura 读取',
      restoreOfficial: '恢复 DeepSeek 抓取',
      providerHint: '把 Harness 的 web 服务固定到本抓取提供者；之后 web_fetch 工具会走这里。',
      obscuraTitle: 'Obscura 引擎',
      found: '已找到',
      on: '开启',
      missing: '未找到',
      obscuraPath: '二进制路径（可选）',
      obscuraPathHint: '留空时依次检测 OBSCURA_PATH、PATH、~/.local/bin/obscura。',
      recheck: '重新检测',
      netTitle: '网络与限额',
      proxy: 'HTTP / SOCKS 代理',
      hostProxyHint: '留空遵循宿主的代理和直连列表。填写后，本插件及 Obscura 均使用指定代理，忽略宿主的直连列表。',
      proxyHint: '留空表示直连。示例：http://127.0.0.1:7890 或 socks5h://127.0.0.1:1080。',
      timeoutMs: '直连超时（毫秒）',
      maxChars: '输出最大字符数',
      userAgent: '自定义 User-Agent',
      userAgentHint: '留空使用内置桌面 Chrome UA。',
      extractTitle: '正文提取',
      mode: '抓取策略',
      modeAuto: '直连优先，失败回退 Obscura',
      modeDirect: '仅直连',
      modeObscura: '仅 Obscura',
      stealth: 'Obscura 隐身模式',
      stealthHint: '推荐开启：反指纹 + 跟踪器拦截。',
      obscuraTimeout: 'Obscura 单页超时（秒）',
      fallbackQuality: '提取质量阈值',
      fallbackQualityHint: '正文质量低于该值时回退 Obscura（0–1）。',
      save: '保存',
      saving: '保存中…',
      saved: '已保存，插件正在按新配置重载。',
      saveFailed: '保存失败',
      testTitle: '测试抓取',
      testHint: '使用已保存的配置抓取一个 URL，并展示提取统计。',
      testPlaceholder: 'URL，例如 https://example.com',
      runTest: '抓取',
      testing: '抓取中…',
      source: '来源',
      status: '状态',
      words: '词数',
      chars: '字符数',
      elapsed: '耗时',
      titleLabel: '标题',
      preview: 'Markdown 预览',
      diagnostics: '诊断',
      error: '错误',
      loading: '正在读取配置…',
      reload: '重新加载',
      direct: '直连',
      obscura: 'Obscura',
    }

    function langOf() {
      const raw = (typeof document !== 'undefined' && document.documentElement && document.documentElement.lang) || (typeof navigator !== 'undefined' && navigator.language) || 'zh'
      return /^zh/i.test(raw) ? 'zh' : 'en'
    }

    const css = `
.obsx-r-root{box-sizing:border-box;width:100%;max-width:820px;color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;display:flex;flex-direction:column;gap:16px}
.obsx-r-head h2{font-size:18px;font-weight:500;line-height:26px;margin:0}
.obsx-r-head p{color:var(--dsw-alias-label-secondary);margin:6px 0 0}
.obsx-r-card{border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-layer-1);padding:14px 16px;display:flex;flex-direction:column;gap:12px}
.obsx-r-card h3{font-size:13.5px;font-weight:600;line-height:20px;margin:0}
.obsx-r-row{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}
.obsx-r-row>label{color:var(--dsw-alias-label-secondary);flex:0 0 auto;min-width:140px}
.obsx-r-field{display:flex;flex-direction:column;gap:4px;flex:1 1 260px;min-width:0}
.obsx-r-hint{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;margin:0}
.obsx-r-input{box-sizing:border-box;height:32px;border:0.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-3);color:var(--dsw-alias-label-primary);font:inherit;padding:0 10px;min-width:0}
.obsx-r-input:focus{outline:none;border-color:var(--dsw-alias-state-business-primary);box-shadow:inset 0 0 0 0.5px var(--dsw-alias-state-business-primary)}
.obsx-r-btn{border:0.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-md);height:30px;padding:0 12px;font:inherit;font-size:12.5px;cursor:pointer;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);white-space:nowrap;flex:0 0 auto}
.obsx-r-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.obsx-r-btn:disabled{opacity:.5;cursor:default}
.obsx-r-btn-primary{background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-state-business-primary));border-color:transparent;color:var(--dsw-alias-label-primary-foreground,#fff)}
.obsx-r-badge{display:inline-flex;align-items:center;border-radius:999px;padding:0 8px;height:20px;font-size:11.5px;background:var(--dsw-alias-bg-layer-3);color:var(--dsw-alias-label-secondary)}
.obsx-r-badge[data-tone=ok]{background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 12%,transparent);color:var(--dsw-alias-state-success-secondary)}
.obsx-r-badge[data-tone=bad]{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent);color:var(--dsw-alias-state-error-primary)}
.obsx-r-select{box-sizing:border-box;height:32px;border:0.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-3);color:var(--dsw-alias-label-primary);font:inherit;padding:0 8px}
.obsx-r-check{display:flex;align-items:center;gap:8px}
.obsx-r-check input{accent-color:var(--dsw-alias-brand-primary);margin:0}
.obsx-r-status{font-size:12.5px;margin:0;display:flex;align-items:center;gap:8px}
.obsx-r-status[data-tone=ok]{color:var(--dsw-alias-state-success-secondary)}
.obsx-r-status[data-tone=bad]{color:var(--dsw-alias-state-error-primary)}
.obsx-r-status[data-tone=warn]{color:var(--dsw-alias-state-warn-primary)}
.obsx-r-stats{display:flex;gap:16px;flex-wrap:wrap;margin:0}
.obsx-r-stats div{display:flex;flex-direction:column;gap:2px}
.obsx-r-stats dt{color:var(--dsw-alias-label-tertiary);font-size:11.5px}
.obsx-r-stats dd{margin:0;font-size:13px;font-variant-numeric:tabular-nums}
.obsx-r-preview{white-space:pre-wrap;overflow-wrap:anywhere;max-height:260px;overflow:auto;background:var(--dsw-alias-bg-layer-2);border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);padding:10px 12px;margin:0;font-size:12px;line-height:18px}
.obsx-r-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.obsx-r-mono{font-family:var(--dsw-font-mono,ui-monospace,SFMono-Regular,Menlo,monospace);overflow-wrap:anywhere}
`

    function tOf(props, key, fallback) {
      const t = props && typeof props.t === 'function' ? props.t : null
      if (t !== null) {
        const value = t(key)
        if (typeof value === 'string' && value !== key) return value
      }
      return fallback
    }

    async function request(path, options) {
      const response = await fetch(API + path, {
        credentials: 'same-origin',
        cache: 'no-store',
        ...options,
        headers: {
          accept: 'application/json',
          ...(options && options.body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...((options && options.headers) || {}),
        },
      })
      let payload
      try {
        payload = await response.json()
      } catch {
        payload = { ok: false, message: `HTTP ${response.status}` }
      }
      if (!response.ok && payload && payload.message === undefined) payload.message = `HTTP ${response.status}`
      return { status: response.status, payload }
    }

    function LabeledRow(props) {
      return h('div', { className: 'obsx-r-row' }, [
        h('label', { key: 'l' }, props.label),
        h('div', { className: 'obsx-r-field' }, props.children),
      ])
    }

    function TextInput(props) {
      return h('input', {
        className: 'obsx-r-input',
        type: 'text',
        value: props.value,
        placeholder: props.placeholder,
        spellCheck: false,
        onChange: (event) => props.onChange(event.target.value),
      })
    }

    function NumberInput(props) {
      return h('input', {
        className: 'obsx-r-input',
        type: 'number',
        min: props.min,
        max: props.max,
        step: props.step,
        value: props.value,
        onChange: (event) => props.onChange(Number(event.target.value)),
      })
    }

    function ReaderPanel(props) {
      const t = (key, fallback) => tOf(props, key, fallback)
      const [state, setState] = React.useState({ phase: 'loading', status: null, error: null })
      const [draft, setDraft] = React.useState(null)
      const [save, setSave] = React.useState({ phase: 'idle', message: '' })
      const [probe, setProbe] = React.useState({ phase: 'idle', url: '', result: null, error: null })
      const [switchState, setSwitchState] = React.useState({ busy: false, message: '' })
      const providerForm = props.providerForm || null
      const pinnedOf = React.useCallback(() => {
        if (!providerForm) return null
        const snapshot = providerForm.getSnapshot()
        return (snapshot && snapshot.value && snapshot.value.fetchProvider) || null
      }, [providerForm])
      const [pinned, setPinned] = React.useState(pinnedOf)
      React.useEffect(() => {
        if (!providerForm) return undefined
        const sync = () => setPinned(pinnedOf())
        sync()
        return providerForm.subscribe(sync)
      }, [providerForm, pinnedOf])

      const load = React.useCallback(async () => {
        setState({ phase: 'loading', status: null, error: null })
        try {
          const { payload } = await request('', { method: 'GET' })
          if (payload && payload.ok) {
            setState({ phase: 'ready', status: payload, error: null })
            setDraft({ ...payload.config })
          } else {
            setState({ phase: 'error', status: null, error: (payload && payload.message) || 'failed to read configuration' })
          }
        } catch (cause) {
          setState({ phase: 'error', status: null, error: cause instanceof Error ? cause.message : String(cause) })
        }
      }, [])

      React.useEffect(() => {
        load()
      }, [load])

      const config = draft
      const setField = (name, value) => setDraft((previous) => ({ ...previous, [name]: value }))

      const saveConfig = async () => {
        setSave({ phase: 'saving', message: '' })
        try {
          const { payload } = await request('/config', { method: 'POST', body: JSON.stringify({ config }) })
          if (payload && payload.ok) {
            setSave({ phase: 'saved', message: t('saved', 'Saved.') })
            setDraft({ ...payload.config })
          } else {
            setSave({ phase: 'error', message: (payload && payload.message) || t('saveFailed', 'Save failed') })
          }
        } catch (cause) {
          setSave({ phase: 'error', message: cause instanceof Error ? cause.message : String(cause) })
        }
      }

      const runProbe = async () => {
        if (probe.url.trim() === '') return
        setProbe((previous) => ({ ...previous, phase: 'testing', result: null, error: null }))
        try {
          const { payload } = await request('/test', { method: 'POST', body: JSON.stringify({ url: probe.url }) })
          if (payload && payload.ok) setProbe((previous) => ({ ...previous, phase: 'done', result: payload, error: null }))
          else setProbe((previous) => ({ ...previous, phase: 'done', result: null, error: (payload && (payload.error || payload.message)) || 'fetch failed' }))
        } catch (cause) {
          setProbe((previous) => ({ ...previous, phase: 'done', result: null, error: cause instanceof Error ? cause.message : String(cause) }))
        }
      }

      const activate = async (provider) => {
        if (!providerForm) {
          setSwitchState({ busy: false, message: t('providerUnavailable', 'Provider switching needs the Harness settings service.') })
          return
        }
        setSwitchState({ busy: true, message: '' })
        try {
          const snapshot = providerForm.getSnapshot()
          const accepted = await providerForm.mutate([{ op: 'set', path: ['fetchProvider'], value: provider }], snapshot.revision)
          if (accepted) {
            setPinned(provider)
            setSwitchState({ busy: false, message: `${t('pinned', 'Active provider')}: ${provider}` })
          } else {
            setSwitchState({ busy: false, message: t('providerRefused', 'The provider switch was refused.') })
          }
        } catch (cause) {
          setSwitchState({ busy: false, message: cause instanceof Error ? cause.message : String(cause) })
        }
      }

      const recheckObscura = async () => {
        try {
          const { payload } = await request('/obscura-status', { method: 'GET' })
          if (payload && payload.ok) {
            setState((previous) => ({
              ...previous,
              status: previous.status ? { ...previous.status, obscura: payload.obscura } : previous.status,
            }))
          }
        } catch {
          // Retried by the next status load.
        }
      }

      if (state.phase === 'loading') {
        return h('div', { className: 'obsx-r-root' }, [h('style', { key: 's' }, css), h('p', { key: 'l', className: 'obsx-r-hint' }, t('loading', 'Loading configuration…'))])
      }
      if (state.phase === 'error') {
        return h('div', { className: 'obsx-r-root' }, [
          h('style', { key: 's' }, css),
          h('p', { key: 'e', className: 'obsx-r-status', 'data-tone': 'bad' }, `${t('error', 'Error')}: ${state.error}`),
          h('div', { key: 'a' }, h('button', { className: 'obsx-r-btn', onClick: load }, t('reload', 'Reload'))),
        ])
      }

      const status = state.status
      const { restoreProvider, globalProxy } = status.policy || {}
      const obscura = status.obscura || { found: false, error: null, path: null, version: null }
      const lang = langOf()

      return h('div', { className: 'obsx-r-root' }, [
        h('style', { key: 's' }, css),
        h('div', { key: 'head', className: 'obsx-r-head' }, [
          h('h2', { key: 't' }, t('title', 'Obscura reader')),
          h('p', { key: 'i' }, t('intro', 'Read a page as clean Markdown.')),
        ]),
        h('section', { key: 'provider', className: 'obsx-r-card' }, [
          h('div', { key: 'h', className: 'obsx-r-row' }, [
            h('h3', { key: 't' }, t('providerTitle', 'Fetch provider')),
            h('span', { key: 'b', className: 'obsx-r-badge', 'data-tone': pinned === 'obscura-reader' ? 'ok' : undefined }, `${t('pinned', 'Active provider')}: ${pinned || t('auto', 'Auto')}`),
          ]),
          h('p', { key: 'hint', className: 'obsx-r-hint' }, t('providerHint', '')),
          h('div', { key: 'a', className: 'obsx-r-actions' }, [
            h('button', { key: 'use', className: 'obsx-r-btn obsx-r-btn-primary', disabled: switchState.busy, onClick: () => activate('obscura-reader') }, t('useMine', 'Use Obscura reader')),
            restoreProvider ? h('button', { key: 'restore', className: 'obsx-r-btn', disabled: switchState.busy, onClick: () => activate(restoreProvider) }, t('restoreOfficial', 'Restore DeepSeek fetch')) : null,
          ]),
          switchState.message === '' ? null : h('p', { key: 'm', className: 'obsx-r-status', 'data-tone': 'warn' }, switchState.message),
        ]),
        h('section', { key: 'obscura', className: 'obsx-r-card' }, [
          h('div', { key: 'h', className: 'obsx-r-row' }, [
            h('h3', { key: 't' }, t('obscuraTitle', 'Obscura engine')),
            h('span', { key: 'b', className: 'obsx-r-badge', 'data-tone': obscura.found ? 'ok' : 'bad' }, obscura.found ? t('found', 'Found') : t('missing', 'Not found')),
          ]),
          obscura.found
            ? h('p', { key: 'v', className: 'obsx-r-hint obsx-r-mono' }, `${obscura.version || ''}  ${obscura.path || ''}`)
            : h('p', { key: 'e', className: 'obsx-r-hint' }, obscura.error || ''),
          h(LabeledRow, { key: 'p', label: t('obscuraPath', 'Binary path') }, h(TextInput, {
            value: config.obscuraPath, placeholder: 'obscura',
            onChange: (value) => setField('obscuraPath', value),
          })),
          h('p', { key: 'ph', className: 'obsx-r-hint' }, t('obscuraPathHint', '')),
          h('div', { key: 'a', className: 'obsx-r-actions' }, h('button', { key: 'r', className: 'obsx-r-btn', onClick: recheckObscura }, t('recheck', 'Re-check'))),
        ]),
        h('section', { key: 'net', className: 'obsx-r-card' }, [
          h('h3', { key: 't' }, t('netTitle', 'Network and limits')),
          h(LabeledRow, { key: 'proxy', label: t('proxy', 'Proxy') }, h(TextInput, {
            value: config.proxy, placeholder: 'http://127.0.0.1:7890',
            onChange: (value) => setField('proxy', value),
          })),
          h('p', { key: 'ph', className: 'obsx-r-hint' }, t(globalProxy ? 'hostProxyHint' : 'proxyHint', '')),
          h(LabeledRow, { key: 'timeout', label: t('timeoutMs', 'Direct timeout (ms)') }, h(NumberInput, {
            min: 1000, max: 120000, step: 500, value: config.timeoutMs, onChange: (value) => setField('timeoutMs', value),
          })),
          h(LabeledRow, { key: 'maxchars', label: t('maxChars', 'Max output characters') }, h(NumberInput, {
            min: 2000, max: 2000000, step: 1000, value: config.maxChars, onChange: (value) => setField('maxChars', value),
          })),
          h(LabeledRow, { key: 'ua', label: t('userAgent', 'User-Agent') }, h(TextInput, {
            value: config.userAgent, placeholder: '', onChange: (value) => setField('userAgent', value),
          })),
          h('p', { key: 'uah', className: 'obsx-r-hint' }, t('userAgentHint', '')),
        ]),
        h('section', { key: 'extract', className: 'obsx-r-card' }, [
          h('h3', { key: 't' }, t('extractTitle', 'Extraction')),
          h(LabeledRow, { key: 'mode', label: t('mode', 'Strategy') }, h('select', {
            className: 'obsx-r-select',
            value: config.mode,
            onChange: (event) => setField('mode', event.target.value),
          }, [
            h('option', { key: 'auto', value: 'auto' }, t('modeAuto', 'Direct first, then Obscura')),
            h('option', { key: 'direct', value: 'direct-only' }, t('modeDirect', 'Direct only')),
            h('option', { key: 'obs', value: 'obscura-only' }, t('modeObscura', 'Obscura only')),
          ])),
          h('div', { key: 'stealth', className: 'obsx-r-row' }, [
            h('label', { key: 'l' }, t('stealth', 'Obscura stealth mode')),
            h('div', { key: 'f', className: 'obsx-r-field' }, [
              h('label', { key: 'c', className: 'obsx-r-check' }, [
                h('input', { key: 'i', type: 'checkbox', checked: config.stealth, onChange: (event) => setField('stealth', event.target.checked) }),
                h('span', { key: 's' }, config.stealth ? t('on', 'on') : 'off'),
              ]),
              h('p', { key: 'h', className: 'obsx-r-hint' }, t('stealthHint', '')),
            ]),
          ]),
          h(LabeledRow, { key: 'obstimeout', label: t('obscuraTimeout', 'Obscura timeout (s)') }, h(NumberInput, {
            min: 5, max: 120, value: config.obscuraTimeoutSeconds, onChange: (value) => setField('obscuraTimeoutSeconds', value),
          })),
          h(LabeledRow, { key: 'quality', label: t('fallbackQuality', 'Quality threshold') }, h(NumberInput, {
            min: 0, max: 1, step: 0.05, value: config.fallbackQuality, onChange: (value) => setField('fallbackQuality', value),
          })),
          h('p', { key: 'qh', className: 'obsx-r-hint' }, t('fallbackQualityHint', '')),
        ]),
        h('div', { key: 'save', className: 'obsx-r-actions' }, [
          h('button', { key: 'b', className: 'obsx-r-btn obsx-r-btn-primary', disabled: save.phase === 'saving', onClick: saveConfig },
            save.phase === 'saving' ? t('saving', 'Saving…') : t('save', 'Save')),
          save.phase === 'idle' ? null : h('p', {
            key: 'm', className: 'obsx-r-status', 'data-tone': save.phase === 'error' ? 'bad' : 'ok',
          }, save.message),
        ]),
        h('section', { key: 'test', className: 'obsx-r-card' }, [
          h('h3', { key: 't' }, t('testTitle', 'Test fetch')),
          h('p', { key: 'h', className: 'obsx-r-hint' }, t('testHint', '')),
          h('div', { key: 'in', className: 'obsx-r-actions' }, [
            h('input', {
              key: 'u', className: 'obsx-r-input', type: 'text', value: probe.url,
              placeholder: t('testPlaceholder', 'https://example.com'),
              style: { flex: '1 1 280px' },
              onChange: (event) => setProbe((previous) => ({ ...previous, url: event.target.value })),
              onKeyDown: (event) => {
                if (event.key === 'Enter') runProbe()
              },
            }),
            h('button', { key: 'b', className: 'obsx-r-btn', disabled: probe.phase === 'testing' || probe.url.trim() === '', onClick: runProbe },
              probe.phase === 'testing' ? t('testing', 'Fetching…') : t('runTest', 'Fetch')),
          ]),
          probe.error ? h('p', { key: 'e', className: 'obsx-r-status', 'data-tone': 'bad' }, probe.error) : null,
          probe.result
            ? h('div', { key: 'r', style: { display: 'flex', flexDirection: 'column', gap: '12px' } }, [
                h('dl', { key: 'st', className: 'obsx-r-stats' }, [
                  h('div', { key: 's' }, [h('dt', { key: 't' }, t('source', 'Source')), h('dd', { key: 'v' }, probe.result.source === 'obscura' ? t('obscura', 'Obscura') : t('direct', 'Direct'))]),
                  h('div', { key: 'c' }, [h('dt', { key: 't' }, t('status', 'Status')), h('dd', { key: 'v' }, String(probe.result.statusCode))]),
                  h('div', { key: 'w' }, [h('dt', { key: 't' }, t('words', 'Words')), h('dd', { key: 'v' }, String(probe.result.meta?.wordCount ?? 0))]),
                  h('div', { key: 'l' }, [h('dt', { key: 't' }, t('chars', 'Characters')), h('dd', { key: 'v' }, String(probe.result.meta?.markdownLength ?? 0))]),
                  h('div', { key: 'e' }, [h('dt', { key: 't' }, t('elapsed', 'Elapsed')), h('dd', { key: 'v' }, `${probe.result.elapsedMs} ms`)]),
                  h('div', { key: 'ti' }, [h('dt', { key: 't' }, t('titleLabel', 'Title')), h('dd', { key: 'v', style: { maxWidth: '320px', overflowWrap: 'anywhere' } }, probe.result.title || '—')]),
                ]),
                h('h3', { key: 'ph' }, t('preview', 'Markdown preview')),
                h('pre', { key: 'p', className: 'obsx-r-preview' }, probe.result.preview || ''),
                h('h3', { key: 'dh' }, t('diagnostics', 'Diagnostics')),
                h('pre', { key: 'd', className: 'obsx-r-preview' }, JSON.stringify(probe.result.diagnostics || {}, null, 2)),
              ])
            : null,
        ]),
      ])
    }

    /** A configuration page renders only for `view: 'page'`; the row summary stays the bundle description. */
    function ConfigPanel(props) {
      if (props.view !== 'page') return null
      return h(ReaderPanel, props)
    }

    function apply(ctx) {
      const providerForm = ctx.configForms.get('web')
      const Panel = (props) => h(ConfigPanel, { ...props, providerForm })
      ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'obscura-reader: dictionaries')
      ctx.effect(
        () =>
          ctx.slots.inject('plugins.bundle.config', () =>
            ctx.slots.register(
              {
                name: 'plugins.bundle.config',
                key: 'dsh-obscura-reader',
                locale: NS,
              },
              Panel,
            ),
          ),
        'obscura-reader: bundle configuration page',
      )
      ctx.effect(
        () =>
          ctx.slots.inject('plugins.row.config', () =>
            ctx.slots.register(
              {
                name: 'plugins.row.config',
                key: ROW_KEY,
                locale: NS,
              },
              Panel,
            ),
          ),
        'obscura-reader: bundle row configuration page',
      )
    }

    return {
      inject: ['slots', 'locale', 'configForms'],
      apply,
    }
  },
})
