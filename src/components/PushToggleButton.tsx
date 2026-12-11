import { Bell, BellRing } from 'lucide-react';
import { usePushNotifications, type PushHookMode } from '../utils/pushNotifications';

interface PushToggleButtonProps {
  mode: PushHookMode | null;
  dark?: boolean;
  compact?: boolean;
}

export function PushToggleButton({ mode, dark = false, compact = false }: PushToggleButtonProps) {
  const { supported, permission, subscribed, busy, enablePush, disablePush } =
    usePushNotifications(mode);

  if (!supported || permission === 'denied') return null;

  const handleClick = () => {
    if (subscribed) {
      void disablePush();
    } else {
      void enablePush();
    }
  };

  if (dark) {
    return (
      <button
        type="button"
        disabled={busy}
        onClick={handleClick}
        title={subscribed ? 'Push alerts enabled (tap to turn off)' : 'Enable browser push alerts'}
        className={`h-9 px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60 ios-press ${
          subscribed
            ? 'bg-[#30D158]/20 text-[#32D74B] border border-[#30D158]/40'
            : 'bg-white/10 text-white hover:bg-white/15 border border-white/15'
        }`}
      >
        {subscribed ? <BellRing className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
        <span className={compact ? 'hidden sm:inline' : ''}>
          {subscribed ? 'Push On' : 'Enable Push'}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={busy}
      onClick={handleClick}
      title={subscribed ? 'Push alerts enabled (tap to turn off)' : 'Enable browser push alerts'}
      className={`h-9 px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60 ios-press ${
        subscribed
          ? 'bg-[#34C759]/15 text-[#1B8A3B] border border-[#34C759]/35'
          : 'bg-[#007AFF]/10 text-[#007AFF] hover:bg-[#007AFF]/18 border border-[#007AFF]/25'
      }`}
    >
      {subscribed ? <BellRing className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
      <span className={compact ? 'hidden sm:inline' : ''}>
        {subscribed ? 'Alerts On' : 'Get Alerts'}
      </span>
    </button>
  );
}
