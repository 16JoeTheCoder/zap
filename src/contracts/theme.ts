// ZAP brand + theme tokens shared by 3D scene and UI.
import type { ThemeMode } from './types';

export const BRAND = {
  volt: '#E4FF3D',
  ink: '#0A0B0F',
  cyan: '#22D3EE',
  emerald: '#10B981',
  amber: '#F59E0B',
  rose: '#F43F5E',
  violet: '#A78BFA',
} as const;

export interface SceneTheme {
  background: string;
  fog: string;
  mat: string;
  matLine: string;
  matDot: string;
  keyLight: number;
  rimColor: string;
  ambient: number;
  pcbGreen: string;
  breadboard: string;
  breadboardHole: string;
  silk: string;
}

export const SCENE_THEME: Record<ThemeMode, SceneTheme> = {
  dark: {
    background: '#08090D', fog: '#08090D', mat: '#0E1016', matLine: '#1B1F2A', matDot: '#262B38',
    keyLight: 2.2, rimColor: '#22D3EE', ambient: 0.35, pcbGreen: '#0B1410', breadboard: '#E9E7DF',
    breadboardHole: '#2A2C33', silk: '#5B6070',
  },
  light: {
    background: '#ECEBE4', fog: '#ECEBE4', mat: '#E2E1D9', matLine: '#CFCDC2', matDot: '#BDBBAF',
    keyLight: 2.6, rimColor: '#7DD3FC', ambient: 0.75, pcbGreen: '#0B1410', breadboard: '#F7F6F1',
    breadboardHole: '#3A3C44', silk: '#8A8E9A',
  },
};

export const WIRE_COLORS = ['#F43F5E', '#0A0B0F', '#E4FF3D', '#22D3EE', '#10B981', '#F59E0B', '#A78BFA', '#F5F5F4'] as const;
