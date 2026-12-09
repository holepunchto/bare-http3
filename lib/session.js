const EventEmitter = require('bare-events')
const HTTP3Stream = require('./stream')
const HTTP3Error = require('./errors')
const HTTP3Timeout = require('./timeout')

module.exports = class HTTP3Session extends EventEmitter {
  constructor(server, authority = null) {
    super()

    this._server = server
    this._authority = authority
    this._quic = null
    this._pendingRequests = []
    this._goaway = false
    this._closing = false
    this._destroyed = false
    this._error = null
    this._closeCallbacks = []
    this._remoteSettings = undefined
    this._timeout = new HTTP3Timeout(() => this.emit('timeout'))
  }

  get encrypted() {
    return true
  }

  get connecting() {
    return this._quic === null && !this._destroyed
  }

  get closed() {
    return this._closing || this._destroyed
  }

  get destroyed() {
    return this._destroyed
  }

  get alpnProtocol() {
    return this._quic === null ? undefined : this._quic.alpnProtocol
  }

  get quic() {
    return this._quic
  }

  get localSettings() {
    return this._quic === null ? undefined : this._quic.applicationOptions
  }

  get remoteSettings() {
    return this._remoteSettings
  }

  setTimeout(ms, ontimeout) {
    if (ontimeout) this.once('timeout', ontimeout)

    this._timeout.set(ms)

    return this
  }

  request(fields = {}, opts = {}) {
    if (this._server) throw HTTP3Error.INVALID_STATE('Only clients send requests')
    if (this.closed) throw HTTP3Error.INVALID_STATE('Session is closed')
    if (this._goaway) throw HTTP3Error.INVALID_STATE('Session received GOAWAY')

    const stream = new HTTP3Stream(this)

    stream._request(fields, opts)

    if (this._quic === null) this._pendingRequests.push(stream)
    else this._openStream(stream)

    return stream
  }

  close(cb) {
    if (typeof cb === 'function') {
      if (this._destroyed) queueMicrotask(cb)
      else this._closeCallbacks.push(cb)
    }

    if (this.closed) return

    this._closing = true

    for (const stream of this._pendingRequests) {
      stream.destroy(HTTP3Error.INVALID_STATE('Session closed before the request was sent'))
    }

    this._pendingRequests = []

    if (this._quic === null) this._onclose()
    else this._quic.close()
  }

  destroy(err = null, code) {
    if (this._destroyed) return

    for (const stream of this._pendingRequests) stream.destroy(err)

    this._pendingRequests = []

    if (this._quic === null) this._onclose(err)
    else this._quic.destroy(err, code === undefined ? {} : { code })
  }

  _attach(quic) {
    this._quic = quic

    quic
      .on('stream', this._onstream.bind(this))
      .on('goaway', this._ongoaway.bind(this))
      .on('application', this._onsettings.bind(this))
      .on('error', this._onerror.bind(this))
      .on('close', this._onclose.bind(this, null))

    if (this._closing) return quic.close()

    for (const stream of this._pendingRequests) this._openStream(stream)

    this._pendingRequests = []
  }

  async _openStream(stream) {
    try {
      stream._attach(await this._quic.createBidirectionalStream())
    } catch (err) {
      stream.destroy(err)
    }
  }

  _onstream(quic) {
    if (!this._server) return quic.destroy()

    const stream = new HTTP3Stream(this, quic)

    this._touch()

    this.emit('stream', stream, stream.headers)
  }

  // Called for each activity of the session, which delays its timeout.
  _touch() {
    this._timeout.touch()
  }

  _onsettings(settings) {
    this._remoteSettings = settings

    this.emit('remoteSettings', settings)
  }

  _ongoaway(id) {
    this._goaway = true

    this.emit('goaway', id)
  }

  _onerror(err) {
    this._error = err
  }

  _onclose(err) {
    if (this._destroyed) return

    this._destroyed = true

    this._timeout.clear()

    err = err || this._error || null

    if (err) this.emit('error', err)

    this.emit('close')

    for (const cb of this._closeCallbacks) cb()

    this._closeCallbacks = []
  }
}
