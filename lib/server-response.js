const HTTP3OutgoingMessage = require('./outgoing-message')
const HTTP3Error = require('./errors')

module.exports = class HTTP3ServerResponse extends HTTP3OutgoingMessage {
  constructor(stream, req) {
    super()

    this._stream = stream
    this._req = req
    this._statusCode = 200

    stream.on('error', this._abort.bind(this))
  }

  get req() {
    return this._req
  }

  get statusCode() {
    return this._statusCode
  }

  set statusCode(value) {
    if (!Number.isInteger(value) || value < 200 || value > 599) {
      throw HTTP3Error.INVALID_ARGUMENT(`Invalid status code ${value}`)
    }

    this._statusCode = value
  }

  // HTTP/3 has no status messages.
  get statusMessage() {
    return ''
  }

  set statusMessage(value) {}

  writeHead(statusCode, statusMessage, headers) {
    if (this.headersSent) throw HTTP3Error.HEADERS_SENT()

    if (typeof statusMessage === 'object' && statusMessage !== null) headers = statusMessage

    this.statusCode = statusCode

    if (headers) {
      for (const [name, value] of Object.entries(headers)) this.setHeader(name, value)
    }

    this._flush(false)

    return this
  }

  writeContinue() {
    this._stream.additionalHeaders({ ':status': 100 })
  }

  writeEarlyHints(hints) {
    this._stream.additionalHeaders({ ...hints, ':status': 103 })
  }

  _flush(endStream) {
    const headers = { ...this._headers, ':status': this._statusCode }

    if (headers.date === undefined) headers.date = new Date().toUTCString()

    this._stream.respond(headers, { endStream })

    return this._stream
  }

  _abort(err) {
    if (this.listenerCount('error') > 0) this.destroy(err)
    else this.destroy()
  }
}
