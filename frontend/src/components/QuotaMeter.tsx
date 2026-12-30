import { HardDrive, Layers, Sparkles } from 'lucide-react';
import { formatBytes } from '../lib/api';
import type { TenantUsage } from '../types';

interface Props {
  usage: TenantUsage | null;
}

export function QuotaMeter({ usage }: Props) {
  if (!usage) {
    return (
      <div className="card p-5 animate-pulse">
        <div className="h-4 w-40 bg-slate-200 rounded mb-3" />
        <div className="h-3 w-full bg-slate-100 rounded-full" />
      </div>
    );
  }

  const pct = Math.min(100, usage.percentUsed);
  const barColor =
    pct >= 90 ? 'bg-rose-500' : pct >= 70 ? 'bg-amber-500' : 'bg-indigo-600';

  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
            <HardDrive className="w-5 h-5" />
          </div>
          <div>
            <div className="text-sm font-semibold text-slate-900">
              Tenant Storage Quota
            </div>
            <div className="text-xs text-slate-500">
              <span className="font-semibold text-slate-800">
                {formatBytes(usage.usedBytes)}
              </span>{' '}
              used of {formatBytes(usage.quotaBytes)} ·{' '}
              <span className="font-medium text-emerald-700">
                {formatBytes(usage.remainingBytes)} remaining
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 font-medium">
            <Layers className="w-3.5 h-3.5 text-slate-500" />
            {usage.fileCount} files · {usage.versionCount} versions
          </span>
          {usage.savedBytes > 0 && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-medium">
              <Sparkles className="w-3.5 h-3.5" />
              {formatBytes(usage.savedBytes)} saved by dedup
            </span>
          )}
        </div>
      </div>

      <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-500 ${barColor}`}
          style={{ width: `${pct}%` }}
        />
      </div>

      <div className="flex items-center justify-between text-[11px] text-slate-500 mt-2">
        <span>{pct.toFixed(1)}% utilized</span>
        <span>
          Real cloud object storage · max {usage.maxVersionsKept} versions per file
        </span>
      </div>
    </div>
  );
}
