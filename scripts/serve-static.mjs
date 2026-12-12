// Static server with CORS for built MFE remotes in versioned folders (Gate 6 swap demo). Usage: node scripts/serve-static.mjs <dir> <port>
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
const [root, port] = process.argv.slice(2);
const types = {
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.css': 'text/css',
  '.html': 'text/html',
  '.svg': 'image/svg+xml',
};
createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(
    /^([/\\])+/,
    '',
  );
  if (path.startsWith('..')) return res.writeHead(400).end();
  try {
    const body = await readFile(join(root, path));
    res
      .writeHead(200, {
        'content-type': types[extname(path)] ?? 'application/octet-stream',
        'access-control-allow-origin': '*',
        'cache-control': 'no-store',
      })
      .end(body);
  } catch {
    // Single-page app: unknown routes without a file extension get index.html.
    if (extname(path)) return res.writeHead(404).end();
    res
      .writeHead(200, { 'content-type': 'text/html' })
      .end(await readFile(join(root, 'index.html')).catch(() => ''));
  }
}).listen(Number(port), () => console.log(`serving ${root} on ${port}`));
