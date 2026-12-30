import { useState } from 'react';
import { Users, Crown, User as UserIcon, Copy, Check, RefreshCw } from 'lucide-react';
import { formatTimeAgo } from '../lib/api';
import type { MemberInfo, TenantInfo, UserInfo } from '../types';

interface Props {
  user: UserInfo;
  tenant: TenantInfo;
  members: MemberInfo[];
  onRotateInvite: () => Promise<void>;
}

export function MembersPanel({ user, tenant, members, onRotateInvite }: Props) {
  const [copied, setCopied] = useState(false);
  const [rotating, setRotating] = useState(false);

  async function handleCopy() {
    if (!tenant.inviteCode) return;
    await navigator.clipboard.writeText(tenant.inviteCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="space-y-5">
      {user.role === 'owner' && tenant.inviteCode && (
        <div className="card p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Tenant Invite Code</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Share this code with members so they can join <span className="font-semibold text-slate-700">{tenant.name}</span>.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-base font-bold tracking-widest px-4 py-2 rounded-xl bg-slate-100 border border-slate-200 text-slate-900">
              {tenant.inviteCode}
            </span>
            <button
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              onClick={async () => {
                setRotating(true);
                try {
                  await onRotateInvite();
                } finally {
                  setRotating(false);
                }
              }}
              disabled={rotating}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold transition"
            >
              <RefreshCw className={`w-4 h-4 ${rotating ? 'animate-spin' : ''}`} />
              Rotate
            </button>
          </div>
        </div>
      )}

      <div className="card overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Workspace Members ({members.length})
            </h2>
            <p className="text-xs text-slate-500">
              Owners manage the invite code and can delete any file. Members can upload, preview, share, restore, and delete their own files.
            </p>
          </div>
        </div>

        <ul className="divide-y divide-slate-100">
          {members.map((m) => (
            <li key={m.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-full bg-slate-100 flex items-center justify-center text-slate-600 shrink-0">
                  {m.role === 'owner' ? (
                    <Crown className="w-4 h-4 text-amber-500" />
                  ) : (
                    <UserIcon className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 truncate">
                    {m.fullName}
                  </div>
                  <div className="text-xs text-slate-500 truncate">{m.email}</div>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span
                  className={`text-[11px] font-semibold capitalize px-2.5 py-1 rounded-full border ${
                    m.role === 'owner'
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}
                >
                  {m.role}
                </span>
                <span className="text-xs text-slate-400 hidden sm:inline">
                  {formatTimeAgo(m.createdAt)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
