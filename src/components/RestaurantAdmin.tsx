import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AnimatePresence, motion, Reorder, useDragControls } from 'motion/react';
import { startRegistration } from '@simplewebauthn/browser';
import {
  BarChart3,
  BedDouble,
  Bell,
  CheckCheck,
  ChefHat,
  ChevronLeft,
  ClipboardList,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Fingerprint,
  Gamepad2,
  GripVertical,
  Home,
  LayoutDashboard,
  Lock,
  LogOut,
  MessageSquareHeart,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Trophy,
  Undo2,
  Upload,
  Users,
  UtensilsCrossed,
  Wallet,
  X,
} from 'lucide-react';
import { resolveSmartFeaturedItemIds } from '../shared/analytics';
import { playKitchenChime, playWaiterChime } from '../utils/sound';
import { LocalHubTopBanner } from './LocalHubTopBanner';
import {
  canOwnerSwitchServiceMode,
  formatElapsedDuration,
  formatLkr,
  formatLocationTitle,
  formatOrderTimestamp,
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
  CashShiftRecord,
  Category,
  DailyZReport,
  FeedbackStatus,
  GameScoreEntry,
  GuestFeedback,
  LocalSyncGuardState,
  MenuItem,
  MenuOptionGroup,
  Order,
  OrderStatus,
  Restaurant,
  ServiceLocationType,
  ServiceMode,
  StaffServiceScope,
  StaffUser,
  TableRequest,
  ThemePreference,
  UserRole,
  WsEvent,
  ZReportSnapshot,
} from '../shared/types';
import { ApiError, apiRequest, useRestaurantSocket } from '../utils/api';
import { processImageToDataUrl } from '../utils/imageUpload';
import { AdminSalesAnalytics } from './AdminSalesAnalytics';
import { ReservationsPanel } from './ReservationsPanel';
import { AdminGlobalSearch } from './admin/AdminGlobalSearch';
import { AdminOverview, type AdminSectionId } from './admin/AdminOverview';
import { AdminSuggestionsInbox } from './admin/AdminSuggestionsInbox';
import { IosSheet } from './IosSheet';
import { CountBubble } from './ui/CountBubble';
import { InventoryManager } from './InventoryManager';
import { LocalLanSettingsCard } from './LocalLanSettingsCard';
import { LocalPayHereSettingsCard } from './LocalPayHereSettingsCard';
import { LocalSyncGuardModal } from './LocalSyncGuardModal';
import { LocalSyncStatusBadge } from './LocalSyncStatusBadge';
import { isLocalhostBrowser } from '../utils/localHostGate';
import { ZReportPreviewModal } from './ReportPreview';
import { PushToggleButton } from './PushToggleButton';
import { InPlaceAuthModal } from './InPlaceAuthModal';
import { FloatingTopBar } from './ui/FloatingTopBar';
import { IosSwitch } from './ui/IosSwitch';
import { MobileBottomBar, type MobileBottomNavItem } from './ui/MobileBottomBar';
import { SegmentedTabs } from './ui/SegmentedTabs';
import { StudioSidebar, type StudioSidebarItem } from './ui/StudioSidebar';
import { ThemeSwitch } from './ui/ThemeSwitch';
import { AdminWorkspaceSkeleton } from './ui/RoleSkeletons';
import { YoutubeStudioCropModal, type CropRect } from './ui/YoutubeStudioCropModal';
import { CustomDropdown } from './ui/CustomDropdown';
import { Tooltip } from './ui/Tooltip';
import { WebAuthnPasskeyPrompt } from './ui/WebAuthnPasskeyPrompt';
import { StatusBanner } from './ui/StatusBanner';
import { PasswordInput } from './ui/PasswordInput';
import { OpeningHoursPicker } from './ui/OpeningHoursPicker';
import { UniversalProfileMenu } from './ui/UniversalProfileMenu';
import { printThermalDocument } from '../utils/thermalPrinter';
import type { AdminNotification, RoomRateUnit, ThermalPrinterMode } from '../shared/types';

interface WorkspaceData {
  restaurant: Restaurant;
  managedRestaurants?: Array<{ id: string; name: string; slug: string }>;
  orders: Order[];
  tableRequests?: TableRequest[];
  tables: CafeTable[];
  categories: Category[];
  menuItems: MenuItem[];
  staff: StaffUser[];
  feedbacks?: GuestFeedback[];
  adminNotifications?: AdminNotification[];
  localSyncGuard?: LocalSyncGuardState | null;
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
  onSwitchSession?: (nextSession: AuthSession) => void;
  theme: ThemePreference;
  onToggleTheme: (next: ThemePreference) => void;
}

type AdminSection = AdminSectionId;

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

function DragHandleReorderItem<T>({
  value,
  className,
  children,
}: {
  value: T;
  className: string;
  children: (startDrag: (e: React.PointerEvent) => void) => ReactNode;
}) {
  const dragControls = useDragControls();
  return (
    <Reorder.Item
      value={value}
      dragListener={false}
      dragControls={dragControls}
      className={className}
    >
      {children((e) => {
        e.preventDefault();
        dragControls.start(e);
      })}
    </Reorder.Item>
  );
}

export function RestaurantAdmin({
  session,
  onNavigate,
  onLogout,
  onRefreshSession,
  onSwitchSession,
  theme,
  onToggleTheme,
}: RestaurantAdminProps) {
  const [section, setSection] = useState<AdminSection>(() => {
    try {
      const saved = sessionStorage.getItem('tz_tab_admin');
      if (
        saved === 'overview' ||
        saved === 'analytics' ||
        saved === 'menu' ||
        saved === 'tables' ||
        saved === 'orders' ||
        saved === 'suggestions' ||
        saved === 'notifications' ||
        saved === 'settings' ||
        saved === 'security'
      ) {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'overview';
  });

  useEffect(() => {
    try {
      sessionStorage.setItem('tz_tab_admin', section);
    } catch {
      // ignore storage errors
    }
  }, [section]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  // Task-scoped step-up verification (expires after 5m or immediately when switching task scope)
  type AdminSensitiveScope = 'billing' | 'staff' | 'tables' | 'passkeys' | 'security';
  const ADMIN_SCOPE_TTL_MS = 5 * 60 * 1000;
  const [adminScopeUnlock, setAdminScopeUnlock] = useState<{
    scope: AdminSensitiveScope;
    expiresAt: number;
  } | null>(null);
  const [adminStepUp, setAdminStepUp] = useState<{
    scope: AdminSensitiveScope;
    title: string;
    description: string;
    actionLabel: string;
    execute: () => Promise<void>;
  } | null>(null);
  const [adminStepUpPassword, setAdminStepUpPassword] = useState('');
  const [adminStepUpBusy, setAdminStepUpBusy] = useState(false);
  const [adminStepUpError, setAdminStepUpError] = useState<string | null>(null);
  const [showAdminPasswordFallback, setShowAdminPasswordFallback] = useState(false);
  const [adminPasskeys, setAdminPasskeys] = useState<
    Array<{
      id: string;
      label: string;
      deviceType: string;
      backedUp: boolean;
      createdAt: string;
      lastUsedAt: string | null;
    }>
  >([]);
  const [adminPasskeyBusy, setAdminPasskeyBusy] = useState(false);
  const [adminPasskeyLabel, setAdminPasskeyLabel] = useState('');
  const [adminPasskeySearch, setAdminPasskeySearch] = useState('');
  const [adminPasskeyMsg, setAdminPasskeyMsg] = useState<{ text: string; tone: 'info' | 'error' } | null>(null);
  const [adminPasskeysLoaded, setAdminPasskeysLoaded] = useState(false);
  const [passkeyEnrollOpen, setPasskeyEnrollOpen] = useState(false);
  const [passkeyEnrollDismissed, setPasskeyEnrollDismissed] = useState(false);
  const [pwResetBusy, setPwResetBusy] = useState(false);
  const [pwResetMsg, setPwResetMsg] = useState<string | null>(null);
  const [transferTargetEmail, setTransferTargetEmail] = useState('');
  const [transferBusy, setTransferBusy] = useState(false);
  const [transferResult, setTransferResult] = useState<{
    message: string;
    acceptUrl?: string;
  } | null>(null);
  const [deactivateOpen, setDeactivateOpen] = useState(false);
  const [deactivateReason, setDeactivateReason] = useState('');
  const [deactivateConfirmText, setDeactivateConfirmText] = useState('');
  const [deactivateBusy, setDeactivateBusy] = useState(false);
  const [zReportOpen, setZReportOpen] = useState(false);
  const [zReportDate, setZReportDate] = useState(() =>
    new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10),
  );
  const [zReportData, setZReportData] = useState<DailyZReport | null>(null);
  const [zReportSnapshots, setZReportSnapshots] = useState<ZReportSnapshot[]>([]);
  const [previewZReport, setPreviewZReport] = useState<{
    report: DailyZReport;
    savedMeta?: { savedAt: string; trigger: ZReportSnapshot['trigger'] };
  } | null>(null);
  const [zReportBusy, setZReportBusy] = useState(false);
  const [zSnapshotBusy, setZSnapshotBusy] = useState(false);
  const [reconcileShift, setReconcileShift] = useState<CashShiftRecord | null>(null);
  const [reconcileDir, setReconcileDir] = useState<'out' | 'in'>('out');
  const [reconcileAmount, setReconcileAmount] = useState('');
  const [reconcileCategory, setReconcileCategory] = useState('Owner Withdrawal');
  const [reconcileNote, setReconcileNote] = useState('');
  const [reconcileBusy, setReconcileBusy] = useState(false);
  const [adminNotifDrawerOpen, setAdminNotifDrawerOpen] = useState(false);
  const [adminNotifFilter, setAdminNotifFilter] = useState<'all' | 'unread' | 'action'>('all');
  const [adminNotifSearch, setAdminNotifSearch] = useState('');
  const [cancelDecisionBusyId, setCancelDecisionBusyId] = useState<string | null>(null);

  const loadZReport = useCallback(
    async (dateStr: string) => {
      setZReportBusy(true);
      try {
        const [res, archiveRes] = await Promise.all([
          apiRequest<{ report: DailyZReport }>(
            `/api/tenant/z-report?date=${encodeURIComponent(dateStr)}`,
            { token: session.token },
          ),
          apiRequest<{ snapshots: ZReportSnapshot[] }>('/api/tenant/z-reports', {
            token: session.token,
          }).catch(() => ({ snapshots: [] as ZReportSnapshot[] })),
        ]);
        setZReportData(res.report);
        setZReportSnapshots(archiveRes.snapshots ?? []);
      } catch (err) {
        handleApiError(err, 'Could not load End-of-Day Z-Report.');
      } finally {
        setZReportBusy(false);
      }
    },
    [session.token],
  );

  const handleSaveZSnapshot = async () => {
    setZSnapshotBusy(true);
    try {
      await apiRequest('/api/tenant/z-reports/snapshot', {
        method: 'POST',
        token: session.token,
        body: { date: zReportDate },
      });
      setStatusNotice({ message: `Saved Z-Report snapshot for ${zReportDate} to archive.` });
      await loadZReport(zReportDate);
    } catch (err) {
      handleApiError(err, 'Could not save Z-Report snapshot.');
    } finally {
      setZSnapshotBusy(false);
    }
  };

  const downloadAdminZReportCsv = (report: DailyZReport) => {
    const rows = [
      ['Metric', 'Value'],
      ['Date', report.date],
      ['Property', report.restaurantName],
      ['Total Orders', String(report.totalOrders)],
      ['Cancelled Orders', String(report.cancelledOrders)],
      ['Cancelled Value (LKR)', String(report.cancelledValueLkr)],
      ['Settled Bills', String(report.settledBillsCount)],
      ['Food & Beverage (LKR)', String(report.grossFoodLkr)],
      ['Room Charges (LKR)', String(report.roomChargesLkr)],
      ['Service Charge (LKR)', String(report.serviceChargeLkr)],
      ['VAT (LKR)', String(report.vatLkr)],
      ['Grand Total (LKR)', String(report.grandTotalLkr)],
      ['Cash Collected (LKR)', String(report.cashCollectedLkr)],
      ['Card Collected (LKR)', String(report.cardCollectedLkr)],
      ['Open / Unsettled Bills (LKR)', String(report.unsettledOpenLkr)],
    ];
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `z-report-${data?.restaurant.slug ?? 'property'}-${report.date}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleReconcileShiftSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!reconcileShift) return;
    setReconcileBusy(true);
    try {
      await apiRequest(
        `/api/tenant/cash-shifts/${encodeURIComponent(reconcileShift.id)}/reconcile`,
        {
          method: 'POST',
          token: session.token,
          body: {
            direction: reconcileDir,
            amountLkr: Math.max(0, Math.round(Number(reconcileAmount) || 0)),
            category: reconcileCategory.trim() || 'Owner Adjustment',
            note: reconcileNote.trim() || 'Reconciled by Owner',
          },
        },
      );
      setReconcileShift(null);
      setReconcileAmount('');
      setReconcileNote('');
      setStatusNotice({ message: 'Cash shift reconciled and updated in Z-Report.' });
      await loadZReport(zReportDate);
    } catch (err) {
      handleApiError(err, 'Could not reconcile shift.');
    } finally {
      setReconcileBusy(false);
    }
  };
  const hasAdminWebauthn =
    (session.user.passkeyCount ?? 0) > 0 || adminPasskeys.length > 0;

  const loadAdminPasskeys = useCallback(async () => {
    try {
      const res = await apiRequest<{
        passkeys: Array<{
          id: string;
          label: string;
          deviceType: string;
          backedUp: boolean;
          createdAt: string;
          lastUsedAt: string | null;
        }>;
      }>('/api/auth/passkey/list', { token: session.token });
      setAdminPasskeys(res.passkeys ?? []);
    } catch {
      // ignore
    } finally {
      setAdminPasskeysLoaded(true);
    }
  }, [session.token]);

  useEffect(() => {
    void loadAdminPasskeys();
  }, [loadAdminPasskeys]);

  const executeRegisterAdminPasskey = async () => {
    if (typeof window === 'undefined' || !window.PublicKeyCredential) {
      setAdminPasskeyMsg({ text: 'WebAuthn passkeys are not supported in this browser.', tone: 'error' });
      return;
    }
    setAdminPasskeyBusy(true);
    setAdminPasskeyMsg(null);
    try {
      const { options } = await apiRequest<{
        options: Parameters<typeof startRegistration>[0]['optionsJSON'];
      }>('/api/auth/passkey/register-options', {
        method: 'POST',
        token: session.token,
      });
      const regResponse = await startRegistration({ optionsJSON: options });
      const regRes = await apiRequest<{ ok: boolean; passkeyCount: number }>(
        '/api/auth/passkey/register-verify',
        {
          method: 'POST',
          token: session.token,
          body: {
            response: regResponse,
            label: adminPasskeyLabel.trim() || undefined,
          },
        },
      );
      setAdminPasskeyLabel('');
      setAdminPasskeyMsg({ text: 'Google / Device Passkey registered successfully.', tone: 'info' });
      setPasskeyEnrollOpen(false);
      onSwitchSession?.({
        ...session,
        user: { ...session.user, passkeyCount: regRes.passkeyCount },
      });
      await loadAdminPasskeys();
    } catch (err) {
      const raw =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Failed to register passkey.';
      const friendly =
        err instanceof Error &&
        (err.name === 'NotAllowedError' ||
          raw.toLowerCase().includes('timed out') ||
          raw.toLowerCase().includes('not allowed'))
          ? 'Passkey registration was cancelled or timed out. Click Register Passkey to try again.'
          : raw;
      setAdminPasskeyMsg({ text: friendly, tone: 'error' });
    } finally {
      setAdminPasskeyBusy(false);
    }
  };

  const handleRegisterAdminPasskey = () => {
    requireAdminScope(
      'passkeys',
      'Verify to Register Passkey',
      'Confirm your passkey or password before binding a new Google or device passkey.',
      'Continue',
      executeRegisterAdminPasskey,
    );
  };

  const handleDeleteAdminPasskey = (credId: string, label: string) => {
    requireAdminScope(
      'passkeys',
      `Remove "${label}"?`,
      'Confirm your passkey or password to revoke this Google or device passkey.',
      'Remove Passkey',
      async () => {
        setAdminPasskeyBusy(true);
        setAdminPasskeyMsg(null);
        try {
          const delRes = await apiRequest<{ ok: boolean; passkeyCount: number }>(
            `/api/auth/passkey/${encodeURIComponent(credId)}`,
            {
              method: 'DELETE',
              token: session.token,
            },
          );
          setAdminPasskeyMsg({ text: `Passkey "${label}" removed.`, tone: 'info' });
          onSwitchSession?.({
            ...session,
            user: { ...session.user, passkeyCount: delRes.passkeyCount },
          });
          await loadAdminPasskeys();
        } catch (err) {
          setAdminPasskeyMsg({
            text: err instanceof ApiError ? err.message : 'Failed to remove passkey.',
            tone: 'error',
          });
        } finally {
          setAdminPasskeyBusy(false);
        }
      },
    );
  };

  const requireAdminScope = (
    scope: AdminSensitiveScope,
    title: string,
    description: string,
    actionLabel: string,
    execute: () => Promise<void>,
  ) => {
    if (
      adminScopeUnlock &&
      adminScopeUnlock.scope === scope &&
      adminScopeUnlock.expiresAt > Date.now()
    ) {
      void execute();
      return;
    }
    // Switching to a different scope immediately invalidates any prior scope unlock
    setAdminScopeUnlock(null);
    setAdminStepUpPassword('');
    setAdminStepUpError(null);
    setShowAdminPasswordFallback(false);
    setAdminStepUp({ scope, title, description, actionLabel, execute });
  };

  const handleAdminStepUpPasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminStepUp) return;
    setAdminStepUpBusy(true);
    setAdminStepUpError(null);
    try {
      await apiRequest('/api/auth/verify-password', {
        method: 'POST',
        token: session.token,
        body: { password: adminStepUpPassword },
      });
      const current = adminStepUp;
      setAdminScopeUnlock({
        scope: current.scope,
        expiresAt: Date.now() + ADMIN_SCOPE_TTL_MS,
      });
      setAdminStepUp(null);
      setAdminStepUpPassword('');
      setShowAdminPasswordFallback(false);
      await current.execute();
    } catch (err) {
      setAdminStepUpPassword('');
      setAdminStepUpError(
        err instanceof ApiError ? err.message : 'Verification failed.',
      );
    } finally {
      setAdminStepUpBusy(false);
    }
  };
  const [storeCloseConfirmOpen, setStoreCloseConfirmOpen] = useState(false);
  const [data, setData] = useState<WorkspaceData | null>(null);
  const adminNotifications = data?.adminNotifications ?? [];
  const unreadAdminNotifs = adminNotifications.filter((n) => !n.read).length;
  const actionRequiredAdminNotifs = adminNotifications.filter(
    (n) => n.actionRequired && !n.resolved,
  ).length;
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
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [editCatName, setEditCatName] = useState('');
  const [editCatSi, setEditCatSi] = useState('');
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [editItemForm, setEditItemForm] = useState({
    name: '',
    nameSi: '',
    categoryId: '',
    price: '850',
    prepMinutes: '8',
    imageUrl: '',
    description: '',
    ingredients: '',
    dietaryTags: '',
  });
  const [editOptionGroups, setEditOptionGroups] = useState<MenuOptionGroup[]>([]);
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
  const [newRoomRate, setNewRoomRate] = useState('');
  const [newRoomRateUnit, setNewRoomRateUnit] = useState<RoomRateUnit>('per_night');
  const [editingRoom, setEditingRoom] = useState<CafeTable | null>(null);
  const [editLocNumber, setEditLocNumber] = useState('');
  const [editLocSeats, setEditLocSeats] = useState('4');
  const [editRoomLabel, setEditRoomLabel] = useState('');
  const [editRoomRate, setEditRoomRate] = useState('');
  const [editRoomUnit, setEditRoomUnit] = useState<RoomRateUnit>('per_night');
  const [editRoomBusy, setEditRoomBusy] = useState(false);
  const [billingForm, setBillingForm] = useState({
    serviceChargePercent: '0',
    vatPercent: '0',
    applyServiceChargeToRooms: true,
  });
  const [billingBusy, setBillingBusy] = useState(false);
  const [printerForm, setPrinterForm] = useState<{
    enabled: boolean;
    paperWidth: '80mm' | '58mm';
    mode: ThermalPrinterMode;
    bridgeUrl: string;
    autoPrintKot: boolean;
  }>({
    enabled: false,
    paperWidth: '80mm',
    mode: 'browser',
    bridgeUrl: '',
    autoPrintKot: false,
  });
  const [printerBusy, setPrinterBusy] = useState(false);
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
    googleReviewUrl: '',
    wifiSsid: '',
    wifiPassword: '',
    logoColor: '#2563EB',
    logoInitials: '',
    logoUrl: '',
    bannerUrl: '',
  });
  const [pfpEditorSrc, setPfpEditorSrc] = useState<string | null>(null);
  const [pfpOriginalSrc, setPfpOriginalSrc] = useState<string | null>(null);
  const [pfpCropRect, setPfpCropRect] = useState<CropRect | null>(null);
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [pendingNavSection, setPendingNavSection] = useState<AdminSection | null>(null);
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffRole, setStaffRole] = useState<UserRole>('kitchen');
  const [menuSubTab, setMenuSubTab] = useState<'catalog' | 'inventory'>('catalog');
  const [staffScope, setStaffScope] = useState<StaffServiceScope>('both');
  const [confirmRemoveStaff, setConfirmRemoveStaff] = useState<StaffUser | null>(null);
  const [removingStaff, setRemovingStaff] = useState(false);
  const [onboardingBusy, setOnboardingBusy] = useState(false);
  const [gameStandings, setGameStandings] = useState<
    Array<{
      tableNumber: string;
      locationType: ServiceLocationType;
      totalPoints: number;
      wins: number;
      lastPlayer: string;
    }>
  >([]);
  const [gameRecent, setGameRecent] = useState<GameScoreEntry[]>([]);
  const [gamesBusy, setGamesBusy] = useState(false);

  const loadGameLeaderboard = useCallback(async (slug: string) => {
    try {
      const res = await apiRequest<{
        standings?: typeof gameStandings;
        recent?: GameScoreEntry[];
      }>(`/api/public/games/leaderboard/${encodeURIComponent(slug)}`);
      setGameStandings(Array.isArray(res?.standings) ? res.standings : []);
      setGameRecent(Array.isArray(res?.recent) ? res.recent : []);
    } catch {
      // Ignore transient leaderboard load error
    }
  }, []);

  useEffect(() => {
    if (data?.restaurant.slug && section === 'settings') {
      void loadGameLeaderboard(data.restaurant.slug);
    }
  }, [data?.restaurant.slug, section, loadGameLeaderboard]);

  useEffect(() => {
    if (!data?.restaurant) return;
    const bc = data.restaurant.billingConfig;
    setBillingForm({
      serviceChargePercent: String(bc?.serviceChargePercent ?? 0),
      vatPercent: String(bc?.vatPercent ?? 0),
      applyServiceChargeToRooms: bc?.applyServiceChargeToRooms !== false,
    });
  }, [
    data?.restaurant?.id,
    data?.restaurant?.billingConfig?.serviceChargePercent,
    data?.restaurant?.billingConfig?.vatPercent,
    data?.restaurant?.billingConfig?.applyServiceChargeToRooms,
  ]);

  const handleDismissPasskeyEnroll = () => {
    setPasskeyEnrollDismissed(true);
    setPasskeyEnrollOpen(false);
    try {
      localStorage.setItem(
        `tz_pk_prompt:${session.user.id}`,
        JSON.stringify({ token: session.token, skips: 0 }),
      );
      sessionStorage.setItem(`tz_pk_visit:${session.user.id}`, session.token);
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    if (
      !data ||
      !adminPasskeysLoaded ||
      session.user.mustChangePassword ||
      data.restaurant.onboardingCompleted === false ||
      hasAdminWebauthn ||
      passkeyEnrollDismissed
    ) {
      return;
    }
    if (typeof window === 'undefined' || typeof window.PublicKeyCredential === 'undefined') {
      return;
    }
    let shouldPrompt = true;
    try {
      const lsKey = `tz_pk_prompt:${session.user.id}`;
      const ssKey = `tz_pk_visit:${session.user.id}`;
      const raw = localStorage.getItem(lsKey);
      const parsed = raw ? (JSON.parse(raw) as { token?: string; skips?: number }) : null;
      const isNewLogin = !parsed || parsed.token !== session.token;
      if (isNewLogin) {
        shouldPrompt = true;
        sessionStorage.setItem(ssKey, session.token);
      } else {
        const alreadyCountedThisTab = sessionStorage.getItem(ssKey) === session.token;
        if (alreadyCountedThisTab) {
          shouldPrompt = false;
        } else {
          sessionStorage.setItem(ssKey, session.token);
          const nextSkips = (parsed.skips ?? 0) + 1;
          if (nextSkips >= 3) {
            shouldPrompt = true;
            localStorage.setItem(lsKey, JSON.stringify({ token: session.token, skips: 0 }));
          } else {
            shouldPrompt = false;
            localStorage.setItem(lsKey, JSON.stringify({ token: session.token, skips: nextSkips }));
          }
        }
      }
    } catch {
      shouldPrompt = true;
    }
    if (!shouldPrompt) return;
    const timer = window.setTimeout(() => setPasskeyEnrollOpen(true), 250);
    return () => window.clearTimeout(timer);
  }, [
    data,
    adminPasskeysLoaded,
    session.user.id,
    session.user.mustChangePassword,
    session.token,
    hasAdminWebauthn,
    passkeyEnrollDismissed,
  ]);

  useEffect(() => {
    if (!data?.restaurant) return;
    const pc = data.restaurant.printerConfig;
    setPrinterForm({
      enabled: Boolean(pc?.enabled),
      paperWidth: pc?.paperWidth === '58mm' ? '58mm' : '80mm',
      mode: pc?.mode ?? 'browser',
      bridgeUrl: pc?.bridgeUrl ?? '',
      autoPrintKot: Boolean(pc?.autoPrintKot),
    });
  }, [
    data?.restaurant?.id,
    data?.restaurant?.printerConfig?.enabled,
    data?.restaurant?.printerConfig?.paperWidth,
    data?.restaurant?.printerConfig?.mode,
    data?.restaurant?.printerConfig?.bridgeUrl,
    data?.restaurant?.printerConfig?.autoPrintKot,
  ]);

  const isBillingDirty = Boolean(
    data?.restaurant &&
      (String(data.restaurant.billingConfig?.serviceChargePercent ?? 0) !==
        billingForm.serviceChargePercent ||
        String(data.restaurant.billingConfig?.vatPercent ?? 0) !== billingForm.vatPercent ||
        (data.restaurant.billingConfig?.applyServiceChargeToRooms !== false) !==
          billingForm.applyServiceChargeToRooms),
  );

  const isPrinterDirty = Boolean(
    data?.restaurant &&
      (Boolean(data.restaurant.printerConfig?.enabled) !== printerForm.enabled ||
        (data.restaurant.printerConfig?.paperWidth === '58mm' ? '58mm' : '80mm') !==
          printerForm.paperWidth ||
        (data.restaurant.printerConfig?.mode ?? 'browser') !== printerForm.mode ||
        (data.restaurant.printerConfig?.bridgeUrl ?? '') !== printerForm.bridgeUrl ||
        Boolean(data.restaurant.printerConfig?.autoPrintKot) !== printerForm.autoPrintKot),
  );

  const executeSaveBillingConfig = async () => {
    if (!isBillingDirty) return;
    setBillingBusy(true);
    try {
      const res = await apiRequest<{ restaurant: Restaurant }>('/api/tenant/settings', {
        method: 'PATCH',
        token: session.token,
        body: {
          billingConfig: {
            serviceChargePercent: Math.max(0, Math.min(30, Number(billingForm.serviceChargePercent) || 0)),
            vatPercent: Math.max(0, Math.min(35, Number(billingForm.vatPercent) || 0)),
            applyServiceChargeToRooms: billingForm.applyServiceChargeToRooms,
          },
        },
      });
      setData((prev) => (prev ? { ...prev, restaurant: res.restaurant } : prev));
      setStatusNotice({ message: 'Billing, Service Charge & VAT settings saved.' });
    } catch (err) {
      handleApiError(err, 'Could not save billing settings.');
    } finally {
      setBillingBusy(false);
    }
  };

  const handleSaveBillingConfig = (e: FormEvent) => {
    e.preventDefault();
    if (!isBillingDirty) return;
    requireAdminScope(
      'billing',
      'Verify Billing & Tax Change',
      'Confirm your passkey to update Service Charge %, VAT %, or Room Stay billing rules.',
      'Save Billing',
      executeSaveBillingConfig,
    );
  };

  const handleSavePrinterConfig = async (e: FormEvent) => {
    e.preventDefault();
    if (!isPrinterDirty) return;
    setPrinterBusy(true);
    try {
      const res = await apiRequest<{ restaurant: Restaurant }>('/api/tenant/settings', {
        method: 'PATCH',
        token: session.token,
        body: {
          printerConfig: printerForm,
        },
      });
      setData((prev) => (prev ? { ...prev, restaurant: res.restaurant } : prev));
      setStatusNotice({
        message: printerForm.enabled
          ? `Thermal printer enabled (${printerForm.paperWidth}, ${printerForm.mode}).`
          : 'Thermal printer integration disabled.',
      });
    } catch (err) {
      handleApiError(err, 'Could not save thermal printer settings.');
    } finally {
      setPrinterBusy(false);
    }
  };

  const handleTestThermalPrint = async () => {
    if (!data) return;
    try {
      const scPct = Number(billingForm.serviceChargePercent) || 0;
      const vatPct = Number(billingForm.vatPercent) || 0;
      const sc = Math.round(1500 * (scPct / 100));
      const vat = Math.round((1500 + sc) * (vatPct / 100));
      const result = await printThermalDocument(printerForm, {
        kind: 'bill',
        restaurant: data.restaurant,
        locationTitle: 'Test Receipt',
        orders: [],
        bill: {
          foodSubtotal: 1500,
          roomCharge: 0,
          nights: 1,
          subtotal: 1500,
          serviceChargePercent: scPct,
          serviceCharge: sc,
          vatPercent: vatPct,
          vat,
          grandTotal: 1500 + sc + vat,
        },
      });
      setStatusNotice({ message: result.message });
    } catch (err) {
      handleApiError(err, 'Thermal test print failed.');
    }
  };

  const openEditLocation = (loc: CafeTable) => {
    setEditingRoom(loc);
    setEditLocNumber(loc.number);
    setEditRoomLabel(loc.label);
    setEditLocSeats(String(loc.seats));
    setEditRoomRate(String(loc.roomRateLkr ?? 0));
    setEditRoomUnit(loc.roomRateUnit ?? 'per_night');
  };

  const handleSaveEditRoom = (e: FormEvent) => {
    e.preventDefault();
    if (!editingRoom) return;
    const targetLoc = editingRoom;
    const locType = normalizeLocationType(targetLoc.locationType, targetLoc.number);
    requireAdminScope(
      'tables',
      `Edit ${formatLocationTitle(locType, targetLoc.number)}`,
      'Confirm your passkey to update this Table / Room QR details.',
      'Save Changes',
      async () => {
        setEditRoomBusy(true);
        try {
          const res = await apiRequest<{ table: CafeTable }>(
            `/api/tenant/tables/${encodeURIComponent(targetLoc.id)}`,
            {
              method: 'PATCH',
              token: session.token,
              body: {
                number: editLocNumber.trim().toUpperCase(),
                label: editRoomLabel.trim(),
                seats: Math.max(1, Math.min(24, Math.round(Number(editLocSeats) || targetLoc.seats))),
                ...(locType === 'room'
                  ? {
                      roomRateLkr: Math.max(0, Math.round(Number(editRoomRate) || 0)),
                      roomRateUnit: editRoomUnit,
                    }
                  : {}),
              },
            },
          );
          setData((prev) =>
            prev
              ? {
                  ...prev,
                  tables: prev.tables.map((t) => (t.id === res.table.id ? res.table : t)),
                }
              : prev,
          );
          setEditingRoom(null);
          setStatusNotice({
            message: `Updated ${formatLocationTitle(res.table.locationType, res.table.number)}.`,
          });
        } catch (err) {
          handleApiError(err, 'Could not update QR location.');
        } finally {
          setEditRoomBusy(false);
        }
      },
    );
  };

  const handleToggleGames = async (next: boolean) => {
    setGamesBusy(true);
    try {
      const res = await apiRequest<{ restaurant: Restaurant }>('/api/tenant/settings', {
        method: 'PATCH',
        token: session.token,
        body: { gamesEnabled: next },
      });
      setData((prev) => (prev ? { ...prev, restaurant: res.restaurant } : prev));
      setStatusNotice({
        message: next ? 'Table Games enabled in Guest Table Hub.' : 'Table Games hidden from Guest Table Hub.',
      });
    } catch (err) {
      handleApiError(err, 'Could not update Table Games setting.');
    } finally {
      setGamesBusy(false);
    }
  };

  const handleResetGameLeaderboard = async () => {
    setGamesBusy(true);
    try {
      await apiRequest('/api/tenant/games/leaderboard', {
        method: 'DELETE',
        token: session.token,
      });
      setGameStandings([]);
      setGameRecent([]);
      setStatusNotice({ message: 'Table Games scoreboard cleared.' });
    } catch (err) {
      handleApiError(err, 'Could not reset Table Games scoreboard.');
    } finally {
      setGamesBusy(false);
    }
  };

  const handleApiError = useCallback((err: unknown, fallback: string) => {
    if (err instanceof ApiError && err.status === 401) {
      if (err.message.toLowerCase().includes('inactive or missing')) {
        setErrorBanner(
          `${err.message} Please contact your Property Owner or Super Admin for more information.`,
        );
        return;
      }
      setSessionExpired(true);
      setAuthModalOpen(true);
      setErrorBanner(
        'Authentication required. Sign in via the Auth popup to keep your unsaved edits.',
      );
      return;
    }
    setErrorBanner(err instanceof Error ? err.message : fallback);
  }, []);

  const seenAdminOrderIdsRef = useRef<Set<string> | null>(null);
  const loadWorkspace = useCallback(async () => {
    try {
      const res = await apiRequest<WorkspaceData>('/api/tenant/workspace', {
        token: session.token,
      });
      const incomingAdminIds = new Set(
        res.orders.filter((o) => o.status === 'received').map((o) => o.id),
      );
      if (seenAdminOrderIdsRef.current !== null) {
        let hasNew = false;
        for (const id of incomingAdminIds) {
          if (!seenAdminOrderIdsRef.current.has(id)) {
            hasNew = true;
            break;
          }
        }
        if (hasNew) playKitchenChime();
      }
      seenAdminOrderIdsRef.current = incomingAdminIds;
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
          googleReviewUrl: res.restaurant.googleReviewUrl ?? '',
          wifiSsid: res.restaurant.wifiSsid ?? '',
          wifiPassword: res.restaurant.wifiPassword ?? '',
          logoColor: res.restaurant.logoColor,
          logoInitials: res.restaurant.logoInitials,
          logoUrl: res.restaurant.logoUrl ?? '',
          bannerUrl: res.restaurant.bannerUrl ?? '',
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

  const didMountSectionSyncRef = useRef(false);
  useEffect(() => {
    if (!didMountSectionSyncRef.current) {
      didMountSectionSyncRef.current = true;
      return;
    }
    void loadWorkspace();
  }, [section, loadWorkspace]);

  useEffect(() => {
    if (
      loadedRestaurantIdRef.current &&
      loadedRestaurantIdRef.current === session.user.restaurantId
    ) {
      return;
    }
    void loadWorkspace();
  }, [session.user.restaurantId, loadWorkspace]);

  useEffect(() => {
    if (typeof window !== 'undefined' && !window.history.state?.adminSection) {
      window.history.replaceState({ adminSection: 'overview' }, '');
    }
    const onPopState = (e: PopStateEvent) => {
      const next = (e.state as { adminSection?: AdminSection } | null)?.adminSection;
      if (next) {
        setSection(next);
      } else {
        setSection('overview');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const isProfileDirty = Boolean(
    data &&
      isEditingProfile &&
      (settingsForm.name !== data.restaurant.name ||
        settingsForm.nameSi !== data.restaurant.nameSi ||
        settingsForm.tagline !== data.restaurant.tagline ||
        settingsForm.address !== data.restaurant.address ||
        settingsForm.contactPhone !== data.restaurant.contactPhone ||
        settingsForm.openingHours !== data.restaurant.openingHours ||
        settingsForm.googleReviewUrl !== (data.restaurant.googleReviewUrl ?? '') ||
        settingsForm.wifiSsid !== (data.restaurant.wifiSsid ?? '') ||
        settingsForm.wifiPassword !== (data.restaurant.wifiPassword ?? '') ||
        settingsForm.logoUrl !== (data.restaurant.logoUrl ?? '')),
  );

  const performNavigateSection = useCallback(
    (next: AdminSection) => {
      if (next === section) return;
      if (typeof window !== 'undefined') {
        if (next === 'overview') {
          window.history.replaceState({ adminSection: 'overview' }, '');
        } else if (section === 'overview') {
          window.history.pushState({ adminSection: next }, '');
        } else {
          window.history.replaceState({ adminSection: next }, '');
        }
      }
      setSection(next);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [section],
  );

  const navigateSection = useCallback(
    (next: AdminSection) => {
      if (next === section) return;
      if (isProfileDirty) {
        setPendingNavSection(next);
        return;
      }
      performNavigateSection(next);
    },
    [section, isProfileDirty, performNavigateSection],
  );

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
    } else if (event.type === 'table_request:created') {
      setData((prev) => {
        if (!prev) return prev;
        const list = prev.tableRequests ?? [];
        if (list.some((r) => r.id === event.payload.request.id)) return prev;
        return { ...prev, tableRequests: [event.payload.request, ...list] };
      });
    } else if (event.type === 'table_request:resolved') {
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          tableRequests: (prev.tableRequests ?? []).map((r) =>
            r.id === event.payload.request.id ? event.payload.request : r,
          ),
        };
      });
    } else if (event.type === 'feedback:created') {
      setData((prev) => {
        if (!prev) return prev;
        const list = prev.feedbacks ?? [];
        if (list.some((f) => f.id === event.payload.feedback.id)) return prev;
        return { ...prev, feedbacks: [event.payload.feedback, ...list] };
      });
    } else if (event.type === 'feedback:updated') {
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          feedbacks: (prev.feedbacks ?? []).map((f) =>
            f.id === event.payload.feedback.id ? event.payload.feedback : f,
          ),
        };
      });
    } else if (event.type === 'feedback:deleted') {
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          feedbacks: (prev.feedbacks ?? []).filter(
            (f) => f.id !== event.payload.feedbackId,
          ),
        };
      });
    } else if (event.type === 'staff:verified') {
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          staff: prev.staff.map((s) =>
            s.id === event.payload.user.id ? event.payload.user : s,
          ),
        };
      });
      setStatusNotice({
        message: `${event.payload.user.name} (${event.payload.user.email}) confirmed their email address.`,
      });
    } else if (event.type === 'admin_notification:created') {
      const notif = event.payload.notification;
      setData((prev) => {
        if (!prev) return prev;
        const existing = prev.adminNotifications ?? [];
        return {
          ...prev,
          adminNotifications: [notif, ...existing.filter((n) => n.id !== notif.id)],
        };
      });
      playWaiterChime();
      setStatusNotice({ message: `${notif.title}: ${notif.message}` });
    }
  }, []);

  useRestaurantSocket({ mode: 'staff', token: session.token }, handleWsEvent, () => {
    void loadWorkspace();
  });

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

  const toggleOpenSwitch = async (skipConfirm = false) => {
    if (!data) return;
    const prevOpen = data.restaurant.isOpen;
    const nextOpen = !prevOpen;
    const activeCount = data.orders.filter(
      (o) => o.status !== 'served' && o.status !== 'cancelled',
    ).length;
    if (!skipConfirm && !nextOpen && activeCount > 0) {
      setStoreCloseConfirmOpen(true);
      return;
    }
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
          : activeCount > 0
            ? `Property switched to Closed · ${activeCount} active order(s) can still be finished in KDS & Waiter.`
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

  const openEditCategory = (cat: Category) => {
    setEditingCategory(cat);
    setEditCatName(cat.name);
    setEditCatSi(cat.nameSi ?? '');
  };

  const handleSaveEditCategory = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingCategory) return;
    try {
      const res = await apiRequest<{ category: Category }>(
        `/api/tenant/categories/${encodeURIComponent(editingCategory.id)}`,
        {
          method: 'PATCH',
          token: session.token,
          body: { name: editCatName, nameSi: editCatSi },
        },
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              categories: prev.categories.map((c) =>
                c.id === res.category.id ? res.category : c,
              ),
            }
          : prev,
      );
      setEditingCategory(null);
      setStatusNotice({ message: `Category "${res.category.name}" updated.` });
    } catch (err) {
      handleApiError(err, 'Could not update category.');
    }
  };

  const handleDeleteCategory = async (cat: Category) => {
    try {
      await apiRequest(`/api/tenant/categories/${encodeURIComponent(cat.id)}`, {
        method: 'DELETE',
        token: session.token,
      });
      setData((prev) =>
        prev
          ? { ...prev, categories: prev.categories.filter((c) => c.id !== cat.id) }
          : prev,
      );
      setEditingCategory(null);
      setStatusNotice({ message: `Category "${cat.name}" deleted.` });
    } catch (err) {
      handleApiError(err, 'Could not delete category.');
    }
  };

  const handleReorderCategories = (nextCategories: Category[]) => {
    setData((prev) => (prev ? { ...prev, categories: nextCategories } : prev));
    void apiRequest('/api/tenant/categories/reorder', {
      method: 'PUT',
      token: session.token,
      body: { orderedIds: nextCategories.map((c) => c.id) },
    }).catch(() => {});
  };

  const handleReorderItems = (nextItems: MenuItem[]) => {
    setData((prev) => (prev ? { ...prev, menuItems: nextItems } : prev));
    void apiRequest('/api/tenant/menu-items/reorder', {
      method: 'PUT',
      token: session.token,
      body: { orderedIds: nextItems.map((m) => m.id) },
    }).catch(() => {});
  };

  const openEditItem = (item: MenuItem) => {
    setEditingItem(item);
    setEditItemForm({
      name: item.name,
      nameSi: item.nameSi ?? '',
      categoryId: item.categoryId,
      price: String(item.price),
      prepMinutes: String(item.prepMinutes),
      imageUrl: item.imageUrl ?? '',
      description: item.description ?? '',
      ingredients: (item.ingredients ?? []).join(', '),
      dietaryTags: (item.dietaryTags ?? []).join(', '),
    });
    setEditOptionGroups(
      (item.optionGroups ?? []).map((g) => ({
        ...g,
        choices: g.choices.map((c) => ({ ...c })),
      })),
    );
  };

  const handleSaveEditItem = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;
    try {
      const res = await apiRequest<{ item: MenuItem }>(
        `/api/tenant/menu-items/${encodeURIComponent(editingItem.id)}`,
        {
          method: 'PATCH',
          token: session.token,
          body: {
            name: editItemForm.name,
            nameSi: editItemForm.nameSi || undefined,
            categoryId: editItemForm.categoryId,
            price: Number(editItemForm.price),
            prepMinutes: Number(editItemForm.prepMinutes),
            imageUrl: editItemForm.imageUrl || undefined,
            description: editItemForm.description,
            ingredients: editItemForm.ingredients
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
            dietaryTags: editItemForm.dietaryTags
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
            optionGroups: editOptionGroups
              .map((g) => ({
                ...g,
                name: g.name.trim(),
                choices: g.choices
                  .map((c) => ({
                    ...c,
                    label: c.label.trim(),
                    priceDelta: Math.max(0, Math.round(Number(c.priceDelta) || 0)),
                  }))
                  .filter((c) => c.label.length > 0),
              }))
              .filter((g) => g.name.length > 0 && g.choices.length > 0),
          },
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
      setEditingItem(null);
      setStatusNotice({ message: `Updated "${res.item.name}".` });
    } catch (err) {
      handleApiError(err, 'Could not update menu item.');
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

  const executeAddTable = async () => {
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
          ...(newLocationType === 'room' && Number(newRoomRate) > 0
            ? {
                roomRateLkr: Math.round(Number(newRoomRate)),
                roomRateUnit: newRoomRateUnit,
              }
            : {}),
        },
      });
      setData((prev) =>
        prev ? { ...prev, tables: [...prev.tables, res.table] } : prev,
      );
      setNewTableNum('');
      setNewTableLabel('');
      setNewRoomRate('');
      setStatusNotice({
        message: `${formatLocationTitle(res.table.locationType, res.table.number)} created.`,
      });
    } catch (err) {
      handleApiError(err, 'Could not create table or room.');
    }
  };

  const handleAddTable = (e: FormEvent) => {
    e.preventDefault();
    requireAdminScope(
      'tables',
      'Verify QR / Location Creation',
      'Verify once to manage Tables, Rooms & QR codes for the next 5 minutes.',
      'Create QR',
      executeAddTable,
    );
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

  const handleDeleteTable = (table: CafeTable) => {
    const deletedIndex = data?.tables.findIndex((t) => t.id === table.id) ?? -1;
    const snapshot = { ...table };
    const locationTitle = formatLocationTitle(table.locationType, table.number);
    requireAdminScope(
      'tables',
      `Remove ${locationTitle}?`,
      'Confirm your passkey to delete this Table/Room and invalidate its QR code.',
      'Delete QR',
      async () => {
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
      },
    );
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
      setIsEditingProfile(false);
      setStatusNotice({ message: 'Restaurant settings updated.' });
    } catch (err) {
      handleApiError(err, 'Could not save settings.');
    }
  };

  const executeAddStaff = async () => {
    try {
      const res = await apiRequest<{ user: StaffUser; emailSent?: boolean; emailError?: string }>('/api/tenant/staff', {
        method: 'POST',
        token: session.token,
        body: {
          name: staffName,
          email: staffEmail,
          password: staffPassword,
          role: staffRole,
          serviceScope:
            staffRole === 'restaurant_owner' || staffRole === 'cashier' ? 'both' : staffScope,
        },
      });
      setData((prev) =>
        prev ? { ...prev, staff: [...prev.staff, res.user] } : prev,
      );
      setStaffName('');
      setStaffEmail('');
      setStaffPassword('');
      setStaffScope('both');
      setStatusNotice({
        message: res.emailSent
          ? `Invitation sent to ${res.user.email}. Account is pending email confirmation.`
          : `Account created for ${res.user.email} (Pending confirmation${res.emailError ? `: ${res.emailError}` : ''}).`,
      });
    } catch (err) {
      handleApiError(err, 'Could not add staff.');
    }
  };

  const handleAddStaff = (e: FormEvent) => {
    e.preventDefault();
    requireAdminScope(
      'staff',
      'Verify Staff Account Creation',
      `Confirm your passkey to invite ${staffEmail || 'a new staff member'}.`,
      'Create Staff',
      executeAddStaff,
    );
  };

  const handleResendStaffVerify = async (member: StaffUser) => {
    try {
      const res = await apiRequest<{ ok: boolean; error?: string }>(
        `/api/tenant/staff/${encodeURIComponent(member.id)}/resend-verify`,
        { method: 'POST', token: session.token },
      );
      setStatusNotice({
        message: res.ok
          ? `Verification link resent to ${member.email}.`
          : `Could not send email to ${member.email}: ${res.error ?? 'Check Resend configuration.'}`,
      });
    } catch (err) {
      handleApiError(err, 'Could not resend verification email.');
    }
  };

  const handleRemoveStaff = (member: StaffUser) => {
    requireAdminScope(
      'staff',
      `Remove ${member.name}?`,
      `Confirm your passkey to revoke access for ${member.email}.`,
      'Remove Staff',
      async () => {
        try {
          await apiRequest(`/api/tenant/staff/${encodeURIComponent(member.id)}`, {
            method: 'DELETE',
            token: session.token,
          });
          setData((prev) =>
            prev ? { ...prev, staff: prev.staff.filter((s) => s.id !== member.id) } : prev,
          );
          setStatusNotice({ message: `Removed ${member.name} (${member.email}).` });
        } catch (err) {
          handleApiError(err, 'Could not remove staff account.');
        }
      },
    );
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
    return <AdminWorkspaceSkeleton />;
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
        <IosSheet
        open={Boolean(adminStepUp)}
        onClose={() => {
          if (!adminStepUpBusy) {
            setAdminStepUp(null);
            setAdminStepUpPassword('');
            setAdminStepUpError(null);
            setShowAdminPasswordFallback(false);
          }
        }}
        ariaLabel="Verify Sensitive Admin Action"
        maxWidthClass="sm:max-w-sm"
      >
        {adminStepUp && (
          <form onSubmit={handleAdminStepUpPasswordSubmit} className="px-6 pt-3 pb-6 sm:p-6 space-y-4">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-[#007AFF]/12 text-[#007AFF] flex items-center justify-center">
              <Lock className="w-6 h-6" />
            </div>
            <div className="text-center space-y-1">
              <h2 className="text-lg font-bold tracking-tight text-black">
                {adminStepUp.title}
              </h2>
              <p className="text-xs text-[#3C3C43]/75 leading-relaxed">
                {adminStepUp.description}
              </p>
            </div>

            {adminStepUpError && (
              <div className="rounded-2xl bg-[#FF3B30]/10 border border-[#FF3B30]/20 px-3.5 py-2 text-center text-xs text-[#FF3B30] font-medium">
                {adminStepUpError}
              </div>
            )}

            {hasAdminWebauthn && (
              <div className="space-y-2.5">
                <WebAuthnPasskeyPrompt
                  token={session.token}
                  label={adminStepUpBusy ? 'Confirming...' : `Passkey · ${adminStepUp.actionLabel}`}
                  onVerified={async (updated) => {
                    const current = adminStepUp;
                    onSwitchSession?.(updated);
                    setAdminScopeUnlock({
                      scope: current.scope,
                      expiresAt: Date.now() + ADMIN_SCOPE_TTL_MS,
                    });
                    setAdminStepUp(null);
                    setAdminStepUpPassword('');
                    setShowAdminPasswordFallback(false);
                    await current.execute();
                  }}
                  onError={(msg) => setAdminStepUpError(msg)}
                />
                {!showAdminPasswordFallback && (
                  <button
                    type="button"
                    onClick={() => setShowAdminPasswordFallback(true)}
                    className="w-full text-center text-[11px] font-medium text-[#3C3C43]/65 hover:text-black cursor-pointer"
                  >
                    Use account password instead
                  </button>
                )}
              </div>
            )}

            {(!hasAdminWebauthn || showAdminPasswordFallback) && (
              <PasswordInput
                required
                autoFocus
                value={adminStepUpPassword}
                onChange={(e) => setAdminStepUpPassword(e.target.value)}
                placeholder="Enter your Admin account password"
                className="w-full h-11 px-3.5 rounded-xl border border-black/15 bg-white text-sm text-black focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            )}

            <div className={hasAdminWebauthn && !showAdminPasswordFallback ? 'pt-1' : 'grid grid-cols-2 gap-2.5 pt-1'}>
              <button
                type="button"
                disabled={adminStepUpBusy}
                onClick={() => {
                  setAdminStepUp(null);
                  setAdminStepUpPassword('');
                  setAdminStepUpError(null);
                  setShowAdminPasswordFallback(false);
                }}
                className="w-full h-11 rounded-full bg-[#767680]/12 hover:bg-[#767680]/20 text-black text-sm font-semibold transition-colors cursor-pointer ios-press"
              >
                Cancel
              </button>
              {(!hasAdminWebauthn || showAdminPasswordFallback) && (
                <button
                  type="submit"
                  disabled={adminStepUpBusy}
                  className="h-11 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 ios-press"
                >
                  {adminStepUpBusy ? 'Verifying...' : adminStepUp.actionLabel}
                </button>
              )}
            </div>
          </form>
        )}
      </IosSheet>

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
  if (data.localSyncGuard?.isLocalHub && data.localSyncGuard.isFreshLocalSeed) {
    return (
      <LocalSyncGuardModal
        guard={data.localSyncGuard}
        token={session.token}
        role={session.user.role}
        onSynced={loadWorkspace}
      />
    );
  }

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

  const handleUpdateFeedbackStatus = async (id: string, status: FeedbackStatus) => {
    try {
      const res = await apiRequest<{ feedback: GuestFeedback }>(
        `/api/tenant/feedbacks/${encodeURIComponent(id)}`,
        {
          method: 'PATCH',
          token: session.token,
          body: { status },
        },
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              feedbacks: (prev.feedbacks ?? []).map((f) =>
                f.id === id ? res.feedback : f,
              ),
            }
          : prev,
      );
    } catch (err) {
      handleApiError(err, 'Unable to update suggestion.');
    }
  };

  const handleResolveAllFeedback = async () => {
    try {
      await apiRequest<{ resolvedCount: number }>('/api/tenant/feedbacks/resolve-all', {
        method: 'POST',
        token: session.token,
      });
      const nowIso = new Date().toISOString();
      setData((prev) =>
        prev
          ? {
              ...prev,
              feedbacks: (prev.feedbacks ?? []).map((f) => ({
                ...f,
                status: 'resolved',
                resolvedAt: f.resolvedAt ?? nowIso,
              })),
            }
          : prev,
      );
      setStatusNotice({ message: 'All guest suggestions marked as resolved.' });
    } catch (err) {
      handleApiError(err, 'Unable to resolve suggestions.');
    }
  };

  const handleDeleteFeedback = async (id: string) => {
    try {
      await apiRequest(`/api/tenant/feedbacks/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        token: session.token,
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              feedbacks: (prev.feedbacks ?? []).filter((f) => f.id !== id),
            }
          : prev,
      );
    } catch (err) {
      handleApiError(err, 'Unable to delete suggestion.');
    }
  };

  const liveOrders = data.orders.filter((o) => !o.isSandbox);
  const activeOrders = liveOrders.filter(
    (o) => o.status !== 'served' && o.status !== 'cancelled',
  );
  const locationSplit = splitLocationsByType(data.tables);
  const visibleTablesList = tablesAllowed ? locationSplit.tables : [];
  const visibleRoomsList = roomsAllowed ? locationSplit.rooms : [];
  const visibleAllLocations = [...visibleTablesList, ...visibleRoomsList];

  const activeTableNumbers = new Set(
    activeOrders
      .filter((o) => normalizeLocationType(o.locationType, o.tableNumber) === 'table')
      .map((o) => o.tableNumber),
  );
  const activeRoomNumbers = new Set(
    activeOrders
      .filter((o) => normalizeLocationType(o.locationType, o.tableNumber) === 'room')
      .map((o) => o.tableNumber),
  );
  const activeTablesCount = tablesAllowed ? activeTableNumbers.size : 0;
  const activeRoomsCount = roomsAllowed ? activeRoomNumbers.size : 0;

  const openRequests = (data.tableRequests ?? []).filter(
    (r) => r.status === 'open' && !r.isSandbox,
  );
  const feedbacks = data.feedbacks ?? [];
  const unresolvedFeedbackCount = feedbacks.filter(
    (f) => (f.status ?? 'new') !== 'resolved',
  ).length;

  const todayRevenue = liveOrders
    .filter((o) => o.status !== 'cancelled')
    .reduce((sum, o) => sum + o.subtotal, 0);

  const filteredOrders = liveOrders.filter((o) => {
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

  const handleRequestPasswordChangeEmail = async () => {
    setPwResetBusy(true);
    setPwResetMsg(null);
    try {
      await apiRequest('/api/auth/forgot-password', {
        method: 'POST',
        body: { email: session.user.email },
      });
      setPwResetMsg(`Encrypted password-change link sent to ${session.user.email}. Check your inbox.`);
    } catch (err) {
      handleApiError(err, 'Could not send password change link.');
    } finally {
      setPwResetBusy(false);
    }
  };

  const handleTransferOwnership = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = transferTargetEmail.trim().toLowerCase();
    if (!cleaned || !cleaned.includes('@')) {
      setStatusNotice({ message: 'Enter or select a valid recipient email.' });
      return;
    }
    requireAdminScope(
      'security',
      'Confirm Ownership Transfer',
      `Verify your passkey to transfer ownership of ${data?.restaurant.name ?? 'this store'} to ${cleaned}.`,
      'Transfer Ownership',
      async () => {
        setTransferBusy(true);
        setTransferResult(null);
        try {
          const res = await apiRequest<{
            mode: 'instant_coadmin' | 'email_invite';
            restaurant?: Restaurant;
            acceptUrl?: string;
            message: string;
          }>('/api/tenant/transfer-ownership', {
            method: 'POST',
            token: session.token,
            body: { targetEmail: cleaned },
          });
          if (res.restaurant) {
            setData((prev) => (prev ? { ...prev, restaurant: res.restaurant! } : prev));
          }
          setTransferTargetEmail('');
          setTransferResult({ message: res.message, acceptUrl: res.acceptUrl });
          setStatusNotice({ message: res.message });
        } catch (err) {
          handleApiError(err, 'Could not transfer ownership.');
        } finally {
          setTransferBusy(false);
        }
      },
    );
  };

  const handleSubmitDeactivationRequest = (e: FormEvent) => {
    e.preventDefault();
    if (!data) return;
    const expectedPhrase = `DEACTIVATE ${data.restaurant.name.trim().toUpperCase()}`;
    if (deactivateConfirmText.trim().toUpperCase() !== expectedPhrase) {
      setStatusNotice({ message: `Type "${expectedPhrase}" exactly to confirm.` });
      return;
    }
    setDeactivateOpen(false);
    requireAdminScope(
      'security',
      `Request Deactivation: ${data.restaurant.name}`,
      'Confirm your passkey to send this deactivation request to Super Admin for phone verification & approval.',
      'Submit Request',
      async () => {
        setDeactivateBusy(true);
        try {
          const res = await apiRequest<{ restaurant: Restaurant }>('/api/tenant/request-deactivation', {
            method: 'POST',
            token: session.token,
            body: { reason: deactivateReason.trim() },
          });
          setData((prev) => (prev ? { ...prev, restaurant: res.restaurant } : prev));
          setDeactivateReason('');
          setDeactivateConfirmText('');
          setStatusNotice({
            message: `Deactivation request submitted. Super Admin will call ${res.restaurant.contactPhone} to confirm.`,
          });
        } catch (err) {
          handleApiError(err, 'Could not submit deactivation request.');
        } finally {
          setDeactivateBusy(false);
        }
      },
    );
  };

  const handleCancelDeactivationRequest = async () => {
    setDeactivateBusy(true);
    try {
      const res = await apiRequest<{ restaurant: Restaurant }>('/api/tenant/cancel-deactivation', {
        method: 'POST',
        token: session.token,
      });
      setData((prev) => (prev ? { ...prev, restaurant: res.restaurant } : prev));
      setStatusNotice({ message: 'Store deactivation request withdrawn.' });
    } catch (err) {
      handleApiError(err, 'Could not withdraw deactivation request.');
    } finally {
      setDeactivateBusy(false);
    }
  };

  const handleMarkAdminNotifRead = async (id: string) => {
    try {
      await apiRequest(`/api/tenant/notifications/${encodeURIComponent(id)}/read`, {
        method: 'PATCH',
        token: session.token,
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              adminNotifications: (prev.adminNotifications ?? []).map((n) =>
                n.id === id ? { ...n, read: true } : n,
              ),
            }
          : prev,
      );
    } catch {
      // ignore
    }
  };

  const handleMarkAllAdminNotifsRead = async () => {
    try {
      await apiRequest('/api/tenant/notifications/read-all', {
        method: 'POST',
        token: session.token,
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              adminNotifications: (prev.adminNotifications ?? []).map((n) => ({
                ...n,
                read: true,
              })),
            }
          : prev,
      );
    } catch {
      // ignore
    }
  };

  const handleCancelDecision = async (orderId: string, decision: 'approve' | 'reject') => {
    setCancelDecisionBusyId(orderId);
    try {
      const res = await apiRequest<{ order: Order }>(
        `/api/tenant/orders/${encodeURIComponent(orderId)}/cancel-decision`,
        {
          method: 'POST',
          token: session.token,
          body: { decision },
        },
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              orders: prev.orders.map((o) => (o.id === res.order.id ? res.order : o)),
              adminNotifications: (prev.adminNotifications ?? []).map((n) =>
                n.orderId === orderId && n.kind === 'cancel_request' && !n.resolved
                  ? {
                      ...n,
                      resolved: true,
                      read: true,
                      resolutionNote:
                        decision === 'approve' ? 'Cancelled by Admin' : 'Kept active by Admin',
                    }
                  : n,
              ),
            }
          : prev,
      );
      setStatusNotice({
        message:
          decision === 'approve'
            ? `Order ${res.order.orderNumber} cancelled.`
            : `Order ${res.order.orderNumber} kept active.`,
      });
    } catch (err) {
      handleApiError(err, 'Could not process cancel decision.');
    } finally {
      setCancelDecisionBusyId(null);
    }
  };

  const sectionTitleMap: Record<AdminSection, string> = {
    overview: 'Overview',
    analytics: 'Analytics',
    menu: 'Menu & Prices',
    tables: locationsNavLabel,
    reservations: 'Reservations',
    orders: 'Order History',
    suggestions: 'Reviews & Feedback',
    notifications: 'Notifications',
    settings: 'Settings & Staff',
    security: 'Security',
  };

  const sidebarItems: StudioSidebarItem<AdminSection>[] = [
    { id: 'overview', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'analytics', label: 'Analytics', icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'menu', label: 'Menu & Prices', icon: <UtensilsCrossed className="w-4 h-4" /> },
    { id: 'tables', label: locationsNavLabel, icon: <QrCode className="w-4 h-4" /> },
    ...(activeMode !== 'tables' && data?.restaurant.reservationsEnabled
      ? [{ id: 'reservations' as AdminSection, label: 'Reservations', icon: <BedDouble className="w-4 h-4" /> }]
      : []),
    {
      id: 'orders',
      label: 'Orders',
      icon: <ClipboardList className="w-4 h-4" />,
      badge: activeOrders.length,
      badgeTone: 'amber',
    },
    {
      id: 'suggestions',
      label: 'Reviews & Feedback',
      icon: <MessageSquareHeart className="w-4 h-4" />,
      badge: unresolvedFeedbackCount,
      badgeTone: 'red',
    },
    {
      id: 'notifications',
      label: 'Notifications',
      icon: <Bell className="w-4 h-4" />,
      badge: unreadAdminNotifs,
      badgeTone: actionRequiredAdminNotifs > 0 ? 'red' : 'amber',
    },
    { id: 'settings', label: 'Settings & Staff', icon: <Settings className="w-4 h-4" /> },
    { id: 'security', label: 'Security', icon: <ShieldCheck className="w-4 h-4" /> },
  ];

  const mobileBottomItems: MobileBottomNavItem<AdminSection>[] = [
    { id: 'overview', label: 'Home', icon: <Home className="w-4 h-4" /> },
    {
      id: 'orders',
      label: 'Orders',
      icon: <ClipboardList className="w-4 h-4" />,
      badge: activeOrders.length,
    },
    {
      id: 'suggestions',
      label: 'Inbox',
      icon: <MessageSquareHeart className="w-4 h-4" />,
      badge: unresolvedFeedbackCount,
    },
  ];

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden bg-[#F2F2F7] text-black flex flex-col">
      <LocalHubTopBanner
        restaurantName={data.restaurant.name}
        localLanConfig={data.restaurant.localLanConfig}
      />
      <div className="relative flex-1 flex min-w-0 lg:min-h-0">
      {/* Desktop YouTube Studio Collapsible Sidebar */}
      <StudioSidebar
        title={data.restaurant.name}
        subtitle={data.restaurant.isOpen ? 'Store Open' : 'Store Closed'}
        items={sidebarItems}
        activeId={section}
        onSelect={navigateSection}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        footer={
          <>
            <button
              type="button"
              onClick={() => onNavigate('/kitchen')}
              title="Open Kitchen Display"
              aria-label="Open Kitchen Display"
              className={`w-full h-9 px-3 rounded-[10px] bg-[#767680]/10 hover:bg-[#767680]/18 text-xs font-semibold text-black flex items-center ${
                sidebarCollapsed ? 'justify-center' : 'justify-start gap-2'
              } cursor-pointer ios-press`}
            >
              <ChefHat className="w-4 h-4 shrink-0" />
              {!sidebarCollapsed && <span className="truncate">Open Kitchen Display</span>}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/waiter')}
              title="Open Waiter & Runner"
              aria-label="Open Waiter & Runner"
              className={`w-full h-9 px-3 rounded-[10px] bg-[#767680]/10 hover:bg-[#767680]/18 text-xs font-semibold text-black flex items-center ${
                sidebarCollapsed ? 'justify-center' : 'justify-start gap-2'
              } cursor-pointer ios-press`}
            >
              <Users className="w-4 h-4 shrink-0" />
              {!sidebarCollapsed && <span className="truncate">Open Waiter &amp; Runner</span>}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/cashier')}
              title="Open Cashier POS"
              aria-label="Open Cashier POS"
              className={`w-full h-9 px-3 rounded-[10px] bg-[#34C759]/12 hover:bg-[#34C759]/20 text-xs font-semibold text-[#15803D] flex items-center ${
                sidebarCollapsed ? 'justify-center' : 'justify-start gap-2'
              } cursor-pointer ios-press`}
            >
              <Wallet className="w-4 h-4 shrink-0" />
              {!sidebarCollapsed && <span className="truncate">Open Cashier POS</span>}
            </button>
          </>
        }
      />

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 lg:h-full lg:overflow-y-auto">
      {/* Mobile Floating Top Bar (Notion Hub + Sub-page Back) */}
      <FloatingTopBar
        visibilityClass="lg:hidden"
        blurTint={
          theme === 'dark'
            ? 'rgba(15, 15, 18, 0.82)'
            : 'rgba(242, 242, 247, 0.78)'
        }
        left={
          section === 'overview' ? (
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="h-9 pl-2 pr-3 rounded-full ios-glass-pill flex items-center gap-2 text-xs font-bold text-black cursor-pointer ios-press"
            >
              <span className="w-6 h-6 rounded-full bg-[#007AFF] text-white text-[10px] font-bold flex items-center justify-center">
                {data.restaurant.logoInitials || 'TZ'}
              </span>
              <span>Home</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => navigateSection('overview')}
              className="h-9 pl-2 pr-3.5 rounded-full ios-glass-pill flex items-center gap-1 text-xs font-bold text-black cursor-pointer ios-press"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>{sectionTitleMap[section]}</span>
            </button>
          )
        }
        right={
          <div className="flex items-center gap-1.5">
            <ThemeSwitch compact theme={theme} onToggle={onToggleTheme} />
            <PushToggleButton
              mode={{ kind: 'staff', token: session.token, staffRole: 'restaurant_owner' }}
              compact
            />
            {sessionExpired && (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="h-9 px-2.5 rounded-full bg-amber-500 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer ios-press"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Re-auth</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void toggleOpenSwitch()}
              className={`h-9 px-3 rounded-full text-xs font-bold inline-flex items-center cursor-pointer ios-press ${
                data.restaurant.isOpen
                  ? theme === 'dark'
                    ? 'bg-[#34C759]/20 !text-[#34C759] ios-glass-pill'
                    : 'bg-[#34C759]/18 !text-[#15803D] ios-glass-pill'
                  : 'bg-[#FF3B30]/18 !text-[#FF3B30] ios-glass-pill'
              }`}
            >
              {data.restaurant.isOpen ? 'Open' : 'Closed'}
            </button>
            <UniversalProfileMenu
              mode="staff"
              session={session}
              currentPath="/admin"
              onNavigate={onNavigate}
              onLogout={onLogout}
              theme={theme}
              managedRestaurants={data.managedRestaurants ?? []}
              onSwitchSession={onSwitchSession}
            />
          </div>
        }
      />

        {/* Desktop Fixed Header (YouTube Studio Style) */}
        <header className="hidden lg:flex h-16 shrink-0 bg-white/85 backdrop-blur-md border-b border-black/8 px-4 xl:px-6 items-center justify-between gap-2.5 xl:gap-4 sticky top-0 z-20 no-print min-w-0">
          <div className="flex items-center gap-2 xl:gap-3 min-w-0 shrink overflow-hidden">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              aria-label="Back to portal"
              className="w-9 h-9 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] flex items-center justify-center text-black cursor-pointer shrink-0 ios-press"
            >
              <Home className="w-4 h-4" />
            </button>
            <div className="text-sm text-[#3C3C43]/70 min-w-0 flex items-center gap-1.5 overflow-hidden">
              {data.managedRestaurants && data.managedRestaurants.length > 1 && onSwitchSession ? (
                <CustomDropdown
                  variant="pill"
                  ariaLabel="Switch managed property"
                  value={data.restaurant.id}
                  onChange={async (nextId) => {
                    if (nextId === data.restaurant.id) return;
                    try {
                      const nextSess = await apiRequest<AuthSession>('/api/auth/switch-property', {
                        method: 'POST',
                        token: session.token,
                        body: { restaurantId: nextId },
                      });
                      onSwitchSession(nextSess);
                    } catch (err) {
                      handleApiError(err, 'Could not switch property.');
                    }
                  }}
                  options={data.managedRestaurants.map((mr) => ({
                    value: mr.id,
                    label: mr.name,
                  }))}
                />
              ) : (
                <span className="truncate max-w-[130px] xl:max-w-[220px]">{data.restaurant.name}</span>
              )}
              <span className="mx-0.5 shrink-0">/</span>
              <span className="font-semibold text-black truncate">{sectionTitleMap[section]}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="flex-1 min-w-[130px] max-w-[260px] xl:max-w-md h-9 px-3 xl:px-3.5 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs text-[#3C3C43]/65 flex items-center gap-2 cursor-pointer transition-colors"
          >
            <Search className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Search dishes, tables, orders, suggestions...</span>
          </button>

          <div className="flex items-center gap-1.5 xl:gap-2.5 shrink-0">
            <ThemeSwitch compact theme={theme} onToggle={onToggleTheme} />
            <PushToggleButton
              mode={{ kind: 'staff', token: session.token, staffRole: 'restaurant_owner' }}
              compact
            />
            {sessionExpired && (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                aria-label="Re-authenticate session"
                className="h-9 px-2.5 xl:px-3 rounded-full text-xs font-semibold bg-amber-50 border border-amber-300 text-amber-800 hover:bg-amber-100 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Re-auth</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void toggleOpenSwitch()}
              className={`h-9 px-2.5 xl:px-3.5 rounded-full text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap ios-press ${
                data.restaurant.isOpen
                  ? 'bg-[#34C759]/12 border-[#34C759]/30 text-[#15803D] hover:bg-[#34C759]/20'
                  : 'bg-[#FF3B30]/10 border-[#FF3B30]/30 text-[#FF3B30] hover:bg-[#FF3B30]/18'
              }`}
            >
              {data.restaurant.isOpen ? 'Store Open' : 'Store Closed'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/preview')}
              className="h-9 px-2.5 xl:px-3.5 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ios-press"
            >
              <span className="hidden xl:inline">Preview Guest Menu</span>
              <span className="xl:hidden">Preview</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </button>
            <LocalSyncStatusBadge
              guard={data.localSyncGuard}
              token={session.token}
              onSynced={loadWorkspace}
            />
            <button
              type="button"
              onClick={() => setAdminNotifDrawerOpen(true)}
              aria-label="Open notifications"
              className="relative w-9 h-9 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] flex items-center justify-center text-black cursor-pointer ios-press shrink-0"
            >
              <Bell className="w-4 h-4" />
              {unreadAdminNotifs > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#FF3B30] text-white text-[10px] font-bold flex items-center justify-center">
                  {unreadAdminNotifs > 99 ? '99+' : unreadAdminNotifs}
                </span>
              )}
            </button>
            <UniversalProfileMenu
              mode="staff"
              session={session}
              currentPath="/admin"
              onNavigate={onNavigate}
              onLogout={onLogout}
              theme={theme}
              managedRestaurants={data.managedRestaurants ?? []}
              onSwitchSession={onSwitchSession}
            />
          </div>
        </header>

        <main className="px-4 pt-20 pb-28 lg:p-6 max-w-6xl w-full mx-auto space-y-6 no-print">
          {statusNotice && (
            <StatusBanner
              message={statusNotice.message}
              tone="info"
              onDismiss={() => setStatusNotice(null)}
              undoLabel={statusNotice.undoLabel ?? 'Undo'}
              undoBusy={undoBusy}
              onUndo={statusNotice.onUndo ? handleRunUndo : undefined}
            />
          )}
          {errorBanner && (
            <div
              role="alert"
              className="px-4 py-3 rounded-xl bg-red-50 dark:bg-[#FF453A]/15 border border-red-200 dark:border-[#FF453A]/35 text-sm text-red-800 dark:text-[#FF9F9A] flex items-center justify-between gap-3"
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

          {/* OVERVIEW (YouTube Studio 3-Col Desktop + Notion Hub Mobile) */}
          {section === 'overview' && (
            <>
              <AdminOverview
                activeMode={activeMode}
                orders={liveOrders}
                activeOrdersCount={activeOrders.length}
                todayRevenue={todayRevenue}
                visibleTablesList={visibleTablesList}
                visibleRoomsList={visibleRoomsList}
                activeTablesCount={activeTablesCount}
                activeRoomsCount={activeRoomsCount}
                openRequests={openRequests}
                feedbacks={feedbacks}
                menuItemsCount={data.menuItems.length}
                unreadNotificationsCount={unreadAdminNotifs}
                isStoreOpen={data.restaurant.isOpen}
                onSelectSection={navigateSection}
                onNavigateExternal={onNavigate}
                onResolveFeedback={handleUpdateFeedbackStatus}
              />

              <div className="hidden lg:block space-y-6">
                <AdminSalesAnalytics
                  orders={liveOrders}
                  menuItems={data.menuItems}
                  categories={data.categories}
                  billingConfig={data.restaurant.billingConfig}
                  activeServiceMode={activeMode}
                  onSwitchToOrders={() => navigateSection('orders')}
                  compact
                  onOpenFullAnalytics={() => navigateSection('analytics')}
                />

                <div className="bg-white border border-black/8 rounded-2xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-black/6 flex items-center justify-between">
                    <h2 className="text-sm font-bold text-slate-950">Recent Orders</h2>
                    <button
                      type="button"
                      onClick={() => navigateSection('orders')}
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
                                    isRoom ? 'text-[#9333EA]' : 'text-[#007AFF]'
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
              </div>
            </>
          )}

          {/* RESERVATIONS */}
          {section === 'reservations' && (
            <ReservationsPanel authToken={session.token} onChanged={() => void loadWorkspace()} />
          )}

          {/* ANALYTICS */}
          {section === 'analytics' && (
            <AdminSalesAnalytics
              orders={liveOrders}
              menuItems={data.menuItems}
              categories={data.categories}
              billingConfig={data.restaurant.billingConfig}
              activeServiceMode={activeMode}
              onSwitchToOrders={() => navigateSection('orders')}
            />
          )}

          {/* SUGGESTIONS INBOX */}
          {section === 'suggestions' && (
            <AdminSuggestionsInbox
              feedbacks={feedbacks}
              onUpdateStatus={handleUpdateFeedbackStatus}
              onResolveAll={handleResolveAllFeedback}
              onDelete={handleDeleteFeedback}
            />
          )}

          {/* MENU & CATEGORIES + INVENTORY */}
          {section === 'menu' && (
            <div className="space-y-6">
              <div className="inline-flex rounded-full bg-white border border-black/8 p-1 shadow-2xs">
                <button
                  type="button"
                  onClick={() => setMenuSubTab('catalog')}
                  className={`h-8 px-4 rounded-full text-xs font-semibold cursor-pointer transition ${
                    menuSubTab === 'catalog' ? 'bg-black text-white' : 'text-[#3C3C43]'
                  }`}
                >
                  Menu &amp; Categories
                </button>
                <button
                  type="button"
                  onClick={() => setMenuSubTab('inventory')}
                  className={`h-8 px-4 rounded-full text-xs font-semibold cursor-pointer transition ${
                    menuSubTab === 'inventory' ? 'bg-black text-white' : 'text-[#3C3C43]'
                  }`}
                >
                  Stock &amp; Recipes (Inventory)
                </button>
              </div>

              {menuSubTab === 'inventory' ? (
                <InventoryManager
                  token={session.token}
                  restaurantName={data.restaurant.name}
                  menuItems={data.menuItems}
                  onRefreshWorkspace={() => loadWorkspace()}
                  onNotice={(msg) => setStatusNotice({ message: msg })}
                  onError={(msg) => setStatusNotice({ message: msg })}
                />
              ) : (
              <>
              <div className="bg-white border border-black/8 rounded-2xl p-5">
                <h2 className="text-sm font-bold text-black mb-3">
                  Menu Categories
                </h2>
                <form onSubmit={handleAddCategory} className="flex flex-wrap gap-3 mb-4">
                  <input
                    type="text"
                    required
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    placeholder="Category name (English)"
                    className="h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm flex-1 min-w-[180px] focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                  />
                  <input
                    type="text"
                    value={newCatSi}
                    onChange={(e) => setNewCatSi(e.target.value)}
                    placeholder="සිංහල නම (Optional)"
                    className="h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm flex-1 min-w-[180px] focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                  />
                  <button
                    type="submit"
                    className="h-10 px-4 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold cursor-pointer ios-press"
                  >
                    Add Category
                  </button>
                </form>

                <Reorder.Group
                  axis="y"
                  values={data.categories}
                  onReorder={handleReorderCategories}
                  className="space-y-2"
                >
                  {data.categories.map((cat) => (
                    <DragHandleReorderItem
                      key={cat.id}
                      value={cat}
                      className="px-3.5 py-2.5 rounded-2xl bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-black flex items-center justify-between gap-3"
                    >
                      {(startDrag) => (
                        <>
                          <div className="flex items-center gap-2 min-w-0">
                            <button
                              type="button"
                              onPointerDown={startDrag}
                              aria-label={`Drag to reorder ${cat.name}`}
                              className="p-1.5 -ml-1.5 rounded-lg text-[#3C3C43]/50 hover:text-black hover:bg-black/6 cursor-grab active:cursor-grabbing touch-none select-none shrink-0"
                            >
                              <GripVertical className="w-4 h-4" />
                            </button>
                            <span className="truncate">{cat.name}</span>
                            {cat.nameSi && (
                              <span className="text-[#3C3C43]/65 font-normal truncate">
                                · {cat.nameSi}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => openEditCategory(cat)}
                            aria-label={`Edit ${cat.name}`}
                            className="w-7 h-7 rounded-full hover:bg-black/8 flex items-center justify-center cursor-pointer shrink-0"
                          >
                            <Pencil className="w-3.5 h-3.5 text-[#3C3C43]/65" />
                          </button>
                        </>
                      )}
                    </DragHandleReorderItem>
                  ))}
                </Reorder.Group>
              </div>

              <div className="bg-white border border-black/8 rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-black/6 flex items-center justify-between gap-4">
                  <h2 className="text-sm font-bold text-black flex items-center gap-2">
                    Menu Items
                    <CountBubble count={data.menuItems.length} />
                  </h2>
                  <button
                    type="button"
                    onClick={() => setItemFormOpen((v) => !v)}
                    className="h-9 px-4 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ios-press"
                  >
                    <Plus className="w-4 h-4" />
                    Add Menu Item
                  </button>
                </div>

                {itemFormOpen && (
                  <div className="px-5 py-3 bg-[#F2F2F7]/60 border-b border-black/6 text-xs text-[#3C3C43]">
                    Adding new menu item...
                  </div>
                )}

                <Reorder.Group
                  axis="y"
                  values={data.menuItems}
                  onReorder={handleReorderItems}
                  className="divide-y divide-black/6"
                >
                  {(() => {
                    const smartFeaturedIds = resolveSmartFeaturedItemIds(
                      data.orders,
                      data.menuItems,
                    );
                    return data.menuItems.map((item) => {
                      const cat = data.categories.find((c) => c.id === item.categoryId);
                      const isAutoFeatured = smartFeaturedIds.has(item.id);
                      return (
                        <DragHandleReorderItem
                          key={item.id}
                          value={item}
                          className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white hover:bg-[#F2F2F7]/50 transition-colors"
                        >
                          {(startDrag) => (
                            <>
                              <div className="flex items-center gap-2.5 min-w-0">
                                <button
                                  type="button"
                                  onPointerDown={startDrag}
                                  aria-label={`Drag to reorder ${item.name}`}
                                  className="p-2 -ml-2 rounded-lg text-[#3C3C43]/45 hover:text-black hover:bg-black/6 cursor-grab active:cursor-grabbing touch-none select-none shrink-0"
                                >
                                  <GripVertical className="w-4 h-4" />
                                </button>
                                <div className="min-w-0">
                                  <div className="text-sm font-bold text-black flex items-center gap-2 flex-wrap">
                                    <span>{item.name}</span>
                                    {item.nameSi && (
                                      <span className="font-normal text-[#3C3C43]/65">
                                        · {item.nameSi}
                                      </span>
                                    )}
                                    {isAutoFeatured && (
                                      <span className="px-2 py-0.5 rounded-full bg-[#34C759]/15 text-[#15803D] text-[10px] font-bold">
                                        Auto Featured
                                      </span>
                                    )}
                                    {typeof item.stockCount === 'number' && (
                                      <span
                                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                                          item.stockCount <= 0
                                            ? 'bg-[#FF3B30]/15 text-[#FF3B30]'
                                            : item.stockCount <= (item.lowStockThreshold ?? 5)
                                              ? 'bg-[#FF9500]/15 text-[#C96A00]'
                                              : 'bg-[#007AFF]/12 text-[#007AFF]'
                                        }`}
                                      >
                                        {item.stockCount <= 0 ? '0 left' : `${item.stockCount} left`}
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs text-[#3C3C43]/70 mt-0.5">
                                    {cat?.name ?? 'Menu'} ·{' '}
                                    <span className="font-mono font-semibold text-black tabular-nums">
                                      {formatLkr(item.price)}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-2.5 shrink-0">
                                <span
                                  className={`text-xs font-semibold ${
                                    item.soldOut ? 'text-[#FF3B30]' : 'text-[#15803D]'
                                  }`}
                                >
                                  {item.soldOut ? 'Sold Out' : 'In Stock'}
                                </span>
                                <IosSwitch
                                  checked={!item.soldOut}
                                  onToggle={() => handleToggleSoldOut(item)}
                                  ariaLabel={`Toggle availability for ${item.name}`}
                                />
                                <button
                                  type="button"
                                  aria-label={`Edit ${item.name}`}
                                  onClick={() => openEditItem(item)}
                                  className="w-9 h-9 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] flex items-center justify-center text-black cursor-pointer ios-press"
                                >
                                  <Pencil className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Delete ${item.name}`}
                                  onClick={() => handleDeleteItem(item)}
                                  className="w-9 h-9 rounded-full bg-[#F2F2F7] hover:bg-[#FF3B30]/12 hover:text-[#FF3B30] flex items-center justify-center text-[#3C3C43] cursor-pointer ios-press"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </>
                          )}
                        </DragHandleReorderItem>
                      );
                    });
                  })()}
                </Reorder.Group>
              </div>
              </>
              )}
            </div>
          )}

          {/* TABLES & ROOMS QR CODE GENERATOR */}
          {section === 'tables' && (
            <div className="space-y-6">
              <div className="bg-white border border-black/8 rounded-2xl p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h2 className="text-sm font-bold text-black">
                    {activeMode === 'tables'
                      ? 'Add Dining Table & Generate QR Code'
                      : activeMode === 'rooms'
                        ? 'Add Hotel Room & Generate QR Code'
                        : 'Add Table or Room & Generate QR Code'}
                  </h2>
                  <span className="text-xs font-medium text-[#3C3C43]/70">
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
                    <CustomDropdown
                      ariaLabel="Location type"
                      value={effectiveNewLocationType}
                      onChange={(val) => {
                        const nextType = val as ServiceLocationType;
                        setNewLocationType(nextType);
                        if (nextType === 'room' && newTableSeats === '4') {
                          setNewTableSeats('2');
                        } else if (nextType === 'table' && newTableSeats === '2') {
                          setNewTableSeats('4');
                        }
                      }}
                      className="!w-auto min-w-[150px] font-medium"
                      options={[
                        { value: 'table', label: 'Dining Table', icon: <UtensilsCrossed className="w-3.5 h-3.5 text-[#007AFF]" /> },
                        { value: 'room', label: 'Hotel Room', icon: <BedDouble className="w-3.5 h-3.5 text-[#9333EA]" /> },
                        { value: 'counter', label: 'Counter / Walk-In', icon: <ShoppingBag className="w-3.5 h-3.5 text-[#FF9500]" /> },
                      ]}
                    />
                  ) : (
                    <div className="h-10 px-3.5 rounded-xl border border-black/6 bg-[#F2F2F7] text-sm font-semibold text-black inline-flex items-center gap-1.5">
                      {effectiveNewLocationType === 'room' ? (
                        <BedDouble className="w-4 h-4 text-[#9333EA]" />
                      ) : (
                        <UtensilsCrossed className="w-4 h-4 text-[#007AFF]" />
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
                    className="h-10 px-3.5 rounded-xl border border-black/6 bg-[#F2F2F7] text-sm w-40 uppercase focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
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
                    className="h-10 px-3.5 rounded-xl border border-black/6 bg-[#F2F2F7] text-sm flex-1 min-w-[180px] focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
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
                    className="h-10 px-3.5 rounded-xl border border-black/6 bg-[#F2F2F7] text-sm w-24 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                  />
                  {effectiveNewLocationType === 'room' && (
                    <>
                      <input
                        type="number"
                        min={0}
                        step={100}
                        value={newRoomRate}
                        onChange={(e) => setNewRoomRate(e.target.value)}
                        placeholder="Room Rate LKR (optional)"
                        aria-label="Optional Room Rate in LKR"
                        className="h-10 px-3.5 rounded-xl border border-black/6 bg-[#F2F2F7] text-sm w-44 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                      />
                      <CustomDropdown
                        value={newRoomRateUnit}
                        onChange={(val) => setNewRoomRateUnit(val as RoomRateUnit)}
                        ariaLabel="Room rate billing unit"
                        className="w-36"
                        options={[
                          { value: 'per_night', label: 'Per Night' },
                          { value: 'fixed_stay', label: 'Fixed Stay' },
                        ]}
                      />
                    </>
                  )}
                  <button
                    type="submit"
                    onClick={() => {
                      if (newLocationType !== effectiveNewLocationType) {
                        setNewLocationType(effectiveNewLocationType);
                      }
                    }}
                    className="h-10 px-5 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold cursor-pointer ios-press"
                  >
                    {effectiveNewLocationType === 'room' ? 'Create Room' : 'Create Table'}
                  </button>
                </form>
              </div>

              {activeMode === 'tables_rooms' && (
                <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
                  <div className="w-full sm:w-auto max-w-full overflow-x-auto no-scrollbar scroll-fade-x">
                    <SegmentedTabs
                      tabs={[
                        { id: 'all', label: 'Separated Zones', count: visibleAllLocations.length },
                        { id: 'table', label: 'Dining Tables', count: visibleTablesList.length },
                        { id: 'room', label: 'Hotel Rooms', count: visibleRoomsList.length },
                      ]}
                      activeTab={locationFilter}
                      onSelect={setLocationFilter}
                    />
                  </div>
                  <span className="text-xs text-[#3C3C43]/65">
                    Tables and rooms are managed in separate operational zones
                  </span>
                </div>
              )}

              {/* Zone 1: Restaurant Dining Tables */}
              {tablesAllowed && (locationFilter === 'all' || locationFilter === 'table') && (
                <section
                  aria-label="Dining Tables Zone"
                  className="bg-white border border-black/8 rounded-2xl p-5 space-y-4"
                >
                  <div className="flex items-center justify-between gap-3 pb-3 border-b border-black/6">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-[#007AFF]/10 text-[#007AFF] flex items-center justify-center shrink-0">
                        <UtensilsCrossed className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-black flex items-center gap-2">
                          Restaurant Floor · Dining Tables
                          <CountBubble count={visibleTablesList.length} tone="blue" />
                        </h3>
                        <p className="text-xs text-[#3C3C43]/65">
                          Served by dining waiters &amp; floor kitchen station
                        </p>
                      </div>
                    </div>
                  </div>

                  {visibleTablesList.length === 0 ? (
                    <p className="text-xs text-[#3C3C43]/65 py-4">
                      No dining tables added yet.
                    </p>
                  ) : (
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {visibleTablesList.map((table) => {
                        const title = formatLocationTitle('table', table.number);
                        return (
                          <div
                            key={table.id}
                            className="bg-[#F2F2F7]/70 border border-black/6 rounded-2xl p-4 flex flex-col justify-between"
                          >
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-base font-extrabold text-black tabular-nums">
                                  {title}
                                </span>
                                <span className="px-2 py-0.5 rounded-full bg-white text-[11px] font-semibold text-[#3C3C43] tabular-nums border border-black/5">
                                  {table.seats} seats
                                </span>
                              </div>
                              <p className="text-xs text-[#3C3C43] mt-1">{table.label}</p>
                              <p className="font-mono text-[11px] text-[#3C3C43]/55 mt-2 truncate">
                                /menu/{data.restaurant.slug}/{table.qrCodeToken}
                              </p>
                            </div>

                            <div className="mt-4 pt-3 border-t border-black/6 flex items-center gap-1.5 xl:gap-2">
                              <button
                                type="button"
                                onClick={() => handleOpenQr(table.id)}
                                className="flex-1 min-w-0 h-9 px-2.5 xl:px-3 rounded-full bg-black hover:bg-black/85 text-white text-[11px] xl:text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ios-press"
                              >
                                <QrCode className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">View / Print QR</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onNavigate(`/menu/${data.restaurant.slug}/${table.qrCodeToken}`)
                                }
                                aria-label={`Open Guest Menu for ${title}`}
                                className="w-8 h-8 xl:w-9 xl:h-9 shrink-0 rounded-full bg-white border border-black/8 hover:bg-[#E5E5EA] flex items-center justify-center text-black cursor-pointer ios-press"
                              >
                                <ExternalLink className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditLocation(table)}
                                aria-label={`Edit ${title}`}
                                title="Edit Table QR"
                                className="w-9 h-9 rounded-full bg-white border border-black/8 hover:bg-[#E5E5EA] flex items-center justify-center text-black cursor-pointer ios-press"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteTable(table)}
                                aria-label={`Delete ${title}`}
                                className="w-9 h-9 rounded-full bg-white border border-black/8 hover:bg-[#FF3B30]/12 hover:text-[#FF3B30] flex items-center justify-center text-[#3C3C43] cursor-pointer ios-press"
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
                  className="bg-white border border-black/8 rounded-2xl p-5 space-y-4"
                >
                  <div className="flex items-center justify-between gap-3 pb-3 border-b border-black/6">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-[#9333EA]/10 text-[#9333EA] flex items-center justify-center shrink-0">
                        <BedDouble className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-black flex items-center gap-2">
                          Hotel Wing · Rooms &amp; Suites
                          <CountBubble count={visibleRoomsList.length} tone="blue" />
                        </h3>
                        <p className="text-xs text-[#3C3C43]/65">
                          Delivered by room service runners &amp; in-room kitchen station
                        </p>
                      </div>
                    </div>
                  </div>

                  {visibleRoomsList.length === 0 ? (
                    <p className="text-xs text-[#3C3C43]/65 py-4">
                      No hotel rooms added yet.
                    </p>
                  ) : (
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {visibleRoomsList.map((room) => {
                        const title = formatLocationTitle('room', room.number);
                        return (
                          <div
                            key={room.id}
                            className="bg-[#9333EA]/5 border border-[#9333EA]/18 rounded-2xl p-4 flex flex-col justify-between"
                          >
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-base font-extrabold text-black tabular-nums">
                                  {title}
                                </span>
                                <span className="px-2 py-0.5 rounded-full bg-white text-[11px] font-semibold text-[#9333EA] tabular-nums border border-[#9333EA]/15">
                                  {room.seats} guests
                                </span>
                              </div>
                              <p className="text-xs text-[#3C3C43] mt-1">{room.label}</p>
                              <div className="mt-1.5 flex items-center justify-between gap-2">
                                <span className="text-[11px] font-semibold text-[#9333EA] tabular-nums">
                                  {room.roomRateLkr && room.roomRateLkr > 0
                                    ? `${formatLkr(room.roomRateLkr)} / ${
                                        room.roomRateUnit === 'fixed_stay' ? 'stay' : 'night'
                                      }`
                                    : 'No room rate set (F&B only)'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => openEditLocation(room)}
                                  className="text-[11px] font-semibold text-[#007AFF] hover:underline cursor-pointer shrink-0"
                                >
                                  Edit Rate
                                </button>
                              </div>
                              <p className="font-mono text-[11px] text-[#3C3C43]/55 mt-1.5 truncate">
                                /menu/{data.restaurant.slug}/{room.qrCodeToken}
                              </p>
                            </div>

                            <div className="mt-4 pt-3 border-t border-[#9333EA]/12 flex items-center gap-1.5 xl:gap-2">
                              <button
                                type="button"
                                onClick={() => handleOpenQr(room.id)}
                                className="flex-1 min-w-0 h-9 px-2.5 xl:px-3 rounded-full bg-black hover:bg-black/85 text-white text-[11px] xl:text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ios-press"
                              >
                                <QrCode className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">View / Print QR</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onNavigate(`/menu/${data.restaurant.slug}/${room.qrCodeToken}`)
                                }
                                aria-label={`Open Guest Menu for ${title}`}
                                className="w-8 h-8 xl:w-9 xl:h-9 shrink-0 rounded-full bg-white border border-black/8 hover:bg-[#E5E5EA] flex items-center justify-center text-black cursor-pointer ios-press"
                              >
                                <ExternalLink className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditLocation(room)}
                                aria-label={`Edit ${title}`}
                                title="Edit Room QR"
                                className="w-9 h-9 rounded-full bg-white border border-black/8 hover:bg-[#E5E5EA] flex items-center justify-center text-black cursor-pointer ios-press"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteTable(room)}
                                aria-label={`Delete ${title}`}
                                className="w-9 h-9 rounded-full bg-white border border-black/8 hover:bg-[#FF3B30]/12 hover:text-[#FF3B30] flex items-center justify-center text-[#3C3C43] cursor-pointer ios-press"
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

              {/* Zone 3: Counter & Walk-In General QRs */}
              <section className="bg-white border border-[#FF9500]/25 rounded-[22px] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="w-9 h-9 rounded-full bg-[#FF9500]/12 text-[#FF9500] flex items-center justify-center">
                      <ShoppingBag className="w-4 h-4" />
                    </span>
                    <div>
                      <h3 className="text-sm font-bold text-black flex items-center gap-2">
                        Counter &amp; Walk-In &middot; General QR
                        <CountBubble count={locationSplit.counters.length} tone="amber" />
                      </h3>
                      <p className="text-xs text-[#3C3C43]/65">
                        Isolated per-phone ordering at the counter; approved by Cashier POS via 4-digit PIN
                      </p>
                    </div>
                  </div>
                </div>
                {locationSplit.counters.length === 0 ? (
                  <p className="text-xs text-[#3C3C43]/65 py-4 text-center">
                    No Counter QR yet. Add one above by selecting Counter / Walk-In.
                  </p>
                ) : (
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {locationSplit.counters.map((ctr) => {
                      const title = formatLocationTitle('counter', ctr.number);
                      return (
                        <div
                          key={ctr.id}
                          className="bg-[#FFF9F0] dark:bg-[#2C2416]/75 border border-[#FF9500]/20 dark:border-[#FF9F0A]/30 rounded-2xl p-4 flex flex-col justify-between"
                        >
                          <div>
                            <div className="flex items-center justify-between">
                              <span className="text-base font-bold text-black">{title}</span>
                              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#FF9500]/15 dark:bg-[#FF9F0A]/20 text-[#B45309] dark:text-[#FFD60A]">
                                Walk-In
                              </span>
                            </div>
                            <p className="text-xs text-[#3C3C43]/75 mt-1">{ctr.label}</p>
                            <p className="text-[11px] text-[#3C3C43]/55 mt-2 font-mono truncate">
                              /menu/{data.restaurant.slug}/{ctr.qrCodeToken}
                            </p>
                          </div>

                          <div className="mt-4 pt-3 border-t border-[#FF9500]/15 flex items-center gap-1.5 xl:gap-2">
                            <button
                              type="button"
                              onClick={() => handleOpenQr(ctr.id)}
                              className="flex-1 min-w-0 h-9 px-2.5 xl:px-3 rounded-full bg-black hover:bg-black/85 text-white text-[11px] xl:text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ios-press"
                            >
                              <QrCode className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">View / Print QR</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onNavigate(`/menu/${data.restaurant.slug}/${ctr.qrCodeToken}`)
                              }
                              aria-label={`Open Guest Menu for ${title}`}
                              className="w-8 h-8 xl:w-9 xl:h-9 shrink-0 rounded-full bg-white border border-black/8 hover:bg-[#E5E5EA] flex items-center justify-center text-black cursor-pointer ios-press"
                            >
                              <ExternalLink className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditLocation(ctr)}
                              aria-label={`Edit ${title}`}
                              className="w-8 h-8 xl:w-9 xl:h-9 shrink-0 rounded-full bg-white border border-black/8 hover:bg-[#E5E5EA] flex items-center justify-center text-[#3C3C43] cursor-pointer ios-press"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteTable(ctr)}
                              aria-label={`Delete ${title}`}
                              className="w-8 h-8 xl:w-9 xl:h-9 shrink-0 rounded-full bg-white border border-black/8 hover:bg-[#FF3B30]/12 hover:text-[#FF3B30] flex items-center justify-center text-[#3C3C43] cursor-pointer ios-press"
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
            </div>
          )}

          {/* ORDERS & HISTORY */}
          {section === 'orders' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                  {(['all', 'received', 'preparing', 'ready', 'served', 'cancelled'] as const).map(
                    (st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setOrderFilter(st)}
                        className={`h-8 px-3.5 rounded-full text-xs font-semibold capitalize transition-colors whitespace-nowrap cursor-pointer ios-press ${
                          orderFilter === st
                            ? 'bg-black text-white'
                            : 'bg-[#F2F2F7] text-[#3C3C43] hover:bg-[#E5E5EA]'
                        }`}
                      >
                        {st}
                      </button>
                    ),
                  )}
                </div>

                {activeMode === 'tables_rooms' && (
                  <SegmentedTabs
                    tabs={[
                      { id: 'all', label: 'All Channels' },
                      { id: 'table', label: 'Dining Tables' },
                      { id: 'room', label: 'Hotel Rooms' },
                    ]}
                    activeTab={orderChannelFilter}
                    onSelect={setOrderChannelFilter}
                  />
                )}

                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setZReportOpen(true);
                      void loadZReport(zReportDate);
                    }}
                    className="h-8 px-3.5 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ios-press"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    End-of-Day Z-Report
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const rows = filteredOrders;
                      const headers = [
                        'Order Number',
                        'Date/Time',
                        'Location',
                        'Channel',
                        'Status',
                        'Items',
                        'Subtotal LKR',
                      ];
                      const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
                      const lines = [
                        headers.join(','),
                        ...rows.map((o) =>
                          [
                            o.orderNumber,
                            new Date(o.createdAt).toLocaleString(),
                            formatLocationTitle(o.locationType, o.tableNumber),
                            o.locationType ?? 'table',
                            o.status,
                            o.items.map((it) => `${it.quantity}x ${it.name}`).join('; '),
                            o.subtotal,
                          ]
                            .map(esc)
                            .join(','),
                        ),
                      ];
                      const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `orders-${data.restaurant.slug}-${new Date().toISOString().slice(0, 10)}.csv`;
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    className="h-8 px-3 rounded-full bg-white border border-black/10 hover:bg-[#F2F2F7] text-black text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ios-press"
                  >
                    <Download className="w-3.5 h-3.5" />
                    CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const blob = new Blob([JSON.stringify(filteredOrders, null, 2)], {
                        type: 'application/json',
                      });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `orders-${data.restaurant.slug}-${new Date().toISOString().slice(0, 10)}.json`;
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    className="h-8 px-3 rounded-full bg-white border border-black/10 hover:bg-[#F2F2F7] text-black text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ios-press"
                  >
                    <Download className="w-3.5 h-3.5" />
                    JSON
                  </button>
                </div>
              </div>

              <div className="bg-white border border-black/8 rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-[#F2F2F7]/70 text-xs text-[#3C3C43]/75 border-b border-black/6">
                      <tr>
                        <th className="py-3 px-4 font-semibold">Order</th>
                        <th className="py-3 px-4 font-semibold">Location</th>
                        <th className="py-3 px-4 font-semibold">Items</th>
                        <th className="py-3 px-4 font-semibold">Status</th>
                        <th className="py-3 px-4 font-semibold text-right">Total</th>
                        <th className="py-3 px-4 font-semibold text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-black/6">
                      {filteredOrders.map((order) => {
                        const isRoom =
                          normalizeLocationType(order.locationType, order.tableNumber) ===
                          'room';
                        return (
                          <tr key={order.id} className="hover:bg-[#F2F2F7]/50 transition-colors">
                            <td className="py-3 px-4">
                              <div className="font-mono text-xs font-bold tabular-nums text-black">
                                {order.orderNumber}
                              </div>
                              <div className="text-[11px] text-[#3C3C43]/70 whitespace-nowrap tabular-nums mt-0.5">
                                {formatOrderTimestamp(order.createdAt)} · {formatElapsedDuration(order.createdAt)} ago
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-semibold text-black tabular-nums">
                                {formatLocationTitle(order.locationType, order.tableNumber)}
                              </div>
                              <div
                                className={`text-[11px] font-medium ${
                                  isRoom ? 'text-[#9333EA]' : 'text-[#007AFF]'
                                }`}
                              >
                                {isRoom ? 'Room service' : 'Dining table'}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-xs text-[#3C3C43]">
                              <div>
                                {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                              </div>
                              {order.cancelReason && (
                                <div className="text-[#FF3B30] mt-0.5 font-medium">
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
                                  className="h-7 px-3 rounded-full bg-[#FF3B30]/10 hover:bg-[#FF3B30]/18 text-xs font-semibold text-[#FF3B30] cursor-pointer ios-press"
                                >
                                  Cancel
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
              <div className="bg-white border border-black/8 rounded-2xl p-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                  <div>
                    <h2 className="text-base font-bold text-black flex items-center gap-2">
                      {!canSwitchMode && <Lock className="w-4 h-4 text-amber-600" />}
                      Property Service Channels (Tables vs Rooms)
                    </h2>
                    <p className="text-xs text-[#3C3C43]/70 mt-0.5">
                      {canSwitchMode
                        ? 'Your property plan supports both Dining Tables and Hotel Rooms. Choose which channels are active right now.'
                        : `Locked to ${formatServiceModeLabel(provisionedMode)} by TheZeroes Super Admin. Contact platform support to change property type.`}
                    </p>
                  </div>
                  <span className="px-3 py-1 rounded-full bg-[#F2F2F7] text-xs font-semibold text-black shrink-0 self-start sm:self-auto">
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
                        className={`text-left p-4 rounded-2xl border transition-colors ${
                          selected
                            ? 'bg-[#007AFF]/8 border-[#007AFF] text-black'
                            : 'bg-[#F2F2F7]/70 border-black/6 text-[#3C3C43]'
                        } ${
                          disabled
                            ? 'opacity-70 cursor-not-allowed'
                            : selected
                              ? 'hover:bg-[#007AFF]/14 cursor-pointer ios-press'
                              : 'hover:bg-[#E5E5EA]/70 cursor-pointer ios-press'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-black">{modeOpt.title}</span>
                          {disabled && !selected && <Lock className="w-3.5 h-3.5 text-[#3C3C43]/50" />}
                        </div>
                        <div className="text-[11px] text-[#3C3C43]/75 mt-1">{modeOpt.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid lg:grid-cols-12 gap-6">
                <form
                  onSubmit={handleSaveSettings}
                  className="lg:col-span-6 bg-white border border-black/8 rounded-2xl p-6 space-y-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-bold text-black">
                      Property Profile &amp; Hours
                    </h2>
                    {!isEditingProfile && (
                      <button
                        type="button"
                        onClick={() => setIsEditingProfile(true)}
                        className="h-8 px-3.5 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-black inline-flex items-center gap-1.5 cursor-pointer ios-press"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                    )}
                  </div>

                  {/* Profile Picture & Store Cover Banner */}
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-[#F2F2F7]/70 border border-black/6">
                      {settingsForm.logoUrl ? (
                        <img
                          src={settingsForm.logoUrl}
                          alt={settingsForm.name}
                          className="w-16 h-16 rounded-full object-cover border border-black/10 shrink-0"
                        />
                      ) : (
                        <div
                          style={{ backgroundColor: settingsForm.logoColor || '#007AFF' }}
                          className="w-16 h-16 rounded-full text-white text-lg font-extrabold flex items-center justify-center shrink-0"
                        >
                          {(settingsForm.logoInitials || data.restaurant.logoInitials || 'TZ').slice(0, 3)}
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="text-xs font-bold text-black">Profile Picture</div>
                        <div className="text-[11px] text-[#3C3C43]/65">
                          Auto-converted to WebP. Leave empty for initials.
                        </div>
                        {isEditingProfile && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            <label className="h-8 px-3 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ios-press">
                              <Upload className="w-3.5 h-3.5" />
                              <span>{settingsForm.logoUrl ? 'Change' : 'Upload PFP'}</span>
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={async (e) => {
                                  const file = e.target.files?.[0];
                                  e.target.value = '';
                                  if (!file) return;
                                  try {
                                    const dataUrl = await processImageToDataUrl(file, { maxDim: 600 });
                                    setPfpOriginalSrc(dataUrl);
                                    setPfpCropRect(null);
                                    setPfpEditorSrc(dataUrl);
                                  } catch (err) {
                                    setErrorBanner(err instanceof Error ? err.message : 'Invalid image.');
                                  }
                                }}
                              />
                            </label>
                            {settingsForm.logoUrl && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPfpEditorSrc(pfpOriginalSrc || settingsForm.logoUrl);
                                  }}
                                  className="h-8 px-2.5 rounded-full bg-white border border-black/10 text-xs font-semibold text-black cursor-pointer ios-press"
                                >
                                  Crop
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setSettingsForm((s) => ({ ...s, logoUrl: '' }))}
                                  className="h-8 px-2.5 rounded-full bg-[#FF3B30]/12 text-xs font-semibold text-[#FF3B30] cursor-pointer ios-press"
                                >
                                  Remove
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Store Cover Banner */}
                    <div className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-[#F2F2F7]/70 border border-black/6">
                      {settingsForm.bannerUrl ? (
                        <img
                          src={settingsForm.bannerUrl}
                          alt={`${settingsForm.name} cover banner`}
                          className="w-24 h-16 rounded-xl object-cover border border-black/10 shrink-0"
                        />
                      ) : (
                        <div className="w-24 h-16 rounded-xl bg-gradient-to-br from-[#1C1C1E] to-[#3A3A3C] text-white/70 text-[10px] font-semibold flex items-center justify-center text-center px-2 shrink-0">
                          Auto Dish Cover
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="text-xs font-bold text-black">Store Cover Banner</div>
                        <div className="text-[11px] text-[#3C3C43]/65">
                          Hero image on Guest Menu &amp; Post-Visit Hub (16:9 WebP).
                        </div>
                        {isEditingProfile && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            <label className="h-8 px-3 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ios-press">
                              <Upload className="w-3.5 h-3.5" />
                              <span>{settingsForm.bannerUrl ? 'Change' : 'Upload Banner'}</span>
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={async (e) => {
                                  const file = e.target.files?.[0];
                                  e.target.value = '';
                                  if (!file) return;
                                  try {
                                    const dataUrl = await processImageToDataUrl(file, { maxDim: 1200 });
                                    setSettingsForm((s) => ({ ...s, bannerUrl: dataUrl }));
                                  } catch (err) {
                                    setErrorBanner(err instanceof Error ? err.message : 'Invalid banner image.');
                                  }
                                }}
                              />
                            </label>
                            {settingsForm.bannerUrl && (
                              <button
                                type="button"
                                onClick={() => setSettingsForm((s) => ({ ...s, bannerUrl: '' }))}
                                className="h-8 px-2.5 rounded-full bg-[#FF3B30]/12 text-xs font-semibold text-[#FF3B30] cursor-pointer ios-press"
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                        Hotel / Restaurant Name
                      </label>
                      <input
                        type="text"
                        required
                        disabled={!isEditingProfile}
                        value={settingsForm.name}
                        onChange={(e) =>
                          setSettingsForm((s) => ({ ...s, name: e.target.value }))
                        }
                        className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm disabled:opacity-70 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                        Sinhala Name
                      </label>
                      <input
                        type="text"
                        disabled={!isEditingProfile}
                        value={settingsForm.nameSi}
                        onChange={(e) =>
                          setSettingsForm((s) => ({ ...s, nameSi: e.target.value }))
                        }
                        className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm disabled:opacity-70 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                        Tagline
                      </label>
                      <input
                        type="text"
                        disabled={!isEditingProfile}
                        value={settingsForm.tagline}
                        onChange={(e) =>
                          setSettingsForm((s) => ({ ...s, tagline: e.target.value }))
                        }
                        className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm disabled:opacity-70 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                        Contact Phone <span className="text-[#FF3B30]">*</span>
                      </label>
                      <input
                        type="tel"
                        required
                        disabled={!isEditingProfile}
                        value={settingsForm.contactPhone}
                        onChange={(e) =>
                          setSettingsForm((s) => ({ ...s, contactPhone: e.target.value }))
                        }
                        placeholder="+94 77 123 4567"
                        className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm disabled:opacity-70 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                        Google Review Link (Optional)
                      </label>
                      <input
                        type="url"
                        disabled={!isEditingProfile}
                        value={settingsForm.googleReviewUrl}
                        onChange={(e) =>
                          setSettingsForm((s) => ({ ...s, googleReviewUrl: e.target.value }))
                        }
                        placeholder="https://g.page/r/.../review"
                        className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm disabled:opacity-70 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                        Opening Hours
                      </label>
                      <OpeningHoursPicker
                        disabled={!isEditingProfile}
                        value={settingsForm.openingHours}
                        onChange={(nextHours) =>
                          setSettingsForm((s) => ({ ...s, openingHours: nextHours }))
                        }
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                        Address
                      </label>
                      <input
                        type="text"
                        disabled={!isEditingProfile}
                        value={settingsForm.address}
                        onChange={(e) =>
                          setSettingsForm((s) => ({ ...s, address: e.target.value }))
                        }
                        className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm disabled:opacity-70 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                        Guest Wi-Fi Name / SSID (Optional)
                      </label>
                      <input
                        type="text"
                        disabled={!isEditingProfile}
                        value={settingsForm.wifiSsid}
                        onChange={(e) =>
                          setSettingsForm((s) => ({ ...s, wifiSsid: e.target.value }))
                        }
                        placeholder="Leave blank to hide Wi-Fi in Hub"
                        className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm disabled:opacity-70 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                        Guest Wi-Fi Password (Optional)
                      </label>
                      <input
                        type="text"
                        disabled={!isEditingProfile}
                        value={settingsForm.wifiPassword}
                        onChange={(e) =>
                          setSettingsForm((s) => ({ ...s, wifiPassword: e.target.value }))
                        }
                        placeholder="Wi-Fi password"
                        className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm disabled:opacity-70 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                      />
                    </div>
                  </div>
                  {isEditingProfile && (() => {
                    const isDirty =
                      settingsForm.name !== data.restaurant.name ||
                      settingsForm.nameSi !== data.restaurant.nameSi ||
                      settingsForm.tagline !== data.restaurant.tagline ||
                      settingsForm.address !== data.restaurant.address ||
                      settingsForm.contactPhone !== data.restaurant.contactPhone ||
                      settingsForm.openingHours !== data.restaurant.openingHours ||
                      settingsForm.googleReviewUrl !== (data.restaurant.googleReviewUrl ?? '') ||
                      settingsForm.wifiSsid !== (data.restaurant.wifiSsid ?? '') ||
                      settingsForm.wifiPassword !== (data.restaurant.wifiPassword ?? '') ||
                      settingsForm.logoUrl !== (data.restaurant.logoUrl ?? '');
                    return (
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setSettingsForm({
                              name: data.restaurant.name,
                              nameSi: data.restaurant.nameSi,
                              tagline: data.restaurant.tagline,
                              address: data.restaurant.address,
                              contactPhone: data.restaurant.contactPhone,
                              contactEmail: data.restaurant.contactEmail,
                              openingHours: data.restaurant.openingHours,
                              googleReviewUrl: data.restaurant.googleReviewUrl ?? '',
                              wifiSsid: data.restaurant.wifiSsid ?? '',
                              wifiPassword: data.restaurant.wifiPassword ?? '',
                              logoColor: data.restaurant.logoColor,
                              logoInitials: data.restaurant.logoInitials,
                              logoUrl: data.restaurant.logoUrl ?? '',
                              bannerUrl: data.restaurant.bannerUrl ?? '',
                            });
                            setIsEditingProfile(false);
                          }}
                          className="h-10 px-5 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black text-xs font-semibold cursor-pointer ios-press"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={!isDirty}
                          className="h-10 px-5 rounded-full bg-black hover:bg-black/85 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold cursor-pointer ios-press"
                        >
                          Save Settings
                        </button>
                      </div>
                    );
                  })()}
                </form>

                <div className="lg:col-span-6 bg-white border border-black/8 rounded-2xl p-6 space-y-4">
                  <div>
                    <h2 className="text-base font-bold text-black flex items-center gap-2">
                      Staff Accounts &amp; Channel Assignment
                      <CountBubble count={data.staff.length} />
                    </h2>
                    <p className="text-xs text-[#3C3C43]/70 mt-0.5">
                      Assign chefs and waiters exclusively to Dining Tables, Hotel Rooms, or Both so staff queues never mix.
                    </p>
                  </div>
                  <div className="divide-y divide-black/6">
                    {data.staff.map((member) => {
                      const memberScope = normalizeStaffServiceScope(member.serviceScope);
                      return (
                        <div
                          key={member.id}
                          className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-black flex items-center gap-2 flex-wrap">
                              <span className="truncate">{member.name}</span>
                              {member.emailVerified === false ? (
                                <span className="px-2 py-0.5 rounded-full bg-[#FF9500]/15 text-[#FF9500] text-[10px] font-bold shrink-0">
                                  Pending Verification
                                </span>
                              ) : member.emailVerified === true ? (
                                <span className="px-2 py-0.5 rounded-full bg-[#34C759]/15 text-[#15803D] text-[10px] font-bold shrink-0">
                                  Confirmed
                                </span>
                              ) : null}
                            </div>
                            <div className="font-mono text-[#3C3C43]/70 truncate">
                              {member.email} ·{' '}
                              <span className="capitalize text-[#007AFF] font-sans font-semibold">
                                {member.role.replace('_', ' ')}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 flex-wrap shrink-0 self-start sm:self-auto">
                            {member.emailVerified === false && (
                              <button
                                type="button"
                                onClick={() => void handleResendStaffVerify(member)}
                                className="h-7 px-2.5 rounded-full bg-[#007AFF]/12 text-[#007AFF] hover:bg-[#007AFF]/20 text-[11px] font-semibold cursor-pointer ios-press"
                              >
                                Resend Link
                              </button>
                            )}
                            {member.role === 'restaurant_owner' || member.role === 'cashier' ? (
                              <span className="px-2.5 py-1 rounded-full bg-[#F2F2F7] text-[11px] font-semibold text-[#3C3C43]">
                                All Active Channels
                              </span>
                            ) : (
                              <CustomDropdown
                                variant="pill"
                                ariaLabel={`Channel assignment for ${member.name}`}
                                disabled={!canSwitchMode}
                                value={
                                  provisionedMode === 'tables'
                                    ? 'tables'
                                    : provisionedMode === 'rooms'
                                      ? 'rooms'
                                      : memberScope
                                }
                                onChange={(val) =>
                                  void handleUpdateStaffScope(
                                    member.id,
                                    val as StaffServiceScope,
                                  )
                                }
                                className="shrink-0"
                                options={[
                                  { value: 'tables', label: 'Dining Tables Only' },
                                  { value: 'rooms', label: 'Hotel Rooms Only' },
                                  { value: 'both', label: 'Both Tables & Rooms' },
                                ]}
                              />
                            )}
                            {member.id !== session.user.id && (
                              <button
                                type="button"
                                onClick={() => setConfirmRemoveStaff(member)}
                                className="h-7 px-2.5 rounded-full bg-[#FF3B30]/12 text-[#FF3B30] hover:bg-[#FF3B30]/20 text-[11px] font-semibold cursor-pointer ios-press"
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <form onSubmit={handleAddStaff} className="pt-4 border-t border-black/6 space-y-3">
                    <h3 className="text-xs font-bold text-black">
                      Add Staff Member (Kitchen / Waiter / Cashier / Co-Owner)
                    </h3>
                    <input
                      type="text"
                      required
                      value={staffName}
                      onChange={(e) => setStaffName(e.target.value)}
                      placeholder="Staff full name"
                      className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                    />
                    <input
                      type="email"
                      required
                      value={staffEmail}
                      onChange={(e) => setStaffEmail(e.target.value)}
                      placeholder="staff@hotel.lk"
                      className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                    />
                    <div className="grid sm:grid-cols-2 gap-2">
                      <PasswordInput
                        required
                        minLength={6}
                        value={staffPassword}
                        onChange={(e) => setStaffPassword(e.target.value)}
                        placeholder="Password (6+)"
                        className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                      />
                      <CustomDropdown
                        ariaLabel="New staff role"
                        value={staffRole}
                        onChange={(val) => setStaffRole(val as UserRole)}
                        options={[
                          { value: 'kitchen', label: 'Kitchen Staff' },
                          { value: 'waiter', label: 'Waiter / Runner' },
                          { value: 'cashier', label: 'Cashier (Counter POS)' },
                          { value: 'restaurant_owner', label: 'Co-Owner', dividerBefore: true },
                        ]}
                      />
                      <CustomDropdown
                        ariaLabel="New staff service channel"
                        disabled={!canSwitchMode || staffRole === 'restaurant_owner' || staffRole === 'cashier'}
                        value={
                          staffRole === 'restaurant_owner' || staffRole === 'cashier'
                            ? 'both'
                            : provisionedMode === 'tables'
                              ? 'tables'
                              : provisionedMode === 'rooms'
                                ? 'rooms'
                                : staffScope
                        }
                        onChange={(val) => setStaffScope(val as StaffServiceScope)}
                        className="sm:col-span-2"
                        options={[
                          { value: 'both', label: 'Both Channels (Tables & Rooms)' },
                          { value: 'tables', label: 'Dining Tables Only' },
                          { value: 'rooms', label: 'Hotel Rooms Only' },
                        ]}
                      />
                    </div>
                    <button
                      type="submit"
                      className="w-full h-10 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold cursor-pointer ios-press"
                    >
                      Create Staff Login
                    </button>
                  </form>
                </div>
              </div>

              {/* Billing, Service Charge & VAT (Sensitive Admin Config) */}
              <form
                onSubmit={handleSaveBillingConfig}
                className="bg-white rounded-[22px] border border-black/8 p-6 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-black">
                      Billing, Service Charge &amp; VAT
                    </h2>
                    <p className="text-xs text-[#3C3C43]/70">
                      Automatically included in Guest &amp; Waiter final bills (set 0% to disable).
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-[#FF9500]/12 text-[#C96A00] text-[10px] font-bold uppercase shrink-0">
                    Admin Only
                  </span>
                </div>
                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                      Service Charge (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      step={0.5}
                      value={billingForm.serviceChargePercent}
                      onChange={(e) =>
                        setBillingForm((f) => ({ ...f, serviceChargePercent: e.target.value }))
                      }
                      placeholder="e.g. 10"
                      className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                      VAT / Tax (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={35}
                      step={0.5}
                      value={billingForm.vatPercent}
                      onChange={(e) =>
                        setBillingForm((f) => ({ ...f, vatPercent: e.target.value }))
                      }
                      placeholder="e.g. 18"
                      className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2.5 text-xs font-medium text-[#3C3C43] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={billingForm.applyServiceChargeToRooms}
                    onChange={(e) =>
                      setBillingForm((f) => ({ ...f, applyServiceChargeToRooms: e.target.checked }))
                    }
                    className="w-4 h-4 rounded accent-[#007AFF]"
                  />
                  Apply Service Charge to Hotel Room Stay charges as well as Food &amp; Beverages
                </label>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={billingBusy || !isBillingDirty}
                    className="h-10 px-5 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ios-press"
                  >
                    {billingBusy ? 'Saving...' : 'Save Billing & Tax'}
                  </button>
                </div>
              </form>

              {/* Bill Settlement Permissions (Auto-saving Toggles) */}
              <div className="bg-white rounded-[22px] border border-black/8 p-6 space-y-4">
                <div>
                  <h2 className="text-base font-bold text-black">
                    Bill Settlement Permissions
                  </h2>
                  <p className="text-xs text-[#3C3C43]/70">
                    Choose which staff roles can mark bills as paid and close table/room sessions. Property Owners can always settle bills.
                  </p>
                </div>
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-4 rounded-2xl bg-[#F2F2F7] px-4 py-3">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-black">
                        Waiters &amp; Room Runners can settle bills
                      </div>
                      <div className="text-[11px] text-[#3C3C43]/70">
                        Allow waiters to select Cash / Card / Split and click &ldquo;Bill Paid · Close&rdquo;. Turn off if only your Cashier counter handles payments.
                      </div>
                    </div>
                    <IosSwitch
                      checked={data.restaurant.billingConfig?.allowWaiterBillSettle !== false}
                      disabled={billingBusy}
                      ariaLabel="Allow Waiters to settle bills"
                      onToggle={() => {
                        const nextVal = data.restaurant.billingConfig?.allowWaiterBillSettle === false;
                        setBillingBusy(true);
                        return apiRequest<{ restaurant: Restaurant }>('/api/tenant/settings', {
                          method: 'PATCH',
                          token: session.token,
                          body: { billingConfig: { allowWaiterBillSettle: nextVal } },
                        })
                          .then((res) => {
                            setData((prev) => (prev ? { ...prev, restaurant: res.restaurant } : prev));
                            setStatusNotice({
                              message: nextVal
                                ? 'Waiters can now settle bills from the Waiter screen.'
                                : 'Waiter bill settlement disabled: bills must be settled at Cashier or by Owner.',
                            });
                          })
                          .catch((err) => handleApiError(err, 'Could not update Waiter bill permission.'))
                          .finally(() => setBillingBusy(false));
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-4 rounded-2xl bg-[#F2F2F7] px-4 py-3">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-black">
                        Cashiers (Counter POS) can settle bills
                      </div>
                      <div className="text-[11px] text-[#3C3C43]/70">
                        Allow Cashier accounts to settle open table &amp; room bills in Counter POS.
                      </div>
                    </div>
                    <IosSwitch
                      checked={data.restaurant.billingConfig?.allowCashierBillSettle !== false}
                      disabled={billingBusy}
                      ariaLabel="Allow Cashiers to settle bills"
                      onToggle={() => {
                        const nextVal = data.restaurant.billingConfig?.allowCashierBillSettle === false;
                        setBillingBusy(true);
                        return apiRequest<{ restaurant: Restaurant }>('/api/tenant/settings', {
                          method: 'PATCH',
                          token: session.token,
                          body: { billingConfig: { allowCashierBillSettle: nextVal } },
                        })
                          .then((res) => {
                            setData((prev) => (prev ? { ...prev, restaurant: res.restaurant } : prev));
                            setStatusNotice({
                              message: nextVal
                                ? 'Cashiers can now settle bills from Counter POS.'
                                : 'Cashier bill settlement disabled: only permitted roles can settle bills.',
                            });
                          })
                          .catch((err) => handleApiError(err, 'Could not update Cashier bill permission.'))
                          .finally(() => setBillingBusy(false));
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Optional Thermal Printer Integration */}
              <form
                onSubmit={handleSavePrinterConfig}
                className="bg-white rounded-[22px] border border-black/8 p-6 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-black">
                      Thermal Printer Integration (Optional)
                    </h2>
                    <p className="text-xs text-[#3C3C43]/70">
                      Connect 80mm / 58mm receipt &amp; KOT printers via OS driver, USB ESC/POS, RawBT Bluetooth (Android), or Local Print Bridge.
                    </p>
                  </div>
                  <IosSwitch
                    checked={printerForm.enabled}
                    loading={printerBusy}
                    ariaLabel="Enable Thermal Printer Integration"
                    onToggle={() => {
                      const nextEnabled = !printerForm.enabled;
                      const nextConfig = { ...printerForm, enabled: nextEnabled };
                      setPrinterForm(nextConfig);
                      setPrinterBusy(true);
                      return apiRequest<{ restaurant: Restaurant }>('/api/tenant/settings', {
                        method: 'PATCH',
                        token: session.token,
                        body: { printerConfig: nextConfig },
                      })
                        .then((res) => {
                          setData((prev) => (prev ? { ...prev, restaurant: res.restaurant } : prev));
                          setStatusNotice({
                            message: nextEnabled
                              ? `Thermal printer enabled (${nextConfig.paperWidth}, ${nextConfig.mode}).`
                              : 'Thermal printer integration disabled.',
                          });
                        })
                        .catch((err) => {
                          setPrinterForm((p) => ({ ...p, enabled: !nextEnabled }));
                          handleApiError(err, 'Could not update thermal printer toggle.');
                        })
                        .finally(() => setPrinterBusy(false));
                    }}
                  />
                </div>

                {printerForm.enabled && (
                  <div className="space-y-4 pt-2 border-t border-black/6">
                    <div className="grid sm:grid-cols-2 gap-4">
                      <div>
                        <label className="flex items-center gap-1.5 text-xs font-semibold text-[#3C3C43] mb-1">
                          <span>Connection Method</span>
                          <Tooltip
                            ariaLabel="Thermal printer connection method info"
                            content={
                              printerForm.mode === 'rawbt' ? (
                                <div className="space-y-1">
                                  <div className="font-bold text-white">
                                    Android Bluetooth ESC/POS (RawBT)
                                  </div>
                                  <p>
                                    Requires the free <strong>RawBT Print Service</strong> app
                                    installed on an Android phone/tablet paired with your Bluetooth
                                    thermal printer. On Desktop or iOS, Test Print does nothing
                                    because <code>rawbt:</code> links only open on Android.
                                  </p>
                                </div>
                              ) : printerForm.mode === 'escpos_usb' ? (
                                <span>
                                  Connects directly via Chrome/Edge Web Serial to a USB ESC/POS
                                  thermal printer without a browser print dialog.
                                </span>
                              ) : printerForm.mode === 'bridge' ? (
                                <span>
                                  Posts ESC/POS tickets to a local print-bridge service running on
                                  your counter PC.
                                </span>
                              ) : (
                                <span>
                                  Uses your computer or tablet&apos;s installed 80mm/58mm OS
                                  printer driver via the system print dialog.
                                </span>
                              )
                            }
                          />
                        </label>
                        <CustomDropdown
                          value={printerForm.mode}
                          onChange={(val) =>
                            setPrinterForm((p) => ({
                              ...p,
                              mode: val as ThermalPrinterMode,
                            }))
                          }
                          ariaLabel="Thermal printer connection method"
                          options={[
                            { value: 'browser', label: 'Standard 80mm / 58mm OS Printer Driver' },
                            { value: 'escpos_usb', label: 'Direct USB ESC/POS (Web Serial · Silent)' },
                            { value: 'rawbt', label: 'Android Bluetooth ESC/POS (RawBT)' },
                            { value: 'bridge', label: 'Local LAN / POS Print Bridge Webhook' },
                          ]}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                          Paper Roll Width
                        </label>
                        <CustomDropdown
                          value={printerForm.paperWidth}
                          onChange={(val) =>
                            setPrinterForm((p) => ({
                              ...p,
                              paperWidth: val === '58mm' ? '58mm' : '80mm',
                            }))
                          }
                          ariaLabel="Paper roll width"
                          options={[
                            { value: '80mm', label: '80mm (Standard Thermal POS / KOT)' },
                            { value: '58mm', label: '58mm (Compact / Mobile Bluetooth)' },
                          ]}
                        />
                      </div>
                    </div>

                    {printerForm.mode === 'bridge' && (
                      <div>
                        <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                          Local Print Bridge URL
                        </label>
                        <input
                          type="url"
                          value={printerForm.bridgeUrl}
                          onChange={(e) =>
                            setPrinterForm((p) => ({ ...p, bridgeUrl: e.target.value }))
                          }
                          placeholder="http://localhost:9100/print"
                          className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                        />
                      </div>
                    )}

                    <label className="flex items-center gap-2.5 text-xs font-medium text-[#3C3C43] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={printerForm.autoPrintKot}
                        onChange={(e) =>
                          setPrinterForm((p) => ({ ...p, autoPrintKot: e.target.checked }))
                        }
                        className="w-4 h-4 rounded accent-[#007AFF]"
                      />
                      Auto-print KOT ticket on Kitchen Display when a new order arrives
                    </label>
                  </div>
                )}

                {printerForm.enabled && (
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => void handleTestThermalPrint()}
                      className="h-10 px-4 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black text-xs font-semibold cursor-pointer ios-press"
                    >
                      Test Print
                    </button>
                    <button
                      type="submit"
                      disabled={printerBusy || !isPrinterDirty}
                      className="h-10 px-5 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ios-press"
                    >
                      {printerBusy ? 'Saving...' : 'Save Printer Settings'}
                    </button>
                  </div>
                )}
              </form>

              {/* Online Payment (PayHere Sandbox - Localhost Only) */}
              {isLocalhostBrowser() && (
                <LocalPayHereSettingsCard
                  restaurant={data.restaurant}
                  token={session.token}
                  onUpdated={(nextRest, msg) => {
                    setData((prev) => (prev ? { ...prev, restaurant: nextRest } : prev));
                    setStatusNotice({ message: msg });
                  }}
                  onError={(msg) => setStatusNotice({ message: msg })}
                />
              )}

              {/* Offline Mode & Local LAN Hub */}
              <LocalLanSettingsCard
                restaurant={data.restaurant}
                token={session.token}
                onUpdated={(nextRest, msg) => {
                  setData((prev) => (prev ? { ...prev, restaurant: nextRest } : prev));
                  setStatusNotice({ message: msg });
                }}
                onError={(msg) => setStatusNotice({ message: msg })}
              />

              {/* Hotel Room Reservations & Check-In */}
              <div className="bg-white dark:bg-[#1C1C1E] border border-black/8 dark:border-white/10 rounded-2xl p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="w-10 h-10 rounded-full bg-purple-100 dark:bg-purple-500/15 text-purple-700 dark:text-purple-300 flex items-center justify-center shrink-0">
                      <BedDouble className="w-5 h-5" />
                    </span>
                    <div>
                      <h2 className="text-base font-bold text-black dark:text-white">
                        Hotel Room Reservations &amp; Check-In
                      </h2>
                      <p className="text-xs text-[#3C3C43]/70 dark:text-slate-400">
                        Enable one-time QR check-in passes, manual ID verification, PDPA 2027 guest register &amp; Booking.com iCal sync.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 self-start sm:self-auto">
                    <span className="text-xs font-semibold text-[#3C3C43] dark:text-slate-300">
                      {data.restaurant.reservationsEnabled ? 'Enabled' : 'Disabled'}
                    </span>
                    <IosSwitch
                      checked={Boolean(data.restaurant.reservationsEnabled)}
                      ariaLabel="Toggle Hotel Room Reservations"
                      onToggle={async () => {
                        try {
                          const res = await apiRequest<{ restaurant: Restaurant }>('/api/tenant/settings', {
                            method: 'PATCH',
                            token: session.token,
                            body: { reservationsEnabled: !data.restaurant.reservationsEnabled },
                          });
                          setData((prev) => (prev ? { ...prev, restaurant: res.restaurant } : prev));
                          setStatusNotice({
                            message: res.restaurant.reservationsEnabled
                              ? 'Room Reservations enabled in Admin & Cashier.'
                              : 'Room Reservations hidden.',
                          });
                        } catch (err) {
                          handleApiError(err, 'Could not update Reservations setting.');
                        }
                      }}
                    />
                  </div>
                </div>
                {data.restaurant.reservationsEnabled && (
                  <div className="pt-3 border-t border-black/6 dark:border-white/10 space-y-2">
                    <label className="block text-xs font-semibold text-[#3C3C43] dark:text-slate-300">
                      Booking.com iCal (.ics) Feed URL (optional)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="url"
                        defaultValue={data.restaurant.bookingIcalUrl ?? ''}
                        id="tz-booking-ical-url"
                        placeholder="https://admin.booking.com/hotel/hoteladmin/ical.html?..."
                        className="flex-1 h-9 px-3 rounded-xl bg-slate-50 dark:bg-[#2C2C2E] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          const el = document.getElementById('tz-booking-ical-url') as HTMLInputElement | null;
                          try {
                            const res = await apiRequest<{ restaurant: Restaurant }>('/api/tenant/settings', {
                              method: 'PATCH',
                              token: session.token,
                              body: { bookingIcalUrl: el?.value ?? '' },
                            });
                            setData((prev) => (prev ? { ...prev, restaurant: res.restaurant } : prev));
                            setStatusNotice({ message: 'Booking.com iCal URL saved.' });
                          } catch (err) {
                            handleApiError(err, 'Could not save Booking.com iCal URL.');
                          }
                        }}
                        className="h-9 px-4 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-semibold cursor-pointer"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="bg-white dark:bg-[#1C1C1E] rounded-2xl border border-black/6 dark:border-white/10 p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="w-10 h-10 rounded-full bg-[#007AFF]/12 text-[#007AFF] flex items-center justify-center shrink-0">
                      <Gamepad2 className="w-5 h-5" />
                    </span>
                    <div>
                      <h2 className="text-base font-bold text-black">
                        Table Games &amp; Scoreboard
                      </h2>
                      <p className="text-xs text-[#3C3C43]/70">
                        Let guests play Tic-Tac-Toe, Memory Match &amp; Quick Reflex in Table Hub while waiting.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 self-start sm:self-auto">
                    <span className="text-xs font-semibold text-[#3C3C43]">
                      {data.restaurant.gamesEnabled !== false ? 'Enabled' : 'Disabled'}
                    </span>
                    <IosSwitch
                      checked={data.restaurant.gamesEnabled !== false}
                      loading={gamesBusy}
                      ariaLabel="Toggle Table Games in Guest Menu"
                      onToggle={() => handleToggleGames(data.restaurant.gamesEnabled === false)}
                    />
                  </div>
                </div>

                <div className="pt-3 border-t border-black/6 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-black inline-flex items-center gap-1.5">
                      <Trophy className="w-4 h-4 text-[#FF9500]" />
                      Current Leaderboard
                      <CountBubble count={gameStandings.length} />
                    </h3>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={gamesBusy}
                        onClick={() => void loadGameLeaderboard(data.restaurant.slug)}
                        className="h-8 px-3 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-black inline-flex items-center gap-1 cursor-pointer ios-press"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Refresh
                      </button>
                      <button
                        type="button"
                        disabled={gamesBusy || (gameStandings.length === 0 && gameRecent.length === 0)}
                        onClick={() => void handleResetGameLeaderboard()}
                        className="h-8 px-3 rounded-full bg-[#FF3B30]/10 hover:bg-[#FF3B30]/20 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold text-[#FF3B30] inline-flex items-center gap-1 cursor-pointer ios-press"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Reset Scoreboard
                      </button>
                    </div>
                  </div>

                  {gameStandings.length === 0 ? (
                    <p className="text-xs text-[#3C3C43]/65 py-2">
                      No game scores recorded yet. Guests can open Table Hub &rarr; Table Games &amp; Scoreboard to play.
                    </p>
                  ) : (
                    <div className="divide-y divide-black/6">
                      {gameStandings.slice(0, 8).map((row, idx) => (
                        <div
                          key={`${row.locationType}:${row.tableNumber}`}
                          className="py-2.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-6 h-6 rounded-full bg-[#F2F2F7] text-[11px] font-bold text-black flex items-center justify-center shrink-0 tabular-nums">
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <div className="font-bold text-black truncate">
                                {formatLocationTitle(row.locationType, row.tableNumber)}
                              </div>
                              <div className="text-[11px] text-[#3C3C43]/65 truncate">
                                {row.wins} {row.wins === 1 ? 'win' : 'wins'} &middot; Last player: {row.lastPlayer}
                              </div>
                            </div>
                          </div>
                          <span className="font-extrabold text-black tabular-nums shrink-0">
                            {row.totalPoints} pts
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* NOTIFICATIONS TAB */}
          {section === 'notifications' && (
            <div className="bg-white border border-black/8 rounded-[22px] p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-black flex items-center gap-2">
                    <Bell className="w-4 h-4 text-[#007AFF]" />
                    Store Notifications &amp; Cancel Requests
                    {actionRequiredAdminNotifs > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-[#FF3B30]/15 text-[#FF3B30] text-[10px] font-bold">
                        {actionRequiredAdminNotifs} Action Required
                      </span>
                    )}
                  </h2>
                  <p className="text-xs text-[#3C3C43]/70 mt-0.5">
                    Review waiter/kitchen order cancellation requests and store alerts in real time.
                  </p>
                </div>
                {unreadAdminNotifs > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleMarkAllAdminNotifsRead()}
                    className="h-8 px-3 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black text-xs font-semibold inline-flex items-center gap-1 cursor-pointer self-start sm:self-auto"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    Mark all read
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'all', label: 'All', count: adminNotifications.length },
                      { id: 'unread', label: 'Unread', count: unreadAdminNotifs },
                      { id: 'action', label: 'Action Required', count: actionRequiredAdminNotifs },
                    ] as const
                  ).map((pill) => (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setAdminNotifFilter(pill.id)}
                      className={`h-8 px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition ${
                        adminNotifFilter === pill.id
                          ? 'bg-black text-white'
                          : 'bg-[#F2F2F7] text-[#3C3C43] hover:bg-[#E5E5EA]'
                      }`}
                    >
                      <span>{pill.label}</span>
                      <CountBubble
                        count={pill.count}
                        tone={adminNotifFilter === pill.id ? 'inverted' : 'neutral'}
                      />
                    </button>
                  ))}
                </div>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#3C3C43]/50 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={adminNotifSearch}
                    onChange={(e) => setAdminNotifSearch(e.target.value)}
                    placeholder="Search notifications..."
                    className="w-full sm:w-64 h-8 pl-8 pr-3 rounded-xl bg-[#F2F2F7] border border-black/6 text-xs focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                  />
                </div>
              </div>

              {(() => {
                const filtered = adminNotifications.filter((n) => {
                  if (adminNotifFilter === 'unread' && n.read) return false;
                  if (adminNotifFilter === 'action' && (!n.actionRequired || n.resolved)) return false;
                  const q = adminNotifSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    n.title.toLowerCase().includes(q) ||
                    n.message.toLowerCase().includes(q) ||
                    n.actorName.toLowerCase().includes(q)
                  );
                });
                if (filtered.length === 0) {
                  return (
                    <div className="rounded-2xl bg-[#F2F2F7] px-4 py-8 text-center text-xs text-[#3C3C43]/70">
                      No notifications match this filter.
                    </div>
                  );
                }
                return (
                  <div className="divide-y divide-black/6">
                    {filtered.map((n) => (
                      <div
                        key={n.id}
                        className={`py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs ${
                          !n.read ? 'bg-[#007AFF]/[0.03] -mx-3 px-3 rounded-xl' : ''
                        }`}
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            {!n.read && <span className="w-2 h-2 rounded-full bg-[#007AFF] shrink-0" />}
                            <span className="font-bold text-black">{n.title}</span>
                            {n.resolved && (
                              <span className="px-2 py-0.5 rounded-full bg-[#34C759]/15 text-[#15803D] text-[10px] font-bold">
                                Resolved
                              </span>
                            )}
                          </div>
                          <p className="text-[#3C3C43]/85 leading-relaxed">{n.message}</p>
                          <div className="text-[11px] text-[#3C3C43]/60">
                            By {n.actorName} · {new Date(n.createdAt).toLocaleString()}
                          </div>
                          {n.resolutionNote && (
                            <div className="text-[11px] font-medium text-[#15803D]">
                              {n.resolutionNote}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {n.kind === 'cancel_request' && n.orderId && !n.resolved && (
                            <>
                              <button
                                type="button"
                                disabled={cancelDecisionBusyId === n.orderId}
                                onClick={() => void handleCancelDecision(n.orderId!, 'approve')}
                                className="h-8 px-3 rounded-full bg-[#FF3B30] hover:bg-[#E0352B] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                              >
                                Approve Cancel
                              </button>
                              <button
                                type="button"
                                disabled={cancelDecisionBusyId === n.orderId}
                                onClick={() => void handleCancelDecision(n.orderId!, 'reject')}
                                className="h-8 px-3 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black text-xs font-semibold cursor-pointer disabled:opacity-50"
                              >
                                Keep Order
                              </button>
                            </>
                          )}
                          {!n.read && (
                            <button
                              type="button"
                              onClick={() => void handleMarkAdminNotifRead(n.id)}
                              className="h-8 px-2.5 rounded-full bg-[#007AFF]/10 text-[#007AFF] text-[11px] font-semibold cursor-pointer"
                            >
                              Mark read
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>
          )}

          {/* SECURITY TAB */}
          {section === 'security' && (
            <div className="space-y-6">
              {/* Google / Device Passkeys (WebAuthn) */}
              <div className="bg-white border border-black/8 rounded-2xl p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-black flex items-center gap-2">
                      <Fingerprint className="w-4 h-4 text-[#007AFF]" />
                      Google &amp; Device Passkeys (WebAuthn)
                    </h2>
                    <p className="text-xs text-[#3C3C43]/70 mt-0.5">
                      Use Touch ID, Face ID, Windows Hello, or your Google Password Manager passkey to confirm sensitive actions (Billing/VAT, Staff, QR, and Security changes).
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-end gap-2 shrink-0">
                    <div className="flex flex-col gap-1">
                      <label
                        htmlFor="admin-webauthn-label"
                        className="text-[11px] font-semibold text-[#3C3C43]/75 px-0.5"
                      >
                        New Passkey Name (Optional)
                      </label>
                      <input
                        id="admin-webauthn-label"
                        type="text"
                        value={adminPasskeyLabel}
                        onChange={(e) => setAdminPasskeyLabel(e.target.value)}
                        placeholder="e.g. Owner Phone"
                        className="h-9 px-3 rounded-xl bg-[#F2F2F7] border border-black/6 text-xs w-52 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={adminPasskeyBusy}
                      onClick={handleRegisterAdminPasskey}
                      className="h-9 px-4 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 ios-press"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {adminPasskeyBusy ? 'Registering...' : 'Register Passkey'}
                    </button>
                  </div>
                </div>

                {adminPasskeyMsg && (
                  <div
                    className={`rounded-xl px-3.5 py-2 text-xs font-medium flex items-center justify-between gap-2 border ${
                      adminPasskeyMsg.tone === 'error'
                        ? 'bg-[#FF3B30]/10 border-[#FF3B30]/20 text-[#FF3B30]'
                        : 'bg-[#007AFF]/10 border-[#007AFF]/20 text-[#007AFF]'
                    }`}
                  >
                    <span>{adminPasskeyMsg.text}</span>
                    <button
                      type="button"
                      aria-label="Dismiss message"
                      onClick={() => setAdminPasskeyMsg(null)}
                      className="p-0.5 rounded-full hover:bg-black/10 cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {adminPasskeys.length > 0 && (
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#3C3C43]/50 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={adminPasskeySearch}
                      onChange={(e) => setAdminPasskeySearch(e.target.value)}
                      placeholder="Search saved passkeys..."
                      className="w-full sm:w-72 h-9 pl-8 pr-3 rounded-xl bg-[#F2F2F7] border border-black/6 text-xs focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                    />
                  </div>
                )}

                {adminPasskeys.length === 0 ? (
                  <div className="rounded-xl bg-[#F2F2F7] px-4 py-3 text-xs text-[#3C3C43]/70">
                    No passkeys registered yet. Until you register one, sensitive actions confirm using your Admin password.
                  </div>
                ) : (
                  <div className="divide-y divide-black/6 max-h-72 overflow-y-auto pr-1">
                    {adminPasskeys
                      .filter((pk) => {
                        const q = adminPasskeySearch.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          pk.label.toLowerCase().includes(q) ||
                          pk.id.toLowerCase().includes(q)
                        );
                      })
                      .map((pk) => (
                        <div key={pk.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                          <div className="min-w-0">
                            <div className="font-semibold text-black flex items-center gap-2">
                              <span>{pk.label}</span>
                              {pk.backedUp && (
                                <span className="px-2 py-0.5 rounded-full bg-[#34C759]/15 text-[#15803D] text-[10px] font-bold">
                                  Synced Passkey
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[#3C3C43]/65">
                              Added {new Date(pk.createdAt).toLocaleDateString()}
                              {pk.lastUsedAt ? ` · Last used ${new Date(pk.lastUsedAt).toLocaleString()}` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={adminPasskeyBusy}
                            onClick={() => handleDeleteAdminPasskey(pk.id, pk.label)}
                            className="h-8 px-2.5 rounded-full bg-[#FF3B30]/10 hover:bg-[#FF3B30]/20 text-[#FF3B30] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Remove
                          </button>
                        </div>
                      ))}
                  </div>
                )}
              </div>

              {/* Email-Verified Password Change */}
              <div className="bg-white border border-black/8 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-black flex items-center gap-2">
                    <Lock className="w-4 h-4 text-[#007AFF]" />
                    Change Account Password
                  </h2>
                  <p className="text-xs text-[#3C3C43]/70 mt-0.5">
                    For security, passwords can only be changed via an encrypted link sent to <strong className="text-black">{session.user.email}</strong>.
                  </p>
                  {pwResetMsg && (
                    <div className="mt-2.5 rounded-xl bg-[#34C759]/12 border border-[#34C759]/25 px-3 py-2 text-xs font-medium text-[#15803D]">
                      {pwResetMsg}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  disabled={pwResetBusy}
                  onClick={handleRequestPasswordChangeEmail}
                  className="h-10 px-5 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-50 ios-press"
                >
                  {pwResetBusy ? 'Sending Link...' : 'Send Password Change Link'}
                </button>
              </div>

              {/* Hybrid Ownership Transfer */}
              <form
                onSubmit={handleTransferOwnership}
                className="bg-white border border-black/8 rounded-2xl p-6 space-y-4"
              >
                <div>
                  <h2 className="text-base font-bold text-black flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#007AFF]" />
                    Transfer Store Ownership
                  </h2>
                  <p className="text-xs text-[#3C3C43]/70 mt-0.5">
                    Select a confirmed Co-Admin for instant transfer, or type any new email to send an encrypted 72-hour acceptance link.
                  </p>
                </div>

                {(() => {
                  const confirmedCoAdmins = data.staff.filter(
                    (s) =>
                      s.role === 'restaurant_owner' &&
                      s.active &&
                      s.emailVerified !== false &&
                      s.email.toLowerCase() !== session.user.email.toLowerCase(),
                  );
                  return (
                    <div className="grid sm:grid-cols-12 gap-3 items-end">
                      {confirmedCoAdmins.length > 0 && (
                        <div className="sm:col-span-5">
                          <label className="block text-[11px] font-semibold text-[#3C3C43]/75 mb-1">
                            Confirmed Co-Admins
                          </label>
                          <CustomDropdown
                            value={
                              confirmedCoAdmins.some(
                                (c) => c.email.toLowerCase() === transferTargetEmail.toLowerCase(),
                              )
                                ? transferTargetEmail
                                : ''
                            }
                            onChange={(val) => {
                              if (val) setTransferTargetEmail(val);
                            }}
                            placeholder="Choose a confirmed Co-Admin..."
                            ariaLabel="Confirmed Co-Admins"
                            options={confirmedCoAdmins.map((c) => ({
                              value: c.email,
                              label: `${c.name} (${c.email})`,
                            }))}
                          />
                        </div>
                      )}
                      <div className={confirmedCoAdmins.length > 0 ? 'sm:col-span-5' : 'sm:col-span-9'}>
                        <label className="block text-[11px] font-semibold text-[#3C3C43]/75 mb-1">
                          Recipient Email (or type any email)
                        </label>
                        <input
                          type="email"
                          required
                          value={transferTargetEmail}
                          onChange={(e) => setTransferTargetEmail(e.target.value)}
                          placeholder="newowner@hotel.lk"
                          className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                        />
                      </div>
                      <div className={confirmedCoAdmins.length > 0 ? 'sm:col-span-2' : 'sm:col-span-3'}>
                        <button
                          type="submit"
                          disabled={transferBusy || !transferTargetEmail.trim()}
                          className="w-full h-10 px-4 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold cursor-pointer disabled:opacity-50 ios-press"
                        >
                          {transferBusy ? 'Sending...' : 'Transfer'}
                        </button>
                      </div>
                    </div>
                  );
                })()}

                {transferResult && (
                  <div className="rounded-xl bg-[#007AFF]/10 border border-[#007AFF]/20 p-3.5 text-xs space-y-2">
                    <div className="font-semibold text-[#007AFF]">{transferResult.message}</div>
                    {transferResult.acceptUrl && (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          readOnly
                          value={transferResult.acceptUrl}
                          className="flex-1 h-8 px-2.5 rounded-lg bg-white border border-black/10 text-[11px] font-mono text-black"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard.writeText(transferResult.acceptUrl!);
                            setStatusNotice({ message: 'Ownership acceptance link copied.' });
                          }}
                          className="h-8 px-3 rounded-lg bg-black text-white text-[11px] font-semibold cursor-pointer"
                        >
                          Copy Link
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </form>

              {/* Danger Zone: Deactivate Store (SA Approval Required) */}
              <div className="bg-white border border-[#FF3B30]/30 rounded-2xl p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-[#FF3B30] flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4" />
                      Danger Zone · Deactivate Store
                    </h2>
                    <p className="text-xs text-[#3C3C43]/75 mt-0.5">
                      Soft-deactivates your store while preserving all order &amp; VAT history. Requires typed confirmation, passkey verification, and a confirmation call from TheZeroes Super Admin to <strong className="text-black">{data.restaurant.contactPhone || 'your contact phone'}</strong>.
                    </p>
                  </div>
                  {!data.restaurant.pendingDeactivation && (
                    <button
                      type="button"
                      disabled={deactivateBusy}
                      onClick={() => {
                        setDeactivateConfirmText('');
                        setDeactivateReason('');
                        setDeactivateOpen(true);
                      }}
                      className="h-10 px-5 rounded-full bg-[#FF3B30] hover:bg-[#E0352B] text-white text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-50 ios-press"
                    >
                      Request Deactivation
                    </button>
                  )}
                </div>

                {data.restaurant.pendingDeactivation && (
                  <div className="rounded-xl bg-[#FF9500]/12 border border-[#FF9500]/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="space-y-0.5">
                      <div className="font-bold text-[#C96A00]">
                        Deactivation Pending Super Admin Approval
                      </div>
                      <div className="text-[#3C3C43]/80">
                        Requested on {new Date(data.restaurant.pendingDeactivation.requestedAt).toLocaleString()} · Super Admin will call <strong>{data.restaurant.pendingDeactivation.contactPhone}</strong> before deactivating.
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={deactivateBusy}
                      onClick={() => void handleCancelDeactivationRequest()}
                      className="h-9 px-4 rounded-full bg-white border border-black/10 hover:bg-[#F2F2F7] text-black text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      Withdraw Request
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Mobile Floating Bottom Bar (Notion Hub + Search & Quick Action) */}
      <MobileBottomBar
        visibilityClass="lg:hidden"
        layoutId="admin-mobile-nav-pill"
        items={mobileBottomItems}
        activeId={section}
        onSelect={navigateSection}
        trailingActions={
          <button
            type="button"
            aria-label="Search admin"
            onClick={() => setSearchOpen(true)}
            className="w-12 h-12 rounded-full ios-glass-pill flex items-center justify-center text-black cursor-pointer pointer-events-auto ios-press"
          >
            <Search className="w-4 h-4" />
          </button>
        }
      />

      {/* Global Search Sheet */}
      <AdminGlobalSearch
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        menuItems={data.menuItems}
        tables={data.tables}
        orders={data.orders}
        feedbacks={feedbacks}
        onJump={navigateSection}
      />

      {/* Store Close Confirmation Sheet (prevents accidental tap during active service) */}
      <IosSheet
        open={storeCloseConfirmOpen}
        onClose={() => setStoreCloseConfirmOpen(false)}
        ariaLabel="Close Store Confirmation"
        maxWidthClass="sm:max-w-md"
      >
        <div className="p-5 safe-bottom space-y-4">
          <h2 className="text-lg font-bold text-black">Close Store Now?</h2>
          <p className="text-sm text-[#3C3C43]">
            There {activeOrders.length === 1 ? 'is' : 'are'}{' '}
            <strong className="text-black">{activeOrders.length} active</strong>{' '}
            {activeOrders.length === 1 ? 'order' : 'orders'} still in the kitchen. Guests won&apos;t be
            able to place new orders while the store is closed.
          </p>
          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setStoreCloseConfirmOpen(false)}
              className="flex-1 h-11 rounded-full bg-[#F2F2F7] text-sm font-semibold text-black cursor-pointer ios-press"
            >
              Keep Open
            </button>
            <button
              type="button"
              onClick={() => {
                setStoreCloseConfirmOpen(false);
                void toggleOpenSwitch(true);
              }}
              className="flex-1 h-11 rounded-full bg-[#FF3B30] text-sm font-semibold text-white cursor-pointer ios-press"
            >
              Close Store
            </button>
          </div>
        </div>
      </IosSheet>

      {/* QR Code Preview & Printable Card Sheet */}
      <IosSheet
        open={Boolean(qrPreview)}
        onClose={() => setQrPreview(null)}
        ariaLabel="QR Code Preview"
        maxWidthClass="sm:max-w-sm"
      >
        {qrPreview && (() => {
          const qrTitle = formatLocationTitle(
            qrPreview.table.locationType,
            qrPreview.table.number,
          );
          const isRoomQr =
            normalizeLocationType(qrPreview.table.locationType, qrPreview.table.number) ===
            'room';
          return (
            <div className="p-6 safe-bottom text-center">
              <div className="flex items-center justify-between mb-3 no-print">
                <span className="text-xs font-semibold text-slate-500">
                  {isRoomQr ? 'In-Room QR Card' : 'Table QR Tent'}
                </span>
                <button
                  type="button"
                  aria-label="Close QR modal"
                  onClick={() => setQrPreview(null)}
                  className="w-8 h-8 rounded-full bg-[#767680]/12 flex items-center justify-center text-black cursor-pointer"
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
                  className="w-full h-11 px-4 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ios-press"
                >
                  <Printer className="w-4 h-4 shrink-0" />
                  Print QR Card
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void handleRegenerateQr(qrPreview.table.id)}
                    className="h-10 px-3 rounded-full bg-[#F2F2F7] text-xs font-semibold text-black hover:bg-[#E5E5EA] inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ios-press"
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
                    className="h-10 px-3 rounded-full bg-[#007AFF]/12 text-xs font-semibold text-[#007AFF] hover:bg-[#007AFF]/20 whitespace-nowrap cursor-pointer ios-press"
                  >
                    Test Scan
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
      </IosSheet>

      {/* Cancel Order Reason Sheet */}
      <IosSheet
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        ariaLabel="Cancel order"
        maxWidthClass="sm:max-w-md"
      >
        {cancelTarget && (
          <div className="p-5 sm:p-6 safe-bottom space-y-4">
            <h2 className="text-base font-bold text-black">
              Cancel Order {cancelTarget.orderNumber} (
              {formatLocationTitle(cancelTarget.locationType, cancelTarget.tableNumber)})
            </h2>
            <div>
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1.5">
                Cancellation Reason
              </label>
              <input
                type="text"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="e.g. Guest changed table or kitchen out of stock"
                className="w-full h-11 px-3.5 rounded-xl bg-[#F2F2F7] text-sm text-black focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            </div>
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="flex-1 h-11 rounded-full bg-[#F2F2F7] text-xs font-semibold text-black cursor-pointer ios-press"
              >
                Keep Order
              </button>
              <button
                type="button"
                disabled={cancelReason.trim().length < 3}
                onClick={handleCancelOrder}
                className="flex-1 h-11 rounded-full bg-[#FF3B30] hover:bg-[#E0352B] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer ios-press"
              >
                Confirm Cancel
              </button>
            </div>
          </div>
        )}
      </IosSheet>

      {/* Edit Category Sheet */}
      <IosSheet
        open={Boolean(editingCategory)}
        onClose={() => setEditingCategory(null)}
        ariaLabel="Edit Category"
        maxWidthClass="sm:max-w-md"
      >
        {editingCategory && (
          <form onSubmit={handleSaveEditCategory} className="p-5 sm:p-6 safe-bottom space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-black">Edit Category</h2>
              <button
                type="button"
                onClick={() => setEditingCategory(null)}
                aria-label="Close edit category"
                className="w-8 h-8 rounded-full bg-[#767680]/12 flex items-center justify-center text-black cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Category Name (English)
                </label>
                <input
                  type="text"
                  required
                  value={editCatName}
                  onChange={(e) => setEditCatName(e.target.value)}
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Sinhala Name (Optional)
                </label>
                <input
                  type="text"
                  value={editCatSi}
                  onChange={(e) => setEditCatSi(e.target.value)}
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
              </div>
            </div>
            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => void handleDeleteCategory(editingCategory)}
                className="h-11 px-4 rounded-full bg-[#FF3B30]/12 text-[#FF3B30] text-xs font-semibold cursor-pointer ios-press"
              >
                Delete
              </button>
              <button
                type="submit"
                className="flex-1 h-11 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold cursor-pointer ios-press"
              >
                Save Category
              </button>
            </div>
          </form>
        )}
      </IosSheet>

      {/* Edit Menu Item Sheet */}
      <IosSheet
        open={Boolean(editingItem)}
        onClose={() => setEditingItem(null)}
        ariaLabel="Edit Menu Item"
        maxWidthClass="sm:max-w-lg"
      >
        {editingItem && (
          <form onSubmit={handleSaveEditItem} className="p-5 sm:p-6 safe-bottom space-y-4 max-h-[82vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-black">Edit Menu Item</h2>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                aria-label="Close edit item"
                className="w-8 h-8 rounded-full bg-[#767680]/12 flex items-center justify-center text-black cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid sm:grid-cols-2 gap-3 max-h-[62vh] overflow-y-auto pr-0.5">
              <div>
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Item Name (English)
                </label>
                <input
                  type="text"
                  required
                  value={editItemForm.name}
                  onChange={(e) => setEditItemForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Sinhala Name
                </label>
                <input
                  type="text"
                  value={editItemForm.nameSi}
                  onChange={(e) => setEditItemForm((f) => ({ ...f, nameSi: e.target.value }))}
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Category
                </label>
                <CustomDropdown
                  ariaLabel="Dish category"
                  value={editItemForm.categoryId}
                  onChange={(val) =>
                    setEditItemForm((f) => ({ ...f, categoryId: val }))
                  }
                  options={data.categories.map((c) => ({
                    value: c.id,
                    label: c.name,
                  }))}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Price (LKR)
                </label>
                <input
                  type="number"
                  min={50}
                  required
                  value={editItemForm.price}
                  onChange={(e) => setEditItemForm((f) => ({ ...f, price: e.target.value }))}
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Prep Minutes
                </label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={editItemForm.prepMinutes}
                  onChange={(e) =>
                    setEditItemForm((f) => ({ ...f, prepMinutes: e.target.value }))
                  }
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Dish Photo (Demo or Upload WebP/AVIF)
                </label>
                <div className="flex items-center gap-2">
                  <CustomDropdown
                    ariaLabel="Edit dish photo preset"
                    value={PHOTO_CHOICES.some((p) => p.value === editItemForm.imageUrl) ? editItemForm.imageUrl : ''}
                    onChange={(val) =>
                      setEditItemForm((f) => ({ ...f, imageUrl: val }))
                    }
                    className="flex-1 min-w-0 !px-3"
                    options={PHOTO_CHOICES.map((p) => ({
                      value: p.value,
                      label: p.label,
                    }))}
                  />
                  <label className="h-10 px-3 rounded-xl bg-[#007AFF]/12 hover:bg-[#007AFF]/20 text-[#007AFF] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 ios-press">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        try {
                          const dataUrl = await processImageToDataUrl(file, { maxDim: 900 });
                          setEditItemForm((f) => ({ ...f, imageUrl: dataUrl }));
                        } catch (err) {
                          setErrorBanner(err instanceof Error ? err.message : 'Upload failed.');
                        }
                      }}
                    />
                  </label>
                </div>
                {editItemForm.imageUrl && (
                  <div className="mt-2 flex items-center gap-2">
                    <img
                      src={editItemForm.imageUrl}
                      alt="Preview"
                      className="w-10 h-10 rounded-lg object-cover border border-black/10"
                    />
                    <button
                      type="button"
                      onClick={() => setEditItemForm((f) => ({ ...f, imageUrl: '' }))}
                      className="text-[11px] font-semibold text-[#FF3B30] cursor-pointer"
                    >
                      Clear photo
                    </button>
                  </div>
                )}
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Description
                </label>
                <input
                  type="text"
                  value={editItemForm.description}
                  onChange={(e) =>
                    setEditItemForm((f) => ({ ...f, description: e.target.value }))
                  }
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Key Ingredients (comma-separated)
                </label>
                <input
                  type="text"
                  value={editItemForm.ingredients}
                  onChange={(e) =>
                    setEditItemForm((f) => ({ ...f, ingredients: e.target.value }))
                  }
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Tags (comma-separated)
                </label>
                <input
                  type="text"
                  value={editItemForm.dietaryTags}
                  onChange={(e) =>
                    setEditItemForm((f) => ({ ...f, dietaryTags: e.target.value }))
                  }
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
              </div>

              {/* Dish Modifiers & Add-ons Builder */}
              <div className="sm:col-span-2 pt-2 border-t border-black/8 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-black flex items-center gap-1.5">
                      Modifiers &amp; Add-ons
                      <CountBubble count={editOptionGroups.length} />
                    </div>
                    <p className="text-[11px] text-[#3C3C43]/70">
                      e.g., Portion (Regular / Large +LKR 400), Spice Level, Extra Cheese (+LKR 300).
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={editOptionGroups.length >= 6}
                    onClick={() =>
                      setEditOptionGroups((prev) => [
                        ...prev,
                        {
                          id: `grp-${Date.now().toString(36)}-${prev.length}`,
                          name: '',
                          nameSi: '',
                          required: false,
                          choices: [
                            {
                              id: `ch-${Date.now().toString(36)}-0`,
                              label: '',
                              labelSi: '',
                              priceDelta: 0,
                            },
                          ],
                        },
                      ])
                    }
                    className="h-8 px-3 rounded-full bg-[#007AFF]/12 hover:bg-[#007AFF]/20 text-[#007AFF] text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-40"
                  >
                    + Add Group
                  </button>
                </div>

                {editOptionGroups.map((grp, gIdx) => (
                  <div
                    key={grp.id}
                    className="rounded-2xl bg-[#F2F2F7] border border-black/6 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder="Group name (e.g. Portion, Add-ons)"
                        value={grp.name}
                        onChange={(e) =>
                          setEditOptionGroups((prev) =>
                            prev.map((g, i) =>
                              i === gIdx ? { ...g, name: e.target.value, nameSi: e.target.value } : g,
                            ),
                          )
                        }
                        className="flex-1 h-9 px-3 rounded-xl bg-white border border-black/8 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                      />
                      <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#3C3C43] shrink-0 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={grp.required}
                          onChange={(e) =>
                            setEditOptionGroups((prev) =>
                              prev.map((g, i) =>
                                i === gIdx ? { ...g, required: e.target.checked } : g,
                              ),
                            )
                          }
                          className="accent-[#007AFF] rounded"
                        />
                        Required
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setEditOptionGroups((prev) => prev.filter((_, i) => i !== gIdx))
                        }
                        className="text-[11px] font-semibold text-[#FF3B30] hover:underline shrink-0 cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      {grp.choices.map((ch, cIdx) => (
                        <div key={ch.id} className="flex items-center gap-2">
                          <input
                            type="text"
                            placeholder="Option (e.g. Extra Cheese)"
                            value={ch.label}
                            onChange={(e) =>
                              setEditOptionGroups((prev) =>
                                prev.map((g, i) =>
                                  i === gIdx
                                    ? {
                                        ...g,
                                        choices: g.choices.map((c, j) =>
                                          j === cIdx
                                            ? { ...c, label: e.target.value, labelSi: e.target.value }
                                            : c,
                                        ),
                                      }
                                    : g,
                                ),
                              )
                            }
                            className="flex-1 h-8 px-2.5 rounded-lg bg-white border border-black/8 text-xs focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                          />
                          <div className="flex items-center gap-1 shrink-0">
                            <span className="text-[11px] text-[#3C3C43]/70">+LKR</span>
                            <input
                              type="number"
                              min={0}
                              step={10}
                              value={ch.priceDelta}
                              onChange={(e) =>
                                setEditOptionGroups((prev) =>
                                  prev.map((g, i) =>
                                    i === gIdx
                                      ? {
                                          ...g,
                                          choices: g.choices.map((c, j) =>
                                            j === cIdx
                                              ? { ...c, priceDelta: Math.max(0, Number(e.target.value) || 0) }
                                              : c,
                                          ),
                                        }
                                      : g,
                                  ),
                                )
                              }
                              className="w-20 h-8 px-2 rounded-lg bg-white border border-black/8 text-xs font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                            />
                          </div>
                          {grp.choices.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setEditOptionGroups((prev) =>
                                  prev.map((g, i) =>
                                    i === gIdx
                                      ? { ...g, choices: g.choices.filter((_, j) => j !== cIdx) }
                                      : g,
                                  ),
                                )
                              }
                              className="text-[11px] text-[#FF3B30] font-semibold px-1 cursor-pointer"
                            >
                              ×
                            </button>
                          )}
                        </div>
                      ))}
                      {grp.choices.length < 10 && (
                        <button
                          type="button"
                          onClick={() =>
                            setEditOptionGroups((prev) =>
                              prev.map((g, i) =>
                                i === gIdx
                                  ? {
                                      ...g,
                                      choices: [
                                        ...g.choices,
                                        {
                                          id: `ch-${Date.now().toString(36)}-${g.choices.length}`,
                                          label: '',
                                          labelSi: '',
                                          priceDelta: 0,
                                        },
                                      ],
                                    }
                                  : g,
                              ),
                            )
                          }
                          className="text-[11px] font-semibold text-[#007AFF] hover:underline cursor-pointer pt-0.5"
                        >
                          + Add Choice
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="flex-1 h-11 rounded-full bg-[#F2F2F7] text-xs font-semibold text-black cursor-pointer ios-press"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex-1 h-11 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold cursor-pointer ios-press"
              >
                Save Changes
              </button>
            </div>
          </form>
        )}
      </IosSheet>

      {/* Edit Table / Room QR Sheet */}
      <IosSheet
        open={Boolean(editingRoom)}
        onClose={() => setEditingRoom(null)}
        ariaLabel="Edit QR Location"
        maxWidthClass="sm:max-w-sm"
      >
        {editingRoom && (() => {
          const isRoom = normalizeLocationType(editingRoom.locationType, editingRoom.number) === 'room';
          return (
            <form onSubmit={handleSaveEditRoom} className="px-6 pt-3 pb-6 sm:p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-black">
                  Edit {formatLocationTitle(editingRoom.locationType, editingRoom.number)}
                </h2>
                <button
                  type="button"
                  onClick={() => setEditingRoom(null)}
                  className="w-8 h-8 rounded-full bg-[#767680]/12 flex items-center justify-center text-black cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                    {isRoom ? 'Room Code' : 'Table Code'}
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={12}
                    value={editLocNumber}
                    onChange={(e) => setEditLocNumber(e.target.value.toUpperCase())}
                    className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                    {isRoom ? 'Max Guests' : 'Seats'}
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={24}
                    value={editLocSeats}
                    onChange={(e) => setEditLocSeats(e.target.value)}
                    className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  {isRoom ? 'Room Label' : 'Table Label'}
                </label>
                <input
                  type="text"
                  required
                  maxLength={40}
                  value={editRoomLabel}
                  onChange={(e) => setEditRoomLabel(e.target.value)}
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
              </div>
              {isRoom && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                      Rate (LKR, 0 = off)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={100}
                      value={editRoomRate}
                      onChange={(e) => setEditRoomRate(e.target.value)}
                      className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#3C3C43] mb-1">Billing Unit</label>
                    <CustomDropdown
                      value={editRoomUnit}
                      onChange={(val) => setEditRoomUnit(val as RoomRateUnit)}
                      ariaLabel="Room billing unit"
                      options={[
                        { value: 'per_night', label: 'Per Night' },
                        { value: 'fixed_stay', label: 'Fixed Stay' },
                      ]}
                    />
                  </div>
                </div>
              )}
              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingRoom(null)}
                  className="flex-1 h-11 rounded-full bg-[#F2F2F7] text-xs font-semibold text-black cursor-pointer ios-press"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editRoomBusy}
                  className="flex-1 h-11 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 ios-press"
                >
                  {editRoomBusy ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          );
        })()}
      </IosSheet>

      {/* Add Menu Item Sheet (matches Edit Menu Item UI) */}
      <IosSheet
        open={itemFormOpen}
        onClose={() => setItemFormOpen(false)}
        ariaLabel="Add Menu Item"
        maxWidthClass="sm:max-w-lg"
      >
        <form onSubmit={handleAddItem} className="p-5 sm:p-6 safe-bottom space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-black">Add Menu Item</h2>
            <button
              type="button"
              onClick={() => setItemFormOpen(false)}
              aria-label="Close add item"
              className="w-8 h-8 rounded-full bg-[#767680]/12 flex items-center justify-center text-black cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid sm:grid-cols-2 gap-3 max-h-[62vh] overflow-y-auto pr-0.5">
            <div>
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                Item Name (English)
              </label>
              <input
                type="text"
                required
                value={newItemName}
                onChange={(e) => setNewItemName(e.target.value)}
                placeholder="e.g. Iced King Coconut Espresso"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                Sinhala Name (සිංහල)
              </label>
              <input
                type="text"
                value={newItemSi}
                onChange={(e) => setNewItemSi(e.target.value)}
                placeholder="තැඹිලි එස්ප්‍රෙසෝ"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                Category
              </label>
              <CustomDropdown
                ariaLabel="New dish category"
                value={newItemCatId}
                onChange={setNewItemCatId}
                options={data.categories.map((c) => ({
                  value: c.id,
                  label: c.name,
                }))}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                Price (LKR)
              </label>
              <input
                type="number"
                min={50}
                required
                value={newItemPrice}
                onChange={(e) => setNewItemPrice(e.target.value)}
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                Prep Minutes
              </label>
              <input
                type="number"
                min={1}
                max={60}
                value={newItemPrep}
                onChange={(e) => setNewItemPrep(e.target.value)}
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                Dish Photo (Demo or Upload)
              </label>
              <div className="flex items-center gap-2">
                <CustomDropdown
                  ariaLabel="New dish photo preset"
                  value={PHOTO_CHOICES.some((p) => p.value === newItemImage) ? newItemImage : ''}
                  onChange={setNewItemImage}
                  className="flex-1 min-w-0 !px-3"
                  options={PHOTO_CHOICES.map((p) => ({
                    value: p.value,
                    label: p.label,
                  }))}
                />
                <label className="h-10 px-3 rounded-xl bg-[#007AFF]/12 hover:bg-[#007AFF]/20 text-[#007AFF] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 ios-press">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      try {
                        const dataUrl = await processImageToDataUrl(file, { maxDim: 900 });
                        setNewItemImage(dataUrl);
                      } catch (err) {
                        setErrorBanner(err instanceof Error ? err.message : 'Upload failed.');
                      }
                    }}
                  />
                </label>
              </div>
              {newItemImage && (
                <div className="mt-2 flex items-center gap-2">
                  <img
                    src={newItemImage}
                    alt="Preview"
                    className="w-10 h-10 rounded-lg object-cover border border-black/10"
                  />
                  <button
                    type="button"
                    onClick={() => setNewItemImage('')}
                    className="text-[11px] font-semibold text-[#FF3B30] cursor-pointer"
                  >
                    Clear photo
                  </button>
                </div>
              )}
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                Description
              </label>
              <input
                type="text"
                value={newItemDesc}
                onChange={(e) => setNewItemDesc(e.target.value)}
                placeholder="Short description shown on Guest menu"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                Key Ingredients (Optional · comma-separated)
              </label>
              <input
                type="text"
                value={newItemIngredients}
                onChange={(e) => setNewItemIngredients(e.target.value)}
                placeholder="e.g. Alba Cinnamon, Double Espresso, Oat Milk"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                Tags (Optional · comma-separated)
              </label>
              <input
                type="text"
                value={newItemTags}
                onChange={(e) => setNewItemTags(e.target.value)}
                placeholder="e.g. Vegetarian, Spicy, Chef Pick"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            </div>
          </div>
          <div className="flex gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setItemFormOpen(false)}
              className="flex-1 h-11 rounded-full bg-[#F2F2F7] text-xs font-semibold text-black cursor-pointer ios-press"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex-1 h-11 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold cursor-pointer ios-press"
            >
              Save Menu Item
            </button>
          </div>
        </form>
      </IosSheet>

      {/* YouTube Studio-Style Profile Picture Cropper */}
      <YoutubeStudioCropModal
        src={pfpEditorSrc}
        initialCrop={pfpCropRect}
        onClose={() => setPfpEditorSrc(null)}
        onDone={(cropped, cropRect) => {
          setPfpCropRect(cropRect);
          setSettingsForm((s) => ({ ...s, logoUrl: cropped }));
          setPfpEditorSrc(null);
        }}
      />

      {/* Unsaved Profile Changes Prompt */}
      <IosSheet
        open={Boolean(pendingNavSection)}
        onClose={() => setPendingNavSection(null)}
        ariaLabel="Unsaved Changes"
        maxWidthClass="sm:max-w-md"
      >
        <div className="p-5 sm:p-6 safe-bottom space-y-4">
          <h2 className="text-base font-bold text-black">Unsaved Profile Changes</h2>
          <p className="text-xs text-[#3C3C43] leading-relaxed">
            You have unsaved edits in <strong>Property Profile &amp; Hours</strong>. Would you like
            to save them before leaving?
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => setPendingNavSection(null)}
              className="h-10 px-4 rounded-full bg-[#F2F2F7] text-xs font-semibold text-black cursor-pointer ios-press"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                const next = pendingNavSection;
                setSettingsForm({
                  name: data.restaurant.name,
                  nameSi: data.restaurant.nameSi,
                  tagline: data.restaurant.tagline,
                  address: data.restaurant.address,
                  contactPhone: data.restaurant.contactPhone,
                  contactEmail: data.restaurant.contactEmail,
                  openingHours: data.restaurant.openingHours,
                  googleReviewUrl: data.restaurant.googleReviewUrl ?? '',
                  wifiSsid: data.restaurant.wifiSsid ?? '',
                  wifiPassword: data.restaurant.wifiPassword ?? '',
                  logoColor: data.restaurant.logoColor,
                  logoInitials: data.restaurant.logoInitials,
                  logoUrl: data.restaurant.logoUrl ?? '',
                  bannerUrl: data.restaurant.bannerUrl ?? '',
                });
                setIsEditingProfile(false);
                setPendingNavSection(null);
                if (next) performNavigateSection(next);
              }}
              className="h-10 px-4 rounded-full bg-[#FF3B30]/12 text-[#FF3B30] text-xs font-semibold cursor-pointer ios-press"
            >
              Discard
            </button>
            <button
              type="button"
              onClick={async () => {
                const next = pendingNavSection;
                setIsEditingProfile(false);
                setPendingNavSection(null);
                await handleSaveSettings({ preventDefault: () => {} } as FormEvent);
                if (next) performNavigateSection(next);
              }}
              className="flex-1 h-10 px-5 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold cursor-pointer ios-press"
            >
              Save &amp; Leave
            </button>
          </div>
        </div>
      </IosSheet>

      <IosSheet
        open={Boolean(confirmRemoveStaff)}
        onClose={() => {
          if (!removingStaff) setConfirmRemoveStaff(null);
        }}
        ariaLabel="Confirm staff removal"
        maxWidthClass="sm:max-w-md"
      >
        {confirmRemoveStaff && (
          <div className="p-6 space-y-5">
            <div>
              <h2 className="text-base font-bold text-black">
                Remove {confirmRemoveStaff.name}?
              </h2>
              <p className="text-xs text-[#3C3C43]/75 mt-1 leading-relaxed">
                This will permanently remove <span className="font-mono">{confirmRemoveStaff.email}</span> and revoke their sign-in access.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={removingStaff}
                onClick={() => setConfirmRemoveStaff(null)}
                className="h-9 px-4 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-black cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={removingStaff}
                onClick={async () => {
                  setRemovingStaff(true);
                  try {
                    await handleRemoveStaff(confirmRemoveStaff);
                    setConfirmRemoveStaff(null);
                  } finally {
                    setRemovingStaff(false);
                  }
                }}
                className="h-9 px-5 rounded-full bg-[#FF3B30] hover:bg-[#D92D20] text-white text-xs font-semibold cursor-pointer ios-press disabled:opacity-50"
              >
                {removingStaff ? 'Removing...' : 'Remove Account'}
              </button>
            </div>
          </div>
        )}
      </IosSheet>

      <IosSheet
        open={Boolean(data?.restaurant.onboardingCompleted === false && !session.user.mustChangePassword)}
        onClose={() => {}}
        ariaLabel="Confirm Property Profile & Hours"
        maxWidthClass="sm:max-w-lg"
      >
        {data && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setOnboardingBusy(true);
              try {
                const res = await apiRequest<{ restaurant: Restaurant }>('/api/tenant/settings', {
                  method: 'PATCH',
                  token: session.token,
                  body: {
                    ...settingsForm,
                    isOpen: true,
                    onboardingCompleted: true,
                  },
                });
                setData((prev) => (prev ? { ...prev, restaurant: res.restaurant } : prev));
                setStatusNotice({ message: `${res.restaurant.name} is now unlocked and open!` });
              } catch (err) {
                handleApiError(err, 'Could not complete property setup.');
              } finally {
                setOnboardingBusy(false);
              }
            }}
            className="p-6 space-y-4"
          >
            <div>
              <h2 className="text-lg font-bold text-black">
                Confirm Property Profile &amp; Hours
              </h2>
              <p className="text-xs text-[#3C3C43]/75 mt-1">
                Review or update your property details to unlock Guest QR Ordering, Kitchen, and Waiter screens.
              </p>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Hotel / Restaurant Name
                </label>
                <input
                  type="text"
                  required
                  value={settingsForm.name}
                  onChange={(e) => setSettingsForm((s) => ({ ...s, name: e.target.value }))}
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Sinhala Name
                </label>
                <input
                  type="text"
                  value={settingsForm.nameSi}
                  onChange={(e) => setSettingsForm((s) => ({ ...s, nameSi: e.target.value }))}
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">Tagline</label>
                <input
                  type="text"
                  value={settingsForm.tagline}
                  onChange={(e) => setSettingsForm((s) => ({ ...s, tagline: e.target.value }))}
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Contact Phone <span className="text-[#FF3B30]">*</span>
                </label>
                <input
                  type="tel"
                  required
                  value={settingsForm.contactPhone}
                  onChange={(e) => setSettingsForm((s) => ({ ...s, contactPhone: e.target.value }))}
                  placeholder="+94 77 123 4567"
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Google Review Link (Optional)
                </label>
                <input
                  type="url"
                  value={settingsForm.googleReviewUrl}
                  onChange={(e) => setSettingsForm((s) => ({ ...s, googleReviewUrl: e.target.value }))}
                  placeholder="https://g.page/r/.../review"
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Opening Hours
                </label>
                <OpeningHoursPicker
                  value={settingsForm.openingHours}
                  onChange={(nextHours) =>
                    setSettingsForm((s) => ({ ...s, openingHours: nextHours }))
                  }
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">Address</label>
                <input
                  type="text"
                  value={settingsForm.address}
                  onChange={(e) => setSettingsForm((s) => ({ ...s, address: e.target.value }))}
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Guest Wi-Fi Name / SSID (Optional)
                </label>
                <input
                  type="text"
                  value={settingsForm.wifiSsid}
                  onChange={(e) => setSettingsForm((s) => ({ ...s, wifiSsid: e.target.value }))}
                  placeholder="Leave blank to hide Wi-Fi in Hub"
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Guest Wi-Fi Password (Optional)
                </label>
                <input
                  type="text"
                  value={settingsForm.wifiPassword}
                  onChange={(e) => setSettingsForm((s) => ({ ...s, wifiPassword: e.target.value }))}
                  placeholder="Wi-Fi password"
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={onboardingBusy}
              className="w-full h-11 rounded-full bg-[#34C759] hover:bg-[#28B34C] text-white text-sm font-semibold cursor-pointer ios-press disabled:opacity-50"
            >
              {onboardingBusy ? 'Unlocking Store...' : 'Confirm & Open Store'}
            </button>
          </form>
        )}
      </IosSheet>

      <IosSheet
        open={Boolean(adminStepUp)}
        onClose={() => {
          if (!adminStepUpBusy) {
            setAdminStepUp(null);
            setAdminStepUpPassword('');
            setAdminStepUpError(null);
            setShowAdminPasswordFallback(false);
          }
        }}
        ariaLabel="Verify Sensitive Admin Action"
        maxWidthClass="sm:max-w-sm"
      >
        {adminStepUp && (
          <form onSubmit={handleAdminStepUpPasswordSubmit} className="px-6 pt-3 pb-6 sm:p-6 space-y-4">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-[#007AFF]/12 text-[#007AFF] flex items-center justify-center">
              <Lock className="w-6 h-6" />
            </div>
            <div className="text-center space-y-1">
              <h2 className="text-lg font-bold tracking-tight text-black">
                {adminStepUp.title}
              </h2>
              <p className="text-xs text-[#3C3C43]/75 leading-relaxed">
                {adminStepUp.description}
              </p>
            </div>

            {adminStepUpError && (
              <div className="rounded-2xl bg-[#FF3B30]/10 border border-[#FF3B30]/20 px-3.5 py-2 text-center text-xs text-[#FF3B30] font-medium">
                {adminStepUpError}
              </div>
            )}

            {hasAdminWebauthn && (
              <div className="space-y-2.5">
                <WebAuthnPasskeyPrompt
                  token={session.token}
                  label={adminStepUpBusy ? 'Confirming...' : `Passkey · ${adminStepUp.actionLabel}`}
                  onVerified={async (updated) => {
                    const current = adminStepUp;
                    onSwitchSession?.(updated);
                    setAdminScopeUnlock({
                      scope: current.scope,
                      expiresAt: Date.now() + ADMIN_SCOPE_TTL_MS,
                    });
                    setAdminStepUp(null);
                    setAdminStepUpPassword('');
                    setShowAdminPasswordFallback(false);
                    await current.execute();
                  }}
                  onError={(msg) => setAdminStepUpError(msg)}
                />
                {!showAdminPasswordFallback && (
                  <button
                    type="button"
                    onClick={() => setShowAdminPasswordFallback(true)}
                    className="w-full text-center text-[11px] font-medium text-[#3C3C43]/65 hover:text-black cursor-pointer"
                  >
                    Use account password instead
                  </button>
                )}
              </div>
            )}

            {(!hasAdminWebauthn || showAdminPasswordFallback) && (
              <PasswordInput
                required
                autoFocus
                value={adminStepUpPassword}
                onChange={(e) => setAdminStepUpPassword(e.target.value)}
                placeholder="Enter your Admin account password"
                className="w-full h-11 px-3.5 rounded-xl border border-black/15 bg-white text-sm text-black focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            )}

            <div className={hasAdminWebauthn && !showAdminPasswordFallback ? 'pt-1' : 'grid grid-cols-2 gap-2.5 pt-1'}>
              <button
                type="button"
                disabled={adminStepUpBusy}
                onClick={() => {
                  setAdminStepUp(null);
                  setAdminStepUpPassword('');
                  setAdminStepUpError(null);
                  setShowAdminPasswordFallback(false);
                }}
                className="w-full h-11 rounded-full bg-[#767680]/12 hover:bg-[#767680]/20 text-black text-sm font-semibold transition-colors cursor-pointer ios-press"
              >
                Cancel
              </button>
              {(!hasAdminWebauthn || showAdminPasswordFallback) && (
                <button
                  type="submit"
                  disabled={adminStepUpBusy}
                  className="h-11 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 ios-press"
                >
                  {adminStepUpBusy ? 'Verifying...' : adminStepUp.actionLabel}
                </button>
              )}
            </div>
          </form>
        )}
      </IosSheet>

      <ZReportPreviewModal
        open={Boolean(previewZReport)}
        onClose={() => setPreviewZReport(null)}
        report={previewZReport?.report ?? null}
        savedMeta={previewZReport?.savedMeta}
        printerConfig={data.restaurant.printerConfig}
        restaurantSlug={data.restaurant.slug}
        onError={(msg) => setStatusNotice({ message: msg })}
      />

      {/* End-of-Day Z-Report & Cash Shift Reconciliation Sheet */}
      <IosSheet
        open={zReportOpen}
        onClose={() => {
          setZReportOpen(false);
          setReconcileShift(null);
        }}
        ariaLabel="End-of-Day Z-Report"
        maxWidthClass="sm:max-w-xl"
      >
        <div className="p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-black flex items-center gap-2">
                <FileText className="w-5 h-5 text-[#007AFF]" />
                End-of-Day Z-Report
              </h2>
              <p className="text-xs text-[#3C3C43]/70">
                Daily accounting summary, Cash vs. Card totals &amp; Cash Drawer reconciliation.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setZReportOpen(false);
                setReconcileShift(null);
              }}
              className="w-8 h-8 rounded-full bg-[#F2F2F7] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <input
              type="date"
              value={zReportDate}
              onChange={(e) => {
                setZReportDate(e.target.value);
                void loadZReport(e.target.value);
              }}
              className="h-9 px-3 rounded-xl bg-[#F2F2F7] border border-black/8 text-xs font-semibold text-black"
            />
            {zReportData && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewZReport({ report: zReportData })}
                  className="h-9 px-3.5 rounded-full bg-black text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ios-press"
                >
                  <Eye className="w-3.5 h-3.5" />
                  Preview
                </button>
                <a
                  href={`/reports/z-report?date=${encodeURIComponent(zReportData.date)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-9 px-3 rounded-full bg-[#007AFF]/12 hover:bg-[#007AFF]/20 text-[#007AFF] text-xs font-semibold inline-flex items-center gap-1"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  New Tab
                </a>
                <button
                  type="button"
                  disabled={zSnapshotBusy}
                  onClick={() => void handleSaveZSnapshot()}
                  className="h-9 px-3 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  {zSnapshotBusy ? 'Saving...' : 'Save Snapshot'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void printThermalDocument(data.restaurant.printerConfig, {
                      kind: 'z_report',
                      report: zReportData,
                    }).catch((err) => handleApiError(err, 'Z-Report print failed.'))
                  }
                  className="h-9 px-3 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ios-press"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print
                </button>
                <button
                  type="button"
                  onClick={() => downloadAdminZReportCsv(zReportData)}
                  className="h-9 px-3 rounded-full bg-[#F2F2F7] text-black text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  CSV
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const blob = new Blob([JSON.stringify(zReportData, null, 2)], {
                      type: 'application/json',
                    });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `z-report-${data.restaurant.slug}-${zReportData.date}.json`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="h-9 px-3 rounded-full bg-[#F2F2F7] text-black text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  JSON
                </button>
              </div>
            )}
          </div>

          {zReportBusy || !zReportData ? (
            <div className="py-10 text-center text-xs text-[#3C3C43]/65">Loading Z-Report...</div>
          ) : (
            <div className="space-y-4 max-h-[65vh] overflow-y-auto pr-1">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="rounded-xl bg-[#F2F2F7] p-3">
                  <div className="text-[10px] text-[#3C3C43]/65 font-semibold">Grand Total</div>
                  <div className="text-sm font-extrabold text-black tabular-nums mt-0.5">
                    {formatLkr(zReportData.grandTotalLkr)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#34C759]/10 p-3">
                  <div className="text-[10px] text-[#15803D] font-semibold">Cash Collected</div>
                  <div className="text-sm font-extrabold text-[#15803D] tabular-nums mt-0.5">
                    {formatLkr(zReportData.cashCollectedLkr)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#007AFF]/10 p-3">
                  <div className="text-[10px] text-[#007AFF] font-semibold">Card Collected</div>
                  <div className="text-sm font-extrabold text-[#007AFF] tabular-nums mt-0.5">
                    {formatLkr(zReportData.cardCollectedLkr)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#F2F2F7] p-3">
                  <div className="text-[10px] text-[#3C3C43]/65 font-semibold">Orders / Void</div>
                  <div className="text-sm font-extrabold text-black tabular-nums mt-0.5">
                    {zReportData.totalOrders} / {zReportData.cancelledOrders}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl bg-[#F2F2F7] p-4 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-[#3C3C43]/75">Food &amp; Beverage</span>
                  <span className="font-semibold tabular-nums">{formatLkr(zReportData.grossFoodLkr)}</span>
                </div>
                {zReportData.roomChargesLkr > 0 && (
                  <div className="flex justify-between">
                    <span className="text-[#3C3C43]/75">Room Stay Charges</span>
                    <span className="font-semibold tabular-nums">{formatLkr(zReportData.roomChargesLkr)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-[#3C3C43]/75">Service Charge Collected</span>
                  <span className="font-semibold tabular-nums">{formatLkr(zReportData.serviceChargeLkr)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#3C3C43]/75">VAT / Tax Collected</span>
                  <span className="font-semibold tabular-nums">{formatLkr(zReportData.vatLkr)}</span>
                </div>
                {zReportData.unsettledOpenLkr > 0 && (
                  <div className="flex justify-between text-[#C96A00] pt-1 border-t border-black/6">
                    <span>Open / Unsettled Bills</span>
                    <span className="font-bold tabular-nums">{formatLkr(zReportData.unsettledOpenLkr)}</span>
                  </div>
                )}
              </div>

              {/* Cash Drawer Shifts for this date */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-black flex items-center gap-1.5">
                  Cash Drawer Shifts
                  <CountBubble count={zReportData.shifts.length} />
                </div>
                {zReportData.shifts.length === 0 ? (
                  <div className="rounded-xl bg-[#F2F2F7] p-3 text-xs text-[#3C3C43]/65">
                    No cash drawer shifts recorded for {zReportData.date}. Open Cashier POS to track shifts.
                  </div>
                ) : (
                  zReportData.shifts.map((sh) => (
                    <div
                      key={sh.id}
                      className="rounded-2xl border border-black/8 p-3.5 text-xs space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-bold text-black">
                          Opened by {sh.openedByName} · {new Date(sh.openedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            sh.status === 'reconciled'
                              ? 'bg-[#34C759]/15 text-[#15803D]'
                              : sh.status === 'closed' && (sh.varianceLkr ?? 0) !== 0
                                ? 'bg-[#FF9500]/15 text-[#C96A00]'
                                : 'bg-[#007AFF]/12 text-[#007AFF]'
                          }`}
                        >
                          {sh.status === 'closed' && (sh.varianceLkr ?? 0) !== 0
                            ? 'Variance Noted'
                            : sh.status}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-[11px] bg-[#F2F2F7] rounded-xl p-2.5">
                        <div>
                          <div className="text-[#3C3C43]/60">Float</div>
                          <div className="font-bold tabular-nums">{formatLkr(sh.openingFloatLkr)}</div>
                        </div>
                        <div>
                          <div className="text-[#3C3C43]/60">Expected</div>
                          <div className="font-bold tabular-nums">
                            {sh.expectedCashLkr !== undefined ? formatLkr(sh.expectedCashLkr) : 'Open'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#3C3C43]/60">Variance</div>
                          <div className="font-bold tabular-nums">
                            {sh.varianceLkr !== undefined
                              ? `${sh.varianceLkr >= 0 ? '+' : ''}${formatLkr(sh.varianceLkr)}`
                              : '-'}
                          </div>
                        </div>
                      </div>
                      {sh.closingNote && (
                        <div className="text-[11px] text-[#3C3C43]/80">
                          <strong>Cashier Note:</strong> {sh.closingNote}
                        </div>
                      )}
                      {sh.reconciliationNote && (
                        <div className="text-[11px] text-[#15803D]">
                          <strong>Reconciled by {sh.reconciledByName}:</strong> {sh.reconciliationNote}
                        </div>
                      )}
                      {sh.status === 'closed' && (
                        <button
                          type="button"
                          onClick={() => {
                            setReconcileShift(sh);
                            setReconcileDir((sh.varianceLkr ?? 0) < 0 ? 'out' : 'in');
                            setReconcileAmount(
                              sh.varianceLkr ? String(Math.abs(sh.varianceLkr)) : '',
                            );
                            setReconcileCategory('Owner Withdrawal');
                            setReconcileNote('');
                          }}
                          className="h-8 px-3 rounded-full bg-[#007AFF]/12 hover:bg-[#007AFF]/20 text-[#007AFF] text-[11px] font-semibold cursor-pointer"
                        >
                          Reconcile / Add Missing Entry
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>

              {reconcileShift && (
                <form
                  onSubmit={handleReconcileShiftSubmit}
                  className="rounded-2xl bg-[#007AFF]/[0.06] border border-[#007AFF]/20 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-bold text-[#007AFF]">
                      Owner Post-Close Reconciliation
                    </div>
                    <button
                      type="button"
                      onClick={() => setReconcileShift(null)}
                      className="text-xs text-[#3C3C43] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    <CustomDropdown
                      value={reconcileDir}
                      onChange={(val) => setReconcileDir(val === 'in' ? 'in' : 'out')}
                      ariaLabel="Adjustment direction"
                      options={[
                        { value: 'out', label: 'Missed Cash Out (e.g. Owner took cash)' },
                        { value: 'in', label: 'Missed Cash In (e.g. Extra change)' },
                      ]}
                    />
                    <input
                      type="number"
                      min={0}
                      value={reconcileAmount}
                      onChange={(e) => setReconcileAmount(e.target.value)}
                      placeholder="Adjustment Amount (LKR, 0 = note only)"
                      className="h-10 px-3 rounded-xl bg-white border border-black/10 text-xs tabular-nums"
                    />
                  </div>
                  <input
                    type="text"
                    value={reconcileCategory}
                    onChange={(e) => setReconcileCategory(e.target.value)}
                    placeholder="Category (e.g. Owner Withdrawal, Supplier Receipt)"
                    className="w-full h-9 px-3 rounded-xl bg-white border border-black/10 text-xs"
                  />
                  <input
                    type="text"
                    required
                    value={reconcileNote}
                    onChange={(e) => setReconcileNote(e.target.value)}
                    placeholder="Owner note (e.g. Confirmed I took LKR 2,000 for groceries)"
                    className="w-full h-9 px-3 rounded-xl bg-white border border-black/10 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={reconcileBusy}
                    className="w-full h-9 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {reconcileBusy ? 'Saving...' : 'Mark Shift Reconciled'}
                  </button>
                </form>
              )}

              {/* Saved Daily Z-Report Archive */}
              <div className="pt-3 border-t border-black/8 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-black flex items-center gap-1.5">
                    Saved Daily Z-Report Archive
                    <CountBubble count={zReportSnapshots.length} />
                  </div>
                  <span className="text-[10px] text-[#3C3C43]/60">
                    Auto-saved on shift close &amp; daily rollover (60-day history)
                  </span>
                </div>
                {zReportSnapshots.length === 0 ? (
                  <div className="rounded-xl bg-[#F2F2F7] p-3 text-xs text-[#3C3C43]/65">
                    No saved Z-Report snapshots yet. Click &ldquo;Save Snapshot&rdquo; above or close a cash drawer shift to archive a day.
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                    {zReportSnapshots.map((snap) => (
                      <div
                        key={snap.id}
                        className="rounded-xl bg-[#F2F2F7] px-3 py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-black tabular-nums">{snap.date}</span>
                            <span className="text-[9px] font-semibold uppercase px-1.5 py-0.5 rounded-full bg-white border border-black/8 text-[#3C3C43]/75">
                              {snap.trigger === 'shift_close'
                                ? 'Shift Close'
                                : snap.trigger === 'auto_daily'
                                  ? 'Auto Daily'
                                  : 'Manual'}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#3C3C43]/70 tabular-nums mt-0.5">
                            Total {formatLkr(snap.report.grandTotalLkr)} · Cash {formatLkr(snap.report.cashCollectedLkr)} · Card {formatLkr(snap.report.cardCollectedLkr)}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewZReport({
                                report: snap.report,
                                savedMeta: { savedAt: snap.savedAt, trigger: snap.trigger },
                              })
                            }
                            title="Preview Z-Report"
                            className="w-7 h-7 rounded-full bg-black text-white hover:bg-black/85 flex items-center justify-center cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void printThermalDocument(data.restaurant.printerConfig, {
                                kind: 'z_report',
                                report: snap.report,
                              }).catch((err) => handleApiError(err, 'Z-Report print failed.'))
                            }
                            title="Print Z-Report"
                            className="w-7 h-7 rounded-full bg-white border border-black/10 hover:bg-[#E5E5EA] flex items-center justify-center cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => downloadAdminZReportCsv(snap.report)}
                            className="h-7 px-2.5 rounded-full bg-white border border-black/10 hover:bg-[#E5E5EA] text-[10px] font-semibold cursor-pointer"
                          >
                            CSV
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const blob = new Blob([JSON.stringify(snap.report, null, 2)], {
                                type: 'application/json',
                              });
                              const url = URL.createObjectURL(blob);
                              const a = document.createElement('a');
                              a.href = url;
                              a.download = `z-report-${data.restaurant.slug}-${snap.date}.json`;
                              a.click();
                              URL.revokeObjectURL(url);
                            }}
                            className="h-7 px-2.5 rounded-full bg-white border border-black/10 hover:bg-[#E5E5EA] text-[10px] font-semibold cursor-pointer"
                          >
                            JSON
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </IosSheet>

      <IosSheet
        open={deactivateOpen}
        onClose={() => setDeactivateOpen(false)}
        ariaLabel="Request Store Deactivation"
        maxWidthClass="sm:max-w-md"
      >
        <form onSubmit={handleSubmitDeactivationRequest} className="px-6 pt-3 pb-6 sm:p-6 space-y-4">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-[#FF3B30]/12 text-[#FF3B30] flex items-center justify-center">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div className="text-center space-y-1">
            <h2 className="text-lg font-bold text-black">Request Store Deactivation</h2>
            <p className="text-xs text-[#3C3C43]/75 leading-relaxed">
              Your store stays active until TheZeroes Super Admin calls <strong>{data.restaurant.contactPhone || 'your contact phone'}</strong> and approves the request.
            </p>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
              Reason (Optional)
            </label>
            <input
              type="text"
              value={deactivateReason}
              onChange={(e) => setDeactivateReason(e.target.value)}
              placeholder="e.g. Seasonal closure or switching plans"
              className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#FF3B30]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
              Type <span className="font-mono text-[#FF3B30]">DEACTIVATE {data.restaurant.name.trim().toUpperCase()}</span> to continue
            </label>
            <input
              type="text"
              required
              value={deactivateConfirmText}
              onChange={(e) => setDeactivateConfirmText(e.target.value)}
              placeholder={`DEACTIVATE ${data.restaurant.name.trim().toUpperCase()}`}
              className="w-full h-10 px-3.5 rounded-xl bg-white border border-black/15 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#FF3B30]"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setDeactivateOpen(false)}
              className="h-11 rounded-full bg-[#767680]/12 hover:bg-[#767680]/20 text-black text-sm font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                deactivateConfirmText.trim().toUpperCase() !==
                `DEACTIVATE ${data.restaurant.name.trim().toUpperCase()}`
              }
              className="h-11 rounded-full bg-[#FF3B30] hover:bg-[#E0352B] text-white text-sm font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Verify with Passkey
            </button>
          </div>
        </form>
      </IosSheet>

      <IosSheet
        open={Boolean(passkeyEnrollOpen && !hasAdminWebauthn && data?.restaurant.onboardingCompleted !== false)}
        onClose={handleDismissPasskeyEnroll}
        ariaLabel="Set Up Google or Device Passkey"
        maxWidthClass="sm:max-w-md"
      >
        <div className="px-6 pt-4 pb-6 sm:p-6 space-y-4">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-[#007AFF]/12 text-[#007AFF] flex items-center justify-center">
            <Fingerprint className="w-6 h-6" />
          </div>
          <div className="text-center space-y-1">
            <h2 className="text-lg font-bold tracking-tight text-black">
              Add a Google or Device Passkey
            </h2>
            <p className="text-xs text-[#3C3C43]/75 leading-relaxed">
              Secure Billing/VAT, Staff, QR codes &amp; Security changes with 1-tap Touch ID, Face ID, Windows Hello, or your Google Password Manager passkey.
            </p>
          </div>
          <div>
            <label
              htmlFor="admin-enroll-passkey-label"
              className="block text-[11px] font-semibold text-[#3C3C43]/75 mb-1"
            >
              Device Name (Optional)
            </label>
            <input
              id="admin-enroll-passkey-label"
              type="text"
              value={adminPasskeyLabel}
              onChange={(e) => setAdminPasskeyLabel(e.target.value)}
              placeholder="e.g. Owner Phone or Reception PC"
              className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
            />
          </div>
          {adminPasskeyMsg?.tone === 'error' && (
            <div className="rounded-xl bg-[#FF3B30]/10 border border-[#FF3B30]/20 px-3.5 py-2 text-xs font-medium text-[#FF3B30]">
              {adminPasskeyMsg.text}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              disabled={adminPasskeyBusy}
              onClick={handleDismissPasskeyEnroll}
              className="h-11 rounded-full bg-[#767680]/12 hover:bg-[#767680]/20 text-black text-sm font-semibold cursor-pointer ios-press"
            >
              Skip for Now
            </button>
            <button
              type="button"
              disabled={adminPasskeyBusy}
              onClick={() => void executeRegisterAdminPasskey()}
              className="h-11 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-sm font-semibold cursor-pointer disabled:opacity-50 ios-press"
            >
              {adminPasskeyBusy ? 'Registering...' : 'Register Passkey'}
            </button>
          </div>
        </div>
      </IosSheet>

      {/* Admin Slide-Over Notifications Aside Drawer */}
      <AnimatePresence>
        {adminNotifDrawerOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setAdminNotifDrawerOpen(false)}
            className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] flex justify-end"
          >
            <motion.aside
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 280 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md bg-white h-full shadow-2xl border-l border-black/10 flex flex-col"
            >
              <div className="px-5 py-4 border-b border-black/8 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-black flex items-center gap-2">
                    <Bell className="w-4 h-4 text-[#007AFF]" />
                    Store Alerts
                  </h2>
                  <p className="text-[11px] text-[#3C3C43]/65">
                    {unreadAdminNotifs} unread · {actionRequiredAdminNotifs} pending approval
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {unreadAdminNotifs > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleMarkAllAdminNotifsRead()}
                      className="h-8 px-2.5 rounded-full bg-[#F2F2F7] text-[11px] font-semibold text-black cursor-pointer"
                    >
                      Read all
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setAdminNotifDrawerOpen(false);
                      navigateSection('notifications');
                    }}
                    className="h-8 px-2.5 rounded-full bg-[#007AFF]/12 text-[#007AFF] text-[11px] font-semibold cursor-pointer"
                  >
                    Full Tab
                  </button>
                  <button
                    type="button"
                    aria-label="Close notifications"
                    onClick={() => setAdminNotifDrawerOpen(false)}
                    className="w-8 h-8 rounded-full bg-[#F2F2F7] flex items-center justify-center text-black cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
                {adminNotifications.length === 0 ? (
                  <div className="rounded-2xl bg-[#F2F2F7] p-6 text-center text-xs text-[#3C3C43]/70">
                    No notifications yet. Waiter cancel requests and alerts will appear here.
                  </div>
                ) : (
                  adminNotifications.slice(0, 40).map((n) => (
                    <div
                      key={n.id}
                      className={`rounded-2xl border p-3.5 text-xs space-y-2 ${
                        !n.read
                          ? 'bg-[#007AFF]/[0.04] border-[#007AFF]/20'
                          : 'bg-white border-black/8'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-bold text-black">{n.title}</div>
                        <span className="text-[10px] text-[#3C3C43]/60 shrink-0">
                          {new Date(n.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="text-[#3C3C43]/80 leading-relaxed">{n.message}</p>
                      <div className="flex items-center justify-end gap-1.5 pt-1">
                        {n.kind === 'cancel_request' && n.orderId && !n.resolved && (
                          <>
                            <button
                              type="button"
                              disabled={cancelDecisionBusyId === n.orderId}
                              onClick={() => void handleCancelDecision(n.orderId!, 'approve')}
                              className="h-7 px-2.5 rounded-full bg-[#FF3B30] text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                            >
                              Approve Cancel
                            </button>
                            <button
                              type="button"
                              disabled={cancelDecisionBusyId === n.orderId}
                              onClick={() => void handleCancelDecision(n.orderId!, 'reject')}
                              className="h-7 px-2.5 rounded-full bg-[#F2F2F7] text-black text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                            >
                              Keep
                            </button>
                          </>
                        )}
                        {!n.read && (
                          <button
                            type="button"
                            onClick={() => void handleMarkAdminNotifRead(n.id)}
                            className="h-7 px-2.5 rounded-full bg-[#007AFF]/10 text-[#007AFF] text-[11px] font-semibold cursor-pointer"
                          >
                            Read
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      <InPlaceAuthModal
        open={authModalOpen}
        defaultEmail={session.user.email}
        requiredRole="restaurant_owner"
        sessionExpired={sessionExpired}
        onAuthenticate={handleInPlaceAuth}
        onClose={() => setAuthModalOpen(false)}
      />
      </div>
    </div>
  );
}
