export type UserRole = 'super_admin' | 'restaurant_owner' | 'kitchen' | 'waiter' | 'cashier';

export type Language = 'en' | 'si';

export type OrderStatus = 'received' | 'preparing' | 'ready' | 'served' | 'cancelled';

export type TableRequestType = 'call_waiter' | 'request_bill';

export type ServiceLocationType = 'table' | 'room' | 'counter';

export type ServiceMode = 'tables' | 'rooms' | 'tables_rooms';

export type StaffServiceScope = 'tables' | 'rooms' | 'both';

export type RoomRateUnit = 'per_night' | 'fixed_stay';

export interface RestaurantBillingConfig {
  serviceChargePercent: number;
  vatPercent: number;
  applyServiceChargeToRooms?: boolean;
  allowWaiterBillSettle?: boolean;
  allowCashierBillSettle?: boolean;
}

export type ThermalPrinterMode = 'browser' | 'escpos_usb' | 'rawbt' | 'bridge';

export interface RestaurantPrinterConfig {
  enabled: boolean;
  paperWidth: '80mm' | '58mm';
  mode: ThermalPrinterMode;
  bridgeUrl?: string;
  autoPrintKot?: boolean;
}

export interface RestaurantLocalLanConfig {
  enabled: boolean;
  localHubUrl: string;
  showWifiOnOfflinePage: boolean;
  preferLocalHubBanner?: boolean;
  wifiSsid?: string;
  wifiPassword?: string;
  hubSyncKey?: string;
  lastSyncedAt?: string;
  detectedLanUrls?: string[];
}

export interface RestaurantOnlinePaymentConfig {
  enabled: boolean;
  merchantId?: string;
  merchantSecret?: string;
  sandbox?: boolean;
  hasMerchantSecret?: boolean;
}

export interface Restaurant {
  id: string;
  slug: string;
  name: string;
  nameSi: string;
  tagline: string;
  address: string;
  contactPhone: string;
  contactEmail: string;
  openingHours: string;
  logoColor: string;
  logoInitials: string;
  logoUrl?: string;
  bannerUrl?: string;
  isOpen: boolean;
  isActive: boolean;
  onboardingCompleted?: boolean;
  trialStartsAt: string;
  trialEndsAt: string;
  isFullAccess?: boolean;
  planName: string;
  provisionedServiceMode?: ServiceMode;
  activeServiceMode?: ServiceMode;
  wifiSsid?: string;
  wifiPassword?: string;
  googleReviewUrl?: string;
  gamesEnabled?: boolean;
  reservationsEnabled?: boolean;
  reservationConfig?: ReservationFieldConfig;
  bookingIcalUrl?: string;
  billingConfig?: RestaurantBillingConfig;
  printerConfig?: RestaurantPrinterConfig;
  localLanConfig?: RestaurantLocalLanConfig;
  onlinePaymentConfig?: RestaurantOnlinePaymentConfig;
  pendingDeactivation?: {
    requestedAt: string;
    requestedByEmail: string;
    requestedByName: string;
    contactPhone: string;
    reason: string;
  } | null;
  createdAt: string;
}

export interface Category {
  id: string;
  restaurantId: string;
  name: string;
  nameSi: string;
  sortOrder: number;
}

export interface MenuOptionChoice {
  id: string;
  label: string;
  labelSi: string;
  priceDelta: number;
}

export interface MenuOptionGroup {
  id: string;
  name: string;
  nameSi: string;
  required: boolean;
  choices: MenuOptionChoice[];
}

export interface MenuItemRecipeEntry {
  ingredientId: string;
  quantity: number;
}

export type InventoryUnit = 'g' | 'kg' | 'ml' | 'L' | 'pcs';

export interface InventoryIngredient {
  id: string;
  restaurantId: string;
  name: string;
  unit: InventoryUnit;
  currentStock: number;
  lowStockThreshold: number;
  updatedAt: string;
}

export type InventoryLogReason =
  | 'order_deduct'
  | 'order_cancel_restore'
  | 'restock'
  | 'waste'
  | 'manual_adjust';

export interface InventoryLogEntry {
  id: string;
  restaurantId: string;
  targetType: 'dish' | 'ingredient';
  targetId: string;
  targetName: string;
  delta: number;
  newBalance: number | null;
  unit?: string;
  reason: InventoryLogReason;
  note?: string;
  actorName: string;
  createdAt: string;
}

export interface MenuItem {
  id: string;
  restaurantId: string;
  categoryId: string;
  name: string;
  nameSi: string;
  description: string;
  descriptionSi: string;
  price: number;
  imageUrl?: string;
  visualKey?: string;
  soldOut: boolean;
  prepMinutes: number;
  featured?: boolean;
  ingredients?: string[];
  dietaryTags?: string[];
  optionGroups: MenuOptionGroup[];
  /** Optional dish-level daily stock counter; null/undefined = unlimited */
  stockCount?: number | null;
  lowStockThreshold?: number;
  /** Optional daily morning prep target (par level) for 1-click Morning Reset */
  dailyParLevel?: number | null;
  /** Optional raw-ingredient recipe (BOM) mapping */
  recipe?: MenuItemRecipeEntry[];
}

export interface CafeTable {
  id: string;
  restaurantId: string;
  locationType: ServiceLocationType;
  number: string;
  label: string;
  seats: number;
  roomRateLkr?: number;
  roomRateUnit?: RoomRateUnit;
  qrCodeToken: string;
  active: boolean;
  needsCleaning?: boolean;
}

export interface SelectedOption {
  groupId: string;
  groupName: string;
  choiceId: string;
  choiceLabel: string;
  priceDelta: number;
}

export interface OrderItem {
  id: string;
  menuItemId: string;
  name: string;
  nameSi: string;
  unitPrice: number;
  quantity: number;
  selectedOptions: SelectedOption[];
  notes: string;
  lineTotal: number;
}

export type OrderChannel = 'table_qr' | 'room_qr' | 'counter_takeaway' | 'counter_dine_in';

export interface Order {
  id: string;
  orderNumber: string;
  restaurantId: string;
  restaurantSlug: string;
  tableId: string;
  tableNumber: string;
  locationType?: ServiceLocationType;
  orderChannel?: OrderChannel;
  guestDeviceId?: string;
  customerName?: string;
  customerPhone?: string;
  counterSettlement?: BillSettlement;
  status: OrderStatus;
  items: OrderItem[];
  customerNotes: string;
  subtotal: number;
  cancelReason?: string;
  cancelledByRole?: 'guest' | 'kitchen' | 'restaurant_owner' | 'waiter' | 'cashier';
  idempotencyKey: string;
  isSandbox?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TableRequest {
  id: string;
  restaurantId: string;
  restaurantSlug: string;
  tableId: string;
  tableNumber: string;
  locationType?: ServiceLocationType;
  guestDeviceId?: string;
  type: TableRequestType;
  status: 'open' | 'acknowledged';
  note?: string;
  isSandbox?: boolean;
  createdAt: string;
  acknowledgedAt?: string;
}

export type ThemePreference = 'light' | 'dark';

export interface StaffUser {
  id: string;
  restaurantId: string | null;
  managedRestaurantIds?: string[];
  name: string;
  email: string;
  pendingEmail?: string | null;
  phone?: string;
  role: UserRole;
  isCoSuperAdmin?: boolean;
  serviceScope?: StaffServiceScope;
  theme?: ThemePreference;
  emailVerified?: boolean;
  emailVerifiedAt?: string;
  mustChangePassword?: boolean;
  passkeyCount?: number;
  active: boolean;
  createdAt: string;
}

export interface ErrorLogEntry {
  id: string;
  timestamp: string;
  route: string;
  method: string;
  restaurantId?: string | null;
  message: string;
  statusCode: number;
}

export interface BackupMeta {
  filename: string;
  createdAt: string;
  sizeBytes: number;
  restaurantCount: number;
  orderCount: number;
}

export type SaNotificationKind =
  | 'deactivation_request'
  | 'ownership_transfer'
  | 'security_alert'
  | 'sa_action'
  | 'tenant_event';

export interface SuperAdminNotification {
  id: string;
  kind: SaNotificationKind;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  restaurantId?: string;
  restaurantName?: string;
  contactPhone?: string;
  actorEmail: string;
  actorRole: UserRole;
  read: boolean;
  actionRequired?: boolean;
  resolved?: boolean;
  resolutionNote?: string;
  createdAt: string;
}

export interface AuthSession {
  token: string;
  user: StaffUser;
  restaurant: Restaurant | null;
  saPasskeyVerifiedAt?: number;
}

export type TableAccessRequestStatus = 'pending' | 'approved' | 'denied';

export interface TableSession {
  id: string;
  restaurantId: string;
  tableId: string;
  tableNumber: string;
  locationType?: ServiceLocationType;
  code: string;
  status: 'active' | 'closed';
  pinVersion?: number;
  createdAt: string;
  closedAt?: string;
  approvedByUserId?: string;
  approvedByName?: string;
  failedAttemptsByDevice: Record<string, number>;
  lockedDeviceIds: string[];
  verifiedDeviceIds: string[];
  ownerDeviceId?: string;
  nights?: number;
  waiveServiceCharge?: boolean;
  settlement?: BillSettlement;
  isSandbox?: boolean;
}

export type PaymentMethod = 'cash' | 'card' | 'split';

export interface BillSettlement {
  method: PaymentMethod;
  cashAmountLkr: number;
  cardAmountLkr: number;
  totalAmountLkr: number;
  settledByName?: string;
  settledAt: string;
}

export type CashMovementDirection = 'in' | 'out';

export interface CashDrawerMovement {
  id: string;
  direction: CashMovementDirection;
  amountLkr: number;
  category: string;
  note?: string;
  recordedByName: string;
  recordedByRole: UserRole;
  createdAt: string;
}

export interface CashShiftRecord {
  id: string;
  restaurantId: string;
  openedByName: string;
  openedByUserId: string;
  openedAt: string;
  openingFloatLkr: number;
  movements: CashDrawerMovement[];
  status: 'open' | 'closed' | 'reconciled';
  closedAt?: string;
  closedByName?: string;
  cashSalesLkr?: number;
  cardSalesLkr?: number;
  expectedCashLkr?: number;
  countedCashLkr?: number;
  varianceLkr?: number;
  closingNote?: string;
  reconciledByName?: string;
  reconciledAt?: string;
  reconciliationNote?: string;
}

export interface DailyZReport {
  date: string;
  restaurantName: string;
  totalOrders: number;
  cancelledOrders: number;
  cancelledValueLkr: number;
  grossFoodLkr: number;
  roomChargesLkr: number;
  serviceChargeLkr: number;
  vatLkr: number;
  grandTotalLkr: number;
  cashCollectedLkr: number;
  cardCollectedLkr: number;
  unsettledOpenLkr: number;
  settledBillsCount: number;
  topItems: Array<{ name: string; quantity: number; revenueLkr: number }>;
  shifts: CashShiftRecord[];
}

export interface ZReportSnapshot {
  id: string;
  restaurantId: string;
  date: string;
  savedAt: string;
  trigger: 'auto_daily' | 'shift_close' | 'manual';
  report: DailyZReport;
}

export interface TableAccessRequest {
  id: string;
  restaurantId: string;
  restaurantSlug: string;
  tableId: string;
  tableNumber: string;
  locationType?: ServiceLocationType;
  guestDeviceId: string;
  sharedDeviceIds?: string[];
  /** True Uber-style 4-digit PIN shown to the guest and entered by the waiter to activate */
  pinCode?: string;
  status: TableAccessRequestStatus;
  sessionId?: string;
  createdAt: string;
  resolvedAt?: string;
  resolvedByName?: string;
  isSandbox?: boolean;
}

export type FeedbackStatus = 'new' | 'acknowledged' | 'resolved';

export interface GuestFeedback {
  id: string;
  restaurantId: string;
  tableNumber: string;
  message: string;
  rating?: number;
  kind?: 'suggestion' | 'review';
  status?: FeedbackStatus;
  resolvedAt?: string;
  createdAt: string;
}

export interface PublicTableSessionState {
  hasActiveSession: boolean;
  sessionId: string | null;
  verified: boolean;
  code: string | null;
  tableAccessToken: string | null;
  inviteToken?: string | null;
  lockedOut: boolean;
  attemptsRemaining: number;
  latestRequest: TableAccessRequest | null;
}

export type GameId = 'tictactoe' | 'memory' | 'reflex';

export interface GameScoreEntry {
  id: string;
  restaurantId: string;
  tableNumber: string;
  locationType: ServiceLocationType;
  gameId: GameId;
  playerName: string;
  points: number;
  detail?: string;
  isSandbox?: boolean;
  createdAt: string;
}

export type WsEvent =
  | { type: 'connected'; payload: { scope: string; serverTime: string } }
  | { type: 'order:created'; payload: { order: Order } }
  | { type: 'order:updated'; payload: { order: Order } }
  | { type: 'table_request:created'; payload: { request: TableRequest } }
  | { type: 'table_request:resolved'; payload: { request: TableRequest } }
  | { type: 'table_access:requested'; payload: { request: TableAccessRequest } }
  | {
      type: 'table_access:approved';
      payload: {
        request: TableAccessRequest;
        sessionId: string;
        tableId: string;
      };
    }
  | { type: 'table_access:denied'; payload: { request: TableAccessRequest } }
  | {
      type: 'table_session:updated';
      payload: { session: TableSession };
    }
  | {
      type: 'table_session:closed';
      payload: { sessionId: string; tableId: string; tableNumber: string };
    }
  | { type: 'menu:updated'; payload: { restaurantId: string } }
  | { type: 'restaurant:updated'; payload: { restaurant: Restaurant } }
  | { type: 'feedback:created'; payload: { feedback: GuestFeedback } }
  | { type: 'feedback:updated'; payload: { feedback: GuestFeedback } }
  | { type: 'feedback:deleted'; payload: { feedbackId: string; restaurantId: string } }
  | { type: 'game:score'; payload: { entry: GameScoreEntry } }
  | { type: 'staff:verified'; payload: { user: StaffUser } }
  | { type: 'admin_notification:created'; payload: { notification: AdminNotification } }
  | { type: 'app:update_available'; payload: { version: string; notifiedAt: string } };

export type AdminNotificationKind = 'cancel_request' | 'order_event' | 'security_alert' | 'low_stock';

export interface AdminNotification {
  id: string;
  restaurantId: string;
  kind: AdminNotificationKind;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  orderId?: string;
  orderNumber?: string;
  tableNumber?: string;
  locationType?: ServiceLocationType;
  requestedReason?: string;
  actorName: string;
  actorRole: UserRole;
  read: boolean;
  actionRequired?: boolean;
  resolved?: boolean;
  resolutionNote?: string;
  createdAt: string;
}

export type PushRole = 'guest' | 'waiter' | 'kitchen' | 'restaurant_owner';

export interface PushSubscriptionRecord {
  id: string;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  restaurantId: string;
  role: PushRole;
  tableId?: string;
  guestDeviceId?: string;
  serviceScope?: StaffServiceScope;
  createdAt: string;
  updatedAt: string;
}

export interface LocalSyncGuardState {
  isLocalHub: boolean;
  isFreshLocalSeed: boolean;
  cloudLinked: boolean;
  cloudHubUrl: string;
  lastCloudSyncAt: string | null;
  lastCloudSyncError: string | null;
}

export interface PlatformConfig {
  demoMode: boolean;
  demoEndedAt?: string;
  businessName: string;
  registrationNo?: string;
  businessAddress: string;
  supportEmail: string;
  supportPhone?: string;
  dpoContact?: string;
  publicAppDomain?: string;
  lastNotifiedVersion?: string;
}

export type PrivacyRequestType = 'export' | 'delete' | 'correction' | 'grievance';

export interface PrivacyRequest {
  id: string;
  type: PrivacyRequestType;
  requesterEmail: string;
  requesterName: string;
  details: string;
  status: 'open' | 'completed';
  createdAt: string;
  resolvedAt?: string;
}

export type ShopRequestStatus = 'pending' | 'approved' | 'denied' | 'converted';

export interface ShopRequest {
  id: string;
  ownerName: string;
  ownerEmail: string;
  phone: string;
  shopName: string;
  address?: string;
  serviceMode?: ServiceMode;
  tableCount?: string;
  notes?: string;
  status: ShopRequestStatus;
  createdAt: string;
  updatedAt?: string;
  convertedAt?: string;
  convertedRestaurantId?: string;
  handledBy?: string;
}

export type SyncOutboxEventKind =
  | 'order_upsert'
  | 'session_close'
  | 'shift_upsert'
  | 'feedback_create';

export interface SyncOutboxEvent {
  id: string;
  restaurantId: string;
  kind: SyncOutboxEventKind;
  payload: Record<string, unknown>;
  createdAt: string;
  syncedAt?: string;
}

export type ReservationStatus = 'reserved' | 'checked_in' | 'checked_out' | 'cancelled';

export interface ReservationFieldConfig {
  requirePhone: boolean;
  requireIdRef: boolean;
  customFields: string[];
}

export interface RoomReservation {
  id: string;
  restaurantId: string;
  tableId: string;
  roomNumber: string;
  source: 'manual' | 'booking_ical';
  externalRef?: string;
  guestName: string;
  guestPhone?: string;
  guestIdRef?: string;
  customValues?: Record<string, string>;
  checkInAt: string;
  checkOutAt: string;
  advancePaidLkr: number;
  notes?: string;
  status: ReservationStatus;
  passCode: string;
  passTokenHash?: string;
  passUsedAt?: string;
  failedPassAttempts?: number;
  passLockedUntil?: string;
  verifiedIdManually?: boolean;
  sessionId?: string;
  pdpaAcceptedAt?: string;
  createdAt: string;
  updatedAt: string;
}
