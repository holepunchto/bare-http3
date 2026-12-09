const { Writable, isFinished } = require('bare-stream')
const HTTP3Error = require('./errors')

// The header bag and body of a message that is sent, shared by responses and
// requests. Subclasses send the headers with `_flush()`, which returns the
// stream that carries the body.
module.exports = class HTTP3OutgoingMessage extends Writable {
  constructor() {
    super()

    this._stream = null
    this._headers = Object.create(null)
    this._trailers = null
  }

  get stream() {
    return this._stream
  }

  get headersSent() {
    return this._stream !== null && this._stream.headersSent
  }

  setHeader(name, value) {
    this._checkHeader(name)

    this._headers[name.toLowerCase()] = value

    return this
  }

  appendHeader(name, value) {
    this._checkHeader(name)

    const key = name.toLowerCase()
    const existing = this._headers[key]

    this._headers[key] = existing === undefined ? value : [].concat(existing, value)

    return this
  }

  getHeader(name) {
    return this._headers[name.toLowerCase()]
  }

  getHeaders() {
    return Object.assign(Object.create(null), this._headers)
  }

  getHeaderNames() {
    return Object.keys(this._headers)
  }

  hasHeader(name) {
    return name.toLowerCase() in this._headers
  }

  removeHeader(name) {
    if (this.headersSent) throw HTTP3Error.HEADERS_SENT()

    delete this._headers[name.toLowerCase()]
  }

  addTrailers(trailers) {
    this._trailers = { ...this._trailers, ...trailers }
  }

  flushHeaders() {
    if (!this.headersSent) this._flush(false)
  }

  _checkHeader(name) {
    if (this.headersSent) throw HTTP3Error.HEADERS_SENT()

    if (typeof name !== 'string' || name.length === 0) {
      throw HTTP3Error.INVALID_ARGUMENT('Header name must be a non-empty string')
    }
  }

  _write(data, encoding, cb) {
    let stream

    try {
      stream = this.headersSent ? this._stream : this._flush(false)
    } catch (err) {
      return cb(err)
    }

    if (stream.write(data)) cb(null)
    else stream.once('drain', () => cb(null))
  }

  _final(cb) {
    let stream

    try {
      // A message without body or trailers ends with its headers.
      stream = this.headersSent ? this._stream : this._flush(this._trailers === null)

      if (this._trailers !== null) stream.sendTrailers(this._trailers)
    } catch (err) {
      return cb(err)
    }

    if (isFinished(stream)) return cb(null)

    stream.once('finish', () => cb(null)).end()
  }

  _destroy(err, cb) {
    if (this._stream !== null && !isFinished(this._stream)) this._stream.destroy(err)

    cb(err)
  }
}
