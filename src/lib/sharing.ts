import { apiRequest } from './api';
import type {
  ShareAccessRole,
  ShareRole,
  ShareTargetType,
} from '../db/schema';
import type { ShareInvitation, ShareMember } from '../types/task';

export interface ShareDetailsResponse {
  ownerId: string;
  ownerEmail: string;
  accessRole: ShareAccessRole;
  members: ShareMember[];
  inheritedFromList?: { listId: string; listName: string } | null;
}

export async function getPendingInvitations(): Promise<ShareInvitation[]> {
  const res = await apiRequest<{ invitations?: ShareInvitation[] }>(
    '/api/shares/invitations',
    { method: 'GET', auth: true }
  );
  return res.invitations ?? [];
}

export async function respondToShareInvitation(
  shareId: string,
  targetType: ShareTargetType,
  action: 'accept' | 'decline'
): Promise<{ ok: boolean; status: string }> {
  return apiRequest<{ ok: boolean; status: string }>(
    `/api/shares/invitations/${encodeURIComponent(shareId)}/respond`,
    {
      method: 'POST',
      auth: true,
      body: { type: targetType, action },
    }
  );
}

export async function getShareDetails(
  targetType: ShareTargetType,
  targetId: string,
  ownerId?: string
): Promise<ShareDetailsResponse> {
  const query = ownerId ? `?ownerId=${encodeURIComponent(ownerId)}` : '';
  return apiRequest<ShareDetailsResponse>(
    `/api/shares/${targetType}/${encodeURIComponent(targetId)}${query}`,
    { method: 'GET', auth: true }
  );
}

export async function inviteToShare(
  targetType: ShareTargetType,
  targetId: string,
  email: string,
  role: ShareRole
): Promise<{ member: ShareMember; updated?: boolean }> {
  return apiRequest<{ member: ShareMember; updated?: boolean }>(
    `/api/shares/${targetType}/${encodeURIComponent(targetId)}`,
    {
      method: 'POST',
      auth: true,
      body: { email, role },
    }
  );
}

export async function updateShareMemberRole(
  targetType: ShareTargetType,
  targetId: string,
  shareId: string,
  role: ShareRole
): Promise<{ ok: boolean; role: ShareRole }> {
  return apiRequest<{ ok: boolean; role: ShareRole }>(
    `/api/shares/${targetType}/${encodeURIComponent(targetId)}/${encodeURIComponent(shareId)}`,
    {
      method: 'PATCH',
      auth: true,
      body: { role },
    }
  );
}

export async function removeShareMember(
  targetType: ShareTargetType,
  targetId: string,
  shareId: string
): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>(
    `/api/shares/${targetType}/${encodeURIComponent(targetId)}/${encodeURIComponent(shareId)}`,
    {
      method: 'DELETE',
      auth: true,
    }
  );
}

export async function leaveSharedTarget(
  targetType: ShareTargetType,
  targetId: string,
  ownerId: string
): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>(
    `/api/shares/${targetType}/${encodeURIComponent(targetId)}/leave`,
    {
      method: 'POST',
      auth: true,
      body: { ownerId },
    }
  );
}
