import React, { useState } from 'react';
import { Cloud, Lock, ShieldCheck, Users, Building2, ArrowRight } from 'lucide-react';
import { api } from '../lib/api';
import type { AuthResponse, SystemConfig } from '../types';

type AuthMode = 'login' | 'register' | 'join';

interface Props {
  config: SystemConfig | null;
  onAuthenticated: (data: AuthResponse) => void;
}

export function AuthScreen({ config, onAuthenticated }: Props) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [tenantName, setTenantName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      let data: AuthResponse;
      if (mode === 'register') {
        data = await api.registerTenant({ tenantName, fullName, email, password });
      } else if (mode === 'join') {
        data = await api.joinTenant({ inviteCode, fullName, email, password });
      } else {
        data = await api.login({ email, password });
      }
      onAuthenticated(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Left Brand Panel */}
      <div className="lg:w-5/12 bg-slate-900 text-white p-8 lg:p-14 flex flex-col justify-between relative overflow-hidden">
        <div className="absolute -top-24 -right-24 w-72 h-72 rounded-full bg-indigo-600/20 blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-72 h-72 rounded-full bg-blue-500/15 blur-3xl pointer-events-none" />

        <div className="relative flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-600 flex items-center justify-center shadow-lg shadow-indigo-900/50">
            <Cloud className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="font-bold text-lg tracking-tight">CampusDrive</div>
            <div className="text-xs text-slate-400">Multi-Tenant SaaS File Vault</div>
          </div>
        </div>

        <div className="relative my-10 lg:my-0 space-y-6">
          <h1 className="text-3xl lg:text-4xl font-bold tracking-tight leading-tight">
            One deployment.<br />
            <span className="text-indigo-400">Private space</span> for every ABES club.
          </h1>
          <p className="text-slate-300 text-sm lg:text-base max-w-md leading-relaxed">
            Built on stateless cloud object storage with strict tenant isolation, live quota metering,
            content-hash deduplication, automatic file versioning, and expiring share links.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 max-w-md">
            <FeaturePill
              icon={<ShieldCheck className="w-4 h-4 text-emerald-400" />}
              label="Strict Tenant Isolation"
            />
            <FeaturePill
              icon={<Cloud className="w-4 h-4 text-indigo-400" />}
              label={`${config?.quotaMb ?? 15} MB Measured Quota`}
            />
            <FeaturePill
              icon={<Lock className="w-4 h-4 text-amber-400" />}
              label={`${config?.shareLinkExpiryMinutes ?? 10}-Min Share Expiry`}
            />
            <FeaturePill
              icon={<Users className="w-4 h-4 text-sky-400" />}
              label={`Latest ${config?.maxVersionsKept ?? 3} Versions Kept`}
            />
          </div>
        </div>

        <div className="relative text-xs text-slate-400 border-t border-slate-800 pt-5">
          Cloud Hackathon 2026 · Problem 3 · Allowed types:{' '}
          <span className="text-slate-200 font-medium">
            {config?.allowedTypesLabel ?? 'PDF, PNG, JPG, and DOCX'}
          </span>
        </div>
      </div>

      {/* Right Form Panel */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md">
          <div className="card p-7 sm:p-8">
            <div className="mb-6">
              <h2 className="text-2xl font-bold text-slate-900">
                {mode === 'login' && 'Sign in to your vault'}
                {mode === 'register' && 'Create a club / dept tenant'}
                {mode === 'join' && 'Join with invite code'}
              </h2>
              <p className="text-sm text-slate-500 mt-1">
                {mode === 'login' && 'Access your isolated club or department files.'}
                {mode === 'register' && 'You become the tenant owner and receive an invite code.'}
                {mode === 'join' && 'Enter the 8-character code shared by your tenant owner.'}
              </p>
            </div>

            {/* Mode Tabs */}
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-xl mb-6 text-xs font-medium">
              {(
                [
                  ['login', 'Sign In'],
                  ['register', 'New Tenant'],
                  ['join', 'Join Code'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setMode(key);
                    setError(null);
                  }}
                  className={`py-2 px-2 rounded-lg transition ${
                    mode === key
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {error && (
              <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Club or Department Name
                  </label>
                  <div className="relative">
                    <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      value={tenantName}
                      onChange={(e) => setTenantName(e.target.value)}
                      placeholder="e.g. ABES Coding Club"
                      className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                    />
                  </div>
                </div>
              )}

              {mode === 'join' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Invite Code
                  </label>
                  <input
                    type="text"
                    required
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                    placeholder="e.g. AB7K9P2Q"
                    maxLength={12}
                    className="w-full px-3 py-2.5 text-sm font-mono uppercase tracking-widest border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                  />
                </div>
              )}

              {mode !== 'login' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Aarav Sharma"
                    className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@abes.ac.in"
                  className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Password
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white text-sm font-semibold rounded-xl transition shadow-sm"
              >
                {loading
                  ? 'Please wait...'
                  : mode === 'login'
                  ? 'Sign In'
                  : mode === 'register'
                  ? 'Create Tenant Space'
                  : 'Join Tenant Space'}
                {!loading && <ArrowRight className="w-4 h-4" />}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}

function FeaturePill({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-xs text-slate-200">
      {icon}
      <span>{label}</span>
    </div>
  );
}
