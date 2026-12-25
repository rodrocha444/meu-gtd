import React from 'react';
import { Check, CheckSquare, FolderKanban, Loader2, X } from 'lucide-react';
import type { ShareInvitation } from '../../types/task';
import { NativeBridge } from '../../lib/native';
import { ShareBadge } from '../atoms/ShareBadge';

interface ShareInvitationCardProps {
  invitation: ShareInvitation;
  isResponding?: boolean;
  onAccept: (invitation: ShareInvitation) => void;
  onDecline: (invitation: ShareInvitation) => void;
}

export const ShareInvitationCard: React.FC<ShareInvitationCardProps> = ({
  invitation,
  isResponding = false,
  onAccept,
  onDecline,
}) => {
  const isList = invitation.targetType === 'list';

  return (
    <div className="p-3.5 rounded-2xl bg-zinc-900/90 border border-cyan-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
      <div className="flex items-start gap-3 min-w-0">
        <div
          className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border border-zinc-700/60 bg-zinc-950/80"
          style={
            isList && invitation.color
              ? { borderColor: `${invitation.color}55` }
              : undefined
          }
        >
          {isList ? (
            <FolderKanban
              className="w-4 h-4"
              style={{ color: invitation.color ?? '#06b6d4' }}
            />
          ) : (
            <CheckSquare className="w-4 h-4 text-cyan-400" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-cyan-400">
              {isList ? 'Lista compartilhada' : 'Tarefa compartilhada'}
            </span>
            <ShareBadge
              size="xs"
              variant={invitation.role === 'editor' ? 'editor' : 'readonly'}
              label={invitation.role === 'editor' ? 'Editor' : 'Somente leitura'}
            />
          </div>
          <p className="text-sm font-semibold text-zinc-100 truncate mt-0.5">
            {invitation.title}
          </p>
          <p className="text-[11px] text-zinc-400 truncate mt-0.5">
            Convite de <span className="text-zinc-200">{invitation.ownerEmail}</span>
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          disabled={isResponding}
          onClick={() => {
            void NativeBridge.hapticLightImpact();
            onDecline(invitation);
          }}
          className="flex-1 sm:flex-initial px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-red-500/15 hover:text-red-300 border border-zinc-700/70 hover:border-red-500/30 text-xs font-semibold text-zinc-300 flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors active:scale-95"
        >
          <X className="w-3.5 h-3.5" />
          <span>Recusar</span>
        </button>

        <button
          type="button"
          disabled={isResponding}
          onClick={() => {
            void NativeBridge.hapticMediumImpact();
            onAccept(invitation);
          }}
          className="flex-1 sm:flex-initial px-3.5 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-xs font-semibold text-white flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors active:scale-95 shadow-md shadow-cyan-600/20"
        >
          {isResponding ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
          )}
          <span>Aceitar</span>
        </button>
      </div>
    </div>
  );
};
