import { useMemo, useRef, useState } from 'react';
import {
  Banknote,
  Minus,
  Plus,
  Printer,
  Search,
  ShoppingBag,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { ButtonSpinner } from './ui/ButtonSpinner';
import {
  calculateFinalBill,
  calculateItemUnitPrice,
  formatLkr,
} from '../shared/orderLogic';
import type {
  CashShiftRecord,
  Category,
  MenuItem,
  Order,
  OrderChannel,
  PaymentMethod,
  Restaurant,
  SelectedOption,
} from '../shared/types';
import { apiRequest } from '../utils/api';
import { printThermalDocument } from '../utils/thermalPrinter';
import { IosSheet } from './IosSheet';
import { CountBubble } from './ui/CountBubble';

interface CounterCartLine {
  key: string;
  menuItem: MenuItem;
  quantity: number;
  selectedOptions: SelectedOption[];
  notes: string;
}

interface CounterQuickOrderProps {
  restaurant: Restaurant | null;
  categories: Category[];
  menuItems: MenuItem[];
  token: string;
  canSettle: boolean;
  openShift: CashShiftRecord | null;
  onOrderPlaced: (order: Order, message: string) => void;
  onError: (msg: string) => void;
}

export function CounterQuickOrder({
  restaurant,
  categories,
  menuItems,
  token,
  canSettle,
  openShift,
  onOrderPlaced,
  onError,
}: CounterQuickOrderProps) {
  const [selectedCatId, setSelectedCatId] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<CounterCartLine[]>([]);
  const [orderChannel, setOrderChannel] = useState<OrderChannel>('counter_takeaway');
  const [applySc, setApplySc] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [orderNote, setOrderNote] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod | null>(null);
  const [cashTendered, setCashTendered] = useState('');
  const [splitCash, setSplitCash] = useState('');
  const [autoPrint, setAutoPrint] = useState(Boolean(restaurant?.printerConfig?.enabled));
  const [submitting, setSubmitting] = useState(false);

  // Modifier picker sheet state
  const [modItem, setModItem] = useState<MenuItem | null>(null);
  const [modSelectedIds, setModSelectedIds] = useState<Record<string, string[]>>({});
  const [modNote, setModNote] = useState('');

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menuItems.filter((item) => {
      if (selectedCatId !== 'all' && item.categoryId !== selectedCatId) return false;
      if (q && !item.name.toLowerCase().includes(q) && !item.nameSi.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [menuItems, selectedCatId, search]);

  const addLineToCart = (item: MenuItem, options: SelectedOption[], notes = '') => {
    const optKey = options
      .map((o) => o.choiceId)
      .sort()
      .join(',');
    const key = `${item.id}::${optKey}::${notes.trim()}`;
    const currentTotal = cart
      .filter((l) => l.menuItem.id === item.id)
      .reduce((s, l) => s + l.quantity, 0);
    if (typeof item.stockCount === 'number' && currentTotal >= item.stockCount) {
      onError(`Only ${item.stockCount} of ${item.name} left in stock.`);
      return;
    }
    setCart((prev) => {
      const idx = prev.findIndex((l) => l.key === key);
      if (idx !== -1) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        return next;
      }
      return [...prev, { key, menuItem: item, quantity: 1, selectedOptions: options, notes: notes.trim() }];
    });
  };

  const handleTapDish = (item: MenuItem) => {
    if (item.soldOut) return;
    if (item.optionGroups && item.optionGroups.length > 0) {
      const defaults: Record<string, string[]> = {};
      for (const g of item.optionGroups) {
        if (g.required && g.choices.length > 0) {
          defaults[g.id] = [g.choices[0].id];
        } else {
          defaults[g.id] = [];
        }
      }
      setModSelectedIds(defaults);
      setModNote('');
      setModItem(item);
      return;
    }
    addLineToCart(item, []);
  };

  const handleConfirmModifiers = () => {
    if (!modItem) return;
    const chosen: SelectedOption[] = [];
    for (const g of modItem.optionGroups ?? []) {
      const ids = modSelectedIds[g.id] ?? [];
      for (const id of ids) {
        const c = g.choices.find((ch) => ch.id === id);
        if (c) {
          chosen.push({
            groupId: g.id,
            groupName: g.name,
            choiceId: c.id,
            choiceLabel: c.label,
            priceDelta: c.priceDelta,
          });
        }
      }
    }
    addLineToCart(modItem, chosen, modNote);
    setModItem(null);
  };

  const updateQty = (key: string, delta: number) => {
    if (delta > 0) {
      const target = cart.find((l) => l.key === key);
      if (target && typeof target.menuItem.stockCount === 'number') {
        const totalForDish = cart
          .filter((l) => l.menuItem.id === target.menuItem.id)
          .reduce((s, l) => s + l.quantity, 0);
        if (totalForDish >= target.menuItem.stockCount) {
          onError(`Only ${target.menuItem.stockCount} of ${target.menuItem.name} left in stock.`);
          return;
        }
      }
    }
    setCart((prev) =>
      prev
        .map((l) => (l.key === key ? { ...l, quantity: l.quantity + delta } : l))
        .filter((l) => l.quantity > 0),
    );
  };

  const foodSubtotal = cart.reduce(
    (sum, l) => sum + calculateItemUnitPrice(l.menuItem.price, l.selectedOptions) * l.quantity,
    0,
  );

  const scPercent = restaurant?.billingConfig?.serviceChargePercent ?? 0;
  const vatPercent = restaurant?.billingConfig?.vatPercent ?? 0;
  const bill = calculateFinalBill({
    foodSubtotal,
    isRoom: false,
    serviceChargePercent: applySc ? scPercent : 0,
    vatPercent,
  });

  const tenderedNum = Math.max(0, Math.round(Number(cashTendered) || 0));
  const changeDue = payMethod === 'cash' && tenderedNum > 0 ? tenderedNum - bill.grandTotal : 0;
  const splitCashNum = Math.max(0, Math.min(bill.grandTotal, Math.round(Number(splitCash) || 0)));
  const splitCardNum = Math.max(0, bill.grandTotal - splitCashNum);

  const submittingRef = useRef(false);
  const handleSubmitCounterOrder = async () => {
    if (submittingRef.current || !canSettle || !payMethod || cart.length === 0) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const cashPart =
        payMethod === 'card' ? 0 : payMethod === 'split' ? splitCashNum : bill.grandTotal;
      const cardPart = Math.max(0, bill.grandTotal - cashPart);
      const idempotencyKey = `ctr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      const res = await apiRequest<{ order: Order }>('/api/tenant/counter-orders', {
        method: 'POST',
        token,
        body: {
          items: cart.map((l) => ({
            menuItemId: l.menuItem.id,
            quantity: l.quantity,
            selectedOptionIds: l.selectedOptions.map((o) => o.choiceId),
            notes: l.notes,
          })),
          orderChannel,
          customerName: customerName.trim() || undefined,
          customerPhone: customerPhone.trim() || undefined,
          customerNotes: orderNote.trim() || undefined,
          applyServiceCharge: applySc,
          paymentMethod: payMethod,
          cashAmountLkr: cashPart,
          cardAmountLkr: cardPart,
          idempotencyKey,
        },
      });

      if (autoPrint && restaurant) {
        void printThermalDocument(restaurant.printerConfig, {
          kind: 'bill',
          restaurant,
          locationTitle:
            orderChannel === 'counter_takeaway'
              ? customerName.trim()
                ? `Takeaway · ${customerName.trim()}`
                : `Takeaway (${res.order.orderNumber})`
              : customerName.trim()
                ? `Counter · ${customerName.trim()}`
                : `Counter (${res.order.orderNumber})`,
          orders: [res.order],
          bill,
        }).catch(() => {});
      }

      const changeSummary =
        payMethod === 'cash' && changeDue > 0 ? ` · Change due ${formatLkr(changeDue)}` : '';
      onOrderPlaced(
        res.order,
        `${res.order.orderNumber} (${orderChannel === 'counter_takeaway' ? 'Takeaway' : 'Counter'}) sent to Kitchen · Paid ${formatLkr(bill.grandTotal)} (${payMethod.toUpperCase()})${changeSummary}.`,
      );
      setCart([]);
      setCustomerName('');
      setCustomerPhone('');
      setOrderNote('');
      setPayMethod(null);
      setCashTendered('');
      setSplitCash('');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not submit counter order.');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div className="grid lg:grid-cols-12 gap-5 items-start">
      {/* Left: Fast Tap Menu Register */}
      <div className="lg:col-span-7 bg-white border border-black/8 rounded-[22px] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-black flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-[#007AFF]" />
            Walk-In / Counter Menu
          </h2>
          <div className="relative flex-1 sm:flex-initial sm:w-56">
            <Search className="w-3.5 h-3.5 text-[#3C3C43]/50 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search dishes..."
              className="w-full h-9 pl-8 pr-3 rounded-full bg-[#F2F2F7] border border-black/6 text-xs text-black focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
            />
          </div>
        </div>

        {/* Category Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedCatId('all')}
            className={`h-8 px-3.5 rounded-full text-xs font-semibold shrink-0 inline-flex items-center gap-1.5 cursor-pointer transition ${
              selectedCatId === 'all'
                ? 'bg-black text-white'
                : 'bg-[#F2F2F7] text-[#3C3C43] hover:bg-[#E5E5EA]'
            }`}
          >
            All
            <CountBubble count={menuItems.length} tone={selectedCatId === 'all' ? 'inverted' : 'neutral'} />
          </button>
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setSelectedCatId(c.id)}
              className={`h-8 px-3.5 rounded-full text-xs font-semibold shrink-0 cursor-pointer transition ${
                selectedCatId === c.id
                  ? 'bg-black text-white'
                  : 'bg-[#F2F2F7] text-[#3C3C43] hover:bg-[#E5E5EA]'
              }`}
            >
              {c.name}
            </button>
          ))}
        </div>

        {/* Touch Dish Grid */}
        {filteredItems.length === 0 ? (
          <div className="rounded-2xl bg-[#F2F2F7] p-8 text-center text-xs text-[#3C3C43]/70">
            No matching dishes found.
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-[60vh] overflow-y-auto pr-1">
            {filteredItems.map((item) => {
              const inCartQty = cart
                .filter((l) => l.menuItem.id === item.id)
                .reduce((s, l) => s + l.quantity, 0);
              const lowStock =
                typeof item.stockCount === 'number' &&
                item.stockCount > 0 &&
                item.stockCount <= (item.lowStockThreshold ?? 5);
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={item.soldOut}
                  onClick={() => handleTapDish(item)}
                  className={`relative text-left rounded-2xl border p-3 transition flex flex-col justify-between min-h-[96px] cursor-pointer ios-press ${
                    item.soldOut
                      ? 'bg-[#F2F2F7]/50 border-black/5 opacity-50 cursor-not-allowed'
                      : inCartQty > 0
                        ? 'bg-[#007AFF]/[0.06] border-[#007AFF]/40'
                        : 'bg-[#F2F2F7]/60 border-black/8 hover:bg-[#E5E5EA]/70'
                  }`}
                >
                  {inCartQty > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1.5 rounded-full bg-[#007AFF] text-white text-[10px] font-extrabold flex items-center justify-center shadow-xs">
                      {inCartQty}
                    </span>
                  )}
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold text-black line-clamp-2 leading-snug">
                      {item.name}
                    </div>
                    {item.optionGroups && item.optionGroups.length > 0 && (
                      <div className="text-[10px] text-[#007AFF] font-medium">+ Options</div>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-1 pt-2">
                    <span className="text-xs font-extrabold text-black tabular-nums">
                      {formatLkr(item.price)}
                    </span>
                    {item.soldOut ? (
                      <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-[#FF3B30]/15 text-[#FF3B30]">
                        Sold Out
                      </span>
                    ) : typeof item.stockCount === 'number' ? (
                      <span
                        className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full tabular-nums ${
                          lowStock
                            ? 'bg-[#FF9500]/15 text-[#C96A00]'
                            : 'bg-black/6 text-[#3C3C43]'
                        }`}
                      >
                        {item.stockCount} left
                      </span>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Right: Live Ticket, Payment & Change Calculator */}
      <div className="lg:col-span-5 bg-white border border-black/8 rounded-[22px] p-4 sm:p-5 space-y-4">
        {/* Order Channel Toggle */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-full bg-[#F2F2F7]">
          <button
            type="button"
            onClick={() => {
              setOrderChannel('counter_takeaway');
              setApplySc(false);
            }}
            className={`h-8 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition ${
              orderChannel === 'counter_takeaway' ? 'bg-black text-white' : 'text-[#3C3C43]'
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            Takeaway (Parcel)
          </button>
          <button
            type="button"
            onClick={() => {
              setOrderChannel('counter_dine_in');
              setApplySc(scPercent > 0);
            }}
            className={`h-8 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition ${
              orderChannel === 'counter_dine_in' ? 'bg-black text-white' : 'text-[#3C3C43]'
            }`}
          >
            <UtensilsCrossed className="w-3.5 h-3.5" />
            Counter Dine-In
          </button>
        </div>

        {/* Optional Customer Info */}
        <div className="grid grid-cols-2 gap-2">
          <input
            type="text"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            placeholder="Customer name (optional)"
            className="h-9 px-3 rounded-xl bg-[#F2F2F7] border border-black/6 text-xs text-black"
          />
          <input
            type="tel"
            value={customerPhone}
            onChange={(e) => setCustomerPhone(e.target.value)}
            placeholder="Phone / pickup note"
            className="h-9 px-3 rounded-xl bg-[#F2F2F7] border border-black/6 text-xs text-black"
          />
        </div>

        {/* Cart Lines */}
        {cart.length === 0 ? (
          <div className="rounded-2xl bg-[#F2F2F7]/70 p-6 text-center text-xs text-[#3C3C43]/65">
            Tap dishes on the left to build a Walk-In / Takeaway order.
          </div>
        ) : (
          <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
            {cart.map((line) => {
              const unit = calculateItemUnitPrice(line.menuItem.price, line.selectedOptions);
              return (
                <div
                  key={line.key}
                  className="rounded-xl bg-[#F2F2F7]/70 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-black truncate">{line.menuItem.name}</div>
                    {line.selectedOptions.length > 0 && (
                      <div className="text-[10px] text-[#3C3C43]/70 truncate">
                        + {line.selectedOptions.map((o) => o.choiceLabel).join(', ')}
                      </div>
                    )}
                    <div className="text-[11px] font-semibold text-[#3C3C43]/80 tabular-nums">
                      {formatLkr(unit * line.quantity)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => updateQty(line.key, -1)}
                      aria-label={line.quantity === 1 ? `Remove ${line.menuItem.name}` : `Decrease ${line.menuItem.name} quantity`}
                      className="w-7 h-7 rounded-full bg-white border border-black/10 flex items-center justify-center cursor-pointer"
                    >
                      {line.quantity === 1 ? (
                        <Trash2 className="w-3 h-3 text-[#FF3B30]" />
                      ) : (
                        <Minus className="w-3 h-3" />
                      )}
                    </button>
                    <span className="w-5 text-center font-bold tabular-nums">{line.quantity}</span>
                    <button
                      type="button"
                      onClick={() => updateQty(line.key, 1)}
                      aria-label={`Increase ${line.menuItem.name} quantity`}
                      className="w-7 h-7 rounded-full bg-white border border-black/10 flex items-center justify-center cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Kitchen Note */}
        {cart.length > 0 && (
          <input
            type="text"
            value={orderNote}
            onChange={(e) => setOrderNote(e.target.value)}
            placeholder="Kitchen note (e.g. Less spicy, pack gravy separately)"
            className="w-full h-9 px-3 rounded-xl bg-[#F2F2F7] border border-black/6 text-xs text-black"
          />
        )}

        {/* Bill Totals */}
        <div className="rounded-2xl bg-[#F2F2F7] p-3.5 space-y-1.5 text-xs">
          <div className="flex justify-between text-[#3C3C43]/80">
            <span>Subtotal</span>
            <span className="font-semibold tabular-nums">{formatLkr(bill.foodSubtotal)}</span>
          </div>
          {scPercent > 0 && (
            <label className="flex items-center justify-between text-[#3C3C43]/80 cursor-pointer">
              <span className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={applySc}
                  onChange={(e) => setApplySc(e.target.checked)}
                  className="rounded accent-[#007AFF]"
                />
                Service Charge ({scPercent}%)
              </span>
              <span className="font-semibold tabular-nums">{formatLkr(bill.serviceCharge)}</span>
            </label>
          )}
          {bill.vat > 0 && (
            <div className="flex justify-between text-[#3C3C43]/80">
              <span>VAT ({bill.vatPercent}%)</span>
              <span className="font-semibold tabular-nums">{formatLkr(bill.vat)}</span>
            </div>
          )}
          <div className="pt-1.5 border-t border-black/8 flex justify-between text-sm font-extrabold text-black">
            <span>Total Due</span>
            <span className="tabular-nums">{formatLkr(bill.grandTotal)}</span>
          </div>
        </div>

        {/* Payment Method & Change Calculator */}
        {!canSettle ? (
          <div className="rounded-xl bg-[#FF9500]/12 border border-[#FF9500]/25 px-3.5 py-2.5 text-xs font-medium text-[#C96A00]">
            Cashier settlement is disabled in Admin Settings.
          </div>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-[#3C3C43]">
                Select Payment Method <span className="text-[#FF3B30]">*</span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'cash', label: 'Cash' },
                    { id: 'card', label: 'Card' },
                    { id: 'split', label: 'Split' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setPayMethod(opt.id);
                      if (opt.id === 'split' && !splitCash) {
                        setSplitCash(String(Math.round(bill.grandTotal / 2)));
                      }
                    }}
                    className={`h-9 rounded-xl text-xs font-semibold cursor-pointer transition ${
                      payMethod === opt.id
                        ? 'bg-black text-white'
                        : 'bg-[#F2F2F7] text-[#3C3C43] hover:bg-[#E5E5EA]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {payMethod === 'cash' && bill.grandTotal > 0 && (
              <div className="rounded-2xl border border-black/8 p-3 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-semibold text-[#3C3C43]">
                  <span className="inline-flex items-center gap-1">
                    <Banknote className="w-3.5 h-3.5 text-[#15803D]" /> Cash Received (Optional)
                  </span>
                  {tenderedNum > 0 && (
                    <span
                      className={`font-extrabold tabular-nums ${
                        changeDue >= 0 ? 'text-[#15803D]' : 'text-[#FF3B30]'
                      }`}
                    >
                      {changeDue >= 0
                        ? `Change: ${formatLkr(changeDue)}`
                        : `Short: ${formatLkr(Math.abs(changeDue))}`}
                    </span>
                  )}
                </div>
                <input
                  type="number"
                  min={0}
                  value={cashTendered}
                  onChange={(e) => setCashTendered(e.target.value)}
                  placeholder={`e.g. ${bill.grandTotal}`}
                  className="w-full h-9 px-3 rounded-xl bg-[#F2F2F7] border border-black/6 text-xs font-bold tabular-nums"
                />
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCashTendered(String(bill.grandTotal))}
                    className="h-7 px-2.5 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[10px] font-bold cursor-pointer"
                  >
                    Exact
                  </button>
                  {[500, 1000, 2000, 5000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setCashTendered(String(amt))}
                      className="h-7 px-2.5 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[10px] font-bold tabular-nums cursor-pointer"
                    >
                      {amt.toLocaleString()}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {payMethod === 'split' && (
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="block text-[10px] font-semibold text-[#3C3C43]/70 mb-0.5">
                    Cash Paid (LKR)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={bill.grandTotal}
                    value={splitCash}
                    onChange={(e) => setSplitCash(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-[#F2F2F7] border border-black/8 text-xs font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-[#3C3C43]/70 mb-0.5">
                    Card Remainder
                  </label>
                  <div className="h-9 px-3 rounded-xl bg-[#F2F2F7]/70 flex items-center text-xs font-bold tabular-nums">
                    {formatLkr(splitCardNum)}
                  </div>
                </div>
              </div>
            )}

            {(payMethod === 'cash' || payMethod === 'split') && !openShift && (
              <div className="rounded-xl bg-[#FF9500]/12 border border-[#FF9500]/25 px-3 py-2 text-[11px] font-medium text-[#C96A00]">
                Tip: Open a Cash Drawer Shift in the Open Bills tab to track this cash in your drawer count.
              </div>
            )}

            {restaurant?.printerConfig?.enabled && (
              <label className="flex items-center gap-2 text-xs text-[#3C3C43] cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoPrint}
                  onChange={(e) => setAutoPrint(e.target.checked)}
                  className="rounded accent-[#007AFF]"
                />
                <Printer className="w-3.5 h-3.5" />
                Auto-print customer receipt
              </label>
            )}

            <button
              type="button"
              disabled={submitting || cart.length === 0 || !payMethod}
              onClick={() => void handleSubmitCounterOrder()}
              className="w-full h-11 rounded-full bg-[#34C759] hover:bg-[#2DB34E] text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ios-press"
            >
              {submitting ? (
                <>
                  <ButtonSpinner className="w-4 h-4" />
                  <span>Sending to Kitchen...</span>
                </>
              ) : cart.length === 0 ? (
                'Add Dishes to Start'
              ) : !payMethod ? (
                'Select Payment Method'
              ) : (
                `Pay ${formatLkr(bill.grandTotal)} (${payMethod.toUpperCase()}) & Send to Kitchen`
              )}
            </button>
          </div>
        )}
      </div>

      {/* Dish Modifier Picker Sheet */}
      <IosSheet
        open={Boolean(modItem)}
        onClose={() => setModItem(null)}
        ariaLabel="Select Dish Options"
        maxWidthClass="sm:max-w-md"
      >
        {modItem && (
          <div className="p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-black">{modItem.name}</h3>
                <p className="text-xs text-[#3C3C43]/70">Base {formatLkr(modItem.price)}</p>
              </div>
              <button
                type="button"
                onClick={() => setModItem(null)}
                aria-label="Close options modal"
                className="w-8 h-8 rounded-full bg-[#F2F2F7] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 max-h-[50vh] overflow-y-auto pr-1">
              {(modItem.optionGroups ?? []).map((g) => {
                const selected = modSelectedIds[g.id] ?? [];
                return (
                  <div key={g.id} className="space-y-1.5">
                    <div className="text-xs font-bold text-black">
                      {g.name}{' '}
                      {g.required && <span className="text-[#FF3B30] text-[10px]">Required</span>}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {g.choices.map((ch) => {
                        const active = selected.includes(ch.id);
                        return (
                          <button
                            key={ch.id}
                            type="button"
                            onClick={() =>
                              setModSelectedIds((prev) => {
                                const cur = prev[g.id] ?? [];
                                if (g.required) {
                                  return { ...prev, [g.id]: [ch.id] };
                                }
                                return {
                                  ...prev,
                                  [g.id]: active ? cur.filter((x) => x !== ch.id) : [...cur, ch.id],
                                };
                              })
                            }
                            className={`h-8 px-3 rounded-full text-xs font-semibold cursor-pointer ${
                              active ? 'bg-black text-white' : 'bg-[#F2F2F7] text-[#3C3C43]'
                            }`}
                          >
                            {ch.label}
                            {ch.priceDelta > 0 ? ` (+${formatLkr(ch.priceDelta)})` : ''}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
              <input
                type="text"
                value={modNote}
                onChange={(e) => setModNote(e.target.value)}
                placeholder="Special note for this item (optional)"
                className="w-full h-9 px-3 rounded-xl bg-[#F2F2F7] border border-black/6 text-xs"
              />
            </div>
            <button
              type="button"
              onClick={handleConfirmModifiers}
              className="w-full h-11 rounded-full bg-black text-white text-sm font-bold cursor-pointer ios-press"
            >
              Add to Walk-In Order
            </button>
          </div>
        )}
      </IosSheet>
    </div>
  );
}
