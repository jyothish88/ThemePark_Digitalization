import { z } from 'zod';
import { Id, IsoDateTime, Role } from './common.js';
import { FamilyMember } from './domain.js';

/** Public BFF request/response shapes (guide C3). Shared by the BFF, the OpenAPI doc and the clients. */

const Email = z
  .email()
  .max(254)
  .transform((s) => s.toLowerCase());
const Password = z.string().min(10, 'Use at least 10 characters').max(128);

export const SignupRequest = z.object({
  email: Email,
  password: Password,
  displayName: z.string().trim().min(1).max(60),
});
export const LoginRequest = z.object({ email: Email, password: z.string().min(1).max(128) });
export const RefreshRequest = z.object({ refreshToken: z.string().min(20).max(200) });
export const TokenResponse = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresIn: z.number().int(),
});

export const NotificationPrefs = z.object({
  passWindow: z.boolean(),
  rideStatus: z.boolean(),
  orderReady: z.boolean(),
});
export type NotificationPrefs = z.infer<typeof NotificationPrefs>;
export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  passWindow: true,
  rideStatus: true,
  orderReady: true,
};

export const Me = z.object({
  id: z.uuid(),
  email: z.string(),
  displayName: z.string(),
  role: Role,
  notificationPrefs: NotificationPrefs,
  tickets: z.array(
    z.object({
      id: z.uuid(),
      code: z.string(),
      parkDate: z.string(),
      partySize: z.number().int(),
      status: z.string(),
    }),
  ),
  family: z.array(FamilyMember),
});
export type Me = z.infer<typeof Me>;
export const UpdateMeRequest = z.object({ displayName: z.string().trim().min(1).max(60) });
export const LinkTicketRequest = z.object({
  code: z.string().trim().min(3).max(40),
  wristbandId: z.string().trim().min(3).max(40),
});
export const PushTokenRequest = z.object({
  token: z.string().min(10).max(200),
  platform: z.enum(['ios', 'android', 'web']),
});

export const RideListQuery = z.object({
  fitsFamily: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  zone: Id.optional(),
  category: z.string().max(20).optional(),
  sort: z.enum(['wait', 'name', 'thrill']).default('wait'),
});
export const RouteQuery = z.object({ from: Id, to: Id });
export const RouteResponse = z.object({
  from: Id,
  to: Id,
  points: z.array(z.object({ x: z.number(), y: z.number() })),
  distanceM: z.number().int(),
  walkMin: z.number().int(),
});

export const PaymentIntentRequest = z.object({ orderId: z.uuid() });
export const PaymentIntentResponse = z.object({
  clientSecret: z.string(),
  amountCents: z.number().int(),
  currency: z.string(),
});

export const Notification = z.object({
  id: z.string(),
  type: z.string(),
  title: z.string(),
  body: z.string(),
  data: z.record(z.string(), z.unknown()).optional(),
  createdAt: z.union([IsoDateTime, z.string()]),
  readAt: z.string().nullable().optional(),
});
