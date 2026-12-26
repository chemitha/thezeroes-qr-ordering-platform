import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AdminNotification,
  BackupMeta,
  CafeTable,
  CashShiftRecord,
  Category,
  ErrorLogEntry,
  GameScoreEntry,
  GuestFeedback,
  InventoryIngredient,
  InventoryLogEntry,
  MenuItem,
  Order,
  PlatformConfig,
  PrivacyRequest,
  ShopRequest,
  PushSubscriptionRecord,
  Restaurant,
  RoomReservation,
  ServiceLocationType,
  StaffUser,
  SuperAdminNotification,
  SyncOutboxEvent,
  TableAccessRequest,
  TableRequest,
  TableSession,
  ZReportSnapshot,
} from '../src/shared/types.js';
import {
  isOpaqueQrUid,
  normalizeLocationType,
  normalizeServiceMode,
  normalizeStaffServiceScope,
  resolveEffectiveServiceMode,
} from '../src/shared/orderLogic.js';
import { hashPassword } from './auth.js';
import {
  enqueuePgWrite,
  flushPgWrites,
  getLastKnownPgUpdatedAt,
  getPgStateUpdatedAt,
  isPgConfigured,
  loadOrSeedPgState,
} from './pgStore.js';

export interface WebAuthnCredentialRecord {
  id: string;
  publicKey: string;
  counter: number;
  transports?: string[];
  deviceType?: string;
  backedUp?: boolean;
  label?: string;
  createdAt: string;
  lastUsedAt?: string;
}

export const DB_CANARY_EMAIL = 'canary.audit@thezeroes.internal';

export interface StoredStaffUser extends StaffUser {
  passwordHash: string;
  passkeys?: WebAuthnCredentialRecord[];
  isCanary?: boolean;
}

export interface AuthEmailToken {
  id: string;
  userId: string;
  restaurantId?: string;
  kind:
    | 'verify_email'
    | 'reset_password'
    | 'unlock_property'
    | 'sa_unlock'
    | 'confirm_email_change'
    | 'accept_ownership';
  token: string;
  newEmail?: string;
  targetName?: string;
  expiresAt: string;
  createdAt: string;
}

export interface SuperAdminSecurityState {
  failedAttempts: number;
  lockedUntil: number;
  consecutiveLockouts: number;
  blocked: boolean;
  blockedAt?: string;
  lastUnlockEmailSentAt?: number;
  unlockEmailCount?: number;
  guessSummaries: string[];
  lastWebauthnVerifiedAt?: number;
}

export interface DatabaseState {
  restaurants: Restaurant[];
  categories: Category[];
  menuItems: MenuItem[];
  tables: CafeTable[];
  orders: Order[];
  tableRequests: TableRequest[];
  tableSessions: TableSession[];
  tableAccessRequests: TableAccessRequest[];
  feedbacks: GuestFeedback[];
  gameScores?: GameScoreEntry[];
  users: StoredStaffUser[];
  authTokens?: AuthEmailToken[];
  superAdminSecurity?: Record<string, SuperAdminSecurityState>;
  webauthnChallenges?: Record<string, { challenge: string; expiresAt: number }>;
  platformConfig?: PlatformConfig;
  privacyRequests?: PrivacyRequest[];
  shopRequests?: ShopRequest[];
  saNotifications?: SuperAdminNotification[];
  adminNotifications?: AdminNotification[];
  backupSnapshots?: Array<BackupMeta & { contentJson: string }>;
  cashShifts?: CashShiftRecord[];
  zReportSnapshots?: ZReportSnapshot[];
  syncOutbox?: SyncOutboxEvent[];
  appliedSyncEventIds?: string[];
  ingredients?: InventoryIngredient[];
  inventoryLogs?: InventoryLogEntry[];
  reservations?: RoomReservation[];
  isFreshLocalSeed?: boolean;
  offlineSeedAcknowledged?: boolean;
  cloudHubUrl?: string;
  lastCloudSyncAt?: string | null;
  lastCloudSyncError?: string | null;
  errorLogs: ErrorLogEntry[];
  pushSubscriptions: PushSubscriptionRecord[];
  vapidKeys?: {
    publicKey: string;
    privateKey: string;
  };
  orderSeqByRestaurant: Record<string, number>;
  lastDailyBackupDate: string;
}

const DATA_DIR = process.env.VERCEL
  ? path.join('/tmp', 'thezeroes-data')
  : path.resolve(process.cwd(), 'data');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const DB_PATH = path.join(DATA_DIR, 'db.json');

function ensureDirs(): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(BACKUP_DIR)) fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

export function generateTablePinCode(): string {
  return crypto.randomInt(1000, 10000).toString();
}

export function generateUniqueQrUid(existingTables: Pick<CafeTable, 'qrCodeToken'>[]): string {
  const used = new Set(existingTables.map((t) => t.qrCodeToken.toLowerCase()));
  let candidate = crypto.randomBytes(8).toString('hex');
  while (used.has(candidate.toLowerCase())) {
    candidate = crypto.randomBytes(8).toString('hex');
  }
  return candidate;
}

function daysFromNowIso(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

function minutesAgoIso(minutes: number): string {
  return new Date(Date.now() - minutes * 60 * 1000).toISOString();
}

function localDayHourIso(daysAgo: number, hour: number, minute: number): string {
  const d = new Date();
  d.setHours(hour, minute, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString();
}

function createInitialSeedState(): DatabaseState {
  const nowIso = new Date().toISOString();

  const restaurants: Restaurant[] = [
    {
      id: 'rest-ceylon-roast',
      slug: 'ceylon-roast',
      name: 'Ceylon Roast Hotel & Café',
      nameSi: 'සිලෝන් රෝස්ට් හෝටලය සහ කැෆේ',
      tagline: 'Colombo boutique hotel, specialty coffee, hoppers & in-room dining',
      address: '42 Galle Road, Colombo 03',
      contactPhone: '+94 11 234 5678',
      contactEmail: 'hello@ceylonroast.lk',
      openingHours: '07:00 AM – 10:30 PM',
      wifiSsid: 'CeylonRoast_Guest',
      wifiPassword: 'ceylonroast2026',
      logoColor: '#2563EB',
      logoInitials: 'CR',
      isOpen: true,
      isActive: true,
      trialStartsAt: minutesAgoIso(60 * 24 * 3),
      trialEndsAt: daysFromNowIso(11),
      planName: 'Starter Trial (14 Days)',
      provisionedServiceMode: 'tables_rooms',
      activeServiceMode: 'tables_rooms',
      createdAt: minutesAgoIso(60 * 24 * 3),
    },
    {
      id: 'rest-kandy-spice',
      slug: 'kandy-spice',
      name: 'Kandy Spice Villa & Kitchen',
      nameSi: 'මහනුවර ස්පයිස් විලා සහ කිචන්',
      tagline: 'Heritage highland rice & curry, wood-fired roti & suite room service',
      address: '118 Peradeniya Road, Kandy',
      contactPhone: '+94 81 223 9044',
      contactEmail: 'orders@kandyspice.lk',
      openingHours: '08:00 AM – 10:00 PM',
      wifiSsid: 'KandySpice_Guest',
      wifiPassword: 'kandyspice2026',
      logoColor: '#0F172A',
      logoInitials: 'KS',
      isOpen: true,
      isActive: true,
      trialStartsAt: minutesAgoIso(60 * 24 * 7),
      trialEndsAt: daysFromNowIso(7),
      planName: 'Growth Hospitality',
      provisionedServiceMode: 'tables_rooms',
      activeServiceMode: 'tables_rooms',
      createdAt: minutesAgoIso(60 * 24 * 7),
    },
  ];

  const categories: Category[] = [
    { id: 'cat-cr-coffee', restaurantId: 'rest-ceylon-roast', name: 'Coffee & Tea', nameSi: 'කෝපි සහ තේ', sortOrder: 1 },
    { id: 'cat-cr-brunch', restaurantId: 'rest-ceylon-roast', name: 'Sri Lankan Brunch', nameSi: 'උදෑසන ආහාර', sortOrder: 2 },
    { id: 'cat-cr-mains', restaurantId: 'rest-ceylon-roast', name: 'Kottu & Mains', nameSi: 'කොත්තු සහ ප්‍රධාන ආහාර', sortOrder: 3 },
    { id: 'cat-cr-sweet', restaurantId: 'rest-ceylon-roast', name: 'Coolers & Desserts', nameSi: 'සිසිල් බීම සහ අතුරුපස', sortOrder: 4 },
    { id: 'cat-ks-rice', restaurantId: 'rest-kandy-spice', name: 'Highland Plates', nameSi: 'උඩරට බත් සහ ව්‍යංජන', sortOrder: 1 },
    { id: 'cat-ks-tea', restaurantId: 'rest-kandy-spice', name: 'Tea & Refreshments', nameSi: 'තේ සහ බීම', sortOrder: 2 },
  ];

  const menuItems: MenuItem[] = [
    {
      id: 'item-iced-cinnamon-latte',
      restaurantId: 'rest-ceylon-roast',
      categoryId: 'cat-cr-coffee',
      name: 'Iced Ceylon Cinnamon Latte',
      nameSi: 'අයිස්ඩ් සිලෝන් කුරුඳු ලාටේ',
      description: 'Double-shot highland espresso layered over chilled milk with pure Alba cinnamon.',
      descriptionSi: 'පිරිසිදු සිලෝන් කුරුඳු සුවඳ සමඟ ද්විත්ව එස්ප්‍රෙසෝ සහ සිසිල් කිරි.',
      price: 980,
      imageUrl: '/images/dishes/dish_ceylon_iced_latte_1796923876536.webp',
      soldOut: false,
      prepMinutes: 5,
      optionGroups: [
        {
          id: 'og-size',
          name: 'Cup Size',
          nameSi: 'ප්‍රමාණය',
          required: true,
          choices: [
            { id: 'ch-reg', label: 'Regular', labelSi: 'සාමාන්‍ය', priceDelta: 0 },
            { id: 'ch-large', label: 'Large', labelSi: 'විශාල', priceDelta: 240 },
          ],
        },
        {
          id: 'og-milk',
          name: 'Milk Choice',
          nameSi: 'කිරි වර්ගය',
          required: false,
          choices: [
            { id: 'ch-fresh', label: 'Fresh Dairy', labelSi: 'නැවුම් කිරි', priceDelta: 0 },
            { id: 'ch-oat', label: 'Oat Milk', labelSi: 'ඕට් කිරි', priceDelta: 220 },
          ],
        },
      ],
    },
    {
      id: 'item-ceylon-ginger-tea',
      restaurantId: 'rest-ceylon-roast',
      categoryId: 'cat-cr-coffee',
      name: 'Spiced Ginger Plain Tea',
      nameSi: 'ඉඟුරු කහට තේ',
      description: 'Nuwara Eliya single-estate BOP brewed with crushed fresh ginger and kithul jaggery.',
      descriptionSi: 'නුවරඑළිය තේ සමඟ තැලූ නැවුම් ඉඟුරු සහ කිතුල් හකුරු.',
      price: 420,
      visualKey: 'ceylon_tea',
      soldOut: false,
      prepMinutes: 4,
      optionGroups: [
        {
          id: 'og-sweet',
          name: 'Sweetness',
          nameSi: 'පැණි රස',
          required: true,
          choices: [
            { id: 'ch-jaggery', label: 'Kithul Jaggery', labelSi: 'කිතුල් හකුරු සමඟ', priceDelta: 0 },
            { id: 'ch-nosugar', label: 'Unsweetened', labelSi: 'සීනි රහිත', priceDelta: 0 },
          ],
        },
      ],
    },
    {
      id: 'item-egg-hopper',
      restaurantId: 'rest-ceylon-roast',
      categoryId: 'cat-cr-brunch',
      name: 'Crispy Egg Hopper & Seeni Sambol',
      nameSi: 'බිත්තර ආප්ප සහ සීනි සම්බෝල',
      description: 'Lacy fermented coconut-milk hopper baked to order with soft yolk and spiced caramelized onion sambol.',
      descriptionSi: 'පොල් කිරි මිශ්‍ර කර සෑදූ බිත්තර ආප්පය සහ රසවත් සීනි සම්බෝල.',
      price: 680,
      imageUrl: '/images/dishes/dish_hoppers_egg_1796924108253.webp',
      soldOut: false,
      prepMinutes: 8,
      optionGroups: [
        {
          id: 'og-hopper-addon',
          name: 'Extra Hoppers',
          nameSi: 'අමතර ආප්ප',
          required: false,
          choices: [
            { id: 'ch-plain1', label: '+1 Plain Hopper', labelSi: '+1 සාමාන්‍ය ආප්ප', priceDelta: 180 },
            { id: 'ch-milk1', label: '+1 Milk Hopper', labelSi: '+1 කිරි ආප්ප', priceDelta: 240 },
          ],
        },
      ],
    },
    {
      id: 'item-pol-roti-platter',
      restaurantId: 'rest-ceylon-roast',
      categoryId: 'cat-cr-brunch',
      name: 'Pol Roti & Lunu Miris Brunch',
      nameSi: 'පොල් රොටී සහ ලුණු මිරිස්',
      description: 'Three warm grated-coconut flatbreads with fiery red chili sambol and a sunny-side egg.',
      descriptionSi: 'උණුසුම් පොල් රොටී 3ක්, ලුණු මිරිස් සහ බැදපු බිත්තරයක්.',
      price: 920,
      imageUrl: '/images/dishes/dish_pol_roti_brunch_1796924156435.webp',
      soldOut: false,
      prepMinutes: 10,
      optionGroups: [
        {
          id: 'og-spice-roti',
          name: 'Sambol Heat',
          nameSi: 'සැර ප්‍රමාණය',
          required: true,
          choices: [
            { id: 'ch-mild', label: 'Mild', labelSi: 'සැර අඩු', priceDelta: 0 },
            { id: 'ch-colombo', label: 'Colombo Hot', labelSi: 'සැර වැඩි', priceDelta: 0 },
          ],
        },
      ],
    },
    {
      id: 'item-chicken-kottu',
      restaurantId: 'rest-ceylon-roast',
      categoryId: 'cat-cr-mains',
      name: 'Roast Chicken Kottu Roti',
      nameSi: 'චිකන් කොත්තු රොටී',
      description: 'Hand-chopped godamba roti wok-tossed with spiced roast chicken, leeks, curry leaves and gravy.',
      descriptionSi: 'රෝස්ට් කළ කුකුල් මස්, කරපිංචා සහ හොදි සමඟ රසවත් කොත්තු රොටී.',
      price: 1650,
      imageUrl: '/images/dishes/dish_kottu_roti_1796923873998.webp',
      soldOut: false,
      prepMinutes: 14,
      optionGroups: [
        {
          id: 'og-kottu-style',
          name: 'Finish',
          nameSi: 'විශේෂ එකතු කිරීම්',
          required: false,
          choices: [
            { id: 'ch-cheese', label: 'Add Melted Cheese', labelSi: 'චීස් එකතු කරන්න', priceDelta: 380 },
            { id: 'ch-extra-gravy', label: 'Extra Chicken Gravy', labelSi: 'අමතර මස් හොදි', priceDelta: 150 },
          ],
        },
      ],
    },
    {
      id: 'item-string-hopper-curry',
      restaurantId: 'rest-ceylon-roast',
      categoryId: 'cat-cr-mains',
      name: 'Red Rice String Hoppers & Kiri Hodi',
      nameSi: 'රතු ඉඳිආප්ප සහ කිරි හොදි',
      description: 'Steamed red-rice string hoppers paired with creamy coconut kiri hodi and pol sambol.',
      descriptionSi: 'රතු කැකුළු ඉඳිආප්ප 10ක්, කිරි හොදි සහ පොල් සම්බෝල.',
      price: 890,
      visualKey: 'string_hoppers',
      soldOut: false,
      prepMinutes: 9,
      optionGroups: [],
    },
    {
      id: 'item-passion-cooler',
      restaurantId: 'rest-ceylon-roast',
      categoryId: 'cat-cr-sweet',
      name: 'Passionfruit & Mint Cooler',
      nameSi: 'වැල් දොඩම් සහ මින්චි සිසිල් බීම',
      description: 'Fresh local passionfruit pulp shaken with lime juice, garden mint and sparkling soda.',
      descriptionSi: 'නැවුම් වැල් දොඩම්, දෙහි සහ මින්චි කොළ මිශ්‍ර සිසිල් පානය.',
      price: 750,
      imageUrl: '/images/dishes/dish_passion_mojito_1796923882628.webp',
      soldOut: false,
      prepMinutes: 4,
      optionGroups: [],
    },
    {
      id: 'item-wattalapam',
      restaurantId: 'rest-ceylon-roast',
      categoryId: 'cat-cr-sweet',
      name: 'Cardamom Kithul Wattalapam',
      nameSi: 'කිතුල් හකුරු වටලප්පන්',
      description: 'Silky steamed coconut custard sweetened with pure kithul jaggery and topped with roasted cashews.',
      descriptionSi: 'කිතුල් හකුරු, කරදමුංගු සහ බැදපු කජු සහිත සාම්ප්‍රදායික වටලප්පන්.',
      price: 690,
      imageUrl: '/images/dishes/dish_wattalapam_cake_1796923887130.webp',
      soldOut: false,
      prepMinutes: 3,
      optionGroups: [],
    },
    // Second tenant: Kandy Spice Kitchen
    {
      id: 'item-ks-kottu',
      restaurantId: 'rest-kandy-spice',
      categoryId: 'cat-ks-rice',
      name: 'Highland Clay-Pot Chicken Kottu',
      nameSi: 'උඩරට කුකුල් මස් කොත්තු',
      description: 'Slow-braised pepper chicken tossed with flaky godamba roti and aromatic curry leaves.',
      descriptionSi: 'ගම්මිරිස් සහ කරපිංචා සුවඳින් යුත් උඩරට කුකුල් මස් කොත්තු.',
      price: 1580,
      imageUrl: '/images/dishes/dish_kottu_roti_1796923873998.webp',
      soldOut: false,
      prepMinutes: 15,
      optionGroups: [],
    },
    {
      id: 'item-ks-latte',
      restaurantId: 'rest-kandy-spice',
      categoryId: 'cat-ks-tea',
      name: 'Kandy Cinnamon Iced Coffee',
      nameSi: 'මහනුවර කුරුඳු අයිස් කෝපි',
      description: 'Single-origin Kandy arabica chilled with cinnamon syrup and condensed milk.',
      descriptionSi: 'මහනුවර කෝපි සහ කුරුඳු රසැති සිසිල් කෝපි පානය.',
      price: 890,
      imageUrl: '/images/dishes/dish_ceylon_iced_latte_1796923876536.webp',
      soldOut: false,
      prepMinutes: 5,
      optionGroups: [],
    },
  ];

  const tables: CafeTable[] = [
    { id: 'tbl-cr-1', restaurantId: 'rest-ceylon-roast', locationType: 'table', number: 'T01', label: 'Window 01', seats: 2, qrCodeToken: '4b9e2a71c0d84f12', active: true },
    { id: 'tbl-cr-2', restaurantId: 'rest-ceylon-roast', locationType: 'table', number: 'T02', label: 'Veranda 02', seats: 4, qrCodeToken: '8f1c3d59a4b72e08', active: true },
    { id: 'tbl-cr-3', restaurantId: 'rest-ceylon-roast', locationType: 'table', number: 'T03', label: 'Courtyard 03', seats: 4, qrCodeToken: '2e6a8c14f9d30b75', active: true },
    { id: 'tbl-cr-4', restaurantId: 'rest-ceylon-roast', locationType: 'table', number: 'T04', label: 'Corner Booth 04', seats: 2, qrCodeToken: 'a94f2c8e1b7d3061', active: true },
    { id: 'tbl-cr-5', restaurantId: 'rest-ceylon-roast', locationType: 'table', number: 'T05', label: 'Lounge 05', seats: 6, qrCodeToken: '6d0e5b93c2a18f47', active: true },
    { id: 'tbl-cr-6', restaurantId: 'rest-ceylon-roast', locationType: 'table', number: 'T06', label: 'Patio 06', seats: 4, qrCodeToken: 'c37b4f10e8d29a54', active: true },
    { id: 'rm-cr-101', restaurantId: 'rest-ceylon-roast', locationType: 'room', number: 'R101', label: 'Deluxe Garden Room', seats: 2, qrCodeToken: '91d4e6a2b7c3085f', active: true },
    { id: 'rm-cr-102', restaurantId: 'rest-ceylon-roast', locationType: 'room', number: 'R102', label: 'Ocean Balcony Room', seats: 2, qrCodeToken: '5f82a1c9d4e073b6', active: true },
    { id: 'rm-cr-201', restaurantId: 'rest-ceylon-roast', locationType: 'room', number: 'R201', label: 'Colombo Family Suite', seats: 4, qrCodeToken: '7c3e91b4a0d825f1', active: true },
    { id: 'rm-cr-301', restaurantId: 'rest-ceylon-roast', locationType: 'room', number: 'S301', label: 'Penthouse Suite', seats: 4, qrCodeToken: 'e19a4c7d2f068b35', active: true },
    { id: 'tbl-ks-1', restaurantId: 'rest-kandy-spice', locationType: 'table', number: 'T01', label: 'Terrace 01', seats: 4, qrCodeToken: '3b5f8e12c9a47d06', active: true },
    { id: 'tbl-ks-2', restaurantId: 'rest-kandy-spice', locationType: 'table', number: 'T02', label: 'Hall 02', seats: 2, qrCodeToken: 'd72a94c6e1b80f53', active: true },
    { id: 'tbl-ks-3', restaurantId: 'rest-kandy-spice', locationType: 'table', number: 'T03', label: 'Garden 03', seats: 6, qrCodeToken: '0f6c3a85b2d94e17', active: true },
    { id: 'rm-ks-101', restaurantId: 'rest-kandy-spice', locationType: 'room', number: 'R101', label: 'Hilltop Villa 101', seats: 2, qrCodeToken: 'b84e1d73a9f25c60', active: true },
    { id: 'rm-ks-102', restaurantId: 'rest-kandy-spice', locationType: 'room', number: 'R102', label: 'River View Suite 102', seats: 4, qrCodeToken: 'f2a79c40d1e83b65', active: true },
  ];

  const orders: Order[] = [
    {
      id: 'ord-seed-101',
      orderNumber: 'ORD-101',
      restaurantId: 'rest-ceylon-roast',
      restaurantSlug: 'ceylon-roast',
      tableId: 'tbl-cr-2',
      tableNumber: 'T02',
      status: 'preparing',
      items: [
        {
          id: 'oi-1',
          menuItemId: 'item-chicken-kottu',
          name: 'Roast Chicken Kottu Roti',
          nameSi: 'චිකන් කොත්තු රොටී',
          unitPrice: 2030,
          quantity: 1,
          selectedOptions: [
            {
              groupId: 'og-kottu-style',
              groupName: 'Finish',
              choiceId: 'ch-cheese',
              choiceLabel: 'Add Melted Cheese',
              priceDelta: 380,
            },
          ],
          notes: 'Extra curry leaves, less chili',
          lineTotal: 2030,
        },
        {
          id: 'oi-2',
          menuItemId: 'item-passion-cooler',
          name: 'Passionfruit & Mint Cooler',
          nameSi: 'වැල් දොඩම් සහ මින්චි සිසිල් බීම',
          unitPrice: 750,
          quantity: 2,
          selectedOptions: [],
          notes: '',
          lineTotal: 1500,
        },
      ],
      customerNotes: 'Serve coolers together with kottu please.',
      subtotal: 3530,
      idempotencyKey: 'seed-101',
      createdAt: minutesAgoIso(9),
      updatedAt: minutesAgoIso(6),
    },
    {
      id: 'ord-seed-102',
      orderNumber: 'ORD-102',
      restaurantId: 'rest-ceylon-roast',
      restaurantSlug: 'ceylon-roast',
      tableId: 'tbl-cr-5',
      tableNumber: 'T05',
      status: 'ready',
      items: [
        {
          id: 'oi-3',
          menuItemId: 'item-iced-cinnamon-latte',
          name: 'Iced Ceylon Cinnamon Latte',
          nameSi: 'අයිස්ඩ් සිලෝන් කුරුඳු ලාටේ',
          unitPrice: 1220,
          quantity: 2,
          selectedOptions: [
            {
              groupId: 'og-size',
              groupName: 'Cup Size',
              choiceId: 'ch-large',
              choiceLabel: 'Large',
              priceDelta: 240,
            },
          ],
          notes: 'Light ice',
          lineTotal: 2440,
        },
      ],
      customerNotes: '',
      subtotal: 2440,
      idempotencyKey: 'seed-102',
      createdAt: minutesAgoIso(14),
      updatedAt: minutesAgoIso(2),
    },
    {
      id: 'ord-seed-103',
      orderNumber: 'ORD-103',
      restaurantId: 'rest-ceylon-roast',
      restaurantSlug: 'ceylon-roast',
      tableId: 'tbl-cr-1',
      tableNumber: 'T01',
      status: 'received',
      items: [
        {
          id: 'oi-4',
          menuItemId: 'item-egg-hopper',
          name: 'Crispy Egg Hopper & Seeni Sambol',
          nameSi: 'බිත්තර ආප්ප සහ සීනි සම්බෝල',
          unitPrice: 860,
          quantity: 2,
          selectedOptions: [
            {
              groupId: 'og-hopper-addon',
              groupName: 'Extra Hoppers',
              choiceId: 'ch-plain1',
              choiceLabel: '+1 Plain Hopper',
              priceDelta: 180,
            },
          ],
          notes: 'Runny yolk please',
          lineTotal: 1720,
        },
      ],
      customerNotes: 'Table near the window.',
      subtotal: 1720,
      idempotencyKey: 'seed-103',
      createdAt: minutesAgoIso(2),
      updatedAt: minutesAgoIso(2),
    },
    {
      id: 'ord-seed-100',
      orderNumber: 'ORD-100',
      restaurantId: 'rest-ceylon-roast',
      restaurantSlug: 'ceylon-roast',
      tableId: 'tbl-cr-6',
      tableNumber: 'T06',
      status: 'served',
      items: [
        {
          id: 'oi-0',
          menuItemId: 'item-pol-roti-platter',
          name: 'Pol Roti & Lunu Miris Brunch',
          nameSi: 'පොල් රොටී සහ ලුණු මිරිස්',
          unitPrice: 920,
          quantity: 2,
          selectedOptions: [],
          notes: '',
          lineTotal: 1840,
        },
      ],
      customerNotes: '',
      subtotal: 1840,
      idempotencyKey: 'seed-100',
      createdAt: minutesAgoIso(45),
      updatedAt: minutesAgoIso(30),
    },
    // Deterministic 7-day historical service orders for analytics
    {
      id: 'ord-seed-099',
      orderNumber: 'ORD-099',
      restaurantId: 'rest-ceylon-roast',
      restaurantSlug: 'ceylon-roast',
      tableId: 'tbl-cr-3',
      tableNumber: 'T03',
      status: 'served',
      items: [
        {
          id: 'oi-h-1',
          menuItemId: 'item-chicken-kottu',
          name: 'Roast Chicken Kottu Roti',
          nameSi: 'චිකන් කොත්තු රොටී',
          unitPrice: 1650,
          quantity: 2,
          selectedOptions: [],
          notes: '',
          lineTotal: 3300,
        },
        {
          id: 'oi-h-2',
          menuItemId: 'item-wattalapam',
          name: 'Cardamom Kithul Wattalapam',
          nameSi: 'කිතුල් හකුරු වටලප්පන්',
          unitPrice: 690,
          quantity: 2,
          selectedOptions: [],
          notes: '',
          lineTotal: 1380,
        },
      ],
      customerNotes: '',
      subtotal: 4680,
      idempotencyKey: 'seed-099',
      createdAt: localDayHourIso(1, 13, 15),
      updatedAt: localDayHourIso(1, 13, 40),
    },
    {
      id: 'ord-seed-098',
      orderNumber: 'ORD-098',
      restaurantId: 'rest-ceylon-roast',
      restaurantSlug: 'ceylon-roast',
      tableId: 'tbl-cr-1',
      tableNumber: 'T01',
      status: 'served',
      items: [
        {
          id: 'oi-h-3',
          menuItemId: 'item-iced-cinnamon-latte',
          name: 'Iced Ceylon Cinnamon Latte',
          nameSi: 'අයිස්ඩ් සිලෝන් කුරුඳු ලාටේ',
          unitPrice: 980,
          quantity: 2,
          selectedOptions: [],
          notes: '',
          lineTotal: 1960,
        },
        {
          id: 'oi-h-4',
          menuItemId: 'item-egg-hopper',
          name: 'Crispy Egg Hopper & Seeni Sambol',
          nameSi: 'බිත්තර ආප්ප සහ සීනි සම්බෝල',
          unitPrice: 680,
          quantity: 2,
          selectedOptions: [],
          notes: '',
          lineTotal: 1360,
        },
      ],
      customerNotes: '',
      subtotal: 3320,
      idempotencyKey: 'seed-098',
      createdAt: localDayHourIso(1, 9, 25),
      updatedAt: localDayHourIso(1, 9, 45),
    },
    {
      id: 'ord-seed-097',
      orderNumber: 'ORD-097',
      restaurantId: 'rest-ceylon-roast',
      restaurantSlug: 'ceylon-roast',
      tableId: 'tbl-cr-5',
      tableNumber: 'T05',
      status: 'served',
      items: [
        {
          id: 'oi-h-5',
          menuItemId: 'item-chicken-kottu',
          name: 'Roast Chicken Kottu Roti',
          nameSi: 'චිකන් කොත්තු රොටී',
          unitPrice: 2030,
          quantity: 2,
          selectedOptions: [
            {
              groupId: 'og-kottu-style',
              groupName: 'Finish',
              choiceId: 'ch-cheese',
              choiceLabel: 'Add Melted Cheese',
              priceDelta: 380,
            },
          ],
          notes: '',
          lineTotal: 4060,
        },
        {
          id: 'oi-h-6',
          menuItemId: 'item-passion-cooler',
          name: 'Passionfruit & Mint Cooler',
          nameSi: 'වැල් දොඩම් සහ මින්චි සිසිල් බීම',
          unitPrice: 750,
          quantity: 3,
          selectedOptions: [],
          notes: '',
          lineTotal: 2250,
        },
      ],
      customerNotes: '',
      subtotal: 6310,
      idempotencyKey: 'seed-097',
      createdAt: localDayHourIso(2, 19, 30),
      updatedAt: localDayHourIso(2, 19, 55),
    },
    {
      id: 'ord-seed-096',
      orderNumber: 'ORD-096',
      restaurantId: 'rest-ceylon-roast',
      restaurantSlug: 'ceylon-roast',
      tableId: 'tbl-cr-4',
      tableNumber: 'T04',
      status: 'cancelled',
      items: [
        {
          id: 'oi-h-7',
          menuItemId: 'item-string-hopper-curry',
          name: 'Red Rice String Hoppers & Kiri Hodi',
          nameSi: 'රතු ඉඳිආප්ප සහ කිරි හොදි',
          unitPrice: 890,
          quantity: 2,
          selectedOptions: [],
          notes: '',
          lineTotal: 1780,
        },
      ],
      customerNotes: '',
      subtotal: 1780,
      cancelReason: 'Guest switched tables before prep started',
      idempotencyKey: 'seed-096',
      createdAt: localDayHourIso(2, 13, 10),
      updatedAt: localDayHourIso(2, 13, 14),
    },
    {
      id: 'ord-seed-095',
      orderNumber: 'ORD-095',
      restaurantId: 'rest-ceylon-roast',
      restaurantSlug: 'ceylon-roast',
      tableId: 'tbl-cr-2',
      tableNumber: 'T02',
      status: 'served',
      items: [
        {
          id: 'oi-h-8',
          menuItemId: 'item-pol-roti-platter',
          name: 'Pol Roti & Lunu Miris Brunch',
          nameSi: 'පොල් රොටී සහ ලුණු මිරිස්',
          unitPrice: 920,
          quantity: 3,
          selectedOptions: [],
          notes: '',
          lineTotal: 2760,
        },
        {
          id: 'oi-h-9',
          menuItemId: 'item-ceylon-ginger-tea',
          name: 'Spiced Ginger Plain Tea',
          nameSi: 'ඉඟුරු කහට තේ',
          unitPrice: 420,
          quantity: 3,
          selectedOptions: [],
          notes: '',
          lineTotal: 1260,
        },
      ],
      customerNotes: '',
      subtotal: 4020,
      idempotencyKey: 'seed-095',
      createdAt: localDayHourIso(3, 13, 45),
      updatedAt: localDayHourIso(3, 14, 10),
    },
    {
      id: 'ord-seed-094',
      orderNumber: 'ORD-094',
      restaurantId: 'rest-ceylon-roast',
      restaurantSlug: 'ceylon-roast',
      tableId: 'tbl-cr-6',
      tableNumber: 'T06',
      status: 'served',
      items: [
        {
          id: 'oi-h-10',
          menuItemId: 'item-iced-cinnamon-latte',
          name: 'Iced Ceylon Cinnamon Latte',
          nameSi: 'අයිස්ඩ් සිලෝන් කුරුඳු ලාටේ',
          unitPrice: 1200,
          quantity: 2,
          selectedOptions: [],
          notes: '',
          lineTotal: 2400,
        },
        {
          id: 'oi-h-11',
          menuItemId: 'item-wattalapam',
          name: 'Cardamom Kithul Wattalapam',
          nameSi: 'කිතුල් හකුරු වටලප්පන්',
          unitPrice: 690,
          quantity: 2,
          selectedOptions: [],
          notes: '',
          lineTotal: 1380,
        },
      ],
      customerNotes: '',
      subtotal: 3780,
      idempotencyKey: 'seed-094',
      createdAt: localDayHourIso(4, 16, 20),
      updatedAt: localDayHourIso(4, 16, 40),
    },
    {
      id: 'ord-seed-093',
      orderNumber: 'ORD-093',
      restaurantId: 'rest-ceylon-roast',
      restaurantSlug: 'ceylon-roast',
      tableId: 'tbl-cr-5',
      tableNumber: 'T05',
      status: 'served',
      items: [
        {
          id: 'oi-h-12',
          menuItemId: 'item-chicken-kottu',
          name: 'Roast Chicken Kottu Roti',
          nameSi: 'චිකන් කොත්තු රොටී',
          unitPrice: 1650,
          quantity: 3,
          selectedOptions: [],
          notes: '',
          lineTotal: 4950,
        },
        {
          id: 'oi-h-13',
          menuItemId: 'item-passion-cooler',
          name: 'Passionfruit & Mint Cooler',
          nameSi: 'වැල් දොඩම් සහ මින්චි සිසිල් බීම',
          unitPrice: 750,
          quantity: 2,
          selectedOptions: [],
          notes: '',
          lineTotal: 1500,
        },
      ],
      customerNotes: '',
      subtotal: 6450,
      idempotencyKey: 'seed-093',
      createdAt: localDayHourIso(5, 19, 15),
      updatedAt: localDayHourIso(5, 19, 45),
    },
    {
      id: 'ord-seed-092',
      orderNumber: 'ORD-092',
      restaurantId: 'rest-ceylon-roast',
      restaurantSlug: 'ceylon-roast',
      tableId: 'tbl-cr-1',
      tableNumber: 'T01',
      status: 'served',
      items: [
        {
          id: 'oi-h-14',
          menuItemId: 'item-egg-hopper',
          name: 'Crispy Egg Hopper & Seeni Sambol',
          nameSi: 'බිත්තර ආප්ප සහ සීනි සම්බෝල',
          unitPrice: 680,
          quantity: 3,
          selectedOptions: [],
          notes: '',
          lineTotal: 2040,
        },
        {
          id: 'oi-h-15',
          menuItemId: 'item-ceylon-ginger-tea',
          name: 'Spiced Ginger Plain Tea',
          nameSi: 'ඉඟුරු කහට තේ',
          unitPrice: 420,
          quantity: 2,
          selectedOptions: [],
          notes: '',
          lineTotal: 840,
        },
      ],
      customerNotes: '',
      subtotal: 2880,
      idempotencyKey: 'seed-092',
      createdAt: localDayHourIso(6, 8, 40),
      updatedAt: localDayHourIso(6, 9, 5),
    },
    {
      id: 'ord-seed-091',
      orderNumber: 'ORD-091',
      restaurantId: 'rest-ceylon-roast',
      restaurantSlug: 'ceylon-roast',
      tableId: 'tbl-cr-2',
      tableNumber: 'T02',
      status: 'served',
      items: [
        {
          id: 'oi-h-16',
          menuItemId: 'item-string-hopper-curry',
          name: 'Red Rice String Hoppers & Kiri Hodi',
          nameSi: 'රතු ඉඳිආප්ප සහ කිරි හොදි',
          unitPrice: 890,
          quantity: 2,
          selectedOptions: [],
          notes: '',
          lineTotal: 1780,
        },
        {
          id: 'oi-h-17',
          menuItemId: 'item-iced-cinnamon-latte',
          name: 'Iced Ceylon Cinnamon Latte',
          nameSi: 'අයිස්ඩ් සිලෝන් කුරුඳු ලාටේ',
          unitPrice: 980,
          quantity: 1,
          selectedOptions: [],
          notes: '',
          lineTotal: 980,
        },
      ],
      customerNotes: '',
      subtotal: 2760,
      idempotencyKey: 'seed-091',
      createdAt: localDayHourIso(6, 13, 20),
      updatedAt: localDayHourIso(6, 13, 45),
    },
    // Room Service orders (live & historical)
    {
      id: 'ord-seed-104',
      orderNumber: 'ORD-104',
      restaurantId: 'rest-ceylon-roast',
      restaurantSlug: 'ceylon-roast',
      tableId: 'rm-cr-101',
      tableNumber: 'R101',
      locationType: 'room',
      status: 'received',
      items: [
        {
          id: 'oi-rm-1',
          menuItemId: 'item-pol-roti-platter',
          name: 'Pol Roti & Lunu Miris Brunch',
          nameSi: 'පොල් රොටී සහ ලුණු මිරිස්',
          unitPrice: 920,
          quantity: 2,
          selectedOptions: [],
          notes: 'Pack covered tray for room service',
          lineTotal: 1840,
        },
        {
          id: 'oi-rm-2',
          menuItemId: 'item-ceylon-ginger-tea',
          name: 'Spiced Ginger Plain Tea',
          nameSi: 'ඉඟුරු කහට තේ',
          unitPrice: 420,
          quantity: 2,
          selectedOptions: [],
          notes: '',
          lineTotal: 840,
        },
      ],
      customerNotes: 'Please bring extra napkins to Room R101.',
      subtotal: 2680,
      idempotencyKey: 'seed-104',
      createdAt: minutesAgoIso(3),
      updatedAt: minutesAgoIso(3),
    },
    {
      id: 'ord-seed-105',
      orderNumber: 'ORD-105',
      restaurantId: 'rest-ceylon-roast',
      restaurantSlug: 'ceylon-roast',
      tableId: 'rm-cr-201',
      tableNumber: 'R201',
      locationType: 'room',
      status: 'ready',
      items: [
        {
          id: 'oi-rm-3',
          menuItemId: 'item-chicken-kottu',
          name: 'Roast Chicken Kottu Roti',
          nameSi: 'චිකන් කොත්තු රොටී',
          unitPrice: 1650,
          quantity: 2,
          selectedOptions: [],
          notes: '',
          lineTotal: 3300,
        },
        {
          id: 'oi-rm-4',
          menuItemId: 'item-wattalapam',
          name: 'Cardamom Kithul Wattalapam',
          nameSi: 'කිතුල් හකුරු වටලප්පන්',
          unitPrice: 690,
          quantity: 2,
          selectedOptions: [],
          notes: '',
          lineTotal: 1380,
        },
      ],
      customerNotes: 'Suite R201 evening dining tray.',
      subtotal: 4680,
      idempotencyKey: 'seed-105',
      createdAt: minutesAgoIso(11),
      updatedAt: minutesAgoIso(1),
    },
    {
      id: 'ord-seed-090',
      orderNumber: 'ORD-090',
      restaurantId: 'rest-ceylon-roast',
      restaurantSlug: 'ceylon-roast',
      tableId: 'rm-cr-301',
      tableNumber: 'S301',
      locationType: 'room',
      status: 'served',
      items: [
        {
          id: 'oi-rm-5',
          menuItemId: 'item-string-hopper-curry',
          name: 'Red Rice String Hoppers & Kiri Hodi',
          nameSi: 'රතු ඉඳිආප්ප සහ කිරි හොදි',
          unitPrice: 890,
          quantity: 3,
          selectedOptions: [],
          notes: '',
          lineTotal: 2670,
        },
        {
          id: 'oi-rm-6',
          menuItemId: 'item-iced-cinnamon-latte',
          name: 'Iced Ceylon Cinnamon Latte',
          nameSi: 'අයිස්ඩ් සිලෝන් කුරුඳු ලාටේ',
          unitPrice: 980,
          quantity: 2,
          selectedOptions: [],
          notes: '',
          lineTotal: 1960,
        },
      ],
      customerNotes: 'Penthouse suite breakfast tray.',
      subtotal: 4630,
      idempotencyKey: 'seed-090',
      createdAt: localDayHourIso(1, 20, 10),
      updatedAt: localDayHourIso(1, 20, 35),
    },
    // Kandy Spice isolated order
    {
      id: 'ord-ks-101',
      orderNumber: 'ORD-101',
      restaurantId: 'rest-kandy-spice',
      restaurantSlug: 'kandy-spice',
      tableId: 'tbl-ks-1',
      tableNumber: 'T01',
      locationType: 'table',
      status: 'received',
      items: [
        {
          id: 'oi-ks-1',
          menuItemId: 'item-ks-kottu',
          name: 'Highland Clay-Pot Chicken Kottu',
          nameSi: 'උඩරට කුකුල් මස් කොත්තු',
          unitPrice: 1580,
          quantity: 1,
          selectedOptions: [],
          notes: 'Medium spice',
          lineTotal: 1580,
        },
      ],
      customerNotes: '',
      subtotal: 1580,
      idempotencyKey: 'seed-ks-101',
      createdAt: minutesAgoIso(4),
      updatedAt: minutesAgoIso(4),
    },
    {
      id: 'ord-ks-100',
      orderNumber: 'ORD-100',
      restaurantId: 'rest-kandy-spice',
      restaurantSlug: 'kandy-spice',
      tableId: 'tbl-ks-2',
      tableNumber: 'T02',
      locationType: 'table',
      status: 'served',
      items: [
        {
          id: 'oi-ks-2',
          menuItemId: 'item-ks-latte',
          name: 'Kandy Cinnamon Iced Coffee',
          nameSi: 'මහනුවර කුරුඳු අයිස් කෝපි',
          unitPrice: 890,
          quantity: 2,
          selectedOptions: [],
          notes: '',
          lineTotal: 1780,
        },
      ],
      customerNotes: '',
      subtotal: 1780,
      idempotencyKey: 'seed-ks-100',
      createdAt: localDayHourIso(1, 15, 30),
      updatedAt: localDayHourIso(1, 15, 50),
    },
  ];

  const tableRequests: TableRequest[] = [
    {
      id: 'req-seed-1',
      restaurantId: 'rest-ceylon-roast',
      restaurantSlug: 'ceylon-roast',
      tableId: 'tbl-cr-3',
      tableNumber: 'T03',
      locationType: 'table',
      type: 'call_waiter',
      status: 'open',
      createdAt: minutesAgoIso(3),
    },
    {
      id: 'req-seed-2',
      restaurantId: 'rest-ceylon-roast',
      restaurantSlug: 'ceylon-roast',
      tableId: 'rm-cr-201',
      tableNumber: 'R201',
      locationType: 'room',
      type: 'request_bill',
      status: 'open',
      createdAt: minutesAgoIso(2),
    },
  ];

  const users: StoredStaffUser[] = [
    {
      id: 'usr-super-1',
      restaurantId: null,
      name: 'Senul Pitigala',
      email: 'admin@thezeroes.lk',
      role: 'super_admin',
      serviceScope: 'both',
      active: true,
      passwordHash: hashPassword('demo-super'),
      createdAt: nowIso,
    },
    {
      id: 'usr-cr-owner',
      restaurantId: 'rest-ceylon-roast',
      name: 'Kavindi Perera',
      email: 'owner@ceylonroast.lk',
      role: 'restaurant_owner',
      serviceScope: 'both',
      active: true,
      passwordHash: hashPassword('demo-owner'),
      createdAt: nowIso,
    },
    {
      id: 'usr-cr-kitchen',
      restaurantId: 'rest-ceylon-roast',
      name: 'Nuwan Silva',
      email: 'kitchen@ceylonroast.lk',
      role: 'kitchen',
      serviceScope: 'both',
      active: true,
      passwordHash: hashPassword('demo-kitchen'),
      createdAt: nowIso,
    },
    {
      id: 'usr-cr-room-kitchen',
      restaurantId: 'rest-ceylon-roast',
      name: 'Kasun Perera (Room Chef)',
      email: 'room.chef@ceylonroast.lk',
      role: 'kitchen',
      serviceScope: 'rooms',
      active: true,
      passwordHash: hashPassword('demo-kitchen'),
      createdAt: nowIso,
    },
    {
      id: 'usr-cr-waiter',
      restaurantId: 'rest-ceylon-roast',
      name: 'Dilshan Fernando',
      email: 'waiter@ceylonroast.lk',
      role: 'waiter',
      serviceScope: 'both',
      active: true,
      passwordHash: hashPassword('demo-waiter'),
      createdAt: nowIso,
    },
    {
      id: 'usr-cr-room-waiter',
      restaurantId: 'rest-ceylon-roast',
      name: 'Thilini Dias (Room Runner)',
      email: 'room.runner@ceylonroast.lk',
      role: 'waiter',
      serviceScope: 'rooms',
      active: true,
      passwordHash: hashPassword('demo-waiter'),
      createdAt: nowIso,
    },
    {
      id: 'usr-cr-cashier',
      restaurantId: 'rest-ceylon-roast',
      name: 'Nethmi Silva',
      email: 'cashier@ceylonroast.lk',
      role: 'cashier',
      serviceScope: 'both',
      active: true,
      emailVerified: true,
      passwordHash: hashPassword('demo-cashier'),
      createdAt: nowIso,
    },
    {
      id: 'usr-ks-owner',
      restaurantId: 'rest-kandy-spice',
      name: 'Tharindu Bandara',
      email: 'owner@kandyspice.lk',
      role: 'restaurant_owner',
      serviceScope: 'both',
      active: true,
      passwordHash: hashPassword('demo-kandy'),
      createdAt: nowIso,
    },
  ];

  return {
    restaurants,
    categories,
    menuItems,
    tables,
    orders,
    tableRequests,
    tableSessions: [],
    tableAccessRequests: [],
    feedbacks: [],
    users,
    errorLogs: [],
    pushSubscriptions: [],
    orderSeqByRestaurant: {
      'rest-ceylon-roast': 105,
      'rest-kandy-spice': 101,
    },
    lastDailyBackupDate: '',
    platformConfig: {
      demoMode: true,
      businessName: 'TheZeroes Hospitality Systems',
      registrationNo: 'PV-000000 (Update in Super Admin)',
      businessAddress: 'Colombo, Sri Lanka',
      supportEmail: 'support@thezeroes.lk',
      supportPhone: '+94 11 000 0000',
      dpoContact: 'privacy@thezeroes.lk',
    },
    privacyRequests: [],
    shopRequests: [],
  };
}

function migrateAndNormalizeDb(state: DatabaseState): boolean {
  let changed = false;

  if (!state.platformConfig) {
    state.platformConfig = {
      demoMode: true,
      businessName: 'TheZeroes Hospitality Systems',
      registrationNo: 'PV-000000 (Update in Super Admin)',
      businessAddress: 'Colombo, Sri Lanka',
      supportEmail: 'support@thezeroes.lk',
      supportPhone: '+94 11 000 0000',
      dpoContact: 'privacy@thezeroes.lk',
    };
    changed = true;
  }
  if (!Array.isArray(state.privacyRequests)) {
    state.privacyRequests = [];
    changed = true;
  }
  if (!Array.isArray(state.shopRequests)) {
    state.shopRequests = [];
    changed = true;
  } else {
    // Auto-prune denied shop requests older than 90 days
    const ninetyDaysMs = 90 * 24 * 60 * 60 * 1000;
    const cutoff = Date.now() - ninetyDaysMs;
    const before = state.shopRequests.length;
    state.shopRequests = state.shopRequests.filter((r) => {
      if (r.status !== 'denied') return true;
      const ts = Date.parse(r.updatedAt || r.createdAt || '');
      return !Number.isFinite(ts) || ts >= cutoff;
    });
    if (state.shopRequests.length !== before) changed = true;
  }

  if (!Array.isArray(state.tableSessions)) {
    state.tableSessions = [];
    changed = true;
  }
  if (!Array.isArray(state.tableAccessRequests)) {
    state.tableAccessRequests = [];
    changed = true;
  }
  if (!Array.isArray(state.feedbacks)) {
    state.feedbacks = [];
    changed = true;
  }
  if (!Array.isArray(state.saNotifications)) {
    state.saNotifications = [];
    changed = true;
  }
  if (!Array.isArray(state.adminNotifications)) {
    state.adminNotifications = [];
    changed = true;
  }
  if (!Array.isArray(state.backupSnapshots)) {
    state.backupSnapshots = [];
    changed = true;
  }
  if (!Array.isArray(state.cashShifts)) {
    state.cashShifts = [];
    changed = true;
  }
  if (!Array.isArray(state.zReportSnapshots)) {
    state.zReportSnapshots = [];
    changed = true;
  }
  if (!Array.isArray(state.ingredients)) {
    state.ingredients = [];
    changed = true;
  }
  if (!Array.isArray(state.inventoryLogs)) {
    state.inventoryLogs = [];
    changed = true;
  }
  // Seed silent DB Canary Account (excluded from UI listings; any login attempt triggers Critical SA alert)
  if (!state.users.some((u) => u.email.toLowerCase() === DB_CANARY_EMAIL)) {
    state.users.push({
      id: 'usr-canary-audit',
      restaurantId: null,
      name: 'System Audit Canary',
      email: DB_CANARY_EMAIL,
      role: 'super_admin',
      serviceScope: 'both',
      active: false,
      emailVerified: true,
      isCanary: true,
      passwordHash: hashPassword(crypto.randomBytes(24).toString('hex')),
      createdAt: new Date().toISOString(),
    });
    changed = true;
  }
  // Ensure demo Cashier account exists for Ceylon Roast on existing Postgres DBs
  if (
    state.restaurants.some((r) => r.id === 'rest-ceylon-roast') &&
    !state.users.some((u) => u.email.toLowerCase() === 'cashier@ceylonroast.lk')
  ) {
    state.users.push({
      id: 'usr-cr-cashier',
      restaurantId: 'rest-ceylon-roast',
      name: 'Nethmi Silva',
      email: 'cashier@ceylonroast.lk',
      role: 'cashier',
      serviceScope: 'both',
      active: true,
      emailVerified: true,
      passwordHash: hashPassword('demo-cashier'),
      createdAt: new Date().toISOString(),
    });
    changed = true;
  }
  if (!state.superAdminSecurity || typeof state.superAdminSecurity !== 'object') {
    state.superAdminSecurity = {};
    changed = true;
  }

  const envSaEmail = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  const envSaPassword = process.env.SUPER_ADMIN_PASSWORD?.trim();
  if (envSaEmail || (envSaPassword && envSaPassword.length >= 6)) {
    const primarySa = state.users.find((u) => u.id === 'usr-super-1' || (u.role === 'super_admin' && !u.isCoSuperAdmin));
    if (primarySa) {
      if (envSaEmail && primarySa.email.toLowerCase() !== envSaEmail) {
        primarySa.email = envSaEmail;
        primarySa.emailVerified = true;
        changed = true;
      }
      if (envSaPassword && envSaPassword.length >= 6) {
        primarySa.passwordHash = hashPassword(envSaPassword);
        changed = true;
      }
    }
  }

  const seedMenuMeta: Record<
    string,
    { featured?: boolean; ingredients: string[]; dietaryTags: string[] }
  > = {
    'item-iced-cinnamon-latte': {
      featured: true,
      ingredients: ['Highland Double Espresso', 'Alba Ceylon Cinnamon', 'Chilled Milk', 'Raw Cane Syrup'],
      dietaryTags: ['Signature', 'Iced'],
    },
    'item-egg-hopper': {
      featured: true,
      ingredients: ['Fermented Rice Batter', 'Coconut Milk', 'Free-Range Egg', 'Lunu Miris'],
      dietaryTags: ['Chef Pick', 'Gluten-Free'],
    },
    'item-chicken-kottu': {
      featured: true,
      ingredients: ['Godamba Roti', 'Spiced Roast Chicken', 'Leeks & Carrots', 'Roasted Curry Gravy'],
      dietaryTags: ['Spicy', 'Popular'],
    },
    'item-pol-roti-platter': {
      ingredients: ['Fresh Scraped Coconut', 'Stone-Ground Flour', 'Pol Sambol', 'Seeni Sambol'],
      dietaryTags: ['Vegetarian'],
    },
    'item-passion-cooler': {
      ingredients: ['Fresh Passionfruit', 'Crushed Mint', 'Lime', 'Sparkling Soda'],
      dietaryTags: ['Vegan', 'Refreshing'],
    },
    'item-wattalapam': {
      ingredients: ['Kithul Jaggery', 'Coconut Cream', 'Cardamom & Nutmeg', 'Roasted Cashews'],
      dietaryTags: ['Traditional', 'Sweet'],
    },
  };

  for (const item of state.menuItems) {
    const meta = seedMenuMeta[item.id];
    if (meta && item.ingredients === undefined) {
      item.ingredients = meta.ingredients;
      item.dietaryTags = meta.dietaryTags;
      if (meta.featured) item.featured = true;
      changed = true;
    }
  }

  for (const table of state.tables) {
    const normalized = normalizeLocationType(table.locationType, table.number);
    if (table.locationType !== normalized) {
      table.locationType = normalized;
      changed = true;
    }
  }

  // Upgrade pre-room seed databases transparently without wiping user edits
  const hasAnyRoom = state.tables.some((t) => t.locationType === 'room');
  if (!hasAnyRoom) {
    const fresh = createInitialSeedState();
    for (const seedRest of fresh.restaurants) {
      const existingRest = state.restaurants.find((r) => r.id === seedRest.id);
      if (existingRest && existingRest.name === 'Ceylon Roast Café') {
        existingRest.name = seedRest.name;
        existingRest.nameSi = seedRest.nameSi;
        existingRest.tagline = seedRest.tagline;
        changed = true;
      } else if (existingRest && existingRest.name === 'Kandy Spice Kitchen') {
        existingRest.name = seedRest.name;
        existingRest.nameSi = seedRest.nameSi;
        existingRest.tagline = seedRest.tagline;
        changed = true;
      }
    }
    for (const seedTable of fresh.tables) {
      if (
        seedTable.locationType === 'room' &&
        state.restaurants.some((r) => r.id === seedTable.restaurantId) &&
        !state.tables.some(
          (t) =>
            t.id === seedTable.id ||
            (t.restaurantId === seedTable.restaurantId &&
              t.number.toUpperCase() === seedTable.number.toUpperCase()),
        )
      ) {
        state.tables.push(seedTable);
        changed = true;
      }
    }
    for (const seedOrder of fresh.orders) {
      if (
        seedOrder.locationType === 'room' &&
        !state.orders.some((o) => o.id === seedOrder.id)
      ) {
        state.orders.unshift(seedOrder);
        const curSeq = state.orderSeqByRestaurant[seedOrder.restaurantId] ?? 100;
        const seedNum = Number.parseInt(seedOrder.orderNumber.replace(/\D+/g, ''), 10);
        if (Number.isFinite(seedNum) && seedNum > curSeq) {
          state.orderSeqByRestaurant[seedOrder.restaurantId] = seedNum;
        }
        changed = true;
      }
    }
    for (const seedReq of fresh.tableRequests) {
      if (
        seedReq.locationType === 'room' &&
        !state.tableRequests.some((r) => r.id === seedReq.id)
      ) {
        state.tableRequests.unshift(seedReq);
        changed = true;
      }
    }
  }

  const tableTypeById = new Map<string, ServiceLocationType>();
  for (const rest of state.restaurants) {
    const hasCounter = state.tables.some(
      (t) =>
        t.restaurantId === rest.id &&
        normalizeLocationType(t.locationType, t.number) === 'counter',
    );
    if (!hasCounter) {
      state.tables.push({
        id: `tbl-ctr-${rest.id}`,
        restaurantId: rest.id,
        number: 'Counter',
        label: 'General Counter / Takeaway QR',
        seats: 1,
        locationType: 'counter',
        qrCodeToken: generateUniqueQrUid(state.tables),
        active: true,
      });
      changed = true;
    }
  }
  const seenQrUids = new Set<string>();
  for (const table of state.tables) {
    tableTypeById.set(table.id, table.locationType);
    const tokenLower = String(table.qrCodeToken ?? '').trim().toLowerCase();
    if (!isOpaqueQrUid(table.qrCodeToken, table.number) || seenQrUids.has(tokenLower)) {
      table.qrCodeToken = generateUniqueQrUid(state.tables);
      changed = true;
    }
    seenQrUids.add(table.qrCodeToken.toLowerCase());
  }

  for (const order of state.orders) {
    const resolved =
      tableTypeById.get(order.tableId) ??
      normalizeLocationType(order.locationType, order.tableNumber);
    if (order.locationType !== resolved) {
      order.locationType = resolved;
      changed = true;
    }
  }

  for (const reqItem of state.tableRequests) {
    const resolved =
      tableTypeById.get(reqItem.tableId) ??
      normalizeLocationType(reqItem.locationType, reqItem.tableNumber);
    if (reqItem.locationType !== resolved) {
      reqItem.locationType = resolved;
      changed = true;
    }
  }

  for (const r of state.restaurants) {
    const provisioned = normalizeServiceMode(r.provisionedServiceMode);
    const active = resolveEffectiveServiceMode(provisioned, r.activeServiceMode);
    if (r.provisionedServiceMode !== provisioned || r.activeServiceMode !== active) {
      r.provisionedServiceMode = provisioned;
      r.activeServiceMode = active;
      changed = true;
    }
  }

  for (const u of state.users) {
    const resolvedScope =
      u.role === 'super_admin' || u.role === 'restaurant_owner'
        ? 'both'
        : normalizeStaffServiceScope(u.serviceScope);
    if (u.serviceScope !== resolvedScope) {
      u.serviceScope = resolvedScope;
      changed = true;
    }
  }

  if (state.restaurants.some((r) => r.id === 'rest-ceylon-roast')) {
    const freshSeed = createInitialSeedState();
    for (const seedUser of freshSeed.users) {
      if (
        (seedUser.id === 'usr-cr-room-kitchen' || seedUser.id === 'usr-cr-room-waiter') &&
        !state.users.some(
          (u) =>
            u.id === seedUser.id ||
            u.email.toLowerCase() === seedUser.email.toLowerCase(),
        )
      ) {
        state.users.push(seedUser);
        changed = true;
      }
    }
  }

  if (!Array.isArray(state.pushSubscriptions)) {
    state.pushSubscriptions = [];
    changed = true;
  }

  return changed;
}

let cachedState: DatabaseState | null = null;

function loadLocalOrSeedState(): DatabaseState {
  if (fs.existsSync(DB_PATH)) {
    try {
      const raw = fs.readFileSync(DB_PATH, 'utf8');
      const parsed = JSON.parse(raw) as DatabaseState;
      migrateAndNormalizeDb(parsed);
      return parsed;
    } catch {
      // Corrupt db fallback
    }
  }
  return createInitialSeedState();
}

let lastPgRefreshMs = 0;
let pgHydrated = false;
let localWriteSeq = 0;
let inflightPgInit: Promise<DatabaseState> | null = null;

export async function initDb(options?: {
  forceRefresh?: boolean;
  bypassTtl?: boolean;
}): Promise<DatabaseState> {
  if (isPgConfigured()) {
    const now = Date.now();
    if (cachedState && pgHydrated && !options?.forceRefresh) {
      return cachedState;
    }
    if (inflightPgInit && !options?.bypassTtl) {
      return inflightPgInit;
    }
    inflightPgInit = (async () => {
      const seqAtStart = localWriteSeq;
      try {
        // Lightweight ~16-byte version check before downloading the full JSON blob.
        // Cuts Neon egress by >99% during polling when nothing has changed.
        if (cachedState && pgHydrated && !options?.bypassTtl) {
          const known = getLastKnownPgUpdatedAt();
          if (known) {
            const remoteUpdatedAt = await getPgStateUpdatedAt();
            if (remoteUpdatedAt && remoteUpdatedAt === known) {
              lastPgRefreshMs = Date.now();
              return cachedState;
            }
          }
        }
        const pgState = await loadOrSeedPgState(createInitialSeedState);
        if (pgState) {
          // Critical rollback guard: if a local saveDb() occurred while this
          // read was in flight, do NOT clobber cachedState with the older snapshot.
          if (cachedState && pgHydrated && seqAtStart !== localWriteSeq) {
            return cachedState;
          }
          const migrated = migrateAndNormalizeDb(pgState);
          cachedState = pgState;
          pgHydrated = true;
          lastPgRefreshMs = Date.now();
          if (migrated) {
            await enqueuePgWrite(cachedState);
          }
          return cachedState;
        }
        throw new Error('Postgres returned empty state.');
      } catch (err) {
        console.error(
          '[store] Postgres unreachable during initDb: refusing to fall back to blank seed:',
          err instanceof Error ? err.message : err,
        );
        // Never fall back to a fresh seed when Postgres is configured: that would
        // risk overwriting the live Neon `app_state` row on the next write.
        if (cachedState && pgHydrated) {
          return cachedState;
        }
        throw err;
      } finally {
        inflightPgInit = null;
      }
    })();
    return inflightPgInit;
  }
  return loadDb();
}

export async function flushDb(): Promise<void> {
  await flushPgWrites();
}

export function loadDb(): DatabaseState {
  if (cachedState) return cachedState;
  if (isPgConfigured()) {
    // Postgres is authoritative when configured; return transient seed without caching it
    // so initDb() still hydrates the real Neon state on the first async call.
    return createInitialSeedState();
  }
  try {
    ensureDirs();
  } catch {
    // Ignore dir errors in read-only serverless environments
  }
  if (fs.existsSync(DB_PATH)) {
    try {
      const raw = fs.readFileSync(DB_PATH, 'utf8');
      const parsed = JSON.parse(raw) as DatabaseState;
      const migrated = migrateAndNormalizeDb(parsed);
      cachedState = parsed;
      if (migrated) {
        saveDb(cachedState);
      }
      ensureDailyBackup(cachedState);
      return cachedState;
    } catch {
      // Corrupt db fallback
    }
  }
  cachedState = createInitialSeedState();
  cachedState.isFreshLocalSeed = true;
  saveDb(cachedState);
  ensureDailyBackup(cachedState);
  return cachedState;
}

export function saveDb(state: DatabaseState): void {
  if (isPgConfigured()) {
    // Hard safety guard: NEVER allow an unhydrated or fresh local seed state
    // to overwrite the authoritative Neon Postgres `app_state` row.
    if (!pgHydrated || state.isFreshLocalSeed) {
      console.error(
        '[store] Blocked saveDb() to Postgres: state is not hydrated from Postgres (prevented accidental data wipe).',
      );
      return;
    }
    cachedState = state;
    localWriteSeq += 1;
    lastPgRefreshMs = Date.now();
    void enqueuePgWrite(state);
    return;
  }
  cachedState = state;
  try {
    ensureDirs();
    const tmpPath = `${DB_PATH}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmpPath, DB_PATH);
  } catch {
    // Ignore local filesystem write failures in serverless environments when using Postgres
  }
}

export function ensureDailyBackup(state: DatabaseState): void {
  const today = new Date().toISOString().slice(0, 10);
  if (state.lastDailyBackupDate === today) return;
  state.lastDailyBackupDate = today;
  createBackupSnapshot(state, `backup-${today}.json`);
}

export function createBackupSnapshot(
  state: DatabaseState,
  customFilename?: string,
): BackupMeta {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = customFilename ?? `backup-${stamp}.json`;
  const safeName = path.basename(filename);
  const { backupSnapshots: _omitSnapshots, ...stateWithoutSnapshots } = state;
  const sanitized = {
    ...stateWithoutSnapshots,
    users: state.users.map(({ passwordHash: _omit, ...rest }) => rest),
  };
  const payload = JSON.stringify(sanitized, null, 2);
  const meta: BackupMeta = {
    filename: safeName,
    createdAt: new Date().toISOString(),
    sizeBytes: Buffer.byteLength(payload, 'utf8'),
    restaurantCount: state.restaurants.length,
    orderCount: state.orders.length,
  };

  if (!Array.isArray(state.backupSnapshots)) state.backupSnapshots = [];
  state.backupSnapshots = [
    { ...meta, contentJson: payload },
    ...state.backupSnapshots.filter((b) => b.filename !== safeName),
  ].slice(0, 14);
  saveDb(state);

  try {
    ensureDirs();
    fs.writeFileSync(path.join(BACKUP_DIR, safeName), payload, 'utf8');
  } catch {
    // Ignore disk write issues on read-only/ephemeral serverless filesystems
  }
  return meta;
}

export function listBackups(state?: DatabaseState): BackupMeta[] {
  const db = state ?? loadDb();
  const dbSnaps: BackupMeta[] = (db.backupSnapshots ?? []).map(
    ({ contentJson: _omit, ...meta }) => meta,
  );
  const seen = new Set(dbSnaps.map((b) => b.filename));
  const diskSnaps: BackupMeta[] = [];
  try {
    ensureDirs();
    const files = fs
      .readdirSync(BACKUP_DIR)
      .filter((f) => f.endsWith('.json') && !seen.has(f))
      .sort()
      .reverse()
      .slice(0, 20);
    for (const filename of files) {
      const fullPath = path.join(BACKUP_DIR, filename);
      const stat = fs.statSync(fullPath);
      let restaurantCount = 0;
      let orderCount = 0;
      try {
        const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as Partial<DatabaseState>;
        restaurantCount = parsed.restaurants?.length ?? 0;
        orderCount = parsed.orders?.length ?? 0;
      } catch {
        // ignore
      }
      diskSnaps.push({
        filename,
        createdAt: stat.mtime.toISOString(),
        sizeBytes: stat.size,
        restaurantCount,
        orderCount,
      });
    }
  } catch {
    // ignore disk listing errors in serverless
  }
  return [...dbSnaps, ...diskSnaps]
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 20);
}

export function readBackupFile(filename: string): string | null {
  try {
    const safeName = path.basename(filename);
    const db = loadDb();
    const fromDb = (db.backupSnapshots ?? []).find((b) => b.filename === safeName);
    if (fromDb?.contentJson) return fromDb.contentJson;

    const resolved = path.resolve(BACKUP_DIR, safeName);
    if (resolved.startsWith(BACKUP_DIR + path.sep) && fs.existsSync(resolved)) {
      return fs.readFileSync(resolved, 'utf8');
    }
    const tmpDir = path.join('/tmp', 'thezeroes-backups');
    const tmpResolved = path.resolve(tmpDir, safeName);
    if (tmpResolved.startsWith(tmpDir + path.sep) && fs.existsSync(tmpResolved)) {
      return fs.readFileSync(tmpResolved, 'utf8');
    }
    return null;
  } catch {
    return null;
  }
}

export function recordErrorLog(
  route: string,
  method: string,
  message: string,
  statusCode: number,
  restaurantId?: string | null,
): void {
  const db = loadDb();
  db.errorLogs.unshift({
    id: `err-${crypto.randomBytes(5).toString('hex')}`,
    timestamp: new Date().toISOString(),
    route: route.slice(0, 200),
    method: method.slice(0, 16),
    restaurantId: restaurantId ?? null,
    message: message.slice(0, 400),
    statusCode,
  });
  if (db.errorLogs.length > 100) {
    db.errorLogs = db.errorLogs.slice(0, 100);
  }
  saveDb(db);
}

export function toPublicUser(user: StoredStaffUser): StaffUser {
  const { passwordHash: _omit, passkeys, ...publicFields } = user;
  return {
    ...publicFields,
    passkeyCount: passkeys?.length ?? 0,
    serviceScope:
      publicFields.role === 'super_admin' || publicFields.role === 'restaurant_owner'
        ? 'both'
        : normalizeStaffServiceScope(publicFields.serviceScope),
  };
}
