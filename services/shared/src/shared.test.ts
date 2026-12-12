import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  AppError,
  BaseEnv,
  createHttpClient,
  loadEnv,
  processMessage,
  toApiError,
} from './index.js';

describe('loadEnv', () => {
  it('parses and coerces valid env', () => {
    const env = loadEnv(BaseEnv, { SERVICE_NAME: 'bff', PORT: '4000' });
    expect(env.PORT).toBe(4000);
    expect(env.LOG_LEVEL).toBe('info');
  });
  it('exits on missing vars', () => {
    const exit = vi.fn(() => {
      throw new Error('exit');
    }) as unknown as (c: number) => never;
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() =>
      loadEnv(BaseEnv.extend({ DATABASE_URL: z.url() }), { SERVICE_NAME: 'x', PORT: '1' }, exit),
    ).toThrow('exit');
    expect(err.mock.calls[0]?.[0]).toContain('DATABASE_URL');
    err.mockRestore();
  });
});

describe('toApiError', () => {
  it('maps AppError to its status', () => {
    expect(toApiError(new AppError('SLOT_FULL', 'full'), 't1')).toEqual({
      status: 409,
      body: { code: 'SLOT_FULL', message: 'full', traceId: 't1' },
    });
  });
  it('hides unknown error details', () => {
    const r = toApiError(new Error('db password leaked'));
    expect(r.status).toBe(500);
    expect(r.body.message).not.toContain('password');
  });
});

describe('processMessage', () => {
  const base = {
    retries: 2,
    backoffMs: 1,
    sleep: async () => {},
    sendToDlq: vi.fn(async () => {}),
    markDone: vi.fn(async () => {}),
  };
  it('skips duplicates', async () => {
    const h = vi.fn(async () => {});
    expect(await processMessage('k', h, { ...base, isDone: async () => true })).toBe('duplicate');
    expect(h).not.toHaveBeenCalled();
  });
  it('retries then succeeds', async () => {
    let n = 0;
    const h = vi.fn(async () => {
      if (++n < 3) throw new Error('flaky');
    });
    expect(await processMessage('k', h, { ...base, isDone: async () => false })).toBe('processed');
    expect(h).toHaveBeenCalledTimes(3);
  });
  it('marks done only after success', async () => {
    const markDone = vi.fn(async () => {});
    await expect(
      processMessage('k', async () => {}, { ...base, markDone, isDone: async () => false }),
    ).resolves.toBe('processed');
    expect(markDone).toHaveBeenCalledWith('k');
  });
  it('dead-letters after retries are exhausted', async () => {
    const dlq = vi.fn(async () => {});
    const h = vi.fn(async () => {
      throw new Error('boom');
    });
    expect(
      await processMessage('k', h, { ...base, sendToDlq: dlq, isDone: async () => false }),
    ).toBe('dead-lettered');
    expect(h).toHaveBeenCalledTimes(3);
    expect(dlq).toHaveBeenCalledOnce();
  });
});

describe('createHttpClient', () => {
  let server: Server;
  let baseUrl: string;
  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === '/ok') return res.end(JSON.stringify({ ok: true }));
      if (req.url === '/slow') return void setTimeout(() => res.end('{}'), 300);
      if (req.url === '/full') {
        res.statusCode = 409;
        return res.end(JSON.stringify({ code: 'SLOT_FULL', message: 'full' }));
      }
      res.statusCode = 500;
      res.end();
    });
    await new Promise<void>((r) => server.listen(0, r));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it('returns JSON', async () => {
    expect(await createHttpClient({ baseUrl }).request('/ok')).toEqual({ ok: true });
  });
  it('passes 4xx through as AppError', async () => {
    await expect(createHttpClient({ baseUrl }).request('/full')).rejects.toMatchObject({
      code: 'SLOT_FULL',
    });
  });
  it('turns timeouts and 5xx into UPSTREAM_UNAVAILABLE', async () => {
    const c = createHttpClient({ baseUrl, timeoutMs: 50 });
    await expect(c.request('/slow')).rejects.toMatchObject({ code: 'UPSTREAM_UNAVAILABLE' });
    await expect(c.request('/boom')).rejects.toMatchObject({ code: 'UPSTREAM_UNAVAILABLE' });
  });
});
