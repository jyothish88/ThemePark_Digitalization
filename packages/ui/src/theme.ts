import { useColorScheme } from 'react-native';
import type { WaitBand } from './wait';

export * from './wait';

/** Colours chosen for ≥ 4.5:1 text contrast on their backgrounds in both schemes. */
const light = {
  bg: '#F6F7F9',
  surface: '#FFFFFF',
  surfaceAlt: '#EEF1F5',
  text: '#14171C',
  textMuted: '#4D5562',
  border: '#D6DBE2',
  primary: '#1F5FD1',
  onPrimary: '#FFFFFF',
  danger: '#B42318',
  success: '#13734A',
  warning: '#8A5A00',
  waitLow: '#13734A',
  waitMid: '#8A5A00',
  waitHigh: '#B42318',
  waitNone: '#5B6472',
  waitLowBg: '#DDF3E7',
  waitMidBg: '#FCEFC7',
  waitHighBg: '#FDE2DF',
  waitNoneBg: '#E6E9EE',
};
const dark: typeof light = {
  bg: '#0F1216',
  surface: '#181C22',
  surfaceAlt: '#222831',
  text: '#F1F3F6',
  textMuted: '#A9B1BD',
  border: '#2F3743',
  primary: '#7AA7FF',
  onPrimary: '#0B1A33',
  danger: '#FF8A80',
  success: '#6FD3A1',
  warning: '#F2C14E',
  waitLow: '#6FD3A1',
  waitMid: '#F2C14E',
  waitHigh: '#FF8A80',
  waitNone: '#A9B1BD',
  waitLowBg: '#173528',
  waitMidBg: '#3A2F12',
  waitHighBg: '#3F1D1A',
  waitNoneBg: '#262C35',
};
export type Colors = typeof light;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 6, md: 10, lg: 16, pill: 999 } as const;
/** Minimum touch target (guide Part E). */
export const TOUCH = 44;
export const breakpoints = { sideNav: 768, split: 1024 } as const;

export function useTheme() {
  const scheme = useColorScheme();
  return { colors: scheme === 'dark' ? dark : light, dark: scheme === 'dark' };
}

export const waitColors = (c: Colors, b: WaitBand) =>
  ({
    low: [c.waitLow, c.waitLowBg],
    mid: [c.waitMid, c.waitMidBg],
    high: [c.waitHigh, c.waitHighBg],
    none: [c.waitNone, c.waitNoneBg],
  })[b] as [string, string];
