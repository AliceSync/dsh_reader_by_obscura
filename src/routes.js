/**
 * Same-origin JSON control API for the reader's Web panel.
 *
 * Guarded by the Host connection trust fence, bounded JSON bodies, and the
 * profile `configEditor` as the only persistence path.
 */
import { normalizeConfig, validateConfig, DEFAULTS } from './config.js'
import { resolveObscuraPath, obscuraVersion } from './obscura.js'

/** Path prefix owned by this plugin. */
export const CONTROL_BASE = '/api/obscura-reader'

const MAX_BODY_BYTES = 128 * 1024
const STATUS_TTL_MS = 30_000

/** Write one JSON response. */
function sendJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(payload))
}

/** Read a bounded request body as UTF-8 text, or null when oversized. */
async function readBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.byteLength
    if (size > MAX_BODY_BYTES) {
      req.resume()
      return null
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/** Parse a JSON object body. */
async function readJsonObject(req) {
  const type = String(req.headers['content-type'] ?? '').split(';', 1)[0].trim().toLowerCase()
  if (type !== 'application/json') return { ok: false, status: 415, message: 'content-type must be application/json' }
  let text
  try {
    text = await readBody(req)
  } catch {
    return { ok: false, status: 400, message: 'request body unreadable' }
  }
  if (text === null) return { ok: false, status: 413, message: 'request body too large' }
  let value
  try {
    value = JSON.parse(text)
  } catch {
    return { ok: false, status: 400, message: 'request body is not valid JSON' }
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, status: 400, message: 'request body must be a JSON object' }
  }
  return { ok: true, value }
}

/** Current servers always pass a third argument, even when the peer is missing.
 * Only an older two-argument server may use the legacy trust check.
 */
function authorized(connection, args) {
  const [req, res, peer] = args
  if (args.length === 2 && typeof connection?.requestRejection === 'function') {
    const rejection = connection.requestRejection(req)
    if (rejection == null || rejection === false) return true
    res.statusCode = Number.isInteger(rejection) && rejection >= 400 && rejection < 600 ? rejection : 403
    res.end()
    return false
  }
  if (peer?.principal?.kind === 'owner') return true
  sendJson(res, 403, { ok: false, message: 'owner access required' })
  return false
}

/**
 * Register every control route; returns one disposer for the whole set.
 * @param {object} deps
 * @param {import('@deepseek-ai/cordis').Context} deps.ctx
 * @param {object} deps.webServer
 * @param {object} [deps.connection] Older hosts only.
 * @param {object} deps.editor
 * @param {() => object} deps.getConfig
 * @param {(config: object) => void} deps.setConfig
 * @param {(url: string, signal: AbortSignal) => Promise<object>} deps.runProbe
 * @returns {() => void}
 */
export function registerControlRoutes({ ctx, webServer, connection, editor, getConfig, setConfig, runProbe }) {
  const disposers = []
  const selfEntry = () => ctx.fiber?.entry
  let statusCache = { at: 0, value: undefined }

  /** Resolve the Obscura binary and its version, cached briefly. */
  async function obscuraStatus(force = false) {
    if (!force && statusCache.value !== undefined && Date.now() - statusCache.at < STATUS_TTL_MS) return statusCache.value
    const path = resolveObscuraPath(getConfig().obscuraPath)
    let version
    let error
    if (path !== null) {
      try {
        version = await obscuraVersion(path, { timeoutMs: 8000 })
      } catch (cause) {
        error = cause instanceof Error ? cause.message : String(cause)
      }
    } else {
      error = 'obscura binary not found; set the path below or install Obscura from github.com/h4ckf0r0day/obscura'
    }
    const value = { found: path !== null, path, version: version ?? null, error: error ?? null }
    statusCache = { value, at: Date.now() }
    return value
  }

  /** GET status. */
  async function status(req, res) {
    if (req.method !== 'GET') {
      res.statusCode = 405
      res.setHeader('allow', 'GET')
      res.end()
      return
    }
    sendJson(res, 200, {
      ok: true,
      config: getConfig(),
      defaults: DEFAULTS,
      obscura: await obscuraStatus(),
      writable: true,
    })
  }

  /** POST config. */
  async function saveConfig(req, res) {
    if (req.method !== 'POST') {
      res.statusCode = 405
      res.setHeader('allow', 'POST')
      res.end()
      return
    }
    const parsed = await readJsonObject(req)
    if (!parsed.ok) return sendJson(res, parsed.status, { ok: false, message: parsed.message })
    const candidate = parsed.value.config ?? parsed.value
    const check = validateConfig(candidate)
    if (!check.ok) return sendJson(res, 400, { ok: false, message: check.errors.join('; '), errors: check.errors })
    const entry = selfEntry()
    if (entry === undefined) return sendJson(res, 409, { ok: false, message: 'plugin entry unavailable; reload the plugin' })
    try {
      await editor.edit(entry, (current) => ({ ...normalizeConfig(current), ...check.config }))
    } catch (cause) {
      return sendJson(res, 409, {
        ok: false,
        message: `configuration was refused: ${cause instanceof Error ? cause.message : String(cause)}`,
      })
    }
    setConfig(check.config)
    sendJson(res, 200, { ok: true, config: check.config })
  }

  /** POST test: fetch one URL and return a bounded summary. */
  async function testFetch(req, res) {
    if (req.method !== 'POST') {
      res.statusCode = 405
      res.setHeader('allow', 'POST')
      res.end()
      return
    }
    const parsed = await readJsonObject(req)
    if (!parsed.ok) return sendJson(res, parsed.status, { ok: false, message: parsed.message })
    const url = typeof parsed.value.url === 'string' ? parsed.value.url.trim() : ''
    if (!/^https?:\/\//i.test(url)) return sendJson(res, 400, { ok: false, message: 'url must start with http:// or https://' })
    if (url.length > 2048) return sendJson(res, 400, { ok: false, message: 'url is too long' })
    const startedAt = Date.now()
    try {
      const signal = AbortSignal.timeout(120_000)
      const result = await runProbe(url, signal)
      const markdown = result.markdown ?? ''
      sendJson(res, 200, {
        ok: true,
        url: result.url,
        statusCode: result.statusCode,
        source: result.source,
        title: result.title ?? '',
        contentType: result.contentType ?? '',
        truncated: result.truncated === true,
        elapsedMs: Date.now() - startedAt,
        meta: {
          ...(result.meta ?? {}),
          wordCount: result.meta?.wordCount ?? (typeof result.text === 'string' ? result.text.split(/\s+/u).filter(Boolean).length : 0),
          markdownLength: markdown.length,
        },
        preview: markdown.slice(0, 2000),
        diagnostics: result.diagnostics ?? {},
      })
    } catch (cause) {
      sendJson(res, 200, { ok: false, error: cause instanceof Error ? cause.message : String(cause), elapsedMs: Date.now() - startedAt })
    }
  }

  /** GET obscura-status: force a fresh binary probe. */
  async function obscuraProbe(req, res) {
    if (req.method !== 'GET') {
      res.statusCode = 405
      res.setHeader('allow', 'GET')
      res.end()
      return
    }
    sendJson(res, 200, { ok: true, obscura: await obscuraStatus(true) })
  }

  const routes = [
    { kind: 'exact', auth: 'required', path: CONTROL_BASE, handler: status },
    { kind: 'exact', auth: 'required', path: `${CONTROL_BASE}/config`, handler: saveConfig },
    { kind: 'exact', auth: 'required', path: `${CONTROL_BASE}/test`, handler: testFetch },
    { kind: 'exact', auth: 'required', path: `${CONTROL_BASE}/obscura-status`, handler: obscuraProbe },
  ]
  for (const route of routes) {
    disposers.push(webServer.register({
      ...route,
      handler: (...args) => {
        if (authorized(connection, args)) return route.handler(args[0], args[1])
      },
    }))
  }
  return () => {
    for (const dispose of disposers.reverse()) {
      try {
        dispose()
      } catch {
        // The route table may already be gone during plugin teardown.
      }
    }
  }
}
