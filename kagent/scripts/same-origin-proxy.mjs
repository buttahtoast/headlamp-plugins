import http from 'node:http';
import { request as httpRequest } from 'node:http';

const listenPort = Number(process.env.PROXY_PORT || 8080);
const headlamp = process.env.HEADLAMP_ORIGIN || 'http://127.0.0.1:4466';
const kagent = process.env.KAGENT_ORIGIN || 'http://127.0.0.1:18083';

function proxy(req, res, target) {
  const url = new URL(req.url || '/', target);
  const upstream = httpRequest(
    url,
    {
      method: req.method,
      headers: { ...req.headers, host: url.host },
    },
    incoming => {
      res.writeHead(incoming.statusCode || 502, incoming.headers);
      incoming.pipe(res);
    }
  );
  upstream.on('error', error => {
    res.writeHead(502, { 'Content-Type': 'text/plain' });
    res.end(String(error));
  });
  req.pipe(upstream);
}

http
  .createServer((req, res) => {
    if ((req.url || '').startsWith('/kagent-api')) proxy(req, res, kagent);
    else proxy(req, res, headlamp);
  })
  .listen(listenPort, '127.0.0.1', () => {
    console.log(`same-origin proxy on ${listenPort} -> headlamp ${headlamp}, kagent ${kagent}`);
  });
