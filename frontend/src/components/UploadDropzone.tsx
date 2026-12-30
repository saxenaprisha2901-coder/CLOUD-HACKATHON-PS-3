import React, { useRef, useState } from 'react';
import { UploadCloud, Loader2 } from 'lucide-react';
import type { SystemConfig } from '../types';

interface Props {
  config: SystemConfig | null;
  uploading: boolean;
  onUpload: (file: File) => Promise<void>;
}

export function UploadDropzone({ config, uploading, onUpload }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    await onUpload(files[0]);
    if (inputRef.current) inputRef.current.value = '';
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        handleFiles(e.dataTransfer.files);
      }}
      onClick={() => !uploading && inputRef.current?.click()}
      className={`card border-2 border-dashed p-6 sm:p-8 text-center cursor-pointer transition ${
        dragging
          ? 'border-indigo-500 bg-indigo-50/70'
          : 'border-slate-300 hover:border-indigo-400 hover:bg-indigo-50/30'
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,.png,.jpg,.jpeg,.docx"
        className="hidden"
        onChange={(e) => handleFiles(e.target.files)}
      />

      <div className="flex flex-col items-center gap-2.5">
        <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
          {uploading ? (
            <Loader2 className="w-6 h-6 animate-spin" />
          ) : (
            <UploadCloud className="w-6 h-6" />
          )}
        </div>
        <div className="text-sm font-semibold text-slate-900">
          {uploading
            ? 'Uploading directly to cloud object storage...'
            : 'Click to upload or drag & drop a file'}
        </div>
        <div className="text-xs text-slate-500">
          Allowed: <span className="font-medium text-slate-700">{config?.allowedTypesLabel ?? 'PDF, PNG, JPG, and DOCX'}</span>{' '}
          · Same filename creates a new version (latest {config?.maxVersionsKept ?? 3} kept) · Identical files are deduplicated
        </div>
      </div>
    </div>
  );
}
