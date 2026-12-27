import {useColorScheme} from 'react-native';

import {useSettingsStore} from '../stores/settingsStore';

export interface ThemeTokens {
  bg: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  primary: string;
  primaryPressed: string;
  violet: string;
  teal: string;
  success: string;
  warning: string;
  danger: string;
  onPrimary: string;
  overlay: string;
  primarySoft: string;
  tealSoft: string;
  violetSoft: string;
  successSoft: string;
  warningSoft: string;
  dangerSoft: string;
  tabBar: string;
  segBg: string;
}

export const darkTokens: ThemeTokens = {
  bg: '#0A0C11',
  surface: '#12161F',
  surfaceAlt: '#1A2030',
  border: '#252E40',
  text: '#F3F6FC',
  textSecondary: '#9AA6BC',
  textMuted: '#64708A',
  primary: '#4F8DFF',
  primaryPressed: '#3B74E0',
  violet: '#9B7BFF',
  teal: '#2DD4BF',
  success: '#34D399',
  warning: '#FBBF24',
  danger: '#F87171',
  onPrimary: '#FFFFFF',
  overlay: 'rgba(6,8,12,0.72)',
  primarySoft: 'rgba(79,141,255,0.16)',
  tealSoft: 'rgba(45,212,191,0.14)',
  violetSoft: 'rgba(155,123,255,0.16)',
  successSoft: 'rgba(52,211,153,0.13)',
  warningSoft: 'rgba(251,191,36,0.13)',
  dangerSoft: 'rgba(248,113,113,0.13)',
  tabBar: '#0C1017',
  segBg: '#0E121A',
};

export const lightTokens: ThemeTokens = {
  bg: '#F4F6FB',
  surface: '#FFFFFF',
  surfaceAlt: '#EDF2FA',
  border: '#DCE4F0',
  text: '#111827',
  textSecondary: '#56637A',
  textMuted: '#8794A8',
  primary: '#2F6BE0',
  primaryPressed: '#2558C2',
  violet: '#6F4FE8',
  teal: '#0C9485',
  success: '#0B8A5F',
  warning: '#B45309',
  danger: '#D14343',
  onPrimary: '#FFFFFF',
  overlay: 'rgba(8,12,20,0.55)',
  primarySoft: 'rgba(47,107,224,0.12)',
  tealSoft: 'rgba(12,148,133,0.12)',
  violetSoft: 'rgba(111,79,232,0.12)',
  successSoft: 'rgba(11,138,95,0.12)',
  warningSoft: 'rgba(180,83,9,0.12)',
  dangerSoft: 'rgba(209,67,67,0.12)',
  tabBar: '#FFFFFF',
  segBg: '#EDF2FA',
};

/** Player and comic reader stay black in both themes. */
export const immersive = {
  bg: '#05070A',
  panel: 'rgba(8,11,18,0.95)',
  text: '#FFFFFF',
  textDim: 'rgba(255,255,255,0.72)',
  textMuted: 'rgba(255,255,255,0.55)',
  border: 'rgba(255,255,255,0.14)',
  accent: '#4F8DFF',
  violet: '#9B7BFF',
  track: 'rgba(255,255,255,0.20)',
  buffer: 'rgba(255,255,255,0.28)',
};

export type ResolvedTheme = 'dark' | 'light';

export function useAppTheme(): {
  tokens: ThemeTokens;
  resolved: ResolvedTheme;
  isDark: boolean;
} {
  const mode = useSettingsStore(state => state.themeMode);
  const scheme = useColorScheme();
  const resolved: ResolvedTheme =
    mode === 'system' ? (scheme === 'light' ? 'light' : 'dark') : mode;
  return {
    tokens: resolved === 'light' ? lightTokens : darkTokens,
    resolved,
    isDark: resolved === 'dark',
  };
}
