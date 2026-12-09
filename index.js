const HTTP3Session = require('./lib/session')
const HTTP3Server = require('./lib/server')
const HTTP3Stream = require('./lib/stream')
const HTTP3IncomingMessage = require('./lib/incoming-message')
const HTTP3ServerResponse = require('./lib/server-response')
const HTTP3ClientRequest = require('./lib/client-request')
const HTTP3Agent = require('./lib/agent')
const HTTP3Error = require('./lib/errors')
const constants = require('./lib/constants')

exports.HTTP3Session = HTTP3Session
exports.HTTP3Server = HTTP3Server
exports.HTTP3Stream = HTTP3Stream

// For Node.js compatibility
exports.Server = HTTP3Server
exports.IncomingMessage = HTTP3IncomingMessage
exports.ServerResponse = HTTP3ServerResponse
exports.ClientRequest = HTTP3ClientRequest
exports.Agent = HTTP3Agent
exports.globalAgent = HTTP3Agent.global
exports.HTTP3Error = HTTP3Error

exports.constants = constants
exports.errors = HTTP3Error

// For Node.js compatibility
exports.METHODS = Object.values(constants.method)
exports.STATUS_CODES = constants.status

exports.connect = require('./lib/connect')

exports.createServer = function createServer(opts, onrequest) {
  return new HTTP3Server(opts, onrequest)
}

exports.request = function request(url, opts, onresponse) {
  if (typeof opts === 'function') {
    onresponse = opts
    opts = {}
  } else if (opts === undefined || opts === null) {
    opts = {}
  }

  if (typeof url === 'string') url = new URL(url)

  if (url !== null && typeof url === 'object' && typeof url.pathname === 'string') {
    // The parts of the URL are defaults that the options may override, as in
    // Node.js.
    opts = {
      protocol: url.protocol,
      host: url.hostname.replace(/^\[(.*)\]$/, '$1'),
      port: url.port === '' ? 443 : Number(url.port),
      path: url.pathname + url.search,
      auth:
        url.username || url.password
          ? `${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`
          : undefined,
      ...opts
    }
  } else {
    opts = { ...url, ...opts }
  }

  if (opts.hostname !== undefined) opts.host = opts.hostname
  if (typeof opts.port === 'string') opts.port = Number(opts.port)

  if (opts.protocol !== undefined && opts.protocol !== 'https:') {
    throw HTTP3Error.INVALID_ARGUMENT(`Unsupported protocol ${JSON.stringify(opts.protocol)}`)
  }

  return new HTTP3ClientRequest(opts, onresponse)
}

exports.get = function get(url, opts, onresponse) {
  const req = exports.request(url, opts, onresponse)
  req.end()
  return req
}
