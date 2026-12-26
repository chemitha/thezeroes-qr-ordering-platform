import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Download,
  KeyRound,
  Laptop,
  Monitor,
  Moon,
  QrCode,
  ReceiptText,
  Smartphone,
  Sun,
  X,
} from 'lucide-react';
import { MotionConfig } from 'motion/react';
import type { AuthSession, PlatformConfig } from '../../shared/types';
import { IosSheet } from '../IosSheet';
import BlurText from '../reactbits/BlurText';
import CountUp from '../reactbits/CountUp';
import { UniversalProfileMenu } from '../ui/UniversalProfileMenu';
import { ShopRequestSheet } from './ShopRequestSheet';
import './productionLanding.css';

interface ProductionLandingProps {
  session: AuthSession | null;
  business?: Omit<PlatformConfig, 'demoMode' | 'demoEndedAt'>;
  pwaPrompt: { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> } | null;
  pwaInstalledMsg: string | null;
  onInstallPwa: () => Promise<void>;
  onNavigate: (path: string) => void;
  onLogout: () => void;
}

const RELEASES_URL = 'https://github.com/chemitha/thezeroes-qr-ordering-platform/releases/latest';

const COPY = {
  en: {
    pill: 'Table Orders · Offline Slips',
    heroTitle: 'Scan. Tap. Kitchen Prints.',
    heroSub:
      'Guests scan the table code, waiters confirm with a key, and slips print in the kitchen even when WiFi or mobile data drops.',
    navHow: 'How It Works',
    navPromises: 'Promises',
    navStart: 'Start',
    askUs: 'Ask Us',
    tryShop: 'Try Shop',
    requestShop: 'Request My Shop',
    scanQr: 'Scan Table QR',
    worksWith: 'Works with your existing counters and printers',
    netOnTitle: 'WiFi / Data On · Normal flow',
    netOnDesc: 'Kitchen slips print right away and online payments go through.',
    netOffTitle: 'No WiFi / Data · Kitchen still prints',
    netOffDesc: 'Internet is down: kitchen slips still print over shop WiFi, and online payments wait safely.',
    netOnBtn: 'WiFi / Data',
    netOffBtn: 'No Internet',
    quote: '“Even when WiFi or mobile data cuts, our kitchen slips still print and evening totals match.”',
    everyoneTitle: 'Everyone Knows Their Job',
    crewMode: 'Shop Crew',
    guestMode: 'Dining Guests',
    stepsTitle: 'Three Easy Steps',
    readyTitle: 'Ready When Your Shop Opens',
    readySub: 'Same floor tools on desktop hubs, tablets, or the owner notebook.',
    tagline: 'LAN-first hospitality backbone.',
  },
  si: {
    pill: 'මේස ඇණවුම් · නොබැඳි ස්ලිප්',
    heroTitle: 'ස්කෑන් කරන්න. කුස්සියේ ප්‍රින්ට් වෙයි.',
    heroSub:
      'අමුත්තන් මේසයේ QR එක ස්කෑන් කරයි, වේටර් අංකය තහවුරු කරයි, WiFi හෝ Data නැති වුණත් කුස්සියේ ස්ලිප් ප්‍රින්ට් වෙයි.',
    navHow: 'ක්‍රියා කරන හැටි',
    navPromises: 'විශේෂාංග',
    navStart: 'ආරම්භ කරන්න',
    askUs: 'අහන්න',
    tryShop: 'පිවිසෙන්න',
    requestShop: 'කඩය ඉල්ලන්න',
    scanQr: 'QR ස්කෑන්',
    worksWith: 'ඔබේ දැනට ඇති කවුන්ටර සහ ප්‍රින්ටර සමඟ ක්‍රියා කරයි',
    netOnTitle: 'WiFi / Data ඇත · සාමාන්‍ය ක්‍රියාවලිය',
    netOnDesc: 'කුස්සියේ ස්ලිප් එසැණින් ප්‍රින්ට් වන අතර ඔන්ලයින් ගෙවීම් ක්‍රියාත්මක වේ.',
    netOffTitle: 'WiFi / Data නැත · කුස්සිය තවමත් ප්‍රින්ට් වෙයි',
    netOffDesc: 'අන්තර්ජාලය නොමැති වුණත් කඩේ WiFi හරහා ස්ලිප් ප්‍රින්ට් වී පසුව සින්ක් වේ.',
    netOnBtn: 'WiFi / Data',
    netOffBtn: 'අන්තර්ජාලය නැත',
    quote: '“WiFi හෝ Data කැඩුණත් කුස්සියේ ස්ලිප් ප්‍රින්ට් වෙලා රෑ එකතුව හරියටම ගැලපෙනවා.”',
    everyoneTitle: 'හැමෝටම තමන්ගේ වැඩේ පැහැදිලියි',
    crewMode: 'කාර්ය මණ්ඩලය',
    guestMode: 'අමුත්තන්',
    stepsTitle: 'පහසු පියවර තුනක්',
    readyTitle: 'ඔබේ කඩය විවෘත වන විට සූදානම්',
    readySub: 'ඩෙස්ක්ටොප්, ටැබ්ලට් හෝ ලැප්ටොප් එකේ එකම සේවාව.',
    tagline: 'WiFi නැතිවත් වැඩ කරන ආපනශාලා පද්ධතිය.',
  },
} as const;

const DECK_CARDS = [
  {
    id: 'hub',
    badge: 'LAN HUB · 18ms',
    badgeDark: 'bg-indigo-500/15 border-indigo-300/25 text-indigo-200',
    badgeLight: 'bg-indigo-50 border-indigo-200 text-indigo-700',
    eyebrow: 'Live Floor Deck',
    title: 'Table 14 → Waiter PIN → KDS',
    desc: 'Bilingual EN/සිංහල menu, queued ESC/POS chits, and single-flight settlement.',
    icon: null as null,
  },
  {
    id: 'slips',
    badge: 'LOCAL SPOOL · 0 DROPS',
    badgeDark: 'bg-emerald-500/15 border-emerald-400/25 text-emerald-200',
    badgeLight: 'bg-emerald-50 border-emerald-200 text-emerald-700',
    eyebrow: 'Kitchen & Tea Bar',
    title: 'Separate Slips for Stove & Tea',
    desc: 'Thermal chits print directly over shop LAN even when ISP links flap.',
    icon: ReceiptText,
  },
  {
    id: 'ledger',
    badge: 'PAYHERE · LOCKED',
    badgeDark: 'bg-white/[0.06] border-white/15 text-zinc-200',
    badgeLight: 'bg-zinc-100 border-zinc-200 text-zinc-700',
    eyebrow: 'Ledger Guard',
    title: 'Single-Flight Tabs & Voids',
    desc: 'Prevents duplicate charges and logs every refund under Owner PIN.',
    icon: BookOpen,
  },
];

const PROMISE_DETAILS = {
  key: {
    eyebrow: 'Secret key',
    title: '4-Digit Waiter PIN Lock',
    body: 'Each waiter confirms table tickets with a one-time 4-digit PIN before items fire to the stove. Voids and discounts stay tied to an operator ID.',
    meta: 'Audit trail · Lockout guard',
  },
  blink: {
    eyebrow: 'Blink fast',
    title: 'Local ESC/POS Slip Routing',
    body: 'Orders route over your shop LAN hub straight to kitchen and tea-bar printers in ~18ms, without waiting on a round-trip cloud call.',
    meta: 'Direct LAN · Queued retries',
  },
  noapp: {
    eyebrow: 'No app',
    title: 'Browser Table Menu',
    body: 'Guests scan the table code and open an EN/සිංහල menu directly in mobile Safari or Chrome with zero app store download.',
    meta: 'Zero install · Table-scoped',
  },
  box: {
    eyebrow: 'Own box',
    title: 'Branch Ledger Isolation',
    body: 'Each venue keeps its own menu, PINs, printer queue, and PayHere settlement records so one branch never leaks into another.',
    meta: 'Scoped tenants · Exportable close',
  },
};

const STEP_DETAILS = {
  tables: {
    eyebrow: 'Step 01',
    title: 'Print Table Squares',
    body: 'Generate table-bound codes in one batch with bilingual item names so guests land on the right table every time.',
    meta: 'A4 / sticker sheet export',
  },
  printer: {
    eyebrow: 'Step 02',
    title: 'Link Kitchen LAN',
    body: 'Point the local hub at your thermal slip printers by IP and test-print separate chits for hot line, tea bar, and cashier.',
    meta: 'ESC/POS TCP · Auto-retry',
  },
  close: {
    eyebrow: 'Step 03',
    title: 'Match Slips & Pay',
    body: 'Reconcile cash, QR, and PayHere references against printed tickets at shift close with explicit void reasons.',
    meta: 'Single-flight settlement',
  },
};

const ROLE_DATA = {
  guest: [
    { title: 'Browser menu', tag: 'No app', body: 'Scan table code, pick items.', footer: 'TABLE', detail: 'Opens in mobile browsers with EN/සිංහල labels and table binding.' },
    { title: 'Clear totals', tag: 'LKR', body: 'Prices shown before firing.', footer: 'MENU', detail: 'Reflects active modifiers and taxes without surprise add-ons.' },
    { title: 'Single charge', tag: 'Safe', body: 'No double card taps.', footer: 'BILL', detail: 'Idempotency keys prevent duplicate PayHere or counter charges.' },
  ],
  kitchen: [
    { title: 'PIN check', tag: '4-digit', body: 'Waiter confirms before cook.', footer: 'CHECK', detail: 'Stops accidental table fires and logs who sent the ticket.' },
    { title: 'Station slips', tag: 'LAN', body: 'Stove and tea stay split.', footer: 'STOVE', detail: 'Routes chits by station IP so hot line and drinks stay clean.' },
    { title: 'Spool retry', tag: 'Queue', body: 'Waits if paper runs out.', footer: 'QUEUE', detail: 'Replays unprinted chits once the printer recovers.' },
  ],
  cashier: [
    { title: 'Merged tabs', tag: 'Tables', body: 'Split or combine bills.', footer: 'TOTAL', detail: 'Handles family tables and partial settlements cleanly.' },
    { title: 'Reprint slip', tag: 'Copy', body: 'One-tap receipt copy.', footer: 'SLIP', detail: 'Reprints customer or accounting copies on demand.' },
    { title: 'Fast keys', tag: 'Counter', body: 'Quick payment states.', footer: 'COUNTER', detail: 'Separates cash, QR, and card confirmation.' },
  ],
  owner: [
    { title: 'Own branch box', tag: 'Scoped', body: 'Books never cross shops.', footer: 'SHOP', detail: 'Isolates menus, staff PINs, and ledgers per location.' },
    { title: 'Owner lock', tag: 'PIN', body: 'Voids need approval.', footer: 'KEY', detail: 'Protects refunds, price edits, and drawer adjustments.' },
    { title: 'Night close', tag: 'Ledger', body: 'Every void stays visible.', footer: 'NIGHT', detail: 'Exports end-of-day totals with full exception notes.' },
  ],
};

function GlowGlareCard({
  children,
  balanced = false,
  isDark,
  className = '',
  innerClassName = '',
  onClick,
}: {
  children: ReactNode;
  balanced?: boolean;
  isDark: boolean;
  className?: string;
  innerClassName?: string;
  onClick?: () => void;
}) {
  const handleMove = (e: MouseEvent<HTMLElement>) => {
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    const x = `${e.clientX - rect.left}px`;
    const y = `${e.clientY - rect.top}px`;
    el.style.setProperty('--glow-x', x);
    el.style.setProperty('--glow-y', y);
    el.style.setProperty('--glare-x', x);
    el.style.setProperty('--glare-y', y);
  };

  const defaultBg = isDark ? 'bg-[#0b0d14]' : 'bg-white';
  const inner = innerClassName || defaultBg;

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        onMouseMove={handleMove}
        className={`text-left tz-border-glow ${balanced ? 'tz-border-glow--balanced' : ''} group cursor-pointer ${className}`}
      >
        <div className={`tz-glare-shell ${inner}`}>
          <div aria-hidden="true" className={`tz-glare-sweep ${balanced ? 'tz-glare-sweep--balanced' : ''}`} />
          <div className="relative z-10 h-full">{children}</div>
        </div>
      </button>
    );
  }

  return (
    <div
      onMouseMove={handleMove}
      className={`tz-border-glow ${balanced ? 'tz-border-glow--balanced' : ''} ${className}`}
    >
      <div className={`tz-glare-shell ${inner}`}>
        <div aria-hidden="true" className={`tz-glare-sweep ${balanced ? 'tz-glare-sweep--balanced' : ''}`} />
        <div className="relative z-10 h-full">{children}</div>
      </div>
    </div>
  );
}

const NAV_ITEMS = [
  { id: 'how-it-works', labelKey: 'navHow' as const },
  { id: 'proof', labelKey: 'navPromises' as const },
  { id: 'access', labelKey: 'navStart' as const },
];

export function ProductionLanding({
  session,
  business,
  pwaPrompt,
  pwaInstalledMsg,
  onInstallPwa,
  onNavigate,
  onLogout,
}: ProductionLandingProps) {
  const [homeTheme, setHomeTheme] = useState<'dark' | 'light'>(() => {
    try {
      return localStorage.getItem('tz_home_theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  const [lang, setLang] = useState<'en' | 'si'>(() => {
    try {
      return localStorage.getItem('tz_home_lang') === 'si' ? 'si' : 'en';
    } catch {
      return 'en';
    }
  });

  const isDark = homeTheme === 'dark';
  const t = COPY[lang];

  const [deckOrder, setDeckOrder] = useState([0, 1, 2]);
  const [lineDown, setLineDown] = useState(false);
  const [activeRole, setActiveRole] = useState<keyof typeof ROLE_DATA>('kitchen');
  const [requestOpen, setRequestOpen] = useState(false);
  const [buildsOpen, setBuildsOpen] = useState(false);
  const [detailSheet, setDetailSheet] = useState<{
    eyebrow: string;
    title: string;
    body: string;
    meta: string;
  } | null>(null);
  const [copyStatus, setCopyStatus] = useState('');

  // Scroll-spy PillNav indicator matching .html
  const [activeNavId, setActiveNavId] = useState<string | null>(null);
  const [hoveredNavId, setHoveredNavId] = useState<string | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const linkRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const [indicator, setIndicator] = useState({ left: 0, width: 0, opacity: 0 });
  const scrollLockUntilRef = useRef(0);

  const toggleTheme = (next: 'dark' | 'light') => {
    setHomeTheme(next);
    try {
      localStorage.setItem('tz_home_theme', next);
    } catch {
      // Ignore storage errors
    }
  };

  const toggleLang = (next: 'en' | 'si') => {
    setLang(next);
    try {
      localStorage.setItem('tz_home_lang', next);
    } catch {
      // Ignore storage errors
    }
  };

  // Update PillNav underline position
  useEffect(() => {
    const targetId = hoveredNavId ?? activeNavId;
    const navEl = navRef.current;
    const linkEl = targetId ? linkRefs.current[targetId] : null;
    if (!navEl || !linkEl) {
      setIndicator((s) => ({ ...s, opacity: 0 }));
      return;
    }
    const navRect = navEl.getBoundingClientRect();
    const linkRect = linkEl.getBoundingClientRect();
    const width = Math.max(16, linkRect.width * 0.62);
    const left = linkRect.left - navRect.left + (linkRect.width - width) / 2;
    setIndicator({ left, width, opacity: 1 });
  }, [activeNavId, hoveredNavId, lang]);

  // IntersectionObserver scroll spy
  useEffect(() => {
    const sections = NAV_ITEMS.map((item) => document.getElementById(item.id)).filter(
      (el): el is HTMLElement => Boolean(el),
    );
    if (!sections.length) return;
    const spy = new IntersectionObserver(
      (entries) => {
        if (performance.now() < scrollLockUntilRef.current) return;
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        setActiveNavId(visible ? visible.target.id : null);
      },
      { rootMargin: '-25% 0px -55% 0px', threshold: [0.15, 0.4, 0.7] },
    );
    sections.forEach((el) => spy.observe(el));
    return () => spy.disconnect();
  }, []);

  // Auto-rotate CardSwap gently, respecting reduced motion & visibility
  useEffect(() => {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (reduced) return;
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      setDeckOrder((prev) => [...prev.slice(1), prev[0]]);
    }, 5400);
    return () => window.clearInterval(id);
  }, []);

  const bringDeckToFront = (idx: number) => {
    setDeckOrder((prev) => {
      const pos = prev.indexOf(idx);
      if (pos <= 0) return prev;
      return [...prev.slice(pos), ...prev.slice(0, pos)];
    });
  };

  const frontIdx = deckOrder[0];

  const handleCopyTag = async () => {
    const value = 'thezeroes-pos@v1.23.2-stable';
    try {
      await navigator.clipboard.writeText(value);
      setCopyStatus(`Copied ${value}`);
    } catch {
      setCopyStatus('Copy failed in this browser.');
    }
    window.setTimeout(() => setCopyStatus(''), 2600);
  };

  return (
    <MotionConfig reducedMotion="user">
      <div
        data-home-theme={homeTheme}
        className="tz-home-root min-h-screen font-sans antialiased selection:bg-indigo-500/30 overflow-x-clip flex flex-col transition-colors duration-200"
      >
        {/* Exact .html Transparent Floating Glass Pill Header */}
        <header className="fixed top-0 inset-x-0 z-40 px-3 sm:px-6 pt-[max(0.75rem,env(safe-area-inset-top))] sm:pt-[max(1rem,env(safe-area-inset-top))] pb-2 pointer-events-none bg-transparent">
          <div
            style={{
              backgroundColor: 'var(--tz-nav-bg)',
              borderColor: 'var(--tz-nav-border)',
              boxShadow: 'var(--tz-nav-shadow)',
            }}
            className="pointer-events-auto max-w-5xl mx-auto rounded-full backdrop-blur-xl border px-3 sm:px-4 h-12 flex items-center justify-between gap-2 transition-colors duration-200"
          >
            <a
              href="#top"
              onClick={(e) => {
                e.preventDefault();
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="flex items-center gap-2 shrink-0"
            >
              <img
                src="/icon-192.png"
                alt="The Zeroes"
                className="w-7 h-7 rounded-[7px] object-cover shrink-0"
              />
              <span className={`text-xs font-semibold tracking-tight ${isDark ? 'text-white' : 'text-[#0f1117]'}`}>
                THE ZEROES
              </span>
            </a>

            <nav
              ref={navRef}
              aria-label="Primary"
              onPointerLeave={() => setHoveredNavId(null)}
              className={`relative hidden md:flex items-center gap-1 text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}
            >
              {NAV_ITEMS.map((item) => {
                const isCurrent = activeNavId === item.id;
                return (
                  <a
                    key={item.id}
                    ref={(el) => {
                      linkRefs.current[item.id] = el;
                    }}
                    href={`#${item.id}`}
                    aria-current={isCurrent ? 'page' : undefined}
                    onPointerEnter={() => setHoveredNavId(item.id)}
                    onClick={() => {
                      scrollLockUntilRef.current = performance.now() + 750;
                      setActiveNavId(item.id);
                    }}
                    className={`tz-pill-nav-link ${isCurrent ? 'font-medium' : ''}`}
                  >
                    {t[item.labelKey]}
                  </a>
                );
              })}
              <span
                aria-hidden="true"
                className="tz-pill-nav-indicator"
                style={{
                  width: `${indicator.width}px`,
                  transform: `translateX(${indicator.left}px)`,
                  opacity: indicator.opacity,
                }}
              />
            </nav>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setRequestOpen(true)}
                className={`hidden sm:inline-flex h-8 px-3.5 rounded-[8px] border text-xs font-medium items-center transition-colors cursor-pointer ${
                  isDark
                    ? 'bg-[#161926] hover:bg-white/[0.1] border-white/15 text-white'
                    : 'bg-[#f1f1f7] hover:bg-[#e5e5f0] border-black/10 text-[#0f1117]'
                }`}
              >
                {t.askUs}
              </button>
              {session ? (
                <UniversalProfileMenu
                  mode="staff"
                  session={session}
                  currentPath="/"
                  onNavigate={onNavigate}
                  onLogout={onLogout}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigate('/login')}
                  style={{ backgroundColor: 'var(--tz-accent)' }}
                  className="h-8 px-3.5 rounded-[8px] hover:opacity-90 text-white text-xs font-medium transition-opacity cursor-pointer"
                >
                  {t.tryShop}
                </button>
              )}
            </div>
          </div>
        </header>

        <main id="top" className="flex-1">
          {/* Hero */}
          <section className="relative pt-24 sm:pt-28 pb-16 overflow-hidden">
            <div className="tz-home-horizon-glow absolute inset-x-0 top-0 h-[620px] pointer-events-none" />

            <div className="relative max-w-5xl mx-auto px-4 sm:px-6 text-center">
              <div
                className={`inline-flex items-center gap-2 px-3 py-1 rounded-full border text-[10px] uppercase tracking-[0.14em] whitespace-nowrap mb-5 ${
                  isDark
                    ? 'bg-white/[0.06] border-white/15 text-zinc-200'
                    : 'bg-white border-black/10 text-zinc-700 shadow-xs'
                }`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                <span>{t.pill}</span>
              </div>

              <h1
                className={`text-[34px] sm:text-6xl md:text-[62px] font-semibold tracking-[-0.035em] leading-[1.08] max-w-3xl mx-auto [text-wrap:balance] ${
                  isDark ? 'text-white' : 'text-[#0f1117]'
                }`}
              >
                <BlurText
                  key={lang}
                  text={t.heroTitle}
                  delay={40}
                  stepDuration={0.22}
                  animateBy="words"
                  direction="bottom"
                  blur={6}
                  distance={12}
                  className="justify-center"
                />
              </h1>

              <p className={`mt-4 text-sm sm:text-base max-w-xl mx-auto leading-relaxed ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                {t.heroSub}
              </p>

              {/* Icon Medallions */}
              <div className="mt-6 flex items-center justify-center gap-2.5 sm:gap-3 flex-wrap">
                {[QrCode, KeyRound, ReceiptText, Monitor, BookOpen].map((Icon, i) => (
                  <span
                    key={i}
                    className="tz-home-medallion w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center"
                  >
                    <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
                  </span>
                ))}
              </div>

              {/* Primary CTAs */}
              <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5 sm:gap-3">
                <button
                  type="button"
                  onClick={() => setRequestOpen(true)}
                  style={{ backgroundColor: 'var(--tz-accent)', boxShadow: '0 0 24px var(--tz-accent-glow)' }}
                  className="min-h-[42px] px-4.5 py-2 rounded-[8px] hover:opacity-90 text-white text-xs sm:text-sm font-medium transition-opacity cursor-pointer ios-press"
                >
                  {t.requestShop}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/scan')}
                  className={`min-h-[42px] px-4.5 py-2 rounded-[8px] border text-xs sm:text-sm font-medium transition-colors cursor-pointer ios-press ${
                    isDark
                      ? 'bg-[#0b0d14]/90 hover:bg-[#121624] border-white/15 text-zinc-200'
                      : 'bg-white hover:bg-[#ededf6] border-black/12 text-[#0f1117]'
                  }`}
                >
                  {t.scanQr}
                </button>
              </div>

              {/* Horizon Rim + 3D CardSwap Deck (zero layout shift) */}
              <div className="relative mt-10 sm:mt-14 max-w-5xl mx-auto">
                <div className="tz-home-horizon-rim mx-auto w-full max-w-4xl h-48 sm:h-56 rounded-t-[100%] pointer-events-none" />

                <div className="tz-home-3d-wrap -mt-36 sm:-mt-44 relative z-10 max-w-md mx-auto">
                  <div className="tz-home-3d-stack" role="region" aria-label="Floor deck cards">
                    {DECK_CARDS.map((card, cardIdx) => {
                      const slot = deckOrder.indexOf(cardIdx);
                      const Icon = card.icon;
                      return (
                        <div
                          key={card.id}
                          data-slot={String(slot)}
                          onClick={() => setDeckOrder((p) => [...p.slice(1), p[0]])}
                          className={`tz-swap-card tz-home-slab-shadow rounded-[18px] p-5 sm:p-6 text-left border cursor-pointer ${
                            isDark
                              ? 'bg-gradient-to-br from-[#121624] via-[#0d101b] to-[#080a11] border-white/[0.15]'
                              : 'bg-gradient-to-br from-white via-[#fafafe] to-[#f0f0f8] border-black/10'
                          }`}
                        >
                          <div className="tz-swap-body transition-opacity duration-300">
                            <div className="flex items-center justify-between gap-2">
                              {Icon ? (
                                <span
                                  className={`w-10 h-10 sm:w-11 sm:h-11 rounded-[12px] border flex items-center justify-center shrink-0 ${
                                    isDark
                                      ? 'bg-indigo-500/20 border-indigo-300/30 text-indigo-200'
                                      : 'bg-indigo-50 border-indigo-200 text-indigo-600'
                                  }`}
                                >
                                  <Icon className="w-5 h-5" />
                                </span>
                              ) : (
                                <img
                                  src="/icon-192.png"
                                  alt="The Zeroes"
                                  className="w-10 h-10 sm:w-11 sm:h-11 rounded-[12px] object-cover shadow-md shrink-0"
                                />
                              )}
                              <span
                                className={`px-2.5 py-1 rounded-[6px] border text-[10px] font-mono tabular-nums ${
                                  isDark ? card.badgeDark : card.badgeLight
                                }`}
                              >
                                {card.id === 'hub' ? (
                                  <>
                                    LAN HUB · <CountUp to={18} suffix="ms" duration={0.8} />
                                  </>
                                ) : (
                                  card.badge
                                )}
                              </span>
                            </div>
                            <p className={`mt-5 text-[11px] font-mono uppercase tracking-[0.16em] ${isDark ? 'text-indigo-200/75' : 'text-indigo-600'}`}>
                              {card.eyebrow}
                            </p>
                            <p className={`mt-1 text-base sm:text-lg font-semibold ${isDark ? 'text-white' : 'text-[#0f1117]'}`}>
                              {card.title}
                            </p>
                            <p className={`mt-1.5 text-xs leading-relaxed ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                              {card.desc}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Closer dot navigation */}
                  <div className="mt-4 flex items-center justify-center gap-0.5 relative z-20" role="tablist" aria-label="Select floor deck card">
                    {DECK_CARDS.map((card, i) => {
                      const active = i === frontIdx;
                      return (
                        <button
                          key={card.id}
                          type="button"
                          aria-label={`Show ${card.eyebrow}`}
                          aria-selected={active}
                          onClick={() => bringDeckToFront(i)}
                          className="min-h-[40px] px-1.5 flex items-center justify-center cursor-pointer group"
                        >
                          <span
                            className={`block h-2 rounded-full transition-all ${
                              active
                                ? 'w-6 bg-indigo-500'
                                : isDark
                                  ? 'w-2 bg-white/25 group-hover:bg-white/45'
                                  : 'w-2 bg-black/20 group-hover:bg-black/40'
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Ecosystem Marquee */}
              <div className="mt-12 pt-6 border-t" style={{ borderColor: 'var(--tz-border-soft)' }}>
                <p className={`text-[11px] mb-4 ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>
                  {t.worksWith}
                </p>
                <div className="tz-home-edge-fade overflow-hidden">
                  <div className={`tz-marquee-track gap-10 text-xs font-semibold tracking-[0.2em] uppercase ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                    {['ESC/POS LAN', 'PAYHERE', 'COUNTER PC', 'MAC HUB', 'TABLET KDS', 'PHONE MENU', 'ESC/POS LAN', 'PAYHERE', 'COUNTER PC', 'MAC HUB', 'TABLET KDS', 'PHONE MENU'].map((label, idx) => (
                      <span key={idx} aria-hidden={idx >= 6} className="whitespace-nowrap">
                        {label}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Promises Grid */}
          <section id="proof" className="py-14 sm:py-20 border-t" style={{ borderColor: 'var(--tz-border-soft)' }}>
            <div className="max-w-5xl mx-auto px-4 sm:px-6">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {(['key', 'blink', 'noapp'] as const).map((k) => {
                    const item = PROMISE_DETAILS[k];
                    const headline = k === 'key' ? 'Secret key' : k === 'blink' ? 'Blink fast' : 'No app';
                    const sub =
                      k === 'key'
                        ? 'Waiter PIN before firing plates'
                        : k === 'blink'
                          ? 'Local slip print over shop LAN'
                          : 'Guests open menu in browser';
                    return (
                      <GlowGlareCard key={k} isDark={isDark} onClick={() => setDetailSheet(item)}>
                        <div className="p-5 sm:p-6 min-h-[156px] flex flex-col justify-between">
                          <div>
                            <p className={`text-2xl sm:text-3xl font-semibold tracking-tight ${isDark ? 'text-white' : 'text-[#0f1117]'}`}>
                              {headline}
                            </p>
                            <p className={`text-xs mt-1.5 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>{sub}</p>
                          </div>
                          <span className={`inline-flex items-center gap-1 text-[11px] mt-4 ${isDark ? 'text-indigo-300 group-hover:text-indigo-200' : 'text-indigo-600 group-hover:text-indigo-700'}`}>
                            <span>Details</span>
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </span>
                        </div>
                      </GlowGlareCard>
                    );
                  })}
                </div>

                <GlowGlareCard
                  balanced
                  isDark={isDark}
                  className="lg:col-span-4"
                  innerClassName={
                    isDark
                      ? 'bg-gradient-to-br from-indigo-500/25 via-violet-950/40 to-[#0b0d14]'
                      : 'bg-gradient-to-br from-indigo-50 via-violet-50 to-white'
                  }
                  onClick={() => setDetailSheet(PROMISE_DETAILS.box)}
                >
                  <div className="p-5 sm:p-6 flex flex-col justify-between min-h-[156px]">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className={`text-2xl sm:text-3xl font-semibold tracking-tight ${isDark ? 'text-white' : 'text-[#0f1117]'}`}>
                          Own box
                        </p>
                        <p className={`text-xs mt-1 ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                          <CountUp to={100} suffix="% separate books" duration={0.9} />
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {[KeyRound, ReceiptText, BookOpen].map((Icon, i) => (
                          <span
                            key={i}
                            className="tz-home-medallion w-8 h-8 rounded-full flex items-center justify-center"
                          >
                            <Icon className="w-3.5 h-3.5" />
                          </span>
                        ))}
                      </div>
                    </div>
                    <span className={`inline-flex items-center gap-1 text-[11px] mt-4 ${isDark ? 'text-indigo-200' : 'text-indigo-700'}`}>
                      <span>How books stay separate</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </GlowGlareCard>
              </div>

              {/* 2-State WiFi / Data Proof */}
              <div
                style={{ backgroundColor: 'var(--tz-surface)', borderColor: 'var(--tz-border)' }}
                className="mt-6 rounded-[14px] border p-4 sm:p-5 transition-colors"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className={`text-sm font-medium ${isDark ? 'text-white' : 'text-[#0f1117]'}`}>
                      {lineDown ? t.netOffTitle : t.netOnTitle}
                    </p>
                    <p className={`text-xs mt-0.5 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                      {lineDown ? t.netOffDesc : t.netOnDesc}
                    </p>
                  </div>
                  <div
                    className={`inline-flex rounded-[8px] border p-1 shrink-0 w-full sm:w-auto ${
                      isDark ? 'bg-[#050508] border-white/10' : 'bg-[#f1f1f7] border-black/10'
                    }`}
                    role="group"
                    aria-label="Simulate WiFi or data status"
                  >
                    <button
                      type="button"
                      onClick={() => setLineDown(false)}
                      className={`flex-1 sm:flex-initial min-h-[40px] sm:min-h-[32px] px-3.5 rounded-[6px] text-xs font-medium transition-colors cursor-pointer ${
                        !lineDown
                          ? isDark
                            ? 'bg-white text-[#050508]'
                            : 'bg-[#0f1117] text-white'
                          : isDark
                            ? 'text-zinc-400 hover:text-white'
                            : 'text-zinc-600 hover:text-black'
                      }`}
                    >
                      {t.netOnBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => setLineDown(true)}
                      className={`flex-1 sm:flex-initial min-h-[40px] sm:min-h-[32px] px-3.5 rounded-[6px] text-xs font-medium transition-colors cursor-pointer ${
                        lineDown
                          ? 'bg-amber-300 text-[#050508]'
                          : isDark
                            ? 'text-zinc-400 hover:text-white'
                            : 'text-zinc-600 hover:text-black'
                      }`}
                    >
                      {t.netOffBtn}
                    </button>
                  </div>
                </div>
              </div>

              <blockquote className="mt-12 max-w-xl mx-auto text-center">
                <p className={`text-sm sm:text-base leading-relaxed ${isDark ? 'text-zinc-200' : 'text-zinc-700'}`}>
                  {t.quote}
                </p>
                <footer className={`mt-3 text-[11px] ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>
                  The Zeroes · Colombo, Sri Lanka
                </footer>
              </blockquote>
            </div>
          </section>

          {/* Role Switcher */}
          <section id="how-it-works" className="py-16 sm:py-24 border-t" style={{ borderColor: 'var(--tz-border-soft)' }}>
            <div className="max-w-5xl mx-auto px-4 sm:px-6">
              <div className="text-center max-w-2xl mx-auto mb-8">
                <h2 className={`text-3xl sm:text-4xl font-semibold tracking-tight ${isDark ? 'text-white' : 'text-[#0f1117]'}`}>
                  {t.everyoneTitle}
                </h2>
                <div
                  className={`mt-5 inline-flex rounded-full border p-1 ${
                    isDark ? 'bg-[#0b0d14] border-white/15' : 'bg-white border-black/12'
                  }`}
                  role="group"
                  aria-label="Audience mode"
                >
                  <button
                    type="button"
                    onClick={() => setActiveRole((r) => (r === 'guest' ? 'kitchen' : r))}
                    className={`min-h-[36px] px-4 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                      activeRole !== 'guest'
                        ? isDark
                          ? 'bg-white text-[#050508]'
                          : 'bg-[#0f1117] text-white'
                        : isDark
                          ? 'text-zinc-400 hover:text-white'
                          : 'text-zinc-600 hover:text-black'
                    }`}
                  >
                    {t.crewMode}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveRole('guest')}
                    className={`min-h-[36px] px-4 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                      activeRole === 'guest'
                        ? isDark
                          ? 'bg-white text-[#050508]'
                          : 'bg-[#0f1117] text-white'
                        : isDark
                          ? 'text-zinc-400 hover:text-white'
                          : 'text-zinc-600 hover:text-black'
                    }`}
                  >
                    {t.guestMode}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2 mb-6">
                {[
                  { id: 'guest' as const, label: 'Guests' },
                  { id: 'kitchen' as const, label: 'Floor & Kitchen' },
                  { id: 'cashier' as const, label: 'Cashier' },
                  { id: 'owner' as const, label: 'Owner' },
                ].map((tabItem) => {
                  const active = activeRole === tabItem.id;
                  return (
                    <button
                      key={tabItem.id}
                      type="button"
                      onClick={() => setActiveRole(tabItem.id)}
                      className={`min-h-[40px] sm:min-h-[34px] px-3.5 rounded-[8px] border text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? isDark
                            ? 'bg-white/[0.08] border-indigo-400/50 text-white'
                            : 'bg-indigo-50 border-indigo-300 text-indigo-700'
                          : isDark
                            ? 'bg-[#0b0d14] border-white/[0.08] text-zinc-400 hover:text-white'
                            : 'bg-white border-black/10 text-zinc-600 hover:text-black'
                      }`}
                    >
                      {tabItem.label}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                {ROLE_DATA[activeRole].map((item) => (
                  <GlowGlareCard
                    key={item.title}
                    isDark={isDark}
                    innerClassName={
                      isDark
                        ? 'bg-gradient-to-b from-[#121624]/80 to-[#0b0d14]'
                        : 'bg-white'
                    }
                    onClick={() =>
                      setDetailSheet({
                        eyebrow: item.footer,
                        title: item.title,
                        body: item.detail,
                        meta: `Tag: ${item.tag}`,
                      })
                    }
                  >
                    <div className="p-5 flex flex-col justify-between min-h-[164px]">
                      <div>
                        <div className="flex items-center justify-between gap-3">
                          <h3 className={`text-sm font-semibold ${isDark ? 'text-white' : 'text-[#0f1117]'}`}>
                            {item.title}
                          </h3>
                          <span className={`text-[10px] font-mono ${isDark ? 'text-indigo-300' : 'text-indigo-600'}`}>
                            {item.tag}
                          </span>
                        </div>
                        <p className={`mt-2.5 text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                          {item.body}
                        </p>
                      </div>
                      <div
                        className={`mt-5 pt-3 border-t flex items-center justify-between text-[10px] tracking-wider uppercase ${
                          isDark ? 'border-white/[0.07] text-zinc-300' : 'border-black/[0.07] text-zinc-600'
                        }`}
                      >
                        <span className={`inline-flex items-center gap-1 ${isDark ? 'text-indigo-300 group-hover:text-indigo-200' : 'text-indigo-600 group-hover:text-indigo-700'}`}>
                          <span>Details</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </span>
                        <span className={`font-semibold ${isDark ? 'text-indigo-300' : 'text-indigo-600'}`}>
                          {item.footer}
                        </span>
                      </div>
                    </div>
                  </GlowGlareCard>
                ))}
              </div>
            </div>
          </section>

          {/* 3-Step Setup */}
          <section className="py-14 sm:py-20 border-t" style={{ borderColor: 'var(--tz-border-soft)' }}>
            <div className="max-w-5xl mx-auto px-4 sm:px-6">
              <h2 className={`text-2xl sm:text-3xl font-semibold text-center mb-8 ${isDark ? 'text-white' : 'text-[#0f1117]'}`}>
                {t.stepsTitle}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                {(['tables', 'printer', 'close'] as const).map((key, idx) => {
                  const s = STEP_DETAILS[key];
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setDetailSheet(s)}
                      className={`text-left rounded-[14px] border p-5 transition-colors group cursor-pointer ${
                        isDark
                          ? 'bg-[#0b0d14] hover:bg-[#121624]/65 border-white/[0.08]'
                          : 'bg-white hover:bg-[#ededf6]/60 border-black/10'
                      }`}
                    >
                      <p className={`text-[11px] uppercase tracking-wider ${isDark ? 'text-indigo-300' : 'text-indigo-600'}`}>
                        0{idx + 1} · {key === 'tables' ? 'Table Codes' : key === 'printer' ? 'Slip Printer' : 'Close Shift'}
                      </p>
                      <p className={`text-base font-medium mt-2 ${isDark ? 'text-white' : 'text-[#0f1117]'}`}>
                        {s.title}
                      </p>
                      <span className={`inline-flex items-center gap-1 text-[11px] mt-3 ${isDark ? 'text-zinc-400 group-hover:text-indigo-200' : 'text-zinc-500 group-hover:text-indigo-600'}`}>
                        <span>More details</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Dual Closer Panels */}
          <section id="access" className="py-16 sm:py-24 border-t" style={{ borderColor: 'var(--tz-border-soft)' }}>
            <div className="max-w-5xl mx-auto px-4 sm:px-6">
              <div className="text-center max-w-2xl mx-auto mb-10">
                <h2 className={`text-3xl sm:text-4xl font-semibold tracking-tight ${isDark ? 'text-white' : 'text-[#0f1117]'}`}>
                  {t.readyTitle}
                </h2>
                <p className={`mt-2 text-sm ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                  {t.readySub}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <GlowGlareCard
                  isDark={isDark}
                  innerClassName={
                    isDark
                      ? 'bg-gradient-to-b from-indigo-950/55 via-[#0b0d14] to-[#050508]'
                      : 'bg-gradient-to-b from-indigo-50/70 via-white to-white'
                  }
                >
                  <div className="p-6 sm:p-8 flex flex-col justify-between min-h-[250px]">
                    <div className="text-center">
                      <p className={`text-xl font-semibold ${isDark ? 'text-white' : 'text-[#0f1117]'}`}>
                        Hub &amp; Station Builds
                      </p>
                      <p className={`text-xs mt-1 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                        Equal LAN spoolers for counter, desk, and KDS
                      </p>
                      <button
                        type="button"
                        onClick={() => setBuildsOpen(true)}
                        style={{ backgroundColor: 'var(--tz-accent)' }}
                        className="mt-3 min-h-[38px] inline-flex items-center px-3.5 py-1.5 rounded-[8px] hover:opacity-90 text-white text-xs font-medium transition-opacity cursor-pointer"
                      >
                        Compare Builds
                      </button>
                    </div>
                    <div className="mt-6 flex flex-wrap justify-center gap-2">
                      {[
                        { label: 'Windows Hub', icon: Laptop, cls: '' },
                        { label: 'macOS Hub', icon: Laptop, cls: '' },
                        { label: 'Android KDS', icon: Smartphone, cls: 'text-emerald-500' },
                      ].map((b) => {
                        const BIcon = b.icon;
                        return (
                          <a
                            key={b.label}
                            href={RELEASES_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`min-h-[38px] px-3 rounded-[8px] border text-[11px] inline-flex items-center gap-1.5 transition-colors ${
                              isDark
                                ? 'bg-[#050508]/90 hover:bg-[#121624] border-white/10 text-zinc-200'
                                : 'bg-[#f5f5fa] hover:bg-[#e8e8f3] border-black/10 text-zinc-800'
                            }`}
                          >
                            <BIcon className={`w-3.5 h-3.5 ${b.cls}`} />
                            {b.label}
                          </a>
                        );
                      })}
                      <button
                        type="button"
                        onClick={onInstallPwa}
                        className={`min-h-[38px] px-3 rounded-[8px] border text-[11px] inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                          isDark
                            ? 'bg-[#050508]/90 hover:bg-[#121624] border-white/10 text-zinc-200'
                            : 'bg-[#f5f5fa] hover:bg-[#e8e8f3] border-black/10 text-zinc-800'
                        }`}
                      >
                        <Download className="w-3.5 h-3.5" />
                        {pwaPrompt ? 'Install PWA' : 'Web App'}
                      </button>
                    </div>
                    {pwaInstalledMsg && (
                      <p className={`mt-2.5 text-center text-[11px] ${isDark ? 'text-indigo-300' : 'text-indigo-600'}`}>
                        {pwaInstalledMsg}
                      </p>
                    )}
                  </div>
                </GlowGlareCard>

                <GlowGlareCard
                  isDark={isDark}
                  innerClassName={
                    isDark
                      ? 'bg-gradient-to-b from-[#121624] via-[#0b0d14] to-[#050508]'
                      : 'bg-gradient-to-b from-[#f1f1fa] via-white to-white'
                  }
                >
                  <div className="p-6 sm:p-8 flex flex-col justify-between min-h-[250px]">
                    <div className="text-center">
                      <p className={`text-xl font-semibold ${isDark ? 'text-white' : 'text-[#0f1117]'}`}>
                        Owner Console
                      </p>
                      <p className={`text-xs mt-1 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                        PINs · Live tables · Settlement ledger
                      </p>
                    </div>
                    <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                      <button
                        type="button"
                        onClick={handleCopyTag}
                        style={{ backgroundColor: 'var(--tz-accent)' }}
                        className="min-h-[40px] px-4 rounded-[8px] hover:opacity-90 text-white text-xs font-medium transition-opacity cursor-pointer"
                      >
                        Copy Release Tag
                      </button>
                      <button
                        type="button"
                        onClick={() => setRequestOpen(true)}
                        className={`min-h-[40px] px-4 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer ${
                          isDark
                            ? 'bg-white text-[#050508] hover:bg-zinc-200'
                            : 'bg-[#0f1117] text-white hover:bg-[#272b38]'
                        }`}
                      >
                        {t.requestShop}
                      </button>
                    </div>
                    <p className={`mt-3 text-center text-[11px] h-4 ${isDark ? 'text-indigo-300' : 'text-indigo-600'}`} role="status" aria-live="polite">
                      {copyStatus}
                    </p>
                  </div>
                </GlowGlareCard>
              </div>
            </div>
          </section>
        </main>

        {/* Footer with Language Switch (EN / සිංහල) & Theme Switch (Dark / Light) */}
        <footer className="relative border-t pt-12 pb-6 overflow-hidden" style={{ borderColor: 'var(--tz-border-soft)' }}>
          <div className="max-w-5xl mx-auto px-4 sm:px-6 relative z-10">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-6">
              <div className={`space-y-2.5 text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                <div className="flex flex-wrap gap-x-5 gap-y-2">
                  <button type="button" onClick={() => onNavigate('/privacy')} className={`cursor-pointer ${isDark ? 'hover:text-white' : 'hover:text-black'}`}>Privacy</button>
                  <button type="button" onClick={() => onNavigate('/terms')} className={`cursor-pointer ${isDark ? 'hover:text-white' : 'hover:text-black'}`}>Terms</button>
                  <button type="button" onClick={() => onNavigate('/cookies')} className={`cursor-pointer ${isDark ? 'hover:text-white' : 'hover:text-black'}`}>Cookies</button>
                  <button type="button" onClick={() => onNavigate('/refunds')} className={`cursor-pointer ${isDark ? 'hover:text-white' : 'hover:text-black'}`}>Refunds</button>
                  <button type="button" onClick={() => onNavigate('/data-request')} className={`cursor-pointer ${isDark ? 'hover:text-white' : 'hover:text-black'}`}>Data Request</button>
                  <button type="button" onClick={() => setRequestOpen(true)} className={`cursor-pointer ${isDark ? 'hover:text-white' : 'hover:text-black'}`}>Request Shop</button>
                </div>
                <p className={isDark ? 'text-zinc-500' : 'text-zinc-500'}>
                  {business?.businessName || 'The Zeroes'} · {business?.businessAddress || 'Colombo, Sri Lanka'}
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
                {/* Language Switch */}
                <div
                  role="group"
                  aria-label="Language"
                  className={`inline-flex rounded-[8px] border p-0.5 ${
                    isDark ? 'bg-[#0b0d14] border-white/12' : 'bg-white border-black/12'
                  }`}
                >
                  {(['en', 'si'] as const).map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => toggleLang(code)}
                      className={`h-8 px-2.5 rounded-[6px] text-[11px] font-semibold transition-colors cursor-pointer ${
                        lang === code
                          ? isDark
                            ? 'bg-white text-[#050508]'
                            : 'bg-[#0f1117] text-white'
                          : isDark
                            ? 'text-zinc-400 hover:text-white'
                            : 'text-zinc-600 hover:text-black'
                      }`}
                    >
                      {code === 'en' ? 'EN' : 'සිංහල'}
                    </button>
                  ))}
                </div>

                {/* Theme Switch */}
                <div
                  role="group"
                  aria-label="Theme"
                  className={`inline-flex rounded-[8px] border p-0.5 ${
                    isDark ? 'bg-[#0b0d14] border-white/12' : 'bg-white border-black/12'
                  }`}
                >
                  <button
                    type="button"
                    aria-label="Dark mode"
                    onClick={() => toggleTheme('dark')}
                    className={`h-8 px-2.5 rounded-[6px] text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                      isDark ? 'bg-white text-[#050508]' : 'text-zinc-600 hover:text-black'
                    }`}
                  >
                    <Moon className="w-3.5 h-3.5" />
                    <span>Dark</span>
                  </button>
                  <button
                    type="button"
                    aria-label="Light mode"
                    onClick={() => toggleTheme('light')}
                    className={`h-8 px-2.5 rounded-[6px] text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                      !isDark ? 'bg-[#0f1117] text-white' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <Sun className="w-3.5 h-3.5" />
                    <span>Light</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="pointer-events-none select-none text-center mt-2 -mb-5 sm:-mb-9 overflow-hidden">
            <span
              style={{ color: 'var(--tz-wordmark)' }}
              className="block text-[13vw] sm:text-[12vw] font-extrabold tracking-tight leading-none whitespace-nowrap"
            >
              THE ZEROES
            </span>
          </div>
        </footer>

        {/* Details Drawer */}
        <IosSheet
          open={detailSheet !== null}
          onClose={() => setDetailSheet(null)}
          ariaLabel={detailSheet?.title ?? 'Details'}
          dark={isDark}
          maxWidthClass="sm:max-w-md"
        >
          <div className={`px-5 pt-4 pb-3 border-b flex items-start justify-between gap-3 shrink-0 ${isDark ? 'border-white/[0.08]' : 'border-black/[0.08]'}`}>
            <div>
              <p className={`text-[10px] font-mono uppercase tracking-[0.14em] ${isDark ? 'text-indigo-300' : 'text-indigo-600'}`}>
                {detailSheet?.eyebrow}
              </p>
              <h3 className={`text-lg font-semibold mt-0.5 ${isDark ? 'text-white' : 'text-[#0f1117]'}`}>
                {detailSheet?.title}
              </h3>
            </div>
            <button
              type="button"
              aria-label="Close details"
              onClick={() => setDetailSheet(null)}
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                isDark
                  ? 'bg-white/[0.08] hover:bg-white/[0.14] text-zinc-300 hover:text-white'
                  : 'bg-black/[0.06] hover:bg-black/[0.12] text-zinc-600 hover:text-black'
              }`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className={`p-5 space-y-3 text-sm leading-relaxed safe-bottom ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
            <p>{detailSheet?.body}</p>
            <p className={`text-[11px] font-mono ${isDark ? 'text-indigo-300' : 'text-indigo-600'}`}>{detailSheet?.meta}</p>
          </div>
        </IosSheet>

        {/* Release Manifest Drawer */}
        <IosSheet
          open={buildsOpen}
          onClose={() => setBuildsOpen(false)}
          ariaLabel="Hub and Station Builds"
          dark={isDark}
          maxWidthClass="sm:max-w-md"
        >
          <div className={`px-5 pt-4 pb-3 border-b flex items-start justify-between gap-3 shrink-0 ${isDark ? 'border-white/[0.08]' : 'border-black/[0.08]'}`}>
            <div>
              <p className={`text-[10px] font-mono uppercase tracking-[0.14em] ${isDark ? 'text-indigo-300' : 'text-indigo-600'}`}>
                Release Manifest · v1.23.2
              </p>
              <h3 className={`text-lg font-semibold mt-0.5 ${isDark ? 'text-white' : 'text-[#0f1117]'}`}>
                Hub &amp; Station Builds
              </h3>
            </div>
            <button
              type="button"
              aria-label="Close builds drawer"
              onClick={() => setBuildsOpen(false)}
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                isDark
                  ? 'bg-white/[0.08] hover:bg-white/[0.14] text-zinc-300 hover:text-white'
                  : 'bg-black/[0.06] hover:bg-black/[0.12] text-zinc-600 hover:text-black'
              }`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="p-5 space-y-3 safe-bottom">
            {[
              { name: 'Windows Hub (.exe)', note: 'Counter spooler for ESC/POS LAN printers and shift close.' },
              { name: 'macOS Hub (.dmg)', note: 'Equal LAN spooler & floor console for Mac stations.' },
              { name: 'Android KDS (.apk)', note: 'Station screen & handheld PIN runner over local Wi-Fi.' },
            ].map((b) => (
              <a
                key={b.name}
                href={RELEASES_URL}
                target="_blank"
                rel="noopener noreferrer"
                className={`block rounded-xl border p-3.5 transition-colors ${
                  isDark
                    ? 'bg-[#050508] border-white/10 hover:border-indigo-400/50'
                    : 'bg-[#f5f5fa] border-black/10 hover:border-indigo-400'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-sm font-semibold ${isDark ? 'text-white' : 'text-[#0f1117]'}`}>
                    {b.name}
                  </span>
                  <span className={`text-[10px] font-mono ${isDark ? 'text-indigo-300' : 'text-indigo-600'}`}>
                    v1.23.2
                  </span>
                </div>
                <p className={`text-xs mt-1 ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>{b.note}</p>
              </a>
            ))}
          </div>
        </IosSheet>

        {/* Request a Shop Drawer */}
        <ShopRequestSheet
          open={requestOpen}
          isDark={isDark}
          lang={lang}
          onClose={() => setRequestOpen(false)}
        />
      </div>
    </MotionConfig>
  );
}
