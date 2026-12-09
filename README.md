# bare-http3

HTTP/3 library for Bare, built on `bare-quic`. Provides sessions, requests and servers in the style of `node:http2`, with request and response bodies as duplex streams.

```
npm i bare-http3
```

## Usage

```js
const http3 = require('bare-http3')
const fs = require('bare-fs')

const server = http3.createServer({
  cert: fs.readFileSync('cert.pem'),
  key: fs.readFileSync('key.pem')
})

server.on('stream', (stream, headers) => {
  stream.respond({ 'content-type': 'text/plain' })
  stream.end(`Hello from ${headers[':path']}`)
})

server.listen(8443, () => {
  const session = http3.connect('https://localhost:8443')

  const req = session.request({ ':path': '/hello' }, { endStream: true })

  req.on('response', (headers) => console.log(headers[':status']))
  req.on('data', (data) => console.log(data.toString()))
  req.on('end', () => {
    session.close()
    server.close()
  })
})
```

## License

Apache-2.0
