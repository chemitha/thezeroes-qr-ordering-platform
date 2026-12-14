import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeftRight,
  BedDouble,
  Bell,
  Building2,
  Check,
  ChefHat,
  ChevronDown,
  ExternalLink,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Play,
  Receipt,
  Share2,
  ShieldCheck,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { formatStaffScopeLabel } from '../../shared/orderLogic';
import type {
  AuthSession,
  ServiceLocationType,
  ThemePreference,
} from '../../shared/types';
import { apiRequest } from '../../utils/api';
import { IosSheet } from '../IosSheet';
import { PasswordInput } from './PasswordInput';

interface StaffProfileProps {
  mode: 'staff';
  session: AuthSession;
  currentPath: string;
  onNavigate: (path: string) => void;
  onLogout: () => void;
  theme?: ThemePreference;
  managedRestaurants?: Array<{ id: string; name: string; slug: string }>;
  onSwitchSession?: (next: AuthSession) => void;
  avatarVariant?: 'default' | 'darkSurface';
}

interface GuestProfileProps {
  mode: 'guest';
  locationType: ServiceLocationType;
  locationLabel: string;
  zoneLabel: string;
  tableNumber: string;
  verified: boolean;
  hasActiveSession: boolean;
  pendingPin: boolean;
  pinCode?: string | null;
  isSandbox?: boolean;
  onGetPin?: () => void;
  onOpenShareCode?: () => void;
  onOpenWaiterBill?: () => void;
  onNavigatePrivacy: () => void;
  theme?: ThemePreference;
}

type UniversalProfileMenuProps = StaffProfileProps | GuestProfileProps;

function getInitials(name?: string): string {
  const clean = (name ?? '').trim();
  if (!clean) return 'U';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getWorkspacePathForRole(role: AuthSession['user']['role']): string {
  switch (role) {
    case 'super_admin':
      return '/superadmin';
    case 'restaurant_owner':
      return '/admin';
    case 'kitchen':
      return '/kitchen';
    case 'waiter':
      return '/waiter';
  }
}

function getRoleBadgeInfo(session: AuthSession): {
  label: string;
  ringClass: string;
  badgeClass: string;
} {
  const u = session.user;
  if (u.role === 'super_admin') {
    return u.isCoSuperAdmin
      ? {
          label: 'Co-Super Admin',
          ringClass: 'ring-[#FF9500]',
          badgeClass: 'bg-[#FF9500]/15 text-[#B45309]',
        }
      : {
          label: 'Super Admin',
          ringClass: 'ring-[#007AFF]',
          badgeClass: 'bg-[#007AFF]/15 text-[#007AFF]',
        };
  }
  if (u.role === 'restaurant_owner') {
    return {
      label: 'Property Owner',
      ringClass: 'ring-[#007AFF]',
      badgeClass: 'bg-[#007AFF]/15 text-[#007AFF]',
    };
  }
  const scope = formatStaffScopeLabel(u.serviceScope ?? 'both');
  if (u.role === 'kitchen') {
    return {
      label: `Kitchen · ${scope}`,
      ringClass: 'ring-[#FF9500]',
      badgeClass: 'bg-[#FF9500]/15 text-[#C2410C]',
    };
  }
  return {
    label: `Waiter · ${scope}`,
    ringClass: 'ring-[#34C759]',
    badgeClass: 'bg-[#34C759]/15 text-[#15803D]',
  };
}

export function UniversalProfileMenu(props: UniversalProfileMenuProps) {
  const [open, setOpen] = useState(false);
  const [propertyMenuOpen, setPropertyMenuOpen] = useState(false);
  const [switchingPropertyId, setSwitchingPropertyId] = useState<string | null>(null);
  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [currPw, setCurrPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const isDark = props.theme === 'dark';

  // Close on outside click, Escape, or page scroll
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onScroll = () => setOpen(false);

    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('scroll', onScroll, { capture: true });
    };
  }, [open]);

  if (props.mode === 'guest') {
    const {
      locationType,
      locationLabel,
      zoneLabel,
      tableNumber,
      verified,
      hasActiveSession,
      pendingPin,
      pinCode,
      isSandbox,
      onGetPin,
      onOpenShareCode,
      onOpenWaiterBill,
      onNavigatePrivacy,
    } = props;

    const statusLabel = verified
      ? 'Unlocked & Ready'
      : pendingPin
        ? 'PIN Pending'
        : hasActiveSession
          ? 'Enter Table Code'
          : 'Not Unlocked';

    const statusBadgeClass = verified
      ? 'bg-[#34C759]/15 text-[#15803D]'
      : pendingPin
        ? 'bg-[#FF9500]/15 text-[#C2410C]'
        : 'bg-[#767680]/15 text-[#3C3C43]';

    return (
      <div className="relative" ref={containerRef}>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-haspopup="menu"
          aria-label={`Table status ${tableNumber}`}
          className="h-9 px-2.5 sm:px-3 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-md text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ios-press"
        >
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              verified ? 'bg-[#34C759]' : 'bg-[#FF9500]'
            }`}
          />
          <span className="font-mono font-bold tracking-tight">{tableNumber}</span>
          <ChevronDown className="w-3.5 h-3.5 opacity-80" />
        </button>

        {open && (
          <div
            role="menu"
            className={`absolute right-0 top-11 w-72 rounded-[22px] border shadow-2xl p-3.5 z-50 space-y-3 ${
              isDark
                ? 'bg-[#1C1C1E] border-white/15 text-white'
                : 'bg-white border-black/10 text-black'
            }`}
          >
            {/* Table / Room Status Header */}
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                    verified
                      ? 'bg-[#34C759]/15 text-[#15803D]'
                      : 'bg-[#007AFF]/12 text-[#007AFF]'
                  }`}
                >
                  {locationType === 'room' ? (
                    <BedDouble className="w-4 h-4" />
                  ) : (
                    <UtensilsCrossed className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold truncate">
                    {locationLabel}
                    {isSandbox ? ' · Sandbox' : ''}
                  </div>
                  <div className="text-[11px] opacity-65 truncate">{zoneLabel}</div>
                </div>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${statusBadgeClass}`}
              >
                {statusLabel}
              </span>
            </div>

            {/* 4-Digit Share Code or Get PIN */}
            {verified && pinCode ? (
              <div
                className={`p-3 rounded-2xl border space-y-2 ${
                  isDark
                    ? 'bg-white/5 border-white/10'
                    : 'bg-[#F2F2F7] border-black/6'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] opacity-70 font-semibold">
                  <span>Table Code</span>
                  <span className="font-mono font-extrabold text-sm tracking-[0.2em] opacity-100">
                    {pinCode}
                  </span>
                </div>
                {onOpenShareCode && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onOpenShareCode();
                    }}
                    className="w-full h-8 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    Share with Tablemates
                  </button>
                )}
              </div>
            ) : (
              onGetPin && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onGetPin();
                  }}
                  className="w-full h-9 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  {pendingPin ? 'View Pending PIN' : 'Get 4-Digit Table PIN'}
                </button>
              )
            )}

            {/* Quick Guest Shortcut */}
            {onOpenWaiterBill && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenWaiterBill();
                }}
                className={`w-full h-9 px-3 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer transition-colors ${
                  isDark
                    ? 'bg-white/8 hover:bg-white/14 text-white'
                    : 'bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black'
                }`}
              >
                <Receipt className="w-3.5 h-3.5 text-[#007AFF]" />
                <span>Call Waiter / Request Bill</span>
              </button>
            )}

            {/* Minimal Footer */}
            <div className="pt-2 border-t border-black/8 flex items-center justify-between text-[11px] opacity-70">
              <span>Guest Session</span>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onNavigatePrivacy();
                }}
                className="underline hover:opacity-100 cursor-pointer"
              >
                Privacy Notice
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Staff Mode
  const {
    session,
    currentPath,
    onNavigate,
    onLogout,
    managedRestaurants = [],
    onSwitchSession,
    avatarVariant = 'default',
  } = props;

  const badge = getRoleBadgeInfo(session);
  const workspacePath = getWorkspacePathForRole(session.user.role);
  const isOwner = session.user.role === 'restaurant_owner';
  const initials = getInitials(session.user.name);
  const propertyLogoUrl = session.restaurant?.logoUrl;

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (newPw.length < 6) {
      setPwMsg({ ok: false, text: 'New password must be at least 6 characters.' });
      return;
    }
    if (newPw !== confirmPw) {
      setPwMsg({ ok: false, text: 'Passwords do not match.' });
      return;
    }
    setPwBusy(true);
    setPwMsg(null);
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        token: session.token,
        body: { currentPassword: currPw, newPassword: newPw },
      });
      setPwMsg({ ok: true, text: 'Password updated successfully.' });
      setCurrPw('');
      setNewPw('');
      setConfirmPw('');
      setTimeout(() => {
        setPwModalOpen(false);
        setPwMsg(null);
      }, 1100);
    } catch (err) {
      setPwMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Could not update password.',
      });
    } finally {
      setPwBusy(false);
    }
  };

  const handleSwitchProperty = async (nextId: string) => {
    if (!onSwitchSession || nextId === session.restaurant?.id) return;
    setSwitchingPropertyId(nextId);
    try {
      const nextSess = await apiRequest<AuthSession>('/api/auth/switch-property', {
        method: 'POST',
        token: session.token,
        body: { restaurantId: nextId },
      });
      onSwitchSession(nextSess);
      setPropertyMenuOpen(false);
      setOpen(false);
    } catch {
      // ignore
    } finally {
      setSwitchingPropertyId(null);
    }
  };

  return (
    <>
      <div className="relative" ref={containerRef}>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-haspopup="menu"
          aria-label={`Account menu for ${session.user.name}`}
          className={`h-9 pl-1 pr-2.5 rounded-full inline-flex items-center gap-2 transition-colors cursor-pointer ios-press border ${
            avatarVariant === 'darkSurface' || isDark
              ? 'bg-white/10 hover:bg-white/18 border-white/15 text-white'
              : 'bg-white hover:bg-[#F2F2F7] border-black/10 text-black'
          }`}
        >
          {propertyLogoUrl ? (
            <img
              src={propertyLogoUrl}
              alt={session.user.name}
              className={`w-7 h-7 rounded-full object-cover ring-2 ${badge.ringClass}`}
            />
          ) : (
            <span
              className={`w-7 h-7 rounded-full bg-[#007AFF] text-white text-[11px] font-bold flex items-center justify-center ring-2 ${badge.ringClass}`}
            >
              {initials}
            </span>
          )}
          <span className="hidden sm:inline text-xs font-semibold max-w-[110px] truncate">
            {session.user.name.split(' ')[0]}
          </span>
          <ChevronDown className="w-3.5 h-3.5 opacity-65" />
        </button>

        {open && (
          <div
            role="menu"
            className={`absolute right-0 top-11 w-80 rounded-[24px] border shadow-2xl p-4 z-50 space-y-3.5 ${
              isDark
                ? 'bg-[#1C1C1E] border-white/15 text-white'
                : 'bg-white border-black/10 text-black'
            }`}
          >
            {/* Identity & Role Header */}
            <div className="flex items-center gap-3">
              {propertyLogoUrl ? (
                <img
                  src={propertyLogoUrl}
                  alt={session.user.name}
                  className={`w-11 h-11 rounded-full object-cover ring-2 ${badge.ringClass} shrink-0`}
                />
              ) : (
                <div
                  className={`w-11 h-11 rounded-full bg-[#007AFF] text-white text-sm font-bold flex items-center justify-center ring-2 ${badge.ringClass} shrink-0`}
                >
                  {initials}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold truncate">{session.user.name}</div>
                <div className="text-xs opacity-65 truncate">{session.user.email}</div>
                <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${badge.badgeClass}`}
                  >
                    {badge.label}
                  </span>
                </div>
              </div>
            </div>

            {session.restaurant?.name && (
              <div
                className={`px-3 py-2 rounded-xl text-xs flex items-center gap-2 ${
                  isDark ? 'bg-white/6 text-white/90' : 'bg-[#F2F2F7] text-[#3C3C43]'
                }`}
              >
                <Building2 className="w-3.5 h-3.5 text-[#007AFF] shrink-0" />
                <span className="font-semibold truncate">{session.restaurant.name}</span>
              </div>
            )}

            {/* Primary Workspace & Owner Shortcuts */}
            <div className="space-y-2">
              {currentPath === '/' ? (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onNavigate(workspacePath);
                  }}
                  className="w-full h-9 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <LayoutDashboard className="w-3.5 h-3.5" />
                  Open My Workspace
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onNavigate('/');
                  }}
                  className={`w-full h-9 rounded-xl text-xs font-semibold flex items-center justify-between px-3 cursor-pointer transition-colors ${
                    isDark
                      ? 'bg-white/8 hover:bg-white/14 text-white'
                      : 'bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black'
                  }`}
                >
                  <span>Back to Portal</span>
                  <ExternalLink className="w-3.5 h-3.5 opacity-60" />
                </button>
              )}

              {isOwner && (
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onNavigate('/admin');
                    }}
                    className={`h-8 px-2.5 rounded-xl text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer ${
                      currentPath === '/admin'
                        ? 'bg-[#007AFF]/15 text-[#007AFF]'
                        : isDark
                          ? 'bg-white/6 hover:bg-white/12'
                          : 'bg-[#F2F2F7] hover:bg-[#E5E5EA]'
                    }`}
                  >
                    <LayoutDashboard className="w-3.5 h-3.5" />
                    Admin
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onNavigate('/kitchen');
                    }}
                    className={`h-8 px-2.5 rounded-xl text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer ${
                      currentPath === '/kitchen'
                        ? 'bg-[#007AFF]/15 text-[#007AFF]'
                        : isDark
                          ? 'bg-white/6 hover:bg-white/12'
                          : 'bg-[#F2F2F7] hover:bg-[#E5E5EA]'
                    }`}
                  >
                    <ChefHat className="w-3.5 h-3.5" />
                    KDS
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onNavigate('/waiter');
                    }}
                    className={`h-8 px-2.5 rounded-xl text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer ${
                      currentPath === '/waiter'
                        ? 'bg-[#007AFF]/15 text-[#007AFF]'
                        : isDark
                          ? 'bg-white/6 hover:bg-white/12'
                          : 'bg-[#F2F2F7] hover:bg-[#E5E5EA]'
                    }`}
                  >
                    <Bell className="w-3.5 h-3.5" />
                    Waiter
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onNavigate('/preview');
                    }}
                    className={`h-8 px-2.5 rounded-xl text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer ${
                      currentPath === '/preview'
                        ? 'bg-[#007AFF]/15 text-[#007AFF]'
                        : isDark
                          ? 'bg-white/6 hover:bg-white/12'
                          : 'bg-[#F2F2F7] hover:bg-[#E5E5EA]'
                    }`}
                  >
                    <Play className="w-3.5 h-3.5" />
                    Sandbox
                  </button>
                </div>
              )}
            </div>

            {/* Expandable Switch Property for Multi-Property Owners */}
            {isOwner && managedRestaurants.length > 1 && onSwitchSession && (
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => setPropertyMenuOpen((v) => !v)}
                  className={`w-full h-9 px-3 rounded-xl text-xs font-semibold flex items-center justify-between cursor-pointer ${
                    isDark ? 'hover:bg-white/8' : 'hover:bg-[#F2F2F7]'
                  }`}
                >
                  <span className="inline-flex items-center gap-2">
                    <Building2 className="w-3.5 h-3.5 text-[#007AFF]" />
                    Switch Property ({managedRestaurants.length})
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${
                      propertyMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {propertyMenuOpen && (
                  <div className="space-y-1 pl-2 max-h-36 overflow-y-auto">
                    {managedRestaurants.map((mr) => {
                      const active = mr.id === session.restaurant?.id;
                      return (
                        <button
                          key={mr.id}
                          type="button"
                          disabled={Boolean(switchingPropertyId)}
                          onClick={() => void handleSwitchProperty(mr.id)}
                          className={`w-full px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between cursor-pointer ${
                            active
                              ? 'bg-[#007AFF]/12 text-[#007AFF] font-bold'
                              : isDark
                                ? 'hover:bg-white/8 text-white/85'
                                : 'hover:bg-[#F2F2F7] text-[#3C3C43]'
                          }`}
                        >
                          <span className="truncate">{mr.name}</span>
                          {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Account Actions */}
            <div
              className={`pt-2 border-t space-y-1 ${
                isDark ? 'border-white/10' : 'border-black/8'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setPwMsg(null);
                  setPwModalOpen(true);
                }}
                className={`w-full h-9 px-3 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer ${
                  isDark ? 'hover:bg-white/8' : 'hover:bg-[#F2F2F7]'
                }`}
              >
                <Lock className="w-3.5 h-3.5 opacity-75" />
                <span>Change Password</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onNavigate('/login');
                }}
                className={`w-full h-9 px-3 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer ${
                  isDark ? 'hover:bg-white/8' : 'hover:bg-[#F2F2F7]'
                }`}
              >
                <ArrowLeftRight className="w-3.5 h-3.5 opacity-75" />
                <span>Switch Account</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onLogout();
                }}
                className="w-full h-9 px-3 rounded-xl text-xs font-semibold text-[#FF3B30] hover:bg-[#FF3B30]/10 flex items-center gap-2 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>

            {/* Footer */}
            <div
              className={`pt-2 border-t flex items-center justify-center gap-2 text-[11px] opacity-65 ${
                isDark ? 'border-white/10' : 'border-black/8'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onNavigate('/privacy');
                }}
                className="hover:underline cursor-pointer"
              >
                Privacy Policy
              </button>
              <span>·</span>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onNavigate('/terms');
                }}
                className="hover:underline cursor-pointer"
              >
                Terms of Service
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Self-Service Change Password Modal */}
      <IosSheet
        open={pwModalOpen}
        onClose={() => setPwModalOpen(false)}
        ariaLabel="Change Password"
        maxWidthClass="sm:max-w-sm"
      >
        <form onSubmit={handlePasswordSubmit} className="p-5 space-y-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#007AFF]" />
              <h2 className="text-base font-bold text-black">Change Password</h2>
            </div>
            <button
              type="button"
              onClick={() => setPwModalOpen(false)}
              aria-label="Close"
              className="w-8 h-8 rounded-full bg-[#F2F2F7] flex items-center justify-center text-black cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {pwMsg && (
            <div
              className={`px-3 py-2 rounded-xl text-xs font-medium ${
                pwMsg.ok
                  ? 'bg-[#34C759]/12 text-[#15803D]'
                  : 'bg-[#FF3B30]/10 text-[#FF3B30]'
              }`}
            >
              {pwMsg.text}
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
              Current Password
            </label>
            <PasswordInput
              required
              value={currPw}
              onChange={(e) => setCurrPw(e.target.value)}
              placeholder="Enter current password"
              className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/8 text-sm text-black"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
              New Password (6+ chars)
            </label>
            <PasswordInput
              required
              minLength={6}
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              placeholder="Enter new password"
              className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/8 text-sm text-black"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
              Confirm New Password
            </label>
            <PasswordInput
              required
              minLength={6}
              value={confirmPw}
              onChange={(e) => setConfirmPw(e.target.value)}
              placeholder="Confirm new password"
              className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/8 text-sm text-black"
            />
          </div>
          <button
            type="submit"
            disabled={pwBusy}
            className="w-full h-10 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            {pwBusy ? 'Updating...' : 'Update Password'}
          </button>
        </form>
      </IosSheet>
    </>
  );
}
