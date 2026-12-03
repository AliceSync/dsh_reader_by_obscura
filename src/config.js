/**
 * Configuration vocabulary and validation for the Obscura reader provider.
 *
 * Like the search companion, this package declares no Schemastery `Config`:
 * the whole object is validated here and persisted through the profile's
 * `configEditor`, keeping the package dependency-free and upgrade tolerant.
 */

/** Fetch modes: direct first with Obscura fallback, direct only, or Obscura only. */
export const READER_MODES = ['auto', 'direct-only', 'obscura-only']

/** Numeric bounds mirrored by the browser form. */
export const LIMITS = {
  timeoutMs: { min: 1000, max: 120000 },
  maxChars: { min: 2000, max: 2000000 },
  obscuraTimeoutSeconds: { min: 5, max: 120 },
  fallbackQuality: { min: 0, max: 1 },
}

/** Default configuration. */
export const DEFAULTS = {
  proxy: '',
  obscuraPath: '',
  stealth: true,
  obscuraTimeoutSeconds: 20,
  timeoutMs: 12000,
  maxChars: 200000,
  mode: 'auto',
  fallbackQuality: 0.35,
  userAgent: '',
}

const INT_FIELDS = [
  ['timeoutMs', LIMITS.timeoutMs],
  ['maxChars', LIMITS.maxChars],
  ['obscuraTimeoutSeconds', LIMITS.obscuraTimeoutSeconds],
]

/** Clamp one integer option, returning `fallback` for non-numeric input. */
function intOf(value, range, fallback) {
  const parsed = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(range.max, Math.max(range.min, Math.trunc(parsed)))
}

/** Trim a scalar, returning `fallback` for non-strings. */
function textOf(value, fallback = '') {
  return typeof value === 'string' ? value.trim() : fallback
}

/**
 * Coerce arbitrary persisted input into a complete, valid configuration.
 * @param {unknown} raw
 * @returns {typeof DEFAULTS}
 */
export function normalizeConfig(raw) {
  const input = raw && typeof raw === 'object' ? raw : {}
  const rawQuality = typeof input.fallbackQuality === 'number' ? input.fallbackQuality : Number(input.fallbackQuality)
  const quality = Number.isFinite(rawQuality) ? Math.min(1, Math.max(0, rawQuality)) : DEFAULTS.fallbackQuality
  return {
    proxy: textOf(input.proxy),
    obscuraPath: textOf(input.obscuraPath),
    stealth: typeof input.stealth === 'boolean' ? input.stealth : DEFAULTS.stealth,
    obscuraTimeoutSeconds: intOf(input.obscuraTimeoutSeconds, LIMITS.obscuraTimeoutSeconds, DEFAULTS.obscuraTimeoutSeconds),
    timeoutMs: intOf(input.timeoutMs, LIMITS.timeoutMs, DEFAULTS.timeoutMs),
    maxChars: intOf(input.maxChars, LIMITS.maxChars, DEFAULTS.maxChars),
    mode: READER_MODES.includes(input.mode) ? input.mode : DEFAULTS.mode,
    fallbackQuality: quality,
    userAgent: textOf(input.userAgent).slice(0, 512),
  }
}

/** A proxy URL is either empty or one of the supported schemes. */
const PROXY_PATTERN = /^(https?|socks5h?):\/\/[^\s/]+/i

/**
 * Validate a candidate configuration; return normalized config plus messages.
 * @param {unknown} raw
 * @returns {{ ok: boolean, config: typeof DEFAULTS, errors: string[] }}
 */
export function validateConfig(raw) {
  const errors = []
  const input = raw && typeof raw === 'object' ? raw : {}
  const config = normalizeConfig(raw)
  if (input.proxy !== undefined && `${input.proxy ?? ''}`.trim() !== '' && !PROXY_PATTERN.test(String(input.proxy).trim())) {
    errors.push('proxy must be empty or an http://, https://, socks5:// or socks5h:// URL')
  }
  for (const [field, range] of INT_FIELDS) {
    if (input[field] === undefined) continue
    const numeric = input[field]
    if (typeof numeric !== 'number' || !Number.isFinite(numeric) || Math.trunc(numeric) !== numeric) {
      errors.push(`${field} must be an integer`)
    } else if (numeric < range.min || numeric > range.max) {
      errors.push(`${field} must be between ${range.min} and ${range.max}`)
    }
  }
  if (input.mode !== undefined && !READER_MODES.includes(input.mode)) {
    errors.push(`mode must be one of ${READER_MODES.join(', ')}`)
  }
  if (input.stealth !== undefined && typeof input.stealth !== 'boolean') {
    errors.push('stealth must be a boolean')
  }
  return { ok: errors.length === 0, config, errors }
}

/**
 * Map the flat persisted configuration onto the reader orchestrator's options.
 * @param {typeof DEFAULTS} config
 * @returns {object}
 */
export function toReaderOptions(config) {
  return {
    proxy: config.proxy === '' ? '' : config.proxy,
    mode: config.mode,
    timeoutMs: config.timeoutMs,
    maxChars: config.maxChars,
    fallbackQuality: config.fallbackQuality,
    userAgent: config.userAgent === '' ? undefined : config.userAgent,
    obscura: {
      path: config.obscuraPath || '',
      stealth: config.stealth,
      timeoutSeconds: config.obscuraTimeoutSeconds,
    },
  }
}
