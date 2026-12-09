declare const constants: {
  /** The error codes of HTTP/3, as of RFC 9114. */
  H3_NO_ERROR: bigint
  H3_GENERAL_PROTOCOL_ERROR: bigint
  H3_INTERNAL_ERROR: bigint
  H3_STREAM_CREATION_ERROR: bigint
  H3_CLOSED_CRITICAL_STREAM: bigint
  H3_FRAME_UNEXPECTED: bigint
  H3_FRAME_ERROR: bigint
  H3_EXCESSIVE_LOAD: bigint
  H3_ID_ERROR: bigint
  H3_SETTINGS_ERROR: bigint
  H3_MISSING_SETTINGS: bigint
  H3_REQUEST_REJECTED: bigint
  H3_REQUEST_CANCELLED: bigint
  H3_REQUEST_INCOMPLETE: bigint
  H3_MESSAGE_ERROR: bigint
  H3_CONNECT_ERROR: bigint
  H3_VERSION_FALLBACK: bigint
  /** The methods a request may use. */
  method: Record<string, string>
  /** The reason phrases of status codes. */
  status: Record<number, string>
}

export = constants
