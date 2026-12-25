import React from 'react';
import { Eye, Pencil, Trash2 } from 'lucide-react';
import type { ShareRole } from '../../db/schema';
import type { ShareMember } from '../../types/task';
import { NativeBridge } from '../../lib/native';
import { ShareBadge } from '../atoms/ShareBadge';
import { CustomSegmentedControl } from '../ui/CustomControls';

interface ShareMemberRowProps {
  member: ShareMember;
  canManage: boolean;
  isBusy?: boolean;
  onChangeRole?: (shareId: string, role: ShareRole) => void;
  onRemove?: (shareId: string) => void;
}

export const ShareMemberRow: React.FC<ShareMemberRowProps> = ({
  member,
  canManage,
  isBusy = false,
  onChangeRole,
  onRemove,
}) => {
  const initial = member.email.slice(0, 1).toUpperCase();

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl bg-zinc-950/70 border border-zinc-800/90">
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-500/25 text-cyan-300 font-bold text-xs flex items-center justify-center shrink-0">
          {initial}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium text-zinc-100 truncate select-text">
            {member.email}
          </div>
          <div className="flex items-center gap-1.5 mt-1">
            <ShareBadge
              size="xs"
              variant={member.status === 'pending' ? 'pending' : 'shared'}
              label={
                member.status === 'pending' ? 'Convite pendente' : 'Aceito'
              }
            />
            {!canManage && (
              <ShareBadge
                size="xs"
                variant={member.role === 'editor' ? 'editor' : 'readonly'}
                label={member.role === 'editor' ? 'Editor' : 'Visualizador'}
              />
            )}
          </div>
        </div>
      </div>

      {canManage && (
        <div className="flex items-center justify-end gap-2 shrink-0">
          {onChangeRole && (
            <div className={isBusy ? 'opacity-60 pointer-events-none' : ''}>
              <CustomSegmentedControl<ShareRole>
                size="sm"
                value={member.role}
                onChange={(nextRole) => onChangeRole(member.id, nextRole)}
                options={[
                  {
                    value: 'editor',
                    label: 'Editor',
                    icon: <Pencil className="w-2.5 h-2.5" />,
                  },
                  {
                    value: 'viewer',
                    label: 'Leitura',
                    icon: <Eye className="w-2.5 h-2.5" />,
                  },
                ]}
              />
            </div>
          )}

          {onRemove && (
            <button
              type="button"
              disabled={isBusy}
              aria-label={`Remover acesso de ${member.email}`}
              onClick={() => {
                void NativeBridge.hapticLightImpact();
                onRemove(member.id);
              }}
              className="min-w-11 min-h-11 md:min-w-8 md:min-h-8 flex items-center justify-center rounded-xl text-zinc-500 hover:text-red-400 hover:bg-red-500/10 disabled:opacity-50 active:scale-95 transition-all touch-hit-expand"
            >
              <Trash2 className="w-4 h-4 md:w-3.5 md:h-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
};
