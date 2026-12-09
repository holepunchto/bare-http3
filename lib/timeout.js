const HTTP3Error = require('./errors')

// A timeout that restarts with each activity. Like those of sockets in
// Node.js, it does not keep the process alive.
module.exports = class HTTP3Timeout {
  constructor(ontimeout) {
    this._ontimeout = ontimeout
    this._timer = null
  }

  set(ms) {
    if (typeof ms !== 'number' || !(ms >= 0)) {
      throw HTTP3Error.INVALID_ARGUMENT('Timeout must be a non-negative number')
    }

    this.clear()

    if (ms === 0) return

    this._timer = setTimeout(this._ontimeout, ms)
    this._timer.unref()
  }

  touch() {
    if (this._timer !== null) this._timer.refresh()
  }

  clear() {
    if (this._timer === null) return

    clearTimeout(this._timer)

    this._timer = null
  }
}
