import { useEffect, useState } from 'react';
import { X, RotateCcw, Download, History, Loader2 } from 'lucide-react';
import { api, formatBytes, formatTimeAgo } from '../lib/api';
import type { FileItem, FileVersion } from '../types';

interface Props {
  file: FileItem;
  onClose: () => void;
  onRestored: (message: string) => Promise<void>;
  onError: (message: string) => void;
}

export function VersionsModal({ file, onClose, onRestored, onError }: Props) {
  const [versions, setVersions] = useState<FileVersion[]>([]);
  const [maxKept, setMaxKept] = useState(3);
  const [loading, setLoading] = useState(true);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getVersions(file.id)
      .then((res) => {
        if (!active) return;
        setVersions(res.versions);
        setMaxKept(res.maxVersionsKept);
      })
      .catch((err) => onError(err.message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [file.id, onError]);

  async function handleRestore(v: FileVersion) {
    setRestoringId(v.id);
    try {
      const res = await api.restoreVersion(file.id, v.id);
      await onRestored(
        `Restored "${file.name}" v${res.restoredFromVersion} as v${res.restoredVersionNumber}.`
      );
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Restore failed.');
    } finally {
      setRestoringId(null);
    }
  }

  return (
    <ModalShell
      icon={<History className="w-5 h-5 text-indigo-600" />}
      title={`Version History — ${file.name}`}
      subtitle={`Keeping latest ${maxKept} versions automatically. Older versions are pruned and freed from quota.`}
      onClose={onClose}
    >
      {loading ? (
        <div className="py-10 flex items-center justify-center text-slate-500 text-sm gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading versions...
        </div>
      ) : (
        <div className="space-y-2.5">
          {versions.map((v) => (
            <div
              key={v.id}
              className={`flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl border ${
                v.isCurrent
                  ? 'border-indigo-200 bg-indigo-50/50'
                  : 'border-slate-200 bg-white'
              }`}
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm text-slate-900">
                    v{v.versionNumber}
                  </span>
                  {v.isCurrent && (
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-indigo-600 text-white">
                      Current
                    </span>
                  )}
                  {v.restoredFromVersion && (
                    <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                      Restored from v{v.restoredFromVersion}
                    </span>
                  )}
                  {v.deduplicated && (
                    <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                      Deduplicated
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  {formatBytes(v.sizeBytes)} · by {v.uploadedByName} ·{' '}
                  {formatTimeAgo(v.createdAt)}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() =>
                    api
                      .downloadFile(file.id, `v${v.versionNumber}-${file.name}`, v.id)
                      .catch((err) => onError(err.message))
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download
                </button>
                {!v.isCurrent && (
                  <button
                    onClick={() => handleRestore(v)}
                    disabled={restoringId === v.id}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 rounded-lg transition"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    {restoringId === v.id ? 'Restoring...' : 'Restore'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </ModalShell>
  );
}

export function ModalShell({
  icon,
  title,
  subtitle,
  onClose,
  maxWidth = 'max-w-xl',
  children,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  onClose: () => void;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className={`w-full ${maxWidth} bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-100 flex items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-slate-100 flex items-center justify-center shrink-0">
              {icon}
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 truncate">{title}</h3>
              {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-6 max-h-[75vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}
