import { useCallback, useEffect, useState } from 'react';
import {
  Search,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  X,
  LogOut,
} from 'lucide-react';
import { api, getStoredToken, setStoredToken } from './lib/api';
import { AuthScreen } from './components/AuthScreen';
import { Sidebar, type NavTab } from './components/Sidebar';
import { QuotaMeter } from './components/QuotaMeter';
import { UploadDropzone } from './components/UploadDropzone';
import { FileTable } from './components/FileTable';
import { VersionsModal } from './components/VersionsModal';
import { ShareModal } from './components/ShareModal';
import { PreviewModal } from './components/PreviewModal';
import { UsageChart } from './components/UsageChart';
import { ActivityLog } from './components/ActivityLog';
import { MembersPanel } from './components/MembersPanel';
import type {
  ActivityEvent,
  AuthResponse,
  FileItem,
  MemberInfo,
  ShareResponse,
  SystemConfig,
  TenantInfo,
  TenantUsage,
  UsagePoint,
  UserInfo,
} from './types';

interface Toast {
  kind: 'success' | 'error';
  message: string;
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [config, setConfig] = useState<SystemConfig | null>(null);
  const [user, setUser] = useState<UserInfo | null>(null);
  const [tenant, setTenant] = useState<TenantInfo | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('files');

  const [files, setFiles] = useState<FileItem[]>([]);
  const [search, setSearch] = useState('');
  const [usage, setUsage] = useState<TenantUsage | null>(null);
  const [usagePoints, setUsagePoints] = useState<UsagePoint[]>([]);
  const [activity, setActivity] = useState<ActivityEvent[]>([]);
  const [activityFilter, setActivityFilter] = useState('');
  const [members, setMembers] = useState<MemberInfo[]>([]);

  const [uploading, setUploading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);

  const [versionFile, setVersionFile] = useState<FileItem | null>(null);
  const [previewFile, setPreviewFile] = useState<FileItem | null>(null);
  const [shareData, setShareData] = useState<{
    file: FileItem;
    share: ShareResponse;
  } | null>(null);

  const showToast = useCallback((kind: Toast['kind'], message: string) => {
    setToast({ kind, message });
    setTimeout(() => {
      setToast((curr) => (curr?.message === message ? null : curr));
    }, 5500);
  }, []);

  const refreshWorkspace = useCallback(
    async (tenantId: string, q = search, actFilter = activityFilter) => {
      setRefreshing(true);
      try {
        const [filesRes, usageRes, histRes, actRes, memRes] = await Promise.all([
          api.listFiles(q),
          api.getUsage(tenantId),
          api.getUsageHistory(tenantId),
          api.getActivity(tenantId, actFilter),
          api.getMembers(tenantId),
        ]);
        setFiles(filesRes.files);
        setUsage(usageRes);
        setUsagePoints(histRes.points);
        setActivity(actRes.events);
        setMembers(memRes.members);
        setTenant((prev) =>
          prev ? { ...prev, inviteCode: memRes.inviteCode } : prev
        );
      } catch (err) {
        showToast(
          'error',
          err instanceof Error ? err.message : 'Failed to refresh workspace.'
        );
      } finally {
        setRefreshing(false);
      }
    },
    [search, activityFilter, showToast]
  );

  // Boot: load system config and restore session if token exists
  useEffect(() => {
    async function init() {
      try {
        const cfg = await api.getConfig();
        setConfig(cfg);
      } catch {
        // Non-fatal: UI defaults match Page 1 values
      }

      if (getStoredToken()) {
        try {
          const me = await api.me();
          setUser(me.user);
          setTenant(me.tenant);
        } catch {
          setStoredToken(null);
        }
      }
      setBooting(false);
    }
    init();
  }, []);

  // Load workspace data once signed in
  useEffect(() => {
    if (tenant?.id) {
      refreshWorkspace(tenant.id, '', '');
    }
  }, [tenant?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  function handleAuthenticated(data: AuthResponse) {
    setStoredToken(data.token);
    setUser(data.user);
    setTenant(data.tenant);
    setActiveTab('files');
  }

  function handleLogout() {
    setStoredToken(null);
    setUser(null);
    setTenant(null);
    setFiles([]);
    setUsage(null);
    setUsagePoints([]);
    setActivity([]);
    setMembers([]);
  }

  async function handleUpload(file: File) {
    if (!tenant) return;
    setUploading(true);
    try {
      const res = await api.uploadFile(file);
      const parts = [
        res.file.isNewVersion
          ? `Uploaded "${res.file.name}" as v${res.file.currentVersionNumber}`
          : `Uploaded "${res.file.name}"`,
      ];
      if (res.file.deduplicated) parts.push('deduplicated (0 extra bytes)');
      if (res.file.prunedVersions.length > 0) {
        parts.push(
          `auto-deleted old version(s): ${res.file.prunedVersions
            .map((v) => `v${v}`)
            .join(', ')}`
        );
      }
      showToast('success', parts.join(' · '));
      await refreshWorkspace(tenant.id);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  }

  async function handleShare(file: FileItem) {
    if (!tenant) return;
    try {
      const share = await api.createShareLink(file.id);
      setShareData({ file, share });
      await refreshWorkspace(tenant.id);
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Could not create share link.'
      );
    }
  }

  async function handleDownload(file: FileItem) {
    if (!tenant) return;
    try {
      await api.downloadFile(file.id, file.name);
      await refreshWorkspace(tenant.id);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Download failed.');
    }
  }

  async function handleDelete(file: FileItem) {
    if (!tenant) return;
    const ok = window.confirm(
      `Delete "${file.name}" and all stored versions? This will free your quota immediately.`
    );
    if (!ok) return;
    try {
      await api.deleteFile(file.id);
      showToast('success', `Deleted "${file.name}" and freed its storage space.`);
      await refreshWorkspace(tenant.id);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Delete failed.');
    }
  }

  async function handleRotateInvite() {
    if (!tenant) return;
    try {
      const res = await api.rotateInviteCode(tenant.id);
      setTenant((prev) =>
        prev ? { ...prev, inviteCode: res.inviteCode } : prev
      );
      showToast('success', `New invite code generated: ${res.inviteCode}`);
      await refreshWorkspace(tenant.id);
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Could not rotate invite code.'
      );
    }
  }

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500 text-sm">
        Loading CampusDrive...
      </div>
    );
  }

  if (!user || !tenant) {
    return <AuthScreen config={config} onAuthenticated={handleAuthenticated} />;
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      <Sidebar
        user={user}
        tenant={tenant}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onRotateInvite={handleRotateInvite}
        onLogout={handleLogout}
      />

      <main className="flex-1 p-5 sm:p-8 max-w-6xl w-full mx-auto space-y-6">
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              {activeTab === 'files' && 'Files Vault'}
              {activeTab === 'analytics' && 'Usage Analytics'}
              {activeTab === 'activity' && 'Activity Log'}
              {activeTab === 'members' && 'Tenant Members'}
            </h1>
            <p className="text-sm text-slate-500">
              {tenant.name} · Isolated tenant space backed by cloud object storage
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => refreshWorkspace(tenant.id)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
              />
              Refresh
            </button>
            <button
              onClick={handleLogout}
              className="lg:hidden inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-rose-50 hover:text-rose-600 rounded-xl transition"
            >
              <LogOut className="w-3.5 h-3.5" />
              Out
            </button>
          </div>
        </div>

        {/* Live Toast Banner */}
        {toast && (
          <div
            className={`flex items-start justify-between gap-3 px-4 py-3 rounded-xl border text-sm shadow-sm ${
              toast.kind === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {toast.kind === 'success' ? (
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              )}
              <span>{toast.message}</span>
            </div>
            <button onClick={() => setToast(null)} className="opacity-60 hover:opacity-100">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Persistent Quota Meter */}
        <QuotaMeter usage={usage} />

        {/* Active Tab View */}
        {activeTab === 'files' && (
          <div className="space-y-5">
            <UploadDropzone
              config={config}
              uploading={uploading}
              onUpload={handleUpload}
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px] max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    const value = e.target.value;
                    setSearch(value);
                    refreshWorkspace(tenant.id, value, activityFilter);
                  }}
                  placeholder="Search files in your tenant..."
                  className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                />
              </div>
              <span className="text-xs text-slate-500">
                Showing {files.length} file{files.length === 1 ? '' : 's'}
              </span>
            </div>

            <FileTable
              files={files}
              user={user}
              onPreview={setPreviewFile}
              onOpenVersions={setVersionFile}
              onShare={handleShare}
              onDownload={handleDownload}
              onDelete={handleDelete}
            />
          </div>
        )}

        {activeTab === 'analytics' && (
          <UsageChart points={usagePoints} usage={usage} />
        )}

        {activeTab === 'activity' && (
          <ActivityLog
            events={activity}
            filter={activityFilter}
            onFilterChange={(action) => {
              setActivityFilter(action);
              refreshWorkspace(tenant.id, search, action);
            }}
          />
        )}

        {activeTab === 'members' && (
          <MembersPanel
            user={user}
            tenant={tenant}
            members={members}
            onRotateInvite={handleRotateInvite}
          />
        )}
      </main>

      {/* Modals */}
      {versionFile && (
        <VersionsModal
          file={versionFile}
          onClose={() => setVersionFile(null)}
          onRestored={async (msg) => {
            showToast('success', msg);
            await refreshWorkspace(tenant.id);
          }}
          onError={(msg) => showToast('error', msg)}
        />
      )}

      {shareData && (
        <ShareModal
          file={shareData.file}
          share={shareData.share}
          onClose={() => setShareData(null)}
        />
      )}

      {previewFile && (
        <PreviewModal
          file={previewFile}
          onClose={() => setPreviewFile(null)}
          onDownload={handleDownload}
        />
      )}
    </div>
  );
}
