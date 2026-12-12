import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Home,
  BedDouble,
  ClipboardList,
  ExternalLink,
  LayoutDashboard,
  Lock,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Settings,
  Trash2,
  Undo2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import {
  canOwnerSwitchServiceMode,
  formatLkr,
  formatLocationTitle,
  formatServiceModeLabel,
  normalizeLocationType,
  normalizeServiceMode,
  normalizeStaffServiceScope,
  resolveEffectiveServiceMode,
  restoreAtScopedIndex,
  splitLocationsByType,
} from '../shared/orderLogic';
import type {
  AuthSession,
  CafeTable,
  Category,
  MenuItem,
  Order,
  OrderStatus,
  Restaurant,
  ServiceLocationType,
  ServiceMode,
  StaffServiceScope,
  StaffUser,
  UserRole,
  WsEvent,
} from '../shared/types';
import { ApiError, apiRequest, useRestaurantSocket } from '../utils/api';
import { AdminSalesAnalytics } from './AdminSalesAnalytics';
import { PushToggleButton } from './PushToggleButton';
import { InPlaceAuthModal } from './InPlaceAuthModal';

interface WorkspaceData {
  restaurant: Restaurant;
  orders: Order[];
  tables: CafeTable[];
  categories: Category[];
  menuItems: MenuItem[];
  staff: StaffUser[];
}

interface QrPreviewData {
  targetUrl: string;
  qrDataUrl: string;
  table: CafeTable;
  restaurantName: string;
}

interface StatusNotice {
  message: string;
  undoLabel?: string;
  onUndo?: () => Promise<void>;
}

interface RestaurantAdminProps {
  session: AuthSession;
  onNavigate: (path: string) => void;
  onLogout: () => void;
  onRefreshSession: (email: string, password: string) => Promise<AuthSession>;
}

type AdminSection = 'overview' | 'menu' | 'tables' | 'orders' | 'settings';

const PHOTO_CHOICES = [
  { label: 'No Photo (Clean Card)', value: '' },
  {
    label: 'Iced Ceylon Cinnamon Latte',
    value: '/src/assets/images/dish_ceylon_iced_latte_1796923876536.jpg',
  },
  {
    label: 'Chicken Kottu Roti',
    value: '/src/assets/images/dish_kottu_roti_1796923873998.jpg',
  },
  {
    label: 'Pol Roti & Lunu Miris',
    value: '/src/assets/images/dish_pol_roti_brunch_1796924156435.jpg',
  },
  {
    label: 'Crispy Egg Hopper',
    value: '/src/assets/images/dish_hoppers_egg_1796924108253.jpg',
  },
  {
    label: 'Passionfruit & Mint Cooler',
    value: '/src/assets/images/dish_passion_mojito_1796923882628.jpg',
  },
  {
    label: 'Kithul Wattalapam',
    value: '/src/assets/images/dish_wattalapam_cake_1796923887130.jpg',
  },
];

export function RestaurantAdmin({
  session,
  onNavigate,
  onLogout,
  onRefreshSession,
}: RestaurantAdminProps) {
  const [section, setSection] = useState<AdminSection>('overview');
  const [data, setData] = useState<WorkspaceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusNotice, setStatusNotice] = useState<StatusNotice | null>(null);
  const [undoBusy, setUndoBusy] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const loadedRestaurantIdRef = useRef<string | null>(null);

  // Category & Menu creation
  const [newCatName, setNewCatName] = useState('');
  const [newCatSi, setNewCatSi] = useState('');
  const [itemFormOpen, setItemFormOpen] = useState(false);
  const [newItemName, setNewItemName] = useState('');
  const [newItemSi, setNewItemSi] = useState('');
  const [newItemDesc, setNewItemDesc] = useState('');
  const [newItemPrice, setNewItemPrice] = useState('850');
  const [newItemCatId, setNewItemCatId] = useState('');
  const [newItemImage, setNewItemImage] = useState('');
  const [newItemPrep, setNewItemPrep] = useState('8');
  const [newItemIngredients, setNewItemIngredients] = useState('');
  const [newItemTags, setNewItemTags] = useState('');
  const [newItemFeatured, setNewItemFeatured] = useState(false);

  // Table & room creation, filter, and QR modal
  const [newLocationType, setNewLocationType] = useState<ServiceLocationType>('table');
  const [newTableNum, setNewTableNum] = useState('');
  const [newTableLabel, setNewTableLabel] = useState('');
  const [newTableSeats, setNewTableSeats] = useState('4');
  const [locationFilter, setLocationFilter] = useState<'all' | ServiceLocationType>('all');
  const [qrPreview, setQrPreview] = useState<QrPreviewData | null>(null);

  // Orders filter & Cancel modal
  const [orderFilter, setOrderFilter] = useState<'all' | OrderStatus>('all');
  const [orderChannelFilter, setOrderChannelFilter] = useState<'all' | ServiceLocationType>('all');
  const [cancelTarget, setCancelTarget] = useState<Order | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  // Settings & Staff forms
  const [settingsForm, setSettingsForm] = useState({
    name: '',
    nameSi: '',
    tagline: '',
    address: '',
    contactPhone: '',
    contactEmail: '',
    openingHours: '',
    logoColor: '#2563EB',
    logoInitials: '',
  });
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffRole, setStaffRole] = useState<UserRole>('kitchen');
  const [staffScope, setStaffScope] = useState<StaffServiceScope>('both');

  const handleApiError = useCallback((err: unknown, fallback: string) => {
    if (err instanceof ApiError && err.status === 401) {
      setSessionExpired(true);
      setAuthModalOpen(true);
      setErrorBanner(
        'Authentication required. Sign in via the Auth popup to keep your unsaved edits.',
      );
      return;
    }
    setErrorBanner(err instanceof Error ? err.message : fallback);
  }, []);

  const loadWorkspace = useCallback(async () => {
    try {
      const res = await apiRequest<WorkspaceData>('/api/tenant/workspace', {
        token: session.token,
      });
      const sameRestaurant = loadedRestaurantIdRef.current === res.restaurant.id;
      setData(res);
      loadedRestaurantIdRef.current = res.restaurant.id;
      if (res.categories.length > 0 && !newItemCatId) {
        setNewItemCatId(res.categories[0].id);
      }
      if (!sameRestaurant) {
        setSettingsForm({
          name: res.restaurant.name,
          nameSi: res.restaurant.nameSi,
          tagline: res.restaurant.tagline,
          address: res.restaurant.address,
          contactPhone: res.restaurant.contactPhone,
          contactEmail: res.restaurant.contactEmail,
          openingHours: res.restaurant.openingHours,
          logoColor: res.restaurant.logoColor,
          logoInitials: res.restaurant.logoInitials,
        });
      }
      setSessionExpired(false);
      setErrorBanner(null);
    } catch (err) {
      handleApiError(err, 'Unable to load workspace.');
    } finally {
      setLoading(false);
    }
  }, [session.token, handleApiError, newItemCatId]);

  useEffect(() => {
    if (
      loadedRestaurantIdRef.current &&
      loadedRestaurantIdRef.current === session.user.restaurantId
    ) {
      return;
    }
    void loadWorkspace();
  }, [session.user.restaurantId, loadWorkspace]);

  const handleWsEvent = useCallback((event: WsEvent) => {
    if (event.type === 'order:created') {
      setData((prev) => {
        if (!prev) return prev;
        if (prev.orders.some((o) => o.id === event.payload.order.id)) return prev;
        return { ...prev, orders: [event.payload.order, ...prev.orders] };
      });
    } else if (event.type === 'order:updated') {
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          orders: prev.orders.map((o) =>
            o.id === event.payload.order.id ? event.payload.order : o,
          ),
        };
      });
    } else if (event.type === 'restaurant:updated') {
      setData((prev) =>
        prev ? { ...prev, restaurant: event.payload.restaurant } : prev,
      );
    }
  }, []);

  useRestaurantSocket({ mode: 'staff', token: session.token }, handleWsEvent);

  const handleRunUndo = async () => {
    if (!statusNotice?.onUndo || undoBusy) return;
    setUndoBusy(true);
    setErrorBanner(null);
    try {
      await statusNotice.onUndo();
    } catch (err) {
      handleApiError(err, 'Unable to undo action.');
    } finally {
      setUndoBusy(false);
    }
  };

  const toggleOpenSwitch = async () => {
    if (!data) return;
    const prevOpen = data.restaurant.isOpen;
    const nextOpen = !prevOpen;
    try {
      const res = await apiRequest<{ restaurant: Restaurant }>('/api/tenant/settings', {
        method: 'PATCH',
        token: session.token,
        body: { isOpen: nextOpen },
      });
      setData((prev) => (prev ? { ...prev, restaurant: res.restaurant } : prev));
      setStatusNotice({
        message: nextOpen
          ? 'Property is now Open for dining & room orders.'
          : 'Property switched to Closed.',
        onUndo: async () => {
          const reverted = await apiRequest<{ restaurant: Restaurant }>(
            '/api/tenant/settings',
            {
              method: 'PATCH',
              token: session.token,
              body: { isOpen: prevOpen },
            },
          );
          setData((prev) =>
            prev ? { ...prev, restaurant: reverted.restaurant } : prev,
          );
          setStatusNotice({
            message: reverted.restaurant.isOpen
              ? 'Restored store status to Open.'
              : 'Restored store status to Closed.',
          });
        },
      });
    } catch (err) {
      handleApiError(err, 'Failed to update status.');
    }
  };

  const handleAddCategory = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ category: Category }>('/api/tenant/categories', {
        method: 'POST',
        token: session.token,
        body: { name: newCatName, nameSi: newCatSi },
      });
      setData((prev) =>
        prev ? { ...prev, categories: [...prev.categories, res.category] } : prev,
      );
      setNewCatName('');
      setNewCatSi('');
      setStatusNotice({ message: `Category "${res.category.name}" added.` });
    } catch (err) {
      handleApiError(err, 'Could not add category.');
    }
  };

  const handleAddItem = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ item: MenuItem }>('/api/tenant/menu-items', {
        method: 'POST',
        token: session.token,
        body: {
          categoryId: newItemCatId || data?.categories[0]?.id,
          name: newItemName,
          nameSi: newItemSi,
          description: newItemDesc,
          price: Number(newItemPrice),
          prepMinutes: Number(newItemPrep),
          imageUrl: newItemImage || undefined,
          featured: newItemFeatured,
          ingredients: newItemIngredients
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          dietaryTags: newItemTags
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        },
      });
      setData((prev) =>
        prev ? { ...prev, menuItems: [...prev.menuItems, res.item] } : prev,
      );
      setNewItemName('');
      setNewItemSi('');
      setNewItemDesc('');
      setNewItemPrice('850');
      setNewItemImage('');
      setNewItemIngredients('');
      setNewItemTags('');
      setNewItemFeatured(false);
      setItemFormOpen(false);
      setStatusNotice({ message: `Menu item "${res.item.name}" published.` });
    } catch (err) {
      handleApiError(err, 'Could not add item.');
    }
  };

  const handleToggleSoldOut = async (item: MenuItem) => {
    const previousSoldOut = item.soldOut;
    try {
      const res = await apiRequest<{ item: MenuItem }>(
        `/api/tenant/menu-items/${encodeURIComponent(item.id)}`,
        {
          method: 'PATCH',
          token: session.token,
          body: { soldOut: !previousSoldOut },
        },
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              menuItems: prev.menuItems.map((m) =>
                m.id === res.item.id ? res.item : m,
              ),
            }
          : prev,
      );
      setStatusNotice({
        message: `"${res.item.name}" marked ${res.item.soldOut ? 'Sold Out' : 'Available'}.`,
        onUndo: async () => {
          const reverted = await apiRequest<{ item: MenuItem }>(
            `/api/tenant/menu-items/${encodeURIComponent(item.id)}`,
            {
              method: 'PATCH',
              token: session.token,
              body: { soldOut: previousSoldOut },
            },
          );
          setData((prev) =>
            prev
              ? {
                  ...prev,
                  menuItems: prev.menuItems.map((m) =>
                    m.id === reverted.item.id ? reverted.item : m,
                  ),
                }
              : prev,
          );
          setStatusNotice({
            message: `Restored "${reverted.item.name}" to ${reverted.item.soldOut ? 'Sold Out' : 'In Stock'}.`,
          });
        },
      });
    } catch (err) {
      handleApiError(err, 'Failed to update item.');
    }
  };

  const handleDeleteItem = async (item: MenuItem) => {
    const deletedIndex = data?.menuItems.findIndex((m) => m.id === item.id) ?? -1;
    const snapshot = { ...item };
    try {
      await apiRequest(`/api/tenant/menu-items/${encodeURIComponent(item.id)}`, {
        method: 'DELETE',
        token: session.token,
      });
      setData((prev) =>
        prev
          ? { ...prev, menuItems: prev.menuItems.filter((m) => m.id !== item.id) }
          : prev,
      );
      setStatusNotice({
        message: `Deleted "${item.name}".`,
        onUndo: async () => {
          const restored = await apiRequest<{ item: MenuItem }>(
            '/api/tenant/menu-items/restore',
            {
              method: 'POST',
              token: session.token,
              body: {
                item: snapshot,
                index: deletedIndex >= 0 ? deletedIndex : undefined,
              },
            },
          );
          setData((prev) =>
            prev
              ? {
                  ...prev,
                  menuItems: restoreAtScopedIndex(
                    prev.menuItems,
                    restored.item,
                    deletedIndex >= 0 ? deletedIndex : undefined,
                  ),
                }
              : prev,
          );
          setStatusNotice({ message: `Restored "${restored.item.name}".` });
        },
      });
    } catch (err) {
      handleApiError(err, 'Failed to delete item.');
    }
  };

  const handleAddTable = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const cleanedCode = newTableNum.trim().toUpperCase();
      const defaultCapacity = newLocationType === 'room' ? 2 : 4;
      const res = await apiRequest<{ table: CafeTable }>('/api/tenant/tables', {
        method: 'POST',
        token: session.token,
        body: {
          number: cleanedCode,
          label:
            newTableLabel.trim() ||
            `${newLocationType === 'room' ? 'Room' : 'Table'} ${cleanedCode}`,
          seats: Number(newTableSeats) || defaultCapacity,
          locationType: newLocationType,
        },
      });
      setData((prev) =>
        prev ? { ...prev, tables: [...prev.tables, res.table] } : prev,
      );
      setNewTableNum('');
      setNewTableLabel('');
      setStatusNotice({
        message: `${formatLocationTitle(res.table.locationType, res.table.number)} created.`,
      });
    } catch (err) {
      handleApiError(err, 'Could not create table or room.');
    }
  };

  const handleOpenQr = async (tableId: string) => {
    try {
      const qr = await apiRequest<QrPreviewData>(
        `/api/tenant/tables/${encodeURIComponent(tableId)}/qr`,
        { token: session.token },
      );
      setQrPreview(qr);
    } catch (err) {
      handleApiError(err, 'Could not generate QR code.');
    }
  };

  const handleRegenerateQr = async (tableId: string) => {
    try {
      const qr = await apiRequest<QrPreviewData>(
        `/api/tenant/tables/${encodeURIComponent(tableId)}/regenerate-qr`,
        { method: 'POST', token: session.token },
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              tables: prev.tables.map((t) => (t.id === qr.table.id ? qr.table : t)),
            }
          : prev,
      );
      setQrPreview(qr);
      setStatusNotice({
        message: `New QR UID generated for ${formatLocationTitle(qr.table.locationType, qr.table.number)}. Previous link is now disabled.`,
      });
    } catch (err) {
      handleApiError(err, 'Could not regenerate QR UID.');
    }
  };

  const handleDeleteTable = async (table: CafeTable) => {
    const deletedIndex = data?.tables.findIndex((t) => t.id === table.id) ?? -1;
    const snapshot = { ...table };
    const locationTitle = formatLocationTitle(table.locationType, table.number);
    try {
      await apiRequest(`/api/tenant/tables/${encodeURIComponent(table.id)}`, {
        method: 'DELETE',
        token: session.token,
      });
      setData((prev) =>
        prev ? { ...prev, tables: prev.tables.filter((t) => t.id !== table.id) } : prev,
      );
      setStatusNotice({
        message: `Removed ${locationTitle}.`,
        onUndo: async () => {
          const restored = await apiRequest<{ table: CafeTable }>(
            '/api/tenant/tables/restore',
            {
              method: 'POST',
              token: session.token,
              body: {
                table: snapshot,
                index: deletedIndex >= 0 ? deletedIndex : undefined,
              },
            },
          );
          setData((prev) =>
            prev
              ? {
                  ...prev,
                  tables: restoreAtScopedIndex(
                    prev.tables,
                    restored.table,
                    deletedIndex >= 0 ? deletedIndex : undefined,
                  ),
                }
              : prev,
          );
          setStatusNotice({
            message: `Restored ${formatLocationTitle(restored.table.locationType, restored.table.number)}.`,
          });
        },
      });
    } catch (err) {
      handleApiError(err, 'Could not delete location.');
    }
  };

  const handleCancelOrder = async () => {
    if (!cancelTarget) return;
    try {
      const res = await apiRequest<{ order: Order }>(
        `/api/tenant/orders/${encodeURIComponent(cancelTarget.id)}/status`,
        {
          method: 'PATCH',
          token: session.token,
          body: { status: 'cancelled', cancelReason },
        },
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              orders: prev.orders.map((o) =>
                o.id === res.order.id ? res.order : o,
              ),
            }
          : prev,
      );
      setCancelTarget(null);
      setCancelReason('');
      setStatusNotice({ message: `Order ${res.order.orderNumber} cancelled.` });
    } catch (err) {
      handleApiError(err, 'Cancel failed.');
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ restaurant: Restaurant }>('/api/tenant/settings', {
        method: 'PATCH',
        token: session.token,
        body: settingsForm,
      });
      setData((prev) => (prev ? { ...prev, restaurant: res.restaurant } : prev));
      setStatusNotice({ message: 'Restaurant settings updated.' });
    } catch (err) {
      handleApiError(err, 'Could not save settings.');
    }
  };

  const handleAddStaff = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ user: StaffUser }>('/api/tenant/staff', {
        method: 'POST',
        token: session.token,
        body: {
          name: staffName,
          email: staffEmail,
          password: staffPassword,
          role: staffRole,
          serviceScope: staffRole === 'restaurant_owner' ? 'both' : staffScope,
        },
      });
      setData((prev) =>
        prev ? { ...prev, staff: [...prev.staff, res.user] } : prev,
      );
      setStaffName('');
      setStaffEmail('');
      setStaffPassword('');
      setStaffScope('both');
      setStatusNotice({ message: `Staff account created for ${res.user.email}.` });
    } catch (err) {
      handleApiError(err, 'Could not add staff.');
    }
  };

  const handleUpdateServiceMode = async (nextMode: ServiceMode) => {
    if (!data) return;
    const prevMode = resolveEffectiveServiceMode(
      data.restaurant.provisionedServiceMode,
      data.restaurant.activeServiceMode,
    );
    if (prevMode === nextMode) return;
    setErrorBanner(null);
    try {
      const res = await apiRequest<{ restaurant: Restaurant }>('/api/tenant/settings', {
        method: 'PATCH',
        token: session.token,
        body: { activeServiceMode: nextMode },
      });
      setData((prev) => (prev ? { ...prev, restaurant: res.restaurant } : prev));
      setStatusNotice({
        message: `Active property mode switched to ${formatServiceModeLabel(nextMode)}.`,
        onUndo: async () => {
          const reverted = await apiRequest<{ restaurant: Restaurant }>(
            '/api/tenant/settings',
            {
              method: 'PATCH',
              token: session.token,
              body: { activeServiceMode: prevMode },
            },
          );
          setData((prev) =>
            prev ? { ...prev, restaurant: reverted.restaurant } : prev,
          );
          setStatusNotice({
            message: `Restored active mode to ${formatServiceModeLabel(prevMode)}.`,
          });
        },
      });
    } catch (err) {
      handleApiError(err, 'Could not change property service mode.');
    }
  };

  const handleUpdateStaffScope = async (
    staffId: string,
    nextScope: StaffServiceScope,
  ) => {
    setErrorBanner(null);
    try {
      const res = await apiRequest<{ user: StaffUser }>(
        `/api/tenant/staff/${encodeURIComponent(staffId)}`,
        {
          method: 'PATCH',
          token: session.token,
          body: { serviceScope: nextScope },
        },
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              staff: prev.staff.map((m) => (m.id === res.user.id ? res.user : m)),
            }
          : prev,
      );
      setStatusNotice({
        message: `Updated ${res.user.name} channel assignment.`,
      });
    } catch (err) {
      handleApiError(err, 'Could not update staff channel.');
    }
  };

  const handleInPlaceAuth = async (email: string, password: string) => {
    const refreshed = await onRefreshSession(email, password);
    setSessionExpired(false);
    setErrorBanner(null);
    setStatusNotice({
      message: `Authenticated as ${refreshed.user.email}. Your edits remain intact.`,
    });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 p-8">
        <div className="max-w-6xl mx-auto h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen bg-slate-50 p-8 flex items-center justify-center">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 text-center space-y-4">
          <p className="text-sm text-slate-700">
            {errorBanner ?? 'Unable to load restaurant workspace.'}
          </p>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="h-9 px-4 rounded-lg bg-slate-950 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Auth</span>
            </button>
            <button
              type="button"
              onClick={() => void loadWorkspace()}
              className="h-9 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Retry
            </button>
          </div>
        </div>
        <InPlaceAuthModal
          open={authModalOpen}
          defaultEmail={session.user.email}
          requiredRole="restaurant_owner"
          sessionExpired={sessionExpired}
          onAuthenticate={handleInPlaceAuth}
          onClose={() => setAuthModalOpen(false)}
        />
      </div>
    );
  }

  const provisionedMode = normalizeServiceMode(data.restaurant.provisionedServiceMode);
  const activeMode = resolveEffectiveServiceMode(
    provisionedMode,
    data.restaurant.activeServiceMode,
  );
  const canSwitchMode = canOwnerSwitchServiceMode(provisionedMode);
  const tablesAllowed = activeMode === 'tables' || activeMode === 'tables_rooms';
  const roomsAllowed = activeMode === 'rooms' || activeMode === 'tables_rooms';

  const effectiveNewLocationType: ServiceLocationType = !roomsAllowed
    ? 'table'
    : !tablesAllowed
      ? 'room'
      : newLocationType;

  const activeOrders = data.orders.filter(
    (o) => o.status !== 'served' && o.status !== 'cancelled',
  );
  const locationSplit = splitLocationsByType(data.tables);
  const visibleTablesList = tablesAllowed ? locationSplit.tables : [];
  const visibleRoomsList = roomsAllowed ? locationSplit.rooms : [];
  const visibleAllLocations = [...visibleTablesList, ...visibleRoomsList];

  const activeLocationKeys = new Set(
    activeOrders.map(
      (o) => `${normalizeLocationType(o.locationType, o.tableNumber)}:${o.tableNumber}`,
    ),
  );
  const todayRevenue = data.orders
    .filter((o) => o.status !== 'cancelled')
    .reduce((sum, o) => sum + o.subtotal, 0);

  const filteredOrders = data.orders.filter((o) => {
    if (orderFilter !== 'all' && o.status !== orderFilter) return false;
    if (
      orderChannelFilter !== 'all' &&
      normalizeLocationType(o.locationType, o.tableNumber) !== orderChannelFilter
    ) {
      return false;
    }
    return true;
  });

  const previewTargetCode =
    activeMode === 'rooms'
      ? visibleRoomsList[0]?.qrCodeToken ?? ''
      : visibleTablesList[0]?.qrCodeToken ?? visibleRoomsList[0]?.qrCodeToken ?? '';

  const locationsNavLabel =
    activeMode === 'tables'
      ? 'Dining Tables'
      : activeMode === 'rooms'
        ? 'Hotel Rooms'
        : 'Tables & Rooms';

  const navItems: Array<{ id: AdminSection; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'menu', label: 'Menu & Prices', icon: UtensilsCrossed },
    { id: 'tables', label: locationsNavLabel, icon: QrCode },
    { id: 'orders', label: 'Order History', icon: ClipboardList },
    { id: 'settings', label: 'Settings & Staff', icon: Settings },
  ];

  return (
    <div className="min-h-screen bg-[#F2F2F7] text-black flex">
      {/* Left iOS Translucent Sidebar (256px) */}
      <aside className="w-64 sticky top-0 h-screen ios-glass border-r-[0.5px] border-[#C6C6C8] hidden lg:flex flex-col justify-between shrink-0 no-print">
        <div>
          <div className="h-16 px-5 border-b-[0.5px] border-[#C6C6C8]/80 flex items-center justify-between">
            <span className="text-[15px] font-bold tracking-[-0.01em] text-black truncate">
              {data.restaurant.name}
            </span>
          </div>

          <nav className="p-3 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`w-full h-10 px-3 rounded-[10px] text-[14px] font-semibold flex items-center gap-2.5 transition-colors cursor-pointer ios-press ${
                    active
                      ? 'bg-[#007AFF]/12 text-[#007AFF]'
                      : 'text-[#3C3C43] hover:bg-[#767680]/10 hover:text-black'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t-[0.5px] border-[#C6C6C8]/80 space-y-2">
          <button
            type="button"
            onClick={() => onNavigate('/kitchen')}
            className="w-full h-9 px-3 rounded-[10px] bg-[#767680]/10 hover:bg-[#767680]/18 text-xs font-semibold text-black text-left cursor-pointer ios-press"
          >
            Open Kitchen Display
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/waiter')}
            className="w-full h-9 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-800 text-left cursor-pointer"
          >
            Open Waiter &amp; Runner
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="w-full h-9 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-600 text-left cursor-pointer"
          >
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-3 sticky top-0 z-20 no-print">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              aria-label="Back to portal"
              className="w-9 h-9 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-700 cursor-pointer shrink-0"
            >
              <Home className="w-4 h-4" />
            </button>
            <div className="text-sm text-slate-500 truncate">
              <span>{data.restaurant.name}</span>
              <span className="mx-1.5">/</span>
              <span className="font-semibold text-slate-950 capitalize">{section}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <PushToggleButton
              mode={{ kind: 'staff', token: session.token, staffRole: 'restaurant_owner' }}
              compact
            />
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              aria-label="Open authentication popup"
              className={`h-9 px-2.5 sm:px-3 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                sessionExpired
                  ? 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>{sessionExpired ? 'Re-auth' : 'Auth'}</span>
            </button>
            <button
              type="button"
              onClick={toggleOpenSwitch}
              className={`h-9 px-2.5 sm:px-3.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                data.restaurant.isOpen
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                  : 'bg-red-50 border-red-300 text-red-800 hover:bg-red-100'
              }`}
            >
              {data.restaurant.isOpen ? 'Store Open' : 'Store Closed'}
            </button>
            <button
              type="button"
              disabled={!previewTargetCode}
              onClick={() =>
                previewTargetCode && onNavigate(`/menu/${data.restaurant.slug}/${previewTargetCode}`)
              }
              className="h-9 px-2.5 sm:px-3.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <span className="hidden sm:inline">Preview Guest Menu</span>
              <span className="sm:hidden">Guest Menu</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        {/* Mobile/Tablet Section Tabs */}
        <div className="lg:hidden bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-2 overflow-x-auto no-print">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                section === item.id
                  ? 'bg-slate-950 text-white'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <main className="p-6 max-w-6xl w-full mx-auto space-y-6 no-print">
          {statusNotice && (
            <div
              role="status"
              className="px-4 py-3 rounded-lg bg-blue-50 border border-blue-200 text-sm text-blue-900 flex items-center justify-between gap-3"
            >
              <span className="min-w-0">{statusNotice.message}</span>
              <div className="flex items-center gap-2 shrink-0">
                {statusNotice.onUndo && (
                  <button
                    type="button"
                    disabled={undoBusy}
                    onClick={handleRunUndo}
                    className="h-8 px-3 rounded-md bg-white border border-blue-300 hover:bg-blue-100 text-xs font-semibold text-blue-800 inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                    <span>{undoBusy ? 'Undoing...' : statusNotice.undoLabel ?? 'Undo'}</span>
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Dismiss banner"
                  onClick={() => setStatusNotice(null)}
                  className="p-1.5 rounded-md hover:bg-blue-100 text-blue-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
          {errorBanner && (
            <div
              role="alert"
              className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 flex items-center justify-between gap-3"
            >
              <span className="min-w-0">{errorBanner}</span>
              <div className="flex items-center gap-2 shrink-0">
                {sessionExpired && (
                  <button
                    type="button"
                    onClick={() => setAuthModalOpen(true)}
                    className="h-8 px-3 rounded-md bg-white border border-red-300 hover:bg-red-100 text-xs font-semibold text-red-800 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>Sign In</span>
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Dismiss error"
                  onClick={() => setErrorBanner(null)}
                  className="p-1.5 rounded-md hover:bg-red-100 text-red-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* OVERVIEW */}
          {section === 'overview' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500">Total Orders</div>
                  <div className="font-mono text-2xl font-bold text-slate-950 mt-1 tabular-nums">
                    {data.orders.length}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500">
                    {activeMode === 'tables'
                      ? 'Active Dining Tables'
                      : activeMode === 'rooms'
                        ? 'Active Hotel Rooms'
                        : 'Active Tables & Rooms'}
                  </div>
                  <div className="font-mono text-2xl font-bold text-blue-600 mt-1 tabular-nums">
                    {activeLocationKeys.size} / {visibleAllLocations.length}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    {activeMode === 'tables'
                      ? `${visibleTablesList.length} tables · Mode: Tables Only`
                      : activeMode === 'rooms'
                        ? `${visibleRoomsList.length} rooms · Mode: Rooms Only`
                        : `${visibleTablesList.length} tables · ${visibleRoomsList.length} rooms`}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500">In Kitchen</div>
                  <div className="font-mono text-2xl font-bold text-amber-600 mt-1 tabular-nums">
                    {activeOrders.length}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500">Order Volume</div>
                  <div className="font-mono text-2xl font-bold text-slate-950 mt-1 tabular-nums">
                    {formatLkr(todayRevenue)}
                  </div>
                </div>
              </div>

              <AdminSalesAnalytics
                orders={data.orders}
                menuItems={data.menuItems}
                categories={data.categories}
                activeServiceMode={activeMode}
                onSwitchToOrders={() => setSection('orders')}
              />

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                  <h2 className="text-sm font-bold text-slate-950">Recent Orders</h2>
                  <button
                    type="button"
                    onClick={() => setSection('orders')}
                    className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                  >
                    View all orders
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="py-3 px-4 font-semibold">Order</th>
                        <th className="py-3 px-4 font-semibold">Location</th>
                        <th className="py-3 px-4 font-semibold">Items</th>
                        <th className="py-3 px-4 font-semibold">Status</th>
                        <th className="py-3 px-4 font-semibold text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.orders.slice(0, 6).map((order) => {
                        const isRoom =
                          normalizeLocationType(order.locationType, order.tableNumber) ===
                          'room';
                        return (
                          <tr key={order.id} className="hover:bg-slate-50">
                            <td className="py-3 px-4 font-mono text-xs font-bold tabular-nums">
                              {order.orderNumber}
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-semibold text-slate-950 tabular-nums">
                                {formatLocationTitle(order.locationType, order.tableNumber)}
                              </div>
                              <div
                                className={`text-[11px] ${
                                  isRoom ? 'text-sky-700' : 'text-slate-500'
                                }`}
                              >
                                {isRoom ? 'Room service' : 'Dining table'}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-xs text-slate-600">
                              {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                            </td>
                            <td className="py-3 px-4 text-xs font-semibold capitalize">
                              {order.status}
                            </td>
                            <td className="py-3 px-4 text-right font-mono text-xs font-bold tabular-nums">
                              {formatLkr(order.subtotal)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {/* MENU & CATEGORIES */}
          {section === 'menu' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <h2 className="text-sm font-bold text-slate-950 mb-3">
                  Menu Categories
                </h2>
                <form onSubmit={handleAddCategory} className="flex flex-wrap gap-3 mb-4">
                  <input
                    type="text"
                    required
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    placeholder="Category name (English)"
                    className="h-10 px-3 rounded-lg border border-slate-300 text-sm flex-1 min-w-[180px]"
                  />
                  <input
                    type="text"
                    value={newCatSi}
                    onChange={(e) => setNewCatSi(e.target.value)}
                    placeholder="සිංහල නම (Optional)"
                    className="h-10 px-3 rounded-lg border border-slate-300 text-sm flex-1 min-w-[180px]"
                  />
                  <button
                    type="submit"
                    className="h-10 px-4 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    Add Category
                  </button>
                </form>

                <div className="flex flex-wrap gap-2">
                  {data.categories.map((cat) => (
                    <div
                      key={cat.id}
                      className="px-3 py-1.5 rounded-lg bg-slate-100 text-xs font-medium text-slate-800 flex items-center gap-2"
                    >
                      <span>{cat.name}</span>
                      {cat.nameSi && (
                        <span className="text-slate-500">· {cat.nameSi}</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
                  <h2 className="text-sm font-bold text-slate-950">
                    Menu Items ({data.menuItems.length})
                  </h2>
                  <button
                    type="button"
                    onClick={() => setItemFormOpen((v) => !v)}
                    className="h-9 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Add Menu Item
                  </button>
                </div>

                {itemFormOpen && (
                  <form
                    onSubmit={handleAddItem}
                    className="p-5 bg-slate-50 border-b border-slate-200 grid sm:grid-cols-2 lg:grid-cols-3 gap-4"
                  >
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Item Name (English)
                      </label>
                      <input
                        type="text"
                        required
                        value={newItemName}
                        onChange={(e) => setNewItemName(e.target.value)}
                        placeholder="e.g. Iced King Coconut Espresso"
                        className="w-full h-10 px-3 rounded-lg bg-white border border-slate-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Sinhala Name (සිංහල)
                      </label>
                      <input
                        type="text"
                        value={newItemSi}
                        onChange={(e) => setNewItemSi(e.target.value)}
                        placeholder="තැඹිලි එස්ප්‍රෙසෝ"
                        className="w-full h-10 px-3 rounded-lg bg-white border border-slate-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Category
                      </label>
                      <select
                        value={newItemCatId}
                        onChange={(e) => setNewItemCatId(e.target.value)}
                        className="w-full h-10 px-3 rounded-lg bg-white border border-slate-300 text-sm"
                      >
                        {data.categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Price (LKR)
                      </label>
                      <input
                        type="number"
                        min={50}
                        required
                        value={newItemPrice}
                        onChange={(e) => setNewItemPrice(e.target.value)}
                        className="w-full h-10 px-3 rounded-lg bg-white border border-slate-300 text-sm tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Prep Minutes
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={60}
                        value={newItemPrep}
                        onChange={(e) => setNewItemPrep(e.target.value)}
                        className="w-full h-10 px-3 rounded-lg bg-white border border-slate-300 text-sm tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Dish Photo
                      </label>
                      <select
                        value={newItemImage}
                        onChange={(e) => setNewItemImage(e.target.value)}
                        className="w-full h-10 px-3 rounded-lg bg-white border border-slate-300 text-sm"
                      >
                        {PHOTO_CHOICES.map((p) => (
                          <option key={p.label} value={p.value}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2 lg:col-span-3">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Description
                      </label>
                      <input
                        type="text"
                        value={newItemDesc}
                        onChange={(e) => setNewItemDesc(e.target.value)}
                        placeholder="Short description shown on Guest menu"
                        className="w-full h-10 px-3 rounded-lg bg-white border border-slate-300 text-sm"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Key Ingredients (Optional — comma-separated, leave blank to hide)
                      </label>
                      <input
                        type="text"
                        value={newItemIngredients}
                        onChange={(e) => setNewItemIngredients(e.target.value)}
                        placeholder="e.g. Alba Cinnamon, Double Espresso, Oat Milk"
                        className="w-full h-10 px-3 rounded-lg bg-white border border-slate-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Tags (Optional — comma-separated)
                      </label>
                      <input
                        type="text"
                        value={newItemTags}
                        onChange={(e) => setNewItemTags(e.target.value)}
                        placeholder="e.g. Vegetarian, Spicy, Chef Pick"
                        className="w-full h-10 px-3 rounded-lg bg-white border border-slate-300 text-sm"
                      />
                    </div>
                    <div className="sm:col-span-2 lg:col-span-3 flex items-center gap-2">
                      <input
                        id="new-item-featured"
                        type="checkbox"
                        checked={newItemFeatured}
                        onChange={(e) => setNewItemFeatured(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 accent-[#007AFF]"
                      />
                      <label
                        htmlFor="new-item-featured"
                        className="text-xs font-semibold text-slate-700 cursor-pointer"
                      >
                        Feature in &ldquo;Most Liked&rdquo; horizontal row at top of menu
                      </label>
                    </div>
                    <div className="sm:col-span-2 lg:col-span-3 flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setItemFormOpen(false)}
                        className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-4 py-2 rounded-lg bg-slate-950 text-white text-xs font-semibold cursor-pointer"
                      >
                        Save Menu Item
                      </button>
                    </div>
                  </form>
                )}

                <div className="divide-y divide-slate-100">
                  {data.menuItems.map((item) => {
                    const cat = data.categories.find((c) => c.id === item.categoryId);
                    return (
                      <div
                        key={item.id}
                        className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-950">
                            {item.name}
                            {item.nameSi && (
                              <span className="font-normal text-slate-500 ml-2">
                                · {item.nameSi}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {cat?.name ?? 'Menu'} ·{' '}
                            <span className="font-mono font-semibold text-slate-800 tabular-nums">
                              {formatLkr(item.price)}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleToggleSoldOut(item)}
                            className={`h-9 px-3 rounded-lg text-xs font-semibold border cursor-pointer ${
                              item.soldOut
                                ? 'bg-red-50 border-red-200 text-red-700'
                                : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                            }`}
                          >
                            {item.soldOut ? 'Sold Out (Tap to Restock)' : 'In Stock'}
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${item.name}`}
                            onClick={() => handleDeleteItem(item)}
                            className="w-9 h-9 rounded-lg border border-slate-200 hover:bg-red-50 hover:text-red-600 flex items-center justify-center text-slate-500 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TABLES & ROOMS QR CODE GENERATOR */}
          {section === 'tables' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h2 className="text-sm font-bold text-slate-950">
                    {activeMode === 'tables'
                      ? 'Add Dining Table & Generate QR Code'
                      : activeMode === 'rooms'
                        ? 'Add Hotel Room & Generate QR Code'
                        : 'Add Table or Room & Generate QR Code'}
                  </h2>
                  <span className="text-xs font-medium text-slate-500">
                    Active Mode: {formatServiceModeLabel(activeMode)}
                    {!canSwitchMode ? ' (Locked)' : ''}
                  </span>
                </div>
                <form
                  onSubmit={(e) => {
                    if (newLocationType !== effectiveNewLocationType) {
                      setNewLocationType(effectiveNewLocationType);
                    }
                    void handleAddTable(e);
                  }}
                  className="flex flex-wrap gap-3"
                >
                  {activeMode === 'tables_rooms' ? (
                    <select
                      aria-label="Location type"
                      value={effectiveNewLocationType}
                      onChange={(e) => {
                        const nextType = e.target.value as ServiceLocationType;
                        setNewLocationType(nextType);
                        if (nextType === 'room' && newTableSeats === '4') {
                          setNewTableSeats('2');
                        } else if (nextType === 'table' && newTableSeats === '2') {
                          setNewTableSeats('4');
                        }
                      }}
                      className="h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-900"
                    >
                      <option value="table">Dining Table</option>
                      <option value="room">Hotel Room</option>
                    </select>
                  ) : (
                    <div className="h-10 px-3 rounded-lg border border-slate-200 bg-slate-100 text-sm font-semibold text-slate-700 inline-flex items-center gap-1.5">
                      {effectiveNewLocationType === 'room' ? (
                        <BedDouble className="w-4 h-4 text-sky-700" />
                      ) : (
                        <UtensilsCrossed className="w-4 h-4 text-blue-700" />
                      )}
                      <span>
                        {effectiveNewLocationType === 'room' ? 'Hotel Room' : 'Dining Table'}
                      </span>
                    </div>
                  )}
                  <input
                    type="text"
                    required
                    value={newTableNum}
                    onChange={(e) => setNewTableNum(e.target.value)}
                    placeholder={
                      effectiveNewLocationType === 'room'
                        ? 'Code (e.g. R202)'
                        : 'Code (e.g. T07)'
                    }
                    className="h-10 px-3 rounded-lg border border-slate-300 text-sm w-40 uppercase"
                  />
                  <input
                    type="text"
                    value={newTableLabel}
                    onChange={(e) => setNewTableLabel(e.target.value)}
                    placeholder={
                      effectiveNewLocationType === 'room'
                        ? 'Room label (e.g. Deluxe Balcony)'
                        : 'Area label (e.g. Rooftop 07)'
                    }
                    className="h-10 px-3 rounded-lg border border-slate-300 text-sm flex-1 min-w-[180px]"
                  />
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={newTableSeats}
                    onChange={(e) => setNewTableSeats(e.target.value)}
                    placeholder={effectiveNewLocationType === 'room' ? 'Guests' : 'Seats'}
                    aria-label={
                      effectiveNewLocationType === 'room' ? 'Guest capacity' : 'Table seats'
                    }
                    className="h-10 px-3 rounded-lg border border-slate-300 text-sm w-24 tabular-nums"
                  />
                  <button
                    type="submit"
                    onClick={() => {
                      if (newLocationType !== effectiveNewLocationType) {
                        setNewLocationType(effectiveNewLocationType);
                      }
                    }}
                    className="h-10 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    {effectiveNewLocationType === 'room' ? 'Create Room' : 'Create Table'}
                  </button>
                </form>
              </div>

              {activeMode === 'tables_rooms' && (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div
                    role="group"
                    aria-label="Filter dining tables and hotel rooms"
                    className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg"
                  >
                    {(
                      [
                        { id: 'all', label: `Separated Zones (${visibleAllLocations.length})` },
                        { id: 'table', label: `Dining Tables (${visibleTablesList.length})` },
                        { id: 'room', label: `Hotel Rooms (${visibleRoomsList.length})` },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setLocationFilter(opt.id)}
                        className={`h-8 px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          locationFilter === opt.id
                            ? 'bg-white text-slate-950 shadow-xs'
                            : 'text-slate-600 hover:text-slate-950'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <span className="text-xs text-slate-500">
                    Tables and rooms are managed in separate operational zones
                  </span>
                </div>
              )}

              {/* Zone 1: Restaurant Dining Tables */}
              {tablesAllowed && (locationFilter === 'all' || locationFilter === 'table') && (
                <section
                  aria-label="Dining Tables Zone"
                  className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
                >
                  <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                        <UtensilsCrossed className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-slate-950">
                          Restaurant Floor · Dining Tables ({visibleTablesList.length})
                        </h3>
                        <p className="text-xs text-slate-500">
                          Served by dining waiters &amp; floor kitchen station
                        </p>
                      </div>
                    </div>
                  </div>

                  {visibleTablesList.length === 0 ? (
                    <p className="text-xs text-slate-500 py-4">
                      No dining tables added yet.
                    </p>
                  ) : (
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {visibleTablesList.map((table) => {
                        const title = formatLocationTitle('table', table.number);
                        return (
                          <div
                            key={table.id}
                            className="bg-slate-50/70 border border-slate-200 rounded-xl p-4 flex flex-col justify-between"
                          >
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-base font-extrabold text-slate-950 tabular-nums">
                                  {title}
                                </span>
                                <span className="text-xs text-slate-500 tabular-nums">
                                  {table.seats} seats
                                </span>
                              </div>
                              <p className="text-xs text-slate-600 mt-1">{table.label}</p>
                              <p className="font-mono text-[11px] text-slate-400 mt-2 truncate">
                                /menu/{data.restaurant.slug}/{table.qrCodeToken}
                              </p>
                            </div>

                            <div className="mt-4 pt-3 border-t border-slate-200/80 flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleOpenQr(table.id)}
                                className="flex-1 h-9 px-3 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <QrCode className="w-3.5 h-3.5" />
                                View / Print QR
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onNavigate(`/menu/${data.restaurant.slug}/${table.qrCodeToken}`)
                                }
                                aria-label={`Open Guest Menu for ${title}`}
                                className="w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer"
                              >
                                <ExternalLink className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteTable(table)}
                                aria-label={`Delete ${title}`}
                                className="w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-red-50 hover:text-red-600 flex items-center justify-center text-slate-500 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {/* Zone 2: Hotel Rooms & Suites */}
              {roomsAllowed && (locationFilter === 'all' || locationFilter === 'room') && (
                <section
                  aria-label="Hotel Rooms Zone"
                  className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
                >
                  <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-lg bg-sky-50 text-sky-700 flex items-center justify-center shrink-0">
                        <BedDouble className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-slate-950">
                          Hotel Wing · Rooms &amp; Suites ({visibleRoomsList.length})
                        </h3>
                        <p className="text-xs text-slate-500">
                          Delivered by room service runners &amp; in-room kitchen station
                        </p>
                      </div>
                    </div>
                  </div>

                  {visibleRoomsList.length === 0 ? (
                    <p className="text-xs text-slate-500 py-4">
                      No hotel rooms added yet.
                    </p>
                  ) : (
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {visibleRoomsList.map((room) => {
                        const title = formatLocationTitle('room', room.number);
                        return (
                          <div
                            key={room.id}
                            className="bg-sky-50/40 border border-sky-200/80 rounded-xl p-4 flex flex-col justify-between"
                          >
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-base font-extrabold text-slate-950 tabular-nums">
                                  {title}
                                </span>
                                <span className="text-xs text-slate-500 tabular-nums">
                                  {room.seats} guests
                                </span>
                              </div>
                              <p className="text-xs text-slate-600 mt-1">{room.label}</p>
                              <p className="font-mono text-[11px] text-slate-400 mt-2 truncate">
                                /menu/{data.restaurant.slug}/{room.qrCodeToken}
                              </p>
                            </div>

                            <div className="mt-4 pt-3 border-t border-sky-200/60 flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleOpenQr(room.id)}
                                className="flex-1 h-9 px-3 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <QrCode className="w-3.5 h-3.5" />
                                View / Print QR
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onNavigate(`/menu/${data.restaurant.slug}/${room.qrCodeToken}`)
                                }
                                aria-label={`Open Guest Menu for ${title}`}
                                className="w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer"
                              >
                                <ExternalLink className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteTable(room)}
                                aria-label={`Delete ${title}`}
                                className="w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-red-50 hover:text-red-600 flex items-center justify-center text-slate-500 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}
            </div>
          )}

          {/* ORDERS & HISTORY */}
          {section === 'orders' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {(['all', 'received', 'preparing', 'ready', 'served', 'cancelled'] as const).map(
                    (st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setOrderFilter(st)}
                        className={`h-9 px-3.5 rounded-lg text-xs font-semibold capitalize cursor-pointer ${
                          orderFilter === st
                            ? 'bg-slate-950 text-white'
                            : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {st}
                      </button>
                    ),
                  )}
                </div>

                {activeMode === 'tables_rooms' && (
                  <div
                    role="group"
                    aria-label="Filter order history by channel"
                    className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg"
                  >
                    {(
                      [
                        { id: 'all', label: 'All Channels' },
                        { id: 'table', label: 'Dining Tables' },
                        { id: 'room', label: 'Hotel Rooms' },
                      ] as const
                    ).map((ch) => (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => setOrderChannelFilter(ch.id)}
                        className={`h-7 px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          orderChannelFilter === ch.id
                            ? 'bg-white text-slate-950 shadow-xs'
                            : 'text-slate-600 hover:text-slate-950'
                        }`}
                      >
                        {ch.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="py-3 px-4 font-semibold">Order</th>
                        <th className="py-3 px-4 font-semibold">Location</th>
                        <th className="py-3 px-4 font-semibold">Items</th>
                        <th className="py-3 px-4 font-semibold">Status</th>
                        <th className="py-3 px-4 font-semibold text-right">Total</th>
                        <th className="py-3 px-4 font-semibold text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredOrders.map((order) => {
                        const isRoom =
                          normalizeLocationType(order.locationType, order.tableNumber) ===
                          'room';
                        return (
                          <tr key={order.id} className="hover:bg-slate-50">
                            <td className="py-3 px-4 font-mono text-xs font-bold tabular-nums">
                              {order.orderNumber}
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-semibold text-slate-950 tabular-nums">
                                {formatLocationTitle(order.locationType, order.tableNumber)}
                              </div>
                              <div
                                className={`text-[11px] ${
                                  isRoom ? 'text-sky-700' : 'text-slate-500'
                                }`}
                              >
                                {isRoom ? 'Room service' : 'Dining table'}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-xs text-slate-700">
                              <div>
                                {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                              </div>
                              {order.cancelReason && (
                                <div className="text-red-600 mt-0.5">
                                  Cancelled: {order.cancelReason}
                                </div>
                              )}
                            </td>
                          <td className="py-3 px-4 text-xs font-semibold capitalize">
                            {order.status}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-xs font-bold tabular-nums">
                            {formatLkr(order.subtotal)}
                          </td>
                          <td className="py-3 px-4 text-right">
                            {order.status !== 'served' && order.status !== 'cancelled' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setCancelTarget(order);
                                  setCancelReason('');
                                }}
                                className="text-xs font-semibold text-red-600 hover:underline cursor-pointer"
                              >
                                Cancel Order
                              </button>
                            )}
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* SETTINGS & STAFF */}
          {section === 'settings' && (
            <div className="space-y-6">
              {/* Property Service Channels Mode Control */}
              <div className="bg-white border border-slate-200 rounded-xl p-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                  <div>
                    <h2 className="text-base font-bold text-slate-950 flex items-center gap-2">
                      {!canSwitchMode && <Lock className="w-4 h-4 text-amber-600" />}
                      Property Service Channels (Tables vs Rooms)
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {canSwitchMode
                        ? 'Your property plan supports both Dining Tables and Hotel Rooms. Choose which channels are active right now.'
                        : `Locked to ${formatServiceModeLabel(provisionedMode)} by TheZeroes Super Admin. Contact platform support to change property type.`}
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-slate-700 shrink-0">
                    Active: {formatServiceModeLabel(activeMode)}
                  </span>
                </div>

                <div
                  role="group"
                  aria-label="Property active service mode"
                  className="grid sm:grid-cols-3 gap-3"
                >
                  {(
                    [
                      {
                        id: 'tables',
                        title: 'Dining Tables Only',
                        desc: 'Restaurant floor tables only. Hotel room ordering disabled.',
                      },
                      {
                        id: 'rooms',
                        title: 'Hotel Rooms Only',
                        desc: 'In-room tray delivery only. Dining tables hidden.',
                      },
                      {
                        id: 'tables_rooms',
                        title: 'Both Tables & Rooms',
                        desc: 'Hybrid resort mode with separated table & room staff.',
                      },
                    ] as const
                  ).map((modeOpt) => {
                    const selected = activeMode === modeOpt.id;
                    const disabled = !canSwitchMode;
                    return (
                      <button
                        key={modeOpt.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => void handleUpdateServiceMode(modeOpt.id)}
                        className={`text-left p-3.5 rounded-lg border transition-colors ${
                          selected
                            ? 'bg-blue-50 border-blue-600 text-slate-950'
                            : 'bg-slate-50 border-slate-200 text-slate-700'
                        } ${
                          disabled
                            ? 'opacity-70 cursor-not-allowed'
                            : 'hover:bg-slate-100 cursor-pointer'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold">{modeOpt.title}</span>
                          {disabled && !selected && <Lock className="w-3.5 h-3.5 text-slate-400" />}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-1">{modeOpt.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid lg:grid-cols-12 gap-6">
                <form
                  onSubmit={handleSaveSettings}
                  className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
                >
                  <h2 className="text-base font-bold text-slate-950">
                    Property Profile &amp; Hours
                  </h2>
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Hotel / Restaurant Name
                      </label>
                      <input
                        type="text"
                        required
                        value={settingsForm.name}
                        onChange={(e) =>
                          setSettingsForm((s) => ({ ...s, name: e.target.value }))
                        }
                        className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Sinhala Name
                      </label>
                      <input
                        type="text"
                        value={settingsForm.nameSi}
                        onChange={(e) =>
                          setSettingsForm((s) => ({ ...s, nameSi: e.target.value }))
                        }
                        className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Tagline
                      </label>
                      <input
                        type="text"
                        value={settingsForm.tagline}
                        onChange={(e) =>
                          setSettingsForm((s) => ({ ...s, tagline: e.target.value }))
                        }
                        className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Contact Phone
                      </label>
                      <input
                        type="text"
                        value={settingsForm.contactPhone}
                        onChange={(e) =>
                          setSettingsForm((s) => ({ ...s, contactPhone: e.target.value }))
                        }
                        className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Opening Hours
                      </label>
                      <input
                        type="text"
                        value={settingsForm.openingHours}
                        onChange={(e) =>
                          setSettingsForm((s) => ({ ...s, openingHours: e.target.value }))
                        }
                        className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Address
                      </label>
                      <input
                        type="text"
                        value={settingsForm.address}
                        onChange={(e) =>
                          setSettingsForm((s) => ({ ...s, address: e.target.value }))
                        }
                        className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    className="h-10 px-5 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    Save Settings
                  </button>
                </form>

                <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                  <div>
                    <h2 className="text-base font-bold text-slate-950">
                      Staff Accounts &amp; Channel Assignment ({data.staff.length})
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Assign chefs and waiters exclusively to Dining Tables, Hotel Rooms, or Both so staff queues never mix.
                    </p>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {data.staff.map((member) => {
                      const memberScope = normalizeStaffServiceScope(member.serviceScope);
                      return (
                        <div
                          key={member.id}
                          className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-950 truncate">
                              {member.name}
                            </div>
                            <div className="font-mono text-slate-500 truncate">
                              {member.email} ·{' '}
                              <span className="capitalize text-blue-700 font-sans font-semibold">
                                {member.role.replace('_', ' ')}
                              </span>
                            </div>
                          </div>

                          {member.role === 'restaurant_owner' ? (
                            <span className="text-[11px] font-semibold text-slate-600 shrink-0">
                              All Active Channels
                            </span>
                          ) : (
                            <select
                              aria-label={`Channel assignment for ${member.name}`}
                              disabled={!canSwitchMode}
                              value={
                                provisionedMode === 'tables'
                                  ? 'tables'
                                  : provisionedMode === 'rooms'
                                    ? 'rooms'
                                    : memberScope
                              }
                              onChange={(e) =>
                                void handleUpdateStaffScope(
                                  member.id,
                                  e.target.value as StaffServiceScope,
                                )
                              }
                              className="h-8 px-2.5 rounded-md border border-slate-300 bg-white text-xs font-semibold text-slate-900 disabled:bg-slate-100 disabled:text-slate-500 shrink-0"
                            >
                              <option value="tables">Dining Tables Only</option>
                              <option value="rooms">Hotel Rooms Only</option>
                              <option value="both">Both Tables &amp; Rooms</option>
                            </select>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <form onSubmit={handleAddStaff} className="pt-4 border-t border-slate-200 space-y-3">
                    <h3 className="text-xs font-bold text-slate-800">Add Kitchen / Waiter User</h3>
                    <input
                      type="text"
                      required
                      value={staffName}
                      onChange={(e) => setStaffName(e.target.value)}
                      placeholder="Staff full name"
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                    />
                    <input
                      type="email"
                      required
                      value={staffEmail}
                      onChange={(e) => setStaffEmail(e.target.value)}
                      placeholder="staff@hotel.lk"
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                    />
                    <div className="grid sm:grid-cols-2 gap-2">
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={staffPassword}
                        onChange={(e) => setStaffPassword(e.target.value)}
                        placeholder="Password (6+)"
                        className="h-10 px-3 rounded-lg border border-slate-300 text-sm"
                      />
                      <select
                        aria-label="New staff role"
                        value={staffRole}
                        onChange={(e) => setStaffRole(e.target.value as UserRole)}
                        className="h-10 px-3 rounded-lg border border-slate-300 text-sm"
                      >
                        <option value="kitchen">Kitchen Staff</option>
                        <option value="waiter">Waiter / Runner</option>
                        <option value="restaurant_owner">Co-Owner</option>
                      </select>
                      <select
                        aria-label="New staff service channel"
                        disabled={!canSwitchMode || staffRole === 'restaurant_owner'}
                        value={
                          staffRole === 'restaurant_owner'
                            ? 'both'
                            : provisionedMode === 'tables'
                              ? 'tables'
                              : provisionedMode === 'rooms'
                                ? 'rooms'
                                : staffScope
                        }
                        onChange={(e) => setStaffScope(e.target.value as StaffServiceScope)}
                        className="sm:col-span-2 h-10 px-3 rounded-lg border border-slate-300 text-sm disabled:bg-slate-100 disabled:text-slate-500"
                      >
                        <option value="both">Both Channels (Tables &amp; Rooms)</option>
                        <option value="tables">Dining Tables Only</option>
                        <option value="rooms">Hotel Rooms Only</option>
                      </select>
                    </div>
                    <button
                      type="submit"
                      className="w-full h-10 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      Create Staff Login
                    </button>
                  </form>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* QR Code Preview & Printable Card Modal */}
      {qrPreview && (() => {
        const qrTitle = formatLocationTitle(
          qrPreview.table.locationType,
          qrPreview.table.number,
        );
        const isRoomQr =
          normalizeLocationType(qrPreview.table.locationType, qrPreview.table.number) ===
          'room';
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`QR Code for ${qrTitle}`}
            className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          >
            <div className="bg-white border border-slate-200 rounded-2xl max-w-sm w-full p-6 text-center">
              <div className="flex items-center justify-between mb-3 no-print">
                <span className="text-xs font-semibold text-slate-500">
                  {isRoomQr ? 'In-Room QR Card' : 'Table QR Tent'}
                </span>
                <button
                  type="button"
                  aria-label="Close QR modal"
                  onClick={() => setQrPreview(null)}
                  className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="border border-slate-200 rounded-xl p-5 bg-white">
                <p className="text-xs font-bold text-blue-600 uppercase tracking-wider">
                  {qrPreview.restaurantName}
                </p>
                <h2 className="text-2xl font-extrabold text-slate-950 mt-1 tabular-nums">
                  {qrTitle}
                </h2>
                <p className="text-xs text-slate-500 mb-4">{qrPreview.table.label}</p>
                <img
                  src={qrPreview.qrDataUrl}
                  alt={`QR code for ${qrPreview.restaurantName} ${qrTitle}`}
                  className="w-52 h-52 mx-auto"
                />
                <p className="text-xs font-semibold text-slate-800 mt-3">
                  {isRoomQr
                    ? 'Scan to view menu & order room service'
                    : 'Scan to view menu & order'}
                </p>
                <p className="font-mono text-[10px] text-slate-400 mt-1 break-all">
                  {qrPreview.targetUrl}
                </p>
                <p className="font-mono text-[11px] font-semibold text-blue-700 mt-1 tabular-nums">
                  UID: {qrPreview.table.qrCodeToken}
                </p>
              </div>

              <div className="mt-4 space-y-2 no-print">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="w-full h-10 px-4 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Printer className="w-4 h-4 shrink-0" />
                  Print QR Card
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void handleRegenerateQr(qrPreview.table.id)}
                    className="h-10 px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-100 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                    Regenerate UID
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQrPreview(null);
                      onNavigate(
                        `/menu/${data.restaurant.slug}/${qrPreview.table.qrCodeToken}`,
                      );
                    }}
                    className="h-10 px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                  >
                    Test Scan
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Cancel Order Reason Modal */}
      {cancelTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Cancel order"
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6">
            <h2 className="text-base font-bold text-slate-950 mb-2">
              Cancel Order {cancelTarget.orderNumber} (
              {formatLocationTitle(cancelTarget.locationType, cancelTarget.tableNumber)})
            </h2>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Cancellation Reason
            </label>
            <input
              type="text"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="e.g. Guest changed table or kitchen out of stock"
              className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm mb-4"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 cursor-pointer"
              >
                Keep Order
              </button>
              <button
                type="button"
                disabled={cancelReason.trim().length < 3}
                onClick={handleCancelOrder}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                Confirm Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      <InPlaceAuthModal
        open={authModalOpen}
        defaultEmail={session.user.email}
        requiredRole="restaurant_owner"
        sessionExpired={sessionExpired}
        onAuthenticate={handleInPlaceAuth}
        onClose={() => setAuthModalOpen(false)}
      />
    </div>
  );
}
