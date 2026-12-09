const QUIC = require('bare-quic')
const dns = require('bare-dns/promises')
const HTTP3Session = require('./session')
const HTTP3Error = require('./errors')

module.exports = function connect(authority, opts = {}, onconnect) {
  if (typeof opts === 'function') {
    onconnect = opts
    opts = {}
  }

  const url = typeof authority === 'string' ? new URL(authority) : authority

  if (url.protocol !== 'https:') {
    throw HTTP3Error.INVALID_ARGUMENT(`Authority must use https:, got ${url.protocol}`)
  }

  const session = new HTTP3Session(false, url.host)

  if (onconnect) session.once('connect', onconnect)

  connectSession(session, url, opts)

  return session
}

async function connectSession(session, url, opts) {
  const host = url.hostname.replace(/^\[(.*)\]$/, '$1')
  const port = url.port === '' ? 443 : Number(url.port)

  let quic

  try {
    // bare-quic resolves localhost itself, as IPv4 like its listeners.
    const address =
      QUIC.isIP(host) !== 0 || host === 'localhost' ? host : (await dns.lookup(host)).address

    quic = await QUIC.connect({ address, port }, { servername: host, ...opts, alpn: 'h3' })
  } catch (err) {
    return session.destroy(err)
  }

  if (session.destroyed) return quic.destroy()

  session._attach(quic)

  try {
    await quic.opened
  } catch {
    return
  }

  if (!session.closed) session.emit('connect', session)
}
