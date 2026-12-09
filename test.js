const test = require('brittle')
const http3 = require('.')

const cert = require('./test/fixtures/cert.pem', { with: { type: 'binary' } })
const key = require('./test/fixtures/key.pem', { with: { type: 'binary' } })

test('request and response', async (t) => {
  const { session } = await pair(t, (stream, headers) => {
    t.is(headers[':method'], 'POST')
    t.is(headers[':path'], '/echo')

    stream.respond({ ':status': 201, 'content-type': 'text/plain' })
    stream.pipe(stream)
  })

  const req = session.request({ ':method': 'POST', ':path': '/echo' })

  req.end('hello')

  const [headers] = await once(req, 'response')

  t.is(headers[':status'], '201')
  t.is(headers['content-type'], 'text/plain')
  t.is((await collect(req)).toString(), 'hello')
})

test('request fills in the pseudo-headers', async (t) => {
  t.plan(4)

  const { session, server } = await pair(t, (stream, headers) => {
    t.is(headers[':method'], 'GET')
    t.is(headers[':scheme'], 'https')
    t.is(headers[':authority'], `127.0.0.1:${server.address().port}`)
    t.is(headers[':path'], '/')

    stream.respond({}, { endStream: true })
  })

  const req = session.request({}, { endStream: true })

  await collect(req)
})

test('response without body and implicit 200', async (t) => {
  const { session } = await pair(t, (stream) => {
    if (stream.headers[':path'] === '/empty') {
      stream.respond({ ':status': 204 }, { endStream: true })
    } else {
      stream.end('implicit')
    }
  })

  const empty = session.request({ ':path': '/empty' }, { endStream: true })
  const implicit = session.request({ ':path': '/implicit' }, { endStream: true })

  const [emptyHeaders] = await once(empty, 'response')
  const [implicitHeaders] = await once(implicit, 'response')

  t.is(emptyHeaders[':status'], '204')
  t.is((await collect(empty)).length, 0)
  t.is(implicitHeaders[':status'], '200')
  t.is((await collect(implicit)).toString(), 'implicit')
})

test('informational headers', async (t) => {
  const { session } = await pair(t, (stream) => {
    stream.additionalHeaders({ ':status': 103, link: '</style.css>' })
    stream.respond({}, { endStream: true })
  })

  const req = session.request({}, { endStream: true })

  const [info] = await once(req, 'headers')
  const [headers] = await once(req, 'response')

  t.is(info[':status'], '103')
  t.is(info.link, '</style.css>')
  t.is(headers[':status'], '200')
})

test('trailers with waitForTrailers', async (t) => {
  const { session } = await pair(t, (stream) => {
    stream.respond({}, { waitForTrailers: true })
    stream.on('wantTrailers', () => stream.sendTrailers({ 'x-checksum': 'abc' }))
    stream.end('body')
  })

  const req = session.request({}, { endStream: true })

  const trailers = once(req, 'trailers')

  t.is((await collect(req)).toString(), 'body')
  t.is((await trailers)[0]['x-checksum'], 'abc')
})

test('trailers sent before the end', async (t) => {
  const { session } = await pair(t, async (stream) => {
    const body = await collect(stream)

    stream.respond()
    stream.sendTrailers({ 'x-length': body.length })
    stream.end(body)
  })

  const req = session.request({ ':method': 'POST' })

  req.end('four')

  const trailers = once(req, 'trailers')

  t.is((await collect(req)).toString(), 'four')
  t.is((await trailers)[0]['x-length'], '4')
})

test('invalid headers are refused before sending', async (t) => {
  const { session } = await pair(t, () => t.fail('no stream expected'))

  t.exception(() => session.request({ connection: 'keep-alive' }), /INVALID_HEADER/)
  t.exception(() => session.request({ te: 'gzip' }), /INVALID_HEADER/)
  t.exception(() => session.request({ ':status': '200' }), /INVALID_HEADER/)
  t.exception(() => session.request({ 'bad name': 'x' }), /INVALID_HEADER/)
  t.exception(() => session.request({ 'x-value': 'a\r\nb' }), /INVALID_HEADER/)
  t.exception(() => session.request({ ':method': 'CONNECT', ':path': '/' }), /INVALID_HEADER/)
})

test('response status must fit its kind', async (t) => {
  t.plan(3)

  const { session } = await pair(t, (stream) => {
    t.exception(() => stream.respond({ ':status': 103 }), /INVALID_HEADER/)
    t.exception(() => stream.additionalHeaders({ ':status': 200 }), /INVALID_HEADER/)
    t.exception(() => stream.respond({ ':status': 600 }), /INVALID_HEADER/)

    stream.respond({}, { endStream: true })
  })

  await collect(session.request({}, { endStream: true }))
})

test('body longer than content-length fails the stream', async (t) => {
  const { session } = await pair(t, (stream) => {
    stream.respond({ 'content-length': 2 })
    stream.on('error', (err) => t.is(err.code, 'CONTENT_LENGTH_MISMATCH'))
    stream.end('too long')
  })

  const req = session.request({}, { endStream: true })

  await t.exception(collect(req))
})

test('content-length of a HEAD response is not checked against the body', async (t) => {
  const { session } = await pair(t, (stream) => {
    stream.respond({ 'content-length': 42 }, { endStream: true })
  })

  const req = session.request({ ':method': 'HEAD' }, { endStream: true })

  const [headers] = await once(req, 'response')

  t.is(headers['content-length'], '42')
  t.is((await collect(req)).length, 0)
})

test('close with a code resets the stream for the peer', async (t) => {
  t.plan(2)

  const { session } = await pair(t, (stream) => {
    stream.close(http3.constants.H3_REQUEST_REJECTED)
  })

  const req = session.request({}, { endStream: true })

  req.on('error', (err) => {
    t.is(err.code, 'STREAM_ERROR')
    t.is(req.rstCode, http3.constants.H3_REQUEST_REJECTED)
  })
})

test('request before the session connects', async (t) => {
  const { server } = await pair(t, (stream) => stream.respond({}, { endStream: true }))

  const session = http3.connect(`https://127.0.0.1:${server.address().port}`, {
    ca: [cert],
    servername: 'localhost'
  })

  t.teardown(() => session.destroy())

  t.ok(session.connecting)

  const req = session.request({}, { endStream: true })

  const [headers] = await once(req, 'response')

  t.is(headers[':status'], '200')
  t.absent(session.connecting)
})

test('connect emits connect and close', async (t) => {
  const { server } = await pair(t, () => {})

  const session = http3.connect(`https://127.0.0.1:${server.address().port}`, {
    ca: [cert],
    servername: 'localhost'
  })

  await once(session, 'connect')

  t.is(session.alpnProtocol, 'h3')

  session.close()

  await once(session, 'close')

  t.ok(session.destroyed)
  t.exception(() => session.request(), /INVALID_STATE/)
})

test('server close sends goaway', async (t) => {
  const { session, server } = await pair(t, (stream) => stream.respond({}, { endStream: true }))

  await collect(session.request({}, { endStream: true }))

  const goaway = once(session, 'goaway')

  server.close()

  await goaway

  t.exception(() => session.request(), /INVALID_STATE/)
})

test('remote settings', async (t) => {
  const { session } = await pair(t, () => {}, { application: { qpackBlockedStreams: 7 } })

  const [settings] = await once(session, 'remoteSettings')

  t.is(settings.qpackBlockedStreams, 7n)
  t.is(session.remoteSettings, settings)
})

test('server sees the priority of the request', async (t) => {
  t.plan(1)

  const { session } = await pair(t, (stream) => {
    t.alike(stream.priority, { level: 'low', incremental: true })

    stream.respond({ ':status': 204 }, { endStream: true })
  })

  const req = session.request({}, { endStream: true })

  req.setPriority({ level: 'low', incremental: true })

  await once(req, 'response')
})

test('stream times out when idle', async (t) => {
  const { session } = await pair(t, (stream) => {
    stream.setTimeout(50, () => stream.close(http3.constants.H3_REQUEST_CANCELLED))
  })

  const req = session.request()

  req.on('error', () => {})

  const [err] = await once(req, 'error')

  t.is(err.rstCode, http3.constants.H3_REQUEST_CANCELLED)
})

test('session times out when idle', async (t) => {
  const { session } = await pair(t, () => {})

  await once(session, 'connect')

  const start = Date.now()

  session.setTimeout(50)

  await once(session, 'timeout')

  t.ok(Date.now() - start >= 40)
})

test('connect fails for an untrusted certificate', async (t) => {
  const { server } = await pair(t, () => {})

  const session = http3.connect(`https://127.0.0.1:${server.address().port}`, {
    servername: 'localhost'
  })

  const [err] = await once(session, 'error')

  t.ok(err)
})

test('compat request and response', async (t) => {
  const { url, agent } = await compat(t, async (req, res) => {
    t.is(req.method, 'POST')
    t.is(req.url, '/echo?x=1')
    t.is(req.headers['x-request'], 'yes')
    t.is(req.httpVersion, '3')

    const body = await collect(req)

    t.ok(req.complete)

    res.statusCode = 201
    res.setHeader('Content-Type', 'text/plain')
    res.end(body)
  })

  const req = http3.request(`${url}/echo?x=1`, {
    method: 'POST',
    headers: { 'X-Request': 'yes' },
    agent,
    ...clientTLS
  })

  req.end('hello')

  const [res] = await once(req, 'response')

  t.is(res.statusCode, 201)
  t.is(res.headers['content-type'], 'text/plain')
  t.ok(res.headers.date)
  t.absent(':status' in res.headers)
  t.is((await collect(res)).toString(), 'hello')
})

test('compat writeHead, early hints and trailers', async (t) => {
  const { url, agent } = await compat(t, (req, res) => {
    res.writeEarlyHints({ link: '</style.css>' })
    res.writeHead(200, { 'x-head': 'yes' })
    res.addTrailers({ 'x-trailer': 'done' })
    res.end('body')
  })

  const req = http3.get(url, { agent, ...clientTLS })

  const [info] = await once(req, 'information')
  const [res] = await once(req, 'response')

  t.is(info.statusCode, 103)
  t.is(info.headers.link, '</style.css>')
  t.is(res.headers['x-head'], 'yes')
  t.is((await collect(res)).toString(), 'body')
  t.is(res.trailers['x-trailer'], 'done')
})

test('compat agent reuses a session per authority', async (t) => {
  const { url, agent } = await compat(t, (req, res) => res.end(req.url))

  const first = http3.get(`${url}/a`, { agent, ...clientTLS })
  const [a] = await once(first, 'response')

  t.is((await collect(a)).toString(), '/a')

  const second = http3.get(`${url}/b`, { agent, ...clientTLS })
  const [b] = await once(second, 'response')

  t.is((await collect(b)).toString(), '/b')
  t.is(first.session, second.session)
})

test('compat agent without keepAlive closes idle sessions', async (t) => {
  const { url } = await compat(t, (req, res) => res.end())

  const agent = new http3.Agent()

  const req = http3.get(url, { agent, ...clientTLS })
  const [res] = await once(req, 'response')

  res.resume()

  await once(req.session, 'close')

  t.pass('session closed')
})

test('compat request fails when the server resets the stream', async (t) => {
  const { url, agent } = await compat(t, (req, res) => {
    res.stream.close(http3.constants.H3_REQUEST_REJECTED)
  })

  const req = http3.get(url, { agent, ...clientTLS })

  const [err] = await once(req, 'error')

  t.is(err.code, 'STREAM_ERROR')
  t.is(err.rstCode, http3.constants.H3_REQUEST_REJECTED)
})

test('compat destroying a sent request cancels the response', async (t) => {
  t.plan(1)

  const { url, agent } = await compat(t, (req, res) => {
    res.writeHead(200)
    res.write('partial')

    res.stream.on('error', (err) => t.is(err.rstCode, http3.constants.H3_REQUEST_CANCELLED))
  })

  const req = http3.get(url, { agent, ...clientTLS })

  req.on('error', () => {})
  req.end()

  await once(req, 'response')

  req.destroy()
})

test('compat request closes with its response', async (t) => {
  const { url, agent } = await compat(t, (req, res) => res.end('done'))

  const req = http3.get(url, { agent, ...clientTLS })

  const [res] = await once(req, 'response')

  t.is((await collect(res)).toString(), 'done')

  await once(req, 'close')

  t.ok(req.destroyed)
})

test('compat agent keeps sessions apart by TLS options', (t) => {
  const agent = new http3.Agent()
  const ca = Buffer.from(cert)

  const name = agent.getName({ host: 'a', port: 1, ca: [ca] })

  t.is(agent.getName({ host: 'a', port: 1, ca: [ca] }), name)
  t.not(agent.getName({ host: 'a', port: 1, ca: [Buffer.from(cert)] }), name)
  t.not(agent.getName({ host: 'a', port: 1, ca: [ca], rejectUnauthorized: false }), name)
})

test('compat request times out', async (t) => {
  const { url, agent } = await compat(t, () => {})

  const req = http3.get(url, { agent, ...clientTLS, timeout: 50 })

  req.on('error', () => {})

  await once(req, 'timeout')

  req.destroy()

  t.pass()
})

test('compat request refuses other protocols', (t) => {
  t.exception(() => http3.request('http://localhost/'), /INVALID_ARGUMENT/)
})

async function compat(t, onrequest) {
  const server = http3.createServer({ cert, key }, onrequest)

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))

  t.teardown(() => new Promise((resolve) => server.close(resolve)))

  const agent = new http3.Agent({ keepAlive: true })

  t.teardown(() => agent.destroy())

  return { server, agent, url: `https://127.0.0.1:${server.address().port}` }
}

const clientTLS = { ca: [cert], servername: 'localhost' }

async function pair(t, onstream, opts = {}) {
  const server = http3.createServer({ cert, key, ...opts })

  server.on('stream', onstream)

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))

  t.teardown(() => new Promise((resolve) => server.close(resolve)))

  const session = http3.connect(`https://127.0.0.1:${server.address().port}`, {
    ca: [cert],
    servername: 'localhost'
  })

  session.on('error', () => {})

  t.teardown(() => session.destroy())

  return { server, session }
}

function once(emitter, name) {
  return new Promise((resolve) => emitter.once(name, (...args) => resolve(args)))
}

// Unlike async iteration, this leaves the stream open once read, so that the
// writable side can still be used.
function collect(stream) {
  return new Promise((resolve, reject) => {
    const chunks = []

    stream
      .on('data', (chunk) => chunks.push(chunk))
      .on('end', () => resolve(Buffer.concat(chunks)))
      .on('error', reject)
  })
}
