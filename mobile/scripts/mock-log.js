// Stands in for a Firebase shared log in tests: /rooms/<room>/<r|live>.json with GET, PUT, PATCH and event streams.
const http = require('http');
function start(port, other) {
  const data = {}, streams = new Set();
  const srv = http.createServer((q, r) => {
    const m = /^\/rooms\/(\w+)\/(r|live)\.json/.exec(q.url); if (!m) { if (other) return other(q, r); r.writeHead(404); return r.end(); }
    r.setHeader('Access-Control-Allow-Origin', '*'); r.setHeader('Access-Control-Allow-Methods', 'GET,PUT,PATCH,OPTIONS'); r.setHeader('Access-Control-Allow-Headers', 'Content-Type'); r.setHeader('Access-Control-Allow-Private-Network', 'true');
    if (q.method === 'OPTIONS') { r.writeHead(204); return r.end(); }
    const k = m[1] + '/' + m[2], say = (s, ev, d) => s.write('event: ' + ev + '\ndata: ' + JSON.stringify({ path: '/', data: d }) + '\n\n');
    if (q.method === 'GET' && /event-stream/.test(q.headers.accept || '')) { r.writeHead(200, { 'Content-Type': 'text/event-stream' }); say(r, 'put', data[k] || null); const s = { r, k }; streams.add(s); return r.on('close', () => streams.delete(s)); }
    r.setHeader('Connection', 'close'); // the test blocks for long steps, and a kept connection could time out just as it is used again
    let b = ''; q.on('data', c => b += c); q.on('end', () => {
      if (q.method !== 'GET') { const d = JSON.parse(b); data[k] = q.method === 'PUT' ? d : Object.assign(data[k] || {}, d); streams.forEach(s => s.k === k && say(s.r, q.method === 'PUT' ? 'put' : 'patch', d)); }
      r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(data[k] || null));
    });
  }).listen(port);
  return { srv, data, listeners: k => [...streams].filter(s => s.k === k).length, stop: () => { srv.closeAllConnections(); srv.close(); } };
}
module.exports = { start };
