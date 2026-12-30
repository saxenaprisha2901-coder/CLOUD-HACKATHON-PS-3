export interface UserInfo {
  id: string;
  fullName: string;
  email: string;
  role: 'owner' | 'member';
  tenantId: string;
}

export interface TenantInfo {
  id: string;
  name: string;
  slug: string;
  inviteCode: string | null;
  quotaBytes: number;
}

export interface AuthResponse {
  token: string;
  user: UserInfo;
  tenant: TenantInfo;
}

export interface SystemConfig {
  quotaBytes: number;
  quotaMb: number;
  shareLinkExpiryMinutes: number;
  maxVersionsKept: number;
  allowedExtensions: string[];
  allowedTypesLabel: string;
  aiSummaryEnabled: boolean;
}

export interface FileItem {
  id: string;
  name: string;
  mimeType: string;
  extension: string;
  sizeBytes: number;
  currentVersionNumber: number;
  versionCount: number;
  deduplicated: boolean;
  restoredFromVersion: number | null;
  uploadedById: string | null;
  uploadedByName: string;
  aiSummary: string | null;
  aiTags: string[];
  aiStatus: string;
  createdAt: string;
  updatedAt: string;
}

export interface FileVersion {
  id: string;
  versionNumber: number;
  originalName: string;
  sizeBytes: number;
  deduplicated: boolean;
  restoredFromVersion: number | null;
  uploadedByName: string;
  isCurrent: boolean;
  createdAt: string;
}

export interface TenantUsage {
  tenantId: string;
  tenantName: string;
  quotaBytes: number;
  usedBytes: number;
  remainingBytes: number;
  logicalBytes: number;
  savedBytes: number;
  objectCount: number;
  versionCount: number;
  fileCount: number;
  percentUsed: number;
  maxVersionsKept: number;
  shareLinkExpiryMinutes: number;
}

export interface UsagePoint {
  usedBytes: number;
  logicalBytes: number;
  fileCount: number;
  recordedAt: string;
}

export interface ActivityEvent {
  id: string;
  actorName: string;
  action: 'upload' | 'download' | 'share' | 'restore' | 'delete' | 'join' | 'invite_rotate';
  fileId: string | null;
  fileName: string | null;
  details: string | null;
  createdAt: string;
}

export interface MemberInfo {
  id: string;
  fullName: string;
  email: string;
  role: 'owner' | 'member';
  createdAt: string;
}

export interface ShareResponse {
  token: string;
  shareUrl: string;
  expiresAt: string;
  expiresInMinutes: number;
}
