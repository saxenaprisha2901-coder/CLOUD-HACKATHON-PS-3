import { Eye, Download } from 'lucide-react';
import { api } from '../lib/api';
import { ModalShell } from './VersionsModal';
import type { FileItem } from '../types';

interface Props {
  file: FileItem;
  onClose: () => void;
  onDownload: (file: FileItem) => void;
}

export function PreviewModal({ file, onClose, onDownload }: Props) {
  const previewUrl = api.getPreviewUrl(file.id);
  const isImage = file.extension === 'png' || file.extension === 'jpg';

  return (
    <ModalShell
      icon={<Eye className="w-5 h-5 text-indigo-600" />}
      title={`Preview — ${file.name}`}
      subtitle={`Streamed directly from cloud object storage (v${file.currentVersionNumber})`}
      onClose={onClose}
      maxWidth="max-w-4xl"
    >
      <div className="space-y-4">
        <div className="bg-slate-100 rounded-xl border border-slate-200 overflow-hidden flex items-center justify-center min-h-[420px]">
          {isImage ? (
            <img
              src={previewUrl}
              alt={file.name}
              className="max-h-[60vh] w-auto object-contain"
            />
          ) : (
            <iframe
              src={previewUrl}
              title={file.name}
              className="w-full h-[60vh] bg-white"
            />
          )}
        </div>
        <div className="flex justify-end">
          <button
            onClick={() => onDownload(file)}
            className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl transition"
          >
            <Download className="w-4 h-4" />
            Download Original
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
