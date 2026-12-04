'use client';
import { FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { usePermissions } from '@/lib/permissions';
import {
  ACTION_LABELS,
  ActionResult,
  Device,
  DeviceLogRow,
  DeviceSettings,
  DeviceUser,
  EnrollableUser,
  fmtDate,
  hasMockInfo,
  normDeviceId,
  PunchRow,
} from '@/lib/devices';

type Notice = { ok: boolean; text: string } | null;

const btn = 'inline-flex items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50';
const btnPrimary = `${btn} border-brand-600 bg-brand-600 text-white hover:bg-brand-700`;
const btnSecondary = `${btn} border-slate-300 bg-white text-slate-700 hover:bg-slate-50`;
const btnDanger = `${btn} border-red-200 bg-white text-red-700 hover:bg-red-50`;

export default function DevicesPage() {
  const { token, user } = useAuth();
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [editing, setEditing] = useState<Device | 'new' | null>(null);
  const [notice, setNotice] = useState<Notice>(null);

  const { can } = usePermissions();
  const allowed = !!user && can('devices.view');
  const canManage = can('devices.manage');
  const isAdmin = can('devices.delete'); // remove devices

  const settings = useQuery({
    queryKey: ['device-settings'],
    queryFn: () => api<DeviceSettings>('/devices/settings', { token }),
    enabled: allowed,
  });
  const devices = useQuery({
    queryKey: ['devices'],
    queryFn: () => api<Device[]>('/devices', { token }),
    enabled: allowed,
    refetchInterval: 30_000, // keep online/offline status fresh
  });

  useEffect(() => {
    if (!Array.isArray(devices.data)) return;
    if (selectedId === null || !devices.data.some((d) => d.id === selectedId)) {
      setSelectedId(devices.data[0]?.id ?? null);
    }
  }, [devices.data, selectedId]);

  if (!user) return null;
  if (!allowed) {
    return <EmptyState title="No access" text="Your role does not have permission to view devices." />;
  }

  const deviceList: Device[] = Array.isArray(devices.data) ? devices.data : [];
  const selected = deviceList.find((d) => d.id === selectedId) ?? null;
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['devices'] });
    qc.invalidateQueries({ queryKey: ['device', selectedId] });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">Biometric devices</h2>
          <p className="mt-1 text-sm text-slate-600">ZKTeco terminals (uFace 800 Plus). Connect a device, send employees to it, and pull punches.</p>
        </div>
        <div className="flex items-center gap-3">
          {settings.data && <ModeBadge settings={settings.data} />}
          {canManage && (
            <button className={btnPrimary} onClick={() => setEditing('new')}>
              + Add device
            </button>
          )}
        </div>
      </div>

      {settings.data?.mode === 'mock' && (
        <div className="rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
          <strong>Mock mode is on.</strong> The API is using a built-in TEST terminal, so nothing on this page comes from real hardware and synced punches are invented.
          To use your real devices, remove <code className="font-mono">DEVICE_MODE=mock</code> from <code className="font-mono">backend/.env</code> (or set it to <code className="font-mono">real</code>) and restart the backend.
        </div>
      )}

      {notice && <NoticeBar notice={notice} onClose={() => setNotice(null)} />}

      {devices.isError ? (
        <NoticeBar notice={{ ok: false, text: `Could not load devices: ${(devices.error as Error).message}` }} />
      ) : !Array.isArray(devices.data) ? (
        <p className="text-sm text-slate-500">Loading devices…</p>
      ) : deviceList.length === 0 ? (
        <EmptyState
          title="No devices yet"
          text={canManage ? 'Add your first fingerprint device with its IP address and port (usually 4370).' : 'HR or an Administrator has not added any device yet.'}
          action={canManage ? <button className={btnPrimary} onClick={() => setEditing('new')}>+ Add device</button> : undefined}
        />
      ) : (
        <>
          <DeviceList devices={deviceList} selectedId={selectedId} onSelect={setSelectedId} mode={settings.data?.mode} />
          {selected && (
            <DeviceDetail
              key={selected.id}
              device={selected}
              token={token!}
              canManage={canManage}
              isAdmin={isAdmin}
              onEdit={() => setEditing(selected)}
              onChanged={refresh}
              onNotice={setNotice}
            />
          )}
        </>
      )}

      {editing && (
        <DeviceForm
          token={token!}
          device={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async (d, created) => {
            setEditing(null);
            await qc.refetchQueries({ queryKey: ['devices'] });
            setSelectedId(d.id);
            setNotice({ ok: true, text: created ? `Device "${d.name}" added. Use Test connection to check it.` : `Device "${d.name}" saved.` });
          }}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ pieces

function ModeBadge({ settings }: { settings: DeviceSettings }) {
  const mock = settings.mode === 'mock';
  return (
    <span
      className={`rounded-full px-3 py-1 text-xs font-medium ${mock ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-200' : 'bg-brand-50 text-brand-700 ring-1 ring-brand-100'}`}
      title={`${mock ? 'DEVICE_MODE=mock: test terminal, no hardware.' : 'Talking to real ZKTeco terminals over the network.'} Automatic pull every ${settings.autoSyncMinutes || 'off'} min, status check every ${settings.heartbeatSeconds || 'off'} s${settings.commKeySet ? ', comm key set' : ''}.`}
    >
      {mock ? 'Mock mode: test data, no hardware' : 'Real hardware'}
    </span>
  );
}

function StatusPill({ status }: { status: Device['status'] }) {
  const map = {
    ONLINE: ['bg-brand-500', 'text-brand-700', 'Online'],
    OFFLINE: ['bg-red-500', 'text-red-700', 'Offline'],
    UNKNOWN: ['bg-slate-400', 'text-slate-600', 'Not checked'],
  } as const;
  const [dot, text, label] = map[status];
  return (
    <span className={`inline-flex items-center gap-1.5 text-sm font-medium ${text}`}>
      <span className={`h-2 w-2 rounded-full ${dot}`} aria-hidden />
      {label}
    </span>
  );
}

function NoticeBar({ notice, onClose }: { notice: NonNullable<Notice>; onClose?: () => void }) {
  return (
    <div
      role="status"
      className={`flex items-start justify-between gap-3 rounded-md px-4 py-3 text-sm ${notice.ok ? 'bg-brand-50 text-brand-900' : 'bg-red-50 text-red-800'}`}
    >
      <span>{notice.text}</span>
      {onClose && (
        <button onClick={onClose} className="shrink-0 opacity-60 hover:opacity-100" aria-label="Dismiss">
          ✕
        </button>
      )}
    </div>
  );
}

function EmptyState({ title, text, action }: { title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed bg-white px-6 py-12 text-center">
      <h3 className="font-semibold">{title}</h3>
      <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">{text}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

function SourceTag({ mode }: { mode?: 'mock' | 'real' }) {
  if (!mode) return null;
  return mode === 'mock' ? (
    <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 align-middle text-[11px] font-medium text-amber-800">Mock</span>
  ) : (
    <span className="ml-2 rounded bg-brand-50 px-1.5 py-0.5 align-middle text-[11px] font-medium text-brand-700">Real</span>
  );
}

function DeviceList({ devices, selectedId, onSelect, mode }: { devices: Device[]; selectedId: number | null; onSelect: (id: number) => void; mode?: 'mock' | 'real' }) {
  return (
    <div className="overflow-hidden rounded-lg border bg-white">
      <table className="w-full text-left text-sm">
        <thead className="border-b bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-4 py-3 font-medium">Device</th>
            <th className="hidden px-4 py-3 font-medium sm:table-cell">Address</th>
            <th className="px-4 py-3 font-medium">Status</th>
            <th className="hidden px-4 py-3 font-medium md:table-cell">Last sync</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {devices.map((d) => (
            <tr
              key={d.id}
              onClick={() => onSelect(d.id)}
              className={`cursor-pointer ${d.id === selectedId ? 'bg-brand-50/60' : 'hover:bg-slate-50'}`}
              aria-selected={d.id === selectedId}
            >
              <td className="px-4 py-3">
                <div className="font-medium text-slate-900">
                  {d.name}
                  <SourceTag mode={mode} />
                </div>
                <div className="text-xs text-slate-500">
                  {d.location || 'No location'}
                  {!d.isActive && ' · paused'}
                  <span className="sm:hidden"> · {d.ipAddress}:{d.port}</span>
                </div>
              </td>
              <td className="hidden px-4 py-3 font-mono text-xs text-slate-700 sm:table-cell">
                {d.ipAddress}:{d.port}
              </td>
              <td className="px-4 py-3">
                <StatusPill status={d.status} />
              </td>
              <td className="hidden px-4 py-3 text-slate-600 md:table-cell">{fmtDate(d.lastSyncAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ------------------------------------------------------------------ detail

type Tab = 'employees' | 'punches' | 'history';

function DeviceDetail(props: {
  device: Device;
  token: string;
  canManage: boolean;
  isAdmin: boolean;
  onEdit: () => void;
  onChanged: () => void;
  onNotice: (n: Notice) => void;
}) {
  const { device: d, token, canManage, isAdmin, onEdit, onChanged, onNotice } = props;
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>(canManage ? 'employees' : 'punches');

  const action = useMutation({
    mutationFn: ({ path, method }: { path: string; method?: string; label: string }) =>
      api<ActionResult>(`/devices/${d.id}${path}`, { token, method: method ?? 'POST' }),
    onSuccess: (r, v) => {
      onNotice({ ok: r.success, text: `${v.label}: ${r.message}` });
      onChanged();
      qc.invalidateQueries({ queryKey: ['device-logs', d.id] });
      qc.invalidateQueries({ queryKey: ['device-punches', d.id] });
      qc.invalidateQueries({ queryKey: ['device-users', d.id] });
      if (v.path === '/users/import') {
        qc.invalidateQueries({ queryKey: ['enrollable-users'] });
        qc.invalidateQueries({ queryKey: ['employees'] });
        qc.invalidateQueries({ queryKey: ['users'] });
      }
    },
    onError: (e, v) => onNotice({ ok: false, text: `${v.label}: ${e instanceof ApiError ? e.message : 'failed'}` }),
  });

  const remove = useMutation({
    mutationFn: () => api<ActionResult>(`/devices/${d.id}`, { token, method: 'DELETE' }),
    onSuccess: (r) => {
      onNotice({ ok: true, text: r.message });
      onChanged();
    },
    onError: (e) => onNotice({ ok: false, text: e instanceof ApiError ? e.message : 'Could not remove the device' }),
  });

  const run = (label: string, path: string, method?: string) => action.mutate({ label, path, method });
  const busy = action.isPending || remove.isPending;

  return (
    <section className="rounded-lg border bg-white">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b p-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="truncate text-lg font-semibold">{d.name}</h3>
            <StatusPill status={d.status} />
          </div>
          <p className="mt-0.5 text-sm text-slate-500">
            <span className="font-mono">{d.ipAddress}:{d.port}</span>
            {d.location && ` · ${d.location}`}
          </p>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <button className={btnPrimary} disabled={busy} onClick={() => run('Test connection', '/test')}>
              {action.isPending && action.variables?.label === 'Test connection' ? 'Testing…' : 'Test connection'}
            </button>
            <button className={btnSecondary} disabled={busy} onClick={() => run('Sync from device', '/sync')}>
              {action.isPending && action.variables?.label === 'Sync from device' ? 'Syncing…' : 'Sync from device'}
            </button>
            <button className={btnSecondary} disabled={busy} onClick={() => run('Sync device time', '/sync-time')}>
              Sync time
            </button>
            <button
              className={btnSecondary}
              disabled={busy}
              onClick={() => window.confirm(`Restart "${d.name}"? It will be offline for about a minute.`) && run('Restart', '/restart')}
            >
              Restart
            </button>
            <button className={btnSecondary} disabled={busy} onClick={onEdit}>
              Edit
            </button>
            {isAdmin && (
              <button
                className={btnDanger}
                disabled={busy}
                onClick={() => window.confirm(`Remove device "${d.name}"? Punches already pulled are kept.`) && remove.mutate()}
              >
                Remove
              </button>
            )}
          </div>
        )}
      </div>

      {d.lastError && (
        <div className="border-b bg-red-50 px-5 py-2.5 text-sm text-red-800">
          {d.status === 'OFFLINE' ? 'Cannot reach the device: ' : 'Last error: '}
          {d.lastError}
        </div>
      )}
      {hasMockInfo(d) && (
        <div className="border-b bg-amber-50 px-5 py-2.5 text-sm text-amber-900">
          The model and serial below were saved in mock mode. Press Test connection to read them from the real device.
        </div>
      )}

      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-b p-5 text-sm md:grid-cols-4">
        <Info label="Model" value={d.deviceModel} />
        <Info label="Serial number" value={d.serialNumber} />
        <Info label="Firmware" value={d.firmware} />
        <Info label="Users / punches on device" value={d.userCount === null ? null : `${d.userCount} / ${d.logCount ?? 0}`} />
        <Info label="Last seen" value={fmtDate(d.lastSeenAt)} />
        <Info label="Last sync" value={fmtDate(d.lastSyncAt)} />
        <Info label="Automatic pull" value={d.isActive ? 'On' : 'Paused'} />
      </dl>

      <div className="flex gap-1 overflow-x-auto whitespace-nowrap border-b px-3" role="tablist">
        {(canManage ? (['employees', 'punches', 'history'] as Tab[]) : (['punches', 'history'] as Tab[])).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`-mb-px border-b-2 px-3 py-3 text-sm font-medium ${tab === t ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
          >
            {{ employees: 'Employees on device', punches: 'Punches', history: 'Sync history' }[t]}
          </button>
        ))}
      </div>

      <div className="p-5">
        {tab === 'employees' && canManage && <EmployeesTab device={d} token={token} run={run} busy={busy} onRead={onChanged} />}
        {tab === 'punches' && <PunchesTab device={d} token={token} />}
        {tab === 'history' && <HistoryTab device={d} token={token} />}
      </div>
    </section>
  );
}

function Info({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="min-w-0">
      <dt className="text-slate-500">{label}</dt>
      <dd className="mt-0.5 truncate font-medium text-slate-800">{value ?? '—'}</dd>
    </div>
  );
}

function EmployeesTab({
  device,
  token,
  run,
  busy,
  onRead,
}: {
  device: Device;
  token: string;
  run: (label: string, path: string, method?: string) => void;
  busy: boolean;
  onRead: () => void;
}) {
  const users = useQuery({
    queryKey: ['enrollable-users'],
    queryFn: () => api<EnrollableUser[]>('/devices/enrollable-users', { token }),
  });
  const onDevice = useQuery({
    queryKey: ['device-users', device.id],
    queryFn: () => api<ActionResult<DeviceUser[]>>(`/devices/${device.id}/users`, { token }),
  });
  const enrolled = new Set((Array.isArray(onDevice.data?.data) ? onDevice.data!.data! : []).map((u) => normDeviceId(u.userId)));
  // people stored on the terminal who are not employees in HRM yet (so they have no login)
  const known = new Set((Array.isArray(users.data) ? users.data : []).flatMap((u) => [normDeviceId(u.deviceUserId), normDeviceId(u.employeeId)]));
  const notInHrm = users.data && Array.isArray(onDevice.data?.data) ? onDevice.data!.data!.filter((u) => !known.has(normDeviceId(u.userId))) : [];
  // reading the device also refreshes its online/offline status
  useEffect(() => {
    if (onDevice.dataUpdatedAt) onRead();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onDevice.dataUpdatedAt]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          Send employees to the device, then enroll their fingerprint or face on the terminal itself.
          {onDevice.data && !onDevice.data.success && <span className="ml-1 text-red-700">Could not read the device: {onDevice.data.message}</span>}
        </p>
        <button className={btnPrimary} disabled={busy} onClick={() => run('Bulk sync employees', '/users/push-all')}>
          Send all employees
        </button>
      </div>
      {notInHrm.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p>
            <strong>{notInHrm.length}</strong> {notInHrm.length === 1 ? 'person is' : 'people are'} on this device but not employees in HRM, so they cannot sign in
            (e.g. {notInHrm.slice(0, 3).map((u) => `${u.userId} ${u.name ?? ''}`.trim()).join(', ')}). Importing creates each employee with a login:
            username and first password = their device user ID. Nothing is changed on the device.
          </p>
          <button
            className={btnPrimary}
            disabled={busy}
            onClick={() => window.confirm(`Import ${notInHrm.length} people from the device as employees?`) && run('Import from device', '/users/import')}
          >
            Import {notInHrm.length} from device
          </button>
        </div>
      )}
      {users.isPending ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">Employee</th>
                <th className="px-4 py-2.5 font-medium">Employee ID</th>
                <th className="px-4 py-2.5 font-medium">On device</th>
                <th className="px-4 py-2.5 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {(Array.isArray(users.data) ? users.data : []).map((u) => {
                const on = enrolled.has(normDeviceId(u.deviceUserId ?? u.employeeId));
                return (
                  <tr key={u.id}>
                    <td className="px-4 py-2.5 font-medium">{u.name}</td>
                    <td className="px-4 py-2.5 font-mono text-xs">{u.employeeId}{u.deviceUserId && u.deviceUserId !== u.employeeId && <span className="text-slate-500"> (device {u.deviceUserId})</span>}</td>
                    <td className="px-4 py-2.5">
                      {onDevice.isPending ? '…' : on ? <span className="text-brand-700">Yes</span> : <span className="text-slate-400">No</span>}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex justify-end gap-2">
                        <button className={btnSecondary} disabled={busy} onClick={() => run('Push employee', `/users/${u.id}/push`)}>
                          {on ? 'Update' : 'Send'}
                        </button>
                        {on && (
                          <>
                            <button
                              className={btnSecondary}
                              disabled={busy}
                              onClick={() => window.confirm(`Clear fingerprint templates for ${u.name}?`) && run('Clear templates', `/users/${u.id}/clear-templates`)}
                            >
                              Clear prints
                            </button>
                            <button
                              className={btnDanger}
                              disabled={busy}
                              onClick={() => window.confirm(`Delete ${u.name} from the device?`) && run('Delete from device', `/users/${u.id}`, 'DELETE')}
                            >
                              Delete
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function PunchesTab({ device, token }: { device: Device; token: string }) {
  const q = useQuery({
    queryKey: ['device-punches', device.id],
    queryFn: () => api<PunchRow[]>(`/devices/${device.id}/punches?take=100`, { token }),
  });
  if (q.isPending) return <p className="text-sm text-slate-500">Loading…</p>;
  if (!Array.isArray(q.data) || q.data.length === 0) return <p className="text-sm text-slate-500">No punches pulled yet. Use “Sync from device”.</p>;
  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full min-w-[480px] text-left text-sm">
        <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-4 py-2.5 font-medium">Time</th>
            <th className="px-4 py-2.5 font-medium">Device user ID</th>
            <th className="px-4 py-2.5 font-medium">Employee</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {q.data.map((p) => (
            <tr key={p.id}>
              <td className="px-4 py-2.5">{new Date(p.punchTime).toLocaleString()}</td>
              <td className="px-4 py-2.5 font-mono text-xs">{p.deviceUserId}</td>
              <td className="px-4 py-2.5">{p.user?.name ?? <span className="text-amber-700">Not matched</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function HistoryTab({ device, token }: { device: Device; token: string }) {
  const q = useQuery({
    queryKey: ['device-logs', device.id],
    queryFn: () => api<DeviceLogRow[]>(`/devices/${device.id}/logs?take=50`, { token }),
  });
  if (q.isPending) return <p className="text-sm text-slate-500">Loading…</p>;
  if (!Array.isArray(q.data) || q.data.length === 0) return <p className="text-sm text-slate-500">No activity yet.</p>;
  return (
    <ul className="divide-y rounded-md border text-sm">
      {q.data.map((l) => (
        <li key={l.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 px-4 py-3">
          <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${l.success ? 'bg-brand-500' : 'bg-red-500'}`} aria-label={l.success ? 'Succeeded' : 'Failed'} />
          <div className="min-w-0 flex-1">
            <div className="font-medium">
              {ACTION_LABELS[l.action] ?? l.action}
              {l.records != null && <span className="ml-2 font-normal text-slate-500">({l.records})</span>}
            </div>
            <div className="text-slate-600">{l.message}</div>
          </div>
          <div className="text-right text-xs text-slate-500">
            {new Date(l.createdAt).toLocaleString()}
            <br />
            {l.automatic ? 'Automatic' : l.triggeredBy?.name ?? ''}
          </div>
        </li>
      ))}
    </ul>
  );
}

// ------------------------------------------------------------------ form

function DeviceForm({
  token,
  device,
  onClose,
  onSaved,
}: {
  token: string;
  device: Device | null;
  onClose: () => void;
  onSaved: (d: Device, created: boolean) => void | Promise<void>;
}) {
  const [name, setName] = useState(device?.name ?? '');
  const [ipAddress, setIp] = useState(device?.ipAddress ?? '');
  const [port, setPort] = useState(String(device?.port ?? 4370));
  const [location, setLocation] = useState(device?.location ?? '');
  const [isActive, setActive] = useState(device?.isActive ?? true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const body = { name, ipAddress, port: Number(port), location, isActive };
      const saved = device
        ? await api<Device>(`/devices/${device.id}`, { token, method: 'PATCH', body })
        : await api<Device>('/devices', { token, body });
      await onSaved(saved, !device);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  const input = 'mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-normal outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100';
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="device-form-title">
      <div className="absolute inset-0 bg-slate-900/40" onClick={onClose} />
      <form onSubmit={submit} className="relative w-full max-w-md rounded-lg bg-white p-6 shadow-xl">
        <h2 id="device-form-title" className="text-lg font-semibold">
          {device ? 'Edit device' : 'Add device'}
        </h2>
        <div className="mt-4 grid gap-4 text-sm">
          <label className="block font-medium">
            Name
            <input required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Main entrance" className={input} />
          </label>
          <div className="grid grid-cols-[1fr_110px] gap-3">
            <label className="block font-medium">
              IP address
              <input required value={ipAddress} onChange={(e) => setIp(e.target.value)} placeholder="192.168.1.201" inputMode="decimal" className={`${input} font-mono`} />
            </label>
            <label className="block font-medium">
              Port
              <input required type="number" min={1} max={65535} value={port} onChange={(e) => setPort(e.target.value)} className={`${input} font-mono`} />
            </label>
          </div>
          <p className="-mt-2 text-xs text-slate-500">
            On the terminal: Menu &gt; COMM &gt; Ethernet shows the IP address; the port (PC connection) is usually 4370. This computer must be on the same network.
          </p>
          <label className="block font-medium">
            Location (optional)
            <input maxLength={100} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. Ground floor, OPD" className={input} />
          </label>
          <label className="flex items-center gap-2 font-medium">
            <input type="checkbox" checked={isActive} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4 accent-brand-600" />
            Include in automatic pull and status checks
          </label>
          {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-red-700">{error}</p>}
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>
            Cancel
          </button>
          <button className={btnPrimary} disabled={busy}>
            {busy ? 'Saving…' : device ? 'Save' : 'Add device'}
          </button>
        </div>
      </form>
    </div>
  );
}
