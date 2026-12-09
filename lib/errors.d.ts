/** An error produced by a failed HTTP/3 operation; `code` identifies the failure. */
declare class HTTP3Error extends Error {
  readonly code: string
  /** The error code a stream was reset with, for `STREAM_ERROR`. */
  readonly rstCode?: bigint

  /** An argument has the wrong type or value. */
  static INVALID_ARGUMENT(msg: string): HTTP3Error

  /** The operation does not fit the state of the session or stream. */
  static INVALID_STATE(msg: string): HTTP3Error

  /** A header is not valid to send. */
  static INVALID_HEADER(msg: string): HTTP3Error

  /** The headers of the stream were already sent. */
  static HEADERS_SENT(msg?: string): HTTP3Error

  /** The body sent does not match its `content-length`. */
  static CONTENT_LENGTH_MISMATCH(msg?: string): HTTP3Error

  /** The stream closed before both of its sides ended. */
  static STREAM_CLOSED(msg?: string): HTTP3Error

  /** The peer reset the stream with an error code other than `H3_NO_ERROR`. */
  static STREAM_ERROR(msg: string, rstCode: bigint): HTTP3Error
}

export = HTTP3Error
