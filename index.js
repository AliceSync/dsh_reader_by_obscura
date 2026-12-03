/**
 * Host half of `dsh-obscura-reader`.
 *
 * Registers the `obscura-reader` provider with the Harness `ctx.web` service and
 * mounts the same-origin JSON API used by the Web control panel:
 *   GET  /api/obscura-reader                    status + effective config
 *   POST /api/obscura-reader/config             persist a full config object
 *   POST /api/obscura-reader/test               fetch one URL as a probe
 *   GET  /api/obscura-reader/obscura-status     re-check the Obscura binary
 *
 * Everything persists through the profile `configEditor`; the package has no
 * runtime dependencies.
 */
import { normalizeConfig, toReaderOptions } from './src/config.js'
import { runFetch } from './src/reader.js'
import { registerControlRoutes } from './src/routes.js'

export const inject = ['web']

/** @param {import('@deepseek-ai/cordis').Context} ctx */
export function apply(ctx, rawConfig) {
  const state = { config: normalizeConfig(rawConfig) }

  const provider = {
    id: 'obscura-reader',
    available() {
      return true
    },
    async fetch(request, signal) {
      const result = await runFetch(request.url, toReaderOptions(state.config), signal)
      return {
        url: result.url,
        statusCode: result.statusCode,
        body: { kind: 'text', content: result.markdown || result.text || '' },
        truncated: result.truncated === true,
      }
    },
  }
  ctx.effect(() => ctx.web.registerFetchProvider(provider), 'obscura-reader: provider')

  const webServer = ctx.get('webServer')
  const connection = ctx.get('connection')
  const editor = ctx.get('configEditor')
  if (webServer === undefined || connection === undefined || editor === undefined) {
    ctx.logger?.warn?.('[obscura-reader] control panel disabled: webServer/connection/configEditor unavailable')
    return
  }

  ctx.effect(
    () =>
      registerControlRoutes({
        ctx,
        webServer,
        connection,
        editor,
        getConfig: () => state.config,
        setConfig: (next) => {
          state.config = next
        },
        runProbe: (url, signal) => runFetch(url, toReaderOptions(state.config), signal),
      }),
    'obscura-reader: control routes',
  )
}
