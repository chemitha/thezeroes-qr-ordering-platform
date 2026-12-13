import { useMemo, useState } from 'react';
import {
  ClipboardList,
  MessageSquareHeart,
  QrCode,
  Search,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { formatLkr, formatLocationTitle } from '../../shared/orderLogic';
import type { CafeTable, GuestFeedback, MenuItem, Order } from '../../shared/types';
import { IosSheet } from '../IosSheet';
import type { AdminSectionId } from './AdminOverview';

interface AdminGlobalSearchProps {
  open: boolean;
  onClose: () => void;
  menuItems: MenuItem[];
  tables: CafeTable[];
  orders: Order[];
  feedbacks: GuestFeedback[];
  onJump: (section: AdminSectionId) => void;
}

/**
 * YouTube Studio / Notion-style Global Search sheet across dishes, tables, orders, and suggestions.
 */
export function AdminGlobalSearch({
  open,
  onClose,
  menuItems,
  tables,
  orders,
  feedbacks,
  onJump,
}: AdminGlobalSearchProps) {
  const [query, setQuery] = useState('');

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matchMenu = menuItems
      .filter((m) => !q || `${m.name} ${m.nameSi ?? ''}`.toLowerCase().includes(q))
      .slice(0, 4);
    const matchTables = tables
      .filter((t) => !q || `${t.number} ${t.label}`.toLowerCase().includes(q))
      .slice(0, 4);
    const matchOrders = orders
      .filter((o) => !q || `${o.orderNumber} ${o.tableNumber}`.toLowerCase().includes(q))
      .slice(0, 4);
    const matchFeedback = feedbacks
      .filter((f) => !q || `${f.tableNumber} ${f.message}`.toLowerCase().includes(q))
      .slice(0, 3);
    return { matchMenu, matchTables, matchOrders, matchFeedback };
  }, [query, menuItems, tables, orders, feedbacks]);

  const jumpTo = (section: AdminSectionId) => {
    onClose();
    onJump(section);
  };

  return (
    <IosSheet open={open} onClose={onClose} ariaLabel="Search Admin" maxWidthClass="sm:max-w-lg">
      <div className="p-4 sm:p-5 safe-bottom space-y-4">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#3C3C43]/50 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search dishes, tables, orders, or suggestions..."
              className="w-full h-11 pl-10 pr-4 rounded-full bg-[#F2F2F7] text-[15px] text-black placeholder:text-[#3C3C43]/50 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
            />
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="w-9 h-9 rounded-full bg-[#767680]/12 flex items-center justify-center text-black cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto space-y-4">
          {results.matchMenu.length > 0 && (
            <div className="space-y-1.5">
              <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-[#3C3C43]/60">
                Menu Items
              </div>
              {results.matchMenu.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => jumpTo('menu')}
                  className="w-full px-3 py-2.5 rounded-xl hover:bg-[#F2F2F7] flex items-center justify-between gap-3 text-left cursor-pointer"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <UtensilsCrossed className="w-4 h-4 text-[#007AFF] shrink-0" />
                    <span className="text-sm font-semibold text-black truncate">{item.name}</span>
                  </span>
                  <span className="text-xs font-semibold text-[#3C3C43] tabular-nums shrink-0">
                    {formatLkr(item.price)}
                  </span>
                </button>
              ))}
            </div>
          )}

          {results.matchTables.length > 0 && (
            <div className="space-y-1.5">
              <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-[#3C3C43]/60">
                Tables &amp; Rooms
              </div>
              {results.matchTables.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => jumpTo('tables')}
                  className="w-full px-3 py-2.5 rounded-xl hover:bg-[#F2F2F7] flex items-center justify-between gap-3 text-left cursor-pointer"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <QrCode className="w-4 h-4 text-[#9333EA] shrink-0" />
                    <span className="text-sm font-semibold text-black truncate">
                      {formatLocationTitle(t.locationType, t.number)}
                    </span>
                  </span>
                  <span className="text-xs text-[#3C3C43]/70 truncate">{t.label}</span>
                </button>
              ))}
            </div>
          )}

          {results.matchOrders.length > 0 && (
            <div className="space-y-1.5">
              <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-[#3C3C43]/60">
                Orders
              </div>
              {results.matchOrders.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => jumpTo('orders')}
                  className="w-full px-3 py-2.5 rounded-xl hover:bg-[#F2F2F7] flex items-center justify-between gap-3 text-left cursor-pointer"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <ClipboardList className="w-4 h-4 text-amber-600 shrink-0" />
                    <span className="text-sm font-semibold text-black">
                      {o.orderNumber} · {formatLocationTitle(o.locationType, o.tableNumber)}
                    </span>
                  </span>
                  <span className="text-xs font-semibold text-[#3C3C43] tabular-nums">
                    {formatLkr(o.subtotal)}
                  </span>
                </button>
              ))}
            </div>
          )}

          {results.matchFeedback.length > 0 && (
            <div className="space-y-1.5">
              <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-[#3C3C43]/60">
                Suggestions
              </div>
              {results.matchFeedback.map((fb) => (
                <button
                  key={fb.id}
                  type="button"
                  onClick={() => jumpTo('suggestions')}
                  className="w-full px-3 py-2.5 rounded-xl hover:bg-[#F2F2F7] flex items-start gap-2.5 text-left cursor-pointer"
                >
                  <MessageSquareHeart className="w-4 h-4 text-[#FF3B30] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#3C3C43]">{fb.tableNumber}</div>
                    <div className="text-xs text-black line-clamp-1">{fb.message}</div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {results.matchMenu.length === 0 &&
            results.matchTables.length === 0 &&
            results.matchOrders.length === 0 &&
            results.matchFeedback.length === 0 && (
              <p className="text-center text-xs text-[#3C3C43]/60 py-6">
                No matching items found.
              </p>
            )}
        </div>
      </div>
    </IosSheet>
  );
}
