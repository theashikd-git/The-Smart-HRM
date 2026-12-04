'use client';
import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/store/auth';
import { usePermissions } from '@/lib/permissions';
import { Company, DAYS, Department, Designation, Employee, Ref } from '@/lib/hr';
import { Badge, btnDanger, btnPrimary, btnSecondary, EmptyState, errText, Field, inputCls, Modal, Notice, NoticeBar, PageHeader, Tabs } from '@/components/ui';

type Tab = 'departments' | 'designations' | 'company';

export default function OrganizationPage() {
  const { token, user } = useAuth();
  const [tab, setTab] = useState<Tab>('departments');
  const [notice, setNotice] = useState<Notice>(null);
  const { can } = usePermissions();
  const canManage = can('organization.manage');

  return (
    <div className="space-y-5">
      <PageHeader title="Organization" text="Departments, the designations each department offers, and the hospital profile." />
      {notice && <NoticeBar notice={notice} onClose={() => setNotice(null)} />}
      <div className="rounded-lg border bg-white">
        <div className="px-3">
          <Tabs
            tabs={[
              { id: 'departments', label: 'Departments' },
              { id: 'designations', label: 'Designations' },
              { id: 'company', label: 'Company' },
            ]}
            value={tab}
            onChange={(t) => { setTab(t); setNotice(null); }}
          />
        </div>
        <div className="p-5">
          {tab === 'departments' && <Departments token={token!} canManage={canManage} onNotice={setNotice} />}
          {tab === 'designations' && <Designations token={token!} canManage={canManage} onNotice={setNotice} />}
          {tab === 'company' && <CompanyForm token={token!} canEdit={can('company.edit')} onNotice={setNotice} />}
        </div>
      </div>
    </div>
  );
}

function Checklist({ options, value, onChange, empty }: { options: Ref[]; value: number[]; onChange: (v: number[]) => void; empty: string }) {
  if (!options.length) return <p className="mt-1 text-sm font-normal text-slate-500">{empty}</p>;
  return (
    <div className="mt-1 grid max-h-48 gap-1 overflow-y-auto rounded-md border p-2 sm:grid-cols-2">
      {options.map((o) => (
        <label key={o.id} className="flex items-center gap-2 rounded px-2 py-1 text-sm font-normal hover:bg-slate-50">
          <input
            type="checkbox"
            className="h-4 w-4 accent-brand-600"
            checked={value.includes(o.id)}
            onChange={(e) => onChange(e.target.checked ? [...value, o.id] : value.filter((x) => x !== o.id))}
          />
          {o.name}
        </label>
      ))}
    </div>
  );
}

// ------------------------------------------------------------ departments

function Departments({ token, canManage, onNotice }: { token: string; canManage: boolean; onNotice: (n: Notice) => void }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Department | 'new' | null>(null);
  const list = useQuery({ queryKey: ['departments'], queryFn: () => api<Department[]>('/departments', { token }) });
  const desigs = useQuery({ queryKey: ['designations'], queryFn: () => api<Designation[]>('/designations', { token }) });
  const del = useMutation({
    mutationFn: (d: Department) => api<{ message: string }>(`/departments/${d.id}`, { token, method: 'DELETE' }),
    onSuccess: (r) => { onNotice({ ok: true, text: r.message }); qc.invalidateQueries({ queryKey: ['departments'] }); qc.invalidateQueries({ queryKey: ['designations'] }); },
    onError: (e) => onNotice({ ok: false, text: errText(e) }),
  });
  const rows = Array.isArray(list.data) ? list.data : [];

  return (
    <div className="space-y-4">
      {canManage && (
        <div className="flex justify-end">
          <button className={btnPrimary} onClick={() => setEditing('new')}>+ Add department</button>
        </div>
      )}
      {list.isError ? (
        <NoticeBar notice={{ ok: false, text: errText(list.error) }} />
      ) : list.isPending ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : rows.length === 0 ? (
        <EmptyState title="No departments yet" text="Add departments such as Emergency, OPD or Nursing, and choose the designations each one uses." />
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">Department</th>
                <th className="px-4 py-2.5 font-medium">Head</th>
                <th className="px-4 py-2.5 font-medium">Designations</th>
                <th className="px-4 py-2.5 font-medium">Employees</th>
                {canManage && <th className="px-4 py-2.5 text-right font-medium">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((d) => (
                <tr key={d.id}>
                  <td className="px-4 py-3">
                    <div className="font-medium">
                      {d.name} {d.code && <span className="ml-1 font-mono text-xs text-slate-500">{d.code}</span>}
                    </div>
                    {!d.isActive && <Badge tone="amber">Inactive</Badge>}
                    {d.description && <div className="text-xs text-slate-500">{d.description}</div>}
                  </td>
                  <td className="px-4 py-3 text-slate-700">{d.manager ? `${d.manager.user.name} (${d.manager.user.employeeId})` : '—'}</td>
                  <td className="px-4 py-3 text-slate-700">{d.designations.map((x) => x.name).join(', ') || '—'}</td>
                  <td className="px-4 py-3">{d._count.employees}</td>
                  {canManage && (
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2">
                        <button className={btnSecondary} onClick={() => setEditing(d)}>Edit</button>
                        <button className={btnDanger} disabled={del.isPending} onClick={() => window.confirm(`Delete department "${d.name}"?`) && del.mutate(d)}>Delete</button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <DepartmentForm
          token={token}
          dept={editing === 'new' ? null : editing}
          designations={(desigs.data ?? []).map((d) => ({ id: d.id, name: d.name }))}
          onClose={() => setEditing(null)}
          onSaved={(d) => {
            setEditing(null);
            onNotice({ ok: true, text: `Department "${d.name}" saved.` });
            qc.invalidateQueries({ queryKey: ['departments'] });
            qc.invalidateQueries({ queryKey: ['designations'] });
          }}
        />
      )}
    </div>
  );
}

function DepartmentForm({ token, dept, designations, onClose, onSaved }: { token: string; dept: Department | null; designations: Ref[]; onClose: () => void; onSaved: (d: Department) => void }) {
  const [name, setName] = useState(dept?.name ?? '');
  const [code, setCode] = useState(dept?.code ?? '');
  const [description, setDescription] = useState(dept?.description ?? '');
  const [isActive, setActive] = useState(dept?.isActive ?? true);
  const [ids, setIds] = useState<number[]>(dept?.designations.map((d) => d.id) ?? []);
  const [managerId, setManagerId] = useState(dept?.managerId ? String(dept.managerId) : '');
  const people = useQuery({ queryKey: ['employees', 'all-active'], queryFn: () => api<Employee[]>('/employees?status=ACTIVE', { token }) });
  const heads = (Array.isArray(people.data) ? people.data : []).filter((p) => p.role !== 'EMPLOYEE' || p.departmentId === dept?.id);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = { name, code: code || (dept ? null : undefined), description: description || (dept ? null : undefined), isActive, designationIds: ids, managerId: managerId ? Number(managerId) : (dept ? null : undefined) };
      onSaved(dept ? await api<Department>(`/departments/${dept.id}`, { token, method: 'PATCH', body }) : await api<Department>('/departments', { token, body }));
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={dept ? 'Edit department' : 'Add department'} onClose={onClose} wide>
      <form onSubmit={submit} className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
          <Field label="Name *"><input required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} className={inputCls} /></Field>
          <Field label="Code"><input maxLength={20} value={code} onChange={(e) => setCode(e.target.value)} className={inputCls} /></Field>
        </div>
        <Field label="Description"><input maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} className={inputCls} /></Field>
        <Field label="Department head">
          <select value={managerId} onChange={(e) => setManagerId(e.target.value)} className={inputCls}>
            <option value="">No head assigned</option>
            {heads.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.employeeId}){p.department ? ` · ${p.department.name}` : ''}</option>)}
            {dept?.manager && !heads.some((p) => p.id === dept.managerId) && <option value={dept.manager.id}>{dept.manager.user.name} ({dept.manager.user.employeeId})</option>}
          </select>
        </Field>
        <div className="text-sm font-medium">
          Designations in this department
          <Checklist options={designations} value={ids} onChange={setIds} empty="No designations yet. Add them on the Designations tab first." />
        </div>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={isActive} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4 accent-brand-600" /> Active
        </label>
        {error && <NoticeBar notice={{ ok: false, text: error }} />}
        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>Cancel</button>
          <button className={btnPrimary} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  );
}

// ----------------------------------------------------------- designations

function Designations({ token, canManage, onNotice }: { token: string; canManage: boolean; onNotice: (n: Notice) => void }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Designation | 'new' | null>(null);
  const list = useQuery({ queryKey: ['designations'], queryFn: () => api<Designation[]>('/designations', { token }) });
  const depts = useQuery({ queryKey: ['departments'], queryFn: () => api<Department[]>('/departments', { token }) });
  const del = useMutation({
    mutationFn: (d: Designation) => api<{ message: string }>(`/designations/${d.id}`, { token, method: 'DELETE' }),
    onSuccess: (r) => { onNotice({ ok: true, text: r.message }); qc.invalidateQueries({ queryKey: ['designations'] }); qc.invalidateQueries({ queryKey: ['departments'] }); },
    onError: (e) => onNotice({ ok: false, text: errText(e) }),
  });
  const rows = Array.isArray(list.data) ? list.data : [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">Designations are shared: one designation (e.g. Staff Nurse) can be used by several departments.</p>
        {canManage && <button className={btnPrimary} onClick={() => setEditing('new')}>+ Add designation</button>}
      </div>
      {list.isError ? (
        <NoticeBar notice={{ ok: false, text: errText(list.error) }} />
      ) : list.isPending ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : rows.length === 0 ? (
        <EmptyState title="No designations yet" text="Add designations such as Doctor, Staff Nurse or Ward Boy." />
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">Designation</th>
                <th className="px-4 py-2.5 font-medium">Used in departments</th>
                <th className="px-4 py-2.5 font-medium">Employees</th>
                {canManage && <th className="px-4 py-2.5 text-right font-medium">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((d) => (
                <tr key={d.id}>
                  <td className="px-4 py-3">
                    <div className="font-medium">{d.name}</div>
                    {!d.isActive && <Badge tone="amber">Inactive</Badge>}
                  </td>
                  <td className="px-4 py-3 text-slate-700">{d.departments.map((x) => x.name).join(', ') || '—'}</td>
                  <td className="px-4 py-3">{d._count.employees}</td>
                  {canManage && (
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2">
                        <button className={btnSecondary} onClick={() => setEditing(d)}>Edit</button>
                        <button className={btnDanger} disabled={del.isPending} onClick={() => window.confirm(`Delete designation "${d.name}"?`) && del.mutate(d)}>Delete</button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <DesignationForm
          token={token}
          desig={editing === 'new' ? null : editing}
          departments={(depts.data ?? []).map((d) => ({ id: d.id, name: d.name }))}
          onClose={() => setEditing(null)}
          onSaved={(d) => {
            setEditing(null);
            onNotice({ ok: true, text: `Designation "${d.name}" saved.` });
            qc.invalidateQueries({ queryKey: ['designations'] });
            qc.invalidateQueries({ queryKey: ['departments'] });
          }}
        />
      )}
    </div>
  );
}

function DesignationForm({ token, desig, departments, onClose, onSaved }: { token: string; desig: Designation | null; departments: Ref[]; onClose: () => void; onSaved: (d: Designation) => void }) {
  const [name, setName] = useState(desig?.name ?? '');
  const [description, setDescription] = useState(desig?.description ?? '');
  const [isActive, setActive] = useState(desig?.isActive ?? true);
  const [ids, setIds] = useState<number[]>(desig?.departments.map((d) => d.id) ?? []);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = { name, description: description || (desig ? null : undefined), isActive, departmentIds: ids };
      onSaved(desig ? await api<Designation>(`/designations/${desig.id}`, { token, method: 'PATCH', body }) : await api<Designation>('/designations', { token, body }));
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={desig ? 'Edit designation' : 'Add designation'} onClose={onClose} wide>
      <form onSubmit={submit} className="grid gap-4">
        <Field label="Name *"><input required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} className={inputCls} /></Field>
        <Field label="Description"><input maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} className={inputCls} /></Field>
        <div className="text-sm font-medium">
          Departments that use it
          <Checklist options={departments} value={ids} onChange={setIds} empty="No departments yet." />
        </div>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={isActive} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4 accent-brand-600" /> Active
        </label>
        {error && <NoticeBar notice={{ ok: false, text: error }} />}
        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onClose}>Cancel</button>
          <button className={btnPrimary} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- company

function CompanyForm({ token, canEdit, onNotice }: { token: string; canEdit: boolean; onNotice: (n: Notice) => void }) {
  const q = useQuery({ queryKey: ['company'], queryFn: () => api<Company>('/company', { token }) });
  if (q.isError) return <NoticeBar notice={{ ok: false, text: errText(q.error) }} />;
  if (!q.data) return <p className="text-sm text-slate-500">Loading…</p>;
  return <CompanyEditor key={JSON.stringify(q.data)} token={token} company={q.data} canEdit={canEdit} onNotice={onNotice} />;
}

function CompanyEditor({ token, company, canEdit, onNotice }: { token: string; company: Company; canEdit: boolean; onNotice: (n: Notice) => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    name: company.name, code: company.code ?? '', address: company.address ?? '', phone: company.phone ?? '', email: company.email ?? '', website: company.website ?? '',
    timeZone: company.timeZone ?? '', officeStart: company.officeStart ?? '', officeEnd: company.officeEnd ?? '',
  });
  const [days, setDays] = useState<number[]>(company.workingDays ?? []);
  const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/company', { token, method: 'PUT', body: { ...f, workingDays: [...days].sort() } });
      onNotice({ ok: true, text: 'Company profile saved.' });
      qc.invalidateQueries({ queryKey: ['company'] });
    } catch (err) {
      onNotice({ ok: false, text: errText(err) });
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="grid max-w-2xl gap-4 sm:grid-cols-2">
      <Field label="Hospital name *" className="sm:col-span-2"><input required disabled={!canEdit} value={f.name} onChange={set('name')} className={inputCls} /></Field>
      <Field label="Hospital code"><input disabled={!canEdit} maxLength={20} value={f.code} onChange={set('code')} className={inputCls} /></Field>
      <Field label="Time zone">
        <input disabled={!canEdit} list="tz-list" placeholder="e.g. Asia/Dhaka" value={f.timeZone} onChange={set('timeZone')} className={inputCls} />
        <datalist id="tz-list">{zones.map((z) => <option key={z} value={z} />)}</datalist>
      </Field>
      <Field label="Office starts"><input type="time" disabled={!canEdit} value={f.officeStart} onChange={set('officeStart')} className={inputCls} /></Field>
      <Field label="Office ends"><input type="time" disabled={!canEdit} value={f.officeEnd} onChange={set('officeEnd')} className={inputCls} /></Field>
      <div className="text-sm font-medium sm:col-span-2">
        Working days
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {DAYS.map((d, i) => {
            const on = days.includes(i);
            return (
              <button key={d} type="button" disabled={!canEdit} aria-pressed={on}
                onClick={() => setDays((p) => (on ? p.filter((x) => x !== i) : [...p, i]))}
                className={`rounded-md border px-3 py-1.5 text-sm ${on ? 'border-brand-600 bg-brand-50 text-brand-700' : 'bg-white text-slate-600'} disabled:opacity-60`}>
                {d}
              </button>
            );
          })}
        </div>
      </div>
      <Field label="Address" className="sm:col-span-2"><input disabled={!canEdit} value={f.address} onChange={set('address')} className={inputCls} /></Field>
      <Field label="Phone"><input disabled={!canEdit} value={f.phone} onChange={set('phone')} className={inputCls} /></Field>
      <Field label="Email"><input type="email" disabled={!canEdit} value={f.email} onChange={set('email')} className={inputCls} /></Field>
      <Field label="Website" className="sm:col-span-2"><input disabled={!canEdit} value={f.website} onChange={set('website')} className={inputCls} /></Field>
      {canEdit ? (
        <div><button className={btnPrimary} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></div>
      ) : (
        <p className="text-sm text-slate-500 sm:col-span-2">Only an Administrator can change the company profile.</p>
      )}
    </form>
  );
}
