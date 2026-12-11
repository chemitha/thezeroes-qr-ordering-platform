import { useEffect, useState } from 'react';
import {
  ArrowRight,
  BedDouble,
  Bell,
  ChefHat,
  LayoutDashboard,
  QrCode,
  ShieldCheck,
  Smartphone,
  UtensilsCrossed,
} from 'lucide-react';
import {
  formatServiceModeLabel,
  normalizeLocationType,
  normalizeServiceMode,
  resolveEffectiveServiceMode,
} from '../shared/orderLogic';
import type { AuthSession, ServiceLocationType, ServiceMode } from '../shared/types';
import { apiRequest } from '../utils/api';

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
  onNavigate: (path: string) => void;
  onQuickDemoLogin: (email: string, password: string, targetPath: string) => Promise<void>;
}

export function PortalLanding({
  session,
  onNavigate,
  onQuickDemoLogin,
}: PortalLandingProps) {
  const [restaurants, setRestaurants] = useState<PublicRestaurantSummary[]>([]);
  const [selectedSlug, setSelectedSlug] = useState('ceylon-roast');
  const [locationTab, setLocationTab] = useState<ServiceLocationType>('table');
  const [selectedTable, setSelectedTable] = useState('T04');
  const [loading, setLoading] = useState(true);
  const [busyRole, setBusyRole] = useState<string | null>(null);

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

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Strict 3-Zone Top Bar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="text-lg font-extrabold tracking-tight text-slate-950 whitespace-nowrap shrink-0"
          >
            THE <span className="text-blue-600">ZEROES</span>
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              disabled={!selectedLocationUid}
              onClick={() =>
                selectedLocationUid && onNavigate(`/menu/${selectedSlug}/${selectedLocationUid}`)
              }
              className="hover:text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              Guest Menu
            </button>
            <button
              type="button"
              onClick={() =>
                session?.user.role === 'kitchen' || session?.user.role === 'restaurant_owner'
                  ? onNavigate('/kitchen')
                  : handleLaunchRole('nav-kitchen', 'kitchen@ceylonroast.lk', 'demo-kitchen', '/kitchen')
              }
              className="hover:text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Kitchen
            </button>
            <button
              type="button"
              onClick={() =>
                session?.user.role === 'waiter' || session?.user.role === 'restaurant_owner'
                  ? onNavigate('/waiter')
                  : handleLaunchRole('nav-waiter', 'waiter@ceylonroast.lk', 'demo-waiter', '/waiter')
              }
              className="hover:text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Waiter
            </button>
            <button
              type="button"
              onClick={() =>
                session?.user.role === 'restaurant_owner'
                  ? onNavigate('/admin')
                  : handleLaunchRole('nav-admin', 'owner@ceylonroast.lk', 'demo-owner', '/admin')
              }
              className="hover:text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Admin
            </button>
            <button
              type="button"
              onClick={() =>
                session?.user.role === 'super_admin'
                  ? onNavigate('/superadmin')
                  : handleLaunchRole('nav-super', 'admin@thezeroes.lk', 'demo-super', '/superadmin')
              }
              className="hover:text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Super Admin
            </button>
          </nav>

          <div className="shrink-0">
            {session ? (
              <button
                type="button"
                onClick={() => onNavigate(primaryStaffPath)}
                className="px-4 py-2 text-sm font-semibold text-white bg-slate-950 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Open Workspace
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Staff Login
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Band */}
        <section className="bg-slate-950 text-white border-b border-slate-800">
          <div className="max-w-7xl mx-auto px-6 py-12 lg:py-16 grid lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-center">
              <p className="text-sm font-medium text-blue-400 mb-3">
                Zero Hassle · Full Control · Hotel &amp; Restaurant QR SaaS
              </p>
              <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-white leading-tight [text-wrap:balance] mb-5">
                QR Table &amp; Room Ordering with Live Kitchen Control
              </h1>
              <p className="text-base sm:text-lg text-slate-300 leading-relaxed max-w-2xl mb-8">
                Guests scan a dining table or hotel room QR code, browse bilingual English and Sinhala menus, send dine-in or room service orders straight to the kitchen display, and track live preparation until delivered.
              </p>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={!selectedLocationUid}
                  onClick={() =>
                    selectedLocationUid && onNavigate(`/menu/${selectedSlug}/${selectedLocationUid}`)
                  }
                  className="px-5 py-3 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-semibold rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Smartphone className="w-4 h-4" />
                  Open Guest {resolvedLocationTab === 'room' ? 'Room' : 'Table'} Menu
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/login')}
                  className="px-5 py-3 bg-slate-900 hover:bg-slate-800 text-slate-100 border border-slate-700 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  Sign In to Staff Console
                </button>
              </div>
            </div>

            {/* Interactive Table & Room QR Simulator Card */}
            <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-xl p-6 flex flex-col justify-between">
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
                      <select
                        id="portal-cafe-select"
                        value={selectedSlug}
                        onChange={(e) => handleSelectCafe(e.target.value)}
                        className="w-full h-11 px-3 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      >
                        {restaurants.map((r) => {
                          const rMode = normalizeServiceMode(r.activeServiceMode);
                          return (
                            <option key={r.slug} value={r.slug}>
                              {r.name} · {formatServiceModeLabel(rMode)} ({r.isOpen ? 'Open' : 'Closed'})
                            </option>
                          );
                        })}
                      </select>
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
                              <span>Tables ({diningTables.length})</span>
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
                              <span>Rooms ({hotelRooms.length})</span>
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
          </div>
        </section>

        {/* Role Workspaces Grid */}
        <section className="max-w-7xl mx-auto px-6 py-12">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div>
              <h2 className="text-2xl font-bold text-slate-950 tracking-tight">
                Live Operational Workspaces
              </h2>
                <p className="text-sm text-slate-600 mt-1">
                Every role shares real-time WebSocket state across dining tables and guest rooms.
              </p>
            </div>
            <p className="text-xs text-slate-500">
              All staff workspaces use scrypt-hashed login &amp; role verification
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {/* Kitchen Display */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
              <div>
                <div className="w-10 h-10 rounded-lg bg-slate-950 text-white flex items-center justify-center mb-4">
                  <ChefHat className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-slate-950">Kitchen Display</h3>
                <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                  Full-screen tablet queue distinguishing Table dine-in vs Room service tickets with one-tap status updates.
                </p>
              </div>
              <button
                type="button"
                disabled={busyRole !== null}
                onClick={() =>
                  handleLaunchRole(
                    'card-kitchen',
                    'kitchen@ceylonroast.lk',
                    'demo-kitchen',
                    '/kitchen',
                  )
                }
                className="mt-6 w-full h-10 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                {busyRole === 'card-kitchen' ? 'Opening...' : 'Launch Kitchen Tablet'}
              </button>
            </div>

            {/* Waiter Screen */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
              <div>
                <div className="w-10 h-10 rounded-lg bg-blue-600 text-white flex items-center justify-center mb-4">
                  <Bell className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-slate-950">Waiter &amp; Room Runner</h3>
                <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                  Instant alerts for Ready table dishes and room trays, plus live attendant calls and bill requests.
                </p>
              </div>
              <button
                type="button"
                disabled={busyRole !== null}
                onClick={() =>
                  handleLaunchRole(
                    'card-waiter',
                    'waiter@ceylonroast.lk',
                    'demo-waiter',
                    '/waiter',
                  )
                }
                className="mt-6 w-full h-10 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                {busyRole === 'card-waiter' ? 'Opening...' : 'Launch Runner Screen'}
              </button>
            </div>

            {/* Restaurant Admin */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
              <div>
                <div className="w-10 h-10 rounded-lg bg-slate-100 text-slate-900 border border-slate-200 flex items-center justify-center mb-4">
                  <LayoutDashboard className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-slate-950">Property &amp; Café Admin</h3>
                <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                  Sales analytics, menu &amp; LKR pricing, printable Table &amp; Room QR codes, and open/close control.
                </p>
              </div>
              <button
                type="button"
                disabled={busyRole !== null}
                onClick={() =>
                  handleLaunchRole(
                    'card-admin',
                    'owner@ceylonroast.lk',
                    'demo-owner',
                    '/admin',
                  )
                }
                className="mt-6 w-full h-10 px-4 rounded-lg bg-white hover:bg-slate-100 text-slate-900 border border-slate-300 text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                {busyRole === 'card-admin' ? 'Opening...' : 'Open Property Admin'}
              </button>
            </div>

            {/* Super Admin */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
              <div>
                <div className="w-10 h-10 rounded-lg bg-slate-100 text-slate-900 border border-slate-200 flex items-center justify-center mb-4">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-slate-950">TheZeroes Super Admin</h3>
                <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                  Onboard hotels &amp; restaurants, manage free trials, monitor tenant stats, error logs, and backups.
                </p>
              </div>
              <button
                type="button"
                disabled={busyRole !== null}
                onClick={() =>
                  handleLaunchRole(
                    'card-super',
                    'admin@thezeroes.lk',
                    'demo-super',
                    '/superadmin',
                  )
                }
                className="mt-6 w-full h-10 px-4 rounded-lg bg-white hover:bg-slate-100 text-slate-900 border border-slate-300 text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                {busyRole === 'card-super' ? 'Opening...' : 'Open Super Admin'}
              </button>
            </div>
          </div>
        </section>

        {/* 5-Step Flow Strip */}
        <section className="border-t border-slate-200 bg-white">
          <div className="max-w-7xl mx-auto px-6 py-10">
            <h2 className="text-lg font-bold text-slate-950 mb-6">
              How Table &amp; Room Ordering Works
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-6">
              {[
                { num: '01', title: 'Scan QR', desc: 'Guest scans the QR code on their dining table or in their hotel room.' },
                { num: '02', title: 'Browse Menu', desc: 'Bilingual categories, photos, options and LKR prices.' },
                { num: '03', title: 'Place Order', desc: 'Idempotent order sent straight to the kitchen queue.' },
                { num: '04', title: 'Kitchen Prepares', desc: 'Table & room-service tickets sync live to guest & runners.' },
                { num: '05', title: 'Served / Delivered', desc: 'Waiter serves the table or room runner delivers the tray.' },
              ].map((step) => (
                <div key={step.num} className="pt-3 border-t border-slate-200">
                  <span className="font-mono text-xs font-semibold text-blue-600 tabular-nums">
                    {step.num}
                  </span>
                  <h3 className="text-sm font-bold text-slate-950 mt-1">{step.title}</h3>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">{step.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-slate-50">
        <div className="max-w-7xl mx-auto px-6 py-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500">
          <span>TheZeroes · Zero hassle. Full control.</span>
          <span>Colombo &amp; Kandy Pilot Edition · LKR Currency · English &amp; සිංහල</span>
        </div>
      </footer>
    </div>
  );
}
