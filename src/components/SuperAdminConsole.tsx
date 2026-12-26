import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { startRegistration } from '@simplewebauthn/browser';
import { SuperAdminAnalytics } from './SuperAdminAnalytics';
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Bell,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  DatabaseBackup,
  Dices,
  Download,
  Fingerprint,
  Lock,
  Pencil,
  Phone,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Store,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { ButtonSpinner } from './ui/ButtonSpinner';
import {
  formatLkr,
  formatServiceModeLabel,
  getTrialDaysRemaining,
  isRestaurantAccessible,
  normalizeServiceMode,
} from '../shared/orderLogic';
import type {
  AuthSession,
  BackupMeta,
  ErrorLogEntry,
  PlatformConfig,
  PrivacyRequest,
  ShopRequest,
  ShopRequestStatus,
  Restaurant,
  ServiceMode,
  StaffUser,
  SuperAdminNotification,
  ThemePreference,
} from '../shared/types';
import { ApiError, apiRequest } from '../utils/api';
import { IosSheet } from './IosSheet';
import { CountBubble } from './ui/CountBubble';
import { KpiCard } from './ui/KpiCard';
import { SegmentedTabs } from './ui/SegmentedTabs';
import { ThemeSwitch } from './ui/ThemeSwitch';
import { CustomDropdown } from './ui/CustomDropdown';
import { StatusBanner } from './ui/StatusBanner';
import { PasswordInput } from './ui/PasswordInput';
import { WebAuthnPasskeyPrompt } from './ui/WebAuthnPasskeyPrompt';
import {
  CredentialHandoffModal,
  type CredentialHandoffPayload,
} from './ui/CredentialHandoffModal';
import { OpeningHoursPicker } from './ui/OpeningHoursPicker';
import { SuperAdminTableSkeleton } from './ui/RoleSkeletons';
import { UniversalProfileMenu } from './ui/UniversalProfileMenu';

interface SuperRestaurantRow extends Restaurant {
  stats: {
    totalOrders: number;
    activeOrders: number;
    revenueLkr: number;
    activeTables: number;
    activeRooms?: number;
    staffCount: number;
  };
}

interface SuperOverviewResponse {
  restaurants: SuperRestaurantRow[];
  coSuperAdmins?: StaffUser[];
  errorLogs: ErrorLogEntry[];
  backups: BackupMeta[];
  platformConfig?: PlatformConfig;
  privacyRequests?: PrivacyRequest[];
  shopRequests?: ShopRequest[];
  saNotifications?: SuperAdminNotification[];
}

interface SuperAdminConsoleProps {
  session: AuthSession;
  onUpdateSession?: (next: AuthSession) => void;
  onNavigate: (path: string) => void;
  onLogout: () => void;
  theme?: ThemePreference;
  onToggleTheme?: (next: ThemePreference) => void;
}

const SA_PASSKEY_TTL_MS = 15 * 60 * 1000;
const SA_PASSKEY_WARNING_MS = 60 * 1000;

function generateStrongPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;
  const pick = (pool: string) => pool[Math.floor(Math.random() * pool.length)];
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < 12) chars.push(pick(all));
  return chars.sort(() => Math.random() - 0.5).join('');
}

interface OwnerAccountGroup extends StaffUser {
  phone?: string;
  restaurants: Array<{
    id: string;
    name: string;
    slug: string;
    isActive: boolean;
    isFullAccess?: boolean;
    onboardingCompleted?: boolean;
    contactPhone: string;
    contactEmail: string;
    trialEndsAt: string;
    provisionedServiceMode?: ServiceMode;
  }>;
}

export function SuperAdminConsole({
  session,
  onUpdateSession,
  onNavigate,
  onLogout,
  theme = 'light',
  onToggleTheme,
}: SuperAdminConsoleProps) {
  const isCoSuper = Boolean(session.user.isCoSuperAdmin);
  const [data, setData] = useState<SuperOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'tenants' | 'requests' | 'analytics' | 'admins' | 'notifications' | 'backups' | 'logs' | 'legal'>(() => {
    try {
      const saved = sessionStorage.getItem('tz_tab_superadmin');
      if (
        saved === 'tenants' ||
        saved === 'requests' ||
        saved === 'analytics' ||
        saved === 'admins' ||
        saved === 'notifications' ||
        saved === 'backups' ||
        saved === 'logs' ||
        saved === 'legal'
      ) {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'tenants';
  });
  const [notifDrawerOpen, setNotifDrawerOpen] = useState(false);
  const [notifFilter, setNotifFilter] = useState<'all' | 'unread' | 'action' | 'audit'>('all');
  const [notifSearch, setNotifSearch] = useState('');
  const [liveAlert, setLiveAlert] = useState<SuperAdminNotification | null>(null);
  const [seenNotifIds, setSeenNotifIds] = useState<string[]>([]);
  const [tenantsViewMode, setTenantsViewMode] = useState<'accounts' | 'properties'>('accounts');
  const [ownerAccounts, setOwnerAccounts] = useState<OwnerAccountGroup[]>([]);
  const [createAccountOpen, setCreateAccountOpen] = useState(false);
  const [accName, setAccName] = useState('');
  const [accEmail, setAccEmail] = useState('');
  const [accPhone, setAccPhone] = useState('');
  const [accPassword, setAccPassword] = useState('');
  const [accBusy, setAccBusy] = useState(false);
  const [selectedOwnerId, setSelectedOwnerId] = useState<string | null>(null);
  const [hubAddOpen, setHubAddOpen] = useState(false);
  const [hubPropName, setHubPropName] = useState('');
  const [hubPropSlug, setHubPropSlug] = useState('');
  const [hubPropAddress, setHubPropAddress] = useState('');
  const [hubPropPhone, setHubPropPhone] = useState('');
  const [hubPropTrialDays, setHubPropTrialDays] = useState('14');
  const [hubPropMode, setHubPropMode] = useState<ServiceMode>('tables_rooms');
  const [hubPropBusy, setHubPropBusy] = useState(false);
  const [handoffPayload, setHandoffPayload] = useState<CredentialHandoffPayload | null>(null);

  useEffect(() => {
    try {
      sessionStorage.setItem('tz_tab_superadmin', tab);
    } catch {
      // ignore storage errors
    }
  }, [tab]);
  const [demoSheetOpen, setDemoSheetOpen] = useState(false);
  const [notifyUpdateBusy, setNotifyUpdateBusy] = useState(false);
  const currentAppVersion = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.7.0';
  const lastNotifiedVersion = data?.platformConfig?.lastNotifiedVersion ?? '';
  const hasUnnotifiedVersion = Boolean(currentAppVersion && currentAppVersion !== lastNotifiedVersion);

  const handleBroadcastUpdate = async () => {
    if (notifyUpdateBusy || !hasUnnotifiedVersion) return;
    setNotifyUpdateBusy(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        appVersion: string;
        lastNotifiedVersion: string;
      }>('/api/super/notify-update', {
        method: 'POST',
        token: session.token,
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              platformConfig: {
                ...(prev.platformConfig ?? {
                  demoMode: true,
                  businessName: 'TheZeroes Hospitality Systems',
                  businessAddress: 'Colombo, Sri Lanka',
                  supportEmail: 'support@thezeroes.lk',
                }),
                lastNotifiedVersion: res.lastNotifiedVersion,
              },
            }
          : prev,
      );
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to broadcast update.');
    } finally {
      setNotifyUpdateBusy(false);
    }
  };
  const [deactivateDemoData, setDeactivateDemoData] = useState(true);
  const [demoTenantsExpanded, setDemoTenantsExpanded] = useState(false);
  const [selectedDeactivateIds, setSelectedDeactivateIds] = useState<string[]>([
    'rest-ceylon-roast',
    'rest-kandy-spice',
  ]);
  const [demoBusy, setDemoBusy] = useState(false);
  const [bizForm, setBizForm] = useState({
    businessName: '',
    registrationNo: '',
    businessAddress: '',
    supportEmail: '',
    supportPhone: '',
    dpoContact: '',
    publicAppDomain: '',
  });
  const [bizBusy, setBizBusy] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [convertingRequestId, setConvertingRequestId] = useState<string | null>(null);
  const [shopRequestFilter, setShopRequestFilter] = useState<'all' | 'pending' | 'denied' | 'converted'>('pending');
  const [selectedShopRequest, setSelectedShopRequest] = useState<ShopRequest | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // View details & Edit property sheets
  const [detailTarget, setDetailTarget] = useState<SuperRestaurantRow | null>(null);
  const [editTarget, setEditTarget] = useState<SuperRestaurantRow | null>(null);
  const [editForm, setEditForm] = useState({
    name: '',
    nameSi: '',
    address: '',
    contactPhone: '',
    contactEmail: '',
    openingHours: '',
    planName: '',
    provisionedServiceMode: 'tables_rooms' as ServiceMode,
  });
  const [editBusy, setEditBusy] = useState(false);

  // Co-Super Admin creation
  const [coName, setCoName] = useState('');
  const [coEmail, setCoEmail] = useState('');
  const [coPassword, setCoPassword] = useState('');
  const [coBusy, setCoBusy] = useState(false);
  const [accountBlockedReason, setAccountBlockedReason] = useState<string | null>(null);
  const [accountRestored, setAccountRestored] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    tone: 'danger' | 'warning' | 'success';
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Create tenant form
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [address, setAddress] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [trialDays, setTrialDays] = useState('14');
  const [serviceMode, setServiceMode] = useState<ServiceMode | ''>('');
  const [deleteTarget, setDeleteTarget] = useState<SuperRestaurantRow | null>(null);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [resendUnlockBusy, setResendUnlockBusy] = useState(false);
  const [passkeyRequired, setPasskeyRequired] = useState<boolean>(
    () => !session.saPasskeyVerifiedAt || Date.now() - session.saPasskeyVerifiedAt > SA_PASSKEY_TTL_MS,
  );
  const [passkeyInput, setPasskeyInput] = useState('');
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [passkeyError, setPasskeyError] = useState<string | null>(null);
  const [passkeyLockedUntil, setPasskeyLockedUntil] = useState<number | null>(null);
  const [passkeyBlocked, setPasskeyBlocked] = useState(false);
  const [saResendBusy, setSaResendBusy] = useState(false);
  const [saResendCooldownUntil, setSaResendCooldownUntil] = useState<number | null>(null);
  const [saResendNotice, setSaResendNotice] = useState<string | null>(null);
  const [passkeyWarningSeconds, setPasskeyWarningSeconds] = useState<number | null>(null);
  const [passkeyLockReason, setPasskeyLockReason] = useState<'expired' | 'manual'>('expired');
  const [stepUpAction, setStepUpAction] = useState<{
    title: string;
    description: string;
    actionLabel: string;
    tone?: 'primary' | 'danger';
    execute: (passkey: string) => Promise<void>;
  } | null>(null);
  const [stepUpPasskey, setStepUpPasskey] = useState('');
  const [stepUpBusy, setStepUpBusy] = useState(false);
  const [stepUpError, setStepUpError] = useState<string | null>(null);
  const [privacyFilter, setPrivacyFilter] = useState<'all' | 'open' | 'completed'>('all');
  const [selectedPrivacyRequest, setSelectedPrivacyRequest] = useState<PrivacyRequest | null>(null);
  const [selectedBackups, setSelectedBackups] = useState<string[]>([]);
  const [, setPasskeyTick] = useState(0);
  const [webauthnList, setWebauthnList] = useState<
    Array<{
      id: string;
      label: string;
      deviceType: string;
      backedUp: boolean;
      createdAt: string;
      lastUsedAt: string | null;
    }>
  >([]);
  const [webauthnBusy, setWebauthnBusy] = useState(false);
  const [webauthnLabel, setWebauthnLabel] = useState('');
  const [webauthnSearch, setWebauthnSearch] = useState('');
  const [webauthnMsg, setWebauthnMsg] = useState<{ text: string; tone: 'info' | 'error' } | null>(null);
  const [showRecovery15m, setShowRecovery15m] = useState(false);
  const [showRecoveryStepUp, setShowRecoveryStepUp] = useState(false);
  const hasWebauthnPasskey =
    (session.user.passkeyCount ?? 0) > 0 || webauthnList.length > 0;

  const loadWebauthnPasskeys = useCallback(async () => {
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
      setWebauthnList(res.passkeys ?? []);
    } catch {
      // ignore if passkey re-verification is pending
    }
  }, [session.token]);

  useEffect(() => {
    if (passkeyRequired || accountBlockedReason) return;
    const poll = async () => {
      try {
        const res = await apiRequest<{ notifications: SuperAdminNotification[] }>(
          '/api/super/notifications',
          { token: session.token },
        );
        const list = res.notifications ?? [];
        setData((prev) => (prev ? { ...prev, saNotifications: list } : prev));
        setSeenNotifIds((prevSeen) => {
          if (prevSeen.length === 0) return list.map((n) => n.id);
          const seenSet = new Set(prevSeen);
          const freshCritical = list.find(
            (n) => !seenSet.has(n.id) && !n.read && (n.severity === 'critical' || n.actionRequired),
          );
          if (freshCritical) {
            setLiveAlert(freshCritical);
            if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
              try {
                new Notification(freshCritical.title, { body: freshCritical.message });
              } catch {
                // ignore browser notification failure
              }
            }
          }
          return list.map((n) => n.id);
        });
      } catch {
        // ignore transient poll errors
      }
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void poll();
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [session.token, passkeyRequired, accountBlockedReason]);

  const handleMarkNotifRead = async (id: string) => {
    try {
      await apiRequest(`/api/super/notifications/${encodeURIComponent(id)}/read`, {
        method: 'PATCH',
        token: session.token,
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              saNotifications: (prev.saNotifications ?? []).map((n) =>
                n.id === id ? { ...n, read: true } : n,
              ),
            }
          : prev,
      );
    } catch {
      // ignore
    }
  };

  const handleMarkAllNotifsRead = async () => {
    try {
      await apiRequest('/api/super/notifications/read-all', {
        method: 'POST',
        token: session.token,
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              saNotifications: (prev.saNotifications ?? []).map((n) => ({ ...n, read: true })),
            }
          : prev,
      );
    } catch {
      // ignore
    }
  };

  const handleDeactivationDecision = (
    restaurantId: string,
    restaurantName: string,
    decision: 'approve' | 'reject',
  ) => {
    setStepUpAction({
      title:
        decision === 'approve'
          ? `Approve Deactivation: ${restaurantName}`
          : `Reject Deactivation: ${restaurantName}`,
      description:
        decision === 'approve'
          ? `Confirm you have contacted the owner and want to soft-deactivate ${restaurantName} (all order & VAT records stay preserved).`
          : `Reject the deactivation request and keep ${restaurantName} active.`,
      actionLabel: decision === 'approve' ? 'Approve Deactivation' : 'Reject Request',
      tone: decision === 'approve' ? 'danger' : 'primary',
      execute: async (passkeyVal: string) => {
        await apiRequest(
          `/api/super/restaurants/${encodeURIComponent(restaurantId)}/deactivation-decision`,
          {
            method: 'POST',
            token: session.token,
            body: { decision, passkey: passkeyVal },
          },
        );
        setBanner(
          decision === 'approve'
            ? `${restaurantName} has been soft-deactivated.`
            : `Deactivation request for ${restaurantName} was rejected.`,
        );
        await loadOverview();
      },
    });
  };

  const saNotifications = data?.saNotifications ?? [];
  const unreadNotifCount = saNotifications.filter((n) => !n.read).length;
  const actionRequiredCount = saNotifications.filter((n) => n.actionRequired && !n.resolved).length;

  const loadOwnerAccounts = useCallback(async () => {
    try {
      const res = await apiRequest<{ owners: OwnerAccountGroup[] }>(
        '/api/super/owner-accounts',
        { token: session.token },
      );
      setOwnerAccounts(res.owners ?? []);
    } catch {
      // ignore if passkey re-verification is pending
    }
  }, [session.token]);

  useEffect(() => {
    if (tab === 'tenants' && !passkeyRequired) {
      void loadOwnerAccounts();
    }
  }, [tab, passkeyRequired, loadOwnerAccounts]);

  const handleCreateOwnerAccount = async (e: FormEvent) => {
    e.preventDefault();
    setAccBusy(true);
    setErrorMsg(null);
    const submittedPass = accPassword;
    const submittedName = accName.trim();
    const submittedEmail = accEmail.trim().toLowerCase();
    const submittedPhone = accPhone.trim();
    try {
      const res = await apiRequest<{ owner: StaffUser; loginUrl: string }>(
        '/api/super/owner-accounts',
        {
          method: 'POST',
          token: session.token,
          body: {
            name: submittedName,
            email: submittedEmail,
            phone: submittedPhone,
            password: submittedPass,
          },
        },
      );
      setCreateAccountOpen(false);
      setAccName('');
      setAccEmail('');
      setAccPhone('');
      setAccPassword('');
      setBanner(`Owner Account created for ${res.owner.name} (${res.owner.email}).`);
      setHandoffPayload({
        scenario: 'initial_account',
        recipientName: submittedName,
        email: submittedEmail,
        password: submittedPass,
        phone: submittedPhone,
        actionUrl: res.loginUrl,
      });
      await Promise.all([loadOwnerAccounts(), loadOverview()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create owner account.');
    } finally {
      setAccBusy(false);
    }
  };

  const handleAddOutletToOwner = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedOwnerId) return;
    setHubPropBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{
        restaurant: Restaurant;
        unlockUrl?: string;
        emailSent?: boolean;
      }>(`/api/super/owner-accounts/${encodeURIComponent(selectedOwnerId)}/restaurants`, {
        method: 'POST',
        token: session.token,
        body: {
          name: hubPropName,
          slug: hubPropSlug || undefined,
          address: hubPropAddress || undefined,
          contactPhone: hubPropPhone.trim() || undefined,
          trialDays: Number(hubPropTrialDays) || 14,
          provisionedServiceMode: hubPropMode,
        },
      });
      setHubAddOpen(false);
      setHubPropName('');
      setHubPropSlug('');
      setHubPropAddress('');
      setHubPropPhone('');
      setHubPropTrialDays('14');
      setBanner(`Added outlet "${res.restaurant.name}" under this owner account.`);
      await Promise.all([loadOwnerAccounts(), loadOverview()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to add outlet.');
    } finally {
      setHubPropBusy(false);
    }
  };

  const selectedOwnerAccount =
    ownerAccounts.find((o) => o.id === selectedOwnerId) ?? null;

  useEffect(() => {
    if (tab === 'admins' && !passkeyRequired) {
      void loadWebauthnPasskeys();
    }
  }, [tab, passkeyRequired, loadWebauthnPasskeys]);

  const executeRegisterWebauthn = async (stepUpPasskeyValue: string) => {
    if (typeof window === 'undefined' || !window.PublicKeyCredential) {
      setWebauthnMsg({ text: 'WebAuthn passkeys are not supported in this browser.', tone: 'error' });
      return;
    }
    setWebauthnBusy(true);
    setWebauthnMsg(null);
    try {
      const { options } = await apiRequest<{
        options: Parameters<typeof startRegistration>[0]['optionsJSON'];
      }>('/api/auth/passkey/register-options', {
        method: 'POST',
        token: session.token,
        body: { passkey: stepUpPasskeyValue },
      });
      const regResponse = await startRegistration({ optionsJSON: options });
      const regRes = await apiRequest<{ ok: boolean; passkeyCount: number }>(
        '/api/auth/passkey/register-verify',
        {
          method: 'POST',
          token: session.token,
          body: {
            response: regResponse,
            label: webauthnLabel.trim() || undefined,
          },
        },
      );
      setWebauthnLabel('');
      setWebauthnMsg({ text: 'Google / Device Passkey registered successfully.', tone: 'info' });
      onUpdateSession?.({
        ...session,
        user: { ...session.user, passkeyCount: regRes.passkeyCount },
      });
      await loadWebauthnPasskeys();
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
      setWebauthnMsg({ text: friendly, tone: 'error' });
    } finally {
      setWebauthnBusy(false);
    }
  };

  const handleRegisterWebauthn = () => {
    setStepUpAction({
      title: 'Verify to Register Passkey',
      description: 'Confirm your passkey before binding a new Google or device passkey to Super Admin.',
      actionLabel: 'Continue',
      execute: executeRegisterWebauthn,
    });
  };

  const handleDeleteWebauthn = (credId: string, label: string) => {
    setStepUpAction({
      title: `Remove "${label}"?`,
      description: 'Confirm your passkey to revoke this Google or device passkey.',
      actionLabel: 'Remove Passkey',
      tone: 'danger',
      execute: async (stepUpPasskeyValue: string) => {
        setWebauthnBusy(true);
        setWebauthnMsg(null);
        try {
          const delRes = await apiRequest<{ ok: boolean; passkeyCount: number }>(
            `/api/auth/passkey/${encodeURIComponent(credId)}`,
            {
              method: 'DELETE',
              token: session.token,
              body: { passkey: stepUpPasskeyValue },
            },
          );
          setWebauthnMsg({ text: `Passkey "${label}" removed.`, tone: 'info' });
          onUpdateSession?.({
            ...session,
            user: { ...session.user, passkeyCount: delRes.passkeyCount },
          });
          await loadWebauthnPasskeys();
        } catch (err) {
          setWebauthnMsg({
            text: err instanceof ApiError ? err.message : 'Failed to remove passkey.',
            tone: 'error',
          });
        } finally {
          setWebauthnBusy(false);
        }
      },
    });
  };

  useEffect(() => {
    const verifiedAt = session.saPasskeyVerifiedAt;
    if (!verifiedAt) {
      setPasskeyLockReason('expired');
      setPasskeyRequired(true);
      setPasskeyWarningSeconds(null);
      return;
    }

    const checkTimers = () => {
      const ttlRemaining = SA_PASSKEY_TTL_MS - (Date.now() - verifiedAt);

      if (ttlRemaining <= 0) {
        setPasskeyLockReason('expired');
        setPasskeyWarningSeconds(null);
        setPasskeyRequired(true);
        setData(null);
        return;
      }

      if (!passkeyRequired && ttlRemaining <= SA_PASSKEY_WARNING_MS) {
        setPasskeyWarningSeconds(Math.max(1, Math.ceil(ttlRemaining / 1000)));
      } else {
        setPasskeyWarningSeconds(null);
      }
    };

    checkTimers();
    const intervalId = window.setInterval(checkTimers, 1000);
    return () => window.clearInterval(intervalId);
  }, [session.saPasskeyVerifiedAt, passkeyRequired]);

  useEffect(() => {
    if (!passkeyLockedUntil && !saResendCooldownUntil) return;
    const id = window.setInterval(() => {
      if (passkeyLockedUntil && Date.now() >= passkeyLockedUntil) {
        setPasskeyLockedUntil(null);
        setPasskeyError(null);
      }
      if (saResendCooldownUntil && Date.now() >= saResendCooldownUntil) {
        setSaResendCooldownUntil(null);
      }
      setPasskeyTick((t) => t + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [passkeyLockedUntil, saResendCooldownUntil]);

  const handleResendSaUnlock = async () => {
    if (saResendBusy || (saResendCooldownUntil && saResendCooldownUntil > Date.now())) return;
    setSaResendBusy(true);
    setSaResendNotice(null);
    try {
      const res = await apiRequest<{ ok: boolean; cooldownSeconds?: number }>(
        '/api/auth/sa-resend-unlock',
        {
          method: 'POST',
          token: session.token,
        },
      );
      const secs = res.cooldownSeconds ?? 120;
      setSaResendCooldownUntil(Date.now() + secs * 1000);
      setSaResendNotice('Unlock email resent to the developer inbox.');
    } catch (err) {
      if (err instanceof ApiError && typeof err.data?.retryAfterSeconds === 'number') {
        setSaResendCooldownUntil(Date.now() + err.data.retryAfterSeconds * 1000);
      }
      setSaResendNotice(err instanceof Error ? err.message : 'Could not resend unlock email.');
    } finally {
      setSaResendBusy(false);
    }
  };

  const loadOverview = useCallback(async () => {
    if (passkeyRequired) {
      setLoading(false);
      return;
    }
    try {
      const res = await apiRequest<SuperOverviewResponse>('/api/super/overview', {
        token: session.token,
      });
      setData(res);
      if (res.platformConfig) {
        setBizForm({
          businessName: res.platformConfig.businessName ?? '',
          registrationNo: res.platformConfig.registrationNo ?? '',
          businessAddress: res.platformConfig.businessAddress ?? '',
          supportEmail: res.platformConfig.supportEmail ?? '',
          supportPhone: res.platformConfig.supportPhone ?? '',
          dpoContact: res.platformConfig.dpoContact ?? '',
          publicAppDomain: res.platformConfig.publicAppDomain ?? '',
        });
      }
      setErrorMsg(null);
      if (accountBlockedReason && !accountRestored) {
        setAccountRestored(true);
        window.setTimeout(() => {
          setAccountBlockedReason(null);
          setAccountRestored(false);
          setBanner('The account has been restored.');
        }, 2200);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load platform overview.';
      if (err instanceof ApiError && (err.status === 423 || err.data?.blocked)) {
        setData(null);
        setPasskeyBlocked(true);
        setPasskeyRequired(true);
        setPasskeyError(msg);
      } else if (err instanceof ApiError && err.data?.requiresPasskey) {
        setData(null);
        setPasskeyRequired(true);
        setPasskeyError(null);
      } else if (
        (err instanceof ApiError && (err.status === 401 || err.status === 403)) ||
        msg.toLowerCase().includes('inactive or missing')
      ) {
        setData(null);
        setBanner(null);
        setErrorMsg(null);
        setDetailTarget(null);
        setEditTarget(null);
        setCreateOpen(false);
        setAccountRestored(false);
        setAccountBlockedReason(msg);
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setLoading(false);
    }
  }, [session.token, accountBlockedReason, accountRestored, passkeyRequired]);

  const handleVerifyPasskey = async (e: FormEvent) => {
    e.preventDefault();
    if (passkeyBlocked || (passkeyLockedUntil && passkeyLockedUntil > Date.now())) return;
    setPasskeyBusy(true);
    setPasskeyError(null);
    try {
      const updated = await apiRequest<AuthSession>('/api/super/verify-passkey', {
        method: 'POST',
        token: session.token,
        body: { passkey: passkeyInput.trim() },
      });
      setPasskeyInput('');
      setPasskeyLockedUntil(null);
      setPasskeyBlocked(false);
      setPasskeyWarningSeconds(null);
      setPasskeyRequired(false);
      onUpdateSession?.(updated);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Passkey verification failed.';
      if (err instanceof ApiError) {
        if (err.status === 423 || err.data?.blocked) {
          setPasskeyBlocked(true);
          setPasskeyLockedUntil(null);
        } else if (err.status === 429) {
          const until =
            typeof err.data?.lockedUntil === 'number'
              ? err.data.lockedUntil
              : Date.now() + 5 * 60 * 1000;
          setPasskeyLockedUntil(until);
        }
      }
      setPasskeyError(msg);
      setPasskeyInput('');
    } finally {
      setPasskeyBusy(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const hasPendingCoAdmins = Boolean(
    data?.coSuperAdmins?.some((adm) => adm.emailVerified === false),
  );

  useEffect(() => {
    if (accountRestored) return;
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void loadOverview();
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    const shouldPoll = isCoSuper || hasPendingCoAdmins || Boolean(accountBlockedReason);
    const interval = shouldPoll
      ? window.setInterval(() => {
          void loadOverview();
        }, 3000)
      : null;
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      if (interval !== null) window.clearInterval(interval);
    };
  }, [loadOverview, hasPendingCoAdmins, isCoSuper, accountBlockedReason, accountRestored]);

  const runStepUpExecute = async (passkeyOrToken: string) => {
    if (!stepUpAction || passkeyBlocked || (passkeyLockedUntil && passkeyLockedUntil > Date.now())) {
      return;
    }
    setStepUpBusy(true);
    setStepUpError(null);
    try {
      await stepUpAction.execute(passkeyOrToken);
      setStepUpAction(null);
      setStepUpPasskey('');
      setStepUpError(null);
      setShowRecoveryStepUp(false);
      setPasskeyLockedUntil(null);
      setPasskeyBlocked(false);
    } catch (err) {
      setStepUpPasskey('');
      if (err instanceof ApiError) {
        if (err.status === 423 || err.data?.blocked) {
          setPasskeyBlocked(true);
          setPasskeyLockedUntil(null);
          setStepUpError('Access blocked. Check developer alert email.');
        } else if (err.status === 429) {
          const until =
            typeof err.data?.lockedUntil === 'number'
              ? err.data.lockedUntil
              : Date.now() + 5 * 60 * 1000;
          setPasskeyLockedUntil(until);
          setStepUpError('Too many incorrect attempts. Try again shortly.');
        } else if (err.status === 401 && err.data?.requiresStepUp) {
          setStepUpError('Incorrect passkey. Please try again.');
        } else {
          setStepUpError(err.message);
        }
      } else {
        setStepUpError(err instanceof Error ? err.message : 'Action failed.');
      }
    } finally {
      setStepUpBusy(false);
    }
  };

  const handleStepUpSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await runStepUpExecute(stepUpPasskey.trim());
  };

  const handleToggleDemoMode = () => {
    const nextDemoMode = data?.platformConfig?.demoMode === false;
    setDemoSheetOpen(false);
    setStepUpPasskey('');
    setStepUpError(null);
    setStepUpAction({
      title: nextDemoMode ? 'Enable Demo Mode' : 'Go Live Production',
      description: 'Confirm your Super Admin passkey to switch platform mode.',
      actionLabel: nextDemoMode ? 'Enable Demo Mode' : 'Confirm · Go Live',
      execute: async (passkey) => {
        setDemoBusy(true);
        setErrorMsg(null);
        try {
          await apiRequest('/api/super/platform-mode', {
            method: 'PATCH',
            token: session.token,
            body: {
              demoMode: nextDemoMode,
              deactivateDemoData: !nextDemoMode && deactivateDemoData,
              deactivateRestaurantIds:
                !nextDemoMode && deactivateDemoData ? selectedDeactivateIds : [],
              passkey,
            },
          });
          setBanner(
            nextDemoMode
              ? 'Demo Mode enabled. Quick Demo Logins & QR Simulator are now visible.'
              : 'Live Production Mode active. Demo auto-logins, Quick Demo Accounts, and public QR simulator are disabled.',
          );
          await loadOverview();
        } finally {
          setDemoBusy(false);
        }
      },
    });
  };

  const handleSaveBusinessDetails = async (e: FormEvent) => {
    e.preventDefault();
    setBizBusy(true);
    setErrorMsg(null);
    try {
      await apiRequest('/api/super/business-details', {
        method: 'PATCH',
        token: session.token,
        body: bizForm,
      });
      setBanner('Business & legal details updated across Privacy Policy, Terms, and footers.');
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update business details.');
    } finally {
      setBizBusy(false);
    }
  };

  const handleDeleteShopRequest = async (reqItem: ShopRequest) => {
    setErrorMsg(null);
    try {
      await apiRequest(`/api/super/shop-requests/${encodeURIComponent(reqItem.id)}`, {
        method: 'DELETE',
        token: session.token,
      });
      setBanner(`Deleted shop request "${reqItem.shopName}".`);
      setSelectedShopRequest(null);
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete shop request.');
    }
  };

  const handleUpdateShopRequestStatus = async (
    reqItem: ShopRequest,
    nextStatus: ShopRequestStatus,
  ) => {
    setErrorMsg(null);
    try {
      await apiRequest(`/api/super/shop-requests/${encodeURIComponent(reqItem.id)}`, {
        method: 'PATCH',
        token: session.token,
        body: { status: nextStatus },
      });
      setBanner(`Shop request "${reqItem.shopName}" marked as ${nextStatus}.`);
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update shop request.');
    }
  };

  const handleCreateShopFromRequest = (reqItem: ShopRequest) => {
    const autoSlug = reqItem.shopName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40);
    setName(reqItem.shopName);
    setSlug(autoSlug);
    setAddress(reqItem.address ?? '');
    setContactPhone(reqItem.phone);
    setOwnerName(reqItem.ownerName);
    setOwnerEmail(reqItem.ownerEmail);
    setOwnerPassword(generateStrongPassword());
    setServiceMode(reqItem.serviceMode ?? 'tables_rooms');
    setConvertingRequestId(reqItem.id);
    setTenantsViewMode('properties');
    setTab('tenants');
    setCreateOpen(true);
    setBanner(`Pre-filled details from "${reqItem.shopName}". Review remaining fields and click Create Property.`);
  };

  const handleTogglePrivacyRequest = async (reqItem: PrivacyRequest) => {
    const nextStatus = reqItem.status === 'open' ? 'completed' : 'open';
    try {
      await apiRequest(`/api/super/privacy-requests/${encodeURIComponent(reqItem.id)}`, {
        method: 'PATCH',
        token: session.token,
        body: { status: nextStatus },
      });
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update request status.');
    }
  };

  const handleCreateTenant = async (e: FormEvent) => {
    e.preventDefault();
    if (!serviceMode) {
      setErrorMsg('Please choose a Property Service Mode before creating.');
      return;
    }
    setErrorMsg(null);
    try {
      const res = await apiRequest<{
        restaurant: Restaurant;
        unlockUrl?: string;
        emailSent?: boolean;
        emailError?: string;
      }>('/api/super/restaurants', {
        method: 'POST',
        token: session.token,
        body: {
          name,
          slug: slug || undefined,
          address,
          contactPhone: contactPhone.trim() || undefined,
          ownerName,
          ownerEmail,
          ownerPassword,
          trialDays: Number(trialDays) || 14,
          provisionedServiceMode: serviceMode,
        },
      });
      const submittedEmail = ownerEmail.trim().toLowerCase();
      const submittedPass = ownerPassword;
      const submittedName = ownerName.trim();
      const submittedPhone = contactPhone.trim();
      setCreateOpen(false);
      setName('');
      setSlug('');
      setAddress('');
      setContactPhone('');
      setOwnerName('');
      setOwnerEmail('');
      setOwnerPassword('');
      setServiceMode('');
      setBanner(
        res.emailSent
          ? `Property "${res.restaurant.name}" provisioned. Activation email sent to ${submittedEmail}.`
          : `Property "${res.restaurant.name}" provisioned (Email not sent${res.emailError ? `: ${res.emailError}` : ''}).`,
      );
      if (submittedPass) {
        setHandoffPayload({
          scenario: 'initial_account',
          recipientName: submittedName,
          propertyName: res.restaurant.name,
          email: submittedEmail,
          password: submittedPass,
          phone: submittedPhone,
          actionUrl: res.unlockUrl,
        });
      }
      if (convertingRequestId) {
        try {
          await apiRequest(`/api/super/shop-requests/${encodeURIComponent(convertingRequestId)}`, {
            method: 'PATCH',
            token: session.token,
            body: { status: 'converted', convertedRestaurantId: res.restaurant.id },
          });
        } catch {
          // Non-fatal: restaurant is already created
        }
        setConvertingRequestId(null);
      }
      await Promise.all([loadOverview(), loadOwnerAccounts()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create property.');
    }
  };

  const handleChangeServiceMode = async (
    r: SuperRestaurantRow,
    nextMode: ServiceMode,
  ) => {
    setErrorMsg(null);
    try {
      await apiRequest(`/api/super/restaurants/${encodeURIComponent(r.id)}`, {
        method: 'PATCH',
        token: session.token,
        body: { provisionedServiceMode: nextMode },
      });
      setBanner(
        `${r.name} provisioned mode updated to ${formatServiceModeLabel(nextMode)}.`,
      );
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update service mode.');
    }
  };

  const handleDeleteProperty = (e: FormEvent) => {
    e.preventDefault();
    if (!deleteTarget || deleteConfirmInput.trim() !== deleteTarget.slug) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    setDeleteConfirmInput('');
    setStepUpPasskey('');
    setStepUpError(null);
    setStepUpAction({
      title: 'Delete Property Permanently',
      description: `Confirm your Super Admin passkey to permanently delete "${target.name}".`,
      actionLabel: 'Delete Permanently',
      tone: 'danger',
      execute: async (passkey) => {
        setDeleteBusy(true);
        setErrorMsg(null);
        try {
          await apiRequest(`/api/super/restaurants/${encodeURIComponent(target.id)}`, {
            method: 'DELETE',
            token: session.token,
            body: { passkey },
          });
          setBanner(`Permanently deleted "${target.name}" (/${target.slug}).`);
          await loadOverview();
        } finally {
          setDeleteBusy(false);
        }
      },
    });
  };

  const handleResendUnlockEmail = async (r: SuperRestaurantRow) => {
    setResendUnlockBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ ok: boolean; error?: string; email?: string }>(
        `/api/super/restaurants/${encodeURIComponent(r.id)}/resend-unlock`,
        { method: 'POST', token: session.token },
      );
      setBanner(
        res.ok
          ? `Unlock email resent to ${res.email ?? r.contactEmail}.`
          : `Could not send unlock email to ${res.email ?? r.contactEmail}: ${res.error ?? 'Check Resend configuration.'}`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to resend unlock email.');
    } finally {
      setResendUnlockBusy(false);
    }
  };

  const handleToggleActive = async (r: SuperRestaurantRow) => {
    try {
      await apiRequest(`/api/super/restaurants/${encodeURIComponent(r.id)}`, {
        method: 'PATCH',
        token: session.token,
        body: { isActive: !r.isActive },
      });
      setBanner(
        `${r.name} is now ${!r.isActive ? 'Activated' : 'Deactivated'}.`,
      );
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Status toggle failed.');
    }
  };

  const handleExtendTrial = async (r: SuperRestaurantRow) => {
    try {
      await apiRequest(`/api/super/restaurants/${encodeURIComponent(r.id)}`, {
        method: 'PATCH',
        token: session.token,
        body: { extendTrialDays: 7 },
      });
      setBanner(`Extended free trial for ${r.name} by 7 days.`);
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Trial extension failed.');
    }
  };

  const handleToggleFullAccess = async (r: SuperRestaurantRow) => {
    const next = !r.isFullAccess;
    try {
      await apiRequest(`/api/super/restaurants/${encodeURIComponent(r.id)}`, {
        method: 'PATCH',
        token: session.token,
        body: { isFullAccess: next },
      });
      setBanner(
        next
          ? `${r.name} graduated to Full Access (trial ended).`
          : `${r.name} returned to trial mode.`,
      );
      setDetailTarget((prev) =>
        prev && prev.id === r.id
          ? {
              ...prev,
              isFullAccess: next,
              planName: next ? 'Pro · Full Access' : 'Starter Trial (14 Days)',
            }
          : prev,
      );
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update access mode.');
    }
  };

  const openEditProperty = (r: SuperRestaurantRow) => {
    setEditTarget(r);
    setEditForm({
      name: r.name,
      nameSi: r.nameSi ?? '',
      address: r.address ?? '',
      contactPhone: r.contactPhone ?? '',
      contactEmail: r.contactEmail ?? '',
      openingHours: r.openingHours ?? '',
      planName: r.planName ?? 'Trial',
      provisionedServiceMode: normalizeServiceMode(r.provisionedServiceMode),
    });
  };

  const handleSavePropertyEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setEditBusy(true);
    setErrorMsg(null);
    try {
      const payload: Record<string, unknown> = {
        name: editForm.name,
        nameSi: editForm.nameSi,
        address: editForm.address,
        contactPhone: editForm.contactPhone,
        contactEmail: editForm.contactEmail,
        openingHours: editForm.openingHours,
        planName: editForm.planName,
      };
      if (!isCoSuper) {
        payload.provisionedServiceMode = editForm.provisionedServiceMode;
      }
      const patchRes = await apiRequest<{
        restaurant: Restaurant;
        emailChangeResult?: {
          mode: 'pending_instant' | 'active_confirmation_sent';
          email: string;
          actionUrl?: string;
        };
      }>(`/api/super/restaurants/${encodeURIComponent(editTarget.id)}`, {
        method: 'PATCH',
        token: session.token,
        body: payload,
      });
      if (patchRes.emailChangeResult) {
        setHandoffPayload({
          scenario:
            patchRes.emailChangeResult.mode === 'pending_instant'
              ? 'email_change_pending'
              : 'email_change_active',
          propertyName: patchRes.restaurant.name,
          email: patchRes.emailChangeResult.email,
          phone: patchRes.restaurant.contactPhone,
          actionUrl: patchRes.emailChangeResult.actionUrl,
        });
      }
      setBanner(
        patchRes.emailChangeResult?.mode === 'active_confirmation_sent'
          ? `Updated "${editForm.name}". Confirmation link sent to ${patchRes.emailChangeResult.email} (current email remains active until confirmed).`
          : `Updated "${editForm.name}".`,
      );
      setEditTarget(null);
      if (convertingRequestId) {
        try {
          await apiRequest(`/api/super/shop-requests/${encodeURIComponent(convertingRequestId)}`, {
            method: 'PATCH',
            token: session.token,
            body: { status: 'converted', convertedRestaurantId: res.restaurant.id },
          });
        } catch {
          // Non-fatal: restaurant is already created
        }
        setConvertingRequestId(null);
      }
      await Promise.all([loadOverview(), loadOwnerAccounts()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update property.');
    } finally {
      setEditBusy(false);
    }
  };

  const handleCreateCoSuperAdmin = (e: FormEvent) => {
    e.preventDefault();
    const payload = { name: coName, email: coEmail, password: coPassword };
    setStepUpPasskey('');
    setStepUpError(null);
    setStepUpAction({
      title: 'Add Co-Super Admin',
      description: `Confirm your Super Admin passkey to invite ${coEmail.trim()}.`,
      actionLabel: 'Create Co-Admin',
      execute: async (passkey) => {
        setCoBusy(true);
        setErrorMsg(null);
        try {
          const res = await apiRequest<{ admin: StaffUser; emailSent?: boolean; emailError?: string }>(
            '/api/super/admins',
            {
              method: 'POST',
              token: session.token,
              body: { ...payload, passkey },
            },
          );
          setCoName('');
          setCoEmail('');
          setCoPassword('');
          setBanner(
            res.emailSent
              ? `Invitation sent to ${res.admin.email}. Pending email confirmation.`
              : `Co-Super Admin created for ${res.admin.email} (Pending confirmation${res.emailError ? `: ${res.emailError}` : ''}).`,
          );
          await loadOverview();
        } finally {
          setCoBusy(false);
        }
      },
    });
  };

  const handleResendCoAdminVerify = async (admin: StaffUser) => {
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ ok: boolean; error?: string }>(
        `/api/super/admins/${encodeURIComponent(admin.id)}/resend-verify`,
        { method: 'POST', token: session.token },
      );
      setBanner(
        res.ok
          ? `Verification link resent to ${admin.email}.`
          : `Could not send email to ${admin.email}: ${res.error ?? 'Check Resend configuration.'}`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not resend verification email.');
    }
  };

  const handleRemoveCoAdmin = async (admin: StaffUser) => {
    setStepUpPasskey('');
    setStepUpError(null);
    setStepUpAction({
      title: 'Remove Co-Super Admin',
      description: `Confirm your Super Admin passkey to remove ${admin.name} (${admin.email}).`,
      actionLabel: 'Remove Co-Admin',
      tone: 'danger',
      execute: async (passkey) => {
        setErrorMsg(null);
        await apiRequest(`/api/super/admins/${encodeURIComponent(admin.id)}`, {
          method: 'DELETE',
          token: session.token,
          body: { passkey },
        });
        setBanner(`Removed Co-Super Admin ${admin.name} (${admin.email}).`);
        await loadOverview();
      },
    });
  };

  const handleToggleCoAdminActive = async (admin: StaffUser) => {
    setStepUpPasskey('');
    setStepUpError(null);
    setStepUpAction({
      title: admin.active ? 'Suspend Co-Super Admin' : 'Restore Co-Super Admin',
      description: `Confirm your Super Admin passkey to ${admin.active ? 'suspend' : 'restore'} ${admin.name}.`,
      actionLabel: admin.active ? 'Suspend' : 'Restore',
      tone: admin.active ? 'danger' : 'primary',
      execute: async (passkey) => {
        setErrorMsg(null);
        await apiRequest(`/api/super/admins/${encodeURIComponent(admin.id)}`, {
          method: 'PATCH',
          token: session.token,
          body: { active: !admin.active, passkey },
        });
        setBanner(`${admin.name} is now ${!admin.active ? 'Active' : 'Suspended'}.`);
        await loadOverview();
      },
    });
  };

  const handleCreateBackup = async () => {
    try {
      const res = await apiRequest<{ backup: BackupMeta; backups: BackupMeta[] }>(
        '/api/super/backups',
        { method: 'POST', token: session.token },
      );
      setData((prev) => (prev ? { ...prev, backups: res.backups } : prev));
      setBanner(`Created backup snapshot ${res.backup.filename}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Backup failed.');
    }
  };

  const fetchAndSaveBackup = async (filename: string, passkey: string) => {
    const response = await fetch(
      `/api/super/backups/${encodeURIComponent(filename)}`,
      {
        headers: {
          Authorization: `Bearer ${session.token}`,
          'x-sa-passkey': passkey,
        },
      },
    );
    if (!response.ok) {
      const errData = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      throw new ApiError(
        typeof errData.error === 'string' ? errData.error : 'Download failed',
        response.status,
        errData,
      );
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleDownloadBackup = (filename: string) => {
    setStepUpPasskey('');
    setStepUpError(null);
    setStepUpAction({
      title: 'Download Backup JSON',
      description: `Confirm your Super Admin passkey to download ${filename}.`,
      actionLabel: 'Download JSON',
      execute: async (passkey) => {
        setErrorMsg(null);
        await fetchAndSaveBackup(filename, passkey);
      },
    });
  };

  const handleDownloadSelectedBackups = () => {
    if (selectedBackups.length === 0) return;
    const targets = [...selectedBackups];
    setStepUpPasskey('');
    setStepUpError(null);
    setStepUpAction({
      title: `Download ${targets.length} Backup File${targets.length > 1 ? 's' : ''}`,
      description: 'Confirm your Super Admin passkey once to download all selected JSON snapshots.',
      actionLabel: `Download (${targets.length})`,
      execute: async (passkey) => {
        setErrorMsg(null);
        for (let i = 0; i < targets.length; i++) {
          await fetchAndSaveBackup(targets[i], passkey);
          if (i < targets.length - 1) {
            await new Promise((r) => setTimeout(r, 180));
          }
        }
        setSelectedBackups([]);
      },
    });
  };

  const totalOrders = (data?.restaurants ?? []).reduce(
    (s, r) => s + r.stats.totalOrders,
    0,
  );
  const totalGmv = (data?.restaurants ?? []).reduce(
    (s, r) => s + r.stats.revenueLkr,
    0,
  );
  const activeCount = (data?.restaurants ?? []).filter((r) =>
    isRestaurantAccessible(r),
  ).length;

  if (accountBlockedReason) {
    return (
      <div className="min-h-screen bg-[#F2F2F7] text-black flex flex-col">
        <AnimatePresence>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.35, ease: 'easeOut' }}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <AnimatePresence mode="wait">
              {accountRestored ? (
                <motion.div
                  key="restored"
                  initial={{ opacity: 0, scale: 0.84 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.92 }}
                  transition={{ type: 'spring', stiffness: 165, damping: 15, mass: 1.15 }}
                  className="max-w-sm w-full rounded-[26px] bg-[#34C759] text-white p-8 shadow-2xl text-center space-y-3"
                >
                  <motion.div
                    initial={{ scale: 0.5, rotate: -15 }}
                    animate={{ scale: 1, rotate: 0 }}
                    transition={{ type: 'spring', stiffness: 180, damping: 14, delay: 0.1 }}
                    className="mx-auto w-14 h-14 rounded-full bg-white/20 flex items-center justify-center"
                  >
                    <CheckCircle2 className="w-8 h-8 text-white" />
                  </motion.div>
                  <h2 className="text-lg font-bold tracking-tight">Restored</h2>
                </motion.div>
              ) : (
                <motion.div
                  key="unavailable"
                  initial={{ opacity: 0, scale: 0.92, y: 10 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.9, y: -6 }}
                  transition={{ type: 'spring', stiffness: 185, damping: 18, mass: 1.05 }}
                  className="max-w-sm w-full rounded-[26px] bg-white dark:bg-[#1C1C1E] border border-black/10 dark:border-white/10 p-6 shadow-2xl text-center space-y-5"
                >
                  <div className="mx-auto w-12 h-12 rounded-2xl bg-[#FF3B30]/12 text-[#FF3B30] flex items-center justify-center">
                    <ShieldAlert className="w-6 h-6" />
                  </div>
                  <div className="space-y-1.5">
                    <h2 className="text-lg font-bold tracking-tight text-black dark:text-white">
                      Account Unavailable
                    </h2>
                    <p className="text-xs text-[#3C3C43]/75 dark:text-[#EBEBF5]/65">
                      {accountBlockedReason}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-[#F2F2F7] dark:bg-white/6 border border-black/6 dark:border-white/8 px-4 py-3">
                    <p className="text-xs leading-relaxed text-[#3C3C43]/85 dark:text-[#EBEBF5]/75">
                      Please contact the Primary Super Admin for more information.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onLogout}
                    className="w-full h-11 rounded-full bg-black hover:bg-black/85 dark:bg-white dark:hover:bg-white/90 text-white dark:text-black text-sm font-semibold transition-colors cursor-pointer ios-press"
                  >
                    Understood
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </AnimatePresence>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F2F2F7] text-black flex flex-col">
      <header className="bg-white/85 backdrop-blur-md border-b border-black/8 px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sticky top-0 z-30 ios-chrome">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            aria-label="Back to portal"
            className="w-9 h-9 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] flex items-center justify-center text-black cursor-pointer ios-press shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-full bg-[#007AFF]/12 text-[#007AFF] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-[15px] font-bold tracking-[-0.01em] text-black truncate">
                TheZeroes · Super Admin
              </div>
              <div className="text-[11px] text-[#3C3C43]/70 hidden md:block truncate">
                Platform Tenants, Backups &amp; Diagnostics
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!isCoSuper && (
            <button
              type="button"
              onClick={() => setDemoSheetOpen(true)}
              className={`h-8 px-2.5 sm:px-3 rounded-full text-xs font-semibold cursor-pointer ios-press whitespace-nowrap ${
                data?.platformConfig?.demoMode === false
                  ? 'bg-[#34C759]/15 text-[#15803D] hover:bg-[#34C759]/25'
                  : 'bg-[#FF9500]/15 text-[#FF9500] hover:bg-[#FF9500]/25'
              }`}
            >
              <span className="hidden sm:inline">
                {data?.platformConfig?.demoMode === false ? 'Live Production' : 'Demo Mode · End'}
              </span>
              <span className="sm:hidden">
                {data?.platformConfig?.demoMode === false ? 'Live' : 'Demo'}
              </span>
            </button>
          )}
          {onToggleTheme && (
            <ThemeSwitch compact theme={theme} onToggle={onToggleTheme} />
          )}
          <button
            type="button"
            onClick={() => setNotifDrawerOpen(true)}
            aria-label="Open notifications"
            className="relative w-9 h-9 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] flex items-center justify-center text-black cursor-pointer ios-press"
          >
            <Bell className="w-4 h-4" />
            {unreadNotifCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#FF3B30] text-white text-[10px] font-bold flex items-center justify-center">
                {unreadNotifCount > 99 ? '99+' : unreadNotifCount}
              </span>
            )}
          </button>
          <UniversalProfileMenu
            mode="staff"
            session={session}
            currentPath="/superadmin"
            onNavigate={onNavigate}
            onLogout={onLogout}
            theme={theme}
          />
        </div>
      </header>

      <main className="max-w-7xl mx-auto w-full p-4 sm:p-6 pb-24 md:pb-8 space-y-6">
        {liveAlert && (
          <div className="rounded-2xl bg-[#FF3B30]/10 border border-[#FF3B30]/25 px-4 py-3 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <Bell className="w-4 h-4 text-[#FF3B30] shrink-0" />
              <div className="min-w-0">
                <div className="font-bold text-[#FF3B30]">{liveAlert.title}</div>
                <div className="text-[#3C3C43] truncate">{liveAlert.message}</div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setTab('notifications');
                  setLiveAlert(null);
                }}
                className="h-7 px-3 rounded-full bg-[#FF3B30] text-white font-semibold cursor-pointer"
              >
                Review
              </button>
              <button
                type="button"
                aria-label="Dismiss alert"
                onClick={() => setLiveAlert(null)}
                className="p-1 rounded-full hover:bg-black/10 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {banner && (
          <StatusBanner
            message={banner}
            tone="info"
            onDismiss={() => setBanner(null)}
          />
        )}
        {errorMsg && (
          <StatusBanner
            message={errorMsg}
            tone="error"
            onDismiss={() => setErrorMsg(null)}
          />
        )}

        {/* Platform KPIs */}
        {(loading || passkeyRequired) && !data ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4" aria-hidden="true">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="bg-white border border-black/8 rounded-[22px] p-5 space-y-3 animate-pulse"
              >
                <div className="h-3 w-24 rounded-full bg-black/8" />
                <div className="h-7 w-16 rounded-lg bg-black/10" />
                <div className="h-2.5 w-20 rounded-full bg-black/6" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <KpiCard
              label="Registered Properties"
              value={data?.restaurants.length ?? 0}
              subtitle="Provisioned tenants"
            />
            <KpiCard
              label="Active Tenants"
              value={activeCount}
              subtitle="Open & accessible"
              tone="green"
            />
            <KpiCard
              label="Platform Orders"
              value={totalOrders}
              subtitle="All-time tracked"
              tone="blue"
            />
            <KpiCard
              label="Tracked Volume"
              value={formatLkr(totalGmv)}
              subtitle="Cumulative GMV"
            />
          </div>
        )}

        {/* Platform Version & App Update Broadcast Bar */}
        <div className="bg-white border border-black/8 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-full bg-[#007AFF]/12 text-[#007AFF] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-bold text-black flex items-center gap-2 flex-wrap">
                <span>Platform Build v{currentAppVersion}</span>
                {lastNotifiedVersion && (
                  <span className="text-[11px] font-medium text-[#3C3C43]/70">
                    &middot; Last Notified: v{lastNotifiedVersion}
                  </span>
                )}
              </div>
              <div className="text-[11px] text-[#3C3C43]/65 truncate">
                {hasUnnotifiedVersion
                  ? 'New build detected: notify connected Web, Desktop & Mobile users to refresh.'
                  : 'All users have been notified for this version.'}
              </div>
            </div>
          </div>
          <button
            type="button"
            disabled={!hasUnnotifiedVersion || notifyUpdateBusy}
            onClick={() => void handleBroadcastUpdate()}
            className={`h-9 px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              hasUnnotifiedVersion
                ? 'bg-[#007AFF] hover:bg-[#0066D6] text-white cursor-pointer ios-press'
                : 'bg-[#F2F2F7] text-[#3C3C43]/60 cursor-not-allowed'
            }`}
          >
            {notifyUpdateBusy ? (
              <ButtonSpinner />
            ) : (
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>
              {hasUnnotifiedVersion
                ? `Notify Update v${currentAppVersion}`
                : `v${currentAppVersion} Notified ✓`}
            </span>
          </button>
        </div>

        {/* Navigation Tabs + Primary Action */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="hidden md:block">
            <SegmentedTabs
              activeTab={tab}
              onSelect={setTab}
              tabs={[
                { id: 'tenants', label: 'Properties & Trials' },
                {
                  id: 'requests',
                  label: 'Shop Requests',
                  count: (data?.shopRequests ?? []).filter((r) => r.status === 'pending').length,
                  hideZero: true,
                },
                { id: 'analytics', label: 'Analytics' },
                {
                  id: 'notifications',
                  label: 'Activity',
                  count: unreadNotifCount,
                  hideZero: true,
                },
                {
                  id: 'admins',
                  label: isCoSuper ? 'Security' : 'Team & Security',
                  ...(!isCoSuper ? { count: data?.coSuperAdmins?.length ?? 0 } : {}),
                },
                { id: 'backups', label: 'Daily Backups', count: data?.backups.length ?? 0 },
                { id: 'logs', label: 'Error Logs', count: data?.errorLogs.length ?? 0 },
                ...(!isCoSuper
                  ? [
                      {
                        id: 'legal' as const,
                        label: 'Legal & PDPA',
                        count: (data?.privacyRequests ?? []).filter((r) => r.status === 'open').length,
                      },
                    ]
                  : []),
              ]}
            />
          </div>

          {tab === 'tenants' && tenantsViewMode === 'accounts' ? (
            <button
              type="button"
              onClick={() => {
                setCreateAccountOpen((v) => !v);
                if (!accPassword) setAccPassword(generateStrongPassword());
              }}
              className="h-9 px-4 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ml-auto ios-press"
            >
              <UserPlus className="w-4 h-4" />
              New Owner Account
            </button>
          ) : tab === 'backups' ? (
            <button
              type="button"
              onClick={handleCreateBackup}
              className="h-9 px-4 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ml-auto ios-press"
            >
              <DatabaseBackup className="w-4 h-4" />
              Run Backup Now
            </button>
          ) : null}
        </div>

        {/* Create Property Drawer */}
        {createOpen && tab === 'tenants' && (
          <form
            onSubmit={handleCreateTenant}
            className="bg-white border border-black/8 rounded-[22px] p-6 grid sm:grid-cols-2 lg:grid-cols-3 gap-4"
          >
            <div className="sm:col-span-2 lg:col-span-3 flex items-center justify-between">
              <h2 className="text-sm font-bold text-black flex items-center gap-2">
                <Store className="w-4 h-4 text-[#007AFF]" />
                Provision Isolated Property Tenant
              </h2>
              <button
                type="button"
                aria-label="Close tenant form"
                onClick={() => setCreateOpen(false)}
                className="w-8 h-8 rounded-full bg-[#F2F2F7] text-[#3C3C43] hover:text-black flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                Hotel / Restaurant Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Galle Fort Espresso"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                URL Slug
              </label>
              <input
                type="text"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="galle-fort-espresso"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                Free Trial Days
              </label>
              <input
                type="number"
                min={1}
                max={90}
                value={trialDays}
                onChange={(e) => setTrialDays(e.target.value)}
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                Owner Full Name
              </label>
              <input
                type="text"
                required
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="Nimali Jayawardena"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                Owner Login Email
              </label>
              <input
                type="email"
                required
                value={ownerEmail}
                onChange={(e) => setOwnerEmail(e.target.value)}
                placeholder="owner@gallefort.lk"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            </div>
            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-[#3C3C43] mb-1">
                <span>Initial Owner Password</span>
                <span
                  title="Hashed via scrypt"
                  aria-label="Hashed via scrypt"
                  className="inline-flex items-center text-[#007AFF]"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    className="w-4 h-4"
                    aria-hidden="true"
                  >
                    <path
                      d="M7 10V7.5a5 5 0 0 1 10 0V10"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                    <rect
                      x="4.5"
                      y="10"
                      width="15"
                      height="11"
                      rx="2.5"
                      stroke="currentColor"
                      strokeWidth="1.8"
                    />
                    <path
                      d="M10.2 13.3l-.6 4.4M13.6 13.3l-.6 4.4M9 14.7h5.2M8.7 16.5h5.2"
                      stroke="currentColor"
                      strokeWidth="1.35"
                      strokeLinecap="round"
                    />
                    <circle cx="19" cy="19.5" r="4.2" fill="currentColor" />
                    <text
                      x="19"
                      y="21.3"
                      textAnchor="middle"
                      fontSize="5.6"
                      fontWeight="800"
                      fill="#ffffff"
                      fontFamily="ui-sans-serif, system-ui, sans-serif"
                    >
                      s
                    </text>
                  </svg>
                </span>
              </label>
              {(() => {
                const knownOwner = Boolean(
                  ownerEmail.trim() &&
                    data?.restaurants.some(
                      (r) => r.contactEmail.toLowerCase() === ownerEmail.trim().toLowerCase(),
                    ),
                );
                return (
                  <div className="flex items-center gap-1.5">
                    <div className="flex-1">
                      <PasswordInput
                        required={!knownOwner}
                        minLength={knownOwner ? undefined : 6}
                        value={ownerPassword}
                        onChange={(e) => setOwnerPassword(e.target.value)}
                        placeholder={
                          knownOwner
                            ? 'Optional (existing owner keeps password)'
                            : 'Min 6 characters'
                        }
                        className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                      />
                    </div>
                    {!knownOwner && (
                      <button
                        type="button"
                        title="Generate strong password"
                        onClick={() => setOwnerPassword(generateStrongPassword())}
                        className="h-10 w-10 rounded-xl bg-[#F2F2F7] hover:bg-[#E5E5EA] border border-black/6 flex items-center justify-center text-black cursor-pointer shrink-0 ios-press"
                      >
                        <Dices className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                );
              })()}
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <span className="block text-xs font-semibold text-[#3C3C43] mb-1.5">
                Property Service Mode (Controls Owner Flexibility)
              </span>
              <div
                role="group"
                aria-label="Provisioned property service mode"
                className="grid sm:grid-cols-3 gap-2.5"
              >
                {(
                  [
                    {
                      id: 'tables',
                      title: 'Dining Tables Only',
                      desc: 'Restaurant-only. Owner cannot enable rooms.',
                    },
                    {
                      id: 'rooms',
                      title: 'Hotel Rooms Only',
                      desc: 'In-room service only. Owner cannot enable tables.',
                    },
                    {
                      id: 'tables_rooms',
                      title: 'Tables + Rooms',
                      desc: 'Resort/hybrid. Owner can switch tables, rooms, or both.',
                    },
                  ] as const
                ).map((opt) => {
                  const selected = serviceMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setServiceMode(opt.id)}
                      className={`text-left p-3.5 rounded-2xl border transition-colors cursor-pointer ios-press ${
                        selected
                          ? 'bg-[#007AFF]/8 border-[#007AFF] text-black'
                          : 'bg-[#F2F2F7]/70 border-black/6 text-[#3C3C43] hover:bg-[#E5E5EA]/70'
                      }`}
                    >
                      <div className="text-xs font-bold text-black">{opt.title}</div>
                      <div className="text-[11px] text-[#3C3C43]/75 mt-0.5">{opt.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="sm:col-span-2 lg:col-span-3 grid sm:grid-cols-12 gap-3 pt-2 items-center">
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Street address (e.g. 14 Pedlar Street, Galle Fort)"
                className="sm:col-span-6 h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
              <input
                type="tel"
                required
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="Contact phone * (e.g. +94 77 123 4567)"
                className="sm:col-span-4 h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
              <button
                type="submit"
                disabled={!serviceMode}
                className="sm:col-span-2 h-10 px-5 rounded-full bg-black hover:bg-black/85 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold cursor-pointer shrink-0 ios-press"
              >
                Create Property
              </button>
            </div>
          </form>
        )}

        {/* Account-First Owner Accounts / All Properties Toggle */}
        {tab === 'tenants' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center p-1 rounded-full bg-white border border-black/8">
                <button
                  type="button"
                  onClick={() => setTenantsViewMode('accounts')}
                  className={`h-8 px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition ${
                    tenantsViewMode === 'accounts'
                      ? 'bg-black text-white'
                      : 'text-[#3C3C43] hover:text-black'
                  }`}
                >
                  <span>Owner Accounts</span>
                  <CountBubble
                    count={ownerAccounts.length}
                    tone={tenantsViewMode === 'accounts' ? 'inverted' : 'neutral'}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => setTenantsViewMode('properties')}
                  className={`h-8 px-3.5 rounded-full text-xs font-semibold cursor-pointer transition ${
                    tenantsViewMode === 'properties'
                      ? 'bg-black text-white'
                      : 'text-[#3C3C43] hover:text-black'
                  }`}
                >
                  All Properties ({data?.restaurants.length ?? 0})
                </button>
              </div>
              {tenantsViewMode === 'properties' && (data?.restaurants.length ?? 0) > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const rows = data?.restaurants ?? [];
                      const headers = [
                        'Name',
                        'Slug',
                        'Email',
                        'Phone',
                        'Status',
                        'Onboarding',
                        'Service Mode',
                        'Plan',
                        'Trial Ends',
                        'Orders',
                        'Revenue LKR',
                      ];
                      const escapeCsv = (val: unknown) =>
                        `"${String(val ?? '').replace(/"/g, '""')}"`;
                      const lines = [
                        headers.join(','),
                        ...rows.map((r) =>
                          [
                            r.name,
                            r.slug,
                            r.contactEmail,
                            r.contactPhone,
                            r.isActive ? 'Active' : 'Deactivated',
                            r.onboardingCompleted === false ? 'Pending' : 'Completed',
                            r.provisionedServiceMode ?? 'tables_rooms',
                            r.planName,
                            r.trialEndsAt,
                            r.stats.totalOrders,
                            r.stats.revenueLkr,
                          ]
                            .map(escapeCsv)
                            .join(','),
                        ),
                      ];
                      const blob = new Blob([lines.join('\n')], {
                        type: 'text/csv;charset=utf-8;',
                      });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `thezeroes-properties-${new Date().toISOString().slice(0, 10)}.csv`;
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    className="h-9 px-3.5 rounded-full bg-white border border-black/10 hover:bg-[#F2F2F7] text-black text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ios-press"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const blob = new Blob(
                        [JSON.stringify(data?.restaurants ?? [], null, 2)],
                        { type: 'application/json' },
                      );
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `thezeroes-properties-${new Date().toISOString().slice(0, 10)}.json`;
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    className="h-9 px-3.5 rounded-full bg-white border border-black/10 hover:bg-[#F2F2F7] text-black text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ios-press"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export JSON
                  </button>
                </div>
              )}
            </div>

            {tenantsViewMode === 'accounts' && createAccountOpen && (
              <form
                onSubmit={handleCreateOwnerAccount}
                className="bg-white border border-black/8 rounded-[22px] p-5 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-black">Create Owner Account (Client)</h3>
                    <p className="text-xs text-[#3C3C43]/70">
                      Create the client&apos;s login once, then add 1 or multiple Hotels / Restaurants inside their Client Hub.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCreateAccountOpen(false)}
                    className="w-8 h-8 rounded-full bg-[#F2F2F7] flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <input
                    type="text"
                    required
                    value={accName}
                    onChange={(e) => setAccName(e.target.value)}
                    placeholder="Owner Full Name *"
                    className="h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm"
                  />
                  <input
                    type="email"
                    required
                    value={accEmail}
                    onChange={(e) => setAccEmail(e.target.value)}
                    placeholder="Owner Login Email *"
                    className="h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm"
                  />
                  <input
                    type="tel"
                    required
                    value={accPhone}
                    onChange={(e) => setAccPhone(e.target.value)}
                    placeholder="Contact Phone * (+94...)"
                    className="h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm"
                  />
                  <div className="flex items-center gap-1.5">
                    <div className="flex-1">
                      <PasswordInput
                        required
                        minLength={6}
                        value={accPassword}
                        onChange={(e) => setAccPassword(e.target.value)}
                        placeholder="Temp Password *"
                        className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm"
                      />
                    </div>
                    <button
                      type="button"
                      title="Roll password dice"
                      onClick={() => setAccPassword(generateStrongPassword())}
                      className="h-10 w-10 rounded-xl bg-[#F2F2F7] hover:bg-[#E5E5EA] border border-black/6 flex items-center justify-center cursor-pointer shrink-0"
                    >
                      <Dices className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={accBusy}
                    className="h-9 px-5 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {accBusy ? 'Creating...' : 'Create Account & Copy Credentials'}
                  </button>
                </div>
              </form>
            )}

            {tenantsViewMode === 'accounts' && (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {ownerAccounts.map((owner) => (
                  <button
                    key={owner.id}
                    type="button"
                    onClick={() => {
                      setSelectedOwnerId(owner.id);
                      setHubAddOpen(false);
                      setHubPropPhone(owner.phone || '');
                    }}
                    className="text-left bg-white border border-black/8 hover:border-[#007AFF]/40 rounded-[22px] p-5 space-y-3 transition cursor-pointer shadow-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-black truncate">{owner.name}</div>
                        <div className="text-xs font-mono text-[#3C3C43]/70 truncate">
                          {owner.email}
                        </div>
                        {owner.pendingEmail && (
                          <div className="text-[11px] text-[#FF9500] font-medium truncate">
                            Pending email: {owner.pendingEmail}
                          </div>
                        )}
                      </div>
                      <span className="px-2.5 py-0.5 rounded-full bg-[#007AFF]/12 text-[#007AFF] text-[11px] font-bold shrink-0">
                        {owner.restaurants.length}{' '}
                        {owner.restaurants.length === 1 ? 'Outlet' : 'Outlets'}
                      </span>
                    </div>
                    {owner.phone && (
                      <div className="text-xs text-[#3C3C43]/75 flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-[#3C3C43]/50" />
                        <span>{owner.phone}</span>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {owner.restaurants.length === 0 ? (
                        <span className="text-[11px] text-[#3C3C43]/55">
                          No outlets yet · Click to add
                        </span>
                      ) : (
                        owner.restaurants.slice(0, 3).map((r) => (
                          <span
                            key={r.id}
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              r.isActive
                                ? 'bg-[#34C759]/12 text-[#15803D]'
                                : 'bg-[#FF3B30]/12 text-[#FF3B30]'
                            }`}
                          >
                            {r.name}
                          </span>
                        ))
                      )}
                      {owner.restaurants.length > 3 && (
                        <span className="px-2 py-0.5 rounded-full bg-[#F2F2F7] text-[10px] font-semibold text-[#3C3C43]">
                          +{owner.restaurants.length - 3} more
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tenants Table */}
        {tab === 'tenants' && tenantsViewMode === 'properties' && (
          <div className="bg-white border border-black/8 rounded-[22px] overflow-hidden">
            {loading ? (
              <SuperAdminTableSkeleton />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#F2F2F7]/70 text-xs text-[#3C3C43]/75 border-b border-black/6">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Property</th>
                      <th className="py-3 px-4 font-semibold whitespace-nowrap">Provisioned Mode</th>
                      <th className="py-3 px-4 font-semibold whitespace-nowrap">Trial Remaining</th>
                      <th className="py-3 px-4 font-semibold whitespace-nowrap">Orders</th>
                      <th className="py-3 px-4 font-semibold whitespace-nowrap">Tables &amp; Rooms</th>
                      <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">Volume</th>
                      <th className="py-3 px-4 font-semibold">Status</th>
                      <th className="py-3 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/6">
                    {(data?.restaurants ?? []).map((r) => {
                      const daysLeft = getTrialDaysRemaining(r.trialEndsAt);
                      const provisionedMode = normalizeServiceMode(r.provisionedServiceMode);
                      const activeMode = normalizeServiceMode(r.activeServiceMode);
                      return (
                        <tr
                          key={r.id}
                          onClick={() => setDetailTarget(r)}
                          className="hover:bg-[#F2F2F7]/60 transition-colors cursor-pointer group"
                        >
                          <td className="py-3.5 px-4">
                            <div className="font-bold text-black group-hover:text-[#007AFF] transition-colors">
                              {r.name}
                            </div>
                            <div className="font-mono text-xs text-[#3C3C43]/70">
                              /{r.slug} · {r.contactEmail}
                            </div>
                          </td>
                          <td className="py-3.5 px-4" onClick={(e) => e.stopPropagation()}>
                            <CustomDropdown
                              variant="pill"
                              disabled={isCoSuper}
                              ariaLabel={`Service mode for ${r.name}`}
                              value={provisionedMode}
                              onChange={(val) =>
                                handleChangeServiceMode(r, val as ServiceMode)
                              }
                              options={[
                                { value: 'tables', label: 'Tables Only (Locked)' },
                                { value: 'rooms', label: 'Rooms Only (Locked)' },
                                { value: 'tables_rooms', label: 'Tables + Rooms (Owner Choice)' },
                              ]}
                            />
                            {provisionedMode === 'tables_rooms' &&
                              activeMode !== 'tables_rooms' && (
                                <div className="text-[11px] text-[#007AFF] mt-1 font-medium">
                                  Owner active: {formatServiceModeLabel(activeMode)}
                                </div>
                              )}
                          </td>
                          <td className="py-3.5 px-4 font-mono text-xs tabular-nums whitespace-nowrap text-[#3C3C43]">
                            {r.isFullAccess ? (
                              <span className="px-2.5 py-0.5 rounded-full bg-[#34C759]/15 text-[#15803D] font-sans text-[11px] font-bold">
                                Full Access
                              </span>
                            ) : (
                              `${daysLeft} days left`
                            )}
                          </td>
                          <td className="py-3.5 px-4 font-mono text-xs tabular-nums whitespace-nowrap text-[#3C3C43]">
                            {r.stats.totalOrders} ({r.stats.activeOrders} live)
                          </td>
                          <td className="py-3.5 px-4 font-mono text-xs tabular-nums whitespace-nowrap text-[#3C3C43]">
                            {r.stats.activeTables}T · {r.stats.activeRooms ?? 0}R
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono text-xs font-bold tabular-nums whitespace-nowrap text-black">
                            {formatLkr(r.stats.revenueLkr)}
                          </td>
                          <td className="py-3.5 px-4 text-xs font-semibold whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={
                                  r.isActive ? 'text-[#15803D]' : 'text-[#FF3B30]'
                                }
                              >
                                {r.isActive ? 'Active' : 'Deactivated'}
                              </span>
                              {r.onboardingCompleted === false && (
                                <span className="px-2 py-0.5 rounded-full bg-[#FF9500]/15 text-[#FF9500] text-[10px] font-bold">
                                  Locked
                                </span>
                              )}
                            </div>
                          </td>
                          <td
                            className="py-3.5 px-4 text-right space-x-2 whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {!r.isFullAccess && (
                              <button
                                type="button"
                                onClick={() => handleExtendTrial(r)}
                                className="h-8 px-3 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-black cursor-pointer ios-press"
                              >
                                +7d Trial
                              </button>
                            )}
                            {!isCoSuper && (
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmAction({
                                    title: r.isActive ? `Deactivate ${r.name}?` : `Activate ${r.name}?`,
                                    description: r.isActive
                                      ? 'Guests and staff at this property will be blocked from accessing menus and dashboards until reactivated.'
                                      : 'This property will immediately regain full access to guest ordering and staff dashboards.',
                                    confirmLabel: r.isActive ? 'Deactivate Property' : 'Activate Property',
                                    tone: r.isActive ? 'danger' : 'success',
                                    onConfirm: () => handleToggleActive(r),
                                  })
                                }
                                className={`h-8 px-3 rounded-full text-xs font-semibold cursor-pointer ios-press ${
                                  r.isActive
                                    ? 'bg-[#FF3B30]/12 text-[#FF3B30] hover:bg-[#FF3B30]/20'
                                    : 'bg-[#34C759]/15 text-[#15803D] hover:bg-[#34C759]/25'
                                }`}
                              >
                                {r.isActive ? 'Deactivate' : 'Activate'}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Team & Security Tab (Co-Super Admins for Primary SA + WebAuthn Passkeys for All SA) */}
        {tab === 'admins' && (
          <div className="grid lg:grid-cols-12 gap-6">
            {!isCoSuper && (
              <>
                <div className="lg:col-span-7 bg-white border border-black/8 rounded-[22px] p-6 space-y-4">
              <div>
                <h2 className="text-base font-bold text-black">
                  Platform Super Admins ({data?.coSuperAdmins?.length ?? 0})
                </h2>
                <p className="text-xs text-[#3C3C43]/70 mt-0.5">
                  Co-Super Admins can onboard, view details, edit info, and extend trials, but cannot deactivate properties or change service mode locks.
                </p>
              </div>
              <div className="divide-y divide-black/6">
                {(data?.coSuperAdmins ?? []).map((adm) => (
                  <div key={adm.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-bold text-black flex items-center gap-2 flex-wrap">
                        <span className="truncate">{adm.name}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            adm.isCoSuperAdmin
                              ? 'bg-[#FF9500]/15 text-[#FF9500]'
                              : 'bg-[#007AFF]/12 text-[#007AFF]'
                          }`}
                        >
                          {adm.isCoSuperAdmin ? 'Co-Super Admin' : 'Primary'}
                        </span>
                        {adm.emailVerified === false ? (
                          <span className="px-2 py-0.5 rounded-full bg-[#FF9500]/15 text-[#FF9500] text-[10px] font-bold">
                            Pending Verification
                          </span>
                        ) : adm.emailVerified === true ? (
                          <span className="px-2 py-0.5 rounded-full bg-[#34C759]/15 text-[#15803D] text-[10px] font-bold">
                            Confirmed
                          </span>
                        ) : null}
                      </div>
                      <div className="font-mono text-[#3C3C43]/70 truncate">{adm.email}</div>
                    </div>
                    {adm.isCoSuperAdmin && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        {adm.emailVerified === false && (
                          <button
                            type="button"
                            onClick={() => void handleResendCoAdminVerify(adm)}
                            className="h-8 px-2.5 rounded-full bg-[#007AFF]/12 text-[#007AFF] hover:bg-[#007AFF]/20 text-xs font-semibold cursor-pointer ios-press"
                          >
                            Resend
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmAction({
                              title: adm.active ? `Suspend ${adm.name}?` : `Restore ${adm.name}?`,
                              description: adm.active
                                ? `${adm.email} will immediately lose access to the Super Admin console until restored.`
                                : `${adm.email} will regain Co-Super Admin access to the platform.`,
                              confirmLabel: adm.active ? 'Suspend Access' : 'Restore Access',
                              tone: adm.active ? 'warning' : 'success',
                              onConfirm: () => handleToggleCoAdminActive(adm),
                            })
                          }
                          className={`h-8 px-3 rounded-full text-xs font-semibold cursor-pointer ios-press ${
                            adm.active
                              ? 'bg-[#FF9500]/15 text-[#FF9500] hover:bg-[#FF9500]/25'
                              : 'bg-[#34C759]/15 text-[#15803D] hover:bg-[#34C759]/25'
                          }`}
                        >
                          {adm.active ? 'Suspend' : 'Restore'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmAction({
                              title: `Remove ${adm.name}?`,
                              description: `This permanently deletes the Co-Super Admin account for ${adm.email}.`,
                              confirmLabel: 'Remove Co-Super Admin',
                              tone: 'danger',
                              onConfirm: () => handleRemoveCoAdmin(adm),
                            })
                          }
                          className="h-8 px-2.5 rounded-full bg-[#FF3B30]/12 text-[#FF3B30] hover:bg-[#FF3B30]/20 text-xs font-semibold cursor-pointer ios-press"
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <form
              onSubmit={handleCreateCoSuperAdmin}
              className="lg:col-span-5 bg-white border border-black/8 rounded-[22px] p-6 space-y-3 self-start"
            >
              <h3 className="text-sm font-bold text-black flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[#007AFF]" />
                Add Co-Super Admin
              </h3>
              <p className="text-xs text-[#3C3C43]/70">
                They can add &amp; edit properties and extend trials, without deactivation privileges.
              </p>
              <input
                type="text"
                required
                value={coName}
                onChange={(e) => setCoName(e.target.value)}
                placeholder="Full name"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
              <input
                type="email"
                required
                value={coEmail}
                onChange={(e) => setCoEmail(e.target.value)}
                placeholder="coadmin@thezeroes.lk"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
              <PasswordInput
                required
                minLength={6}
                value={coPassword}
                onChange={(e) => setCoPassword(e.target.value)}
                placeholder="Password (6+ chars)"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
              <button
                type="submit"
                disabled={coBusy}
                className="w-full h-10 rounded-full bg-[#007AFF] hover:bg-[#0066D6] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer ios-press"
              >
                {coBusy ? 'Creating...' : 'Create Co-Super Admin'}
              </button>
            </form>
              </>
            )}

            {/* Google / Device Passkeys (WebAuthn) */}
            <div className="lg:col-span-12 bg-white border border-black/8 rounded-[22px] p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-black flex items-center gap-2">
                    <Fingerprint className="w-4 h-4 text-[#007AFF]" />
                    Google &amp; Device Passkeys (WebAuthn)
                  </h2>
                  <p className="text-xs text-[#3C3C43]/70 mt-0.5">
                    Register Touch ID, Face ID, Windows Hello, or your Google Password Manager passkey for 1-tap Super Admin sign-in &amp; 15-minute re-verification. Your static passkey remains active as recovery fallback.
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-end gap-2 shrink-0">
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="sa-webauthn-label"
                      className="text-[11px] font-semibold text-[#3C3C43]/75 px-0.5"
                    >
                      New Passkey Name (Optional)
                    </label>
                    <input
                      id="sa-webauthn-label"
                      type="text"
                      value={webauthnLabel}
                      onChange={(e) => setWebauthnLabel(e.target.value)}
                      placeholder="e.g. Work Laptop"
                      className="h-9 px-3 rounded-xl bg-[#F2F2F7] border border-black/6 text-xs w-52 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={webauthnBusy}
                    onClick={handleRegisterWebauthn}
                    className="h-9 px-4 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 ios-press"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {webauthnBusy ? 'Registering...' : 'Register Passkey'}
                  </button>
                </div>
              </div>

              {webauthnMsg && (
                <div
                  className={`rounded-xl px-3.5 py-2 text-xs font-medium flex items-center justify-between gap-2 border ${
                    webauthnMsg.tone === 'error'
                      ? 'bg-[#FF3B30]/10 border-[#FF3B30]/20 text-[#FF3B30]'
                      : 'bg-[#007AFF]/10 border-[#007AFF]/20 text-[#007AFF]'
                  }`}
                >
                  <span>{webauthnMsg.text}</span>
                  <button
                    type="button"
                    aria-label="Dismiss message"
                    onClick={() => setWebauthnMsg(null)}
                    className="p-0.5 rounded-full hover:bg-black/10 cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {webauthnList.length > 0 && (
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#3C3C43]/50 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={webauthnSearch}
                    onChange={(e) => setWebauthnSearch(e.target.value)}
                    placeholder="Search saved passkeys..."
                    className="w-full sm:w-72 h-9 pl-8 pr-3 rounded-xl bg-[#F2F2F7] border border-black/6 text-xs focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                  />
                </div>
              )}

              {webauthnList.length === 0 ? (
                <div className="rounded-2xl bg-[#F2F2F7] px-4 py-3 text-xs text-[#3C3C43]/70">
                  No WebAuthn passkeys registered yet. Click &ldquo;Register Passkey&rdquo; to bind this device or your Google account.
                </div>
              ) : (
                <div className="divide-y divide-black/6 max-h-72 overflow-y-auto pr-1">
                  {webauthnList
                    .filter((pk) => {
                      const q = webauthnSearch.trim().toLowerCase();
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
                        disabled={webauthnBusy}
                        onClick={() => handleDeleteWebauthn(pk.id, pk.label)}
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
          </div>
        )}

        {/* Legal & PDPA Compliance Tab (Primary Super Admin) */}
        {/* Shop Requests Tab (positioned below tabs bar like other tabs) */}
        {tab === 'requests' && (
          <div className="bg-white border border-black/8 rounded-[22px] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-black flex items-center gap-2">
                  <Store className="w-4 h-4 text-[#007AFF]" />
                  Incoming Shop Requests ({data?.shopRequests?.length ?? 0})
                </h2>
                <p className="text-xs text-[#3C3C43]/70 mt-0.5">
                  Tap any request to view full details, call the owner, deny spam, or pre-fill Create Shop.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(['pending', 'converted', 'denied', 'all'] as const).map((f) => {
                  const active = shopRequestFilter === f;
                  const count =
                    f === 'all'
                      ? (data?.shopRequests ?? []).length
                      : (data?.shopRequests ?? []).filter((r) => r.status === f).length;
                  return (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setShopRequestFilter(f)}
                      className={`h-8 px-3 rounded-full text-xs font-semibold capitalize transition-colors cursor-pointer ${
                        active
                          ? 'bg-black text-white'
                          : 'bg-[#F2F2F7] text-[#3C3C43] hover:bg-[#E5E5EA]'
                      }`}
                    >
                      {f} ({count})
                    </button>
                  );
                })}
              </div>
            </div>

            {(() => {
              const allReqs = data?.shopRequests ?? [];
              const visible =
                shopRequestFilter === 'all'
                  ? allReqs
                  : allReqs.filter((r) => r.status === shopRequestFilter);
              if (visible.length === 0) {
                return (
                  <p className="text-xs text-[#3C3C43]/70 py-8 text-center">
                    {shopRequestFilter === 'pending'
                      ? 'No pending shop requests right now.'
                      : `No ${shopRequestFilter} shop requests.`}
                  </p>
                );
              }
              return (
                <div className="divide-y divide-black/6 max-h-[60vh] overflow-y-auto pr-1">
                  {visible.map((item) => {
                    const dialPhone = item.phone.replace(/[^\d+]/g, '');
                    return (
                      <div
                        key={item.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedShopRequest(item)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedShopRequest(item);
                          }
                        }}
                        className="py-4 px-2 -mx-2 rounded-xl hover:bg-[#F2F2F7]/60 transition-colors cursor-pointer flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-black">{item.shopName}</span>
                            <span
                              className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                                item.status === 'pending'
                                  ? 'bg-[#FF9500]/15 text-[#9A5800]'
                                  : item.status === 'converted'
                                    ? 'bg-[#34C759]/15 text-[#1B6B30]'
                                    : item.status === 'approved'
                                      ? 'bg-[#007AFF]/15 text-[#0055B3]'
                                      : 'bg-[#FF3B30]/12 text-[#B82018]'
                              }`}
                            >
                              {item.status}
                            </span>
                            {item.serviceMode && (
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#F2F2F7] text-[#3C3C43]">
                                {item.serviceMode === 'tables_rooms'
                                  ? 'Tables + Rooms'
                                  : item.serviceMode === 'rooms'
                                    ? 'Rooms'
                                    : 'Tables'}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#3C3C43] truncate">
                            <span className="font-semibold text-black">{item.ownerName}</span> ·{' '}
                            <span className="font-mono text-[#007AFF]">{item.phone}</span> ·{' '}
                            <span className="font-mono text-[#3C3C43]/80">{item.ownerEmail}</span>
                          </p>
                          {(item.address || item.tableCount) && (
                            <p className="text-[11px] text-[#3C3C43]/75 truncate">
                              {[item.address, item.tableCount].filter(Boolean).join(' · ')}
                            </p>
                          )}
                          {item.notes && (
                            <p className="text-xs text-[#3C3C43]/80 line-clamp-2 break-words">
                              {item.notes}
                            </p>
                          )}
                          <p className="text-[10px] font-mono text-[#3C3C43]/55">
                            {new Date(item.createdAt).toLocaleString()} · {item.id}
                          </p>
                        </div>

                        <div
                          className="flex flex-wrap items-center gap-2 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <a
                            href={`tel:${dialPhone}`}
                            className="h-9 px-3 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-black inline-flex items-center gap-1.5"
                          >
                            Call
                          </a>
                          {item.status !== 'converted' && (
                            <button
                              type="button"
                              onClick={() => handleCreateShopFromRequest(item)}
                              className="h-9 px-3.5 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              Create Shop
                            </button>
                          )}
                          {item.status === 'pending' && (
                            <button
                              type="button"
                              onClick={() => void handleUpdateShopRequestStatus(item, 'denied')}
                              className="h-9 px-3 rounded-full bg-[#FF3B30]/12 hover:bg-[#FF3B30]/20 text-xs font-semibold text-[#B82018] cursor-pointer"
                            >
                              Deny
                            </button>
                          )}
                          {item.status === 'denied' && (
                            <button
                              type="button"
                              onClick={() => void handleUpdateShopRequestStatus(item, 'pending')}
                              className="h-9 px-3 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-black cursor-pointer"
                            >
                              Reopen
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        )}

        {/* Platform Analytics Tab */}
        {tab === 'analytics' && (
          <SuperAdminAnalytics
            restaurants={data?.restaurants ?? []}
            shopRequests={data?.shopRequests ?? []}
            errorLogs={data?.errorLogs ?? []}
            isDark={theme === 'dark'}
            onOpenShopRequests={() => setTab('requests')}
            onOpenLogs={() => setTab('logs')}
          />
        )}

        {tab === 'legal' && !isCoSuper && (
          <div className="grid lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleSaveBusinessDetails}
              className="lg:col-span-5 bg-white border border-black/8 rounded-[22px] p-6 space-y-3 self-start"
            >
              <h2 className="text-base font-bold text-black">
                Business &amp; Legal Identity (LK 2027)
              </h2>
              <p className="text-xs text-[#3C3C43]/70">
                Displayed on Privacy Policy, Terms of Service, and public footers.
              </p>
              <input
                type="text"
                required
                value={bizForm.businessName}
                onChange={(e) => setBizForm((f) => ({ ...f, businessName: e.target.value }))}
                placeholder="Business / Entity Name"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm"
              />
              <input
                type="text"
                value={bizForm.registrationNo}
                onChange={(e) => setBizForm((f) => ({ ...f, registrationNo: e.target.value }))}
                placeholder="Business Registration No. (PV-...)"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm"
              />
              <input
                type="text"
                required
                value={bizForm.businessAddress}
                onChange={(e) => setBizForm((f) => ({ ...f, businessAddress: e.target.value }))}
                placeholder="Registered Address"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm"
              />
              <input
                type="email"
                required
                value={bizForm.supportEmail}
                onChange={(e) => setBizForm((f) => ({ ...f, supportEmail: e.target.value }))}
                placeholder="Support Email"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm"
              />
              <input
                type="text"
                value={bizForm.supportPhone}
                onChange={(e) => setBizForm((f) => ({ ...f, supportPhone: e.target.value }))}
                placeholder="Support Phone"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm"
              />
              <input
                type="email"
                value={bizForm.dpoContact}
                onChange={(e) => setBizForm((f) => ({ ...f, dpoContact: e.target.value }))}
                placeholder="DPO / Privacy Contact Email"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm"
              />
              <div className="space-y-1">
                <label className="block text-[11px] font-semibold text-[#3C3C43]/80 dark:text-[#B4B4BD]">
                  Public App Domain (for QR Codes · Primary SA Only)
                </label>
                <input
                  type="url"
                  value={bizForm.publicAppDomain}
                  onChange={(e) => setBizForm((f) => ({ ...f, publicAppDomain: e.target.value }))}
                  placeholder="Enter https:// domain (empty = fallback to current host)"
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/6 dark:border-white/10 text-sm text-black dark:text-white"
                />
                <p className="text-[11px] text-[#3C3C43]/65 dark:text-[#8E8E93]">
                  Used for all Table, Room &amp; Counter QR codes so Desktop POS never prints localhost URLs.
                </p>
              </div>
              <button
                type="submit"
                disabled={bizBusy}
                className="w-full h-10 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold cursor-pointer ios-press disabled:opacity-50"
              >
                {bizBusy ? 'Saving...' : 'Save Business Details'}
              </button>
            </form>

            <div className="lg:col-span-7 bg-white border border-black/8 rounded-[22px] p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-black">
                    Data &amp; Grievance Requests ({data?.privacyRequests?.length ?? 0})
                  </h2>
                  <p className="text-xs text-[#3C3C43]/70">
                    PDPA data export, deletion, correction, and CAA consumer grievance requests.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('/privacy')}
                  className="h-8 px-3 rounded-full bg-[#F2F2F7] text-xs font-semibold text-black cursor-pointer shrink-0"
                >
                  View Legal Pages
                </button>
              </div>
              {(() => {
                const allReqs = data?.privacyRequests ?? [];
                const pendingCount = allReqs.filter((r) => r.status === 'open').length;
                const resolvedCount = allReqs.filter((r) => r.status === 'completed').length;
                const filteredReqs = allReqs.filter((r) =>
                  privacyFilter === 'all' ? true : r.status === privacyFilter,
                );
                return (
                  <>
                    <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[#F2F2F7]">
                      {(
                        [
                          { id: 'all', label: 'All', count: allReqs.length },
                          { id: 'open', label: 'Pending', count: pendingCount },
                          { id: 'completed', label: 'Resolved', count: resolvedCount },
                        ] as const
                      ).map((t) => {
                        const active = privacyFilter === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setPrivacyFilter(t.id)}
                            className={`h-7 px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                              active
                                ? 'bg-black text-white shadow-xs'
                                : 'text-[#3C3C43]/75 hover:text-black'
                            }`}
                          >
                            <span>{t.label}</span>
                            <CountBubble count={t.count} tone={active ? 'inverted' : 'neutral'} />
                          </button>
                        );
                      })}
                    </div>
                    {filteredReqs.length === 0 ? (
                      <p className="text-xs text-[#3C3C43]/70 py-6 text-center">
                        {allReqs.length === 0
                          ? 'No privacy or grievance requests submitted yet.'
                          : `No ${privacyFilter === 'open' ? 'pending' : 'resolved'} requests.`}
                      </p>
                    ) : (
                      <div className="max-h-[420px] overflow-y-auto overflow-x-hidden pr-1 divide-y divide-black/6">
                        {filteredReqs.map((item) => (
                          <div
                            key={item.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => setSelectedPrivacyRequest(item)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setSelectedPrivacyRequest(item);
                              }
                            }}
                            className="py-3 px-2 rounded-xl hover:bg-[#F2F2F7]/70 transition-colors flex items-start justify-between gap-3 text-xs cursor-pointer"
                          >
                            <div className="min-w-0 space-y-1 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-bold text-black">
                                  {item.requesterName}
                                </span>
                                <span className="px-2 py-0.5 rounded-full bg-[#007AFF]/12 text-[#007AFF] text-[10px] font-bold uppercase">
                                  {item.type}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                    item.status === 'completed'
                                      ? 'bg-[#34C759]/15 text-[#15803D]'
                                      : 'bg-[#FF9500]/15 text-[#FF9500]'
                                  }`}
                                >
                                  {item.status === 'completed' ? 'Resolved' : 'Pending'}
                                </span>
                              </div>
                              <div className="font-mono text-[#3C3C43]/70 truncate">
                                {item.requesterEmail}
                              </div>
                              <p className="text-[#3C3C43]/85 leading-relaxed line-clamp-2 break-words">
                                {item.details}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleTogglePrivacyRequest(item);
                              }}
                              className="h-7 px-3 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[11px] font-semibold text-black shrink-0 cursor-pointer"
                            >
                              {item.status === 'open' ? 'Mark Done' : 'Reopen'}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          </div>
        )}

        {/* Backups Table */}
        {tab === 'backups' && (
          <div className="bg-white border border-black/8 rounded-[22px] overflow-hidden">
            {selectedBackups.length > 0 && (
              <div className="px-4 py-2.5 bg-[#007AFF]/8 border-b border-black/6 flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-black">
                  {selectedBackups.length} snapshot{selectedBackups.length > 1 ? 's' : ''} selected
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedBackups([])}
                    className="h-8 px-3 rounded-full bg-white border border-black/10 hover:bg-[#F2F2F7] text-xs font-semibold text-black cursor-pointer"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadSelectedBackups}
                    className="h-8 px-3.5 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ios-press"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Selected
                    <CountBubble count={selectedBackups.length} tone="inverted" />
                  </button>
                </div>
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#F2F2F7]/70 text-xs text-[#3C3C43]/75 border-b border-black/6">
                  <tr>
                    <th className="py-3 pl-4 pr-2 w-9">
                      <input
                        type="checkbox"
                        aria-label="Select all backups"
                        checked={
                          (data?.backups ?? []).length > 0 &&
                          (data?.backups ?? []).every((b) => selectedBackups.includes(b.filename))
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedBackups((data?.backups ?? []).map((b) => b.filename));
                          } else {
                            setSelectedBackups([]);
                          }
                        }}
                        className="w-4 h-4 rounded accent-[#007AFF] cursor-pointer align-middle"
                      />
                    </th>
                    <th className="py-3 px-4 font-semibold">Snapshot File</th>
                    <th className="py-3 px-4 font-semibold">Created</th>
                    <th className="py-3 px-4 font-semibold">Restaurants</th>
                    <th className="py-3 px-4 font-semibold">Orders</th>
                    <th className="py-3 px-4 font-semibold text-right">Size</th>
                    <th className="py-3 px-4 font-semibold text-right">Download</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/6">
                  {(data?.backups ?? []).map((b) => {
                    const checked = selectedBackups.includes(b.filename);
                    return (
                      <tr
                        key={b.filename}
                        className={`transition-colors ${
                          checked ? 'bg-[#007AFF]/5' : 'hover:bg-[#F2F2F7]/50'
                        }`}
                      >
                        <td className="py-3 pl-4 pr-2">
                          <input
                            type="checkbox"
                            aria-label={`Select ${b.filename}`}
                            checked={checked}
                            onChange={(e) => {
                              setSelectedBackups((prev) =>
                                e.target.checked
                                  ? prev.includes(b.filename)
                                    ? prev
                                    : [...prev, b.filename]
                                  : prev.filter((f) => f !== b.filename),
                              );
                            }}
                            className="w-4 h-4 rounded accent-[#007AFF] cursor-pointer align-middle"
                          />
                        </td>
                        <td className="py-3 px-4 font-mono text-xs font-semibold text-black">
                          {b.filename}
                        </td>
                        <td className="py-3 px-4 text-xs text-[#3C3C43]/75 tabular-nums">
                          {new Date(b.createdAt).toLocaleString()}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs tabular-nums text-[#3C3C43]">
                          {b.restaurantCount}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs tabular-nums text-[#3C3C43]">
                          {b.orderCount}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-[#3C3C43]">
                          {(b.sizeBytes / 1024).toFixed(1)} KB
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => handleDownloadBackup(b.filename)}
                            className="h-8 px-3 rounded-full bg-[#007AFF]/10 hover:bg-[#007AFF]/18 inline-flex items-center gap-1 text-xs font-semibold text-[#007AFF] cursor-pointer ios-press"
                          >
                            <Download className="w-3.5 h-3.5" />
                            JSON
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Error Logs */}
        {tab === 'logs' && (
          <div className="bg-white border border-black/8 rounded-[22px] p-5">
            {(data?.errorLogs ?? []).length === 0 ? (
              <p className="text-sm text-[#3C3C43]/70 py-8 text-center">
                No server errors recorded. All API routes operating cleanly.
              </p>
            ) : (
              <div className="divide-y divide-black/6">
                {data?.errorLogs.map((log) => (
                  <div key={log.id} className="py-3 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-[#FF3B30]">
                        {log.statusCode} · {log.method} {log.route}
                      </span>
                      <span className="font-mono text-[#3C3C43]/65 tabular-nums">
                        {new Date(log.timestamp).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-[#3C3C43]">{log.message}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {/* Notifications & Audit Activity Tab */}
        {tab === 'notifications' && (
          <div className="bg-white border border-black/8 rounded-[22px] p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-black flex items-center gap-2">
                  <Bell className="w-4 h-4 text-[#007AFF]" />
                  Notifications &amp; Platform Activity Log
                  {actionRequiredCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-[#FF3B30]/15 text-[#FF3B30] text-[10px] font-bold">
                      {actionRequiredCount} Action Required
                    </span>
                  )}
                </h2>
                <p className="text-xs text-[#3C3C43]/70 mt-0.5">
                  Tracks every Super Admin action, security alert, ownership transfer, and store deactivation request.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {typeof Notification !== 'undefined' && Notification.permission === 'default' && (
                  <button
                    type="button"
                    onClick={() => void Notification.requestPermission()}
                    className="h-8 px-3 rounded-full bg-[#007AFF]/12 text-[#007AFF] hover:bg-[#007AFF]/20 text-xs font-semibold cursor-pointer"
                  >
                    Enable Live Alerts
                  </button>
                )}
                {unreadNotifCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleMarkAllNotifsRead()}
                    className="h-8 px-3 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    Mark all read
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: 'All', count: saNotifications.length },
                    { id: 'unread', label: 'Unread', count: unreadNotifCount },
                    { id: 'action', label: 'Action Required', count: actionRequiredCount },
                    {
                      id: 'audit',
                      label: 'SA Audit',
                      count: saNotifications.filter((n) => n.kind === 'sa_action').length,
                    },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setNotifFilter(pill.id)}
                    className={`h-8 px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition ${
                      notifFilter === pill.id
                        ? 'bg-black text-white'
                        : 'bg-[#F2F2F7] text-[#3C3C43] hover:bg-[#E5E5EA]'
                    }`}
                  >
                    <span>{pill.label}</span>
                    <CountBubble
                      count={pill.count}
                      tone={notifFilter === pill.id ? 'inverted' : 'neutral'}
                    />
                  </button>
                ))}
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#3C3C43]/50 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={notifSearch}
                  onChange={(e) => setNotifSearch(e.target.value)}
                  placeholder="Search notifications & audit..."
                  className="w-full sm:w-64 h-8 pl-8 pr-3 rounded-xl bg-[#F2F2F7] border border-black/6 text-xs focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
              </div>
            </div>

            {(() => {
              const filtered = saNotifications.filter((n) => {
                if (notifFilter === 'unread' && n.read) return false;
                if (notifFilter === 'action' && (!n.actionRequired || n.resolved)) return false;
                if (notifFilter === 'audit' && n.kind !== 'sa_action') return false;
                const q = notifSearch.trim().toLowerCase();
                if (!q) return true;
                return (
                  n.title.toLowerCase().includes(q) ||
                  n.message.toLowerCase().includes(q) ||
                  n.actorEmail.toLowerCase().includes(q) ||
                  (n.restaurantName ?? '').toLowerCase().includes(q)
                );
              });
              if (filtered.length === 0) {
                return (
                  <div className="rounded-2xl bg-[#F2F2F7] px-4 py-8 text-center text-xs text-[#3C3C43]/70">
                    No notifications or activity entries match this filter.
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
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              n.severity === 'critical'
                                ? 'bg-[#FF3B30]/15 text-[#FF3B30]'
                                : n.severity === 'warning'
                                  ? 'bg-[#FF9500]/15 text-[#C96A00]'
                                  : 'bg-[#007AFF]/12 text-[#007AFF]'
                            }`}
                          >
                            {n.kind.replace('_', ' ')}
                          </span>
                          {n.resolved && (
                            <span className="px-2 py-0.5 rounded-full bg-[#34C759]/15 text-[#15803D] text-[10px] font-bold">
                              Resolved
                            </span>
                          )}
                        </div>
                        <p className="text-[#3C3C43]/85 leading-relaxed">{n.message}</p>
                        <div className="text-[11px] text-[#3C3C43]/60 flex items-center gap-2 flex-wrap">
                          <span>By {n.actorEmail}</span>
                          <span>·</span>
                          <span>{new Date(n.createdAt).toLocaleString()}</span>
                          {n.contactPhone && (
                            <>
                              <span>·</span>
                              <a
                                href={`tel:${n.contactPhone}`}
                                className="inline-flex items-center gap-1 text-[#007AFF] font-semibold hover:underline"
                              >
                                <Phone className="w-3 h-3" />
                                {n.contactPhone}
                              </a>
                            </>
                          )}
                        </div>
                        {n.resolutionNote && (
                          <div className="text-[11px] font-medium text-[#15803D]">
                            {n.resolutionNote}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {n.kind === 'deactivation_request' &&
                          n.restaurantId &&
                          !n.resolved &&
                          !isCoSuper && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  handleDeactivationDecision(
                                    n.restaurantId!,
                                    n.restaurantName || 'Store',
                                    'approve',
                                  )
                                }
                                className="h-8 px-3 rounded-full bg-[#FF3B30] hover:bg-[#E0352B] text-white text-xs font-semibold cursor-pointer"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleDeactivationDecision(
                                    n.restaurantId!,
                                    n.restaurantName || 'Store',
                                    'reject',
                                  )
                                }
                                className="h-8 px-3 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black text-xs font-semibold cursor-pointer"
                              >
                                Reject
                              </button>
                            </>
                          )}
                        {!n.read && (
                          <button
                            type="button"
                            onClick={() => void handleMarkNotifRead(n.id)}
                            className="h-8 px-2.5 rounded-full bg-[#007AFF]/10 hover:bg-[#007AFF]/20 text-[#007AFF] text-[11px] font-semibold cursor-pointer"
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
      </main>

      {/* Slide-Over Notifications Aside Drawer */}
      <AnimatePresence>
        {notifDrawerOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setNotifDrawerOpen(false)}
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
                    Super Admin Alerts
                  </h2>
                  <p className="text-[11px] text-[#3C3C43]/65">
                    {unreadNotifCount} unread · {actionRequiredCount} pending approval
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {unreadNotifCount > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleMarkAllNotifsRead()}
                      className="h-8 px-2.5 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[11px] font-semibold text-black cursor-pointer"
                    >
                      Read all
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setNotifDrawerOpen(false);
                      setTab('notifications');
                    }}
                    className="h-8 px-2.5 rounded-full bg-[#007AFF]/12 text-[#007AFF] text-[11px] font-semibold cursor-pointer"
                  >
                    Full Log
                  </button>
                  <button
                    type="button"
                    aria-label="Close notifications"
                    onClick={() => setNotifDrawerOpen(false)}
                    className="w-8 h-8 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] flex items-center justify-center text-black cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
                {saNotifications.length === 0 ? (
                  <div className="rounded-2xl bg-[#F2F2F7] p-6 text-center text-xs text-[#3C3C43]/70">
                    No notifications yet. All SA actions and security alerts appear here.
                  </div>
                ) : (
                  saNotifications.slice(0, 40).map((n) => (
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
                          {new Date(n.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <p className="text-[#3C3C43]/80 leading-relaxed">{n.message}</p>
                      <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
                        {n.contactPhone ? (
                          <a
                            href={`tel:${n.contactPhone}`}
                            className="inline-flex items-center gap-1 text-[#007AFF] font-semibold hover:underline"
                          >
                            <Phone className="w-3 h-3" />
                            Call {n.contactPhone}
                          </a>
                        ) : (
                          <span className="text-[10px] text-[#3C3C43]/55">{n.actorEmail}</span>
                        )}
                        <div className="flex items-center gap-1.5">
                          {n.kind === 'deactivation_request' &&
                            n.restaurantId &&
                            !n.resolved &&
                            !isCoSuper && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setNotifDrawerOpen(false);
                                    handleDeactivationDecision(
                                      n.restaurantId!,
                                      n.restaurantName || 'Store',
                                      'approve',
                                    );
                                  }}
                                  className="h-7 px-2.5 rounded-full bg-[#FF3B30] text-white text-[11px] font-semibold cursor-pointer"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setNotifDrawerOpen(false);
                                    handleDeactivationDecision(
                                      n.restaurantId!,
                                      n.restaurantName || 'Store',
                                      'reject',
                                    );
                                  }}
                                  className="h-7 px-2.5 rounded-full bg-[#F2F2F7] text-black text-[11px] font-semibold cursor-pointer"
                                >
                                  Reject
                                </button>
                              </>
                            )}
                          {!n.read && (
                            <button
                              type="button"
                              onClick={() => void handleMarkNotifRead(n.id)}
                              className="h-7 px-2.5 rounded-full bg-[#007AFF]/10 text-[#007AFF] text-[11px] font-semibold cursor-pointer"
                            >
                              Read
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Owner Client Hub Sheet */}
      <IosSheet
        open={Boolean(selectedOwnerAccount)}
        onClose={() => {
          setSelectedOwnerId(null);
          setHubAddOpen(false);
        }}
        ariaLabel="Owner Client Hub"
        maxWidthClass="sm:max-w-xl"
      >
        {selectedOwnerAccount && (
          <div className="p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-black">{selectedOwnerAccount.name}</h2>
                <p className="text-xs font-mono text-[#3C3C43]/70">{selectedOwnerAccount.email}</p>
                {selectedOwnerAccount.phone && (
                  <a
                    href={`tel:${selectedOwnerAccount.phone}`}
                    className="inline-flex items-center gap-1 text-xs text-[#007AFF] font-semibold mt-1 hover:underline"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    {selectedOwnerAccount.phone}
                  </a>
                )}
              </div>
              <button
                type="button"
                aria-label="Close Client Hub"
                onClick={() => {
                  setSelectedOwnerId(null);
                  setHubAddOpen(false);
                }}
                className="w-8 h-8 rounded-full bg-[#F2F2F7] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#3C3C43]/65 flex items-center gap-1.5">
                Outlets &amp; Properties
                <CountBubble count={selectedOwnerAccount.restaurants.length} />
              </h3>
              <button
                type="button"
                onClick={() => {
                  setHubAddOpen((v) => !v);
                  setHubPropPhone(selectedOwnerAccount.phone || '');
                }}
                className="h-8 px-3.5 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ios-press"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Hotel / Restaurant
              </button>
            </div>

            {hubAddOpen && (
              <form
                onSubmit={handleAddOutletToOwner}
                className="rounded-2xl bg-[#F2F2F7] p-4 space-y-3"
              >
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    required
                    value={hubPropName}
                    onChange={(e) => setHubPropName(e.target.value)}
                    placeholder="Hotel / Restaurant Name *"
                    className="h-9 px-3 rounded-xl bg-white border border-black/8 text-xs"
                  />
                  <input
                    type="text"
                    value={hubPropSlug}
                    onChange={(e) => setHubPropSlug(e.target.value)}
                    placeholder="URL Slug (auto if blank)"
                    className="h-9 px-3 rounded-xl bg-white border border-black/8 text-xs font-mono"
                  />
                  <input
                    type="tel"
                    required
                    value={hubPropPhone}
                    onChange={(e) => setHubPropPhone(e.target.value)}
                    placeholder="Property Phone *"
                    className="h-9 px-3 rounded-xl bg-white border border-black/8 text-xs"
                  />
                  <input
                    type="text"
                    value={hubPropAddress}
                    onChange={(e) => setHubPropAddress(e.target.value)}
                    placeholder="Street Address"
                    className="h-9 px-3 rounded-xl bg-white border border-black/8 text-xs"
                  />
                  <CustomDropdown
                    value={hubPropMode}
                    onChange={(val) => setHubPropMode(val as ServiceMode)}
                    ariaLabel="Property service mode"
                    options={[
                      { value: 'tables', label: 'Dining Tables Only' },
                      { value: 'rooms', label: 'Hotel Rooms Only' },
                      { value: 'tables_rooms', label: 'Tables + Rooms (Owner Choice)' },
                    ]}
                  />
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={hubPropTrialDays}
                    onChange={(e) => setHubPropTrialDays(e.target.value)}
                    placeholder="Trial Days (14)"
                    className="h-9 px-3 rounded-xl bg-white border border-black/8 text-xs"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setHubAddOpen(false)}
                    className="h-8 px-3 rounded-full bg-white text-xs font-semibold text-black cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={hubPropBusy}
                    className="h-8 px-4 rounded-full bg-black text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {hubPropBusy ? 'Adding...' : 'Create Outlet'}
                  </button>
                </div>
              </form>
            )}

            <div className="divide-y divide-black/6 max-h-72 overflow-y-auto">
              {selectedOwnerAccount.restaurants.length === 0 ? (
                <div className="py-6 text-center text-xs text-[#3C3C43]/65">
                  No hotels or restaurants under this account yet. Click &ldquo;Add Hotel / Restaurant&rdquo; above.
                </div>
              ) : (
                selectedOwnerAccount.restaurants.map((r) => {
                  const fullRow = data?.restaurants.find((row) => row.id === r.id);
                  return (
                    <div key={r.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <div className="font-bold text-black flex items-center gap-2">
                          <span className="truncate">{r.name}</span>
                          {r.onboardingCompleted === false && (
                            <span className="px-2 py-0.5 rounded-full bg-[#FF9500]/15 text-[#FF9500] text-[10px] font-bold">
                              Locked
                            </span>
                          )}
                          {!r.isActive && (
                            <span className="px-2 py-0.5 rounded-full bg-[#FF3B30]/15 text-[#FF3B30] text-[10px] font-bold">
                              Inactive
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-[#3C3C43]/65">/{r.slug}</div>
                      </div>
                      {fullRow && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedOwnerId(null);
                            window.setTimeout(() => setDetailTarget(fullRow), 120);
                          }}
                          className="h-8 px-3 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black text-xs font-semibold cursor-pointer shrink-0"
                        >
                          Manage
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </IosSheet>

      <CredentialHandoffModal
        payload={handoffPayload}
        onClose={() => setHandoffPayload(null)}
      />

      {/* Property Details, Edit & Delete Sheet (single sheet avoids history race) */}
      <IosSheet
        open={Boolean(detailTarget || editTarget || deleteTarget)}
        onClose={() => {
          if (!deleteBusy) {
            setDetailTarget(null);
            setEditTarget(null);
            setDeleteTarget(null);
            setDeleteConfirmInput('');
          }
        }}
        ariaLabel={deleteTarget ? 'Delete property permanently' : editTarget ? 'Edit property' : 'Property details'}
        maxWidthClass="sm:max-w-lg"
      >
        {detailTarget && !editTarget && !deleteTarget && (
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-6 safe-bottom space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-lg font-bold text-black">{detailTarget.name}</h2>
                  {detailTarget.onboardingCompleted === false && (
                    <span className="px-2.5 py-0.5 rounded-full bg-[#FF9500]/15 text-[#FF9500] text-[10px] font-bold">
                      Locked · Setup Pending
                    </span>
                  )}
                </div>
                <p className="text-xs font-mono text-[#3C3C43]/70 mt-0.5">
                  /{detailTarget.slug} · {detailTarget.planName || 'Trial'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close property details"
                onClick={() => setDetailTarget(null)}
                className="w-8 h-8 rounded-full bg-[#F2F2F7] text-[#3C3C43] hover:text-black flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3 rounded-2xl bg-[#F2F2F7]">
                <div className="text-[11px] text-[#3C3C43]/70">Orders</div>
                <div className="font-mono text-base font-bold text-black tabular-nums">
                  {detailTarget.stats.totalOrders}
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-[#F2F2F7]">
                <div className="text-[11px] text-[#3C3C43]/70">Live Queue</div>
                <div className="font-mono text-base font-bold text-[#007AFF] tabular-nums">
                  {detailTarget.stats.activeOrders}
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-[#F2F2F7]">
                <div className="text-[11px] text-[#3C3C43]/70">Tables / Rooms</div>
                <div className="font-mono text-base font-bold text-black tabular-nums">
                  {detailTarget.stats.activeTables}T · {detailTarget.stats.activeRooms ?? 0}R
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-[#F2F2F7]">
                <div className="text-[11px] text-[#3C3C43]/70">Staff</div>
                <div className="font-mono text-base font-bold text-black tabular-nums">
                  {detailTarget.stats.staffCount}
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-[#F2F2F7]/70 divide-y divide-black/6 text-xs">
              <div className="px-4 py-2.5 flex justify-between gap-4">
                <span className="text-[#3C3C43]/70">Tracked Volume</span>
                <span className="font-mono font-bold text-black">
                  {formatLkr(detailTarget.stats.revenueLkr)}
                </span>
              </div>
              <div className="px-4 py-2.5 flex justify-between gap-4">
                <span className="text-[#3C3C43]/70">Contact Email</span>
                <span className="font-mono text-black">{detailTarget.contactEmail || '-'}</span>
              </div>
              <div className="px-4 py-2.5 flex justify-between gap-4">
                <span className="text-[#3C3C43]/70">Phone</span>
                <span className="font-mono text-black">{detailTarget.contactPhone || '-'}</span>
              </div>
              <div className="px-4 py-2.5 flex justify-between gap-4">
                <span className="text-[#3C3C43]/70">Address</span>
                <span className="text-right text-black">{detailTarget.address || '-'}</span>
              </div>
              <div className="px-4 py-2.5 flex justify-between gap-4">
                <span className="text-[#3C3C43]/70">Hours</span>
                <span className="text-black">{detailTarget.openingHours || '-'}</span>
              </div>
              <div className="px-4 py-2.5 flex justify-between gap-4">
                <span className="text-[#3C3C43]/70">Service Mode</span>
                <span className="font-semibold text-black">
                  {formatServiceModeLabel(normalizeServiceMode(detailTarget.provisionedServiceMode))}
                </span>
              </div>
              <div className="px-4 py-2.5 flex justify-between gap-4">
                <span className="text-[#3C3C43]/70">Trial / Plan</span>
                <span className="font-mono text-black">
                  {detailTarget.isFullAccess
                    ? 'Full Access (Trial Ended)'
                    : `${new Date(detailTarget.trialEndsAt).toLocaleDateString()} (${getTrialDaysRemaining(detailTarget.trialEndsAt)}d left)`}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 flex-wrap">
              {detailTarget.onboardingCompleted === false && (
                <button
                  type="button"
                  disabled={resendUnlockBusy}
                  onClick={() => void handleResendUnlockEmail(detailTarget)}
                  className="h-9 px-4 rounded-full bg-[#FF9500]/15 hover:bg-[#FF9500]/25 text-[#FF9500] text-xs font-semibold cursor-pointer ios-press disabled:opacity-50"
                >
                  {resendUnlockBusy ? 'Sending...' : 'Resend Unlock Email'}
                </button>
              )}
              {!isCoSuper && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleToggleFullAccess(detailTarget)}
                    className={`h-9 px-4 rounded-full text-xs font-semibold cursor-pointer ios-press ${
                      detailTarget.isFullAccess
                        ? 'bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black'
                        : 'bg-[#34C759]/15 hover:bg-[#34C759]/25 text-[#15803D]'
                    }`}
                  >
                    {detailTarget.isFullAccess ? 'Return to Trial' : 'End Trial · Grant Full Access'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const target = detailTarget;
                      setDetailTarget(null);
                      setDeleteTarget(target);
                      setDeleteConfirmInput('');
                    }}
                    className="h-9 px-4 rounded-full bg-[#FF3B30]/12 hover:bg-[#FF3B30]/20 text-[#FF3B30] text-xs font-semibold cursor-pointer ios-press"
                  >
                    Delete
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  const target = detailTarget;
                  setDetailTarget(null);
                  openEditProperty(target);
                }}
                className="h-9 px-4 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ios-press"
              >
                <Pencil className="w-3.5 h-3.5" />
                Edit Property
              </button>
            </div>
          </div>
        )}
        {deleteTarget && (
          <form onSubmit={handleDeleteProperty} className="p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#FF3B30]/12 text-[#FF3B30] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-bold text-black">
                  Delete {deleteTarget.name}?
                </h2>
                <p className="text-xs text-[#3C3C43]/75 mt-1 leading-relaxed">
                  This permanently deletes the property, all menus, tables/rooms, orders, and staff accounts. This cannot be undone.
                </p>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1.5">
                Type <span className="font-mono text-[#FF3B30]">{deleteTarget.slug}</span> to confirm:
              </label>
              <input
                type="text"
                required
                autoFocus
                value={deleteConfirmInput}
                onChange={(e) => setDeleteConfirmInput(e.target.value)}
                placeholder={deleteTarget.slug}
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/10 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#FF3B30]"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteConfirmInput('');
                }}
                className="h-9 px-4 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-black cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={deleteBusy || deleteConfirmInput.trim() !== deleteTarget.slug}
                className="h-9 px-5 rounded-full bg-[#FF3B30] hover:bg-[#D92D20] disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold cursor-pointer ios-press"
              >
                {deleteBusy ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </form>
        )}
        {editTarget && (
          <form onSubmit={handleSavePropertyEdit} className="p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-black">
                Edit {editTarget.name}
              </h2>
              <button
                type="button"
                aria-label="Close edit property"
                onClick={() => setEditTarget(null)}
                className="w-8 h-8 rounded-full bg-[#F2F2F7] text-[#3C3C43] hover:text-black flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Property Name
                </label>
                <input
                  type="text"
                  required
                  value={editForm.name}
                  onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Sinhala Name
                </label>
                <input
                  type="text"
                  value={editForm.nameSi}
                  onChange={(e) => setEditForm((f) => ({ ...f, nameSi: e.target.value }))}
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Contact Email
                </label>
                <input
                  type="email"
                  value={editForm.contactEmail}
                  onChange={(e) => setEditForm((f) => ({ ...f, contactEmail: e.target.value }))}
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Contact Phone
                </label>
                <input
                  type="text"
                  value={editForm.contactPhone}
                  onChange={(e) => setEditForm((f) => ({ ...f, contactPhone: e.target.value }))}
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Address
                </label>
                <input
                  type="text"
                  value={editForm.address}
                  onChange={(e) => setEditForm((f) => ({ ...f, address: e.target.value }))}
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Opening Hours
                </label>
                <OpeningHoursPicker
                  value={editForm.openingHours}
                  onChange={(nextHours) =>
                    setEditForm((f) => ({ ...f, openingHours: nextHours }))
                  }
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Plan Name
                </label>
                <input
                  type="text"
                  value={editForm.planName}
                  onChange={(e) => setEditForm((f) => ({ ...f, planName: e.target.value }))}
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1 flex items-center gap-1.5">
                  {isCoSuper && <Lock className="w-3.5 h-3.5 text-[#FF9500]" />}
                  Provisioned Service Mode
                </label>
                <CustomDropdown
                  disabled={isCoSuper}
                  ariaLabel="Provisioned service mode"
                  value={editForm.provisionedServiceMode}
                  onChange={(val) =>
                    setEditForm((f) => ({
                      ...f,
                      provisionedServiceMode: val as ServiceMode,
                    }))
                  }
                  options={[
                    { value: 'tables', label: 'Tables Only (Locked)' },
                    { value: 'rooms', label: 'Rooms Only (Locked)' },
                    { value: 'tables_rooms', label: 'Tables + Rooms (Owner Choice)' },
                  ]}
                />
                {isCoSuper && (
                  <p className="text-[11px] text-[#3C3C43]/65 mt-1">
                    Only the Primary Super Admin can change service mode locks or deactivate properties.
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="h-9 px-4 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-black cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={editBusy}
                className="h-9 px-5 rounded-full bg-black hover:bg-black/85 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer ios-press"
              >
                {editBusy ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        )}
      </IosSheet>

      {/* Action Confirmation Drawer */}
      <IosSheet
        open={Boolean(confirmAction)}
        onClose={() => {
          if (!confirmBusy) setConfirmAction(null);
        }}
        ariaLabel={confirmAction?.title ?? 'Confirm action'}
        maxWidthClass="sm:max-w-md"
      >
        {confirmAction && (
          <div className="p-6 space-y-5">
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                  confirmAction.tone === 'danger'
                    ? 'bg-[#FF3B30]/12 text-[#FF3B30]'
                    : confirmAction.tone === 'warning'
                      ? 'bg-[#FF9500]/15 text-[#FF9500]'
                      : 'bg-[#34C759]/15 text-[#15803D]'
                }`}
              >
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-bold text-black">{confirmAction.title}</h2>
                <p className="text-xs text-[#3C3C43]/75 mt-1 leading-relaxed">
                  {confirmAction.description}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmAction(null)}
                className="h-9 px-4 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-black cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={async () => {
                  setConfirmBusy(true);
                  try {
                    await confirmAction.onConfirm();
                    setConfirmAction(null);
                  } finally {
                    setConfirmBusy(false);
                  }
                }}
                className={`h-9 px-5 rounded-full text-white text-xs font-semibold cursor-pointer ios-press disabled:opacity-50 ${
                  confirmAction.tone === 'danger'
                    ? 'bg-[#FF3B30] hover:bg-[#D92D20]'
                    : confirmAction.tone === 'warning'
                      ? 'bg-[#FF9500] hover:bg-[#E08600]'
                      : 'bg-[#34C759] hover:bg-[#28B34C]'
                }`}
              >
                {confirmBusy ? 'Applying...' : confirmAction.confirmLabel}
              </button>
            </div>
          </div>
        )}
      </IosSheet>

      {/* Platform Mode (Demo -> Live Production) Confirmation Drawer */}
      <IosSheet
        open={demoSheetOpen}
        onClose={() => {
          if (!demoBusy) setDemoSheetOpen(false);
        }}
        ariaLabel="Platform Mode Settings"
        maxWidthClass="sm:max-w-md"
      >
        <div className="p-6 space-y-5">
          <div>
            <h2 className="text-base font-bold text-black">
              {data?.platformConfig?.demoMode === false
                ? 'Switch back to Demo Mode?'
                : 'End Demo Mode · Go Live Production'}
            </h2>
            <p className="text-xs text-[#3C3C43]/75 mt-1 leading-relaxed">
              {data?.platformConfig?.demoMode === false
                ? 'Re-enabling Demo Mode will restore the Quick Demo Accounts panel, auto-login shortcuts, and public QR simulator for testing.'
                : 'Ending Demo Mode hides Quick Demo Accounts on /login, removes auto-login buttons and the QR simulator on /, and stops /api/public/restaurants from exposing tenant QR codes.'}
            </p>
          </div>
          {data?.platformConfig?.demoMode !== false && (
            <div className="rounded-2xl bg-[#F2F2F7] overflow-hidden">
              <div className="flex items-center justify-between gap-2 p-3">
                <label className="flex items-start gap-2.5 text-xs text-[#3C3C43] cursor-pointer flex-1 min-w-0">
                  <input
                    type="checkbox"
                    checked={deactivateDemoData && selectedDeactivateIds.length > 0}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setDeactivateDemoData(checked);
                      if (checked && selectedDeactivateIds.length === 0) {
                        setSelectedDeactivateIds(['rest-ceylon-roast', 'rest-kandy-spice']);
                      }
                    }}
                    className="mt-0.5 rounded accent-[#007AFF] cursor-pointer"
                  />
                  <span>
                    Also deactivate sample/demo tenants (
                    <strong>{deactivateDemoData ? selectedDeactivateIds.length : 0}</strong>{' '}
                    selected) and <span className="font-mono">demo-*</span> logins.
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() => setDemoTenantsExpanded((v) => !v)}
                  aria-label="Choose which properties to deactivate"
                  className="w-7 h-7 rounded-full hover:bg-black/8 flex items-center justify-center text-[#3C3C43] shrink-0 cursor-pointer transition-transform"
                >
                  <ChevronDown
                    className={`w-4 h-4 transition-transform duration-200 ${
                      demoTenantsExpanded ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              </div>

              {demoTenantsExpanded && (
                <div className="border-t border-black/8 px-3 py-2.5 space-y-1.5 max-h-48 overflow-y-auto">
                  {(data?.restaurants ?? [])
                    .filter((r) => r.isActive)
                    .map((r) => {
                      const isDemoSeed =
                        r.id === 'rest-ceylon-roast' || r.id === 'rest-kandy-spice';
                      const checked =
                        deactivateDemoData && selectedDeactivateIds.includes(r.id);
                      return (
                        <label
                          key={r.id}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl hover:bg-black/5 cursor-pointer text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                const on = e.target.checked;
                                setSelectedDeactivateIds((prev) => {
                                  const next = on
                                    ? Array.from(new Set([...prev, r.id]))
                                    : prev.filter((id) => id !== r.id);
                                  setDeactivateDemoData(next.length > 0);
                                  return next;
                                });
                              }}
                              className="rounded accent-[#007AFF] cursor-pointer"
                            />
                            <span className="font-semibold text-black truncate">
                              {r.name}
                            </span>
                          </div>
                          {isDemoSeed ? (
                            <span className="px-2 py-0.5 rounded-full bg-[#FF9500]/15 text-[#B45309] text-[10px] font-bold shrink-0">
                              Demo
                            </span>
                          ) : (
                            <span className="text-[10px] text-[#3C3C43]/60 shrink-0">
                              {checked ? 'Deactivate' : 'Keep'}
                            </span>
                          )}
                        </label>
                      );
                    })}
                </div>
              )}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={demoBusy}
              onClick={() => setDemoSheetOpen(false)}
              className="w-full h-11 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-black cursor-pointer ios-press"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={demoBusy}
              onClick={() => void handleToggleDemoMode()}
              className={`w-full h-11 rounded-full text-white text-xs font-semibold cursor-pointer ios-press disabled:opacity-50 ${
                data?.platformConfig?.demoMode === false
                  ? 'bg-[#FF9500] hover:bg-[#E08600]'
                  : 'bg-[#34C759] hover:bg-[#28B34C]'
              }`}
            >
              {demoBusy
                ? 'Updating...'
                : data?.platformConfig?.demoMode === false
                  ? 'Enable Demo Mode'
                  : 'Confirm · Go Live'}
            </button>
          </div>
        </div>
      </IosSheet>

      {/* Shop Request Detail Drawer */}
      <IosSheet
        open={selectedShopRequest !== null}
        onClose={() => setSelectedShopRequest(null)}
        ariaLabel="Shop request details"
        maxWidthClass="sm:max-w-lg"
      >
        {selectedShopRequest && (() => {
          const r = selectedShopRequest;
          const dialPhone = r.phone.replace(/[^\d+]/g, '');
          return (
            <div className="p-5 sm:p-6 space-y-4 overflow-y-auto max-h-[82vh]">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] font-mono uppercase tracking-wider text-[#007AFF]">
                    Shop Request · {r.id}
                  </p>
                  <h3 className="text-lg font-bold text-black mt-0.5 break-words">{r.shopName}</h3>
                </div>
                <button
                  type="button"
                  aria-label="Close request details"
                  onClick={() => setSelectedShopRequest(null)}
                  className="w-8 h-8 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[#3C3C43] flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl bg-[#F2F2F7] p-3">
                  <div className="text-[10px] font-semibold uppercase text-[#3C3C43]/60">Owner Name</div>
                  <div className="font-semibold text-black mt-0.5">{r.ownerName}</div>
                </div>
                <div className="rounded-xl bg-[#F2F2F7] p-3">
                  <div className="text-[10px] font-semibold uppercase text-[#3C3C43]/60">Status</div>
                  <div className="font-semibold text-black capitalize mt-0.5">{r.status}</div>
                </div>
                <div className="rounded-xl bg-[#F2F2F7] p-3">
                  <div className="text-[10px] font-semibold uppercase text-[#3C3C43]/60">Phone / WhatsApp</div>
                  <a href={`tel:${dialPhone}`} className="font-mono font-semibold text-[#007AFF] hover:underline block mt-0.5">
                    {r.phone}
                  </a>
                </div>
                <div className="rounded-xl bg-[#F2F2F7] p-3">
                  <div className="text-[10px] font-semibold uppercase text-[#3C3C43]/60">Email</div>
                  <a href={`mailto:${r.ownerEmail}`} className="font-mono font-semibold text-[#007AFF] hover:underline block mt-0.5 break-all">
                    {r.ownerEmail}
                  </a>
                </div>
                <div className="rounded-xl bg-[#F2F2F7] p-3">
                  <div className="text-[10px] font-semibold uppercase text-[#3C3C43]/60">Service Setup</div>
                  <div className="font-semibold text-black mt-0.5">
                    {r.serviceMode === 'tables_rooms'
                      ? 'Tables + Rooms'
                      : r.serviceMode === 'rooms'
                        ? 'Hotel Rooms'
                        : 'Dining Tables'}
                  </div>
                </div>
                <div className="rounded-xl bg-[#F2F2F7] p-3">
                  <div className="text-[10px] font-semibold uppercase text-[#3C3C43]/60">Approx. Scale</div>
                  <div className="font-semibold text-black mt-0.5">{r.tableCount || 'Not specified'}</div>
                </div>
              </div>

              {r.address && (
                <div className="rounded-xl bg-[#F2F2F7] p-3 text-xs">
                  <div className="text-[10px] font-semibold uppercase text-[#3C3C43]/60">Address</div>
                  <div className="text-black mt-0.5">{r.address}</div>
                </div>
              )}

              {r.notes && (
                <div className="rounded-xl bg-[#F2F2F7] p-3 text-xs">
                  <div className="text-[10px] font-semibold uppercase text-[#3C3C43]/60">Notes</div>
                  <div className="text-black mt-1 whitespace-pre-wrap leading-relaxed">{r.notes}</div>
                </div>
              )}

              <p className="text-[11px] font-mono text-[#3C3C43]/60">
                Submitted: {new Date(r.createdAt).toLocaleString()}
              </p>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-black/8">
                <a
                  href={`tel:${dialPhone}`}
                  className="h-10 px-4 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-black inline-flex items-center"
                >
                  Call Owner
                </a>
                {r.status !== 'converted' && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedShopRequest(null);
                      handleCreateShopFromRequest(r);
                    }}
                    className="flex-1 h-10 px-4 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-xs font-semibold text-white cursor-pointer"
                  >
                    Create Shop (Pre-filled)
                  </button>
                )}
                {r.status === 'pending' && (
                  <button
                    type="button"
                    onClick={() => {
                      void handleUpdateShopRequestStatus(r, 'denied');
                      setSelectedShopRequest(null);
                    }}
                    className="h-10 px-4 rounded-full bg-[#FF3B30]/12 hover:bg-[#FF3B30]/20 text-xs font-semibold text-[#B82018] cursor-pointer"
                  >
                    Deny
                  </button>
                )}
                {r.status === 'denied' && (
                  <button
                    type="button"
                    onClick={() => {
                      void handleUpdateShopRequestStatus(r, 'pending');
                      setSelectedShopRequest(null);
                    }}
                    className="h-10 px-4 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-black cursor-pointer"
                  >
                    Reopen
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleDeleteShopRequest(r)}
                  className="h-10 px-3.5 rounded-full bg-[#FF3B30]/12 hover:bg-[#FF3B30]/20 text-xs font-semibold text-[#B82018] cursor-pointer"
                >
                  Delete
                </button>
              </div>
            </div>
          );
        })()}
      </IosSheet>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Super Admin navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/90 dark:bg-[#1C1C1E]/90 backdrop-blur-xl border-t border-black/8 dark:border-white/10 px-2 py-1.5 flex items-center justify-around ios-chrome"
      >
        {[
          { id: 'tenants' as const, label: 'Properties', icon: Store },
          {
            id: 'requests' as const,
            label: 'Requests',
            icon: Bell,
            badge: (data?.shopRequests ?? []).filter((r) => r.status === 'pending').length,
          },
          { id: 'analytics' as const, label: 'Analytics', icon: BarChart3 },
          ...(!isCoSuper
            ? [{ id: 'admins' as const, label: 'Admins', icon: Users }]
            : []),
          { id: 'backups' as const, label: 'Backups', icon: DatabaseBackup },
          { id: 'logs' as const, label: 'Logs', icon: AlertTriangle },
          ...(!isCoSuper
            ? [{ id: 'legal' as const, label: 'Legal', icon: ShieldCheck }]
            : []),
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          const badge = 'badge' in item ? (item.badge ?? 0) : 0;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 px-2.5 py-1.5 rounded-xl text-[10px] font-semibold transition-colors cursor-pointer ${
                active
                  ? 'text-[#007AFF]'
                  : 'text-[#3C3C43]/70 dark:text-[#EBEBF5]/60'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
              {badge > 0 && (
                <span className="absolute top-0.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-[#FF3B30] text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <IosSheet
        open={Boolean(selectedPrivacyRequest)}
        onClose={() => setSelectedPrivacyRequest(null)}
        ariaLabel="Privacy or Grievance Request Details"
        maxWidthClass="sm:max-w-lg"
      >
        {selectedPrivacyRequest && (
          <div className="px-6 pt-3 pb-6 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-black truncate">
                {selectedPrivacyRequest.requesterName} · Request Details
              </h3>
              <button
                type="button"
                onClick={() => setSelectedPrivacyRequest(null)}
                className="w-8 h-8 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] flex items-center justify-center text-black cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-0.5 rounded-full bg-[#007AFF]/12 text-[#007AFF] text-[11px] font-bold uppercase">
                {selectedPrivacyRequest.type}
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                  selectedPrivacyRequest.status === 'completed'
                    ? 'bg-[#34C759]/15 text-[#15803D]'
                    : 'bg-[#FF9500]/15 text-[#FF9500]'
                }`}
              >
                {selectedPrivacyRequest.status === 'completed' ? 'Resolved' : 'Pending'}
              </span>
              {selectedPrivacyRequest.createdAt && (
                <span className="text-[11px] text-[#3C3C43]/65 ml-auto">
                  {new Date(selectedPrivacyRequest.createdAt).toLocaleString()}
                </span>
              )}
            </div>

            <div className="rounded-2xl bg-[#F2F2F7]/80 border border-black/6 p-3.5 space-y-1 text-xs">
              <div className="font-semibold text-black">
                {selectedPrivacyRequest.requesterName}
              </div>
              <div className="font-mono text-[#3C3C43]/75">
                {selectedPrivacyRequest.requesterEmail}
              </div>
            </div>

            <div className="rounded-2xl bg-[#F2F2F7]/60 border border-black/6 p-4 max-h-[45vh] overflow-y-auto">
              <p className="text-xs leading-relaxed text-[#3C3C43] whitespace-pre-wrap break-words">
                {selectedPrivacyRequest.details}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setSelectedPrivacyRequest(null)}
                className="h-10 rounded-full bg-[#767680]/12 hover:bg-[#767680]/20 text-black text-xs font-semibold cursor-pointer ios-press"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const current = selectedPrivacyRequest;
                  setSelectedPrivacyRequest({
                    ...current,
                    status: current.status === 'open' ? 'completed' : 'open',
                  });
                  void handleTogglePrivacyRequest(current);
                }}
                className={`h-10 rounded-full text-xs font-semibold cursor-pointer ios-press ${
                  selectedPrivacyRequest.status === 'open'
                    ? 'bg-[#34C759] hover:bg-[#2EB350] text-white'
                    : 'bg-[#007AFF] hover:bg-[#0066D6] text-white'
                }`}
              >
                {selectedPrivacyRequest.status === 'open' ? 'Mark Resolved' : 'Reopen Request'}
              </button>
            </div>
          </div>
        )}
      </IosSheet>

      <AnimatePresence>
        {passkeyWarningSeconds !== null && !passkeyRequired && !accountBlockedReason && (
          <motion.div
            initial={{ opacity: 0, y: -12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.96 }}
            transition={{ duration: 0.2 }}
            className="fixed top-4 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 rounded-full bg-white/95 backdrop-blur-md border border-black/10 shadow-lg px-4 py-2 text-xs"
          >
            <Lock className="w-3.5 h-3.5 text-[#FF9500] shrink-0" />
            <span className="font-medium text-black whitespace-nowrap">
              Security check in 0:{String(passkeyWarningSeconds).padStart(2, '0')}
            </span>
            <button
              type="button"
              onClick={() => {
                setPasskeyLockReason('manual');
                setPasskeyRequired(true);
              }}
              className="px-3 py-1 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white font-semibold transition-colors cursor-pointer whitespace-nowrap ios-press"
            >
              Verify Now
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <IosSheet
        open={Boolean(passkeyRequired && !accountBlockedReason)}
        onClose={() => {
          if (
            passkeyLockReason === 'manual' &&
            session.saPasskeyVerifiedAt &&
            Date.now() - session.saPasskeyVerifiedAt < SA_PASSKEY_TTL_MS
          ) {
            setPasskeyRequired(false);
            setPasskeyError(null);
          }
        }}
        ariaLabel="Super Admin Passkey Verification"
        maxWidthClass="sm:max-w-sm"
      >
        <form onSubmit={handleVerifyPasskey} className="px-6 pt-3 pb-6 sm:p-6 space-y-4">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-[#007AFF]/12 text-[#007AFF] flex items-center justify-center">
            <Lock className="w-6 h-6" />
          </div>
          <div className="text-center space-y-1">
            <h2 className="text-lg font-bold tracking-tight text-black">
              Super Admin Passkey
            </h2>
            <p className="text-xs text-[#3C3C43]/75 leading-relaxed">
              Re-verify your passkey every 15 minutes to keep Super Admin active.
            </p>
          </div>

          {passkeyBlocked ? (
            <div className="rounded-2xl bg-[#FF3B30]/10 border border-[#FF3B30]/20 px-3.5 py-2.5 text-center space-y-2">
              <div className="text-xs font-semibold text-[#FF3B30]">Access Blocked</div>
              <div className="text-[11px] text-[#3C3C43]/75">
                Check the developer alert email (`techwin383@gmail.com`) to unlock.
              </div>
              <button
                type="button"
                disabled={
                  saResendBusy ||
                  Boolean(saResendCooldownUntil && saResendCooldownUntil > Date.now())
                }
                onClick={() => void handleResendSaUnlock()}
                className="h-8 px-3.5 rounded-full bg-white border border-black/10 hover:bg-[#F2F2F7] text-[11px] font-semibold text-black cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {saResendBusy
                  ? 'Sending...'
                  : saResendCooldownUntil && saResendCooldownUntil > Date.now()
                    ? `Resend in ${Math.ceil((saResendCooldownUntil - Date.now()) / 1000)}s`
                    : 'Resend Unlock Email'}
              </button>
              {saResendNotice && (
                <div className="text-[11px] font-medium text-[#3C3C43]">{saResendNotice}</div>
              )}
            </div>
          ) : passkeyLockedUntil && passkeyLockedUntil > Date.now() ? (
            (() => {
              const secs = Math.max(1, Math.ceil((passkeyLockedUntil - Date.now()) / 1000));
              const mm = Math.floor(secs / 60);
              const ss = String(secs % 60).padStart(2, '0');
              return (
                <div className="rounded-2xl bg-[#FF9500]/12 border border-[#FF9500]/25 px-3.5 py-2.5 text-center space-y-0.5">
                  <div className="text-xs font-semibold text-[#C96A00] tabular-nums">
                    Temporarily Locked · {mm}:{ss}
                  </div>
                  <div className="text-[11px] text-[#3C3C43]/75">
                    Too many incorrect attempts. Try again shortly.
                  </div>
                </div>
              );
            })()
          ) : passkeyError ? (
            <div className="rounded-2xl bg-[#FF3B30]/10 border border-[#FF3B30]/20 px-3.5 py-2 text-center text-xs text-[#FF3B30] font-medium">
              {passkeyError}
            </div>
          ) : null}

          {!passkeyBlocked && !(passkeyLockedUntil && passkeyLockedUntil > Date.now()) && hasWebauthnPasskey && (
            <div className="space-y-2.5">
              <WebAuthnPasskeyPrompt
                token={session.token}
                onVerified={(updated) => {
                  setPasskeyInput('');
                  setPasskeyError(null);
                  setShowRecovery15m(false);
                  setPasskeyLockedUntil(null);
                  setPasskeyBlocked(false);
                  setPasskeyRequired(false);
                  onUpdateSession?.(updated);
                }}
                onError={(msg) => setPasskeyError(msg)}
              />
              {!showRecovery15m && (
                <button
                  type="button"
                  onClick={() => setShowRecovery15m(true)}
                  className="w-full text-center text-[11px] font-medium text-[#3C3C43]/65 hover:text-black cursor-pointer"
                >
                  Use recovery passkey instead
                </button>
              )}
            </div>
          )}

          {(!hasWebauthnPasskey || showRecovery15m) && (
            <PasswordInput
              required
              autoFocus
              disabled={passkeyBlocked || Boolean(passkeyLockedUntil && passkeyLockedUntil > Date.now())}
              value={passkeyInput}
              onChange={(e) => setPasskeyInput(e.target.value)}
              placeholder={hasWebauthnPasskey ? 'Enter recovery passkey' : 'Enter Super Admin passkey'}
              className="w-full h-11 px-3.5 rounded-xl border border-black/15 bg-white text-sm text-black focus:outline-none focus:ring-2 focus:ring-[#007AFF] disabled:opacity-60"
            />
          )}
          <div className={hasWebauthnPasskey && !showRecovery15m ? 'pt-1' : 'grid grid-cols-2 gap-2.5 pt-1'}>
            <button
              type="button"
              onClick={
                passkeyLockReason === 'manual' &&
                session.saPasskeyVerifiedAt &&
                Date.now() - session.saPasskeyVerifiedAt < SA_PASSKEY_TTL_MS
                  ? () => {
                      setPasskeyRequired(false);
                      setPasskeyError(null);
                    }
                  : onLogout
              }
              className="w-full h-11 rounded-full bg-[#767680]/12 hover:bg-[#767680]/20 text-black text-sm font-semibold transition-colors cursor-pointer ios-press"
            >
              {passkeyLockReason === 'manual' &&
              session.saPasskeyVerifiedAt &&
              Date.now() - session.saPasskeyVerifiedAt < SA_PASSKEY_TTL_MS
                ? 'Later'
                : 'Sign Out'}
            </button>
            {(!hasWebauthnPasskey || showRecovery15m) && (
              <button
                type="submit"
                disabled={
                  passkeyBusy ||
                  passkeyBlocked ||
                  Boolean(passkeyLockedUntil && passkeyLockedUntil > Date.now())
                }
                className="h-11 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 ios-press"
              >
                {passkeyBlocked
                  ? 'Blocked'
                  : passkeyLockedUntil && passkeyLockedUntil > Date.now()
                    ? `Wait ${Math.max(1, Math.ceil((passkeyLockedUntil - Date.now()) / 60000))}m`
                    : passkeyBusy
                      ? 'Verifying...'
                      : 'Verify'}
              </button>
            )}
          </div>
        </form>
      </IosSheet>

      <IosSheet
        open={Boolean(stepUpAction && !passkeyRequired && !accountBlockedReason)}
        onClose={() => {
          if (!stepUpBusy) {
            setStepUpAction(null);
            setStepUpPasskey('');
            setStepUpError(null);
          }
        }}
        ariaLabel="Confirm Sensitive Action"
        maxWidthClass="sm:max-w-sm"
      >
        {stepUpAction && (
          <form onSubmit={handleStepUpSubmit} className="px-6 pt-3 pb-6 sm:p-6 space-y-4">
            <div
              className={`mx-auto w-12 h-12 rounded-2xl flex items-center justify-center ${
                stepUpAction.tone === 'danger'
                  ? 'bg-[#FF3B30]/12 text-[#FF3B30]'
                  : 'bg-[#007AFF]/12 text-[#007AFF]'
              }`}
            >
              <Lock className="w-6 h-6" />
            </div>
            <div className="text-center space-y-1">
              <h2 className="text-lg font-bold tracking-tight text-black">
                {stepUpAction.title}
              </h2>
              <p className="text-xs text-[#3C3C43]/75 leading-relaxed">
                {stepUpAction.description}
              </p>
            </div>

            {passkeyBlocked ? (
              <div className="rounded-2xl bg-[#FF3B30]/10 border border-[#FF3B30]/20 px-3.5 py-2.5 text-center space-y-0.5">
                <div className="text-xs font-semibold text-[#FF3B30]">Access Blocked</div>
                <div className="text-[11px] text-[#3C3C43]/75">
                  Check the developer alert email to unlock.
                </div>
              </div>
            ) : passkeyLockedUntil && passkeyLockedUntil > Date.now() ? (
              (() => {
                const secs = Math.max(1, Math.ceil((passkeyLockedUntil - Date.now()) / 1000));
                const mm = Math.floor(secs / 60);
                const ss = String(secs % 60).padStart(2, '0');
                return (
                  <div className="rounded-2xl bg-[#FF9500]/12 border border-[#FF9500]/25 px-3.5 py-2.5 text-center space-y-0.5">
                    <div className="text-xs font-semibold text-[#C96A00] tabular-nums">
                      Temporarily Locked · {mm}:{ss}
                    </div>
                    <div className="text-[11px] text-[#3C3C43]/75">
                      Too many incorrect attempts. Try again shortly.
                    </div>
                  </div>
                );
              })()
            ) : stepUpError ? (
              <div className="rounded-2xl bg-[#FF3B30]/10 border border-[#FF3B30]/20 px-3.5 py-2 text-center text-xs text-[#FF3B30] font-medium">
                {stepUpError}
              </div>
            ) : null}

            {!passkeyBlocked && !(passkeyLockedUntil && passkeyLockedUntil > Date.now()) && hasWebauthnPasskey && (
              <div className="space-y-2.5">
                <WebAuthnPasskeyPrompt
                  token={session.token}
                  label={stepUpBusy ? 'Confirming...' : `Passkey · ${stepUpAction.actionLabel}`}
                  onVerified={(updated) => {
                    onUpdateSession?.(updated);
                    void runStepUpExecute('__WEBAUTHN_VERIFIED__');
                  }}
                  onError={(msg) => setStepUpError(msg)}
                />
                {!showRecoveryStepUp && (
                  <button
                    type="button"
                    onClick={() => setShowRecoveryStepUp(true)}
                    className="w-full text-center text-[11px] font-medium text-[#3C3C43]/65 hover:text-black cursor-pointer"
                  >
                    Use recovery passkey instead
                  </button>
                )}
              </div>
            )}

            {(!hasWebauthnPasskey || showRecoveryStepUp) && (
              <PasswordInput
                required
                autoFocus
                disabled={passkeyBlocked || Boolean(passkeyLockedUntil && passkeyLockedUntil > Date.now())}
                value={stepUpPasskey}
                onChange={(e) => setStepUpPasskey(e.target.value)}
                placeholder={hasWebauthnPasskey ? 'Enter recovery passkey' : 'Enter Super Admin passkey'}
                className="w-full h-11 px-3.5 rounded-xl border border-black/15 bg-white text-sm text-black focus:outline-none focus:ring-2 focus:ring-[#007AFF] disabled:opacity-60"
              />
            )}
            <div className={hasWebauthnPasskey && !showRecoveryStepUp ? 'pt-1' : 'grid grid-cols-2 gap-2.5 pt-1'}>
              <button
                type="button"
                disabled={stepUpBusy}
                onClick={() => {
                  setStepUpAction(null);
                  setStepUpPasskey('');
                  setStepUpError(null);
                  setShowRecoveryStepUp(false);
                }}
                className="w-full h-11 rounded-full bg-[#767680]/12 hover:bg-[#767680]/20 text-black text-sm font-semibold transition-colors cursor-pointer ios-press"
              >
                Cancel
              </button>
              {(!hasWebauthnPasskey || showRecoveryStepUp) && (
                <button
                  type="submit"
                  disabled={
                    stepUpBusy ||
                    passkeyBlocked ||
                    Boolean(passkeyLockedUntil && passkeyLockedUntil > Date.now())
                  }
                  className={`h-11 rounded-full text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 ios-press ${
                    stepUpAction.tone === 'danger'
                      ? 'bg-[#FF3B30] hover:bg-[#E0352B]'
                      : 'bg-[#007AFF] hover:bg-[#0066D6]'
                  }`}
                >
                  {passkeyBlocked
                    ? 'Blocked'
                    : passkeyLockedUntil && passkeyLockedUntil > Date.now()
                      ? `Wait ${Math.max(1, Math.ceil((passkeyLockedUntil - Date.now()) / 60000))}m`
                      : stepUpBusy
                        ? 'Verifying...'
                        : stepUpAction.actionLabel}
                </button>
              )}
            </div>
          </form>
        )}
      </IosSheet>

      <AnimatePresence>
        {accountBlockedReason && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.35, ease: 'easeOut' }}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <AnimatePresence mode="wait">
              {accountRestored ? (
                <motion.div
                  key="restored"
                  initial={{ opacity: 0, scale: 0.84 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.92 }}
                  transition={{ type: 'spring', stiffness: 165, damping: 15, mass: 1.15 }}
                  className="max-w-sm w-full rounded-[26px] bg-[#34C759] text-white p-8 shadow-2xl text-center space-y-3"
                >
                  <motion.div
                    initial={{ scale: 0.5, rotate: -15 }}
                    animate={{ scale: 1, rotate: 0 }}
                    transition={{ type: 'spring', stiffness: 180, damping: 14, delay: 0.1 }}
                    className="mx-auto w-14 h-14 rounded-full bg-white/20 flex items-center justify-center"
                  >
                    <CheckCircle2 className="w-8 h-8 text-white" />
                  </motion.div>
                  <h2 className="text-lg font-bold tracking-tight">Restored</h2>
                </motion.div>
              ) : (
                <motion.div
                  key="unavailable"
                  initial={{ opacity: 0, scale: 0.92, y: 10 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.9, y: -6 }}
                  transition={{ type: 'spring', stiffness: 185, damping: 18, mass: 1.05 }}
                  className="max-w-sm w-full rounded-[26px] bg-white dark:bg-[#1C1C1E] border border-black/10 dark:border-white/10 p-6 shadow-2xl text-center space-y-5"
                >
                  <div className="mx-auto w-12 h-12 rounded-2xl bg-[#FF3B30]/12 text-[#FF3B30] flex items-center justify-center">
                    <ShieldAlert className="w-6 h-6" />
                  </div>
                  <div className="space-y-1.5">
                    <h2 className="text-lg font-bold tracking-tight text-black dark:text-white">
                      Account Unavailable
                    </h2>
                    <p className="text-xs text-[#3C3C43]/75 dark:text-[#EBEBF5]/65">
                      {accountBlockedReason}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-[#F2F2F7] dark:bg-white/6 border border-black/6 dark:border-white/8 px-4 py-3">
                    <p className="text-xs leading-relaxed text-[#3C3C43]/85 dark:text-[#EBEBF5]/75">
                      Please contact the Primary Super Admin for more information.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onLogout}
                    className="w-full h-11 rounded-full bg-black hover:bg-black/85 dark:bg-white dark:hover:bg-white/90 text-white dark:text-black text-sm font-semibold transition-colors cursor-pointer ios-press"
                  >
                    Understood
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
