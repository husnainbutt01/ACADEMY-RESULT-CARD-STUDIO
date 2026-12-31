import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Award,
  BarChart3,
  Check,
  FileSpreadsheet,
  Lock,
  MessageCircle,
  Phone,
  Printer,
  QrCode,
  ScanLine,
  Settings,
  ShieldCheck,
  Users,
  Volume2,
} from './Icons';
import { PLAN_LIST, type PlanDefinition } from '../utils/plans';

interface HomePageProps {
  isAuthenticated?: boolean;
  onOpenLogin: () => void;
  onOpenDashboard?: () => void;
}

const CONTACT_NAME = 'Husnain Butt';
const CONTACT_PHONE_DISPLAY = '0323-8849928';
const CONTACT_PHONE_HREF = 'tel:03238849928';

function buildWhatsAppUrl(message: string): string {
  return `https://wa.me/923238849928?text=${encodeURIComponent(message)}`;
}

type FeatureCategory = 'all' | 'marks' | 'cards' | 'admin';
type SpotlightKey = 'scanner' | 'grading' | 'print' | 'verify';
type ColorTone = 'indigo' | 'emerald' | 'sky' | 'amber' | 'violet' | 'teal' | 'rose' | 'slate';

interface BentoFeature {
  id: string;
  category: Exclude<FeatureCategory, 'all'>;
  tone: ColorTone;
  label: string;
  title: string;
  summary: string;
  highlights: string[];
  wide?: boolean;
  icon: 'scan' | 'sheet' | 'brand' | 'print' | 'qr' | 'chart' | 'excel' | 'award' | 'shield';
}

const CATEGORY_TABS: { id: FeatureCategory; label: string }[] = [
  { id: 'all', label: 'All Features' },
  { id: 'marks', label: 'Marks & Scan' },
  { id: 'cards', label: 'Cards & Verification' },
  { id: 'admin', label: 'Analytics & Admin' },
];

const SPOTLIGHT_TABS: {
  id: SpotlightKey;
  label: string;
  tone: ColorTone;
  heading: string;
  text: string;
  bullets: string[];
}[] = [
  {
    id: 'scanner',
    label: 'Register Scanner',
    tone: 'indigo',
    heading: 'Turn handwritten register photos into clean digital marks',
    text: 'Take a quick photo of your teacher mark register from any phone. Student names, roll numbers, and subject marks are organized into an editable review grid before anything is saved.',
    bullets: [
      'Reads full columns of student scores at once',
      'Highlights unclear digits so you double-check in seconds',
      'Merges cleanly into existing class lists without duplicates',
    ],
  },
  {
    id: 'grading',
    label: 'Auto Grading',
    tone: 'emerald',
    heading: 'Instant totals, grades, pass/fail status, and class positions',
    text: 'Configure passing marks and grading brackets once per school. Every time you type or import a score, rankings, percentages, and toppers refresh automatically.',
    bullets: [
      'Custom passing percentage and fail grade labels',
      'Multi-round exam tracking across the whole session',
      'Zero calculator mistakes during monthly result days',
    ],
  },
  {
    id: 'print',
    label: 'A4 PDF Studio',
    tone: 'amber',
    heading: 'Sharp, watermark-free A4 report cards ready for parents',
    text: 'Preview and print clean black-bordered Monthly Student Personal Report cards directly on A4 paper—no browser headers, no clipped tables, and no watermarks.',
    bullets: [
      'Single-student print or bulk full-class PDF export',
      'School logo, stamp, and Principal signature included',
      'Custom color themes to match your institution identity',
    ],
  },
  {
    id: 'verify',
    label: 'QR & Urdu Voice',
    tone: 'teal',
    heading: 'Cloud-verified QR codes with natural Pakistani Urdu readout',
    text: 'Parents scan the QR code printed on any report card to verify real marks online and tap once to hear the complete student result spoken clearly in fluent Urdu.',
    bullets: [
      'Works on Android, iPhone, and desktop browsers',
      'Stops edited or fake paper marksheets immediately',
      'Warm Urdu announcement of subjects, marks, and position',
    ],
  },
];

const BENTO_FEATURES: BentoFeature[] = [
  {
    id: 'scan',
    category: 'marks',
    tone: 'indigo',
    label: 'Fast Entry',
    title: 'AI Handwritten Register Scanner',
    summary: 'Upload register photos to pull names and subject marks directly into your class table with full edit control.',
    highlights: ['Phone photo ready', 'Flags unclear scores', 'Daily scan counter'],
    wide: true,
    icon: 'scan',
  },
  {
    id: 'sheet',
    category: 'marks',
    tone: 'emerald',
    label: 'Automation',
    title: 'Smart Marksheets & Auto Ranks',
    summary: 'Subject totals, percentages, grades, fail flags, and class positions compute automatically as you type.',
    highlights: ['Multi-round exams', 'Custom grade rules'],
    icon: 'sheet',
  },
  {
    id: 'excel',
    category: 'marks',
    tone: 'teal',
    label: 'Bulk Data',
    title: 'Excel & CSV Import / Export',
    summary: 'Import full class rosters from spreadsheet templates and download clean award lists and gazettes.',
    highlights: ['.xlsx templates', 'Class gazette export'],
    icon: 'excel',
  },
  {
    id: 'print',
    category: 'cards',
    tone: 'amber',
    label: 'Printing',
    title: 'Watermark-Free A4 PDF Engine',
    summary: 'Generate clean Monthly Student Personal Report cards individually or export a whole class PDF in one click.',
    highlights: ['No browser headers', 'Direct card editor', 'Parent-ready borders'],
    wide: true,
    icon: 'print',
  },
  {
    id: 'brand',
    category: 'cards',
    tone: 'violet',
    label: 'Identity',
    title: 'Custom School Branding & Themes',
    summary: 'Display your logo, address, phone numbers, stamp, signatures, and preferred report card color theme.',
    highlights: ['Official school stamp', 'Dual signatures'],
    icon: 'brand',
  },
  {
    id: 'qr',
    category: 'cards',
    tone: 'sky',
    label: 'Verification',
    title: 'QR Verify & Urdu Voice Result',
    summary: 'Unique cloud QR codes confirm genuine results on any phone with fluent Pakistani Urdu audio readout.',
    highlights: ['Tamper protection', 'Built-in Urdu voice'],
    icon: 'qr',
  },
  {
    id: 'award',
    category: 'cards',
    tone: 'rose',
    label: 'Recognition',
    title: 'Appreciation Certificates',
    summary: 'Create matching printable achievement certificates for toppers straight from your saved class results.',
    highlights: ['Auto-filled details', 'PDF download'],
    icon: 'award',
  },
  {
    id: 'chart',
    category: 'admin',
    tone: 'sky',
    label: 'Insights',
    title: 'Class Charts, Toppers & PTM Lists',
    summary: 'Track class averages and weak subjects with bar, pie, and trend charts plus exportable PTM call lists.',
    highlights: ['Visual comparisons', 'Ready PTM contacts'],
    icon: 'chart',
  },
  {
    id: 'shield',
    category: 'admin',
    tone: 'slate',
    label: 'Management',
    title: 'Staff Roles, Backups & Offline PWA',
    summary: 'Separate Principal and Teacher access, per-class assignments, cloud snapshots, and offline installable use.',
    highlights: ['Daily cloud backup', 'Works on mobile'],
    icon: 'shield',
  },
];

const JOURNEY_STEPS = [
  {
    num: '01',
    tone: 'indigo' as ColorTone,
    title: 'Configure School & Classes',
    text: 'Enter your school name, logo, subjects, and passing scale once—reusable every exam month.',
  },
  {
    num: '02',
    tone: 'emerald' as ColorTone,
    title: 'Scan or Enter Marks',
    text: 'Snap a photo of your handwritten register, import from Excel, or enter marks right in the grid.',
  },
  {
    num: '03',
    tone: 'amber' as ColorTone,
    title: 'Print & Verify Results',
    text: 'Download watermark-free A4 PDF report cards complete with live QR verification and Urdu voice.',
  },
];

const PLAN_TONES: Record<string, ColorTone> = {
  trial: 'slate',
  starter: 'sky',
  term_pro: 'emerald',
  premium: 'amber',
};

const SAMPLE_SUBJECTS = [
  { name: 'English', max: 50, obtained: 46 },
  { name: 'Urdu', max: 50, obtained: 44 },
  { name: 'Mathematics', max: 50, obtained: 48 },
  { name: 'Science', max: 50, obtained: 45 },
  { name: 'Islamiat', max: 30, obtained: 28 },
];

const SCANNER_SAMPLE_ROWS = [
  { roll: '101', name: 'Ali Hassan', eng: '45', math: '48', status: 'Matched' },
  { roll: '102', name: 'Fatima Noor', eng: '47', math: '46', status: 'Matched' },
  { roll: '103', name: 'Bilal Ahmed', eng: '38', math: '41', status: 'Check' },
  { roll: '104', name: 'Ayesha Tariq', eng: '46', math: '49', status: 'Matched' },
];

const GRADE_BARS = [
  { grade: 'A+', range: '80% – 100%', width: 92, tone: 'emerald' as ColorTone },
  { grade: 'A', range: '70% – 79%', width: 76, tone: 'sky' as ColorTone },
  { grade: 'B', range: '60% – 69%', width: 64, tone: 'indigo' as ColorTone },
  { grade: 'C', range: '50% – 59%', width: 52, tone: 'amber' as ColorTone },
  { grade: 'D', range: '40% – 49%', width: 42, tone: 'violet' as ColorTone },
];

function FeatureGlyph({ kind }: { kind: BentoFeature['icon'] }) {
  switch (kind) {
    case 'scan':
      return <ScanLine className="rs-home__glyph" />;
    case 'sheet':
      return <FileSpreadsheet className="rs-home__glyph" />;
    case 'brand':
      return <Settings className="rs-home__glyph" />;
    case 'print':
      return <Printer className="rs-home__glyph" />;
    case 'qr':
      return <QrCode className="rs-home__glyph" />;
    case 'chart':
      return <BarChart3 className="rs-home__glyph" />;
    case 'excel':
      return <FileSpreadsheet className="rs-home__glyph" />;
    case 'award':
      return <Award className="rs-home__glyph" />;
    case 'shield':
      return <ShieldCheck className="rs-home__glyph" />;
  }
}

function SpotlightMockup({ active }: { active: SpotlightKey }) {
  if (active === 'scanner') {
    return (
      <div className="rs-home__mock">
        <div className="rs-home__mock-bar">
          <span className="rs-home__mock-title">Register Extract Review</span>
          <span className="rs-home__mock-meta">Class 9th · 4 rows detected</span>
        </div>
        <div className="rs-home__mock-table-wrap">
          <table className="rs-home__mock-table">
            <thead>
              <tr>
                <th>Roll</th>
                <th>Student</th>
                <th className="rs-home__num">Eng</th>
                <th className="rs-home__num">Math</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {SCANNER_SAMPLE_ROWS.map((r) => (
                <tr key={r.roll} className={r.status === 'Check' ? 'rs-home__mock-row--warn' : ''}>
                  <td className="rs-home__num">{r.roll}</td>
                  <td>{r.name}</td>
                  <td className="rs-home__num">{r.eng}</td>
                  <td className="rs-home__num">{r.math}</td>
                  <td>
                    <span className={`rs-home__mock-state rs-home__mock-state--${r.status === 'Check' ? 'warn' : 'ok'}`}>
                      {r.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (active === 'grading') {
    return (
      <div className="rs-home__mock">
        <div className="rs-home__mock-bar">
          <span className="rs-home__mock-title">Custom Grading Scale</span>
          <span className="rs-home__mock-meta">Pass threshold · 33%</span>
        </div>
        <div className="rs-home__grade-list">
          {GRADE_BARS.map((item) => (
            <div key={item.grade} className="rs-home__grade-row">
              <div className="rs-home__grade-info">
                <span className="rs-home__grade-label">Grade {item.grade}</span>
                <span className="rs-home__grade-range">{item.range}</span>
              </div>
              <div className="rs-home__grade-track">
                <div
                  className={`rs-home__grade-fill rs-home__tone-bg--${item.tone}`}
                  style={{ width: `${item.width}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (active === 'print') {
    return (
      <div className="rs-home__mock rs-home__mock--paper">
        <div className="rs-home__sheet-head">
          <div>
            <p className="rs-home__sheet-school">New Model High School</p>
            <p className="rs-home__sheet-sub">Monthly Student Personal Report · A4 Ready</p>
          </div>
          <span className="rs-home__sheet-pos">92.4% · A+</span>
        </div>
        <table className="rs-home__sheet-table">
          <thead>
            <tr>
              <th>Subject</th>
              <th className="rs-home__num">Max</th>
              <th className="rs-home__num">Obt.</th>
            </tr>
          </thead>
          <tbody>
            {SAMPLE_SUBJECTS.map((s) => (
              <tr key={s.name}>
                <td>{s.name}</td>
                <td className="rs-home__num">{s.max}</td>
                <td className="rs-home__num">{s.obtained}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="rs-home__sheet-sigs">
          <span>Class Teacher</span>
          <span>School Stamp</span>
          <span>Principal</span>
        </div>
      </div>
    );
  }

  return (
    <div className="rs-home__mock rs-home__mock--verify">
      <div className="rs-home__verify-top">
        <div className="rs-home__verify-qr">
          <QrCode className="rs-home__verify-qr-icon" />
        </div>
        <div>
          <p className="rs-home__verify-kicker">Official Verified Result</p>
          <p className="rs-home__verify-name">Ayesha Tariq</p>
          <p className="rs-home__verify-meta">Class 9th (A) · Roll 104 · 1st Position</p>
        </div>
      </div>
      <div className="rs-home__verify-stats">
        <div className="rs-home__verify-stat">
          <span>Total</span>
          <strong>211 / 230</strong>
        </div>
        <div className="rs-home__verify-stat">
          <span>Percent</span>
          <strong>91.7%</strong>
        </div>
        <div className="rs-home__verify-stat">
          <span>Grade</span>
          <strong>A+</strong>
        </div>
      </div>
      <div className="rs-home__verify-audio">
        <Volume2 className="rs-home__btn-icon" />
        <span>نتیجہ سنیں — Clear Pakistani Urdu voice playback</span>
      </div>
    </div>
  );
}

export function HomePage({
  isAuthenticated = false,
  onOpenLogin,
  onOpenDashboard,
}: HomePageProps) {
  const [scrolled, setScrolled] = useState(false);
  const [activeCategory, setActiveCategory] = useState<FeatureCategory>('all');
  const [activeSpotlight, setActiveSpotlight] = useState<SpotlightKey>('scanner');

  useEffect(() => {
    const prevTitle = document.title;
    const canonicalEl = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    const ogUrlEl = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
    const twitterUrlEl = document.querySelector<HTMLMetaElement>('meta[name="twitter:url"]');
    const prevCanonical = canonicalEl?.getAttribute('href') ?? null;
    const prevOgUrl = ogUrlEl?.getAttribute('content') ?? null;
    const prevTwitterUrl = twitterUrlEl?.getAttribute('content') ?? null;
    const pageUrl = 'https://resultstudio.web.app/home';

    document.title = 'Result Studio — Online Result Maker Studio & Result Card Portal';
    canonicalEl?.setAttribute('href', pageUrl);
    ogUrlEl?.setAttribute('content', pageUrl);
    twitterUrlEl?.setAttribute('content', pageUrl);

    const onScroll = () => setScrolled(window.scrollY > 16);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      document.title = prevTitle;
      if (canonicalEl && prevCanonical) canonicalEl.setAttribute('href', prevCanonical);
      if (ogUrlEl && prevOgUrl) ogUrlEl.setAttribute('content', prevOgUrl);
      if (twitterUrlEl && prevTwitterUrl) twitterUrlEl.setAttribute('content', prevTwitterUrl);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  const primaryAction = () => {
    if (isAuthenticated && onOpenDashboard) {
      onOpenDashboard();
      return;
    }
    onOpenLogin();
  };

  const primaryLabel = isAuthenticated ? 'Open Dashboard' : 'Sign In';

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const filteredFeatures =
    activeCategory === 'all'
      ? BENTO_FEATURES
      : BENTO_FEATURES.filter((item) => item.category === activeCategory);

  const currentSpotlight =
    SPOTLIGHT_TABS.find((t) => t.id === activeSpotlight) || SPOTLIGHT_TABS[0];

  const sampleMax = SAMPLE_SUBJECTS.reduce((sum, s) => sum + s.max, 0);
  const sampleObtained = SAMPLE_SUBJECTS.reduce((sum, s) => sum + s.obtained, 0);
  const samplePct = ((sampleObtained / sampleMax) * 100).toFixed(1);

  return (
    <div className="rs-home">
      <header className={`rs-home__header${scrolled ? ' rs-home__header--scrolled' : ''}`}>
        <div className="rs-home__header-inner">
          <a href="/home" className="rs-home__brand">
            <img
              src="/assets/aistudio/resultstudio_2718dd6f.png"
              alt="Result Studio"
              width={34}
              height={34}
              fetchPriority="high"
              decoding="sync"
              className="rs-home__brand-logo"
            />
            <span className="rs-home__brand-name">Result Studio</span>
          </a>

          <nav className="rs-home__nav" aria-label="Primary navigation">
            <a
              href="#spotlight"
              className="rs-home__nav-link"
              onClick={(e) => {
                e.preventDefault();
                scrollToSection('spotlight');
              }}
            >
              Showcase
            </a>
            <a
              href="#features"
              className="rs-home__nav-link"
              onClick={(e) => {
                e.preventDefault();
                scrollToSection('features');
              }}
            >
              Features
            </a>
            <a
              href="#plans"
              className="rs-home__nav-link"
              onClick={(e) => {
                e.preventDefault();
                scrollToSection('plans');
              }}
            >
              Plans
            </a>
            <a
              href="#contact"
              className="rs-home__nav-link"
              onClick={(e) => {
                e.preventDefault();
                scrollToSection('contact');
              }}
            >
              Contact
            </a>
          </nav>

          <button type="button" onClick={primaryAction} className="rs-home__header-cta">
            {primaryLabel}
          </button>
        </div>
      </header>

      <main>
        <section className="rs-home__hero">
          <div className="rs-home__hero-glow rs-home__hero-glow--one" aria-hidden="true" />
          <div className="rs-home__hero-glow rs-home__hero-glow--two" aria-hidden="true" />

          <div className="rs-home__container rs-home__hero-inner">
            <div className="rs-home__hero-grid">
              <div className="rs-home__hero-copy">
                <p className="rs-home__hero-kicker">
                  Online Result Maker Studio · Schools &amp; Academies in Pakistan
                </p>
                <h1 className="rs-home__hero-title">
                  Build crisp monthly result cards in minutes, not all night.
                </h1>
                <p className="rs-home__hero-lead">
                  Add subjects, scan handwritten mark registers, calculate grades and class
                  positions automatically, and print clean watermark-free A4 report cards with QR
                  verification and Urdu voice readout.
                </p>
                <div className="rs-home__hero-actions">
                  <button type="button" onClick={primaryAction} className="rs-home__btn-hero">
                    {isAuthenticated ? 'Go to Dashboard' : 'Sign In to Portal'}
                    <ArrowRight className="rs-home__btn-icon" />
                  </button>
                  <a
                    href="#plans"
                    className="rs-home__btn-hero-ghost"
                    onClick={(e) => {
                      e.preventDefault();
                      scrollToSection('plans');
                    }}
                  >
                    View Plans &amp; Trial
                  </a>
                </div>
              </div>

              <div className="rs-home__hero-visual" aria-label="Sample printed result card preview">
                <div className="rs-home__sheet">
                  <div className="rs-home__sheet-head">
                    <div>
                      <p className="rs-home__sheet-school">Al-Noor Science Academy</p>
                      <p className="rs-home__sheet-sub">
                        Monthly Student Personal Report · Session 2026
                      </p>
                    </div>
                    <span className="rs-home__sheet-pos">1st</span>
                  </div>

                  <div className="rs-home__sheet-meta">
                    <span>Ayesha Tariq</span>
                    <span aria-hidden="true">·</span>
                    <span>Class 9th (A)</span>
                    <span aria-hidden="true">·</span>
                    <span>Roll 104</span>
                  </div>

                  <table className="rs-home__sheet-table">
                    <thead>
                      <tr>
                        <th>Subject</th>
                        <th className="rs-home__num">Max</th>
                        <th className="rs-home__num">Obt.</th>
                      </tr>
                    </thead>
                    <tbody>
                      {SAMPLE_SUBJECTS.map((subj) => (
                        <tr key={subj.name}>
                          <td>{subj.name}</td>
                          <td className="rs-home__num">{subj.max}</td>
                          <td className="rs-home__num">{subj.obtained}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td>Total</td>
                        <td className="rs-home__num">{sampleMax}</td>
                        <td className="rs-home__num">{sampleObtained}</td>
                      </tr>
                    </tfoot>
                  </table>

                  <div className="rs-home__sheet-foot">
                    <div>
                      <p className="rs-home__sheet-stat-label">Percentage</p>
                      <p className="rs-home__sheet-stat-val">{samplePct}%</p>
                    </div>
                    <div>
                      <p className="rs-home__sheet-stat-label">Grade</p>
                      <p className="rs-home__sheet-stat-val">A+</p>
                    </div>
                    <div className="rs-home__sheet-qr">
                      <QrCode className="rs-home__sheet-qr-icon" />
                      <span>QR Verified</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="rs-home__highlight-grid">
              <div className="rs-home__highlight-box rs-home__highlight-box--indigo">
                <p className="rs-home__highlight-value">3 Days Free</p>
                <p className="rs-home__highlight-label">Test every feature with your own class</p>
              </div>
              <div className="rs-home__highlight-box rs-home__highlight-box--emerald">
                <p className="rs-home__highlight-value">AI Register Scan</p>
                <p className="rs-home__highlight-label">Handwritten pages to structured tables</p>
              </div>
              <div className="rs-home__highlight-box rs-home__highlight-box--amber">
                <p className="rs-home__highlight-value">A4 PDF Print</p>
                <p className="rs-home__highlight-label">Clean borders with zero watermarks</p>
              </div>
              <div className="rs-home__highlight-box rs-home__highlight-box--sky">
                <p className="rs-home__highlight-value">QR + Urdu Voice</p>
                <p className="rs-home__highlight-label">Verify marks and hear results aloud</p>
              </div>
            </div>
          </div>
        </section>

        <section id="spotlight" className="rs-home__section">
          <div className="rs-home__container">
            <div className="rs-home__section-head rs-home__section-head--center">
              <p className="rs-home__kicker">Interactive walkthrough</p>
              <h2 className="rs-home__section-title">See how every tool works inside Result Studio</h2>
            </div>

            <div className="rs-home__spotlight-tabs" role="tablist" aria-label="Feature walkthrough">
              {SPOTLIGHT_TABS.map((tab) => {
                const isActive = activeSpotlight === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveSpotlight(tab.id)}
                    className={`rs-home__spotlight-tab${isActive ? ` rs-home__spotlight-tab--active rs-home__tone-btn--${tab.tone}` : ''}`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className={`rs-home__spotlight-panel rs-home__spotlight-panel--${currentSpotlight.tone}`}>
              <div className="rs-home__spotlight-copy">
                <h3 className="rs-home__spotlight-heading">{currentSpotlight.heading}</h3>
                <p className="rs-home__spotlight-text">{currentSpotlight.text}</p>
                <ul className="rs-home__spotlight-list">
                  {currentSpotlight.bullets.map((b) => (
                    <li key={b} className="rs-home__spotlight-item">
                      <Check className={`rs-home__check-icon rs-home__tone-text--${currentSpotlight.tone}`} />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rs-home__spotlight-stage">
                <SpotlightMockup active={activeSpotlight} />
              </div>
            </div>
          </div>
        </section>

        <section id="features" className="rs-home__section rs-home__section--soft">
          <div className="rs-home__container">
            <div className="rs-home__features-header">
              <div>
                <p className="rs-home__kicker">Full toolkit</p>
                <h2 className="rs-home__section-title">Designed for real monthly exam workloads</h2>
              </div>

              <div className="rs-home__filter-bar" role="tablist" aria-label="Filter features">
                {CATEGORY_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={activeCategory === tab.id}
                    onClick={() => setActiveCategory(tab.id)}
                    className={`rs-home__filter-btn${activeCategory === tab.id ? ' rs-home__filter-btn--active' : ''}`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="rs-home__bento">
              {filteredFeatures.map((item) => (
                <article
                  key={item.id}
                  className={`rs-home__card rs-home__card--${item.tone}${item.wide && activeCategory === 'all' ? ' rs-home__card--wide' : ''}`}
                >
                  <div className="rs-home__card-top">
                    <div className={`rs-home__card-icon rs-home__tone-bg--${item.tone}`}>
                      <FeatureGlyph kind={item.icon} />
                    </div>
                    <span className={`rs-home__card-label rs-home__tone-text--${item.tone}`}>
                      {item.label}
                    </span>
                  </div>
                  <h3 className="rs-home__card-title">{item.title}</h3>
                  <p className="rs-home__card-desc">{item.summary}</p>
                  <div className="rs-home__card-meta">
                    {item.highlights.map((h, i) => (
                      <span key={h} className="rs-home__card-meta-item">
                        {i > 0 && <span aria-hidden="true">·</span>}
                        <span>{h}</span>
                      </span>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="rs-home__journey">
          <div className="rs-home__container">
            <div className="rs-home__section-head rs-home__section-head--center">
              <p className="rs-home__kicker rs-home__kicker--light">Three simple steps</p>
              <h2 className="rs-home__section-title rs-home__section-title--light">
                From blank class list to printed results
              </h2>
            </div>

            <div className="rs-home__journey-grid">
              {JOURNEY_STEPS.map((step) => (
                <div key={step.num} className="rs-home__journey-box">
                  <span className={`rs-home__journey-num rs-home__tone-bg--${step.tone}`}>
                    {step.num}
                  </span>
                  <h3 className="rs-home__journey-title">{step.title}</h3>
                  <p className="rs-home__journey-text">{step.text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="plans" className="rs-home__section">
          <div className="rs-home__container">
            <div className="rs-home__section-head rs-home__section-head--center">
              <p className="rs-home__kicker">Plans &amp; pricing (PKR)</p>
              <h2 className="rs-home__section-title">Simple packages for every school size</h2>
              <p className="rs-home__section-copy">
                Unlimited students, unlimited classes, custom branding, and watermark-free A4 PDFs
                are included in every plan.
              </p>
            </div>

            <div className="rs-home__plans-grid">
              {PLAN_LIST.map((plan: PlanDefinition) => {
                const isFeatured = Boolean(plan.mostPopular);
                const tone = PLAN_TONES[plan.id] || 'slate';
                const waText = `Assalam-o-Alaikum Husnain Butt, I want to activate the ${plan.name} plan (${plan.priceLabel} / ${plan.durationLabel}) for Result Studio.`;
                return (
                  <article
                    key={plan.id}
                    className={`rs-home__plan rs-home__plan--${tone}${isFeatured ? ' rs-home__plan--featured' : ''}`}
                  >
                    <div className={`rs-home__plan-band rs-home__tone-bg--${tone}`}>
                      <span>{plan.name}</span>
                      {isFeatured && <span className="rs-home__plan-tag">Most popular</span>}
                    </div>

                    <div className="rs-home__plan-body">
                      <p className="rs-home__plan-price">{plan.priceLabel}</p>
                      <p className="rs-home__plan-meta">
                        <span>{plan.durationLabel}</span>
                        {plan.saveBadge && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="rs-home__plan-save">{plan.saveBadge}</span>
                          </>
                        )}
                      </p>

                      <ul className="rs-home__plan-bullets">
                        {plan.bullets.map((bullet) => (
                          <li key={bullet} className="rs-home__plan-bullet">
                            <Check className={`rs-home__check-icon rs-home__tone-text--${tone}`} />
                            <span>{bullet}</span>
                          </li>
                        ))}
                      </ul>

                      <a
                        href={buildWhatsAppUrl(waText)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`rs-home__plan-btn rs-home__plan-btn--${tone}`}
                      >
                        {plan.id === 'trial' ? 'Request Free Trial' : `Get ${plan.name}`}
                      </a>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section id="contact" className="rs-home__section rs-home__section--soft">
          <div className="rs-home__container">
            <div className="rs-home__contact-banner">
              <div className="rs-home__contact-copy">
                <p className="rs-home__kicker rs-home__kicker--mint">Direct contact &amp; activation</p>
                <h2 className="rs-home__contact-title">
                  Ready to set up Result Studio for your school?
                </h2>
                <p className="rs-home__contact-desc">
                  Reach out directly to {CONTACT_NAME} for your 3-day free trial, payment details,
                  or quick onboarding help for your teachers and classes.
                </p>
                <p className="rs-home__contact-note">
                  <Lock className="rs-home__note-icon" />
                  <span>Personal verification and setup for every school account.</span>
                </p>
              </div>

              <div className="rs-home__contact-box">
                <p className="rs-home__contact-person">{CONTACT_NAME}</p>
                <p className="rs-home__contact-role">Result Studio · Founder &amp; Support</p>
                <p className="rs-home__contact-phone">{CONTACT_PHONE_DISPLAY}</p>

                <div className="rs-home__contact-actions">
                  <a href={CONTACT_PHONE_HREF} className="rs-home__contact-btn rs-home__contact-btn--call">
                    <Phone className="rs-home__btn-icon" />
                    Call Now
                  </a>
                  <a
                    href={buildWhatsAppUrl(
                      'Assalam-o-Alaikum Husnain Butt, I visited Result Studio (/home) and would like to activate an account for my school.'
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rs-home__contact-btn rs-home__contact-btn--wa"
                  >
                    <MessageCircle className="rs-home__btn-icon" />
                    WhatsApp
                  </a>
                </div>

                <div className="rs-home__contact-portal">
                  <Users className="rs-home__note-icon" />
                  <span>Already registered?</span>
                  <button type="button" onClick={primaryAction} className="rs-home__contact-login">
                    {primaryLabel}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="rs-home__footer">
        <div className="rs-home__container">
          <div className="rs-home__footer-top">
            <div>
              <p className="rs-home__footer-brand">Result Studio</p>
              <p className="rs-home__footer-sub">
                Online Result Maker Studio &amp; Result Card Portal · resultstudio.web.app
              </p>
            </div>

            <div className="rs-home__footer-links">
              <a
                href="#spotlight"
                onClick={(e) => {
                  e.preventDefault();
                  scrollToSection('spotlight');
                }}
              >
                Showcase
              </a>
              <a
                href="#features"
                onClick={(e) => {
                  e.preventDefault();
                  scrollToSection('features');
                }}
              >
                Features
              </a>
              <a
                href="#plans"
                onClick={(e) => {
                  e.preventDefault();
                  scrollToSection('plans');
                }}
              >
                Plans
              </a>
              <a
                href="#contact"
                onClick={(e) => {
                  e.preventDefault();
                  scrollToSection('contact');
                }}
              >
                Contact
              </a>
              <button type="button" onClick={primaryAction} className="rs-home__footer-action">
                {primaryLabel}
              </button>
            </div>
          </div>

          <div className="rs-home__footer-bottom">
            <p className="rs-home__copyright">
              © 2026 Result Studio · Made for schools, academies, and teachers across Pakistan.
            </p>
            <div className="rs-home__signature">
              <span className="rs-home__signature-dot" aria-hidden="true" />
              <span>
                Developed by <strong className="rs-home__signature-name">Husnain Butt</strong>
              </span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
