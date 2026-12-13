import { describe, expect, it, vi } from 'vitest';
import { createGuestClient, newIdempotencyKey } from './index.js';

describe('guest client', () => {
  it('sends the token, client header and typed body to the right URL', async () => {
    const seen: Request[] = [];
    const client = createGuestClient({
      baseUrl: 'http://bff.test',
      getToken: () => 'tok',
      client: 'web',
      fetch: async (r) => {
        seen.push(r as Request);
        return new Response(JSON.stringify({ id: 'p1' }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      },
    });
    const res = await client.POST('/passes', {
      params: { header: { 'Idempotency-Key': 'key-12345678' } },
      body: { slotId: '00000000-0000-4000-8000-000000000000', partySize: 2 },
    });
    expect(res.response.status).toBe(201);
    expect(seen[0]!.url).toBe('http://bff.test/api/v1/passes');
    expect(seen[0]!.headers.get('authorization')).toBe('Bearer tok');
    expect(seen[0]!.headers.get('x-client')).toBe('web');
    expect(seen[0]!.headers.get('idempotency-key')).toBe('key-12345678');
  });
});

describe('newIdempotencyKey', () => {
  const ok = /^[A-Za-z0-9_-]{8,128}$/; // what the BFF accepts
  it('uses Web Crypto when present', () => {
    expect(newIdempotencyKey()).toMatch(ok);
  });
  it('still works without Web Crypto (React Native / Hermes)', () => {
    vi.stubGlobal('crypto', undefined);
    const a = newIdempotencyKey();
    const b = newIdempotencyKey();
    vi.unstubAllGlobals();
    expect(a).toMatch(ok);
    expect(a).not.toBe(b);
  });
});
