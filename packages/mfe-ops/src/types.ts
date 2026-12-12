import type { Order, Ride } from '@parkpal/contracts';

export type OpsRide = Ride & { waitMin: number | null };
export type Kpis = {
  rides: { open: number; paused: number; closed: number } | null;
  avgWaitMin: number | null;
  maxWaitMin: number | null;
  passes: { booked: number; capacity: number } | null;
  orders: { lastHour: number; active: number; ready: number } | null;
  degraded: boolean;
  generatedAt: string;
};
export type ZoneHeat = {
  zoneId: string;
  name: string;
  rides: number;
  avgWaitMin: number | null;
  polygon: [number, number][];
};
export type Alert = {
  id: string;
  severity: 'info' | 'warning' | 'critical';
  rideId?: string;
  message: string;
};
export type OpsOrder = Order & { createdAt?: string };
