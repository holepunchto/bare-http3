module.exports = class HTTP3Error extends Error {
  constructor(msg, fn = HTTP3Error, code = fn.name) {
    super(`${code}: ${msg}`)
    this.code = code

    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, fn)
    }
  }

  get name() {
    return 'HTTP3Error'
  }

  static INVALID_ARGUMENT(msg) {
    return new HTTP3Error(msg, HTTP3Error.INVALID_ARGUMENT)
  }

  static INVALID_STATE(msg) {
    return new HTTP3Error(msg, HTTP3Error.INVALID_STATE)
  }

  static INVALID_HEADER(msg) {
    return new HTTP3Error(msg, HTTP3Error.INVALID_HEADER)
  }

  static HEADERS_SENT(msg = 'Headers were already sent') {
    return new HTTP3Error(msg, HTTP3Error.HEADERS_SENT)
  }

  static CONTENT_LENGTH_MISMATCH(msg = 'Body does not match content-length') {
    return new HTTP3Error(msg, HTTP3Error.CONTENT_LENGTH_MISMATCH)
  }

  static STREAM_CLOSED(msg = 'Stream closed before it ended') {
    return new HTTP3Error(msg, HTTP3Error.STREAM_CLOSED)
  }

  static STREAM_ERROR(msg, rstCode) {
    const err = new HTTP3Error(msg, HTTP3Error.STREAM_ERROR)
    err.rstCode = rstCode
    return err
  }
}
