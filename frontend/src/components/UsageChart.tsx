import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { BarChart3 } from 'lucide-react';
import type { TenantUsage, UsagePoint } from '../types';

interface Props {
  points: UsagePoint[];
  usage: TenantUsage | null;
}

export function UsageChart({ points, usage }: Props) {
  const chartData = points.map((p) => ({
    time: new Date(p.recordedAt).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    }),
    storedMb: Number((p.usedBytes / (1024 * 1024)).toFixed(2)),
    logicalMb: Number((p.logicalBytes / (1024 * 1024)).toFixed(2)),
    files: p.fileCount,
  }));

  const quotaMb = usage ? Number((usage.quotaBytes / (1024 * 1024)).toFixed(0)) : 15;

  return (
    <div className="card p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Storage Usage Over Time
            </h2>
            <p className="text-xs text-slate-500">
              Compares actual cloud-stored bytes (indigo) vs total logical bytes before deduplication (emerald).
            </p>
          </div>
        </div>
        <div className="flex items-center gap-4 text-xs">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="w-2.5 h-2.5 rounded-full bg-indigo-600" />
            Stored (billed)
          </span>
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
            Logical (pre-dedup)
          </span>
        </div>
      </div>

      {chartData.length < 2 ? (
        <div className="py-16 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-xl">
          Upload or delete a few files to see your storage trend chart grow over time.
        </div>
      ) : (
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="storedGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="#4f46e5" stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="logicalGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10b981" stopOpacity={0.2} />
                  <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="time" tick={{ fontSize: 11, fill: '#64748b' }} />
              <YAxis
                tick={{ fontSize: 11, fill: '#64748b' }}
                unit=" MB"
                domain={[0, quotaMb]}
              />
              <Tooltip
                contentStyle={{
                  borderRadius: '12px',
                  border: '1px solid #e2e8f0',
                  fontSize: '12px',
                }}
              />
              <Area
                type="monotone"
                dataKey="logicalMb"
                name="Logical (MB)"
                stroke="#10b981"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#logicalGrad)"
              />
              <Area
                type="monotone"
                dataKey="storedMb"
                name="Stored (MB)"
                stroke="#4f46e5"
                strokeWidth={2.5}
                fillOpacity={1}
                fill="url(#storedGrad)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
