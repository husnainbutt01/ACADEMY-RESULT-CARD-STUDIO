import type { CardTheme, ResultStyle } from '../types/school';

export interface CardThemePalette {
  id: CardTheme;
  label: string;
  subtitle: string;
  // CSS utility classes for crisp screen & A4 print fidelity
  outerBorder: string;
  innerBorder: string;
  topAccentBar: string;
  bannerBg: string;
  bannerText: string;
  headingText: string;
  tableHeaderBg: string;
  tableHeaderText: string;
  tableBorder: string;
  zebraRow: string;
  totalRowBg: string;
  kpiCardBg: string;
  kpiCardBorder: string;
  kpiLabelText: string;
  kpiValueText: string;
  barFill: string;
  badgeBg: string;
  badgeText: string;
  sigBorder: string;
  // Swatch preview colors
  swatchPrimary: string;
  swatchSecondary: string;
  swatchAccent: string;
  // RGB tuples for jsPDF vector export
  pdfPrimary: [number, number, number];
  pdfInnerBorder: [number, number, number];
  pdfHeaderBg: [number, number, number];
  pdfHeaderText: [number, number, number];
  pdfZebraBg: [number, number, number];
  pdfTableBorder: [number, number, number];
  pdfTotalBg: [number, number, number];
  pdfKpiBg: [number, number, number];
  pdfAccentText: [number, number, number];
  pdfBarFill: [number, number, number];
}

export const CARD_THEMES: Record<CardTheme, CardThemePalette> = {
  classic: {
    id: 'classic',
    label: 'Classic Border',
    subtitle: 'Traditional double slate border — crisp black & white print',
    outerBorder: 'rs-border-slate-900',
    innerBorder: 'rs-border-slate-700',
    topAccentBar: 'rs-bg-slate-900',
    bannerBg: 'rs-bg-slate-900',
    bannerText: 'rs-text-white',
    headingText: 'rs-text-slate-900',
    tableHeaderBg: 'rs-bg-slate-100',
    tableHeaderText: 'rs-text-slate-900',
    tableBorder: 'rs-border-slate-300',
    zebraRow: 'rs-bg-slate-50-60',
    totalRowBg: 'rs-bg-slate-100',
    kpiCardBg: 'rs-bg-white',
    kpiCardBorder: 'rs-border-slate-300',
    kpiLabelText: 'rs-text-slate-500',
    kpiValueText: 'rs-text-slate-900',
    barFill: 'rs-bg-slate-800',
    badgeBg: 'rs-bg-slate-900',
    badgeText: 'rs-text-white',
    sigBorder: 'rs-border-slate-600',
    swatchPrimary: '#0f172a',
    swatchSecondary: '#e2e8f0',
    swatchAccent: '#475569',
    pdfPrimary: [15, 23, 42],
    pdfInnerBorder: [71, 85, 105],
    pdfHeaderBg: [241, 245, 249],
    pdfHeaderText: [15, 23, 42],
    pdfZebraBg: [248, 250, 252],
    pdfTableBorder: [203, 213, 225],
    pdfTotalBg: [241, 245, 249],
    pdfKpiBg: [255, 255, 255],
    pdfAccentText: [15, 23, 42],
    pdfBarFill: [30, 41, 59],
  },
  'modern-blue': {
    id: 'modern-blue',
    label: 'Modern Blue',
    subtitle: 'Royal navy header bar with crisp sky-tinted summary cards',
    outerBorder: 'rs-border-blue-900',
    innerBorder: 'rs-border-blue-300',
    topAccentBar: 'rs-bg-blue-700',
    bannerBg: 'rs-bg-blue-900',
    bannerText: 'rs-text-white',
    headingText: 'rs-text-blue-950',
    tableHeaderBg: 'rs-bg-blue-900',
    tableHeaderText: 'rs-text-white',
    tableBorder: 'rs-border-blue-200',
    zebraRow: 'rs-bg-blue-50-50',
    totalRowBg: 'rs-bg-blue-100-70',
    kpiCardBg: 'rs-bg-blue-50-70',
    kpiCardBorder: 'rs-border-blue-200',
    kpiLabelText: 'rs-text-blue-700',
    kpiValueText: 'rs-text-blue-950',
    barFill: 'rs-bg-blue-700',
    badgeBg: 'rs-bg-blue-700',
    badgeText: 'rs-text-white',
    sigBorder: 'rs-border-blue-800',
    swatchPrimary: '#1e3a8a',
    swatchSecondary: '#dbeafe',
    swatchAccent: '#1d4ed8',
    pdfPrimary: [30, 58, 138],
    pdfInnerBorder: [147, 197, 253],
    pdfHeaderBg: [30, 58, 138],
    pdfHeaderText: [255, 255, 255],
    pdfZebraBg: [239, 246, 255],
    pdfTableBorder: [191, 219, 254],
    pdfTotalBg: [219, 234, 254],
    pdfKpiBg: [239, 246, 255],
    pdfAccentText: [30, 58, 138],
    pdfBarFill: [29, 78, 216],
  },
  'formal-green': {
    id: 'formal-green',
    label: 'Formal Green',
    subtitle: 'Emerald certificate frame with gold inner rule',
    outerBorder: 'rs-border-emerald-900',
    innerBorder: 'rs-border-amber-600',
    topAccentBar: 'rs-bg-emerald-900',
    bannerBg: 'rs-bg-emerald-900',
    bannerText: 'rs-text-amber-50',
    headingText: 'rs-text-emerald-950',
    tableHeaderBg: 'rs-bg-emerald-900',
    tableHeaderText: 'rs-text-amber-50',
    tableBorder: 'rs-border-emerald-200',
    zebraRow: 'rs-bg-emerald-50-45',
    totalRowBg: 'rs-bg-emerald-100-75',
    kpiCardBg: 'rs-bg-emerald-50-60',
    kpiCardBorder: 'rs-border-amber-400-70',
    kpiLabelText: 'rs-text-emerald-800',
    kpiValueText: 'rs-text-emerald-950',
    barFill: 'rs-bg-emerald-700',
    badgeBg: 'rs-bg-emerald-800',
    badgeText: 'rs-text-amber-50',
    sigBorder: 'rs-border-emerald-800',
    swatchPrimary: '#064e3b',
    swatchSecondary: '#d1fae5',
    swatchAccent: '#b45309',
    pdfPrimary: [6, 78, 59],
    pdfInnerBorder: [180, 83, 9],
    pdfHeaderBg: [6, 78, 59],
    pdfHeaderText: [255, 251, 235],
    pdfZebraBg: [236, 253, 245],
    pdfTableBorder: [167, 243, 208],
    pdfTotalBg: [209, 250, 229],
    pdfKpiBg: [236, 253, 245],
    pdfAccentText: [6, 78, 59],
    pdfBarFill: [4, 120, 87],
  },
};

export const CARD_THEME_LIST: CardThemePalette[] = [
  CARD_THEMES.classic,
  CARD_THEMES['modern-blue'],
  CARD_THEMES['formal-green'],
];

export interface ResultStyleMeta {
  id: ResultStyle;
  label: string;
  subtitle: string;
}

export const RESULT_STYLE_LIST: ResultStyleMeta[] = [
  {
    id: 'standard',
    label: 'Monthly Personal Report',
    subtitle: 'Landscape multi-month black-bordered register sheet (Max. NO / Obt NO)',
  },
];

export function resolveCardTheme(theme?: string): CardThemePalette {
  if (theme === 'modern-blue') return CARD_THEMES['modern-blue'];
  if (theme === 'formal-green') return CARD_THEMES['formal-green'];
  return CARD_THEMES.classic;
}

export function resolveResultStyle(_style?: string): ResultStyle {
  return 'standard';
}
