import EventEmitter from 'bare-events'
import { Duplex, DuplexEvents, Readable, Writable } from 'bare-stream'
import {
  QUICApplicationOptions,
  QUICApplicationSettings,
  QUICConnectOptions,
  QUICCredential,
  QUICHeaders,
  QUICIdentity,
  QUICIncomingHeaders,
  QUICListenOptions,
  QUICSession,
  QUICSocketAddress,
  QUICStreamPriority
} from 'bare-quic'
import constants from './lib/constants'
import HTTP3Error from './lib/errors'

export { constants, HTTP3Error, HTTP3Error as errors }

/** The methods a request may use, for compatibility with `node:http`. */
export const METHODS: string[]

/** The reason phrases of status codes, for compatibility with `node:http`. */
export const STATUS_CODES: Record<number, string>

/** The HTTP/3 settings of a peer. */
export type HTTP3Settings = QUICApplicationSettings

/**
 * Headers to send. Names are lowercased, numbers are sent as strings, and arrays send a header once
 * per value. Headers that are `undefined` are left out.
 */
export type HTTP3Headers = QUICHeaders

/** Received headers, with lowercase names, arrays for repeated headers, and no prototype. */
export type HTTP3IncomingHeaders = QUICIncomingHeaders

/** Options for sending the headers of a request or response. */
export interface HTTP3SendOptions {
  /** Whether the headers end the stream, leaving it without body. Defaults to `false`. */
  endStream?: boolean
  /**
   * Whether to emit `'wantTrailers'` once the body is sent, so that `sendTrailers()` can follow.
   * Defaults to `false`.
   */
  waitForTrailers?: boolean
}

/** Events emitted by an `HTTP3Stream`. */
export interface HTTP3StreamEvents extends DuplexEvents {
  /** Emitted on a client stream when the response headers arrive. */
  response: [headers: HTTP3IncomingHeaders]
  /** Emitted on a client stream for each informational (1xx) response. */
  headers: [headers: HTTP3IncomingHeaders]
  /** Emitted when the trailers of the peer arrive. */
  trailers: [trailers: HTTP3IncomingHeaders]
  /** Emitted once the body is sent when `waitForTrailers` was set. Call `sendTrailers()` then. */
  wantTrailers: []
  /** Emitted when the stream was idle for the time set with `setTimeout()`. */
  timeout: []
}

/**
 * A request and its response, as a duplex stream of their bodies. Clients write the request body
 * and read the response body, and servers do the opposite.
 */
export interface HTTP3Stream<M extends HTTP3StreamEvents = HTTP3StreamEvents> extends Duplex<M> {
  readonly session: HTTP3Session
  /** The QUIC stream ID, or `undefined` until the stream is opened. */
  readonly id: bigint | undefined
  /** Whether the stream is still waiting to be opened. */
  readonly pending: boolean
  /** The request headers on servers, or the response headers on clients once received. */
  readonly headers: HTTP3IncomingHeaders | undefined
  readonly headersSent: boolean
  readonly sentHeaders: HTTP3Headers | undefined
  readonly sentInfoHeaders: HTTP3Headers[]
  readonly sentTrailers: HTTP3Headers | undefined
  /** The error code the stream was reset with, by either side, or `undefined`. */
  readonly rstCode: bigint | undefined
  /**
   * The priority of the stream. On servers, this is the priority the client asked for, unless the
   * server set one.
   */
  readonly priority: Required<QUICStreamPriority>

  /** Change the priority of the stream. Clients send it to the server. */
  setPriority(priority: QUICStreamPriority): void

  /**
   * Emit `'timeout'` once the stream has sent and received nothing for `ms` milliseconds, or never
   * if `ms` is `0`. The stream is not closed by it. The timer does not keep the process alive.
   */
  setTimeout(ms: number, ontimeout?: () => void): this

  /**
   * Send the response headers. `:status` defaults to `200`, and must be at least `200`. Only servers
   * respond. Ending a stream without responding sends an empty `200`.
   */
  respond(headers?: HTTP3Headers, opts?: HTTP3SendOptions): void

  /** Send informational (1xx) headers ahead of the response. Only servers send these. */
  additionalHeaders(headers: HTTP3Headers): void

  /**
   * Send trailers after the body. Call it in a `'wantTrailers'` listener, or at any time before the
   * stream ends.
   */
  sendTrailers(trailers: HTTP3Headers): void

  /**
   * Reset the stream with `code`. A stream reset with `H3_NO_ERROR` closes without error. Defaults to
   * `constants.H3_NO_ERROR`.
   */
  close(code?: number | bigint): void
}

export class HTTP3Stream {}

/** Events emitted by an `HTTP3Session`. */
export interface HTTP3SessionEvents {
  /** Emitted on clients once the handshake completes. */
  connect: [session: HTTP3Session]
  /** Emitted on servers for each request, once its headers arrive. */
  stream: [stream: HTTP3Stream, headers: HTTP3IncomingHeaders]
  /**
   * Emitted when the peer sends GOAWAY, with the ID of the last stream it may still process. Clients
   * cannot send more requests after it.
   */
  goaway: [id: bigint]
  /** Emitted with the HTTP/3 settings of the peer, once they arrive. */
  remoteSettings: [settings: HTTP3Settings]
  /** Emitted when the session was idle for the time set with `setTimeout()`. */
  timeout: []
  error: [err: Error]
  close: []
}

/** An HTTP/3 connection between a client and a server. */
export interface HTTP3Session extends EventEmitter<HTTP3SessionEvents> {
  /** Always `true`. */
  readonly encrypted: true
  /** Whether a client session is still connecting. */
  readonly connecting: boolean
  /** Whether the session is closing or closed. */
  readonly closed: boolean
  readonly destroyed: boolean
  /** The negotiated ALPN protocol, `'h3'` once connected. */
  readonly alpnProtocol: string | undefined
  /** The underlying QUIC session, or `null` until a client session has one. */
  readonly quic: QUICSession | null
  /** The HTTP/3 settings sent to the peer, or `undefined` until a client session connects. */
  readonly localSettings: Required<QUICApplicationOptions> | undefined
  /** The HTTP/3 settings of the peer, or `undefined` until they arrive. */
  readonly remoteSettings: HTTP3Settings | undefined

  /**
   * Emit `'timeout'` once no stream of the session has sent or received anything for `ms`
   * milliseconds, or never if `ms` is `0`. The session is not closed by it. The timer does not keep
   * the process alive.
   */
  setTimeout(ms: number, ontimeout?: () => void): this

  /**
   * Send a request. `:method` defaults to `GET`, `:scheme` to `https`, `:authority` to the authority
   * of the session, and `:path` to `/`. Only clients send requests.
   */
  request(headers?: HTTP3Headers, opts?: HTTP3SendOptions): HTTP3Stream

  /** Close the session once its streams are done, sending GOAWAY first. */
  close(cb?: () => void): void

  /** Close the session at once, with `code` if given. */
  destroy(err?: Error | null, code?: number | bigint): void
}

export class HTTP3Session {}

/** Options for `connect()`. These are the options of `bare-quic` connections, without `alpn`. */
export interface HTTP3ConnectOptions extends Omit<QUICConnectOptions, 'alpn'> {}

/** Options for `createServer()`. These are the options of `bare-quic` listeners, without `alpn`. */
export interface HTTP3ServerOptions extends Omit<QUICListenOptions, 'alpn' | 'sni' | 'endpoint'> {
  /** The certificate chain of the server, given together with `key`. */
  cert?: QUICCredential | QUICCredential[]
  /** The private key of the server, given together with `cert`. */
  key?: QUICCredential | QUICCredential[]
  /**
   * Identities by host name, as for `bare-quic`. The identity of `cert` and `key` serves names that
   * have none.
   */
  sni?: Record<string, QUICIdentity>
}

/** Events emitted by an `HTTP3Server`. */
export interface HTTP3ServerEvents {
  listening: []
  /** Emitted for each new session. */
  session: [session: HTTP3Session]
  /** Emitted for each request of any session. */
  stream: [stream: HTTP3Stream, headers: HTTP3IncomingHeaders]
  /** Emitted when a session fails. */
  sessionError: [err: Error, session: HTTP3Session]
  /** Emitted for each request when there is a listener, with the API of `node:http`. */
  request: [req: HTTP3IncomingMessage, res: HTTP3ServerResponse]
  error: [err: Error]
  close: []
}

export interface HTTP3Server extends EventEmitter<HTTP3ServerEvents> {
  readonly listening: boolean

  /** The address the server listens on, or `null` until it does. */
  address(): QUICSocketAddress | null

  /** Listen on UDP `port` of `host`. Defaults to port `0` of `0.0.0.0`. */
  listen(port?: number, host?: string, cb?: () => void): this
  listen(port: number, cb: () => void): this
  listen(cb: () => void): this

  /** Stop accepting sessions and close the current ones once their streams are done. */
  close(cb?: () => void): this
}

export class HTTP3Server {
  constructor(opts?: HTTP3ServerOptions, onrequest?: HTTP3RequestListener)
}

export { HTTP3Server as Server }

/**
 * Connect to `authority`, an `https:` URL. Host names are resolved with `bare-dns`, and are checked
 * against the certificate of the server unless `servername` says otherwise.
 */
export function connect(
  authority: string | URL,
  opts?: HTTP3ConnectOptions,
  onconnect?: (session: HTTP3Session) => void
): HTTP3Session

export function connect(
  authority: string | URL,
  onconnect: (session: HTTP3Session) => void
): HTTP3Session

export function createServer(
  opts?: HTTP3ServerOptions,
  onrequest?: HTTP3RequestListener
): HTTP3Server

export function createServer(onrequest: HTTP3RequestListener): HTTP3Server

export type HTTP3RequestListener = (req: HTTP3IncomingMessage, res: HTTP3ServerResponse) => void

/**
 * A request a server received, or a response a client received, with the API of `node:http`. The
 * body is read from it.
 */
export interface HTTP3IncomingMessage extends Readable {
  /** The stream that carries the message. */
  readonly stream: HTTP3Stream
  /**
   * The headers of the message. Those of requests keep their pseudo-headers, as in `node:http2`,
   * while those of responses leave out `:status`.
   */
  readonly headers: HTTP3IncomingHeaders
  /** The trailers of the message, empty until they arrive. */
  readonly trailers: HTTP3IncomingHeaders
  /** The method of a request, or `''`. */
  readonly method: string
  /** The path of a request, or `''`. */
  readonly url: string
  readonly authority: string | undefined
  readonly scheme: string | undefined
  /** The status of a response, or `0`. */
  readonly statusCode: number
  /** Always `''`, as HTTP/3 has no status messages. */
  readonly statusMessage: ''
  readonly httpVersion: '3'
  readonly httpVersionMajor: 3
  readonly httpVersionMinor: 0
  /** Whether the whole message arrived. */
  readonly complete: boolean

  /** Like `setTimeout()` of the stream that carries the message. */
  setTimeout(ms: number, ontimeout?: () => void): this
}

export class HTTP3IncomingMessage {}

export { HTTP3IncomingMessage as IncomingMessage }

/** The headers and body of a message that is sent, with the API of `node:http`. */
export interface HTTP3OutgoingMessage extends Writable {
  /** The stream that carries the message, or `null` until a request is sent. */
  readonly stream: HTTP3Stream | null
  readonly headersSent: boolean

  setHeader(name: string, value: string | number | (string | number)[]): this
  appendHeader(name: string, value: string | number | (string | number)[]): this
  getHeader(name: string): string | number | (string | number)[] | undefined
  getHeaders(): HTTP3Headers
  getHeaderNames(): string[]
  hasHeader(name: string): boolean
  removeHeader(name: string): void

  /** Add trailers to send after the body. */
  addTrailers(trailers: HTTP3Headers): void

  /** Send the headers now, ahead of the body. */
  flushHeaders(): void

  /**
   * Like `setTimeout()` of the stream that carries the message, which applies once there is one.
   * The `'timeout'` event of the stream is emitted on the message too.
   */
  setTimeout(ms: number, ontimeout?: () => void): this
}

export interface HTTP3ServerResponse extends HTTP3OutgoingMessage {
  readonly stream: HTTP3Stream
  readonly req: HTTP3IncomingMessage
  /** The status to respond with, from `200` to `599`. Defaults to `200`. */
  statusCode: number
  /** Always `''`, and ignored when set, as HTTP/3 has no status messages. */
  statusMessage: string

  /** Set the status and headers, and send them. A `date` header is added unless set. */
  writeHead(statusCode: number, headers?: HTTP3Headers): this
  writeHead(statusCode: number, statusMessage: string, headers?: HTTP3Headers): this

  /** Send a `100 Continue` informational response. */
  writeContinue(): void

  /** Send a `103 Early Hints` informational response with `hints` as its headers. */
  writeEarlyHints(hints: HTTP3Headers): void
}

export class HTTP3ServerResponse {}

export { HTTP3ServerResponse as ServerResponse }

/** Events emitted by an `HTTP3ClientRequest`. */
export interface HTTP3ClientRequestEvents {
  /** Emitted when the response headers arrive. */
  response: [res: HTTP3IncomingMessage]
  /** Emitted for each informational (1xx) response. */
  information: [info: { statusCode: number; headers: HTTP3IncomingHeaders }]
  /** Emitted when the request fails before there is a response. */
  error: [err: Error]
  /** Emitted when the stream of the request was idle for the time of `setTimeout()`. */
  timeout: []
}

/** Options for `request()`. The options of `connect()` are also accepted. */
export interface HTTP3RequestOptions extends HTTP3ConnectOptions {
  /** Only `'https:'` is supported. */
  protocol?: string
  /** The host to connect to. Defaults to `'localhost'`. */
  host?: string
  /** Takes precedence over `host`. */
  hostname?: string
  /** Defaults to `443`. */
  port?: number | string
  /** Defaults to `'GET'`. */
  method?: string
  /** The path and query of the request. Defaults to `'/'`. */
  path?: string
  headers?: HTTP3Headers
  /** Credentials, as `user:password`, to send as basic authorization. */
  auth?: string
  /**
   * The agent whose sessions to use, or `false` for a session of the request alone. Defaults to
   * `globalAgent`.
   */
  agent?: HTTP3Agent | false
  /** Calls `setTimeout()` with it. Defaults to the `timeout` of the agent. */
  timeout?: number
}

/**
 * A request sent by a client, with the API of `node:http`. The request body is written to it. The
 * headers are sent with the first write, `flushHeaders()` or `end()`. The request closes with its
 * response, and destroying it before the response is complete cancels the request.
 */
export interface HTTP3ClientRequest extends HTTP3OutgoingMessage {
  readonly method: string
  readonly path: string
  readonly host: string
  readonly protocol: 'https:'
  readonly agent: HTTP3Agent | false
  /** The session the request is sent on. */
  readonly session: HTTP3Session
}

export class HTTP3ClientRequest {
  constructor(opts?: HTTP3RequestOptions, onresponse?: (res: HTTP3IncomingMessage) => void)
}

export { HTTP3ClientRequest as ClientRequest }

/** Options for an `HTTP3Agent`. The options of `connect()` are also accepted, for every session. */
export interface HTTP3AgentOptions extends HTTP3ConnectOptions {
  /**
   * Whether to keep sessions open once their requests are done, for later requests to reuse. An
   * idle session does not keep the process alive. Defaults to `false`.
   */
  keepAlive?: boolean
  /** The timeout of requests that set none, in milliseconds. */
  timeout?: number
}

/**
 * Pools one session per host, port, server name and TLS options for the requests that use it.
 * Credentials count as the same only if they are the same buffers.
 */
export interface HTTP3Agent {
  readonly keepAlive: boolean
  readonly timeout: number | undefined

  /** The name of the session for `opts`. */
  getName(opts?: HTTP3RequestOptions): string

  /** Close every session of the agent at once. */
  destroy(): void
}

export class HTTP3Agent {
  constructor(opts?: HTTP3AgentOptions)

  /** The agent that requests use by default, with `keepAlive` set. */
  static global: HTTP3Agent
}

export { HTTP3Agent as Agent }

/** The agent that requests use by default, with `keepAlive` set. */
export const globalAgent: HTTP3Agent

/** Send a request to `url`, an `https:` URL. The options override the parts of the URL. */
export function request(
  url: string | URL,
  opts?: HTTP3RequestOptions,
  onresponse?: (res: HTTP3IncomingMessage) => void
): HTTP3ClientRequest

export function request(
  url: string | URL,
  onresponse: (res: HTTP3IncomingMessage) => void
): HTTP3ClientRequest

export function request(
  opts: HTTP3RequestOptions,
  onresponse?: (res: HTTP3IncomingMessage) => void
): HTTP3ClientRequest

/** Like `request()`, but ends the request at once. */
export function get(
  url: string | URL,
  opts?: HTTP3RequestOptions,
  onresponse?: (res: HTTP3IncomingMessage) => void
): HTTP3ClientRequest

export function get(
  url: string | URL,
  onresponse: (res: HTTP3IncomingMessage) => void
): HTTP3ClientRequest
