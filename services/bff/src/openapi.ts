import * as C from '@parkpal/contracts';
import { z } from 'zod';

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
interface Op {
  method: Method;
  path: string;
  summary: string;
  tag: string;
  auth?: 'user' | 'staff' | 'none';
  query?: z.ZodObject;
  body?: z.ZodType;
  response?: z.ZodType;
  idempotent?: boolean;
}

/** Every public route, by BFF mode. A test checks this list matches the mounted routes exactly. */
export const guestOps: Op[] = [
  {
    method: 'post',
    path: '/auth/signup',
    summary: 'Create a guest account',
    tag: 'auth',
    auth: 'none',
    body: C.SignupRequest,
    response: C.TokenResponse,
  },
  {
    method: 'post',
    path: '/auth/login',
    summary: 'Sign in (5 per minute per IP)',
    tag: 'auth',
    auth: 'none',
    body: C.LoginRequest,
    response: C.TokenResponse,
  },
  {
    method: 'post',
    path: '/auth/refresh',
    summary: 'Swap a refresh token for new tokens (one use)',
    tag: 'auth',
    auth: 'none',
    body: C.RefreshRequest,
    response: C.TokenResponse,
  },
  {
    method: 'post',
    path: '/auth/logout',
    summary: 'Revoke a refresh token',
    tag: 'auth',
    auth: 'none',
    body: C.RefreshRequest,
  },
  { method: 'get', path: '/me', summary: 'Profile, tickets and family', tag: 'me', response: C.Me },
  {
    method: 'put',
    path: '/me',
    summary: 'Update profile',
    tag: 'me',
    body: C.UpdateMeRequest,
    response: C.Me,
  },
  {
    method: 'put',
    path: '/me/notifications',
    summary: 'Notification preferences',
    tag: 'me',
    body: C.NotificationPrefs,
    response: C.NotificationPrefs,
  },
  {
    method: 'post',
    path: '/tickets/link',
    summary: 'Claim a ticket with its code and wristband',
    tag: 'me',
    body: C.LinkTicketRequest,
    response: C.Me,
  },
  {
    method: 'get',
    path: '/me/family',
    summary: 'Family members',
    tag: 'me',
    response: z.array(C.FamilyMember),
  },
  {
    method: 'post',
    path: '/me/family',
    summary: 'Add a family member',
    tag: 'me',
    body: C.FamilyMember.omit({ id: true }),
    response: C.FamilyMember,
  },
  {
    method: 'put',
    path: '/me/family/{id}',
    summary: 'Edit a family member',
    tag: 'me',
    body: C.FamilyMember.omit({ id: true }),
    response: C.FamilyMember,
  },
  { method: 'delete', path: '/me/family/{id}', summary: 'Remove a family member', tag: 'me' },
  {
    method: 'post',
    path: '/me/push-token',
    summary: 'Register an Expo push token',
    tag: 'me',
    body: C.PushTokenRequest,
  },
  {
    method: 'get',
    path: '/me/notifications',
    summary: 'Notification inbox',
    tag: 'me',
    response: z.array(C.Notification),
  },
  {
    method: 'get',
    path: '/explore/home',
    summary: 'Home: every ride with wait, who can ride, pass held, weather (cached 15 s)',
    tag: 'explore',
    response: C.ExploreHome,
  },
  {
    method: 'get',
    path: '/explore/rides',
    summary: 'Ride list with filters',
    tag: 'explore',
    query: C.RideListQuery,
    response: z.object({ rides: z.array(C.RideCard), degraded: z.boolean() }),
  },
  {
    method: 'get',
    path: '/explore/rides/{id}',
    summary: 'Ride detail with wait trend',
    tag: 'explore',
    response: C.Ride,
  },
  { method: 'get', path: '/explore/map', summary: 'Park map SVG and places', tag: 'explore' },
  {
    method: 'get',
    path: '/explore/route',
    summary: 'Walking route between two places',
    tag: 'explore',
    query: C.RouteQuery,
    response: C.RouteResponse,
  },
  {
    method: 'get',
    path: '/passes',
    summary: 'My virtual passes',
    tag: 'passes',
    response: z.array(C.Pass),
  },
  {
    method: 'get',
    path: '/passes/slots',
    summary: 'Return windows for a ride',
    tag: 'passes',
    query: z.object({ rideId: z.string(), date: z.iso.date().optional() }),
    response: z.array(C.Slot),
  },
  {
    method: 'post',
    path: '/passes',
    summary: 'Book a virtual pass',
    tag: 'passes',
    body: C.BookPassRequest,
    response: C.Pass,
    idempotent: true,
  },
  { method: 'delete', path: '/passes/{id}', summary: 'Cancel a pass', tag: 'passes' },
  {
    method: 'get',
    path: '/passes/{id}/qr',
    summary: 'QR token for a pass',
    tag: 'passes',
    response: z.object({ token: z.string(), status: C.PassStatus }),
  },
  {
    method: 'get',
    path: '/dining/cafes',
    summary: 'Cafés with live kitchen load',
    tag: 'dining',
    query: z.object({ zone: z.string().optional() }),
  },
  { method: 'get', path: '/dining/cafes/{id}/menu', summary: 'Menu (cached)', tag: 'dining' },
  {
    method: 'post',
    path: '/dining/orders',
    summary: 'Place an order',
    tag: 'dining',
    body: C.PlaceOrderRequest,
    response: C.Order,
    idempotent: true,
  },
  {
    method: 'get',
    path: '/dining/orders',
    summary: 'My orders',
    tag: 'dining',
    response: z.array(C.Order),
  },
  {
    method: 'get',
    path: '/dining/orders/{id}',
    summary: 'One order with pickup QR',
    tag: 'dining',
    response: C.Order,
  },
  {
    method: 'post',
    path: '/dining/payments/intent',
    summary: 'Start a card payment (Stripe)',
    tag: 'dining',
    body: C.PaymentIntentRequest,
    response: C.PaymentIntentResponse,
  },
  {
    method: 'post',
    path: '/dining/payments/webhook',
    summary: 'Stripe webhook (signature-verified)',
    tag: 'dining',
    auth: 'none',
  },
];

const opsAuth = guestOps.filter((o) => o.tag === 'auth' && o.path !== '/auth/signup');
export const opsOps: Op[] = [
  ...opsAuth,
  { method: 'get', path: '/ops/kpis', summary: 'Park KPIs', tag: 'ops', auth: 'staff' },
  {
    method: 'get',
    path: '/ops/heatmap',
    summary: 'Average wait and outline per zone',
    tag: 'ops',
    auth: 'staff',
  },
  {
    method: 'get',
    path: '/ops/cafes',
    summary: 'Cafés for the kitchen board',
    tag: 'ops',
    auth: 'staff',
    response: z.array(z.object({ id: z.string(), name: z.string() })),
  },
  {
    method: 'get',
    path: '/ops/rides',
    summary: 'All rides with live waits',
    tag: 'ops',
    auth: 'staff',
    response: z.array(C.Ride),
  },
  {
    method: 'patch',
    path: '/ops/rides/{id}/status',
    summary: 'Open, pause or close a ride',
    tag: 'ops',
    auth: 'staff',
    body: z.object({ status: C.RideStatus, reason: z.string().nullable().optional() }),
    response: C.Ride,
  },
  {
    method: 'get',
    path: '/ops/slots',
    summary: 'Pass capacity today (or one ride’s slots)',
    tag: 'ops',
    auth: 'staff',
    query: z.object({ rideId: z.string().optional() }),
  },
  {
    method: 'put',
    path: '/ops/slots/{id}',
    summary: 'Change a slot’s capacity',
    tag: 'ops',
    auth: 'staff',
    body: z.object({ capacity: z.number().int() }),
  },
  {
    method: 'post',
    path: '/ops/passes/call-batch',
    summary: 'Call the next window early',
    tag: 'ops',
    auth: 'staff',
    body: z.object({ rideId: z.string() }),
  },
  {
    method: 'get',
    path: '/ops/orders',
    summary: 'Kitchen board for a café',
    tag: 'ops',
    auth: 'staff',
    query: z.object({ cafe: z.string() }),
    response: z.array(C.Order),
  },
  {
    method: 'patch',
    path: '/ops/orders/{id}/status',
    summary: 'Advance an order',
    tag: 'ops',
    auth: 'staff',
    body: z.object({ status: C.OrderStatus }),
    response: C.Order,
  },
  {
    method: 'get',
    path: '/ops/alerts',
    summary: 'Live operational alerts',
    tag: 'ops',
    auth: 'staff',
  },
];

const json = (s: z.ZodType) =>
  z.toJSONSchema(s, { io: 'input', unrepresentable: 'any', target: 'openapi-3.0' });
const ERR = { description: 'Error', content: { 'application/json': { schema: json(C.ApiError) } } };

export function buildOpenApi(mode: 'guest' | 'ops') {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const op of mode === 'guest' ? guestOps : opsOps) {
    const params: unknown[] = [...op.path.matchAll(/\{(\w+)\}/g)].map((m) => ({
      name: m[1],
      in: 'path',
      required: true,
      schema: { type: 'string' },
    }));
    if (op.query) {
      const s = json(op.query) as { properties?: Record<string, unknown>; required?: string[] };
      for (const [name, schema] of Object.entries(s.properties ?? {}))
        params.push({ name, in: 'query', required: s.required?.includes(name) ?? false, schema });
    }
    if (op.idempotent)
      params.push({
        name: 'Idempotency-Key',
        in: 'header',
        required: true,
        schema: { type: 'string', minLength: 8, maxLength: 128 },
      });
    (paths[op.path] ??= {})[op.method] = {
      tags: [op.tag],
      summary: op.summary,
      operationId: `${op.method}${op.path.replace(/\{(\w+)\}/g, 'By_$1').replace(/[^A-Za-z0-9]+(.)?/g, (_, c: string | undefined) => (c ?? '').toUpperCase())}`,
      ...(op.auth === 'none' ? { security: [] } : {}),
      ...(params.length ? { parameters: params } : {}),
      ...(op.body
        ? {
            requestBody: {
              required: true,
              content: { 'application/json': { schema: json(op.body) } },
            },
          }
        : {}),
      responses: {
        [op.method === 'post' && op.response ? '201' : op.response ? '200' : '204']: op.response
          ? { description: 'OK', content: { 'application/json': { schema: json(op.response) } } }
          : { description: 'Done' },
        default: ERR,
      },
    };
  }
  // Login/refresh return 200 even though they are POSTs.
  for (const p of ['/auth/login', '/auth/refresh', '/dining/payments/intent']) {
    const post = paths[p]?.post as { responses: Record<string, unknown> } | undefined;
    if (post?.responses['201']) {
      post.responses['200'] = post.responses['201'];
      delete post.responses['201'];
    }
  }
  return {
    openapi: '3.0.3',
    info: {
      title: `ParkPal ${mode === 'guest' ? 'Guest' : 'Ops'} BFF`,
      version: '1.0.0',
      description:
        'Errors are `{code, message, traceId}`. Send `Authorization: Bearer <accessToken>`.',
    },
    servers: [{ url: '/api/v1' }],
    components: {
      securitySchemes: { bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    },
    security: [{ bearer: [] }],
    paths,
  };
}
