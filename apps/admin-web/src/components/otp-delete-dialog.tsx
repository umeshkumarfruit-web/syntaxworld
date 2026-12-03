'use client';

import { type ReactNode, useEffect, useState } from 'react';
import { Modal } from '@/components/ui/overlay';
import { Button, Field, Input } from '@/components/ui';
import { api } from '@/lib/api';

type OtpSent = { sentTo: string; expiresInSec: number; resendInSec: number };

/**
 * Permanent delete with a WhatsApp OTP: step 1 confirm + "Send OTP", step 2 enter the 6-digit code.
 * The OTP goes to the logged-in Super Admin's own WhatsApp number.
 */
export function OtpDeleteDialog({
  open,
  title,
  message,
  otpPath,
  onDelete,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  /** POST here sends the OTP (e.g. /branches/:id/delete-otp) */
  otpPath: string;
  /** Do the delete with the code; throw to show the error */
  onDelete: (otp: string) => Promise<void>;
  onClose: () => void;
  children?: ReactNode;
}) {
  const [sent, setSent] = useState<OtpSent | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (!open) {
      setSent(null);
      setCode('');
      setError('');
      setWait(0);
      setBusy(false);
    }
  }, [open]);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const send = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ data: OtpSent }>(otpPath, { method: 'POST' });
      setSent(r.data);
      setCode('');
      setWait(r.data.resendInSec);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    setBusy(true);
    setError('');
    try {
      await onDelete(code);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Modal open={open} title={title} onClose={busy ? () => undefined : onClose}>
      <div className="space-y-4 text-sm">
        <div>{message}</div>
        {children}
        {!sent ? (
          <p className="rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning">
            For safety, a 6-digit OTP will be sent to your WhatsApp number. The delete happens only after you enter it.
          </p>
        ) : (
          <Field label={`OTP sent on WhatsApp to ${sent.sentTo}`} hint="Valid for 5 minutes">
            <Input
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="6-digit OTP"
              className="font-mono tracking-[0.4em]"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              onKeyDown={(e) => e.key === 'Enter' && code.length === 6 && !busy && confirm()}
            />
          </Field>
        )}
        {error && <p className="text-xs text-danger">{error}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {sent && (
            <button
              type="button"
              className="mr-auto text-xs font-medium text-indigo disabled:text-muted"
              disabled={busy || wait > 0}
              onClick={send}
            >
              {wait > 0 ? `Resend OTP in ${wait}s` : 'Resend OTP'}
            </button>
          )}
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          {!sent ? (
            <Button variant="danger" onClick={send} disabled={busy}>
              {busy ? 'Sending...' : 'Send OTP on WhatsApp'}
            </Button>
          ) : (
            <Button variant="danger" onClick={confirm} disabled={busy || code.length !== 6}>
              {busy ? 'Deleting...' : 'Verify & delete permanently'}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
