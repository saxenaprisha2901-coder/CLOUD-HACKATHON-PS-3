import type {
  ActivityEvent,
  AuthResponse,
  FileItem,
  FileVersion,
  MemberInfo,
  ShareResponse,
  SystemConfig,
  TenantUsage,
  UsagePoint,
} from '../types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');
const TOKEN_KEY = 'campusdrive_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatTimeAgo(iso: string): string {
  const diffSec = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) message = data.error;
    } catch {
      // Ignore non-JSON error body
    }
    throw new Error(message);
  }

  return res.json() as Promise<T>;
}

export const api = {
  getConfig: () => apiRequest<SystemConfig>('/api/config'),

  registerTenant: (payload: {
    tenantName: string;
    fullName: string;
    email: string;
    password: string;
  }) =>
    apiRequest<AuthResponse>('/api/auth/register-tenant', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  joinTenant: (payload: {
    inviteCode: string;
    fullName: string;
    email: string;
    password: string;
  }) =>
    apiRequest<AuthResponse>('/api/auth/join', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    apiRequest<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  me: () => apiRequest<Omit<AuthResponse, 'token'>>('/api/auth/me'),

  listFiles: (query = '') =>
    apiRequest<{ files: FileItem[] }>(
      `/api/files${query ? `?q=${encodeURIComponent(query)}` : ''}`
    ),

  uploadFile: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return apiRequest<{
      file: {
        id: string;
        name: string;
        isNewVersion: boolean;
        currentVersionNumber: number;
        deduplicated: boolean;
        prunedVersions: number[];
      };
      usage: TenantUsage;
    }>('/api/files', {
      method: 'POST',
      body: form,
    });
  },

  getVersions: (fileId: string) =>
    apiRequest<{
      fileId: string;
      fileName: string;
      maxVersionsKept: number;
      versions: FileVersion[];
    }>(`/api/files/${fileId}/versions`),

  restoreVersion: (fileId: string, versionId: string) =>
    apiRequest<{
      fileId: string;
      restoredVersionNumber: number;
      restoredFromVersion: number;
      usage: TenantUsage;
    }>(`/api/files/${fileId}/restore`, {
      method: 'POST',
      body: JSON.stringify({ versionId }),
    }),

  createShareLink: (fileId: string) =>
    apiRequest<ShareResponse>(`/api/files/${fileId}/share`, {
      method: 'POST',
    }),

  deleteFile: (fileId: string) =>
    apiRequest<{ deletedFileId: string; usage: TenantUsage }>(
      `/api/files/${fileId}`,
      { method: 'DELETE' }
    ),

  async downloadFile(fileId: string, filename: string, versionId?: string) {
    const token = getStoredToken();
    const url = `${API_BASE}/api/files/${fileId}/download${
      versionId ? `?versionId=${encodeURIComponent(versionId)}` : ''
    }`;
    const res = await fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      let msg = `Download failed (${res.status})`;
      try {
        const d = await res.json();
        if (d?.error) msg = d.error;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(objectUrl);
  },

  getPreviewUrl: (fileId: string) => {
    const token = getStoredToken() || '';
    return `${API_BASE}/api/files/${fileId}/preview?token=${encodeURIComponent(token)}`;
  },

  getUsage: (tenantId: string) =>
    apiRequest<TenantUsage>(`/api/tenants/${tenantId}/usage`),

  getUsageHistory: (tenantId: string) =>
    apiRequest<{ points: UsagePoint[] }>(`/api/tenants/${tenantId}/usage/history`),

  getActivity: (tenantId: string, action = '') =>
    apiRequest<{ events: ActivityEvent[] }>(
      `/api/tenants/${tenantId}/activity${
        action ? `?action=${encodeURIComponent(action)}` : ''
      }`
    ),

  getMembers: (tenantId: string) =>
    apiRequest<{ inviteCode: string | null; members: MemberInfo[] }>(
      `/api/tenants/${tenantId}/members`
    ),

  rotateInviteCode: (tenantId: string) =>
    apiRequest<{ inviteCode: string }>(`/api/tenants/${tenantId}/invite/rotate`, {
      method: 'POST',
    }),
};
