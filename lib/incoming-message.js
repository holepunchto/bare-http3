const { Readable } = require('bare-stream')

// A request a server received, or a response a client received, reading the
// body from its stream.
module.exports = class HTTP3IncomingMessage extends Readable {
  constructor(stream, headers, opts = {}) {
    super()

    this._stream = stream
    this._headers = headers
    this._trailers = Object.create(null)
    this._complete = false
    this._timeoutBound = false

    this._method = opts.method || ''
    this._url = opts.url || ''
    this._statusCode = opts.statusCode || 0

    stream
      .on('data', this._ondata.bind(this))
      .on('end', this._onend.bind(this))
      .on('trailers', this._ontrailers.bind(this))
      .on('error', this._abort.bind(this))
      .on('close', this._onclose.bind(this))
  }

  get stream() {
    return this._stream
  }

  get headers() {
    return this._headers
  }

  get trailers() {
    return this._trailers
  }

  get method() {
    return this._method
  }

  get url() {
    return this._url
  }

  get authority() {
    return this._headers[':authority'] || this._headers.host
  }

  get scheme() {
    return this._headers[':scheme']
  }

  get statusCode() {
    return this._statusCode
  }

  get statusMessage() {
    return ''
  }

  get httpVersion() {
    return '3'
  }

  get httpVersionMajor() {
    return 3
  }

  get httpVersionMinor() {
    return 0
  }

  get complete() {
    return this._complete
  }

  setTimeout(ms, ontimeout) {
    if (ontimeout) this.once('timeout', ontimeout)

    if (!this._timeoutBound) {
      this._timeoutBound = true
      this._stream.on('timeout', () => this.emit('timeout'))
    }

    this._stream.setTimeout(ms)

    return this
  }

  _read() {
    this._stream.resume()
  }

  _destroy(err, cb) {
    if (!this._complete) this._stream.destroy(err)

    cb(err)
  }

  _ondata(data) {
    if (this.push(data) === false) this._stream.pause()
  }

  _onend() {
    this._complete = true

    this.push(null)
  }

  _ontrailers(trailers) {
    this._trailers = trailers
  }

  // The failure is only reported as an error if someone is there to hear it, as
  // Node.js does. `complete` still tells that the message stops short.
  _abort(err = null) {
    if (err !== null && this.listenerCount('error') > 0) this.destroy(err)
    else this.destroy()
  }

  _onclose() {
    if (!this._complete) this._abort()
  }
}
