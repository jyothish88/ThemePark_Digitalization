// Local stand-in for a Slack/Discord webhook: prints every alert Grafana delivers. Usage: node scripts/alert-sink.mjs [port]
import { createServer } from 'node:http';

const port = Number(process.argv[2] ?? 9099);
createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    try {
      const msg = JSON.parse(body);
      for (const a of msg.alerts ?? [])
        process.stdout.write(
          `${new Date().toISOString()} ${a.status.toUpperCase()} ${a.labels.alertname} ${a.labels.service_name ?? ''} :: ${a.annotations?.summary ?? ''}\n`,
        );
    } catch {
      process.stdout.write(
        `${new Date().toISOString()} non-JSON delivery (${body.length} bytes)\n`,
      );
    }
    res.writeHead(200).end('ok');
  });
}).listen(port, () => process.stdout.write(`alert sink on :${port}\n`));
