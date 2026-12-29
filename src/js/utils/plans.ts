import type { PlanId, StaffUser } from '../types/school';
import { isWebsiteOwnerEmail } from '../firebase';

export const PRICING_POSTER_IMAGE = '/assets/aistudio/download_662e807f.jpeg';

export interface PlanDefinition {
  id: PlanId;
  name: string;
  pricePkr: number;
  priceLabel: string;
  durationLabel: string;
  durationDays: number;
  saveBadge?: string;
  mostPopular?: boolean;
  dailyScanLimit: number;
  maxClasses: number | null; // null = unlimited
  maxStudents: number | null; // null = unlimited
  features: {
    customBranding: boolean;
    pdfExport: boolean;
    basicReports: boolean;
    autoPositionsToppers: boolean;
    cloudBackupSnapshots: boolean;
    prioritySupport: boolean;
  };
  bullets: string[];
  badgeClass: string;
}

export const PLAN_DEFINITIONS: Record<PlanId, PlanDefinition> = {
  trial: {
    id: 'trial',
    name: '3-Day Free Trial',
    pricePkr: 0,
    priceLabel: 'Free',
    durationLabel: '3 Days',
    durationDays: 3,
    dailyScanLimit: 5,
    maxClasses: null,
    maxStudents: null,
    features: {
      customBranding: true,
      pdfExport: true,
      basicReports: true,
      autoPositionsToppers: false,
      cloudBackupSnapshots: false,
      prioritySupport: false,
    },
    bullets: [
      'Unlimited Students & Classes',
      'AI Register Scanner (5 Pages / Day)',
      'A4 Print-Ready PDFs',
      'Custom School Branding',
      'Basic Statistics & Reports',
    ],
    badgeClass: 'rs-bg-slate-100 rs-text-slate-700 rs-border-slate-300',
  },
  starter: {
    id: 'starter',
    name: 'Starter',
    pricePkr: 3000,
    priceLabel: 'Rs. 3,000',
    durationLabel: '1 Month',
    durationDays: 30,
    dailyScanLimit: 10,
    maxClasses: null,
    maxStudents: null,
    features: {
      customBranding: true,
      pdfExport: true,
      basicReports: true,
      autoPositionsToppers: false,
      cloudBackupSnapshots: false,
      prioritySupport: false,
    },
    bullets: [
      'Unlimited Students & Classes',
      'AI Register Scanner (10 Pages / Day)',
      'A4 Print-Ready PDFs',
      'Custom School Branding',
      'Basic Statistics & Reports',
    ],
    badgeClass: 'rs-bg-sky-50 rs-text-sky-800 rs-border-sky-200',
  },
  term_pro: {
    id: 'term_pro',
    name: 'Term Pro',
    pricePkr: 7500,
    priceLabel: 'Rs. 7,500',
    durationLabel: '3 Months',
    durationDays: 90,
    saveBadge: 'Save Rs. 1,500 (17% OFF)',
    mostPopular: true,
    dailyScanLimit: 25,
    maxClasses: null,
    maxStudents: null,
    features: {
      customBranding: true,
      pdfExport: true,
      basicReports: true,
      autoPositionsToppers: true,
      cloudBackupSnapshots: false,
      prioritySupport: false,
    },
    bullets: [
      'Unlimited Students & Classes',
      'AI Register Scanner (25 Pages / Day)',
      'Auto Grades, Positions & Toppers',
      'A4 Print-Ready PDFs',
      'Custom School Branding',
    ],
    badgeClass: 'rs-bg-emerald-50 rs-text-emerald-800 rs-border-emerald-300',
  },
  premium: {
    id: 'premium',
    name: 'Premium',
    pricePkr: 18000,
    priceLabel: 'Rs. 18,000',
    durationLabel: '1 Year',
    durationDays: 365,
    saveBadge: 'Save Rs. 18,000 (50% OFF)',
    dailyScanLimit: 50,
    maxClasses: null,
    maxStudents: null,
    features: {
      customBranding: true,
      pdfExport: true,
      basicReports: true,
      autoPositionsToppers: true,
      cloudBackupSnapshots: true,
      prioritySupport: true,
    },
    bullets: [
      'Unlimited Students & Classes',
      'AI Register Scanner (50 Pages / Day)',
      'Auto Grades, Positions & Toppers',
      'Priority Support & Cloud Backup',
      'Custom School Branding',
    ],
    badgeClass: 'rs-bg-amber-50 rs-text-amber-800 rs-border-amber-300',
  },
};

export const PLAN_LIST: PlanDefinition[] = [
  PLAN_DEFINITIONS.trial,
  PLAN_DEFINITIONS.starter,
  PLAN_DEFINITIONS.term_pro,
  PLAN_DEFINITIONS.premium,
];

export const PAID_PLAN_LIST: PlanDefinition[] = [
  PLAN_DEFINITIONS.starter,
  PLAN_DEFINITIONS.term_pro,
  PLAN_DEFINITIONS.premium,
];

export function getTodayScanDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getEffectivePlanId(user: StaffUser | null | undefined): PlanId {
  if (!user) return 'starter';
  if (isWebsiteOwnerEmail(user.email)) return 'premium';
  if (
    user.planId === 'trial' ||
    user.planId === 'starter' ||
    user.planId === 'term_pro' ||
    user.planId === 'premium'
  ) {
    return user.planId;
  }
  return 'starter';
}

export function getEffectivePlan(user: StaffUser | null | undefined): PlanDefinition {
  return PLAN_DEFINITIONS[getEffectivePlanId(user)];
}

export function getEffectiveDailyScanLimit(user: StaffUser | null | undefined): number {
  if (!user) return 0;
  if (isWebsiteOwnerEmail(user.email)) return 9999;
  if (
    typeof user.customDailyScanLimit === 'number' &&
    Number.isFinite(user.customDailyScanLimit) &&
    user.customDailyScanLimit >= 1
  ) {
    return Math.floor(user.customDailyScanLimit);
  }
  return getEffectivePlan(user).dailyScanLimit;
}

export function getScansUsedToday(user: StaffUser | null | undefined): number {
  if (!user) return 0;
  const today = getTodayScanDateKey();
  if (user.aiScanDate !== today) return 0;
  return typeof user.aiScansUsedToday === 'number' && Number.isFinite(user.aiScansUsedToday)
    ? Math.max(0, Math.floor(user.aiScansUsedToday))
    : 0;
}

export function getScansRemainingToday(user: StaffUser | null | undefined): number {
  const limit = getEffectiveDailyScanLimit(user);
  const used = getScansUsedToday(user);
  return Math.max(0, limit - used);
}

export function hasCustomScanOverride(user: StaffUser | null | undefined): boolean {
  return Boolean(
    user &&
      typeof user.customDailyScanLimit === 'number' &&
      Number.isFinite(user.customDailyScanLimit) &&
      user.customDailyScanLimit >= 1
  );
}
