'use client';

import { type FormEvent, useState } from 'react';
import { Alert, Button, Field, Input } from '@/components/ui';
import { api } from '@/lib/api';
import { THEME_PRESETS } from '@/lib/brand-theme';

export type BranchFull = {
  id: string;
  code: string;
  name: string;
  address: string | null;
  phone: string | null;
  brandName: string | null;
  logoFileId: string | null;
  brandColor: string | null;
  isActive: boolean;
  createdAt: string;
};

export function BranchForm({
  initial,
  onSaved,
  onCancel,
  profileOnly,
}: {
  initial?: BranchFull;
  onSaved: (b: BranchFull) => void;
  onCancel?: () => void;
  /** Branch Admin: apni branch ka naam / contact / branding (code, status SA ka kaam) */
  profileOnly?: boolean;
}) {
  const [code, setCode] = useState(initial?.code ?? '');
  const [name, setName] = useState(initial?.name ?? '');
  const [address, setAddress] = useState(initial?.address ?? '');
  const [phone, setPhone] = useState(initial?.phone ?? '');
  const [brandName, setBrandName] = useState(initial?.brandName ?? '');
  const [logoFileId, setLogoFileId] = useState<string | null>(initial?.logoFileId ?? null);
  const [uploading, setUploading] = useState(false);
  const [brandColor, setBrandColor] = useState<string | null>(initial?.brandColor ?? null);

  async function uploadLogo(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith('image/')) return setError('Logo must be an image (PNG, JPG or WebP)');
    if (file.size > 2 * 1024 * 1024) return setError('Logo must be smaller than 2 MB');
    setUploading(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/proxy/files', { method: 'POST', body: fd, headers: { 'x-csrf': '1' } });
      const j = (await res.json().catch(() => ({}))) as { data?: { id: string }; error?: { message?: string } };
      if (!res.ok || !j.data) throw new Error(j.error?.message ?? `Upload failed (${res.status})`);
      setLogoFileId(j.data.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploading(false);
    }
  }
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = {
        ...(initial ? {} : { code: code.trim().toUpperCase() }),
        name: name.trim(),
        ...(address.trim() ? { address: address.trim() } : {}),
        ...(phone.trim() ? { phone: phone.trim() } : {}),
        ...(initial
          ? { brandName: brandName.trim() || null, logoFileId, brandColor }
          : {
              ...(brandName.trim() ? { brandName: brandName.trim() } : {}),
              ...(logoFileId ? { logoFileId } : {}),
              ...(brandColor ? { brandColor } : {}),
            }),
      };
      const r = initial
        ? await api<{ data: BranchFull }>(`/branches/${initial.id}${profileOnly ? '/profile' : ''}`, {
            method: 'PATCH',
            body,
          })
        : await api<{ data: BranchFull }>('/branches', {
            method: 'POST',
            body,
          });
      onSaved(r.data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {!initial && (
        <Field label="Branch code" hint="2-10 letters/numbers, e.g. BR02. Cannot be changed later.">
          <Input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
            minLength={2}
            maxLength={10}
            pattern="[A-Za-z0-9]+"
          />
        </Field>
      )}
      <Field label="Branch name">
        <Input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={120} />
      </Field>
      <Field label="Address">
        <Input value={address} onChange={(e) => setAddress(e.target.value)} maxLength={500} />
      </Field>
      <Field label="Contact number">
        <Input value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} inputMode="tel" />
      </Field>
      <div className="rounded-lg border border-line p-4">
        <div className="mb-1 text-sm font-semibold">Branding</div>
        <p className="mb-3 text-xs text-muted">
          Shown to this branch&apos;s admin panel and to its students and trainers in the app.
        </p>
        <Field
          label="Display name"
          hint="Shown instead of the institute name, e.g. Rohit Classes. Leave empty to use the institute name."
        >
          <Input value={brandName} onChange={(e) => setBrandName(e.target.value)} maxLength={120} />
        </Field>
        <div className="mt-3 flex items-center gap-4">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-line bg-pearl">
            {logoFileId ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/proxy/files/${logoFileId}/content`}
                alt="Branch logo"
                className="h-full w-full object-contain"
              />
            ) : (
              <span className="text-xs text-muted">No logo</span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <label className="cursor-pointer rounded-lg border border-line bg-card px-3 py-2 text-sm text-ink hover:bg-pearl">
              {uploading ? 'Uploading...' : logoFileId ? 'Change logo' : 'Upload logo'}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                disabled={uploading}
                onChange={(e) => {
                  void uploadLogo(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
            {logoFileId && (
              <Button type="button" variant="ghost" onClick={() => setLogoFileId(null)}>
                Remove logo
              </Button>
            )}
          </div>
        </div>
        <div className="mt-4">
          <div className="mb-2 text-sm font-medium">Theme color</div>
          <div className="flex flex-wrap items-center gap-2">
            {THEME_PRESETS.map((t) => (
              <button
                key={t.color}
                type="button"
                title={t.name}
                aria-label={t.name}
                onClick={() => setBrandColor(t.color)}
                className={`h-8 w-8 rounded-full border-2 ${brandColor === t.color ? 'border-ink' : 'border-transparent'}`}
                style={{ background: t.color }}
              />
            ))}
            <label className="flex items-center gap-2 text-xs text-muted">
              Custom
              <input
                type="color"
                value={brandColor ?? '#5B5BF0'}
                onChange={(e) => setBrandColor(e.target.value.toUpperCase())}
                className="h-8 w-10 cursor-pointer rounded border border-line bg-card"
              />
            </label>
            {brandColor && (
              <Button type="button" variant="ghost" onClick={() => setBrandColor(null)}>
                Default
              </Button>
            )}
          </div>
          {brandColor && (
            <div
              className="mt-3 rounded-lg px-3 py-2 text-sm font-medium text-white"
              style={{ background: brandColor }}
            >
              Preview: {brandName.trim() || 'Branch name'}
            </div>
          )}
        </div>
      </div>
      {error && <Alert>{error}</Alert>}
      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={busy || uploading}>
          {busy ? 'Saving...' : 'Save'}
        </Button>
      </div>
    </form>
  );
}
