'use client';

import dynamic from 'next/dynamic';
import { useMemo, useState } from 'react';
import { ConfirmDialog, Empty, Modal, Skeleton, useToast } from '@/components/ui/overlay';
import { Alert, Button, Field, Input, Select, Table, Td } from '@/components/ui';
import { api, qs } from '@/lib/api';
import { useLoad } from '@/lib/use-load';

type BranchRef = { id: string; code: string; name: string };
type Audience = 'students' | 'staff' | 'both';
type Zone = {
  id: string;
  branchId: string;
  name: string;
  latitude: number;
  longitude: number;
  radiusM: number;
  appliesTo: Audience;
  isActive: boolean;
  branch: BranchRef;
};

const AUDIENCE: Record<Audience, string> = {
  both: 'Students + trainers',
  students: 'Students only',
  staff: 'Trainers / staff only',
};
// 50 m se kam nahi: building ke andar phone GPS 20-50 m tak galat hota hai
const MIN_R = 50;
const MAX_R = 5000;

// Leaflet browser-only hai (window chahiye): server par render nahi
const ZoneMap = dynamic(() => import('./zone-map'), {
  ssr: false,
  loading: () => <div className="h-80 w-full animate-pulse rounded-lg bg-black/5" />,
});

/** "28.63, 77.21" ya Google Maps link (@lat,lng / q=lat,lng / !3dlat!4dlng) se lat/lng */
function parseLocation(text: string): { lat: number; lng: number } | null {
  const t = decodeURIComponent(text.trim());
  const pats = [
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,
    /@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/,
    /[?&](?:q|query|ll)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/,
    /^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/,
  ];
  for (const p of pats) {
    const m = t.match(p);
    if (m) {
      const lat = Number(m[1]);
      const lng = Number(m[2]);
      if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
    }
  }
  return null;
}

const mapsUrl = (lat: number, lng: number) => `https://www.google.com/maps?q=${lat},${lng}`;

type Form = {
  id?: string;
  branchId: string;
  name: string;
  location: string;
  radiusM: string;
  appliesTo: Audience;
  isActive: boolean;
};

/**
 * Attendance zones: har zone = jagah (lat/lng) + range (meter) + kiske liye (students / trainers / dono).
 * App se self check-in sirf zone ke andar se hota hai. Branch Admin (apni branch), Super Admin, Developer.
 */
export function AttendanceZones({ branches }: { branches: BranchRef[] }) {
  const toast = useToast();
  const [branchId, setBranchId] = useState('');
  const zones = useLoad(
    () => api<{ data: Zone[] }>(`/attendance-zones${qs({ branchId: branchId || undefined })}`).then((r) => r.data),
    [branchId],
  );
  const [form, setForm] = useState<Form | null>(null);
  const [del, setDel] = useState<Zone | null>(null);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);

  const loc = form ? parseLocation(form.location) : null;
  const radius = form ? Number(form.radiusM) : 0;
  const radiusOk = Number.isInteger(radius) && radius >= MIN_R && radius <= MAX_R;
  const formOk = !!form && !!form.branchId && form.name.trim().length >= 2 && !!loc && radiusOk;
  // Kin branches ka koi chalu zone nahi (wahan app se attendance band hai)
  const missing = useMemo(() => {
    if (!zones.data || branchId) return [];
    const has = new Set(zones.data.filter((z) => z.isActive).map((z) => z.branchId));
    return branches.filter((b) => !has.has(b.id));
  }, [zones.data, branches, branchId]);
  const center = useMemo(() => (loc ? { lat: loc.lat, lng: loc.lng } : null), [loc?.lat, loc?.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  const otherZones = useMemo(
    () =>
      (zones.data ?? [])
        .filter((z) => form && z.branchId === form.branchId && z.id !== form.id && z.isActive)
        .map((z) => ({ lat: z.latitude, lng: z.longitude, radiusM: z.radiusM, name: z.name })),
    [zones.data, form?.branchId, form?.id], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const openNew = () =>
    setForm({
      branchId: branchId || (branches.length === 1 ? branches[0].id : ''),
      name: '',
      location: '',
      radiusM: '100',
      appliesTo: 'both',
      isActive: true,
    });
  const openEdit = (z: Zone) =>
    setForm({
      id: z.id,
      branchId: z.branchId,
      name: z.name,
      location: `${z.latitude}, ${z.longitude}`,
      radiusM: String(z.radiusM),
      appliesTo: z.appliesTo,
      isActive: z.isActive,
    });

  function pickMyLocation() {
    if (!navigator.geolocation) {
      toast('This browser cannot share location', 'danger');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocating(false);
        setForm((f) => f && { ...f, location: `${p.coords.latitude.toFixed(6)}, ${p.coords.longitude.toFixed(6)}` });
        if (p.coords.accuracy > 50) {
          toast(`Location is approximate (±${Math.round(p.coords.accuracy)} m). Check it on the map.`, 'danger');
        }
      },
      (e) => {
        setLocating(false);
        toast(e.code === e.PERMISSION_DENIED ? 'Location permission denied' : 'Could not get location', 'danger');
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  async function save() {
    if (!form || !loc) return;
    setBusy(true);
    try {
      const body = {
        name: form.name.trim(),
        latitude: Number(loc.lat.toFixed(6)),
        longitude: Number(loc.lng.toFixed(6)),
        radiusM: radius,
        appliesTo: form.appliesTo,
        isActive: form.isActive,
      };
      if (form.id) await api(`/attendance-zones/${form.id}`, { method: 'PATCH', body });
      else await api('/attendance-zones', { method: 'POST', body: { ...body, branchId: form.branchId } });
      toast(form.id ? 'Zone updated' : 'Zone added');
      setForm(null);
      zones.reload();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }

  async function toggle(z: Zone) {
    try {
      await api(`/attendance-zones/${z.id}`, { method: 'PATCH', body: { isActive: !z.isActive } });
      toast(z.isActive ? 'Zone turned off' : 'Zone turned on');
      zones.reload();
    } catch (e) {
      toast((e as Error).message, 'danger');
    }
  }

  async function remove() {
    if (!del) return;
    setBusy(true);
    try {
      await api(`/attendance-zones/${del.id}`, { method: 'DELETE' });
      toast('Zone deleted');
      setDel(null);
      zones.reload();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Students and trainers can mark their own attendance from the app only inside an active zone. A branch can have
        several zones (for example two buildings). If a branch has no zone, the old branch location is used; with
        neither, app attendance is off for that branch. Keep the range at least 50 m: phone GPS inside a building is
        often 20-50 m off.
      </p>
      <div className="flex flex-wrap items-end justify-between gap-3">
        {branches.length > 1 ? (
          <Field label="Branch">
            <Select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              <option value="">All branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} · {b.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <span />
        )}
        <Button onClick={openNew} disabled={branches.length === 0}>
          + New zone
        </Button>
      </div>

      {missing.length > 0 && (
        <Alert>
          No active attendance zone for {missing.map((b) => `${b.code} · ${b.name}`).join(', ')}. Students and
          trainers of {missing.length === 1 ? 'this branch' : 'these branches'} cannot mark attendance from the app
          until you add a zone (unless a branch location is set in the branch settings).
        </Alert>
      )}
      {zones.error && <Alert>{zones.error}</Alert>}
      {!zones.data ? (
        <Skeleton rows={3} />
      ) : zones.data.length === 0 ? (
        <Empty text="No attendance zones yet" hint="Add a zone with the branch location and a range in metres." />
      ) : (
        <Table head={['Zone', 'Branch', 'Range', 'For', 'Status', '']}>
          {zones.data.map((z) => (
            <tr key={z.id} className={z.isActive ? '' : 'opacity-60'}>
              <Td>
                <div className="font-medium">{z.name}</div>
                <a
                  className="text-xs text-indigo"
                  href={mapsUrl(z.latitude, z.longitude)}
                  target="_blank"
                  rel="noreferrer"
                >
                  {z.latitude.toFixed(5)}, {z.longitude.toFixed(5)} ↗
                </a>
              </Td>
              <Td>
                {z.branch.code} · {z.branch.name}
              </Td>
              <Td className="whitespace-nowrap">{z.radiusM} m</Td>
              <Td>{AUDIENCE[z.appliesTo]}</Td>
              <Td>{z.isActive ? 'On' : 'Off'}</Td>
              <Td className="whitespace-nowrap text-right">
                <div className="flex justify-end gap-3 text-xs font-medium">
                  <button className="text-indigo" onClick={() => openEdit(z)}>
                    Edit
                  </button>
                  <button className="text-muted" onClick={() => toggle(z)}>
                    {z.isActive ? 'Turn off' : 'Turn on'}
                  </button>
                  <button className="text-danger" onClick={() => setDel(z)}>
                    Delete
                  </button>
                </div>
              </Td>
            </tr>
          ))}
        </Table>
      )}

      <Modal wide open={!!form} title={form?.id ? 'Edit zone' : 'New attendance zone'} onClose={() => setForm(null)}>
        {form && (
          <div className="space-y-3">
            {!form.id && branches.length > 1 && (
              <Field label="Branch *">
                <Select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })}>
                  <option value="">Select branch</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} · {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Zone name *">
              <Input
                value={form.name}
                maxLength={80}
                placeholder="e.g. Main building"
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </Field>
            <div className="space-y-1">
              <ZoneMap
                center={center}
                radiusM={radiusOk ? radius : Math.min(Math.max(radius || MIN_R, MIN_R), MAX_R)}
                minR={MIN_R}
                maxR={MAX_R}
                others={otherZones}
                onCenter={(lat, lng) =>
                  setForm((f) => f && { ...f, location: `${lat.toFixed(6)}, ${lng.toFixed(6)}` })
                }
                onRadius={(r) => setForm((f) => f && { ...f, radiusM: String(r) })}
              />
              <p className="text-xs text-muted">
                Click the map to place the zone, drag the blue pin to move it, and drag the white square on the
                edge to make the range bigger or smaller. Attendance works only inside the blue circle.
              </p>
            </div>
            <Field
              label="Location *"
              hint="Type 'latitude, longitude', paste a Google Maps link, or stand at the branch and use your location."
            >
              <div className="flex gap-2">
                <Input
                  value={form.location}
                  placeholder="28.630400, 77.217700"
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                />
                <Button variant="ghost" type="button" disabled={locating} onClick={pickMyLocation}>
                  {locating ? 'Locating...' : 'Use my location'}
                </Button>
              </div>
            </Field>
            {form.location.trim() &&
              (loc ? (
                <a className="text-xs text-indigo" href={mapsUrl(loc.lat, loc.lng)} target="_blank" rel="noreferrer">
                  Check on Google Maps: {loc.lat.toFixed(6)}, {loc.lng.toFixed(6)} ↗
                </a>
              ) : (
                <p className="text-xs text-danger">Location not understood. Use the form “28.6304, 77.2177”.</p>
              ))}
            <Field
              label={`Range in metres * (${MIN_R} to ${MAX_R})`}
              hint="Attendance works only within this distance of the location."
            >
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={MIN_R}
                  max={2000}
                  step={10}
                  value={Math.min(Math.max(radius || MIN_R, MIN_R), 2000)}
                  onChange={(e) => setForm({ ...form, radiusM: e.target.value })}
                  className="flex-1 accent-indigo"
                />
                <Input
                  className="w-28"
                  type="number"
                  min={MIN_R}
                  max={MAX_R}
                  value={form.radiusM}
                  onChange={(e) => setForm({ ...form, radiusM: e.target.value })}
                />
              </div>
            </Field>
            {!radiusOk && (
              <p className="text-xs text-danger">
                Range must be a whole number from {MIN_R} to {MAX_R} m.
              </p>
            )}
            <Field label="Who can check in here *">
              <Select
                value={form.appliesTo}
                onChange={(e) => setForm({ ...form, appliesTo: e.target.value as Audience })}
              >
                {(Object.keys(AUDIENCE) as Audience[]).map((a) => (
                  <option key={a} value={a}>
                    {AUDIENCE[a]}
                  </option>
                ))}
              </Select>
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              />
              Zone is on
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setForm(null)}>
                Cancel
              </Button>
              <Button disabled={busy || !formOk} onClick={save}>
                {form.id ? 'Save' : 'Add zone'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!del}
        title="Delete zone?"
        message={`${del?.name ?? ''}: app check-in will no longer work from this place. Use "Turn off" if you only want to pause it.`}
        confirmLabel="Delete"
        danger
        busy={busy}
        onClose={() => setDel(null)}
        onConfirm={remove}
      />
    </div>
  );
}
