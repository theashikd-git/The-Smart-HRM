'use client';
import { useState } from 'react';
import { btnSecondary } from '@/components/ui';

/** Shown once after adding an employee or resetting a password. */
/** employeeId is the sign-in name: the Employee ID, or the email for HR/Admin (adminLogin). */
export function TempPassword({ name, employeeId, password, adminLogin }: { name: string; employeeId: string; password: string; adminLogin?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      <p className="font-semibold">Temporary password for {name}</p>
      <p className="mt-1">
        Give these to the employee. They sign in on the <strong>{adminLogin ? 'Administrator Login' : 'Employee Login'}</strong> tab and must set their own password first. This password is shown only once.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <code className="rounded bg-white px-3 py-1.5 font-mono text-base ring-1 ring-amber-200">
          {employeeId} / {password}
        </code>
        <button
          type="button"
          className={btnSecondary}
          onClick={() => {
            navigator.clipboard?.writeText(password).then(() => setCopied(true)).catch(() => undefined);
          }}
        >
          {copied ? 'Copied' : 'Copy password'}
        </button>
      </div>
    </div>
  );
}
