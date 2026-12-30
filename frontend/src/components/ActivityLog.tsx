import {
  Activity,
  Upload,
  Download,
  Share2,
  RotateCcw,
  Trash2,
  UserPlus,
  KeyRound,
} from 'lucide-react';
import { formatTimeAgo } from '../lib/api';
import type { ActivityEvent } from '../types';

interface Props {
  events: ActivityEvent[];
  filter: string;
  onFilterChange: (action: string) => void;
}

const ACTION_STYLE: Record<
  ActivityEvent['action'],
  { label: string; badge: string; icon: React.ReactNode }
> = {
  upload: {
    label: 'Upload',
    badge: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    icon: <Upload className="w-3.5 h-3.5" />,
  },
  download: {
    label: 'Download',
    badge: 'bg-sky-50 text-sky-700 border-sky-200',
    icon: <Download className="w-3.5 h-3.5" />,
  },
  share: {
    label: 'Share',
    badge: 'bg-amber-50 text-amber-700 border-amber-200',
    icon: <Share2 className="w-3.5 h-3.5" />,
  },
  restore: {
    label: 'Restore',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    icon: <RotateCcw className="w-3.5 h-3.5" />,
  },
  delete: {
    label: 'Delete',
    badge: 'bg-rose-50 text-rose-700 border-rose-200',
    icon: <Trash2 className="w-3.5 h-3.5" />,
  },
  join: {
    label: 'Join',
    badge: 'bg-slate-100 text-slate-700 border-slate-200',
    icon: <UserPlus className="w-3.5 h-3.5" />,
  },
  invite_rotate: {
    label: 'Invite Rotate',
    badge: 'bg-purple-50 text-purple-700 border-purple-200',
    icon: <KeyRound className="w-3.5 h-3.5" />,
  },
};

const FILTERS = ['', 'upload', 'download', 'share', 'restore', 'delete'];

export function ActivityLog({ events, filter, onFilterChange }: Props) {
  return (
    <div className="card overflow-hidden">
      <div className="p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
            <Activity className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">Activity Audit Log</h2>
            <p className="text-xs text-slate-500">
              Every upload, download, share, restore, and delete in your tenant.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f || 'all'}
              onClick={() => onFilterChange(f)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium capitalize transition ${
                filter === f
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {f || 'All'}
            </button>
          ))}
        </div>
      </div>

      {events.length === 0 ? (
        <div className="py-14 text-center text-sm text-slate-500">
          No activity recorded for this filter yet.
        </div>
      ) : (
        <ul className="divide-y divide-slate-100">
          {events.map((ev) => {
            const style = ACTION_STYLE[ev.action] || ACTION_STYLE.join;
            return (
              <li
                key={ev.id}
                className="px-5 py-3.5 flex flex-wrap items-start justify-between gap-3 hover:bg-slate-50/70 transition"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border shrink-0 ${style.badge}`}
                  >
                    {style.icon}
                    {style.label}
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm text-slate-800">
                      <span className="font-semibold">{ev.actorName}</span>
                      {ev.fileName && (
                        <>
                          {' '}
                          · <span className="font-medium text-slate-900">{ev.fileName}</span>
                        </>
                      )}
                    </div>
                    {ev.details && (
                      <div className="text-xs text-slate-500 mt-0.5">{ev.details}</div>
                    )}
                  </div>
                </div>
                <span className="text-xs text-slate-400 whitespace-nowrap">
                  {formatTimeAgo(ev.createdAt)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
