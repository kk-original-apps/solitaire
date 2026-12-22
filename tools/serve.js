// 開発用の簡易サーバー。このフォルダの中身を、このPCのブラウザからだけ見られるようにする。
// アプリそのものには含めない。
const http = require('http'), fs = require('fs'), path = require('path');

const root = path.resolve(__dirname, '..');
const port = Number(process.argv[2]) || 5173;
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png',
};

http.createServer((request, response) => {
  const send = (status, type, body) => { response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' }); response.end(body); };
  let file;
  try { file = path.join(root, decodeURIComponent(new URL(request.url, 'http://localhost').pathname)); } catch { return send(400, 'text/plain', 'Bad request'); }
  const inside = path.relative(root, file);
  if (inside.startsWith('.') || path.isAbsolute(inside)) return send(403, 'text/plain', 'Forbidden');    // フォルダの外と、隠しフォルダは見せない
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  fs.readFile(file, (error, data) => error
    ? send(404, 'text/plain', 'Not found')
    : send(200, types[path.extname(file).toLowerCase()] || 'application/octet-stream', data));
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/ で開けます`));
