import type { CardTheme, ResultStyle } from '../types/school';

export interface CardThemePalette {
  id: CardTheme;
  label: string;
  subtitle: string;
  // Tailwind class sets for crisp screen & A4 print fidelity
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
    outerBorder: 'border-slate-900',
    innerBorder: 'border-slate-700',
    topAccentBar: 'bg-slate-900',
    bannerBg: 'bg-slate-900',
    bannerText: 'text-white',
    headingText: 'text-slate-900',
    tableHeaderBg: 'bg-slate-100',
    tableHeaderText: 'text-slate-900',
    tableBorder: 'border-slate-300',
    zebraRow: 'bg-slate-50/60',
    totalRowBg: 'bg-slate-100',
    kpiCardBg: 'bg-white',
    kpiCardBorder: 'border-slate-300',
    kpiLabelText: 'text-slate-500',
    kpiValueText: 'text-slate-900',
    barFill: 'bg-slate-800',
    badgeBg: 'bg-slate-900',
    badgeText: 'text-white',
    sigBorder: 'border-slate-600',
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
    outerBorder: 'border-blue-900',
    innerBorder: 'border-blue-300',
    topAccentBar: 'bg-blue-700',
    bannerBg: 'bg-blue-900',
    bannerText: 'text-white',
    headingText: 'text-blue-950',
    tableHeaderBg: 'bg-blue-900',
    tableHeaderText: 'text-white',
    tableBorder: 'border-blue-200',
    zebraRow: 'bg-blue-50/50',
    totalRowBg: 'bg-blue-100/70',
    kpiCardBg: 'bg-blue-50/70',
    kpiCardBorder: 'border-blue-200',
    kpiLabelText: 'text-blue-700',
    kpiValueText: 'text-blue-950',
    barFill: 'bg-blue-700',
    badgeBg: 'bg-blue-700',
    badgeText: 'text-white',
    sigBorder: 'border-blue-800',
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
    outerBorder: 'border-emerald-900',
    innerBorder: 'border-amber-600',
    topAccentBar: 'bg-emerald-900',
    bannerBg: 'bg-emerald-900',
    bannerText: 'text-amber-50',
    headingText: 'text-emerald-950',
    tableHeaderBg: 'bg-emerald-900',
    tableHeaderText: 'text-amber-50',
    tableBorder: 'border-emerald-200',
    zebraRow: 'bg-emerald-50/45',
    totalRowBg: 'bg-emerald-100/75',
    kpiCardBg: 'bg-emerald-50/60',
    kpiCardBorder: 'border-amber-400/70',
    kpiLabelText: 'text-emerald-800',
    kpiValueText: 'text-emerald-950',
    barFill: 'bg-emerald-700',
    badgeBg: 'bg-emerald-800',
    badgeText: 'text-amber-50',
    sigBorder: 'border-emerald-800',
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
    label: 'Standard Sheet',
    subtitle: 'Detailed marks table, KPI cards, remarks & signatures',
  },
  {
    id: 'compact',
    label: 'Compact Summary',
    subtitle: 'Streamlined report with visual score bars & grade key',
  },
  {
    id: 'transcript',
    label: 'Academic Transcript',
    subtitle: 'Board-style formal transcript with watermark & pass marks',
  },
];

export function resolveCardTheme(theme?: string): CardThemePalette {
  if (theme === 'modern-blue') return CARD_THEMES['modern-blue'];
  if (theme === 'formal-green') return CARD_THEMES['formal-green'];
  return CARD_THEMES.classic;
}

export function resolveResultStyle(style?: string): ResultStyle {
  if (style === 'compact' || style === 'transcript') return style;
  return 'standard';
}
