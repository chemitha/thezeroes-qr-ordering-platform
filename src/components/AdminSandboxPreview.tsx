import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BedDouble,
  Bell,
  Check,
  ChefHat,
  ChevronDown,
  Copy,
  Plus,
  QrCode,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  UtensilsCrossed,
  Wallet,
  X,
} from 'lucide-react';
import {
  canStaffAccessLocation,
  formatStaffScopeLabel,
  resolveEffectiveServiceMode,
} from '../shared/orderLogic';
import type {
  AuthSession,
  Order,
  Restaurant,
  ServiceLocationType,
  StaffUser,
  TableAccessRequest,
  TableRequest,
  ThemePreference,
  WsEvent,
} from '../shared/types';
import { apiRequest, useRestaurantSocket } from '../utils/api';
import { applyThemeClass } from '../utils/theme';
import { CashierView } from './CashierView';
import { GuestMenuView } from './GuestMenuView';
import { IosSheet } from './IosSheet';
import { KitchenDashboard } from './KitchenDashboard';
import { CountBubble } from './ui/CountBubble';
import { WaiterScreen } from './WaiterScreen';

interface WorkspaceSnapshot {
  restaurant: Restaurant;
  orders: Order[];
  tableRequests: TableRequest[];
  tableAccessRequests: TableAccessRequest[];
  staff: StaffUser[];
}

interface SandboxTab {
  id: string;
  kind: 'guest' | 'kitchen' | 'waiter' | 'cashier';
  title: string;
  subtitle?: string;
  staff: StaffUser | null;
  pinned?: boolean;
}

interface StaffOption {
  id: string;
  kind: 'kitchen' | 'waiter' | 'cashier';
  title: string;
  subtitle: string;
  email: string;
  scopeLabel: string;
  staff: StaffUser;
  activeCount: number;
  activeReason: string | null;
}

interface AdminSandboxPreviewProps {
  session: AuthSession;
  onNavigate: (path: string) => void;
  onLogout: () => void;
  theme: ThemePreference;
  onToggleTheme: (next: ThemePreference) => void;
  onSyncTheme?: (next: ThemePreference) => void;
}

export function AdminSandboxPreview({
  session,
  onNavigate,
  onLogout,
  theme,
  onToggleTheme,
  onSyncTheme,
}: AdminSandboxPreviewProps) {
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot | null>(null);
  const [locationType, setLocationType] = useState<ServiceLocationType>('table');
  const [tabs, setTabs] = useState<SandboxTab[]>([
    {
      id: 'guest-preview',
      kind: 'guest',
      title: 'Guest Preview',
      subtitle: 'Virtual Table',
      staff: null,
      pinned: true,
    },
  ]);
  const [activeTabId, setActiveTabId] = useState<string>('guest-preview');
  const [tabThemes, setTabThemes] = useState<Record<string, ThemePreference>>({
    'guest-preview': 'light',
  });
  const [welcomeOpen, setWelcomeOpen] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('tz_sandbox_welcome_dismissed') !== '1';
    } catch {
      return true;
    }
  });
  const [dontShowAgain, setDontShowAgain] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [clearing, setClearing] = useState(false);
  const [guestReloadKey, setGuestReloadKey] = useState(0);

  // Cross-device Mobile QR Sheet
  const [qrSheetOpen, setQrSheetOpen] = useState(false);
  const [qrLoading, setQrLoading] = useState(false);
  const [qrInfo, setQrInfo] = useState<{
    previewUrl: string;
    qrDataUrl: string;
  } | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const popoverRef = useRef<HTMLDivElement | null>(null);

  const loadWorkspace = useCallback(async () => {
    try {
      const res = await apiRequest<WorkspaceSnapshot>('/api/tenant/workspace', {
        token: session.token,
      });
      setWorkspace(res);
    } catch {
      // ignore transient errors
    }
  }, [session.token]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const activeMode = resolveEffectiveServiceMode(
    workspace?.restaurant?.provisionedServiceMode ?? session.restaurant?.provisionedServiceMode,
    workspace?.restaurant?.activeServiceMode ?? session.restaurant?.activeServiceMode,
  );

  useEffect(() => {
    if (activeMode === 'rooms') {
      setLocationType('room');
    } else if (activeMode === 'tables') {
      setLocationType('table');
    }
  }, [activeMode]);

  // Close desktop popover on outside click / Escape
  useEffect(() => {
    if (!switcherOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSwitcherOpen(false);
    };
    const onPointer = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setSwitcherOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointer);
    };
  }, [switcherOpen]);

  // Build available staff options (real kitchen/waiter staff + fallback generic preview roles if none exist)
  const staffOptions: StaffOption[] = useMemo(() => {
    const restId = workspace?.restaurant?.id ?? session.restaurant?.id ?? '';
    const realStaff = (workspace?.staff ?? []).filter(
      (u) => u.active && (u.role === 'kitchen' || u.role === 'waiter' || u.role === 'cashier'),
    );

    const hasKitchen = realStaff.some((u) => u.role === 'kitchen');
    const hasWaiter = realStaff.some((u) => u.role === 'waiter');
    const hasCashier = realStaff.some((u) => u.role === 'cashier');

    const list: StaffUser[] = [...realStaff];
    if (!hasKitchen) {
      list.push({
        id: 'sandbox-generic-kitchen',
        restaurantId: restId,
        name: 'Kitchen Display (Preview)',
        email: 'All Kitchen Stations',
        role: 'kitchen',
        serviceScope: 'both',
        active: true,
        createdAt: '',
      });
    }
    if (!hasWaiter) {
      list.push({
        id: 'sandbox-generic-waiter',
        restaurantId: restId,
        name: 'Waiter & Runner (Preview)',
        email: 'All Service Channels',
        role: 'waiter',
        serviceScope: 'both',
        active: true,
        createdAt: '',
      });
    }
    if (!hasCashier) {
      list.push({
        id: 'sandbox-generic-cashier',
        restaurantId: restId,
        name: 'Cashier POS (Preview)',
        email: 'Counter POS & Reservations',
        role: 'cashier',
        serviceScope: 'both',
        active: true,
        createdAt: '',
      });
    }

    const sandboxOrders = (workspace?.orders ?? []).filter((o) => o.isSandbox);
    const sandboxPinReqs = (workspace?.tableAccessRequests ?? []).filter(
      (r) => r.isSandbox && r.status === 'pending',
    );
    const sandboxCalls = (workspace?.tableRequests ?? []).filter(
      (r) => r.isSandbox && r.status === 'open',
    );

    return list.map((u) => {
      const kind: StaffOption['kind'] =
        u.role === 'kitchen' ? 'kitchen' : u.role === 'cashier' ? 'cashier' : 'waiter';
      let activeCount = 0;
      const reasons: string[] = [];

      if (kind === 'kitchen') {
        const matchingOrders = sandboxOrders.filter(
          (o) =>
            (o.status === 'received' || o.status === 'preparing') &&
            canStaffAccessLocation('kitchen', u.serviceScope, o.locationType, activeMode, o.tableNumber),
        );
        activeCount = matchingOrders.length;
        if (activeCount > 0) {
          reasons.push(`${activeCount} ${activeCount === 1 ? 'order' : 'orders'} in queue`);
        }
      } else if (kind === 'cashier') {
        const counterPins = sandboxPinReqs.filter((r) => r.locationType === 'counter');
        const readyPickups = sandboxOrders.filter((o) => o.status === 'ready' && o.locationType === 'counter');
        activeCount = counterPins.length + readyPickups.length;
        if (counterPins.length > 0) reasons.push('Counter PIN requested');
        if (readyPickups.length > 0) reasons.push(`${readyPickups.length} pickup ready`);
      } else {
        const matchingPins = sandboxPinReqs.filter((r) =>
          canStaffAccessLocation('waiter', u.serviceScope, r.locationType, activeMode, r.tableNumber),
        );
        const matchingCalls = sandboxCalls.filter((r) =>
          canStaffAccessLocation('waiter', u.serviceScope, r.locationType, activeMode, r.tableNumber),
        );
        const matchingReady = sandboxOrders.filter(
          (o) =>
            o.status === 'ready' &&
            canStaffAccessLocation('waiter', u.serviceScope, o.locationType, activeMode, o.tableNumber),
        );
        activeCount = matchingPins.length + matchingCalls.length + matchingReady.length;
        if (matchingPins.length > 0) reasons.push('PIN requested');
        if (matchingReady.length > 0) reasons.push(`${matchingReady.length} ready to serve`);
        if (matchingCalls.length > 0) reasons.push(`${matchingCalls.length} table call`);
      }

      return {
        id: `staff-${u.id}`,
        kind,
        title: u.name,
        subtitle:
          kind === 'kitchen'
            ? 'Kitchen (KDS)'
            : kind === 'cashier'
              ? 'Cashier (Counter POS)'
              : 'Waiter & Runner',
        email: u.email,
        scopeLabel: formatStaffScopeLabel(u.serviceScope ?? 'both'),
        staff: u,
        activeCount,
        activeReason: reasons.length > 0 ? reasons.join(' · ') : null,
      };
    });
  }, [workspace, session.restaurant?.id, activeMode]);

  const staffOptionsRef = useRef<StaffOption[]>(staffOptions);
  staffOptionsRef.current = staffOptions;

  // Insert a background tab immediately next to the active tab (like Chrome _blank)
  const wakeBackgroundTab = useCallback(
    (targetKind: 'kitchen' | 'waiter', targetLoc?: ServiceLocationType) => {
      const candidates = staffOptionsRef.current.filter((opt) => {
        if (opt.kind !== targetKind) return false;
        if (!targetLoc) return true;
        return canStaffAccessLocation(
          targetKind,
          opt.staff.serviceScope,
          targetLoc,
          activeMode,
          'PREVIEW',
        );
      });
      const chosen = candidates[0] ?? staffOptionsRef.current.find((o) => o.kind === targetKind);
      if (!chosen) return;

      setTabs((prev) => {
        if (prev.some((t) => t.id === chosen.id)) return prev;
        const nextTab: SandboxTab = {
          id: chosen.id,
          kind: chosen.kind,
          title: chosen.title,
          subtitle: chosen.subtitle,
          staff: chosen.staff,
        };
        const currentIdx = prev.findIndex((t) => t.id === activeTabId);
        const insertAt = currentIdx >= 0 ? currentIdx + 1 : prev.length;
        const copy = [...prev];
        copy.splice(insertAt, 0, nextTab);
        return copy;
      });
    },
    [activeMode, activeTabId],
  );

  // Real-time WebSocket listener to refresh sandbox badges & auto-wake tabs
  const handleWsEvent = useCallback(
    (event: WsEvent) => {
      if (event.type === 'table_access:requested' && event.payload.request.isSandbox) {
        void loadWorkspace();
        wakeBackgroundTab('waiter', event.payload.request.locationType);
      } else if (event.type === 'table_request:created' && event.payload.request.isSandbox) {
        void loadWorkspace();
        wakeBackgroundTab('waiter', event.payload.request.locationType);
      } else if (event.type === 'order:created' && event.payload.order.isSandbox) {
        void loadWorkspace();
        wakeBackgroundTab('kitchen', event.payload.order.locationType);
      } else if (event.type === 'order:updated' && event.payload.order.isSandbox) {
        void loadWorkspace();
        if (event.payload.order.status === 'ready') {
          wakeBackgroundTab('waiter', event.payload.order.locationType);
        }
      } else if (
        event.type === 'table_session:updated' ||
        event.type === 'table_access:approved' ||
        event.type === 'table_access:denied' ||
        event.type === 'table_request:resolved' ||
        event.type === 'menu:updated'
      ) {
        void loadWorkspace();
      }
    },
    [loadWorkspace, wakeBackgroundTab],
  );

  useRestaurantSocket({ mode: 'staff', token: session.token }, handleWsEvent);

  const openOrFocusTab = (option: StaffOption) => {
    setTabs((prev) => {
      if (prev.some((t) => t.id === option.id)) return prev;
      const currentIdx = prev.findIndex((t) => t.id === activeTabId);
      const insertAt = currentIdx >= 0 ? currentIdx + 1 : prev.length;
      const copy = [...prev];
      copy.splice(insertAt, 0, {
        id: option.id,
        kind: option.kind,
        title: option.title,
        subtitle: option.subtitle,
        staff: option.staff,
      });
      return copy;
    });
    setActiveTabId(option.id);
    setSwitcherOpen(false);
  };

  const closeTab = (tabId: string) => {
    setTabs((prev) => {
      const target = prev.find((t) => t.id === tabId);
      if (!target || target.pinned) return prev;
      const filtered = prev.filter((t) => t.id !== tabId);
      if (activeTabId === tabId) {
        setActiveTabId(filtered[0]?.id ?? 'guest-preview');
      }
      return filtered;
    });
  };

  const handleClearSandbox = async () => {
    if (clearing) return;
    setClearing(true);
    try {
      await apiRequest('/api/tenant/sandbox/clear', {
        method: 'DELETE',
        token: session.token,
      });
      await loadWorkspace();
      setGuestReloadKey((k) => k + 1);
    } catch {
      // ignore
    } finally {
      setClearing(false);
    }
  };

  const handleOpenQrSheet = async () => {
    setQrSheetOpen(true);
    setQrLoading(true);
    setCopiedUrl(false);
    try {
      const res = await apiRequest<{ previewUrl: string; qrDataUrl: string }>(
        '/api/tenant/sandbox/preview-link',
        {
          method: 'POST',
          token: session.token,
          body: { locationType },
        },
      );
      setQrInfo(res);
    } catch {
      setQrInfo(null);
    } finally {
      setQrLoading(false);
    }
  };

  const getTabBadgeCount = (tabId: string): number => {
    const opt = staffOptions.find((o) => o.id === tabId);
    return opt?.activeCount ?? 0;
  };

  const totalWokenCount = useMemo(
    () => staffOptions.reduce((sum, o) => sum + o.activeCount, 0),
    [staffOptions],
  );

  const filteredStaffOptions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matched = q
      ? staffOptions.filter(
          (o) =>
            o.title.toLowerCase().includes(q) ||
            o.email.toLowerCase().includes(q) ||
            o.subtitle.toLowerCase().includes(q) ||
            o.scopeLabel.toLowerCase().includes(q) ||
            o.kind.includes(q),
        )
      : staffOptions;
    const active = matched.filter((o) => o.activeCount > 0);
    const idle = matched.filter((o) => o.activeCount === 0);
    return { active, idle };
  }, [staffOptions, searchQuery]);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const currentTabTheme: ThemePreference =
    tabThemes[activeTab.id] ?? (activeTab.kind === 'kitchen' ? 'dark' : 'light');

  // Isolate theme per Sandbox tab like independent browser tabs/iframes
  useEffect(() => {
    applyThemeClass(currentTabTheme);
  }, [currentTabTheme]);

  // Restore outer app theme when leaving Sandbox
  useEffect(() => {
    return () => {
      applyThemeClass(theme);
    };
  }, [theme]);

  const handleToggleActiveTabTheme = (next: ThemePreference) => {
    setTabThemes((prev) => ({ ...prev, [activeTab.id]: next }));
  };

  const restaurantSlug = workspace?.restaurant?.slug ?? session.restaurant?.slug ?? '';
  const restaurantName = workspace?.restaurant?.name ?? session.restaurant?.name ?? 'Property';

  const renderStaffPickerBody = () => (
    <div className="space-y-3">
      <div className="relative">
        <Search className="w-4 h-4 text-[#8E8E93] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search staff by name, email, role, or channel..."
          className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#F2F2F7] border border-black/8 text-xs text-black placeholder:text-[#8E8E93] focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
        />
      </div>

      {/* Open Tabs (especially helpful on Mobile Drawer) */}
      <div className="md:hidden space-y-1.5">
        <div className="text-[10px] font-bold uppercase tracking-wider text-[#8E8E93] px-1 flex items-center gap-1.5">
          Open Preview Tabs
          <CountBubble count={tabs.length} />
        </div>
        <div className="space-y-1">
          {tabs.map((tab) => {
            const badge = getTabBadgeCount(tab.id);
            const isCurrent = tab.id === activeTabId;
            return (
              <div
                key={tab.id}
                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border ${
                  isCurrent
                    ? 'bg-[#007AFF]/10 border-[#007AFF]/35 text-[#007AFF]'
                    : 'bg-[#F2F2F7]/70 border-transparent text-black'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveTabId(tab.id);
                    setSwitcherOpen(false);
                  }}
                  className="flex-1 flex items-center gap-2 text-left min-w-0 cursor-pointer"
                >
                  {tab.kind === 'guest' ? (
                    <Smartphone className="w-3.5 h-3.5 shrink-0" />
                  ) : tab.kind === 'kitchen' ? (
                    <ChefHat className="w-3.5 h-3.5 shrink-0" />
                  ) : tab.kind === 'cashier' ? (
                    <Wallet className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Bell className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="text-xs font-semibold truncate">{tab.title}</span>
                  {badge > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-[#FF3B30] text-white text-[10px] font-bold tabular-nums">
                      {badge}
                    </span>
                  )}
                </button>
                {!tab.pinned && (
                  <button
                    type="button"
                    onClick={() => closeTab(tab.id)}
                    aria-label={`Close ${tab.title}`}
                    className="w-6 h-6 rounded-full hover:bg-black/10 flex items-center justify-center text-[#8E8E93] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Active Now (Woken Up) */}
      {filteredStaffOptions.active.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#34C759] px-1 flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-[#34C759] animate-pulse" />
            Active Now · Woken Up
            <CountBubble count={filteredStaffOptions.active.length} tone="green" />
          </div>
          <div className="space-y-1">
            {filteredStaffOptions.active.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => openOrFocusTab(opt)}
                className="w-full px-3 py-2 rounded-xl bg-[#34C759]/8 hover:bg-[#34C759]/15 border border-[#34C759]/25 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                      opt.kind === 'kitchen'
                        ? 'bg-orange-500/15 text-orange-600'
                        : opt.kind === 'cashier'
                          ? 'bg-emerald-500/15 text-emerald-600'
                          : 'bg-blue-500/15 text-blue-600'
                    }`}
                  >
                    {opt.kind === 'kitchen' ? (
                      <ChefHat className="w-3.5 h-3.5" />
                    ) : opt.kind === 'cashier' ? (
                      <Wallet className="w-3.5 h-3.5" />
                    ) : (
                      <Bell className="w-3.5 h-3.5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-black truncate">{opt.title}</div>
                    <div className="text-[11px] text-[#15803D] font-semibold truncate">
                      {opt.activeReason}
                    </div>
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-[#FF3B30] text-white text-[10px] font-bold tabular-nums shrink-0">
                  {opt.activeCount}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Idle / All Staff */}
      <div className="space-y-1.5">
        <div className="text-[10px] font-bold uppercase tracking-wider text-[#8E8E93] px-1 flex items-center gap-1.5">
          Staff &amp; Role Previews
          <CountBubble count={filteredStaffOptions.idle.length} />
        </div>
        {filteredStaffOptions.idle.length === 0 ? (
          <div className="text-xs text-[#8E8E93] text-center py-3">
            No matching staff members.
          </div>
        ) : (
          <div className="space-y-1 max-h-56 overflow-y-auto pr-0.5">
            {filteredStaffOptions.idle.map((opt) => {
              const isOpen = tabs.some((t) => t.id === opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => openOrFocusTab(opt)}
                  className="w-full px-3 py-2 rounded-xl hover:bg-[#F2F2F7] flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                        opt.kind === 'kitchen'
                          ? 'bg-orange-500/12 text-orange-600'
                          : opt.kind === 'cashier'
                            ? 'bg-emerald-500/12 text-emerald-600'
                            : 'bg-blue-500/12 text-blue-600'
                      }`}
                    >
                      {opt.kind === 'kitchen' ? (
                        <ChefHat className="w-3.5 h-3.5" />
                      ) : opt.kind === 'cashier' ? (
                        <Wallet className="w-3.5 h-3.5" />
                      ) : (
                        <Bell className="w-3.5 h-3.5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-black truncate">{opt.title}</div>
                      <div className="text-[11px] text-[#8E8E93] truncate">
                        {opt.subtitle} · {opt.scopeLabel}
                        {opt.email.includes('@') ? ` · ${opt.email}` : ''}
                      </div>
                    </div>
                  </div>
                  {isOpen ? (
                    <span className="text-[10px] font-semibold text-[#007AFF] shrink-0">Open</span>
                  ) : (
                    <Plus className="w-3.5 h-3.5 text-[#8E8E93] shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="h-dvh flex flex-col overflow-hidden bg-[#F2F2F7]">
      {/* Browser-Style Sandbox Bar */}
      <div className="shrink-0 z-50 bg-[#1C1C1E] text-white border-b border-white/10 shadow-md">
        {/* Desktop Browser Tab Strip */}
        <div className="hidden md:flex items-center gap-1.5 px-2.5 h-12">
          {/* Far-Left Tab/Staff Switcher Chevron (⌄) */}
          <div className="relative" ref={popoverRef}>
            <button
              type="button"
              onClick={() => setSwitcherOpen((o) => !o)}
              aria-label="Open staff preview switcher"
              title="Switch or add staff preview tabs"
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer relative shrink-0"
            >
              <ChevronDown className="w-4 h-4" />
              {totalWokenCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#34C759] ring-2 ring-[#1C1C1E]" />
              )}
            </button>

            {switcherOpen && (
              <div className="absolute left-0 top-10 w-80 rounded-2xl bg-white text-black shadow-2xl border border-black/10 p-3 z-50">
                {renderStaffPickerBody()}
              </div>
            )}
          </div>

          {/* Open Browser Tabs */}
          <div className="flex-1 flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0 py-1">
            {tabs.map((tab) => {
              const isCurrent = tab.id === activeTabId;
              const badge = getTabBadgeCount(tab.id);
              return (
                <div
                  key={tab.id}
                  onClick={() => setActiveTabId(tab.id)}
                  role="tab"
                  aria-selected={isCurrent}
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveTabId(tab.id);
                    }
                  }}
                  className={`group flex items-center gap-2 h-8 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer shrink-0 max-w-[210px] ${
                    isCurrent
                      ? 'bg-white text-black shadow-sm'
                      : 'bg-white/8 hover:bg-white/14 text-white/85'
                  }`}
                >
                  {tab.kind === 'guest' ? (
                    <Smartphone
                      className={`w-3.5 h-3.5 shrink-0 ${isCurrent ? 'text-[#007AFF]' : 'text-blue-400'}`}
                    />
                  ) : tab.kind === 'kitchen' ? (
                    <ChefHat
                      className={`w-3.5 h-3.5 shrink-0 ${isCurrent ? 'text-orange-600' : 'text-orange-400'}`}
                    />
                  ) : tab.kind === 'cashier' ? (
                    <Wallet
                      className={`w-3.5 h-3.5 shrink-0 ${isCurrent ? 'text-emerald-600' : 'text-emerald-400'}`}
                    />
                  ) : (
                    <Bell
                      className={`w-3.5 h-3.5 shrink-0 ${isCurrent ? 'text-emerald-600' : 'text-emerald-400'}`}
                    />
                  )}
                  <span className="truncate">{tab.title}</span>
                  {badge > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-[#FF3B30] text-white text-[10px] font-extrabold tabular-nums shrink-0">
                      {badge}
                    </span>
                  )}
                  {!tab.pinned && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        closeTab(tab.id);
                      }}
                      aria-label={`Close ${tab.title} tab`}
                      className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                        isCurrent
                          ? 'hover:bg-black/10 text-black/50 hover:text-black'
                          : 'hover:bg-white/20 text-white/50 hover:text-white'
                      }`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}

            {/* Add Tab (+) Button */}
            <button
              type="button"
              onClick={() => setSwitcherOpen(true)}
              aria-label="Open staff preview tab"
              title="Open a Kitchen, Waiter, or Cashier preview tab"
              className="w-8 h-8 rounded-lg hover:bg-white/15 text-white/80 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {/* Right Sandbox Controls */}
          <div className="flex items-center gap-1.5 shrink-0 pl-2 border-l border-white/10">
            {activeMode === 'tables_rooms' && (
              <div className="flex items-center bg-white/10 rounded-full p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setLocationType('table')}
                  className={`px-2.5 h-6 rounded-full inline-flex items-center gap-1 transition-colors cursor-pointer ${
                    locationType === 'table'
                      ? 'bg-[#007AFF] text-white'
                      : 'text-white/75 hover:text-white'
                  }`}
                >
                  <UtensilsCrossed className="w-3 h-3" />
                  Table
                </button>
                <button
                  type="button"
                  onClick={() => setLocationType('room')}
                  className={`px-2.5 h-6 rounded-full inline-flex items-center gap-1 transition-colors cursor-pointer ${
                    locationType === 'room'
                      ? 'bg-[#007AFF] text-white'
                      : 'text-white/75 hover:text-white'
                  }`}
                >
                  <BedDouble className="w-3 h-3" />
                  Room
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleOpenQrSheet()}
              title="Open Guest Preview on your phone"
              className="h-8 px-2.5 rounded-full bg-white/10 hover:bg-white/18 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Phone QR</span>
            </button>

            <button
              type="button"
              disabled={clearing}
              onClick={() => void handleClearSandbox()}
              title="Reset all sandbox test orders & PINs"
              className="h-8 px-2.5 rounded-full bg-white/10 hover:bg-[#FF3B30]/80 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">{clearing ? 'Clearing...' : 'Reset'}</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('/admin')}
              className="h-8 px-3 rounded-full bg-white text-black hover:bg-white/90 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Admin</span>
            </button>
          </div>
        </div>

        {/* Mobile Compact Sandbox Top Bar */}
        <div className="flex md:hidden items-center justify-between gap-2 px-3 h-11">
          <button
            type="button"
            onClick={() => setSwitcherOpen(true)}
            className="flex items-center gap-2 min-w-0 px-2.5 h-8 rounded-full bg-white/12 text-white text-xs font-semibold cursor-pointer"
          >
            <ChevronDown className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate max-w-[140px]">{activeTab.title}</span>
            {totalWokenCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-[#34C759] text-white text-[10px] font-extrabold tabular-nums shrink-0">
                {totalWokenCount} active
              </span>
            )}
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setSwitcherOpen(true)}
              aria-label="Add preview tab"
              className="w-8 h-8 rounded-full bg-white/12 text-white flex items-center justify-center cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => void handleOpenQrSheet()}
              aria-label="Open on phone QR"
              className="w-8 h-8 rounded-full bg-white/12 text-white flex items-center justify-center cursor-pointer"
            >
              <QrCode className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/admin')}
              className="h-8 px-2.5 rounded-full bg-white text-black text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Exit</span>
            </button>
          </div>
        </div>
      </div>

      {/* Active Sandbox Viewport (non-scrolling transformed frame so fixed bars stay pinned) */}
      <div className="flex-1 min-h-0 relative overflow-hidden [transform:translateZ(0)]">
        <div data-sandbox-scroller="true" className="h-full overflow-y-auto">
        {activeTab.kind === 'guest' && restaurantSlug && (
          <GuestMenuView
            key={`sandbox-guest-${restaurantSlug}-${locationType}-${guestReloadKey}`}
            slug={restaurantSlug}
            tableCode="preview"
            sandboxAuthToken={session.token}
            sandboxLocationType={locationType}
            embeddedInSandbox
            onSandboxEvent={(evt) => {
              if (evt === 'pin_requested' || evt === 'waiter_called') {
                wakeBackgroundTab('waiter', locationType);
              } else if (evt === 'order_placed') {
                wakeBackgroundTab('kitchen', locationType);
              }
              void loadWorkspace();
            }}
            onExit={() => onNavigate('/admin')}
            onNavigate={onNavigate}
            theme={currentTabTheme}
            onToggleTheme={handleToggleActiveTabTheme}
            onSyncTheme={handleToggleActiveTabTheme}
          />
        )}

        {activeTab.kind === 'kitchen' && (
          <KitchenDashboard
            key={`sandbox-kds-${activeTab.id}`}
            session={session}
            onNavigate={onNavigate}
            onLogout={onLogout}
            theme={currentTabTheme}
            onToggleTheme={handleToggleActiveTabTheme}
            embeddedInSandbox
            previewStaff={activeTab.staff}
            onSandboxOrderReady={() => wakeBackgroundTab('waiter', locationType)}
          />
        )}

        {activeTab.kind === 'waiter' && (
          <WaiterScreen
            key={`sandbox-waiter-${activeTab.id}`}
            session={session}
            onNavigate={onNavigate}
            onLogout={onLogout}
            theme={currentTabTheme}
            onToggleTheme={handleToggleActiveTabTheme}
            embeddedInSandbox
            previewStaff={activeTab.staff}
          />
        )}

        {activeTab.kind === 'cashier' && (
          <CashierView
            key={`sandbox-cashier-${activeTab.id}`}
            session={session}
            onNavigate={onNavigate}
            onLogout={onLogout}
            theme={currentTabTheme}
            onToggleTheme={handleToggleActiveTabTheme}
          />
        )}
        </div>
      </div>

      {/* Mobile Bottom-Sheet Tab & Staff Switcher */}
      <div className="md:hidden">
        <IosSheet
          open={switcherOpen}
          onClose={() => setSwitcherOpen(false)}
          ariaLabel="Sandbox Preview Tabs & Staff"
          maxWidthClass="sm:max-w-md"
        >
          <div className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#007AFF]" />
                <h2 className="text-sm font-bold text-black">Sandbox Preview Tabs</h2>
              </div>
              <div className="flex items-center gap-1.5">
                {activeMode === 'tables_rooms' && (
                  <button
                    type="button"
                    onClick={() =>
                      setLocationType((prev) => (prev === 'table' ? 'room' : 'table'))
                    }
                    className="h-7 px-2.5 rounded-full bg-[#F2F2F7] text-[11px] font-semibold text-black cursor-pointer"
                  >
                    {locationType === 'room' ? 'Mode: Room' : 'Mode: Table'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={clearing}
                  onClick={() => void handleClearSandbox()}
                  className="h-7 px-2.5 rounded-full bg-[#FF3B30]/12 text-[#FF3B30] text-[11px] font-semibold cursor-pointer"
                >
                  {clearing ? '...' : 'Reset'}
                </button>
              </div>
            </div>
            {renderStaffPickerBody()}
          </div>
        </IosSheet>
      </div>

      {/* Cross-Device Mobile Preview QR Sheet */}
      <IosSheet
        open={qrSheetOpen}
        onClose={() => setQrSheetOpen(false)}
        ariaLabel="Open Guest Preview on Mobile"
        maxWidthClass="sm:max-w-sm"
      >
        <div className="p-5 space-y-4 text-center">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-black">Test on Your Phone</h2>
            <button
              type="button"
              onClick={() => setQrSheetOpen(false)}
              aria-label="Close QR dialog"
              className="w-8 h-8 rounded-full bg-[#F2F2F7] flex items-center justify-center text-black cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-xs text-[#3C3C43]/80">
            Scan this QR code with your phone camera to open <span className="font-semibold">{restaurantName}</span> Guest Preview without logging in. Test orders &amp; PINs sync live to your desktop KDS &amp; Waiter tabs (valid 2 hours).
          </p>
          {qrLoading ? (
            <div className="h-56 flex items-center justify-center text-xs text-[#8E8E93]">
              Generating secure preview QR...
            </div>
          ) : qrInfo ? (
            <div className="space-y-3">
              <div className="inline-block p-3 rounded-2xl bg-white border border-black/10 shadow-sm">
                <img
                  src={qrInfo.qrDataUrl}
                  alt="Admin Sandbox Preview QR Code"
                  className="w-52 h-52 mx-auto"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(qrInfo.previewUrl);
                  setCopiedUrl(true);
                  setTimeout(() => setCopiedUrl(false), 2000);
                }}
                className="w-full h-10 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {copiedUrl ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#34C759]" />
                    Copied Preview Link
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy Preview Link
                  </>
                )}
              </button>
            </div>
          ) : (
            <div className="text-xs text-[#FF3B30]">Could not generate preview QR.</div>
          )}
        </div>
      </IosSheet>

      {/* Brief Visual Sandbox Welcome Sheet */}
      <IosSheet
        open={welcomeOpen}
        onClose={() => {
          if (dontShowAgain) {
            try {
              window.localStorage.setItem('tz_sandbox_welcome_dismissed', '1');
            } catch {
              // ignore
            }
          }
          setWelcomeOpen(false);
        }}
        ariaLabel="Sandbox Mode Overview"
        maxWidthClass="sm:max-w-md"
      >
        <div className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-[#007AFF] text-white text-[10px] font-extrabold uppercase tracking-wider">
                Sandbox Mode
              </span>
              <h2 className="text-base font-bold text-black">Test Safely Before Going Live</h2>
            </div>
            <button
              type="button"
              onClick={() => setWelcomeOpen(false)}
              aria-label="Close"
              className="w-8 h-8 rounded-full bg-[#F2F2F7] flex items-center justify-center text-black cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="p-3 rounded-2xl bg-[#F2F2F7] space-y-1.5">
              <div className="w-9 h-9 rounded-xl bg-[#007AFF]/12 text-[#007AFF] flex items-center justify-center mx-auto">
                <Smartphone className="w-4 h-4" />
              </div>
              <div className="text-xs font-bold text-black">1. Order</div>
              <div className="text-[11px] text-[#3C3C43]/75 leading-tight">
                No tables or QRs needed
              </div>
            </div>
            <div className="p-3 rounded-2xl bg-[#F2F2F7] space-y-1.5">
              <div className="w-9 h-9 rounded-xl bg-[#FF9500]/15 text-[#FF9500] flex items-center justify-center mx-auto">
                <ChefHat className="w-4 h-4" />
              </div>
              <div className="text-xs font-bold text-black">2. Tabs Wake</div>
              <div className="text-[11px] text-[#3C3C43]/75 leading-tight">
                Waiter &amp; KDS open above
              </div>
            </div>
            <div className="p-3 rounded-2xl bg-[#F2F2F7] space-y-1.5">
              <div className="w-9 h-9 rounded-xl bg-[#34C759]/15 text-[#15803D] flex items-center justify-center mx-auto">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div className="text-xs font-bold text-black">3. Isolated</div>
              <div className="text-[11px] text-[#3C3C43]/75 leading-tight">
                Zero effect on real staff &amp; sales
              </div>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-[#3C3C43] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={dontShowAgain}
              onChange={(e) => setDontShowAgain(e.target.checked)}
              className="w-4 h-4 rounded accent-[#007AFF] cursor-pointer"
            />
            <span>Don&apos;t show me again</span>
          </label>

          <button
            type="button"
            onClick={() => {
              if (dontShowAgain) {
                try {
                  window.localStorage.setItem('tz_sandbox_welcome_dismissed', '1');
                } catch {
                  // ignore
                }
              }
              setWelcomeOpen(false);
            }}
            className="w-full h-10 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <span>Start Previewing</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </IosSheet>
    </div>
  );
}
