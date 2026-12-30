import React, { useState } from 'react';
import {
  Cloud,
  FolderOpen,
  Activity,
  BarChart3,
  Users,
  Copy,
  Check,
  RefreshCw,
  LogOut,
  Crown,
  User as UserIcon,
} from 'lucide-react';
import type { TenantInfo, UserInfo } from '../types';

export type NavTab = 'files' | 'analytics' | 'activity' | 'members';

interface Props {
  user: UserInfo;
  tenant: TenantInfo;
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onRotateInvite: () => Promise<void>;
  onLogout: () => void;
}

const NAV_ITEMS: { id: NavTab; label: string; icon: React.ReactNode }[] = [
  { id: 'files', label: 'Files Vault', icon: <FolderOpen className="w-4 h-4" /> },
  { id: 'analytics', label: 'Usage Chart', icon: <BarChart3 className="w-4 h-4" /> },
  { id: 'activity', label: 'Activity Log', icon: <Activity className="w-4 h-4" /> },
  { id: 'members', label: 'Members', icon: <Users className="w-4 h-4" /> },
];

export function Sidebar({
  user,
  tenant,
  activeTab,
  onSelectTab,
  onRotateInvite,
  onLogout,
}: Props) {
  const [copied, setCopied] = useState(false);
  const [rotating, setRotating] = useState(false);

  async function handleCopy() {
    if (!tenant.inviteCode) return;
    await navigator.clipboard.writeText(tenant.inviteCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  async function handleRotate() {
    setRotating(true);
    try {
      await onRotateInvite();
    } finally {
      setRotating(false);
    }
  }

  return (
    <aside className="w-full lg:w-64 lg:min-h-screen bg-white border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col justify-between shrink-0">
      <div>
        {/* Brand */}
        <div className="px-5 py-5 flex items-center gap-3 border-b border-slate-100">
          <div className="w-9 h-9 rounded-xl bg-indigo-600 flex items-center justify-center shadow-sm">
            <Cloud className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-slate-900 leading-tight">CampusDrive</div>
            <div className="text-[11px] text-slate-500 truncate">{tenant.name}</div>
          </div>
        </div>

        {/* Navigation */}
        <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onSelectTab(item.id)}
                className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition whitespace-nowrap ${
                  active
                    ? 'bg-indigo-50 text-indigo-700'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Owner Invite Code Box */}
        {user.role === 'owner' && tenant.inviteCode && (
          <div className="mx-3 mt-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200 hidden lg:block">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
              <span>Invite Code</span>
              <button
                onClick={handleRotate}
                disabled={rotating}
                title="Generate a new invite code"
                className="text-slate-400 hover:text-indigo-600 transition"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${rotating ? 'animate-spin' : ''}`} />
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-2.5 py-2">
              <span className="font-mono text-sm font-bold tracking-widest text-slate-800">
                {tenant.inviteCode}
              </span>
              <button
                onClick={handleCopy}
                className="text-slate-500 hover:text-indigo-600 transition"
                title="Copy invite code"
              >
                {copied ? (
                  <Check className="w-4 h-4 text-emerald-600" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
              </button>
            </div>
            <p className="text-[11px] text-slate-500 mt-1.5">
              Share with members to join this workspace.
            </p>
          </div>
        )}
      </div>

      {/* User Footer */}
      <div className="p-4 border-t border-slate-100 hidden lg:block">
        <div className="flex items-center gap-3 mb-3">
          <div className="w-9 h-9 rounded-full bg-slate-100 flex items-center justify-center text-slate-600 shrink-0">
            {user.role === 'owner' ? (
              <Crown className="w-4 h-4 text-amber-500" />
            ) : (
              <UserIcon className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-slate-900 truncate">
              {user.fullName}
            </div>
            <div className="text-xs text-slate-500 flex items-center gap-1.5">
              <span className="capitalize">{user.role}</span>
              <span>·</span>
              <span className="truncate">{user.email}</span>
            </div>
          </div>
        </div>
        <button
          onClick={onLogout}
          className="w-full flex items-center justify-center gap-2 py-2 text-xs font-medium text-slate-600 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition border border-slate-200"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </div>
    </aside>
  );
}
