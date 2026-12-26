import assert from 'node:assert/strict'
import test from 'node:test'
import { Readable } from 'node:stream'
import { CONTROL_BASE } from '../src/routes.js'
import { apply, inject } from '../index.js'

const owner = { principal: { kind: 'owner' } }

function setup(connection) {
  const handlers = new Map()
  const server = { register(route) {
    assert.equal(route.auth, 'required')
    handlers.set(route.path, route.handler)
    return () => handlers.delete(route.path)
  } }
  const services = { connection, webServer: server, configEditor: { edit() {} } }
  const ctx = {
    fiber: { entry: {} },
    effect: fn => fn(),
    get: name => services[name],
    web: { registerSearchProvider() {}, registerFetchProvider() {} },
  }
  return { server, handlers, ctx }
}

async function call(handler, body, ...peers) {
  const req = Readable.from([Buffer.from(JSON.stringify(body))])
  Object.assign(req, { method: 'POST', headers: { 'content-type': 'application/json' } })
  const res = { setHeader() {}, end() {} }
  await handler(req, res, ...peers)
  return res.statusCode
}

test('modern control routes require an owner with no reliance on a connection service', async () => {
  const { ctx, handlers } = setup()
  assert.ok(inject.includes('webServer') && inject.includes('configEditor'))
  apply(ctx, {})
  assert.equal(handlers.size, 4)
  for (const handler of handlers.values()) {
    assert.equal(await call(handler, {}), 403)
    assert.equal(await call(handler, {}, undefined), 403)
    assert.equal(await call(handler, {}, {}), 403)
    assert.equal(await call(handler, {}, { principal: { kind: 'guest' } }), 403)
  }
  assert.equal(await call(handlers.get(CONTROL_BASE), {}, owner), 405)
  assert.equal(await call(handlers.get(CONTROL_BASE + '/config'), {}, owner), 200)
})

test('legacy two-argument handlers consult the host trust check, never override a peer decision', async () => {
  let rejection = 401
  const { ctx, handlers } = setup({ requestRejection: () => rejection })
  apply(ctx, {})
  const config = handlers.get(CONTROL_BASE + '/config')
  assert.equal(await call(config, {}), 401)
  rejection = undefined
  assert.equal(await call(config, {}), 200)
  assert.equal(await call(config, {}, undefined), 403)
  assert.equal(await call(config, {}, { principal: { kind: 'guest' } }), 403)
})

test('status exposes panel capabilities and validates a proxy before saving it', async () => {
  const { ctx, handlers } = setup()
  // A deterministic local --version probe, even on systems with Obscura installed.
  apply(ctx, { obscuraPath: process.execPath })
  const res = { setHeader() {}, end(value) { this.body = JSON.parse(value) } }
  await handlers.get(CONTROL_BASE)({ method: 'GET' }, res, owner)
  assert.equal(res.statusCode, 200)
  assert.deepEqual(res.body.policy, { restoreProvider: 'deepseek-fetch-api', globalProxy: false })
  const config = handlers.get(CONTROL_BASE + '/config')
  assert.equal(await call(config, { proxy: 'http://user:secret@proxy.invalid:99999' }, owner), 400)
})
