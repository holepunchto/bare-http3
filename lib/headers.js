const HTTP3Error = require('./errors')

// See https://www.rfc-editor.org/rfc/rfc9110#section-5.6.2.
const token = /^[!#$%&'*+\-.^_`|~0-9a-z]+$/

const invalidValue = /[\r\n\0]/

// See https://www.rfc-editor.org/rfc/rfc9114#section-4.2.
const connectionSpecific = new Set([
  'connection',
  'keep-alive',
  'proxy-connection',
  'transfer-encoding',
  'upgrade'
])

const requestPseudo = new Set([':method', ':scheme', ':authority', ':path', ':protocol'])
const responsePseudo = new Set([':status'])
const noPseudo = new Set()

// Lowercase the names of `headers` and check that they are valid to send,
// allowing only the pseudo-headers of `pseudo`. nghttp3 checks the headers it
// receives itself.
function normalize(headers, pseudo, name) {
  if (typeof headers !== 'object' || headers === null) {
    throw HTTP3Error.INVALID_ARGUMENT(`${name} must be an object`)
  }

  const result = Object.create(null)

  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined) continue

    const field = key.toLowerCase()

    if (field in result) throw HTTP3Error.INVALID_HEADER(`Header '${field}' is given twice`)

    const values = Array.isArray(value) ? value : [value]

    if (field[0] === ':') {
      if (!pseudo.has(field)) throw HTTP3Error.INVALID_HEADER(`Invalid pseudo-header '${field}'`)

      if (values.length !== 1) {
        throw HTTP3Error.INVALID_HEADER(`Pseudo-header '${field}' must have a single value`)
      }
    } else if (!token.test(field)) {
      throw HTTP3Error.INVALID_HEADER(`Invalid header name '${key}'`)
    } else if (connectionSpecific.has(field)) {
      throw HTTP3Error.INVALID_HEADER(`Connection-specific header '${field}' is not allowed`)
    }

    for (const entry of values) {
      if (typeof entry !== 'string' && typeof entry !== 'number') {
        throw HTTP3Error.INVALID_ARGUMENT(`${name}['${key}'] must be a string, number or array`)
      }

      if (invalidValue.test(String(entry))) {
        throw HTTP3Error.INVALID_HEADER(`Invalid value for header '${field}'`)
      }
    }

    if (field === 'te' && (values.length !== 1 || String(values[0]).toLowerCase() !== 'trailers')) {
      throw HTTP3Error.INVALID_HEADER("Header 'te' must be 'trailers'")
    }

    result[field] = value
  }

  return result
}

exports.request = function request(headers, authority) {
  const result = normalize(headers, requestPseudo, 'headers')

  if (result[':method'] === undefined) result[':method'] = 'GET'

  const method = String(result[':method'])

  if (!token.test(method.toLowerCase())) {
    throw HTTP3Error.INVALID_HEADER(`Invalid method '${method}'`)
  }

  if (result[':authority'] === undefined && result.host === undefined) {
    result[':authority'] = authority
  }

  if (result[':protocol'] !== undefined && method !== 'CONNECT') {
    throw HTTP3Error.INVALID_HEADER('Only CONNECT requests may have a :protocol')
  }

  // A plain CONNECT names only the authority to connect to.
  if (method === 'CONNECT' && result[':protocol'] === undefined) {
    if (result[':scheme'] !== undefined || result[':path'] !== undefined) {
      throw HTTP3Error.INVALID_HEADER('CONNECT requests must not have a :scheme or :path')
    }
  } else {
    if (result[':scheme'] === undefined) result[':scheme'] = 'https'
    if (result[':path'] === undefined) result[':path'] = '/'
  }

  return result
}

exports.response = function response(headers, informational) {
  const result = normalize(headers, responsePseudo, 'headers')

  const status = Number(result[':status'] === undefined && !informational ? 200 : result[':status'])

  const valid =
    Number.isInteger(status) &&
    status >= 100 &&
    status <= 599 &&
    status !== 101 &&
    status < 200 === informational

  if (!valid) throw HTTP3Error.INVALID_HEADER(`Invalid :status '${result[':status']}'`)

  result[':status'] = String(status)

  return result
}

exports.trailers = function trailers(headers) {
  return normalize(headers, noPseudo, 'trailers')
}

// The content-length of `headers`, or -1 if it has none.
exports.contentLength = function contentLength(headers) {
  const value = headers['content-length']

  if (value === undefined) return -1

  const length = Number(value)

  if (!Number.isSafeInteger(length) || length < 0 || /[^0-9]/.test(String(value))) {
    throw HTTP3Error.INVALID_HEADER(`Invalid content-length '${value}'`)
  }

  return length
}
