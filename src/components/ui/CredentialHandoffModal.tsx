import React, { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, KeyRound, MessageCircle, ShieldCheck } from 'lucide-react';
import { IosSheet } from '../IosSheet';

export type CredentialHandoffScenario =
  | 'initial_account'
  | 'email_change_pending'
  | 'email_change_active'
  | 'ownership_transfer';

export interface CredentialHandoffPayload {
  scenario: CredentialHandoffScenario;
  recipientName?: string;
  propertyName?: string;
  email: string;
  password?: string;
  phone?: string;
  actionUrl?: string;
}

interface CredentialHandoffModalProps {
  payload: CredentialHandoffPayload | null;
  onClose: () => void;
}

function buildHandoffMessage(p: CredentialHandoffPayload): {
  title: string;
  subtitle: string;
  message: string;
} {
  const loginLink =
    p.actionUrl ||
    (typeof window !== 'undefined' ? `${window.location.origin}/admin` : '/admin');
  const greeting = p.recipientName ? `Hi ${p.recipientName},` : 'Hello,';

  if (p.scenario === 'initial_account') {
    const storeLine = p.propertyName ? ` for ${p.propertyName}` : '';
    return {
      title: 'Copy Admin Handoff Message',
      subtitle: 'Must copy & send these credentials to the property owner before closing.',
      message: [
        `${greeting}`,
        `Your TheZeroes Admin account${storeLine} is ready.`,
        '',
        `Login Email: ${p.email}`,
        ...(p.password ? [`Temporary Password: ${p.password}`] : []),
        `Sign-in Link: ${loginLink}`,
        '',
        'Next steps:',
        '1. Open the link and sign in with the email & temporary password above.',
        '2. Set your own new password when prompted.',
        '3. Confirm your property details & hours to unlock your store.',
      ].join('\n'),
    };
  }

  if (p.scenario === 'email_change_pending') {
    return {
      title: 'Copy Updated Setup Credentials',
      subtitle: 'Email updated on pending property. Send these updated details to the owner.',
      message: [
        `${greeting}`,
        `Your TheZeroes setup email${p.propertyName ? ` for ${p.propertyName}` : ''} has been updated.`,
        '',
        `Updated Login Email: ${p.email}`,
        ...(p.password ? [`Temporary Password: ${p.password}`] : []),
        `Unlock Link: ${loginLink}`,
        '',
        'Next steps:',
        '1. Open the unlock link and sign in with your updated email.',
        '2. Set your own password and confirm your store details to go live.',
      ].join('\n'),
    };
  }

  if (p.scenario === 'email_change_active') {
    return {
      title: 'Copy Email Change Confirmation Link',
      subtitle: 'Active store email change requires confirmation from the new email.',
      message: [
        `${greeting}`,
        `An email change was requested for ${p.propertyName || 'your TheZeroes Admin account'} to: ${p.email}`,
        '',
        `Confirmation Link (24h): ${loginLink}`,
        '',
        'Next steps:',
        '1. Open the confirmation link above.',
        '2. Confirm the new email (you can keep your existing password or set a new one right there).',
      ].join('\n'),
    };
  }

  return {
    title: 'Copy Ownership Transfer Link',
    subtitle: 'Share this encrypted 72-hour acceptance link with the new store owner.',
    message: [
      `${greeting}`,
      `You have been invited to take over ownership of ${p.propertyName || 'a TheZeroes property'}.`,
      '',
      `Recipient Email: ${p.email}`,
      `Acceptance Link (72h): ${loginLink}`,
      '',
      'Next steps:',
      '1. Open the acceptance link above.',
      '2. Confirm your name & set a password to activate Admin access.',
    ].join('\n'),
  };
}

export const CredentialHandoffModal: React.FC<CredentialHandoffModalProps> = ({
  payload,
  onClose,
}) => {
  const [copiedAll, setCopiedAll] = useState(false);
  const [copiedField, setCopiedField] = useState<'email' | 'password' | null>(null);

  useEffect(() => {
    setCopiedAll(false);
    setCopiedField(null);
  }, [payload]);

  if (!payload) return null;

  const { title, subtitle, message } = buildHandoffMessage(payload);
  const cleanDigits = (payload.phone ?? '').replace(/\D/g, '');
  const whatsappUrl =
    cleanDigits.length >= 7
      ? `https://wa.me/${cleanDigits}?text=${encodeURIComponent(message)}`
      : null;

  const handleCopyAll = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopiedAll(true);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopyField = async (field: 'email' | 'password', value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <IosSheet
      open={Boolean(payload)}
      onClose={() => {
        if (copiedAll) onClose();
      }}
      ariaLabel={title}
      maxWidthClass="sm:max-w-lg"
    >
      <div className="px-6 pt-4 pb-6 sm:p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#007AFF]/12 text-[#007AFF] flex items-center justify-center shrink-0">
            <KeyRound className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-black">{title}</h2>
            <p className="text-xs text-[#3C3C43]/75 mt-0.5">{subtitle}</p>
          </div>
        </div>

        {/* Quick-copy credential pills */}
        <div className="grid sm:grid-cols-2 gap-2 text-xs">
          <div className="rounded-xl bg-[#F2F2F7] px-3 py-2 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] font-semibold text-[#3C3C43]/60 uppercase">Email</div>
              <div className="font-mono font-semibold text-black truncate">{payload.email}</div>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyField('email', payload.email)}
              className="p-1.5 rounded-lg bg-white border border-black/8 hover:bg-black/5 cursor-pointer shrink-0"
              aria-label="Copy email"
            >
              {copiedField === 'email' ? (
                <Check className="w-3.5 h-3.5 text-[#34C759]" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-black" />
              )}
            </button>
          </div>
          {payload.password && (
            <div className="rounded-xl bg-[#F2F2F7] px-3 py-2 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] font-semibold text-[#3C3C43]/60 uppercase">
                  Temp Password
                </div>
                <div className="font-mono font-semibold text-black truncate">{payload.password}</div>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyField('password', payload.password!)}
                className="p-1.5 rounded-lg bg-white border border-black/8 hover:bg-black/5 cursor-pointer shrink-0"
                aria-label="Copy password"
              >
                {copiedField === 'password' ? (
                  <Check className="w-3.5 h-3.5 text-[#34C759]" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-black" />
                )}
              </button>
            </div>
          )}
        </div>

        {/* Full ready-to-send message */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold text-[#3C3C43]/75">
            Ready-to-Send Handoff Message
          </div>
          <pre className="rounded-2xl bg-[#F2F2F7] border border-black/6 p-3.5 text-[11px] font-mono text-black whitespace-pre-wrap leading-relaxed max-h-52 overflow-y-auto select-all">
            {message}
          </pre>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <button
            type="button"
            onClick={() => void handleCopyAll()}
            className={`flex-1 h-11 px-4 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer ios-press ${
              copiedAll
                ? 'bg-[#34C759] text-white'
                : 'bg-black hover:bg-black/85 text-white'
            }`}
          >
            {copiedAll ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            {copiedAll ? 'Copied! Ready to Close' : 'Copy Message & Credentials'}
          </button>
          {whatsappUrl && (
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noreferrer"
              onClick={() => {
                void handleCopyAll();
              }}
              className="h-11 px-4 rounded-full bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 shadow-sm transition-colors ios-press"
            >
              <MessageCircle className="w-4 h-4" />
              WhatsApp
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>

        <div className="flex items-center justify-between pt-1">
          <button
            type="button"
            onClick={onClose}
            className="text-[11px] font-medium text-[#3C3C43]/60 hover:text-black cursor-pointer"
          >
            Close without copying
          </button>
          <button
            type="button"
            disabled={!copiedAll}
            onClick={onClose}
            className="h-9 px-5 rounded-full bg-[#007AFF] hover:bg-[#0066D6] disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Done
          </button>
        </div>
      </div>
    </IosSheet>
  );
};
