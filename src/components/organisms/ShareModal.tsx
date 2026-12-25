import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  FolderKanban,
  Loader2,
  LogOut,
  Mail,
  Pencil,
  Send,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import type { ShareRole, ShareTargetType } from '../../db/schema';
import type { ShareMember } from '../../types/task';
import {
  getShareDetails,
  inviteToShare,
  leaveSharedTarget,
  removeShareMember,
  updateShareMemberRole,
  type ShareDetailsResponse,
} from '../../lib/sharing';
import { pushPendingMutations } from '../../db/syncManager';
import { getPendingCount } from '../../db/syncQueue';
import { NativeBridge } from '../../lib/native';
import { ShareBadge } from '../atoms/ShareBadge';
import { ShareMemberRow } from '../molecules/ShareMemberRow';
import { CustomSegmentedControl } from '../ui/CustomControls';

interface ShareModalProps {
  isOpen: boolean;
  targetType: ShareTargetType;
  targetId: string;
  targetTitle: string;
  targetColor?: string;
  ownerId?: string;
  currentUserId: string;
  isOffline: boolean;
  onClose: () => void;
  onChanged: () => Promise<void> | void;
  onLeft?: () => void;
}

export const ShareModal: React.FC<ShareModalProps> = ({
  isOpen,
  targetType,
  targetId,
  targetTitle,
  targetColor,
  ownerId,
  currentUserId,
  isOffline,
  onClose,
  onChanged,
  onLeft,
}) => {
  const [details, setDetails] = useState<ShareDetailsResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<ShareRole>('editor');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [busyShareId, setBusyShareId] = useState<string | null>(null);
  const [isLeaving, setIsLeaving] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const isOwner = !ownerId || ownerId === currentUserId;

  const loadDetails = async () => {
    if (isOffline) {
      setDetails(null);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      // Garante que uma lista/tarefa recém-criada exista no D1 antes de consultar compartilhamentos
      if (getPendingCount() > 0) {
        await pushPendingMutations();
      }
      const res = await getShareDetails(targetType, targetId, ownerId);
      setDetails(res);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar os compartilhamentos.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setInviteEmail('');
    setInviteRole('editor');
    setError(null);
    setFeedback(null);
    setConfirmLeave(false);
    void loadDetails();
  }, [isOpen, targetType, targetId, ownerId]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = inviteEmail.trim().toLowerCase();
    if (!cleanEmail) return;

    setIsSubmitting(true);
    setError(null);
    setFeedback(null);
    try {
      if (getPendingCount() > 0) {
        await pushPendingMutations();
      }
      const res = await inviteToShare(targetType, targetId, cleanEmail, inviteRole);
      void NativeBridge.hapticMediumImpact();
      setInviteEmail('');
      setDetails((prev) => {
        if (!prev) return prev;
        const exists = prev.members.some((m) => m.id === res.member.id);
        const nextMembers: ShareMember[] = exists
          ? prev.members.map((m) => (m.id === res.member.id ? res.member : m))
          : [...prev.members, res.member];
        return { ...prev, members: nextMembers };
      });
      setFeedback(
        res.updated
          ? `Permissão atualizada para ${res.member.email}.`
          : `Convite enviado para ${res.member.email}.`
      );
      void onChanged();
    } catch (err: unknown) {
      void NativeBridge.hapticError();
      setError(
        err instanceof Error ? err.message : 'Não foi possível enviar o convite.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleChangeRole = async (shareId: string, nextRole: ShareRole) => {
    setBusyShareId(shareId);
    setError(null);
    setFeedback(null);
    try {
      await updateShareMemberRole(targetType, targetId, shareId, nextRole);
      void NativeBridge.hapticLightImpact();
      setDetails((prev) =>
        prev
          ? {
              ...prev,
              members: prev.members.map((m) =>
                m.id === shareId ? { ...m, role: nextRole } : m
              ),
            }
          : prev
      );
      setFeedback('Permissão atualizada.');
      void onChanged();
    } catch (err: unknown) {
      void NativeBridge.hapticError();
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível atualizar a permissão.'
      );
    } finally {
      setBusyShareId(null);
    }
  };

  const handleRemoveMember = async (shareId: string) => {
    setBusyShareId(shareId);
    setError(null);
    setFeedback(null);
    try {
      await removeShareMember(targetType, targetId, shareId);
      void NativeBridge.hapticLightImpact();
      setDetails((prev) =>
        prev
          ? {
              ...prev,
              members: prev.members.filter((m) => m.id !== shareId),
            }
          : prev
      );
      setFeedback('Acesso removido.');
      void onChanged();
    } catch (err: unknown) {
      void NativeBridge.hapticError();
      setError(
        err instanceof Error ? err.message : 'Não foi possível remover o acesso.'
      );
    } finally {
      setBusyShareId(null);
    }
  };

  const handleLeave = async () => {
    const resolvedOwnerId = details?.ownerId ?? ownerId;
    if (!resolvedOwnerId) return;

    setIsLeaving(true);
    setError(null);
    try {
      await leaveSharedTarget(targetType, targetId, resolvedOwnerId);
      void NativeBridge.hapticMediumImpact();
      await onChanged();
      onLeft?.();
      onClose();
    } catch (err: unknown) {
      void NativeBridge.hapticError();
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível sair do compartilhamento.'
      );
    } finally {
      setIsLeaving(false);
    }
  };

  const hasDirectMembership = Boolean(
    details?.members.some((m) => m.userId === currentUserId)
  );
  const canManage = isOwner || details?.accessRole === 'owner';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs pt-[calc(var(--safe-top,0px)+1rem)] pb-[calc(var(--safe-bottom,0px)+1rem)]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[88vh] bg-zinc-900 border border-zinc-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-9 h-9 rounded-xl bg-cyan-500/10 border border-cyan-500/25 flex items-center justify-center shrink-0 text-cyan-400"
              style={
                targetType === 'list' && targetColor
                  ? { borderColor: `${targetColor}55`, color: targetColor }
                  : undefined
              }
            >
              {targetType === 'list' ? (
                <FolderKanban className="w-4 h-4" />
              ) : (
                <Users className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-zinc-100 truncate">
                {targetType === 'list'
                  ? 'Compartilhar Lista'
                  : 'Compartilhar Tarefa'}
              </h2>
              <p className="text-xs text-zinc-400 truncate">{targetTitle}</p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Fechar modal de compartilhamento"
            onClick={onClose}
            className="min-w-11 min-h-11 md:min-w-9 md:min-h-9 flex items-center justify-center rounded-xl text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 active:scale-95 transition-all"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Corpo */}
        <div className="flex-1 native-scroll-container p-5 space-y-4">
          {isOffline ? (
            <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-start gap-3">
              <WifiOff className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-xs font-semibold text-amber-200">
                  Você está offline
                </p>
                <p className="text-xs text-amber-300/80 leading-relaxed">
                  Conecte-se à internet para convidar pessoas ou gerenciar
                  permissões de compartilhamento.
                </p>
              </div>
            </div>
          ) : isLoading ? (
            <div className="py-10 flex flex-col items-center justify-center gap-2 text-zinc-400">
              <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
              <span className="text-xs">Carregando compartilhamentos...</span>
            </div>
          ) : (
            <>
              {/* Proprietário */}
              {details && (
                <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-zinc-950/60 border border-zinc-800/80">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 font-bold text-xs flex items-center justify-center shrink-0">
                      {details.ownerEmail.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-zinc-100 truncate select-text">
                        {details.ownerEmail}
                      </div>
                      <div className="text-2xs text-zinc-500">
                        {canManage ? 'Você é o proprietário' : 'Proprietário'}
                      </div>
                    </div>
                  </div>
                  <ShareBadge size="xs" variant="owner" label="Dono" />
                </div>
              )}

              {/* Aviso de acesso herdado de lista compartilhada */}
              {details?.inheritedFromList && (
                <div className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/25 text-xs text-cyan-200 leading-relaxed">
                  Esta tarefa pertence à lista compartilhada{' '}
                  <strong className="text-cyan-100">
                    {details.inheritedFromList.listName}
                  </strong>
                  . O acesso a ela é herdado da lista.
                </div>
              )}

              {/* Formulário de Convite (somente proprietário) */}
              {canManage && (
                <form
                  onSubmit={(e) => void handleInviteSubmit(e)}
                  className="p-3.5 rounded-xl bg-zinc-950/60 border border-zinc-800/90 space-y-3"
                >
                  <label
                    htmlFor="share-email-input"
                    className="block text-xs font-semibold uppercase tracking-wider text-zinc-400"
                  >
                    Convidar por e-mail
                  </label>

                  <div className="relative">
                    <Mail className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="share-email-input"
                      type="email"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="pessoa@email.com"
                      disabled={isSubmitting}
                      className="w-full pl-9 pr-3 py-2 rounded-xl bg-zinc-900 border border-zinc-700/80 focus:border-cyan-500 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none select-text"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CustomSegmentedControl<ShareRole>
                      size="sm"
                      value={inviteRole}
                      onChange={setInviteRole}
                      options={[
                        {
                          value: 'editor',
                          label: 'Editor',
                          icon: <Pencil className="w-3 h-3" />,
                        },
                        {
                          value: 'viewer',
                          label: 'Visualizador',
                          icon: <Eye className="w-3 h-3" />,
                        },
                      ]}
                    />

                    <button
                      type="submit"
                      disabled={isSubmitting || !inviteEmail.trim()}
                      className="px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-45 text-xs font-semibold text-white flex items-center gap-1.5 transition-colors active:scale-95"
                    >
                      {isSubmitting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      <span>Convidar</span>
                    </button>
                  </div>

                  <p className="text-xs text-zinc-500 leading-relaxed">
                    {inviteRole === 'editor'
                      ? targetType === 'list'
                        ? 'Editor pode criar, editar e concluir tarefas nesta lista.'
                        : 'Editor pode editar detalhes e concluir esta tarefa.'
                      : 'Visualizador tem acesso somente leitura.'}
                  </p>
                </form>
              )}

              {/* Mensagens de erro ou sucesso */}
              {error && (
                <div className="px-3 py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
                  <span>{error}</span>
                </div>
              )}

              {feedback && (
                <div className="px-3 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
                  <span>{feedback}</span>
                </div>
              )}

              {/* Lista de Colaboradores */}
              {details && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      Pessoas com acesso ({details.members.length})
                    </span>
                  </div>

                  {details.members.length === 0 ? (
                    <div className="py-5 px-3 rounded-xl bg-zinc-950/40 border border-dashed border-zinc-800 text-center">
                      <p className="text-xs text-zinc-500">
                        Nenhuma pessoa convidada ainda.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {details.members.map((member) => (
                        <ShareMemberRow
                          key={member.id}
                          member={member}
                          canManage={canManage}
                          isBusy={busyShareId === member.id}
                          onChangeRole={(id, role) =>
                            void handleChangeRole(id, role)
                          }
                          onRemove={(id) => void handleRemoveMember(id)}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Botão de Sair (para colaboradores com vínculo direto) */}
              {!canManage && hasDirectMembership && (
                <div className="pt-2 border-t border-zinc-800/80">
                  {confirmLeave ? (
                    <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 space-y-2.5">
                      <p className="text-xs text-red-200">
                        Deseja sair deste compartilhamento? Você deixará de ver{' '}
                        {targetType === 'list'
                          ? 'esta lista e suas tarefas.'
                          : 'esta tarefa.'}
                      </p>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={isLeaving}
                          onClick={() => setConfirmLeave(false)}
                          className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={isLeaving}
                          onClick={() => void handleLeave()}
                          className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-semibold text-white flex items-center gap-1.5"
                        >
                          {isLeaving && (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          )}
                          <span>Confirmar saída</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        void NativeBridge.hapticLightImpact();
                        setConfirmLeave(true);
                      }}
                      className="w-full py-2.5 px-3 rounded-xl bg-zinc-800/80 hover:bg-red-500/15 hover:text-red-300 border border-zinc-700/70 hover:border-red-500/30 text-xs font-semibold text-zinc-300 flex items-center justify-center gap-2 transition-colors"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>
                        {targetType === 'list'
                          ? 'Sair desta lista compartilhada'
                          : 'Sair desta tarefa compartilhada'}
                      </span>
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
