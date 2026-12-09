const EventEmitter = require('bare-events')
const QUIC = require('bare-quic')
const HTTP3Session = require('./session')
const HTTP3IncomingMessage = require('./incoming-message')
const HTTP3ServerResponse = require('./server-response')
const HTTP3Error = require('./errors')

module.exports = class HTTP3Server extends EventEmitter {
  constructor(opts = {}, onrequest) {
    super()

    if (typeof opts === 'function') {
      onrequest = opts
      opts = {}
    }

    if (onrequest) this.on('request', onrequest)

    const { cert, key, sni, ...rest } = opts

    if ((cert === undefined) !== (key === undefined)) {
      throw HTTP3Error.INVALID_ARGUMENT('options.cert and options.key must be given together')
    }

    this._sni = { ...sni }

    if (cert !== undefined) this._sni['*'] = { certs: cert, keys: key }

    this._opts = rest
    this._endpoint = null
    this._starting = false
    this._listening = false
    this._closing = false
    this._closed = false
    this._sessions = new Set()
  }

  get listening() {
    return this._listening
  }

  address() {
    return this._endpoint === null ? null : this._endpoint.address
  }

  listen(port = 0, host = '0.0.0.0', cb) {
    if (typeof port === 'function') {
      cb = port
      port = 0
    } else if (typeof host === 'function') {
      cb = host
      host = '0.0.0.0'
    }

    if (this._starting || this._endpoint !== null) {
      throw HTTP3Error.INVALID_STATE('Server is already listening')
    }

    this._starting = true

    if (cb) this.once('listening', cb)

    this._listen(port, host)

    return this
  }

  close(cb) {
    if (cb) {
      if (this._closed) queueMicrotask(cb)
      else this.once('close', cb)
    }

    if (this._closing) return this

    this._closing = true
    this._listening = false

    for (const session of this._sessions) session.close()

    // A server that is still starting closes once it has started.
    if (this._endpoint !== null) this._endpoint.close().then(() => this._onclose())
    else if (!this._starting) queueMicrotask(() => this._onclose())

    return this
  }

  _onclose() {
    this._closed = true

    this.emit('close')
  }

  async _listen(port, host) {
    try {
      const endpoint = await QUIC.listen(this._onsession.bind(this), {
        ...this._opts,
        endpoint: { address: { address: host, port } },
        sni: this._sni,
        alpn: 'h3'
      })

      this._endpoint = endpoint
      this._starting = false

      if (this._closing) {
        endpoint.close().then(() => this._onclose())
        return
      }

      this._listening = true

      this.emit('listening')
    } catch (err) {
      this._starting = false

      if (this._closing) this._onclose()
      else this.emit('error', err)
    }
  }

  _onsession(quic) {
    const session = new HTTP3Session(true)

    session._attach(quic)

    this._sessions.add(session)

    session
      .on('stream', this._onstream.bind(this))
      .on('error', (err) => this.emit('sessionError', err, session))
      .on('close', () => this._sessions.delete(session))

    this.emit('session', session)
  }

  _onstream(stream, headers) {
    this.emit('stream', stream, headers)

    if (this.listenerCount('request') === 0) return

    const req = new HTTP3IncomingMessage(stream, headers, {
      method: headers[':method'],
      url: headers[':path']
    })

    this.emit('request', req, new HTTP3ServerResponse(stream, req))
  }
}
