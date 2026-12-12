import type { ExploreHome, RideCard } from '@parkpal/contracts';

export type { ExploreHome, RideCard };
export interface MapData {
  svg: string;
  zones: { id: string; name: string; color: string }[];
  rides: { id: string; name: string; zoneId: string; x: number; y: number }[];
  cafes: { id: string; name: string; zoneId: string; x: number; y: number }[];
}
export interface RideDetail extends RideCard {
  description: string | null;
  durationMin: number;
  thrillLevel: number;
  rainSensitive: boolean;
  statusReason: string | null;
  trend: { today: { hour: number; waitMin: number }[]; typical: { hour: number; waitMin: number }[] };
}
export const HOME_KEY = ['explore', 'home'];
