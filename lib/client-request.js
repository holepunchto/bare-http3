const HTTP3OutgoingMessage = require('./outgoing-message')
const HTTP3IncomingMessage = require('./incoming-message')
const HTTP3Agent = require('./agent')
const HTTP3Error = require('./errors')
const constants = require('./constants')

// The readable side carries nothing, and ends with the response, so that the
// request closes with it as in Node.js.
module.exports = class HTTP3ClientRequest extends HTTP3OutgoingMessage.Duplex {
  constructor(opts = {}, onresponse) {
    super()

    const {
      method = 'GET',
      path = '/',
      headers = {},
      hostname,
      host = hostname || 'localhost',
      port = 443,
      agent = HTTP3Agent.global,
      auth,
      timeout = agent === false ? undefined : agent.timeout,
      protocol,
      ...connectOptions
    } = opts

    if (typeof method !== 'string') {
      throw HTTP3Error.INVALID_ARGUMENT('options.method must be a string')
    }
    if (typeof path !== 'string') throw HTTP3Error.INVALID_ARGUMENT('options.path must be a string')

    this._method = method.toUpperCase()
    this._path = path
    this._host = host
    this._port = port
    this._agent = agent
    this._res = null

    for (const [name, value] of Object.entries(headers)) this.setHeader(name, value)

    if (auth !== undefined && !this.hasHeader('authorization')) {
      this.setHeader('authorization', 'Basic ' + Buffer.from(auth).toString('base64'))
    }

    if (onresponse) this.once('response', onresponse)

    if (timeout !== undefined) this.setTimeout(timeout)

    const target = { ...connectOptions, host, port }

    const { session, release } =
      agent === false ? HTTP3Agent.single(target) : agent._acquire(target)

    this._session = session
    this._release = release

    this.on('close', this._onrequestclose.bind(this))
  }

  get method() {
    return this._method
  }

  get path() {
    return this._path
  }

  get host() {
    return this._host
  }

  get protocol() {
    return 'https:'
  }

  get agent() {
    return this._agent
  }

  get session() {
    return this._session
  }

  _flush(endStream) {
    const headers = { ...this._headers, ':method': this._method, ':path': this._path }

    const stream = this._session.request(headers, { endStream })

    this._stream = stream

    stream
      .on('response', this._onresponse.bind(this))
      .on('headers', this._oninformation.bind(this))
      .on('error', this._onerror.bind(this))
      .on('close', this._release)

    this._applyTimeout()

    return stream
  }

  _read() {}

  _destroy(err, cb) {
    if (this._stream !== null && (this._res === null || !this._res.complete)) {
      if (err) this._stream.destroy(err)
      else this._stream.close(constants.H3_REQUEST_CANCELLED)
    }

    cb(err)
  }

  _onresponse(headers) {
    const fields = Object.assign(Object.create(null), headers)

    delete fields[':status']

    this._res = new HTTP3IncomingMessage(this._stream, fields, {
      statusCode: Number(headers[':status'])
    })

    this._res.on('close', () => this.push(null))

    this.emit('response', this._res)
  }

  _oninformation(headers) {
    this.emit('information', { statusCode: Number(headers[':status']), headers })
  }

  // Once there is a response, failures are reported on it instead.
  _onerror(err) {
    if (this._res === null) this.destroy(err)
  }

  _onrequestclose() {
    if (this._stream === null) this._release()
  }
}
