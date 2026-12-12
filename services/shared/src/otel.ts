/**
 * Load with `node --import @parkpal/shared/otel dist/index.js` so instrumentation
 * patches http/express/pg/mongodb/ioredis/kafkajs before they are imported.
 * No-op when OTEL_EXPORTER_OTLP_ENDPOINT is unset (tests, plain local runs).
 */
import { register } from 'node:module';
import { basename } from 'node:path';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-http';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchLogRecordProcessor } from '@opentelemetry/sdk-logs';
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from '@opentelemetry/semantic-conventions';

// Services set SERVICE_NAME inside their own env parsing, which runs after this file. Deployments set it in the
// environment; locally it falls back to the service folder (bff → bff-guest / bff-ops, like its env.ts).
// shortcut: name from the working directory; set SERVICE_NAME in every deployment manifest (Phase 9 Helm does).
const dir = basename(process.cwd());
const serviceName =
  process.env.SERVICE_NAME ??
  (dir === 'bff' ? `bff-${process.argv.includes('--mode=ops') ? 'ops' : 'guest'}` : dir);

if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT) {
  // The services are ES modules: without this loader hook only require()d code (and node:http) is instrumented,
  // so pino logs, express routes, ioredis and kafkajs spans would be missing.
  register('@opentelemetry/instrumentation/hook.mjs', import.meta.url);
  const sdk = new NodeSDK({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: serviceName,
      [ATTR_SERVICE_VERSION]: process.env.SERVICE_VERSION ?? '0.0.0',
      'deployment.environment': process.env.NODE_ENV ?? 'development',
    }),
    // Host/process detectors add ~20 labels to every series (command line, OS, pid); the service labels are enough.
    autoDetectResources: false,
    traceExporter: new OTLPTraceExporter(),
    metricReaders: [
      new PeriodicExportingMetricReader({
        exporter: new OTLPMetricExporter(),
        exportIntervalMillis: 10_000,
      }),
    ],
    // pino instrumentation sends every log line here with trace_id/span_id, so Loki logs link to Tempo traces.
    logRecordProcessors: [new BatchLogRecordProcessor({ exporter: new OTLPLogExporter() })],
    instrumentations: [
      getNodeAutoInstrumentations({ '@opentelemetry/instrumentation-fs': { enabled: false } }),
    ],
  });
  sdk.start();
  const stop = () => void sdk.shutdown().finally(() => process.exit(0));
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}
