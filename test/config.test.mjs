import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULTS, READER_MODES, normalizeConfig, validateConfig } from '../src/config.js'

test('defaults are complete and valid', () => {
  const config = normalizeConfig(undefined)
  assert.deepEqual(config, DEFAULTS)
  assert.equal(validateConfig(config).ok, true)
})

test('proxy validation accepts the supported schemes', () => {
  for (const proxy of ['', 'http://127.0.0.1:7890', 'https://proxy.example:8443', 'socks5://127.0.0.1:1080', 'socks5h://127.0.0.1:1080']) {
    assert.equal(validateConfig({ proxy }).ok, true, proxy)
  }
  for (const proxy of ['ftp://x', '127.0.0.1:7890', 'http://']) {
    assert.equal(validateConfig({ proxy }).ok, false, proxy)
  }
})

test('modes are a closed set', () => {
  assert.deepEqual(READER_MODES, ['auto', 'direct-only', 'obscura-only'])
  assert.equal(validateConfig({ mode: 'obscura-only' }).ok, true)
  assert.equal(validateConfig({ mode: 'sometimes' }).ok, false)
})

test('numeric limits clamp and non-numbers are rejected', () => {
  const config = normalizeConfig({ timeoutMs: 10, maxChars: 99999999, fallbackQuality: 2 })
  assert.equal(config.timeoutMs, 1000)
  assert.equal(config.maxChars, 2000000)
  assert.equal(config.fallbackQuality, 1)
  assert.equal(validateConfig({ timeoutMs: 10 }).ok, false)
  assert.equal(validateConfig({ maxChars: '120000' }).ok, false)
})

test('booleans and strings survive normalization', () => {
  const config = normalizeConfig({ stealth: false, userAgent: '  test-agent  ', obscuraPath: ' /opt/obscura  ' })
  assert.equal(config.stealth, false)
  assert.equal(config.userAgent, 'test-agent')
  assert.equal(config.obscuraPath, '/opt/obscura')
})
