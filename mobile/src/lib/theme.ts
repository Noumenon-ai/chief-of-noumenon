// Colors for the light and dark looks. The app follows the phone's setting; there is no switch of its own.
// Every screen takes its colors from here, so a pair that reads well in one look is checked once in
// `theme.test.tsx` (text on its background must reach a 4.5:1 contrast).
//
// The values are the web app's own tokens (frontend/app/globals.css), so the phone and the web look alike.
// `theme-drift.test.ts` reads that file and fails when a value here no longer matches its token; change
// a color in globals.css first, then here. `warnBackground` is the one phone-only color: the web has no
// tinted background for a warning.

import { useMemo } from 'react';
import { useColorScheme } from 'react-native';

export type Palette = {
  /** Screens. */
  background: string;
  /** Assistant bubbles, chips and the like. */
  surface: string;
  /** Code blocks and inline code (the web's code background, set into a bubble). */
  surfaceStrong: string;
  /** The person's own messages (the web's neutral bubble); `text` is the text on it. */
  bubbleUser: string;
  text: string;
  muted: string;
  border: string;
  inputBorder: string;
  /** Fill of primary buttons and the person's own bubbles; `onAccent` is the text on it. */
  accent: string;
  onAccent: string;
  /** Links, outlines and text buttons on a screen. */
  accentText: string;
  /** Red text and outlines. `dangerFill` is a red button with `onAccent` text on it. */
  danger: string;
  /** Something went right (the web's success colour). */
  success: string;
  dangerFill: string;
  notice: string;
  /** The approval card and the reconnecting banner. */
  warnBackground: string;
  warnBorder: string;
  warnText: string;
  quoteBar: string;
};

export const light: Palette = {
  background: '#f4f2ff',
  surface: '#ffffff',
  surfaceStrong: '#f4f2ff',
  bubbleUser: '#4338ca',
  text: '#1b1740',
  muted: '#4b4670',
  border: '#d9d4f2',
  inputBorder: '#5f5a85',
  accent: '#4338ca',
  onAccent: '#ffffff',
  accentText: '#4338ca',
  danger: '#ad2241',
  success: '#17633f',
  dangerFill: '#ad2241',
  notice: '#6b507e',
  warnBackground: '#fef3c7',
  warnBorder: '#92400e',
  warnText: '#92400e',
  quoteBar: '#5f5a85',
};

export const dark: Palette = {
  background: '#12101f',
  surface: '#1c1930',
  surfaceStrong: '#1c1930',
  bubbleUser: '#5b50e6',
  text: '#f1efff',
  muted: '#c3bde6',
  border: '#37325c',
  inputBorder: '#b0a9d6',
  accent: '#5b50e6',
  onAccent: '#ffffff',
  accentText: '#bdb5ff',
  danger: '#ff92aa',
  success: '#73d6aa',
  dangerFill: '#b3264a',
  notice: '#c5afe5',
  warnBackground: '#2e2713',
  warnBorder: '#fbbf24',
  warnText: '#fbbf24',
  quoteBar: '#b0a9d6',
};

// Native geometry is unchanged: this redesign changes native color and type only.
export const radius = { field: 8, card: 12, round: 999 } as const;

/** The smallest a tappable control may be, in points (the platform guidelines say 44 on iOS and 48 dp on Android; 44 here, with `hitSlop` for a smaller-looking one). */
export const touch = { min: 44 } as const;

export function paletteFor(scheme: string | null | undefined): Palette {
  return scheme === 'dark' ? dark : light;
}

export function useTheme(): Palette {
  return paletteFor(useColorScheme());
}

/** Styles built from the current palette. Pass a function defined once at module level. */
export function useStyles<T>(create: (palette: Palette) => T): T {
  const palette = useTheme();
  return useMemo(() => create(palette), [create, palette]);
}

function luminance(hex: string): number {
  const channel = (offset: number) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** WCAG contrast ratio of two `#rrggbb` colors. */
export function contrast(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}
