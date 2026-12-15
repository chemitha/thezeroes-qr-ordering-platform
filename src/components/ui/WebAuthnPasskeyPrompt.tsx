import React, { useState } from 'react';
import { startAuthentication } from '@simplewebauthn/browser';
import { Fingerprint, Loader2 } from 'lucide-react';
import type { AuthSession } from '../../shared/types';
import { ApiError, apiRequest } from '../../utils/api';

interface WebAuthnPasskeyPromptProps {
  email?: string;
  token?: string | null;
  onVerified: (session: AuthSession) => void;
  onError?: (msg: string) => void;
  label?: string;
  className?: string;
}

export const WebAuthnPasskeyPrompt: React.FC<WebAuthnPasskeyPromptProps> = ({
  email,
  token,
  onVerified,
  onError,
  label = 'Verify with Google / Device Passkey',
  className = '',
}) => {
  const [busy, setBusy] = useState(false);

  const supported =
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined';

  const handlePasskeyAuth = async () => {
    if (!supported) {
      onError?.('WebAuthn passkeys are not supported in this browser.');
      return;
    }
    setBusy(true);
    try {
      const { options, userId } = await apiRequest<{
        options: Parameters<typeof startAuthentication>[0]['optionsJSON'];
        userId: string;
      }>('/api/auth/passkey/auth-options', {
        method: 'POST',
        token: token ?? null,
        body: email ? { email: email.trim() } : {},
      });

      const assertion = await startAuthentication({ optionsJSON: options });

      const session = await apiRequest<AuthSession>(
        '/api/auth/passkey/auth-verify',
        {
          method: 'POST',
          body: { userId, response: assertion },
        },
      );
      onVerified(session);
    } catch (err) {
      if (err instanceof ApiError) {
        onError?.(err.message);
      } else if (
        err instanceof Error &&
        (err.name === 'NotAllowedError' ||
          err.message.toLowerCase().includes('cancelled') ||
          err.message.toLowerCase().includes('abort'))
      ) {
        onError?.('Passkey prompt was dismissed. You can try again or use your recovery passkey.');
      } else {
        onError?.(
          err instanceof Error ? err.message : 'Passkey authentication failed.',
        );
      }
    } finally {
      setBusy(false);
    }
  };

  if (!supported) return null;

  return (
    <button
      type="button"
      onClick={handlePasskeyAuth}
      disabled={busy}
      className={`w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-4 py-3 text-sm font-semibold shadow-sm hover:opacity-90 active:scale-[0.99] transition disabled:opacity-50 ${className}`}
    >
      {busy ? (
        <Loader2 className="w-4 h-4 animate-spin" />
      ) : (
        <Fingerprint className="w-4 h-4" />
      )}
      <span>{busy ? 'Waiting for Passkey...' : label}</span>
    </button>
  );
};
