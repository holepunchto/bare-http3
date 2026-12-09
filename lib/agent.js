const connect = require('./connect')
const HTTP3Error = require('./errors')

// Pools one session per authority for the requests of `ClientRequest`.
class HTTP3Agent {
  constructor(opts = {}) {
    const { keepAlive = false, ...connectOptions } = opts

    if (typeof keepAlive !== 'boolean') {
      throw HTTP3Error.INVALID_ARGUMENT('options.keepAlive must be a boolean')
    }

    this._keepAlive = keepAlive
    this._connectOptions = connectOptions
    this._sessions = new Map()
  }

  get keepAlive() {
    return this._keepAlive
  }

  getName(opts = {}) {
    const { host = 'localhost', port = 443, servername = '' } = opts

    return `${host}:${port}:${servername}`
  }

  destroy() {
    for (const { session } of this._sessions.values()) session.destroy()

    this._sessions.clear()
  }

  // Returns a session for `opts` and a function to call once the request on it
  // is done.
  _acquire(opts) {
    const name = this.getName(opts)

    let entry = this._sessions.get(name)

    if (entry === undefined) {
      entry = this._create(name, opts)
    } else if (entry.active === 0) {
      setRef(entry.session, true)
    }

    entry.active++

    let released = false

    return {
      session: entry.session,
      release: () => {
        if (released) return
        released = true

        this._release(name, entry)
      }
    }
  }

  _create(name, opts) {
    const session = createSession({ ...this._connectOptions, ...opts })

    const entry = { session, active: 0 }

    const forget = () => {
      if (this._sessions.get(name) === entry) this._sessions.delete(name)
    }

    // Failures reach the requests of the session through their streams.
    session.on('error', noop).on('goaway', forget).on('close', forget)

    this._sessions.set(name, entry)

    return entry
  }

  _release(name, entry) {
    if (--entry.active > 0) return

    if (this._keepAlive && this._sessions.get(name) === entry) {
      setRef(entry.session, false)
    } else {
      if (this._sessions.get(name) === entry) this._sessions.delete(name)

      entry.session.close()
    }
  }

  static global = new HTTP3Agent({ keepAlive: true })
}

module.exports = HTTP3Agent

// A session for a single request, as with `agent: false`.
HTTP3Agent.single = function single(opts) {
  const session = createSession(opts)

  session.on('error', noop)

  return { session, release: () => session.close() }
}

function createSession(opts) {
  const { host = 'localhost', port = 443, ...rest } = opts

  const hostname = host.includes(':') ? `[${host}]` : host

  return connect(`https://${hostname}:${port}`, rest)
}

// An idle session that is kept alive must not keep the process alive.
function setRef(session, ref) {
  const quic = session.quic

  if (quic === null || quic.endpoint.destroyed) return

  if (ref) quic.endpoint.ref()
  else quic.endpoint.unref()
}

function noop() {}
