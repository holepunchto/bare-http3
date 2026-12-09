const { Duplex } = require('bare-stream')
const { QUICError } = require('bare-quic')
const HTTP3Error = require('./errors')
const constants = require('./constants')
const headers = require('./headers')
const HTTP3Timeout = require('./timeout')

module.exports = class HTTP3Stream extends Duplex {
  constructor(session, quic = null) {
    super()

    this._session = session
    this._quic = null
    this._pendingOpen = null

    this._headers = undefined
    this._sentHeaders = undefined
    this._sentInfoHeaders = []
    this._sentTrailers = undefined
    this._endStream = false
    this._waitForTrailers = false
    this._trailersWanted = false

    this._expectedLength = -1
    this._writtenLength = 0

    this._ended = false
    this._finished = false
    this._rstCode = undefined
    this._priority = null
    this._timeout = new HTTP3Timeout(() => this.emit('timeout'))

    if (quic !== null) this._attach(quic)
  }

  get session() {
    return this._session
  }

  get id() {
    return this._quic === null ? undefined : this._quic.id
  }

  get pending() {
    return this._quic === null || this._quic.pending
  }

  get headers() {
    return this._headers
  }

  get headersSent() {
    return this._sentHeaders !== undefined
  }

  get sentHeaders() {
    return this._sentHeaders
  }

  get sentInfoHeaders() {
    return this._sentInfoHeaders
  }

  get sentTrailers() {
    return this._sentTrailers
  }

  get rstCode() {
    return this._rstCode
  }

  get priority() {
    if (this._quic !== null) return this._quic.priority

    return { level: 'default', incremental: false, ...this._priority }
  }

  setPriority(opts = {}) {
    if (this._quic === null) this._priority = { ...opts }
    else this._quic.setPriority(opts)
  }

  setTimeout(ms, ontimeout) {
    if (ontimeout) this.once('timeout', ontimeout)

    this._timeout.set(ms)

    return this
  }

  respond(fields = {}, opts = {}) {
    if (!this._session._server) throw HTTP3Error.INVALID_STATE('Only servers respond')
    if (this.destroyed) throw HTTP3Error.INVALID_STATE('Stream is destroyed')
    if (this.headersSent) throw HTTP3Error.HEADERS_SENT()

    const response = headers.response(fields, false)

    const status = response[':status']

    const bodyless = this._headers[':method'] === 'HEAD' || status === '204' || status === '304'

    this._sendHeaders(response, opts, bodyless)
  }

  additionalHeaders(fields) {
    if (!this._session._server) {
      throw HTTP3Error.INVALID_STATE('Only servers send additional headers')
    }
    if (this.destroyed) throw HTTP3Error.INVALID_STATE('Stream is destroyed')
    if (this.headersSent) throw HTTP3Error.HEADERS_SENT()

    const info = headers.response(fields, true)

    this._quic.sendInformationalHeaders(info)
    this._sentInfoHeaders.push(info)
  }

  sendTrailers(fields) {
    if (this.destroyed) throw HTTP3Error.INVALID_STATE('Stream is destroyed')
    if (!this.headersSent) throw HTTP3Error.INVALID_STATE('Trailers must follow the headers')
    if (this._sentTrailers !== undefined) {
      throw HTTP3Error.INVALID_STATE('Trailers were already sent')
    }

    const trailers = headers.trailers(fields)

    this._sentTrailers = trailers

    if (this._quic === null) return

    if (this._trailersWanted) this._quic.sendTrailers(trailers)
    else this._quic.pendingTrailers = trailers
  }

  close(code = constants.H3_NO_ERROR) {
    if (this.destroyed) return

    if (typeof code === 'number') code = BigInt(code)

    if (typeof code !== 'bigint') {
      throw HTTP3Error.INVALID_ARGUMENT('Code must be a number or bigint')
    }

    this._rstCode = code

    this.destroy()
  }

  _request(fields, opts) {
    const request = headers.request(fields, this._session._authority)

    this._sendHeaders(request, opts, request[':method'] === 'HEAD')
  }

  _sendHeaders(fields, opts, bodyless) {
    const { endStream = false, waitForTrailers = false } = opts

    if (typeof endStream !== 'boolean') {
      throw HTTP3Error.INVALID_ARGUMENT('options.endStream must be a boolean')
    }

    if (typeof waitForTrailers !== 'boolean') {
      throw HTTP3Error.INVALID_ARGUMENT('options.waitForTrailers must be a boolean')
    }

    const length = headers.contentLength(fields)

    if (!bodyless) this._expectedLength = length

    this._sentHeaders = fields
    this._endStream = endStream
    this._waitForTrailers = waitForTrailers && !endStream

    if (this._quic !== null) this._sendHeadersNow()

    if (endStream) this.end()
  }

  _sendHeadersNow() {
    const quic = this._quic

    if (this._waitForTrailers) quic.on('wanttrailers', this._onwanttrailers.bind(this))

    if (this._sentTrailers !== undefined) quic.pendingTrailers = this._sentTrailers

    if (this._priority !== null) quic.setPriority(this._priority)

    quic.sendHeaders(this._sentHeaders, { terminal: this._endStream })
  }

  _attach(quic) {
    this._quic = quic

    if (this.destroyed) return quic.destroy()

    quic
      .on('data', this._ondata.bind(this))
      .on('end', this._onend.bind(this))
      .on('finish', this._onfinish.bind(this))
      .on('error', this._onerror.bind(this))
      .on('close', this._onclose.bind(this))
      .on('trailers', this._ontrailers.bind(this))

    if (this._session._server) {
      this._headers = quic.headers
    } else {
      quic.on('headers', this._onresponse.bind(this)).on('info', this._oninfo.bind(this))
    }

    if (this.headersSent) this._sendHeadersNow()

    const cb = this._pendingOpen

    if (cb !== null) {
      this._pendingOpen = null
      cb(null)
    }
  }

  _open(cb) {
    if (this._quic !== null) return cb(null)

    this._pendingOpen = cb
  }

  _read() {
    this._quic.resume()
  }

  _write(data, encoding, cb) {
    if (this._expectedLength !== -1) {
      this._writtenLength += data.byteLength

      if (this._writtenLength > this._expectedLength) {
        return cb(HTTP3Error.CONTENT_LENGTH_MISMATCH())
      }
    }

    this._touch()

    if (this._quic.write(data)) cb(null)
    else this._quic.once('drain', cb)
  }

  _final(cb) {
    if (this._expectedLength !== -1 && this._writtenLength !== this._expectedLength) {
      return cb(HTTP3Error.CONTENT_LENGTH_MISMATCH())
    }

    // A response that is ended without one is an empty 200.
    if (!this.headersSent && this._session._server) this.respond()

    if (this._finished) return cb(null)

    this._quic.once('finish', () => cb(null)).end()
  }

  _destroy(err, cb) {
    this._timeout.clear()

    if (this._quic !== null) {
      if (this._rstCode !== undefined && err === null) {
        this._quic.destroy(QUICError.STREAM_ABORTED('Stream was closed', this._rstCode))
      } else {
        this._quic.destroy(err)
      }
    }

    const open = this._pendingOpen

    if (open !== null) {
      this._pendingOpen = null
      open(err || HTTP3Error.STREAM_CLOSED())
    }

    cb(err)
  }

  // Called for each activity of the stream, which delays its timeout and that
  // of its session.
  _touch() {
    this._timeout.touch()
    this._session._touch()
  }

  _ondata(data) {
    this._touch()

    if (this.push(data) === false) this._quic.pause()
  }

  _onend() {
    this._ended = true

    this.push(null)
  }

  _onfinish() {
    this._finished = true
  }

  _onerror(err) {
    if (err.code === 'STREAM_RESET' || err.code === 'STREAM_STOPPED') {
      this._rstCode = err.errorCode

      err = err.errorCode === constants.H3_NO_ERROR ? null : streamError(err.errorCode)
    }

    this.destroy(err)
  }

  _onclose() {
    if (this._ended && this._finished) return

    this.destroy(HTTP3Error.STREAM_CLOSED())
  }

  _onresponse(headers) {
    this._headers = headers

    this.emit('response', headers)
  }

  _oninfo(headers) {
    this.emit('headers', headers)
  }

  _ontrailers(trailers) {
    this.emit('trailers', trailers)
  }

  _onwanttrailers() {
    this._trailersWanted = true

    if (this._sentTrailers !== undefined) this._quic.sendTrailers(this._sentTrailers)
    else this.emit('wantTrailers')
  }
}

function streamError(code) {
  return HTTP3Error.STREAM_ERROR(`Stream closed with error code 0x${code.toString(16)}`, code)
}
