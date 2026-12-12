export interface Cafe {
  id: string;
  name: string;
  cuisine: string;
  zoneId: string;
  opens: string;
  closes: string;
  open: boolean;
  queuedOrders: number;
  readyInMin: number;
  busy: 'low' | 'medium' | 'high';
}
export interface MenuItem {
  id: string;
  name: string;
  priceCents: number;
  prepMin: number;
  veg: boolean;
  allergens: string[];
}
export interface Menu {
  cafeId: string;
  categories: { name: string; items: MenuItem[] }[];
}
export interface OrderView {
  id: string;
  cafeId: string;
  status: 'PLACED' | 'PREPARING' | 'READY' | 'PICKED_UP' | 'CANCELLED';
  totalCents: number;
  pickupAt: string | null;
  pickupWindow: number | null;
  items: { name: string; qty: number; unitCents: number }[];
  qrToken?: string;
}
const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
export const money = (cents: number) => inr.format(cents / 100);
