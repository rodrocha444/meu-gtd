import React from 'react';
import {
  ChevronRight,
  FolderKanban,
  MailOpen,
  Pencil,
  Share2,
  Users,
} from 'lucide-react';
import type { TaskStatus } from '../../db/schema';
import type { ShareInvitation, UIList, UITask } from '../../types/task';
import { NativeBridge } from '../../lib/native';
import { ShareBadge } from '../atoms/ShareBadge';
import { ShareInvitationCard } from '../molecules/ShareInvitationCard';
import { TaskRow } from '../molecules/TaskRow';
import { CompletedTasksSection } from '../molecules/CompletedTasksSection';

interface SharedViewProps {
  pendingInvitations: ShareInvitation[];
  sharedWithMeLists: UIList[];
  sharedByMeLists: UIList[];
  sharedWithMeTasks: UITask[];
  sharedByMeTasks: UITask[];
  listMap: Record<string, UIList>;
  selectedTaskId: string | null;
  respondingInviteId: string | null;
  onRespondInvitation: (
    invitation: ShareInvitation,
    action: 'accept' | 'decline'
  ) => void;
  onSelectList: (listId: string) => void;
  onRenameList?: (list: UIList) => void;
  onOpenShareList: (list: UIList) => void;
  onSelectTask: (task: UITask) => void;
  onToggleStatus: (task: UITask, targetStatus?: TaskStatus) => void;
  onDeleteTask: (task: UITask) => void;
  getTaskCountForList: (listId: string) => number;
}

export const SharedView: React.FC<SharedViewProps> = ({
  pendingInvitations,
  sharedWithMeLists,
  sharedByMeLists,
  sharedWithMeTasks,
  sharedByMeTasks,
  listMap,
  selectedTaskId,
  respondingInviteId,
  onRespondInvitation,
  onSelectList,
  onRenameList,
  onOpenShareList,
  onSelectTask,
  onToggleStatus,
  onDeleteTask,
  getTaskCountForList,
}) => {
  const pendingReceivedTasks = sharedWithMeTasks.filter(
    (t) => t.status === 'pending'
  );
  const completedReceivedTasks = sharedWithMeTasks.filter(
    (t) => t.status === 'completed'
  );
  const pendingOwnedSharedTasks = sharedByMeTasks.filter(
    (t) => t.status === 'pending'
  );

  const isCompletelyEmpty =
    pendingInvitations.length === 0 &&
    sharedWithMeLists.length === 0 &&
    sharedWithMeTasks.length === 0 &&
    sharedByMeLists.length === 0 &&
    sharedByMeTasks.length === 0;

  if (isCompletelyEmpty) {
    return (
      <div className="h-64 flex flex-col items-center justify-center text-center px-6">
        <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center mb-3 text-cyan-400">
          <Users className="w-6 h-6" />
        </div>
        <p className="text-sm font-semibold text-zinc-200">
          Nenhum item compartilhado ainda
        </p>
        <p className="text-xs text-zinc-400 mt-1 max-w-xs leading-relaxed">
          Abra qualquer projeto ou tarefa e toque em{' '}
          <strong className="text-zinc-200">Compartilhar</strong> para convidar
          outras pessoas por e-mail.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 1. Convites Pendentes */}
      {pendingInvitations.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center gap-2">
            <MailOpen className="w-4 h-4 text-cyan-400" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-cyan-300">
              Convites Pendentes ({pendingInvitations.length})
            </h2>
          </div>

          <div className="space-y-2">
            {pendingInvitations.map((inv) => (
              <ShareInvitationCard
                key={inv.id}
                invitation={inv}
                isResponding={respondingInviteId === inv.id}
                onAccept={(item) => onRespondInvitation(item, 'accept')}
                onDecline={(item) => onRespondInvitation(item, 'decline')}
              />
            ))}
          </div>
        </section>
      )}

      {/* 2. Listas Compartilhadas Comigo */}
      {sharedWithMeLists.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
            Listas Compartilhadas Comigo ({sharedWithMeLists.length})
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {sharedWithMeLists.map((list) => {
              const count = getTaskCountForList(list.id);
              return (
                <div
                  key={list.id}
                  onClick={() => {
                    void NativeBridge.hapticLightImpact();
                    onSelectList(list.id);
                  }}
                  className="p-3.5 rounded-2xl bg-zinc-900/90 border border-zinc-800/80 hover:border-cyan-500/35 cursor-pointer transition-all flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-9 h-9 rounded-xl bg-zinc-950 border border-zinc-800 flex items-center justify-center shrink-0"
                      style={{ borderColor: `${list.color}55` }}
                    >
                      <FolderKanban
                        className="w-4 h-4"
                        style={{ color: list.color }}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="text-sm font-semibold text-zinc-100 truncate">
                          {list.name}
                        </p>
                        {count > 0 && (
                          <span className="text-2xs font-semibold px-1.5 py-0.5 rounded-full bg-zinc-800 text-zinc-300">
                            {count}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        {list.ownerEmail && (
                          <span className="text-xs text-zinc-400 truncate">
                            De {list.ownerEmail}
                          </span>
                        )}
                        <ShareBadge
                          size="xs"
                          variant={
                            list.accessRole === 'viewer' ? 'readonly' : 'editor'
                          }
                          label={
                            list.accessRole === 'viewer'
                              ? 'Somente leitura'
                              : 'Editor'
                          }
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {list.accessRole !== 'viewer' && onRenameList && (
                      <button
                        type="button"
                        aria-label={`Renomear ${list.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void NativeBridge.hapticLightImpact();
                          onRenameList(list);
                        }}
                        className="p-1.5 rounded-lg text-zinc-400 hover:text-indigo-300 hover:bg-indigo-500/10 transition-colors touch-hit-expand"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`Detalhes do compartilhamento de ${list.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        void NativeBridge.hapticLightImpact();
                        onOpenShareList(list);
                      }}
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-cyan-300 hover:bg-cyan-500/10 transition-colors touch-hit-expand"
                    >
                      <Users className="w-4 h-4" />
                    </button>
                    <ChevronRight className="w-4 h-4 text-zinc-500" />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. Tarefas Individuais Compartilhadas Comigo */}
      {sharedWithMeTasks.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
            Tarefas Compartilhadas Comigo ({pendingReceivedTasks.length})
          </h2>

          {pendingReceivedTasks.map((task) => {
            const listLabel = task.sharedListName ?? 'Compartilhada';
            return (
              <TaskRow
                key={task.id}
                task={task}
                listName={listLabel}
                isSelected={selectedTaskId === task.id}
                onSelect={onSelectTask}
                onToggleStatus={onToggleStatus}
                onDelete={onDeleteTask}
              />
            );
          })}

          {completedReceivedTasks.length > 0 && (
            <CompletedTasksSection
              completedTasks={completedReceivedTasks}
              listMap={listMap}
              selectedTaskId={selectedTaskId}
              onSelectTask={onSelectTask}
              onToggleStatus={onToggleStatus}
              onDeleteTask={onDeleteTask}
            />
          )}
        </section>
      )}

      {/* 4. Compartilhados por Mim */}
      {(sharedByMeLists.length > 0 || pendingOwnedSharedTasks.length > 0) && (
        <section className="space-y-3 pt-2 border-t border-zinc-800/70">
          <div className="flex items-center gap-2">
            <Share2 className="w-3.5 h-3.5 text-indigo-400" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
              Compartilhados por Mim
            </h2>
          </div>

          {sharedByMeLists.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {sharedByMeLists.map((list) => {
                const count = getTaskCountForList(list.id);
                return (
                  <div
                    key={list.id}
                    onClick={() => {
                      void NativeBridge.hapticLightImpact();
                      onSelectList(list.id);
                    }}
                    className="p-3.5 rounded-2xl bg-zinc-900/70 border border-zinc-800/80 hover:border-indigo-500/35 cursor-pointer transition-all flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <FolderKanban
                        className="w-4 h-4 shrink-0"
                        style={{ color: list.color }}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-semibold text-zinc-100 truncate">
                            {list.name}
                          </span>
                          {count > 0 && (
                            <span className="text-2xs font-semibold px-1.5 py-0.5 rounded-full bg-zinc-800 text-zinc-400">
                              {count}
                            </span>
                          )}
                        </div>
                        <div className="mt-1">
                          <ShareBadge
                            size="xs"
                            variant="shared"
                            label={`${list.shareCount ?? 1} ${
                              (list.shareCount ?? 1) === 1
                                ? 'membro'
                                : 'membros'
                            }`}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {onRenameList && (
                        <button
                          type="button"
                          aria-label={`Renomear ${list.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            void NativeBridge.hapticLightImpact();
                            onRenameList(list);
                          }}
                          className="p-1.5 rounded-lg text-zinc-400 hover:text-indigo-300 hover:bg-indigo-500/10 transition-colors touch-hit-expand"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={`Gerenciar membros de ${list.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void NativeBridge.hapticLightImpact();
                          onOpenShareList(list);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200 shrink-0 transition-colors"
                      >
                        Gerenciar
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {pendingOwnedSharedTasks.length > 0 && (
            <div className="space-y-1">
              {pendingOwnedSharedTasks.map((task) => {
                const listName = listMap[task.listId]?.name ?? 'Inbox';
                return (
                  <TaskRow
                    key={task.id}
                    task={task}
                    listName={listName}
                    isSelected={selectedTaskId === task.id}
                    onSelect={onSelectTask}
                    onToggleStatus={onToggleStatus}
                    onDelete={onDeleteTask}
                  />
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
