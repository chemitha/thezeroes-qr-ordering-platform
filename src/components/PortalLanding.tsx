import { useEffect, useState } from 'react';
import {
  ArrowRight,
  BedDouble,
  Bell,
  ChefHat,
  Download,
  Laptop,
  LayoutDashboard,
  QrCode,
  ShieldCheck,
  Smartphone,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react';
import {
  formatServiceModeLabel,
  normalizeLocationType,
  normalizeServiceMode,
  resolveEffectiveServiceMode,
} from '../shared/orderLogic';
import type { AuthSession, PlatformConfig, ServiceLocationType, ServiceMode } from '../shared/types';
import { apiRequest } from '../utils/api';
import { CustomDropdown } from './ui/CustomDropdown';
import { CountBubble } from './ui/CountBubble';
import { UniversalProfileMenu } from './ui/UniversalProfileMenu';
import { ProductionLanding } from './marketing/ProductionLanding';

interface PublicRestaurantSummary {
  slug: string;
  name: string;
  nameSi: string;
  tagline: string;
  openingHours: string;
  logoColor: string;
  logoInitials: string;
  isOpen: boolean;
  provisionedServiceMode?: ServiceMode;
  activeServiceMode?: ServiceMode;
  tables: Array<{
    number: string;
    label: string;
    seats: number;
    qrCodeToken: string;
    locationType?: ServiceLocationType;
  }>;
}

interface PortalLandingProps {
  session: AuthSession | null;
  demoMode?: boolean;
  business?: Omit<PlatformConfig, 'demoMode' | 'demoEndedAt'>;
  onNavigate: (path: string) => void;
  onLogout: () => void;
  onQuickDemoLogin: (email: string, password: string, targetPath: string) => Promise<void>;
}

export function PortalLanding({
  session,
  demoMode = true,
  business,
  onNavigate,
  onLogout,
  onQuickDemoLogin,
}: PortalLandingProps) {
  const [restaurants, setRestaurants] = useState<PublicRestaurantSummary[]>([]);
  const [selectedSlug, setSelectedSlug] = useState('ceylon-roast');
  const [locationTab, setLocationTab] = useState<ServiceLocationType>('table');
  const [selectedTable, setSelectedTable] = useState('T04');
  const [loading, setLoading] = useState(true);
  const [busyRole, setBusyRole] = useState<string | null>(null);
  const [pwaPrompt, setPwaPrompt] = useState<{ prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> } | null>(null);
  const [pwaInstalledMsg, setPwaInstalledMsg] = useState<string | null>(null);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setPwaPrompt(
        e as unknown as { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> },
      );
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  useEffect(() => {
    let active = true;
    apiRequest<{ restaurants: PublicRestaurantSummary[] }>('/api/public/restaurants')
      .then((res) => {
        if (!active) return;
        setRestaurants(res.restaurants);
        if (res.restaurants.length > 0) {
          const first = res.restaurants[0];
          setSelectedSlug(first.slug);
          const t4 = first.tables.find((t) => t.number === 'T04') ?? first.tables[0];
          if (t4) {
            setSelectedTable(t4.number);
            setLocationTab(normalizeLocationType(t4.locationType, t4.number));
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const currentCafe =
    restaurants.find((r) => r.slug === selectedSlug) ?? restaurants[0] ?? null;

  const currentMode = currentCafe
    ? resolveEffectiveServiceMode(
        currentCafe.provisionedServiceMode,
        currentCafe.activeServiceMode,
      )
    : 'tables_rooms';

  const allLocations = currentCafe?.tables ?? [];
  const diningTables = allLocations.filter(
    (t) => normalizeLocationType(t.locationType, t.number) === 'table',
  );
  const hotelRooms = allLocations.filter(
    (t) => normalizeLocationType(t.locationType, t.number) === 'room',
  );
  const resolvedLocationTab: ServiceLocationType =
    currentMode === 'rooms'
      ? 'room'
      : currentMode === 'tables'
        ? 'table'
        : locationTab;
  const visibleLocations =
    resolvedLocationTab === 'room' ? hotelRooms : diningTables;
  const activeLocationObj =
    allLocations.find((t) => t.number === selectedTable) ??
    visibleLocations[0] ??
    allLocations[0] ??
    null;
  const selectedLocationUid = activeLocationObj?.qrCodeToken ?? '';

  const handleSelectCafe = (slug: string) => {
    setSelectedSlug(slug);
    const cafe = restaurants.find((r) => r.slug === slug);
    if (cafe && cafe.tables.length > 0) {
      const cafeMode = resolveEffectiveServiceMode(
        cafe.provisionedServiceMode,
        cafe.activeServiceMode,
      );
      const preferredTab: ServiceLocationType =
        cafeMode === 'rooms' ? 'room' : cafeMode === 'tables' ? 'table' : locationTab;
      const matchingTab = cafe.tables.filter(
        (t) => normalizeLocationType(t.locationType, t.number) === preferredTab,
      );
      const nextChoice = matchingTab[0] ?? cafe.tables[0];
      setSelectedTable(nextChoice.number);
      setLocationTab(normalizeLocationType(nextChoice.locationType, nextChoice.number));
    }
  };

  const handleSelectLocationTab = (nextTab: ServiceLocationType) => {
    setLocationTab(nextTab);
    const list = nextTab === 'room' ? hotelRooms : diningTables;
    if (list.length > 0) {
      setSelectedTable(list[0].number);
    }
  };

  const handleLaunchRole = async (
    roleKey: string,
    email: string,
    password: string,
    targetPath: string,
  ) => {
    setBusyRole(roleKey);
    try {
      await onQuickDemoLogin(email, password, targetPath);
    } finally {
      setBusyRole(null);
    }
  };

  const primaryStaffPath =
    session?.user.role === 'super_admin'
      ? '/superadmin'
      : session?.user.role === 'kitchen'
        ? '/kitchen'
        : session?.user.role === 'waiter'
          ? '/waiter'
          : '/admin';

  const handleInstallPwa = async () => {
    if (pwaPrompt) {
      await pwaPrompt.prompt();
      const res = await pwaPrompt.userChoice;
      if (res.outcome === 'accepted') {
        setPwaInstalledMsg('App installed! You can launch TheZeroes from your home screen or desktop.');
        setPwaPrompt(null);
      }
    } else {
      setPwaInstalledMsg('Tip: In Chrome/Edge click the Install icon in the address bar, or in Safari tap Share → Add to Home Screen.');
    }
  };

  if (!demoMode) {
    return (
      <ProductionLanding
        session={session}
        business={business}
        pwaPrompt={pwaPrompt}
        pwaInstalledMsg={pwaInstalledMsg}
        onInstallPwa={handleInstallPwa}
        onNavigate={onNavigate}
        onLogout={onLogout}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F2F2F7] text-black flex flex-col">
      {/* Liquid Glass Top Bar */}
      <header className="ios-glass ios-chrome safe-top border-b-[0.5px] border-[#C6C6C8]/80 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-5 sm:px-6 h-14 flex items-center justify-between gap-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="text-[17px] font-bold tracking-[-0.02em] text-black whitespace-nowrap shrink-0"
          >
            THE <span className="text-[#007AFF]">ZEROES</span>
          </a>

          <nav className="hidden md:flex items-center gap-1 p-1 rounded-full bg-[#767680]/10 text-[13px] font-semibold text-[#3C3C43]">
            <button
              type="button"
              disabled={demoMode && !selectedLocationUid}
              onClick={() =>
                demoMode
                  ? selectedLocationUid && onNavigate(`/menu/${selectedSlug}/${selectedLocationUid}`)
                  : onNavigate('/scan')
              }
              className="px-3.5 h-8 rounded-full hover:bg-white hover:text-black keep-white-hover transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {demoMode ? 'Guest Menu' : 'Scan QR'}
            </button>
            <button
              type="button"
              onClick={() =>
                session?.user.role === 'kitchen' || session?.user.role === 'restaurant_owner'
                  ? onNavigate('/kitchen')
                  : demoMode
                    ? handleLaunchRole('nav-kitchen', 'kitchen@ceylonroast.lk', 'demo-kitchen', '/kitchen')
                    : onNavigate('/kitchen')
              }
              className="px-3.5 h-8 rounded-full hover:bg-white hover:text-black keep-white-hover transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              Kitchen
            </button>
            <button
              type="button"
              onClick={() =>
                session?.user.role === 'waiter' || session?.user.role === 'restaurant_owner'
                  ? onNavigate('/waiter')
                  : demoMode
                    ? handleLaunchRole('nav-waiter', 'waiter@ceylonroast.lk', 'demo-waiter', '/waiter')
                    : onNavigate('/waiter')
              }
              className="px-3.5 h-8 rounded-full hover:bg-white hover:text-black keep-white-hover transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              Waiter
            </button>
            <button
              type="button"
              onClick={() =>
                session?.user.role === 'cashier' || session?.user.role === 'restaurant_owner'
                  ? onNavigate('/cashier')
                  : demoMode
                    ? handleLaunchRole('nav-cashier', 'cashier@ceylonroast.lk', 'demo-cashier', '/cashier')
                    : onNavigate('/cashier')
              }
              className="px-3.5 h-8 rounded-full hover:bg-white hover:text-black keep-white-hover transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              Cashier
            </button>
            <button
              type="button"
              onClick={() =>
                session?.user.role === 'restaurant_owner'
                  ? onNavigate('/admin')
                  : demoMode
                    ? handleLaunchRole('nav-admin', 'owner@ceylonroast.lk', 'demo-owner', '/admin')
                    : onNavigate('/admin')
              }
              className="px-3.5 h-8 rounded-full hover:bg-white hover:text-black keep-white-hover transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              Admin
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/superadmin')}
              className="px-3.5 h-8 rounded-full hover:bg-white hover:text-black keep-white-hover transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              Super Admin
            </button>
          </nav>

          <div className="shrink-0">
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
                className="h-9 px-4 text-[13px] font-semibold text-white bg-[#007AFF] rounded-full hover:bg-[#0066D6] transition-colors whitespace-nowrap shrink-0 cursor-pointer ios-press ios-tactile-btn"
              >
                Staff Login
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Band (Dark Mode Surface with Muted Borders & High-Contrast Hierarchy) */}
        <section className="bg-[#0B0B0F] text-white">
          <div className="max-w-7xl mx-auto px-5 sm:px-6 py-12 lg:py-16 grid lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-center min-w-0">
              <div className="inline-flex items-center gap-2 self-start px-3 py-1 rounded-full bg-[#0A84FF]/15 text-[#64B5FF] text-[12px] font-semibold mb-4">
                <span className="w-1.5 h-1.5 rounded-full bg-[#30D158]" />
                Waiter-Verified QR · Zero Commission · Hotel &amp; Café SaaS
              </div>
              <h1 className="text-[36px] sm:text-[52px] font-bold tracking-[-0.03em] text-white leading-[1.08] [text-wrap:balance] mb-5">
                QR Table &amp; Room Ordering with Live Kitchen Control
              </h1>
              <p className="text-[16px] sm:text-[18px] text-[#EBEBF5]/70 leading-[1.5] max-w-2xl mb-8">
                Guests scan a dining table or hotel room QR code, ask the waiter to unlock their table with a one-time code, and send orders straight to the kitchen display.
              </p>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={!selectedLocationUid}
                  onClick={() =>
                    selectedLocationUid && onNavigate(`/menu/${selectedSlug}/${selectedLocationUid}`)
                  }
                  className="h-12 px-6 bg-[#007AFF] hover:bg-[#0A84FF] disabled:opacity-50 text-white text-[15px] font-semibold rounded-full inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer ios-press ios-tactile-btn"
                >
                  <Smartphone className="w-4 h-4" />
                  Open Guest {resolvedLocationTab === 'room' ? 'Room' : 'Table'} Menu
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/login')}
                  className="h-12 px-6 bg-[#1C1C1E] hover:bg-[#2C2C2E] text-white border border-white/10 text-[15px] font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ios-press"
                >
                  Sign In to Staff Console
                </button>
              </div>
            </div>

            {/* Interactive Table & Room QR Simulator Card (Demo Mode Only) */}
            {demoMode ? (
            <div className="lg:col-span-5 bg-[#1C1C1E] border border-white/10 rounded-[24px] p-5 sm:p-6 flex flex-col justify-between min-w-0">
              <div>
                <div className="flex items-center justify-between gap-4 mb-4">
                  <h2 className="text-base font-semibold text-white">
                    Simulate Guest QR Scan
                  </h2>
                  <QrCode className="w-5 h-5 text-blue-400 shrink-0" />
                </div>

                {loading ? (
                  <div className="space-y-3 py-6">
                    <div className="h-10 bg-slate-800 rounded-lg animate-pulse" />
                    <div className="h-20 bg-slate-800 rounded-lg animate-pulse" />
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div>
                      <label
                        htmlFor="portal-cafe-select"
                        className="block text-xs font-medium text-slate-400 mb-1.5"
                      >
                        Select Hotel / Restaurant
                      </label>
                      <CustomDropdown
                        id="portal-cafe-select"
                        ariaLabel="Select Hotel or Restaurant"
                        dark
                        value={selectedSlug}
                        onChange={handleSelectCafe}
                        className="w-full !h-11 !px-3 !rounded-lg !bg-slate-950 !border-slate-700 !text-white"
                        options={restaurants.map((r) => {
                          const rMode = normalizeServiceMode(r.activeServiceMode);
                          return {
                            value: r.slug,
                            label: `${r.name} · ${formatServiceModeLabel(rMode)} (${r.isOpen ? 'Open' : 'Closed'})`,
                          };
                        })}
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="text-xs font-medium text-slate-400">
                          {currentMode === 'tables'
                            ? 'Choose Dining Table'
                            : currentMode === 'rooms'
                              ? 'Choose Hotel Room'
                              : 'Choose Table or Hotel Room'}
                        </span>
                        {currentMode === 'tables_rooms' ? (
                          <div
                            role="group"
                            aria-label="Service location type"
                            className="inline-flex items-center p-0.5 bg-slate-950 border border-slate-800 rounded-lg"
                          >
                            <button
                              type="button"
                              onClick={() => handleSelectLocationTab('table')}
                              className={`px-2.5 py-1 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                                resolvedLocationTab === 'table'
                                  ? 'bg-blue-600 text-white'
                                  : 'text-slate-400 hover:text-white'
                              }`}
                            >
                              <UtensilsCrossed className="w-3 h-3" />
                              <span>Tables</span>
                              <CountBubble count={diningTables.length} tone={resolvedLocationTab === 'table' ? 'inverted' : 'neutral'} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSelectLocationTab('room')}
                              className={`px-2.5 py-1 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                                resolvedLocationTab === 'room'
                                  ? 'bg-blue-600 text-white'
                                  : 'text-slate-400 hover:text-white'
                              }`}
                            >
                              <BedDouble className="w-3 h-3" />
                              <span>Rooms</span>
                              <CountBubble count={hotelRooms.length} tone={resolvedLocationTab === 'room' ? 'inverted' : 'neutral'} />
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] font-semibold text-blue-400">
                            {formatServiceModeLabel(currentMode)}
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        {visibleLocations.slice(0, 6).map((t) => {
                          const active = t.number === selectedTable;
                          return (
                            <button
                              key={t.number}
                              type="button"
                              onClick={() => setSelectedTable(t.number)}
                              className={`h-11 px-2.5 rounded-lg text-sm font-medium border transition-colors cursor-pointer tabular-nums truncate ${
                                active
                                  ? 'bg-blue-600 border-blue-500 text-white'
                                  : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600'
                              }`}
                              title={t.label}
                            >
                              {t.number}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-6 pt-5 border-t border-slate-800 flex items-center justify-between gap-4">
                <div className="text-xs text-slate-400 truncate">
                  <span className="font-mono text-slate-300">
                    {selectedLocationUid
                      ? `/menu/${selectedSlug}/${selectedLocationUid}`
                      : 'Select an active location'}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={!selectedLocationUid}
                  onClick={() =>
                    selectedLocationUid && onNavigate(`/menu/${selectedSlug}/${selectedLocationUid}`)
                  }
                  className="px-4 py-2 bg-white text-slate-950 hover:bg-slate-100 disabled:opacity-50 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Scan &amp; Order
                </button>
              </div>
            </div>
            ) : (
            <div className="lg:col-span-5 bg-[#1C1C1E] border border-white/10 rounded-[24px] p-6 flex flex-col justify-between min-w-0">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <h2 className="text-base font-semibold text-white">
                    Live Production Platform
                  </h2>
                  <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Guests scan the physical QR code at their table or hotel room to order. Staff and property admins sign in with verified credentials or Google Sign-In.
                </p>
              </div>
              <div className="mt-6 pt-5 border-t border-slate-800 flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs text-slate-400">Guest QR &amp; Staff Portal</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onNavigate('/scan')}
                    className="px-3.5 py-2 bg-white/12 text-white hover:bg-white/20 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Scan Table QR
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('/login')}
                    className="px-4 py-2 bg-white text-slate-950 hover:bg-slate-100 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Sign In
                  </button>
                </div>
              </div>
            </div>
            )}
          </div>
        </section>

        {/* Role Workspaces Grid */}
        <section className="max-w-7xl mx-auto px-5 sm:px-6 py-12">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div>
              <h2 className="text-[28px] font-bold text-black tracking-[-0.025em] leading-[1.15]">
                Live Operational Workspaces
              </h2>
              <p className="text-[15px] text-[#3C3C43]/75 mt-1">
                Every role shares real-time WebSocket state across dining tables and guest rooms.
              </p>
            </div>
            <p className="text-xs text-[#3C3C43]/60">
              All staff workspaces use scrypt-hashed login &amp; role verification
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-5">
            {/* Kitchen Display */}
            <div className="bg-white rounded-[22px] ios-shadow-card p-6 flex flex-col justify-between">
              <div>
                <div className="w-11 h-11 rounded-[14px] bg-black text-white flex items-center justify-center mb-4">
                  <ChefHat className="w-5 h-5" />
                </div>
                <h3 className="text-[17px] font-bold tracking-[-0.01em] text-black">Kitchen Display</h3>
                <p className="text-[14px] text-[#3C3C43]/75 mt-1.5 leading-[1.45]">
                  Full-screen tablet queue distinguishing Table dine-in vs Room service tickets with one-tap status updates.
                </p>
              </div>
              <button
                type="button"
                disabled={busyRole !== null}
                onClick={() =>
                  demoMode
                    ? handleLaunchRole('card-kitchen', 'kitchen@ceylonroast.lk', 'demo-kitchen', '/kitchen')
                    : onNavigate('/kitchen')
                }
                className="mt-6 w-full h-11 px-4 rounded-full bg-black hover:bg-black/85 text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 ios-press"
              >
                {busyRole === 'card-kitchen' ? 'Opening...' : demoMode ? 'Launch Kitchen Tablet' : 'Sign In to Kitchen'}
              </button>
            </div>

            {/* Waiter Screen */}
            <div className="bg-white rounded-[22px] ios-shadow-card p-6 flex flex-col justify-between">
              <div>
                <div className="w-11 h-11 rounded-[14px] bg-[#007AFF] text-white flex items-center justify-center mb-4">
                  <Bell className="w-5 h-5" />
                </div>
                <h3 className="text-[17px] font-bold tracking-[-0.01em] text-black">Waiter &amp; Room Runner</h3>
                <p className="text-[14px] text-[#3C3C43]/75 mt-1.5 leading-[1.45]">
                  Verify table guests with one-time codes, handle Ready dishes, and close tables when bills are paid.
                </p>
              </div>
              <button
                type="button"
                disabled={busyRole !== null}
                onClick={() =>
                  demoMode
                    ? handleLaunchRole('card-waiter', 'waiter@ceylonroast.lk', 'demo-waiter', '/waiter')
                    : onNavigate('/waiter')
                }
                className="mt-6 w-full h-11 px-4 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 ios-press ios-tactile-btn"
              >
                {busyRole === 'card-waiter' ? 'Opening...' : demoMode ? 'Launch Runner Screen' : 'Sign In to Waiter'}
              </button>
            </div>

            {/* Cashier / Counter POS */}
            <div className="bg-white rounded-[22px] ios-shadow-card p-6 flex flex-col justify-between">
              <div>
                <div className="w-11 h-11 rounded-[14px] bg-[#34C759]/15 text-[#248A3D] flex items-center justify-center mb-4">
                  <Wallet className="w-5 h-5" />
                </div>
                <h3 className="text-[17px] font-bold tracking-[-0.01em] text-black">Cashier &amp; Counter POS</h3>
                <p className="text-[14px] text-[#3C3C43]/75 mt-1.5 leading-[1.45]">
                  Itemized open bills, Cash/Card/Split settlement, cash drawer shift counts, and daily Z-Reports.
                </p>
              </div>
              <button
                type="button"
                disabled={busyRole !== null}
                onClick={() =>
                  demoMode
                    ? handleLaunchRole('card-cashier', 'cashier@ceylonroast.lk', 'demo-cashier', '/cashier')
                    : onNavigate('/cashier')
                }
                className="mt-6 w-full h-11 px-4 rounded-full bg-[#34C759] hover:bg-[#2DB34E] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 ios-press"
              >
                {busyRole === 'card-cashier' ? 'Opening...' : demoMode ? 'Launch Counter POS' : 'Sign In to Cashier'}
              </button>
            </div>

            {/* Restaurant Admin */}
            <div className="bg-white rounded-[22px] ios-shadow-card p-6 flex flex-col justify-between">
              <div>
                <div className="w-11 h-11 rounded-[14px] bg-[#007AFF]/12 text-[#007AFF] flex items-center justify-center mb-4">
                  <LayoutDashboard className="w-5 h-5" />
                </div>
                <h3 className="text-[17px] font-bold tracking-[-0.01em] text-black">Property &amp; Café Admin</h3>
                <p className="text-[14px] text-[#3C3C43]/75 mt-1.5 leading-[1.45]">
                  Sales analytics, menu &amp; LKR pricing, printable Table &amp; Room QR codes, and open/close control.
                </p>
              </div>
              <button
                type="button"
                disabled={busyRole !== null}
                onClick={() =>
                  demoMode
                    ? handleLaunchRole('card-admin', 'owner@ceylonroast.lk', 'demo-owner', '/admin')
                    : onNavigate('/admin')
                }
                className="mt-6 w-full h-11 px-4 rounded-full bg-[#007AFF]/12 hover:bg-[#007AFF]/20 text-[#007AFF] text-[14px] font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 ios-press"
              >
                {busyRole === 'card-admin' ? 'Opening...' : demoMode ? 'Open Property Admin' : 'Sign In to Admin'}
              </button>
            </div>

            {/* Super Admin */}
            <div className="bg-white rounded-[22px] ios-shadow-card p-6 flex flex-col justify-between">
              <div>
                <div className="w-11 h-11 rounded-[14px] bg-[#767680]/12 text-black flex items-center justify-center mb-4">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <h3 className="text-[17px] font-bold tracking-[-0.01em] text-black">TheZeroes Super Admin</h3>
                <p className="text-[14px] text-[#3C3C43]/75 mt-1.5 leading-[1.45]">
                  Onboard hotels &amp; restaurants, manage free trials, monitor tenant stats, error logs, and backups.
                </p>
              </div>
              <button
                type="button"
                disabled={busyRole !== null}
                onClick={() => onNavigate('/superadmin')}
                className="mt-6 w-full h-11 px-4 rounded-full bg-[#767680]/12 hover:bg-[#767680]/20 text-black text-[14px] font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 ios-press"
              >
                {session?.user.role === 'super_admin' ? 'Open Super Admin' : 'Sign In to Super Admin'}
              </button>
            </div>
          </div>
        </section>

        {/* 5-Step Flow Strip */}
        <section className="border-t-[0.5px] border-[#C6C6C8] bg-white">
          <div className="max-w-7xl mx-auto px-5 sm:px-6 py-10">
            <h2 className="text-[20px] font-bold tracking-[-0.02em] text-black mb-6">
              How Waiter-Verified QR Ordering Works
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-6">
              {[
                { num: '01', title: 'Scan QR', desc: 'Guest scans the QR code on their dining table or in their hotel room.' },
                { num: '02', title: 'Ask & Verify', desc: 'Waiter glances over, taps Accept, and issues a one-time table code.' },
                { num: '03', title: 'Friends Join', desc: 'Tablemates enter the 4-digit code (3 wrong tries locks out).' },
                { num: '04', title: 'Kitchen Prepares', desc: 'Table & room-service tickets sync live to guest & runners.' },
                { num: '05', title: 'Bill Paid · Reset', desc: 'Closing the table kills the old code so QR photos cannot be reused.' },
              ].map((step) => (
                <div key={step.num} className="pt-3 border-t-[0.5px] border-[#C6C6C8]">
                  <span className="font-mono text-xs font-bold text-[#007AFF] tabular-nums">
                    {step.num}
                  </span>
                  <h3 className="text-[15px] font-bold text-black mt-1">{step.title}</h3>
                  <p className="text-[13px] text-[#3C3C43]/75 mt-1 leading-[1.45]">{step.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Download Desktop & Mobile Apps */}
        <section className="border-t-[0.5px] border-[#C6C6C8] bg-[#F2F2F7]">
          <div className="max-w-7xl mx-auto px-5 sm:px-6 py-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="max-w-xl">
              <h2 className="text-[20px] font-bold tracking-[-0.02em] text-black">
                Get TheZeroes on Desktop &amp; Mobile
              </h2>
              <p className="text-[13px] text-[#3C3C43]/75 mt-1 leading-relaxed">
                Run the Desktop Counter POS with built-in Local LAN Hub &amp; silent thermal printing, or install the Mobile App for Waiter, Kitchen, and Counter staff.
              </p>
              {pwaInstalledMsg && (
                <p className="text-xs font-semibold text-[#007AFF] mt-2">{pwaInstalledMsg}</p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <a
                href="https://github.com/chemitha/thezeroes-qr-ordering-platform/releases/latest"
                target="_blank"
                rel="noopener noreferrer"
                className="h-11 px-5 rounded-full bg-black hover:bg-black/85 text-white text-xs font-bold inline-flex items-center gap-2 ios-press"
              >
                <Laptop className="w-4 h-4" />
                <span>Desktop POS (Windows / Mac)</span>
                <Download className="w-3.5 h-3.5 opacity-80" />
              </a>
              <a
                href="https://github.com/chemitha/thezeroes-qr-ordering-platform/releases/latest"
                target="_blank"
                rel="noopener noreferrer"
                className="h-11 px-5 rounded-full bg-white hover:bg-[#E5E5EA] border border-black/10 text-black text-xs font-bold inline-flex items-center gap-2 ios-press"
              >
                <Smartphone className="w-4 h-4 text-[#34C759]" />
                <span>Android App (.apk)</span>
                <Download className="w-3.5 h-3.5 opacity-70" />
              </a>
              <button
                type="button"
                onClick={async () => {
                  if (pwaPrompt) {
                    await pwaPrompt.prompt();
                    const res = await pwaPrompt.userChoice;
                    if (res.outcome === 'accepted') {
                      setPwaInstalledMsg('App installed! You can launch TheZeroes from your home screen or desktop.');
                      setPwaPrompt(null);
                    }
                  } else {
                    setPwaInstalledMsg('Tip: In Chrome/Edge click the Install icon in the address bar, or in Safari tap Share → Add to Home Screen.');
                  }
                }}
                className="h-11 px-5 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer ios-press"
              >
                <Download className="w-4 h-4" />
                <span>Install Web App (PWA)</span>
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t-[0.5px] border-[#C6C6C8] bg-[#F2F2F7]">
        <div className="max-w-7xl mx-auto px-5 sm:px-6 py-6 flex flex-col gap-4 text-xs text-[#3C3C43]/75">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
            <span>
              {business?.businessName || 'TheZeroes Hospitality Systems'} ·{' '}
              {business?.businessAddress || 'Colombo, Sri Lanka'}
              {business?.supportEmail ? ` · ${business.supportEmail}` : ''}
            </span>
            <span>LKR Currency · English &amp; සිංහල</span>
          </div>
          <nav aria-label="Legal and compliance links" className="flex flex-wrap items-center gap-4 text-[11px] font-semibold text-[#007AFF]">
            <button type="button" onClick={() => onNavigate('/privacy')} className="hover:underline cursor-pointer">
              Privacy Policy
            </button>
            <button type="button" onClick={() => onNavigate('/terms')} className="hover:underline cursor-pointer">
              Terms of Service
            </button>
            <button type="button" onClick={() => onNavigate('/cookies')} className="hover:underline cursor-pointer">
              Cookie Policy
            </button>
            <button type="button" onClick={() => onNavigate('/refunds')} className="hover:underline cursor-pointer">
              Pricing &amp; Refunds
            </button>
            <button type="button" onClick={() => onNavigate('/data-request')} className="hover:underline cursor-pointer">
              Data &amp; Grievance Request
            </button>
          </nav>
        </div>
      </footer>
    </div>
  );
}
