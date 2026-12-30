import { useEffect, useState } from 'react';
import { Share2, Copy, Check, Clock, ExternalLink } from 'lucide-react';
import { ModalShell } from './VersionsModal';
import type { FileItem, ShareResponse } from '../types';

interface Props {
  file: FileItem;
  share: ShareResponse;
  onClose: () => void;
}

export function ShareModal({ file, share, onClose }: Props) {
  const [copied, setCopied] = useState(false);
  const [remainingSec, setRemainingSec] = useState(() =>
    Math.max(0, Math.floor((new Date(share.expiresAt).getTime() - Date.now()) / 1000))
  );

  useEffect(() => {
    const timer = setInterval(() => {
      setRemainingSec(
        Math.max(0, Math.floor((new Date(share.expiresAt).getTime() - Date.now()) / 1000))
      );
    }, 1000);
    return () => clearInterval(timer);
  }, [share.expiresAt]);

  const mins = String(Math.floor(remainingSec / 60)).padStart(2, '0');
  const secs = String(remainingSec % 60).padStart(2, '0');
  const expired = remainingSec === 0;

  async function handleCopy() {
    await navigator.clipboard.writeText(share.shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <ModalShell
      icon={<Share2 className="w-5 h-5 text-indigo-600" />}
      title={`Share Link — ${file.name}`}
      subtitle={`Anyone with this link can download until it expires (${share.expiresInMinutes} minutes). After expiry, it returns HTTP 410 Gone.`}
      onClose={onClose}
      maxWidth="max-w-lg"
    >
      <div className="space-y-4">
        <div
          className={`flex items-center justify-between px-4 py-3 rounded-xl border text-sm font-medium ${
            expired
              ? 'bg-rose-50 border-rose-200 text-rose-700'
              : 'bg-amber-50 border-amber-200 text-amber-800'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            <Clock className="w-4 h-4" />
            {expired ? 'Link expired' : 'Expires in'}
          </span>
          <span className="font-mono font-bold text-base">
            {expired ? 'HTTP 410' : `${mins}:${secs}`}
          </span>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1.5">
            Public Expiring URL
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              readOnly
              value={share.shareUrl}
              className="flex-1 px-3 py-2.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl text-slate-700"
            />
            <button
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl transition shrink-0"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between pt-2 text-xs text-slate-500">
          <span>
            Expires at {new Date(share.expiresAt).toLocaleTimeString()}
          </span>
          <a
            href={share.shareUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-indigo-600 hover:underline font-medium"
          >
            Test link <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    </ModalShell>
  );
}
