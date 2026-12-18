import {
  BarChart3,
  Bell,
  BellRing,
  Check,
  ChefHat,
  ClipboardList,
  MessageSquareHeart,
  QrCode,
  Settings,
  ShieldCheck,
  UtensilsCrossed,
  Users,
  Wallet,
} from 'lucide-react';
import { formatLkr, normalizeLocationType } from '../../shared/orderLogic';
import type {
  CafeTable,
  FeedbackStatus,
  GuestFeedback,
  Order,
  ServiceMode,
  TableRequest,
} from '../../shared/types';
import { DirectoryList, type DirectoryGroup } from '../ui/DirectoryList';
import { KpiCard } from '../ui/KpiCard';

export type AdminSectionId =
  | 'overview'
  | 'analytics'
  | 'menu'
  | 'tables'
  | 'reservations'
  | 'orders'
  | 'suggestions'
  | 'notifications'
  | 'settings'
  | 'security';

interface AdminOverviewProps {
  activeMode: ServiceMode;
  orders: Order[];
  activeOrdersCount: number;
  todayRevenue: number;
  visibleTablesList: CafeTable[];
  visibleRoomsList: CafeTable[];
  activeTablesCount: number;
  activeRoomsCount: number;
  openRequests: TableRequest[];
  feedbacks: GuestFeedback[];
  menuItemsCount: number;
  unreadNotificationsCount?: number;
  isStoreOpen: boolean;
  onSelectSection: (section: AdminSectionId) => void;
  onNavigateExternal: (path: string) => void;
  onResolveFeedback: (id: string, status: FeedbackStatus) => Promise<void>;
}

/**
 * YouTube Studio 3-column triage grid (Desktop) + Notion Mobile Hub (Mobile).
 */
export function AdminOverview({
  activeMode,
  orders,
  activeOrdersCount,
  todayRevenue,
  visibleTablesList,
  visibleRoomsList,
  activeTablesCount,
  activeRoomsCount,
  openRequests,
  feedbacks,
  menuItemsCount,
  unreadNotificationsCount = 0,
  isStoreOpen,
  onSelectSection,
  onNavigateExternal,
  onResolveFeedback,
}: AdminOverviewProps) {
  const showTables = activeMode === 'tables' || activeMode === 'tables_rooms';
  const showRooms = activeMode === 'rooms' || activeMode === 'tables_rooms';

  const unresolvedFeedbacks = feedbacks.filter((f) => (f.status ?? 'new') !== 'resolved');
  const recentFeedbacks = unresolvedFeedbacks;

  const directoryGroups: DirectoryGroup[] = [
    {
      title: 'Operations',
      items: [
        {
          id: 'orders',
          label: 'Orders & Live Queue',
          subtitle: activeOrdersCount > 0 ? `${activeOrdersCount} active in kitchen` : 'All orders caught up',
          icon: <ClipboardList className="w-4 h-4 text-amber-600" />,
          iconBgClass: 'bg-[#FF9500]/15',
          badge: activeOrdersCount > 0 ? activeOrdersCount : orders.length,
          badgeTone: activeOrdersCount > 0 ? 'amber' : 'neutral',
          onClick: () => onSelectSection('orders'),
        },
        {
          id: 'tables',
          label: 'Tables & Rooms',
          subtitle: `${visibleTablesList.length} tables · ${visibleRoomsList.length} rooms`,
          icon: <QrCode className="w-4 h-4 text-[#007AFF]" />,
          iconBgClass: 'bg-[#007AFF]/10',
          badge: activeTablesCount + activeRoomsCount,
          badgeTone: 'blue',
          onClick: () => onSelectSection('tables'),
        },
        {
          id: 'kitchen',
          label: 'Kitchen Display (KDS)',
          subtitle: 'Live station ticket board',
          icon: <ChefHat className="w-4 h-4 text-slate-900" />,
          iconBgClass: 'bg-slate-100',
          onClick: () => onNavigateExternal('/kitchen'),
        },
        {
          id: 'waiter',
          label: 'Waiter & Runner',
          subtitle: openRequests.length > 0 ? `${openRequests.length} waiting requests` : 'Table PINs & service alerts',
          icon: <Users className="w-4 h-4 text-[#9333EA]" />,
          iconBgClass: 'bg-[#9333EA]/10',
          badge: openRequests.length,
          badgeTone: openRequests.length > 0 ? 'red' : 'neutral',
          onClick: () => onNavigateExternal('/waiter'),
        },
        {
          id: 'cashier',
          label: 'Cashier & Counter POS',
          subtitle: 'Open bills, walk-ins, drawer & Z-Report',
          icon: <Wallet className="w-4 h-4 text-[#15803D]" />,
          iconBgClass: 'bg-[#34C759]/15',
          onClick: () => onNavigateExternal('/cashier'),
        },
      ],
    },
    {
      title: 'Management',
      items: [
        {
          id: 'notifications',
          label: 'Notifications',
          subtitle:
            unreadNotificationsCount > 0
              ? `${unreadNotificationsCount} unread alerts`
              : 'Cancel requests & low-stock alerts',
          icon: <Bell className="w-4 h-4 text-[#007AFF]" />,
          iconBgClass: 'bg-[#007AFF]/12',
          badge: unreadNotificationsCount,
          badgeTone: unreadNotificationsCount > 0 ? 'red' : 'neutral',
          onClick: () => onSelectSection('notifications'),
        },
        {
          id: 'suggestions',
          label: 'Suggestions Inbox',
          subtitle: unresolvedFeedbacks.length > 0 ? 'Unread guest feedback' : 'All feedback resolved',
          icon: <MessageSquareHeart className="w-4 h-4 text-[#FF3B30]" />,
          iconBgClass: 'bg-[#FF3B30]/10',
          badge: unresolvedFeedbacks.length,
          badgeTone: unresolvedFeedbacks.length > 0 ? 'red' : 'neutral',
          onClick: () => onSelectSection('suggestions'),
        },
        {
          id: 'analytics',
          label: 'Sales & Analytics',
          subtitle: `Volume ${formatLkr(todayRevenue)}`,
          icon: <BarChart3 className="w-4 h-4 text-[#16A34A]" />,
          iconBgClass: 'bg-[#34C759]/15',
          onClick: () => onSelectSection('analytics'),
        },
        {
          id: 'menu',
          label: 'Menu & Prices',
          subtitle: `${menuItemsCount} dishes configured`,
          icon: <UtensilsCrossed className="w-4 h-4 text-black" />,
          iconBgClass: 'bg-[#F2F2F7]',
          badge: menuItemsCount,
          badgeTone: 'neutral',
          onClick: () => onSelectSection('menu'),
        },
      ],
    },
    {
      title: 'System',
      items: [
        {
          id: 'settings',
          label: 'Settings & Staff',
          subtitle: isStoreOpen ? 'Store is currently open' : 'Store is closed',
          icon: <Settings className="w-4 h-4 text-[#3C3C43]" />,
          iconBgClass: 'bg-[#F2F2F7]',
          onClick: () => onSelectSection('settings'),
        },
        {
          id: 'security',
          label: 'Security',
          subtitle: 'Passkeys, password & store deactivation',
          icon: <ShieldCheck className="w-4 h-4 text-[#FF3B30]" />,
          iconBgClass: 'bg-[#FF3B30]/10',
          onClick: () => onSelectSection('security'),
        },
      ],
    },
  ];

  return (
    <div className="space-y-6">
      {/* MOBILE (< lg): Notion Horizontal Live Strip + Grouped Directory */}
      <div className="lg:hidden space-y-5">
        <div className="space-y-2">
          <div className="px-1 flex items-center justify-between">
            <h2 className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#3C3C43]/65">
              Live Snapshot
            </h2>
            {openRequests.length > 0 && (
              <button
                type="button"
                onClick={() => onNavigateExternal('/waiter')}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FF3B30]/12 text-[#FF3B30] text-[11px] font-bold cursor-pointer"
              >
                <BellRing className="w-3 h-3" />
                <span>{openRequests.length} waiting</span>
              </button>
            )}
          </div>
          <div className="flex gap-3 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden pb-1 -mx-1 px-1">
            {showTables && (
              <KpiCard
                label="Active Dining Tables"
                value={`${activeTablesCount} / ${visibleTablesList.length}`}
                subtitle="Dining floor"
                tone="blue"
                onClick={() => onSelectSection('tables')}
                className="min-w-[168px] shrink-0"
              />
            )}
            {showRooms && (
              <KpiCard
                label="Active Hotel Rooms"
                value={`${activeRoomsCount} / ${visibleRoomsList.length}`}
                subtitle="Room service"
                tone="purple"
                onClick={() => onSelectSection('tables')}
                className="min-w-[168px] shrink-0"
              />
            )}
            <KpiCard
              label="In Kitchen"
              value={activeOrdersCount}
              subtitle="Active tickets"
              tone="amber"
              onClick={() => onSelectSection('orders')}
              className="min-w-[144px] shrink-0"
            />
            <KpiCard
              label="Order Volume"
              value={formatLkr(todayRevenue)}
              subtitle={`${orders.length} total orders`}
              onClick={() => onSelectSection('analytics')}
              className="min-w-[176px] shrink-0"
            />
          </div>
        </div>

        <DirectoryList groups={directoryGroups} />
      </div>

      {/* DESKTOP (lg+): Split KPI Row + YouTube Studio 3-Column Triage Grid */}
      <div className="hidden lg:block space-y-6">
        <div
          className={`grid gap-4 ${
            showTables && showRooms ? 'grid-cols-5' : 'grid-cols-4'
          }`}
        >
          <KpiCard
            label="Total Orders"
            value={orders.length}
            subtitle="All recorded orders"
            onClick={() => onSelectSection('orders')}
          />
          {showTables && (
            <KpiCard
              label="Active Dining Tables"
              value={`${activeTablesCount} / ${visibleTablesList.length}`}
              subtitle="Blue in KDS"
              tone="blue"
              onClick={() => onSelectSection('tables')}
            />
          )}
          {showRooms && (
            <KpiCard
              label="Active Hotel Rooms"
              value={`${activeRoomsCount} / ${visibleRoomsList.length}`}
              subtitle="Purple in KDS"
              tone="purple"
              onClick={() => onSelectSection('tables')}
            />
          )}
          <KpiCard
            label="In Kitchen"
            value={activeOrdersCount}
            subtitle={
              openRequests.length > 0
                ? `${openRequests.length} waiter/bill ${openRequests.length === 1 ? 'request' : 'requests'}`
                : 'No pending service calls'
            }
            tone="amber"
            onClick={() => onSelectSection('orders')}
          />
          <KpiCard
            label="Order Volume"
            value={formatLkr(todayRevenue)}
            subtitle="Today & active"
            onClick={() => onSelectSection('analytics')}
          />
        </div>

        {/* YouTube Studio 3-Column Triage Grid */}
        <div className="grid grid-cols-3 gap-5">
          {/* Column 1: Live Floor & Service Calls */}
          <div className="bg-white rounded-2xl border border-black/8 p-5 flex flex-col justify-between space-y-4">
            <div>
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-black">Live Operations</h3>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                    isStoreOpen
                      ? 'bg-[#34C759]/15 text-[#15803D]'
                      : 'bg-[#FF3B30]/12 text-[#FF3B30]'
                  }`}
                >
                  {isStoreOpen ? 'Open' : 'Closed'}
                </span>
              </div>
              <p className="text-xs text-[#3C3C43]/65 mt-0.5">
                Real-time floor &amp; service demand
              </p>

              <div className="mt-4 space-y-2.5">
                {showTables && (
                  <div className="flex items-center justify-between text-xs py-1.5 border-b border-black/5">
                    <span className="text-[#3C3C43]">Active Dining Tables</span>
                    <span className="font-bold text-[#007AFF] tabular-nums">
                      {activeTablesCount} / {visibleTablesList.length}
                    </span>
                  </div>
                )}
                {showRooms && (
                  <div className="flex items-center justify-between text-xs py-1.5 border-b border-black/5">
                    <span className="text-[#3C3C43]">Active Hotel Rooms</span>
                    <span className="font-bold text-[#9333EA] tabular-nums">
                      {activeRoomsCount} / {visibleRoomsList.length}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between text-xs py-1.5">
                  <span className="text-[#3C3C43]">Pending Waiter / Bill Calls</span>
                  <span
                    className={`font-bold tabular-nums ${
                      openRequests.length > 0 ? 'text-[#FF3B30]' : 'text-black'
                    }`}
                  >
                    {openRequests.length}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => onNavigateExternal('/kitchen')}
                className="flex-1 h-9 rounded-xl bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-black cursor-pointer ios-press"
              >
                Open KDS
              </button>
              <button
                type="button"
                onClick={() => onNavigateExternal('/waiter')}
                className="flex-1 h-9 rounded-xl bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-black cursor-pointer ios-press"
              >
                Waiter View
              </button>
            </div>
          </div>

          {/* Column 2: Performance Snapshot */}
          <div className="bg-white rounded-2xl border border-black/8 p-5 flex flex-col justify-between space-y-4">
            <div>
              <h3 className="text-sm font-bold text-black">Channel Snapshot</h3>
              <p className="text-xs text-[#3C3C43]/65 mt-0.5">
                Quick summary across {menuItemsCount} menu items
              </p>
              <div className="mt-4">
                <div className="text-xs text-[#3C3C43]/70">Total Order Volume</div>
                <div className="text-3xl font-bold text-black tracking-[-0.02em] mt-1 tabular-nums">
                  {formatLkr(todayRevenue)}
                </div>
                <div className="text-xs text-[#3C3C43]/70 mt-1 tabular-nums">
                  {orders.length} total orders · {activeOrdersCount} in kitchen now
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onSelectSection('analytics')}
              className="h-9 px-3.5 rounded-xl bg-[#007AFF]/10 hover:bg-[#007AFF]/15 text-xs font-semibold text-[#007AFF] self-start cursor-pointer ios-press"
            >
              Go to Analytics →
            </button>
          </div>

          {/* Column 3: Recent Suggestions (YouTube Studio Comments Card) */}
          <div className="bg-white rounded-2xl border border-black/8 p-5 flex flex-col justify-between space-y-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-black">Recent Suggestions</h3>
                {unresolvedFeedbacks.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-[#FF3B30] text-white text-[11px] font-bold tabular-nums">
                    {unresolvedFeedbacks.length} new
                  </span>
                )}
              </div>
              <p className="text-xs text-[#3C3C43]/65 mt-0.5">
                Latest anonymous guest feedback
              </p>

              {recentFeedbacks.length === 0 ? (
                <div className="mt-4 py-6 text-center text-xs text-[#3C3C43]/60 border border-dashed border-black/10 rounded-xl">
                  All caught up — no unread suggestions.
                </div>
              ) : (
                <div className="relative mt-3">
                  <div className="max-h-[230px] overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden space-y-2 pb-6">
                    {recentFeedbacks.map((fb) => {
                      const isRoom = normalizeLocationType(undefined, fb.tableNumber) === 'room';
                      return (
                        <div
                          key={fb.id}
                          className="p-2.5 rounded-xl bg-[#F2F2F7]/75 flex items-start justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <span
                              className={`text-[10px] font-bold uppercase ${
                                isRoom ? 'text-[#9333EA]' : 'text-[#007AFF]'
                              }`}
                            >
                              {isRoom ? `Room ${fb.tableNumber}` : `Table ${fb.tableNumber}`}
                            </span>
                            <p className="text-xs text-black line-clamp-2 mt-0.5">
                              {fb.message}
                            </p>
                          </div>
                          <button
                            type="button"
                            title="Mark resolved"
                            onClick={() => void onResolveFeedback(fb.id, 'resolved')}
                            className="w-7 h-7 rounded-full bg-white hover:bg-[#34C759]/15 text-[#15803D] flex items-center justify-center shrink-0 cursor-pointer border border-black/6"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  <div
                    aria-hidden="true"
                    style={{
                      background:
                        'linear-gradient(to top, var(--surface-card, #ffffff) 0%, transparent 100%)',
                    }}
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-10"
                  />
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => onSelectSection('suggestions')}
              className="h-9 px-3.5 rounded-xl bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-black self-start cursor-pointer ios-press"
            >
              View Suggestions Inbox →
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
