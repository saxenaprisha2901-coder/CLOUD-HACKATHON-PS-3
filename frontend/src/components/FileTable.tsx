import {
  FileText,
  Image as ImageIcon,
  Eye,
  History,
  Share2,
  Download,
  Trash2,
  Sparkles,
  CopyCheck,
} from 'lucide-react';
import { formatBytes, formatTimeAgo } from '../lib/api';
import type { FileItem, UserInfo } from '../types';

interface Props {
  files: FileItem[];
  user: UserInfo;
  onPreview: (file: FileItem) => void;
  onOpenVersions: (file: FileItem) => void;
  onShare: (file: FileItem) => void;
  onDownload: (file: FileItem) => void;
  onDelete: (file: FileItem) => void;
}

function fileBadge(ext: string) {
  if (ext === 'pdf') {
    return (
      <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
        <FileText className="w-4 h-4" />
      </div>
    );
  }
  if (ext === 'png' || ext === 'jpg') {
    return (
      <div className="w-9 h-9 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
        <ImageIcon className="w-4 h-4" />
      </div>
    );
  }
  return (
    <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
      <FileText className="w-4 h-4" />
    </div>
  );
}

export function FileTable({
  files,
  user,
  onPreview,
  onOpenVersions,
  onShare,
  onDownload,
  onDelete,
}: Props) {
  if (files.length === 0) {
    return (
      <div className="card p-12 text-center">
        <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 mx-auto flex items-center justify-center mb-3">
          <FileText className="w-6 h-6" />
        </div>
        <h3 className="text-sm font-semibold text-slate-800">No files in your vault yet</h3>
        <p className="text-xs text-slate-500 mt-1">
          Upload a PDF, PNG, JPG, or DOCX above to store it securely in cloud object storage.
        </p>
      </div>
    );
  }

  return (
    <div className="card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <th className="py-3 px-4">File</th>
              <th className="py-3 px-3">Size</th>
              <th className="py-3 px-3">Version</th>
              <th className="py-3 px-3 hidden md:table-cell">Updated</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {files.map((file) => {
              const canPreview = ['pdf', 'png', 'jpg'].includes(file.extension);
              const canDelete =
                user.role === 'owner' || file.uploadedById === user.id;

              return (
                <tr key={file.id} className="hover:bg-slate-50/60 transition">
                  <td className="py-3.5 px-4">
                    <div className="flex items-start gap-3">
                      {fileBadge(file.extension)}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-slate-900 truncate max-w-xs">
                            {file.name}
                          </span>
                          <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                            {file.extension}
                          </span>
                          {file.deduplicated && (
                            <span
                              title="Identical content matched by SHA-256 hash — stored once, counted once"
                              className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200"
                            >
                              <CopyCheck className="w-3 h-3" />
                              Dedup
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          by {file.uploadedByName}
                        </div>
                        {file.aiSummary && (
                          <div className="mt-1.5 flex items-start gap-1.5 text-xs text-indigo-700 bg-indigo-50/70 rounded-lg px-2 py-1 max-w-md">
                            <Sparkles className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                            <span>{file.aiSummary}</span>
                          </div>
                        )}
                        {file.aiTags && file.aiTags.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {file.aiTags.map((tag) => (
                              <span
                                key={tag}
                                className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600"
                              >
                                #{tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </td>

                  <td className="py-3.5 px-3 text-slate-700 whitespace-nowrap font-medium">
                    {formatBytes(file.sizeBytes)}
                  </td>

                  <td className="py-3.5 px-3 whitespace-nowrap">
                    <button
                      onClick={() => onOpenVersions(file)}
                      className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded-lg bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 transition"
                      title="View and restore versions"
                    >
                      v{file.currentVersionNumber}
                      <span className="text-slate-400 font-normal">
                        ({file.versionCount})
                      </span>
                    </button>
                  </td>

                  <td className="py-3.5 px-3 text-xs text-slate-500 whitespace-nowrap hidden md:table-cell">
                    {formatTimeAgo(file.updatedAt)}
                  </td>

                  <td className="py-3.5 px-4">
                    <div className="flex items-center justify-end gap-1">
                      {canPreview && (
                        <IconBtn
                          title="Preview in browser"
                          onClick={() => onPreview(file)}
                          icon={<Eye className="w-4 h-4" />}
                        />
                      )}
                      <IconBtn
                        title="Versions & restore"
                        onClick={() => onOpenVersions(file)}
                        icon={<History className="w-4 h-4" />}
                      />
                      <IconBtn
                        title="Create 10-min share link"
                        onClick={() => onShare(file)}
                        icon={<Share2 className="w-4 h-4" />}
                      />
                      <IconBtn
                        title="Download"
                        onClick={() => onDownload(file)}
                        icon={<Download className="w-4 h-4" />}
                      />
                      {canDelete && (
                        <IconBtn
                          title="Delete file and free quota"
                          onClick={() => onDelete(file)}
                          danger
                          icon={<Trash2 className="w-4 h-4" />}
                        />
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function IconBtn({
  title,
  onClick,
  icon,
  danger = false,
}: {
  title: string;
  onClick: () => void;
  icon: React.ReactNode;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={`p-2 rounded-lg transition ${
        danger
          ? 'text-slate-500 hover:text-rose-600 hover:bg-rose-50'
          : 'text-slate-500 hover:text-indigo-600 hover:bg-indigo-50'
      }`}
    >
      {icon}
    </button>
  );
}
