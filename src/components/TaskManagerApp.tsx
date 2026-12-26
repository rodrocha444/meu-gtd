import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  KeyRound,
  MailOpen,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type { ProjectViewMode, ShareTargetType, TaskStatus } from '../db/schema';
import {
  getDefaultSystemLists,
  purgeExpiredTrashInDb,
  emptyTrashInDb,
} from '../db/client';
import { performFullSync } from '../db/syncManager';
import {
  enqueueMutation,
  getPendingCount,
  setActiveSyncUserId,
  applyPendingMutationsToTasks,
  applyPendingMutationsToLists,
  applyPendingMutationsToNotes,
  applyPendingMutationsToNoteFolders,
} from '../db/syncQueue';
import type { AuthUser } from '../lib/auth';
import { respondToShareInvitation } from '../lib/sharing';
import { NativeBridge } from '../lib/native';
import { NotificationService } from '../lib/notifications';
import { parseQuickCaptureInput } from '../utils/nlpParser';
import { calculateNextDueDate } from '../utils/recurrence';
import { resetChecklistsInContent } from '../utils/markdownConverter';
import {
  compareTasksByDayThenPriority,
  compareTasksByPriorityThenDay,
  compareCompletedTasks,
} from '../utils/taskSorter';
import { isDescendantFolder } from '../utils/folderUtils';
import { CalendarView } from './CalendarView';
import type { CustomSelectOption } from './ui/CustomControls';
import {
  DatabaseErrorModal,
  type DatabaseErrorInfo,
  isNetworkOrOfflineError,
} from './ui/DatabaseErrorModal';
import { ConfirmModal } from './ui/ConfirmModal';
import { NewProjectModal } from './ui/NewProjectModal';
import { NewFolderModal } from './ui/NewFolderModal';
import { Sidebar, type AppNavigationMode } from './organisms/Sidebar';
import { MobileDrawer } from './organisms/MobileDrawer';
import { MainHeader } from './organisms/MainHeader';
import { TaskList } from './organisms/TaskList';
import { KanbanBoard } from './organisms/KanbanBoard';
import { ProjectsHub } from './organisms/ProjectsHub';
import { NotesView } from './organisms/NotesView';
import { NoteEditorSheet } from './organisms/NoteEditorSheet';
import { SpreadsheetEditorSheet } from './organisms/SpreadsheetEditorSheet';
import { PdfReaderPage } from './organisms/PdfReaderPage';
import { uploadPdfNote } from '../lib/pdfFiles';
import {
  createDefaultWorkbook,
  serializeWorkbook,
} from '../utils/spreadsheet';
import { TrashView } from './organisms/TrashView';
import { SettingsView } from './organisms/SettingsView';
import { QuickCaptureBar } from './organisms/QuickCaptureBar';
import { TaskDetailSheet } from './organisms/TaskDetailSheet';
import { SharedView } from './organisms/SharedView';
import { ShareModal } from './organisms/ShareModal';
import { isExpiredTrash } from '../utils/trash';
import { createDefaultKanbanColumns } from '../utils/kanban';
import type { ProjectStat } from './molecules/ProjectCard';
import type {
  KanbanColumn,
  ShareInvitation,
  UIList,
  UITask,
  SmartViewId,
} from '../types/task';
import type { UINote, UINoteFolder } from '../types/note';

export type { UIList, UITask, SmartViewId };

let activeCacheUserId = '';

function getCacheKeys() {
  const prefix = activeCacheUserId ? `meu_gtd_${activeCacheUserId}` : 'meu_gtd';
  return {
    LISTS: `${prefix}_cached_lists`,
    TASKS: `${prefix}_cached_tasks`,
    NOTE_FOLDERS: `${prefix}_cached_note_folders`,
    NOTES: `${prefix}_cached_notes`,
    INVITATIONS: `${prefix}_cached_invitations`,
  };
}

function loadCachedInvitations(): ShareInvitation[] {
  try {
    const raw = localStorage.getItem(getCacheKeys().INVITATIONS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ShareInvitation[]) : [];
  } catch {
    return [];
  }
}

function saveInvitationsCache(invitations: ShareInvitation[]) {
  try {
    localStorage.setItem(getCacheKeys().INVITATIONS, JSON.stringify(invitations));
  } catch {
    // ignore
  }
}

function loadCachedLists(): UIList[] {
  try {
    const raw = localStorage.getItem(getCacheKeys().LISTS);
    const parsed = raw ? JSON.parse(raw) : [];
    const filteredParsed = Array.isArray(parsed)
      ? parsed.filter((l: UIList) => l.id !== 'waiting_for')
      : [];
    const base: UIList[] =
      filteredParsed.length > 0
        ? filteredParsed
        : getDefaultSystemLists();
    return applyPendingMutationsToLists(base);
  } catch {
    return getDefaultSystemLists();
  }
}

function loadCachedTasks(): UITask[] {
  try {
    const raw = localStorage.getItem(getCacheKeys().TASKS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const base: UITask[] =
      Array.isArray(parsed) && parsed.length > 0
        ? parsed
        : [];
    const applied = applyPendingMutationsToTasks(base as any) as UITask[];
    return applied
      .filter((t) => !isExpiredTrash(t.deletedAt))
      .map((t) => (t.listId === 'waiting_for' ? { ...t, listId: 'inbox' } : t));
  } catch {
    return [];
  }
}

function loadCachedNoteFolders(): UINoteFolder[] {
  try {
    const raw = localStorage.getItem(getCacheKeys().NOTE_FOLDERS);
    const parsed = raw ? JSON.parse(raw) : [];
    const base: UINoteFolder[] =
      Array.isArray(parsed) && parsed.length > 0 ? parsed : [];
    return applyPendingMutationsToNoteFolders(base);
  } catch {
    return [];
  }
}

function loadCachedNotes(): UINote[] {
  try {
    const raw = localStorage.getItem(getCacheKeys().NOTES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const base: UINote[] =
      Array.isArray(parsed) && parsed.length > 0 ? parsed : [];
    const applied = applyPendingMutationsToNotes(base);
    return applied.filter((n) => !isExpiredTrash(n.deletedAt));
  } catch {
    return [];
  }
}

function saveCache(lists: UIList[], tasks: UITask[]) {
  try {
    const keys = getCacheKeys();
    const cleanTasks = tasks.filter((t) => !isExpiredTrash(t.deletedAt));
    localStorage.setItem(keys.LISTS, JSON.stringify(lists));
    localStorage.setItem(keys.TASKS, JSON.stringify(cleanTasks));
  } catch {
    // Modo anônimo ou limite de quota atingido
  }
}

function saveNotesCache(folders: UINoteFolder[], notes: UINote[]) {
  try {
    const keys = getCacheKeys();
    const cleanNotes = notes.filter((n) => !isExpiredTrash(n.deletedAt));
    localStorage.setItem(keys.NOTE_FOLDERS, JSON.stringify(folders));
    localStorage.setItem(keys.NOTES, JSON.stringify(cleanNotes));
  } catch {
    // Modo anônimo ou limite de quota atingido
  }
}

function hasPendingInboxTasks(taskList: UITask[]): boolean {
  return taskList.some(
    (t) =>
      !t.deletedAt &&
      !t.sharedVia &&
      t.status === 'pending' &&
      t.listId === 'inbox'
  );
}

export interface TaskManagerAppProps {
  user: AuthUser;
  onUserUpdated: (user: AuthUser) => void;
  onLogout: () => Promise<void> | void;
}

/**
 * Componente Principal da Aplicação (TickTick Core + Método GTD + Calendário & Repetições)
 * Orquestrador estruturado segundo Atomic Design com arquitetura Offline-First (Local-First)
 */
export const TaskManagerApp: React.FC<TaskManagerAppProps> = ({
  user,
  onUserUpdated,
  onLogout,
}) => {
  // Garante isolamento do cache local e da fila de sincronização para a conta autenticada
  activeCacheUserId = user.id;
  setActiveSyncUserId(user.id);

  const [lists, setLists] = useState<UIList[]>(() => {
    const cached = loadCachedLists();
    if (cached.length > 0) return cached;
    return getDefaultSystemLists();
  });
  const [tasks, setTasks] = useState<UITask[]>(() => loadCachedTasks());
  const [pendingCount, setPendingCount] = useState<number>(() => getPendingCount());
  const [isLoading, setIsLoading] = useState<boolean>(() => {
    const raw = localStorage.getItem(getCacheKeys().LISTS);
    return !raw;
  });
  const hasUserSelectedViewRef = useRef(false);
  const hasResolvedInitialSyncRef = useRef(false);
  const [activeView, setActiveView] = useState<SmartViewId>(() =>
    hasPendingInboxTasks(tasks) ? 'inbox' : 'today'
  );
  const [viewLayout, setViewLayout] = useState<'list' | 'kanban' | 'calendar'>('list');

  // Refs para dados mais recentes durante sincronização assíncrona
  const listsRef = useRef(lists);
  listsRef.current = lists;
  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;

  // Navegação explícita com registro de escolha do usuário
  const handleSelectView = (viewId: SmartViewId) => {
    hasUserSelectedViewRef.current = true;
    setActiveView(viewId);
    const targetProject = listsRef.current.find(
      (l) => !l.isGtdSystem && l.id === viewId
    );
    if (targetProject) {
      setViewLayout(targetProject.viewMode === 'kanban' ? 'kanban' : 'list');
    } else if (viewLayout === 'kanban') {
      setViewLayout('list');
    }
  };

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [headerBarEl, setHeaderBarEl] = useState<HTMLDivElement | null>(null);
  const [headerHeight, setHeaderHeight] = useState<number>(0);

  useLayoutEffect(() => {
    if (!headerBarEl) return;
    const update = () => {
      const nextHeight = Math.ceil(headerBarEl.getBoundingClientRect().height);
      if (nextHeight > 0) {
        setHeaderHeight(nextHeight);
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(headerBarEl);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [headerBarEl]);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [quickInput, setQuickInput] = useState<string>('');
  const [syncState, setSyncState] = useState<'synced' | 'syncing' | 'offline'>(() => {
    return typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced';
  });
  const [recurrenceBanner, setRecurrenceBanner] = useState<string | null>(null);
  const [syncNoticeBanner, setSyncNoticeBanner] = useState<string | null>(null);
  const [dbError, setDbError] = useState<DatabaseErrorInfo | null>(null);

  // Modo de Navegação Principal: Tarefas GTD vs Anotações / Rascunhos
  const [appMode, setAppMode] = useState<AppNavigationMode>('tasks');

  // Controle de Pastas e Anotações
  const [noteFolders, setNoteFolders] = useState<UINoteFolder[]>(() =>
    loadCachedNoteFolders()
  );
  const [notes, setNotes] = useState<UINote[]>(() => loadCachedNotes());
  const [activeFolderId, setActiveFolderId] = useState<string>('all');
  const [selectedNote, setSelectedNote] = useState<UINote | null>(null);
  const [activePdfId, setActivePdfId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      return new URLSearchParams(window.location.search).get('pdf');
    } catch {
      return null;
    }
  });
  const [activeSpreadsheetId, setActiveSpreadsheetId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      return new URLSearchParams(window.location.search).get('sheet');
    } catch {
      return null;
    }
  });
  const [noteEditorMode, setNoteEditorMode] = useState<'edit' | 'preview'>('preview');
  const [isUploadingPdf, setIsUploadingPdf] = useState(false);

  // Sincroniza o botão Voltar do navegador/dispositivo com as páginas dedicadas de PDF e Planilha
  useEffect(() => {
    const handlePopState = () => {
      try {
        const params = new URLSearchParams(window.location.search);
        setActivePdfId(params.get('pdf'));
        setActiveSpreadsheetId(params.get('sheet'));
      } catch {
        setActivePdfId(null);
        setActiveSpreadsheetId(null);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const openPdfPage = useCallback((pdfId: string) => {
    setSelectedNote(null);
    setActiveSpreadsheetId(null);
    setActivePdfId(pdfId);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('sheet');
      url.searchParams.set('pdf', pdfId);
      window.history.pushState({ pdfId }, '', url.toString());
    } catch {
      // ignore
    }
  }, []);

  const closePdfPage = useCallback(() => {
    setActivePdfId(null);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('pdf')) {
        url.searchParams.delete('pdf');
        window.history.replaceState({}, '', url.toString());
      }
    } catch {
      // ignore
    }
  }, []);

  const openSpreadsheetPage = useCallback((sheetId: string) => {
    setSelectedNote(null);
    setActivePdfId(null);
    setActiveSpreadsheetId(sheetId);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('pdf');
      url.searchParams.set('sheet', sheetId);
      window.history.pushState({ sheetId }, '', url.toString());
    } catch {
      // ignore
    }
  }, []);

  const closeSpreadsheetPage = useCallback(() => {
    setActiveSpreadsheetId(null);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('sheet')) {
        url.searchParams.delete('sheet');
        window.history.replaceState({}, '', url.toString());
      }
    } catch {
      // ignore
    }
  }, []);
  const [isNewFolderModalOpen, setIsNewFolderModalOpen] = useState<boolean>(false);
  const [newFolderParentId, setNewFolderParentId] = useState<string | null>(null);
  const [folderToEdit, setFolderToEdit] = useState<UINoteFolder | null>(null);
  const [folderToDelete, setFolderToDelete] = useState<UINoteFolder | null>(null);
  const [noteToDelete, setNoteToDelete] = useState<UINote | null>(null);

  // Refs de pastas e notas para reconciliação atômica
  const noteFoldersRef = useRef(noteFolders);
  noteFoldersRef.current = noteFolders;
  const notesRef = useRef(notes);
  notesRef.current = notes;

  // Controle de Projetos GTD e Agrupamento
  const [isProjectsCollapsed, setIsProjectsCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('meu_gtd_projects_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [isNewProjectModalOpen, setIsNewProjectModalOpen] = useState<boolean>(false);
  const [projectToEdit, setProjectToEdit] = useState<UIList | null>(null);
  const [projectToDelete, setProjectToDelete] = useState<UIList | null>(null);
  const [taskToDelete, setTaskToDelete] = useState<UITask | null>(null);
  const [taskToComplete, setTaskToComplete] = useState<UITask | null>(null);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState<boolean>(false);
  const [isClearCompletedModalOpen, setIsClearCompletedModalOpen] = useState<boolean>(false);
  const [isEmptyTrashModalOpen, setIsEmptyTrashModalOpen] = useState<boolean>(false);

  // Estado de Compartilhamento (Listas, Tarefas e Convites Pendentes)
  const [pendingInvitations, setPendingInvitations] = useState<ShareInvitation[]>(() =>
    loadCachedInvitations()
  );
  const [respondingInviteId, setRespondingInviteId] = useState<string | null>(null);
  const [shareTarget, setShareTarget] = useState<{
    type: ShareTargetType;
    id: string;
    title: string;
    color?: string;
    ownerId?: string;
  } | null>(null);
  const lastAutoSyncAtRef = useRef<number>(Date.now());
  const consecutiveNetworkFailuresRef = useRef<number>(0);
  const silentRetryTimerRef = useRef<number | null>(null);

  const handleToggleProjectsCollapsed = () => {
    setIsProjectsCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('meu_gtd_projects_collapsed', String(next));
      } catch {
        // Ignora erros de storage restrito
      }
      return next;
    });
  };

  // Helper para contagem de notas por pasta
  const getNoteCountForFolder = (folderId: string): number => {
    return notes.filter((n) => !n.deletedAt && n.folderId === folderId).length;
  };

  // Helper unificado para contagem de tarefas pendentes ou concluídas por view
  const getTaskCountForView = (viewId: string): number => {
    if (viewId === 'trash') {
      return tasks.filter((t) => Boolean(t.deletedAt)).length;
    }

    if (viewId === 'shared') {
      const pendingSharedTasksCount = tasks.filter(
        (t) =>
          !t.deletedAt &&
          t.status === 'pending' &&
          t.sharedVia === 'task'
      ).length;
      return pendingInvitations.length + pendingSharedTasksCount;
    }

    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    const endOfTodayTime = endOfToday.getTime();

    const tenDaysFromNow = new Date();
    tenDaysFromNow.setDate(tenDaysFromNow.getDate() + 10);
    tenDaysFromNow.setHours(23, 59, 59, 999);
    const tenDaysTime = tenDaysFromNow.getTime();

    return tasks.filter(
      (t) =>
        !t.deletedAt &&
        (viewId === 'completed'
          ? t.status === 'completed'
          : t.status === 'pending' &&
            (viewId === 'today'
              ? (t.sharedVia ? true : t.listId !== 'inbox') &&
                t.dueDate !== null &&
                t.dueDate <= endOfTodayTime
              : viewId === 'next_days' || viewId === 'next_7_days'
              ? (t.sharedVia ? true : t.listId !== 'inbox') &&
                t.dueDate !== null &&
                t.dueDate > endOfTodayTime
              : viewId === 'next_actions'
              ? !t.sharedVia &&
                t.listId === 'next_actions' &&
                (t.dueDate === null || t.dueDate <= tenDaysTime)
              : viewId === 'inbox' || viewId === 'someday'
              ? !t.sharedVia && t.listId === viewId
              : t.sharedVia !== 'task' && t.listId === viewId))
    ).length;
  };

  // Notificador unificado de erros de persistência (apenas para erros críticos não relacionados a offline)
  const reportDbError = (params: {
    operation: string;
    error: unknown;
    customTitle?: string;
    customMessage?: string;
    onRetry?: () => Promise<void> | void;
  }) => {
    const isNet = isNetworkOrOfflineError(params.error);
    if (isNet) {
      setSyncState('offline');
      return;
    }

    void NativeBridge.hapticError();
    const detailMsg =
      params.error instanceof Error
        ? params.error.message
        : typeof params.error === 'string'
        ? params.error
        : 'Erro inesperado na comunicação com o banco de dados';

    setDbError({
      title: params.customTitle ?? 'Erro no Banco de Dados',
      message:
        params.customMessage ??
        'Ocorreu um erro ao comunicar com o banco de dados. A alteração foi salva localmente.',
      operation: params.operation,
      detail: detailMsg,
      isNetworkError: false,
      onRetry: params.onRetry,
    });
  };

  // Executa sincronização bidirecional em segundo plano (Push Outbox + Pull Remoto com reconciliação LWW)
  const triggerSync = async (isManual = false, silent = false) => {
    if (silentRetryTimerRef.current !== null) {
      window.clearTimeout(silentRetryTimerRef.current);
      silentRetryTimerRef.current = null;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      consecutiveNetworkFailuresRef.current = 0;
      setSyncState('offline');
      if (isManual) {
        void NativeBridge.hapticLightImpact();
      }
      return;
    }

    lastAutoSyncAtRef.current = Date.now();
    if (!silent) {
      setSyncState('syncing');
    }
    try {
      const result = await performFullSync(
        listsRef.current,
        tasksRef.current,
        noteFoldersRef.current,
        notesRef.current
      );
      if (result.isServerError) {
        consecutiveNetworkFailuresRef.current = 0;
        if (!silent) {
          setSyncState('synced');
          reportDbError({
            operation: 'Sincronização',
            error: result.error,
            onRetry: () => triggerSync(true),
          });
        } else {
          const serverMsg =
            result.error instanceof Error && result.error.message
              ? result.error.message
              : 'Erro no servidor ao sincronizar.';
          setSyncNoticeBanner(
            `Falha no servidor ao sincronizar (${serverMsg}). Suas alterações continuam salvas localmente.`
          );
        }
      } else if (result.offline) {
        const browserOnline =
          typeof navigator === 'undefined' || navigator.onLine;
        if (silent && browserOnline) {
          consecutiveNetworkFailuresRef.current += 1;
          if (consecutiveNetworkFailuresRef.current < 2) {
            // Tolera uma oscilação pontual em segundo plano antes de exibir o banner Offline
            silentRetryTimerRef.current = window.setTimeout(() => {
              silentRetryTimerRef.current = null;
              void triggerSync(false, true);
            }, 4_000);
          } else {
            setSyncState('offline');
          }
        } else {
          consecutiveNetworkFailuresRef.current = 0;
          setSyncState('offline');
          if (isManual) {
            void NativeBridge.hapticLightImpact();
          }
        }
      } else if (result.success) {
        consecutiveNetworkFailuresRef.current = 0;
        if (result.lists && result.tasks) {
          listsRef.current = result.lists;
          tasksRef.current = result.tasks;
          setLists(result.lists);
          setTasks(result.tasks);
          saveCache(result.lists, result.tasks);

          if (!hasUserSelectedViewRef.current && !hasResolvedInitialSyncRef.current) {
            hasResolvedInitialSyncRef.current = true;
            setActiveView(hasPendingInboxTasks(result.tasks) ? 'inbox' : 'today');
          } else {
            hasResolvedInitialSyncRef.current = true;
          }
        }
        if (result.noteFolders && result.notes) {
          noteFoldersRef.current = result.noteFolders;
          notesRef.current = result.notes;
          setNoteFolders(result.noteFolders);
          setNotes(result.notes);
          saveNotesCache(result.noteFolders, result.notes);
        }
        if (result.pendingInvitations !== undefined) {
          setPendingInvitations(result.pendingInvitations);
          saveInvitationsCache(result.pendingInvitations);
        }
        if (result.skippedCount && result.skippedCount > 0) {
          setSyncNoticeBanner(
            'Algumas alterações em itens compartilhados não puderam ser salvas por falta de permissão de edição. Os dados foram atualizados.'
          );
        }
        setSyncState('synced');
        if (isManual) {
          void NativeBridge.hapticSwipeAction();
        }
        // Se novas mutações entraram na fila enquanto este sync estava em voo, dispara um follow-up imediato
        if (
          getPendingCount() > 0 &&
          (typeof navigator === 'undefined' || navigator.onLine)
        ) {
          window.setTimeout(() => {
            void triggerSync(false, true);
          }, 150);
        }
      }
    } catch (err: unknown) {
      console.warn('Erro ao sincronizar com Cloudflare D1:', err);
      if (isNetworkOrOfflineError(err)) {
        setSyncState('offline');
      } else {
        setSyncState('synced');
      }
      if (!silent) {
        reportDbError({
          operation: 'Sincronização',
          error: err,
        });
      }
    } finally {
      setIsLoading(false);
    }
  };

  // Mantém o cache local atualizado após mutações em memória
  useEffect(() => {
    if (lists.length > 0 || tasks.length > 0) {
      saveCache(lists, tasks);
    }
  }, [lists, tasks]);

  // Listener para atualizações na fila de sincronização (outbox)
  useEffect(() => {
    const handleQueueChange = (e: Event) => {
      const custom = e as CustomEvent<{ pendingCount: number }>;
      if (custom.detail && typeof custom.detail.pendingCount === 'number') {
        setPendingCount(custom.detail.pendingCount);
      } else {
        setPendingCount(getPendingCount());
      }
    };
    window.addEventListener('meu_gtd_sync_queue_change', handleQueueChange);
    return () => {
      window.removeEventListener('meu_gtd_sync_queue_change', handleQueueChange);
    };
  }, []);

  // Inicialização Local-First: dados locais já exibidos; sincroniza novidades se online
  useEffect(() => {
    void purgeExpiredTrashInDb();
    void triggerSync(false);
    void NotificationService.requestPermissions().then((granted) => {
      if (granted && tasksRef.current.length > 0) {
        void NotificationService.syncAllReminders(tasksRef.current);
      }
    });
  }, []);

  // Monitora conectividade online/offline da rede
  useEffect(() => {
    const handleOnline = () => {
      void triggerSync(false);
    };
    const handleOffline = () => {
      setSyncState('offline');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const isViewingSharedContext = useMemo(() => {
    if (activeView === 'shared') return true;
    const activeList = lists.find((l) => !l.isGtdSystem && l.id === activeView);
    return Boolean(
      activeList && (activeList.isSharedWithMe || (activeList.shareCount ?? 0) > 0)
    );
  }, [activeView, lists]);

  // Ao abrir um projeto compartilhado ou a aba Compartilhadas, busca novidades de imediato (com throttle leve)
  useEffect(() => {
    if (!isViewingSharedContext) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    if (Date.now() - lastAutoSyncAtRef.current < 4_000) return;
    void triggerSync(false, true);
  }, [activeView, isViewingSharedContext]);

  // Sincronização automática leve para colaboração (ao retomar foco/aba e polling adaptativo: 12s em compartilhados, 30s no restante)
  useEffect(() => {
    const AUTO_SYNC_THROTTLE_MS = 10_000;
    const RESUME_NETWORK_DELAY_MS = 500;
    const POLL_INTERVAL_MS = isViewingSharedContext ? 12_000 : 30_000;
    let resumeTimerId: number | null = null;

    const scheduleSyncOnResume = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        return;
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return;
      }
      if (Date.now() - lastAutoSyncAtRef.current < AUTO_SYNC_THROTTLE_MS) {
        return;
      }
      if (resumeTimerId !== null) {
        window.clearTimeout(resumeTimerId);
      }
      // Pequeno atraso para a pilha de rede do SO reconectar após voltar do background (iOS/Android/PWA)
      resumeTimerId = window.setTimeout(() => {
        resumeTimerId = null;
        if (
          typeof document !== 'undefined' &&
          document.visibilityState === 'visible' &&
          (typeof navigator === 'undefined' || navigator.onLine)
        ) {
          void triggerSync(false, true);
        }
      }, RESUME_NETWORK_DELAY_MS);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        scheduleSyncOnResume();
      }
    };

    const handleFocus = () => {
      scheduleSyncOnResume();
    };

    const intervalId = window.setInterval(() => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible' &&
        (typeof navigator === 'undefined' || navigator.onLine)
      ) {
        void triggerSync(false, true);
      }
    }, POLL_INTERVAL_MS);

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleFocus);
    return () => {
      if (resumeTimerId !== null) {
        window.clearTimeout(resumeTimerId);
      }
      if (silentRetryTimerRef.current !== null) {
        window.clearTimeout(silentRetryTimerRef.current);
        silentRetryTimerRef.current = null;
      }
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleFocus);
    };
  }, [isViewingSharedContext]);

  // Inicializa listeners nativos do Capacitor (Teclado + StatusBar Dark)
  useEffect(() => {
    let isMounted = true;
    void NativeBridge.syncStatusBarTheme('dark');
    let cleanupKeyboard: (() => void) | undefined;
    void NativeBridge.registerKeyboardListeners().then((fn) => {
      if (isMounted) {
        cleanupKeyboard = fn;
      } else {
        fn();
      }
    });
    return () => {
      isMounted = false;
      if (cleanupKeyboard) cleanupKeyboard();
    };
  }, []);

  // Auto-oculta o banner de confirmação de próxima recorrência
  useEffect(() => {
    if (!recurrenceBanner) return;
    const timer = window.setTimeout(() => setRecurrenceBanner(null), 4000);
    return () => window.clearTimeout(timer);
  }, [recurrenceBanner]);

  // Auto-oculta o banner de aviso de sincronização compartilhada
  useEffect(() => {
    if (!syncNoticeBanner) return;
    const timer = window.setTimeout(() => setSyncNoticeBanner(null), 6000);
    return () => window.clearTimeout(timer);
  }, [syncNoticeBanner]);

  // Fecha modais e drawer ao pressionar Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (taskToComplete) {
          setTaskToComplete(null);
        } else if (taskToDelete) {
          setTaskToDelete(null);
        } else if (projectToEdit) {
          setProjectToEdit(null);
        } else if (isNewProjectModalOpen) {
          setIsNewProjectModalOpen(false);
        } else if (projectToDelete) {
          setProjectToDelete(null);
        } else if (isClearCompletedModalOpen) {
          setIsClearCompletedModalOpen(false);
        } else if (isMobileDrawerOpen) {
          setIsMobileDrawerOpen(false);
        } else if (isEmptyTrashModalOpen) {
          setIsEmptyTrashModalOpen(false);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    taskToComplete,
    taskToDelete,
    projectToEdit,
    isNewProjectModalOpen,
    projectToDelete,
    isClearCompletedModalOpen,
    isMobileDrawerOpen,
    isEmptyTrashModalOpen,
  ]);

  // Opções customizadas para o CustomSelect de Listas (apenas listas do próprio usuário)
  const listSelectOptions = useMemo<CustomSelectOption<string>[]>(
    () =>
      lists
        .filter((l) => !l.isSharedWithMe)
        .map((l) => ({
          value: l.id,
          label: l.name,
          dotColor: l.color,
          description: l.isGtdSystem ? 'Lista do sistema GTD' : 'Projeto customizado',
        })),
    [lists]
  );

  // Itens ativos e lixeira filtrados
  const activeTasks = useMemo(() => tasks.filter((t) => !t.deletedAt), [tasks]);
  const trashTasks = useMemo(() => tasks.filter((t) => Boolean(t.deletedAt)), [tasks]);
  const activeNotes = useMemo(() => notes.filter((n) => !n.deletedAt), [notes]);
  const trashNotes = useMemo(() => notes.filter((n) => Boolean(n.deletedAt)), [notes]);
  const trashNotesCount = useMemo(() => trashNotes.length, [trashNotes]);
  const totalNotesCount = useMemo(() => activeNotes.length, [activeNotes]);

  // Listas e tarefas compartilhadas para a Smart View "Compartilhadas"
  const sharedWithMeLists = useMemo(
    () => lists.filter((l) => !l.isGtdSystem && Boolean(l.isSharedWithMe)),
    [lists]
  );

  const sharedByMeLists = useMemo(
    () =>
      lists.filter(
        (l) => !l.isGtdSystem && !l.isSharedWithMe && (l.shareCount ?? 0) > 0
      ),
    [lists]
  );

  const sharedWithMeTasks = useMemo(
    () =>
      activeTasks
        .filter((t) => t.sharedVia === 'task')
        .sort(compareTasksByDayThenPriority),
    [activeTasks]
  );

  const sharedByMeTasks = useMemo(
    () =>
      activeTasks
        .filter(
          (t) =>
            !t.sharedVia &&
            (t.shareCount ?? 0) > 0
        )
        .sort(compareTasksByDayThenPriority),
    [activeTasks]
  );

  // Filtra tarefas de acordo com a Smart List GTD ativa
  const filteredRootTasks = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);

    return tasks
      .filter((t) => !t.deletedAt)
      .filter((t) => {
        if (activeView === 'calendar') {
          return true;
        }
        if (activeView === 'projects' || activeView === 'shared') {
          return false;
        }
        if (activeView === 'completed') {
          return t.status === 'completed';
        }
        if (activeView === 'today') {
          return (
            (t.sharedVia ? true : t.listId !== 'inbox') &&
            ((t.dueDate !== null &&
              t.dueDate <= endOfToday.getTime() &&
              t.status === 'pending') ||
            (t.status === 'completed' &&
              t.completedAt !== null &&
              t.completedAt >= startOfToday.getTime() &&
              t.completedAt <= endOfToday.getTime()))
          );
        }
        if (activeView === 'next_days' || activeView === 'next_7_days') {
          return (
            (t.sharedVia ? true : t.listId !== 'inbox') &&
            t.dueDate !== null &&
            t.dueDate > endOfToday.getTime() &&
            t.status === 'pending'
          );
        }
        if (
          activeView === 'inbox' ||
          activeView === 'next_actions' ||
          activeView === 'someday'
        ) {
          return !t.sharedVia && t.listId === activeView;
        }
        return t.sharedVia !== 'task' && t.listId === activeView;
      })
      .sort((a, b) => {
        if (activeView === 'completed') {
          return compareCompletedTasks(a, b);
        }
        if (activeView === 'today') {
          return compareTasksByPriorityThenDay(a, b);
        }
        return compareTasksByDayThenPriority(a, b);
      });
  }, [tasks, activeView]);

  // Separa tarefas pendentes, futuras (para a lista especial Ações Seguintes) e concluídas
  const { pendingRootTasks, futureRootTasks, completedRootTasks } = useMemo(() => {
    if (activeView === 'completed') {
      return { pendingRootTasks: [], futureRootTasks: [], completedRootTasks: filteredRootTasks };
    }

    const tenDaysFromNow = new Date();
    tenDaysFromNow.setDate(tenDaysFromNow.getDate() + 10);
    tenDaysFromNow.setHours(23, 59, 59, 999);
    const tenDaysTime = tenDaysFromNow.getTime();

    const pending: UITask[] = [];
    const future: UITask[] = [];
    const completed: UITask[] = [];

    for (const t of filteredRootTasks) {
      if (t.status === 'completed') {
        completed.push(t);
      } else if (
        activeView === 'next_actions' &&
        t.dueDate !== null &&
        t.dueDate > tenDaysTime
      ) {
        future.push(t);
      } else {
        pending.push(t);
      }
    }
    return {
      pendingRootTasks: pending,
      futureRootTasks: future,
      completedRootTasks: completed,
    };
  }, [filteredRootTasks, activeView]);

  // Estatísticas de saúde GTD dos Projetos (Weekly Review)
  const projectStats = useMemo<ProjectStat[]>(() => {
    const customProjects = lists.filter((l) => !l.isGtdSystem);
    return customProjects.map((p) => {
      const projTasks = tasks.filter(
        (t) =>
          !t.deletedAt &&
          t.sharedVia !== 'task' &&
          t.listId === p.id
      );
      const completedTasks = projTasks.filter(
        (t) => t.status === 'completed'
      ).length;
      const pendingTasks = projTasks.filter(
        (t) => t.status === 'pending'
      ).length;
      const totalTasks = projTasks.length;
      const createdAt =
        typeof p.createdAt === 'number' && p.createdAt > 0
          ? p.createdAt
          : p.id.startsWith('proj-')
          ? Number(p.id.replace('proj-', '').split('-')[0]) || Date.now()
          : Date.now();
      return {
        id: p.id,
        name: p.name,
        color: p.color,
        viewMode: p.viewMode,
        totalTasks,
        completedTasks,
        pendingTasks,
        createdAt,
        ownerId: p.ownerId,
        ownerEmail: p.ownerEmail,
        accessRole: p.accessRole,
        isSharedWithMe: p.isSharedWithMe,
        shareCount: p.shareCount,
      };
    });
  }, [lists, tasks]);

  // Responder a convite de compartilhamento (Aceitar / Recusar)
  const handleRespondInvitation = async (
    invitation: ShareInvitation,
    action: 'accept' | 'decline'
  ) => {
    setRespondingInviteId(invitation.id);
    try {
      await respondToShareInvitation(invitation.id, invitation.targetType, action);
      const nextInvitations = pendingInvitations.filter(
        (inv) => inv.id !== invitation.id
      );
      setPendingInvitations(nextInvitations);
      saveInvitationsCache(nextInvitations);
      setRecurrenceBanner(
        action === 'accept'
          ? `Convite aceito: "${invitation.title}" já está disponível.`
          : `Convite recusado: "${invitation.title}".`
      );
      await triggerSync(false);
    } catch (err: unknown) {
      reportDbError({
        operation: 'Responder Convite',
        error: err,
        customTitle: 'Erro ao responder convite',
      });
    } finally {
      setRespondingInviteId(null);
    }
  };

  // Criar Novo Projeto GTD
  const handleCreateProject = (
    name: string,
    color: string,
    viewMode: ProjectViewMode = 'list'
  ) => {
    const cleanName = name.trim();
    if (!cleanName) return;

    const now = Date.now();
    const newProj: UIList = {
      id: `proj-${now}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      color: color,
      icon: 'folder',
      isGtdSystem: false,
      viewMode,
      kanbanColumns: createDefaultKanbanColumns(),
      sortOrder: lists.length + 1,
      createdAt: now,
      ownerId: user.id,
      ownerEmail: user.email,
      accessRole: 'owner',
      isSharedWithMe: false,
      shareCount: 0,
    };

    const nextLists = [...listsRef.current, newProj];
    listsRef.current = nextLists;
    setLists(nextLists);
    saveCache(nextLists, tasksRef.current);
    setIsNewProjectModalOpen(false);
    void NativeBridge.hapticSwipeAction();
    setViewLayout(viewMode);
    setActiveView(newProj.id);

    enqueueMutation({ type: 'CREATE_LIST', list: newProj, createdAt: now });
    void triggerSync();
  };

  // Atualizar propriedades de uma lista/projeto (ex: viewMode, kanbanColumns)
  const handleUpdateList = (
    listId: string,
    updates: Partial<
      Pick<UIList, 'name' | 'color' | 'icon' | 'viewMode' | 'kanbanColumns'>
    >
  ) => {
    const targetList = listsRef.current.find((l) => l.id === listId);
    if (!targetList || targetList.accessRole === 'viewer') return;

    const now = Date.now();
    const nextLists = listsRef.current.map((l) =>
      l.id === listId ? { ...l, ...updates } : l
    );
    listsRef.current = nextLists;
    setLists(nextLists);
    saveCache(nextLists, tasksRef.current);

    enqueueMutation({
      type: 'UPDATE_LIST',
      listId,
      ownerId: targetList.ownerId,
      updates,
      updatedAt: now,
    });
    void triggerSync();
  };

  // Renomear/editar Projeto GTD (próprio ou compartilhado com permissão de editor)
  const handleUpdateProject = (
    projectId: string,
    updates: { name: string; color: string; viewMode: ProjectViewMode }
  ) => {
    const cleanName = updates.name.trim();
    if (!cleanName) return;
    const targetList = listsRef.current.find((l) => l.id === projectId);
    if (!targetList || targetList.isGtdSystem || targetList.accessRole === 'viewer') return;

    handleUpdateList(projectId, {
      name: cleanName,
      color: updates.color,
      viewMode: updates.viewMode,
    });

    if (targetList.isSharedWithMe) {
      const nextTasks = tasksRef.current.map((t) =>
        t.listId === projectId && t.sharedVia === 'list'
          ? { ...t, sharedListName: cleanName }
          : t
      );
      tasksRef.current = nextTasks;
      setTasks(nextTasks);
      saveCache(listsRef.current, nextTasks);
    }

    if (activeView === projectId) {
      setViewLayout(updates.viewMode);
    }

    setProjectToEdit(null);
    void NativeBridge.hapticSwipeAction();
  };

  // Alterar layout da visão atual e persistir preferência Lista/Kanban por projeto
  const handleSetViewLayout = (layout: 'list' | 'kanban' | 'calendar') => {
    setViewLayout(layout);
    const activeProject = listsRef.current.find(
      (l) => !l.isGtdSystem && l.id === activeView
    );
    if (
      activeProject &&
      activeProject.accessRole !== 'viewer' &&
      (layout === 'list' || layout === 'kanban') &&
      (activeProject.viewMode ?? 'list') !== layout
    ) {
      handleUpdateList(activeProject.id, { viewMode: layout });
    }
  };

  // Atualizar colunas do Kanban de um projeto (e realocar tarefas se uma coluna for removida)
  const handleUpdateProjectColumns = (
    project: UIList,
    nextColumns: KanbanColumn[],
    deletedColumnId?: string
  ) => {
    handleUpdateList(project.id, { kanbanColumns: nextColumns });

    if (deletedColumnId) {
      const fallbackColumnId = nextColumns[0]?.id ?? null;
      const affectedTasks = tasksRef.current.filter(
        (t) =>
          !t.deletedAt &&
          t.listId === project.id &&
          t.kanbanColumnId === deletedColumnId
      );

      if (affectedTasks.length > 0) {
        const now = Date.now();
        const affectedIds = new Set(affectedTasks.map((t) => t.id));
        const nextTasks = tasksRef.current.map((t) =>
          affectedIds.has(t.id)
            ? { ...t, kanbanColumnId: fallbackColumnId, updatedAt: now }
            : t
        );
        tasksRef.current = nextTasks;
        setTasks(nextTasks);
        saveCache(listsRef.current, nextTasks);

        for (const t of affectedTasks) {
          enqueueMutation({
            type: 'UPDATE_TASK',
            taskId: t.id,
            ownerId: t.ownerId,
            updates: { kanbanColumnId: fallbackColumnId },
            updatedAt: now,
          });
        }
        void triggerSync();
      }
    }
  };

  // Mover tarefa para outra coluna Kanban (independente do status de conclusão)
  const handleMoveTaskToColumn = (taskId: string, targetColumnId: string) => {
    const existingTask = tasksRef.current.find((t) => t.id === taskId);
    if (!existingTask || existingTask.accessRole === 'viewer') return;
    if (existingTask.kanbanColumnId === targetColumnId) return;
    void handleUpdateTask(taskId, { kanbanColumnId: targetColumnId });
  };

  // Criar tarefa diretamente em uma coluna específica do Kanban
  const handleCreateTaskInColumn = (columnId: string, rawInput: string) => {
    if (!currentCustomProject || currentCustomProject.accessRole === 'viewer') {
      return;
    }
    const parsed = parseQuickCaptureInput(rawInput);
    const finalTitle = parsed.cleanTitle || rawInput.trim();
    if (!finalTitle) return;

    const isSharedListTarget = Boolean(currentCustomProject.isSharedWithMe);
    const now = Date.now();
    const newTask: UITask = {
      id: `task-${now}-${Math.random().toString(36).slice(2, 6)}`,
      title: finalTitle,
      description: '',
      status: 'pending',
      priority: parsed.priority,
      isPinned: false,
      dueDate: parsed.dueDate ?? null,
      recurrenceRule: parsed.recurrenceRule,
      recurrenceMode: parsed.recurrenceMode,
      reminders: parsed.reminders ?? [],
      listId: currentCustomProject.id,
      kanbanColumnId: columnId,
      sortOrder: tasksRef.current.length + 1,
      createdAt: now,
      updatedAt: now,
      completedAt: null,
      ownerId: isSharedListTarget ? currentCustomProject.ownerId : user.id,
      ownerEmail: isSharedListTarget ? currentCustomProject.ownerEmail : user.email,
      accessRole: isSharedListTarget
        ? currentCustomProject.accessRole ?? 'editor'
        : 'owner',
      sharedVia: isSharedListTarget ? 'list' : undefined,
      sharedListName: isSharedListTarget ? currentCustomProject.name : undefined,
      shareCount: 0,
    };

    const nextTasks = [newTask, ...tasksRef.current];
    tasksRef.current = nextTasks;
    setTasks(nextTasks);
    saveCache(listsRef.current, nextTasks);
    void NativeBridge.hapticLightImpact();
    void NotificationService.scheduleTaskReminders(newTask);
    enqueueMutation({ type: 'CREATE_TASK', task: newTask, createdAt: now });
    void triggerSync();
  };

  // Excluir Projeto GTD (remoção permanente do projeto e de suas ações vinculadas — somente proprietário)
  const handleConfirmDeleteProject = () => {
    if (!projectToDelete || projectToDelete.isGtdSystem || projectToDelete.isSharedWithMe) return;
    const targetId = projectToDelete.id;

    void NativeBridge.hapticLightImpact();
    // Exclui todas as tarefas pertencentes a este projeto
    const updatedTasks = tasks.filter((t) => t.listId !== targetId);
    const updatedLists = lists.filter((l) => l.id !== targetId);

    // Atualiza refs e cache imediatamente para que a sincronização assíncrona não ressuscite os dados
    tasksRef.current = updatedTasks;
    listsRef.current = updatedLists;
    setTasks(updatedTasks);
    setLists(updatedLists);
    saveCache(updatedLists, updatedTasks);

    if (selectedTaskId && tasks.some((t) => t.id === selectedTaskId && t.listId === targetId)) {
      setSelectedTaskId(null);
    }
    if (taskToDelete && taskToDelete.listId === targetId) {
      setTaskToDelete(null);
    }
    if (taskToComplete && taskToComplete.listId === targetId) {
      setTaskToComplete(null);
    }

    if (activeView === targetId) {
      setActiveView('projects');
    }
    setProjectToDelete(null);

    enqueueMutation({ type: 'DELETE_LIST', listId: targetId });
    void triggerSync();
  };

  // --- OPERAÇÕES DE ANOTAÇÕES & PASTAS ---
  const handleCreateNote = (targetFolderId?: string | null) => {
    const now = Date.now();
    const newNote: UINote = {
      id: `note-${now}-${Math.random().toString(36).slice(2, 7)}`,
      title: '',
      content: '',
      noteType: 'note',
      folderId:
        targetFolderId ??
        (activeFolderId !== 'all' && activeFolderId !== 'unfiled'
          ? activeFolderId
          : null),
      isPinned: false,
      color: null,
      sortOrder: 0,
      createdAt: now,
      updatedAt: now,
    };

    const updatedNotes = [newNote, ...notes];
    notesRef.current = updatedNotes;
    setNotes(updatedNotes);
    saveNotesCache(noteFoldersRef.current, updatedNotes);
    enqueueMutation({
      type: 'CREATE_NOTE',
      note: newNote,
      createdAt: now,
    });
    setPendingCount(getPendingCount());
    setNoteEditorMode('edit');
    setSelectedNote(newNote);
    void triggerSync();
  };

  const handleCreateSpreadsheet = (targetFolderId?: string | null) => {
    const now = Date.now();
    const newSpreadsheet: UINote = {
      id: `sheet-${now}-${Math.random().toString(36).slice(2, 7)}`,
      title: 'Nova Planilha',
      content: serializeWorkbook(createDefaultWorkbook('blank')),
      noteType: 'spreadsheet',
      folderId:
        targetFolderId ??
        (activeFolderId !== 'all' && activeFolderId !== 'unfiled'
          ? activeFolderId
          : null),
      isPinned: false,
      color: null,
      sortOrder: 0,
      createdAt: now,
      updatedAt: now,
    };

    const updatedNotes = [newSpreadsheet, ...notes];
    notesRef.current = updatedNotes;
    setNotes(updatedNotes);
    saveNotesCache(noteFoldersRef.current, updatedNotes);
    enqueueMutation({
      type: 'CREATE_NOTE',
      note: newSpreadsheet,
      createdAt: now,
    });
    setPendingCount(getPendingCount());
    openSpreadsheetPage(newSpreadsheet.id);
    void triggerSync();
  };

  const handleUploadPdf = async (file: File, targetFolderId?: string | null) => {
    setIsUploadingPdf(true);
    try {
      const resolvedFolderId =
        targetFolderId ??
        (activeFolderId !== 'all' && activeFolderId !== 'unfiled'
          ? activeFolderId
          : null);
      const createdPdfNote = await uploadPdfNote(file, resolvedFolderId);
      const updatedNotes = [createdPdfNote, ...notesRef.current];
      notesRef.current = updatedNotes;
      setNotes(updatedNotes);
      saveNotesCache(noteFoldersRef.current, updatedNotes);
      void NativeBridge.hapticMediumImpact();
    } finally {
      setIsUploadingPdf(false);
    }
  };

  const handleUpdateNote = (
    noteId: string,
    updates: Partial<Pick<UINote, 'title' | 'content' | 'folderId' | 'isPinned'>>
  ) => {
    const now = Date.now();
    const updatedNotes = notes.map((n) => {
      if (n.id !== noteId) return n;
      return {
        ...n,
        ...updates,
        updatedAt: now,
      };
    });
    notesRef.current = updatedNotes;
    setNotes(updatedNotes);
    saveNotesCache(noteFoldersRef.current, updatedNotes);
    enqueueMutation({
      type: 'UPDATE_NOTE',
      noteId,
      updates: {
        ...updates,
        updatedAt: now,
      },
      updatedAt: now,
    });
    setPendingCount(getPendingCount());
    if (selectedNote && selectedNote.id === noteId) {
      setSelectedNote((prev) =>
        prev ? { ...prev, ...updates, updatedAt: now } : null
      );
    }
    void triggerSync();
  };

  const handleTogglePinNote = (note: UINote) => {
    handleUpdateNote(note.id, { isPinned: !note.isPinned });
  };

  const handleConfirmDeleteNote = () => {
    if (!noteToDelete) return;
    const targetId = noteToDelete.id;
    const now = Date.now();

    if (noteToDelete.deletedAt) {
      // Exclusão definitiva permanente
      const updatedNotes = notes.filter((n) => n.id !== targetId);
      notesRef.current = updatedNotes;
      setNotes(updatedNotes);
      saveNotesCache(noteFoldersRef.current, updatedNotes);
      enqueueMutation({
        type: 'DELETE_NOTE',
        noteId: targetId,
        deletedAt: now,
      });
      setPendingCount(getPendingCount());
      if (selectedNote?.id === targetId) {
        setSelectedNote(null);
      }
      setNoteToDelete(null);
      void NativeBridge.hapticSwipeAction();
      setRecurrenceBanner('Anotação apagada permanentemente');
      void triggerSync();
      return;
    }

    // Mover para a Lixeira
    const updatedNotes = notes.map((n) => {
      if (n.id === targetId) {
        return { ...n, deletedAt: now, updatedAt: now };
      }
      return n;
    });
    notesRef.current = updatedNotes;
    setNotes(updatedNotes);
    saveNotesCache(noteFoldersRef.current, updatedNotes);
    enqueueMutation({
      type: 'UPDATE_NOTE',
      noteId: targetId,
      updates: { deletedAt: now },
      updatedAt: now,
    });
    setPendingCount(getPendingCount());
    if (selectedNote?.id === targetId) {
      setSelectedNote(null);
    }
    setNoteToDelete(null);
    void NativeBridge.hapticSwipeAction();
    setRecurrenceBanner('Anotação enviada para a Lixeira (apagada após 30 dias)');
    void triggerSync();
  };

  const handleRestoreNote = (note: UINote) => {
    const now = Date.now();
    void NativeBridge.hapticMediumImpact();

    const folderExists = note.folderId
      ? noteFolders.some((f) => f.id === note.folderId)
      : true;
    const targetFolderId = folderExists ? note.folderId : null;

    const updatedNotes = notes.map((n) => {
      if (n.id === note.id) {
        return {
          ...n,
          folderId: targetFolderId,
          deletedAt: null,
          updatedAt: now,
        };
      }
      return n;
    });

    notesRef.current = updatedNotes;
    setNotes(updatedNotes);
    saveNotesCache(noteFoldersRef.current, updatedNotes);

    enqueueMutation({
      type: 'UPDATE_NOTE',
      noteId: note.id,
      updates: {
        folderId: targetFolderId,
        deletedAt: null,
      },
      updatedAt: now,
    });

    setRecurrenceBanner('Anotação restaurada com sucesso!');
    void triggerSync();
  };

  const handleMoveNoteToFolder = (noteId: string, folderId: string | null) => {
    handleUpdateNote(noteId, { folderId });
    void NativeBridge.hapticSwipeAction();
  };

  const handleMoveFolderToFolder = (
    folderId: string,
    targetParentId: string | null
  ) => {
    // 1. Não mover para si mesma
    if (folderId === targetParentId) return;

    // 2. Não mover para suas próprias subpastas (prevenção de ciclos)
    if (targetParentId && isDescendantFolder(noteFolders, folderId, targetParentId)) {
      return;
    }

    const currentFolder = noteFolders.find((f) => f.id === folderId);
    if (!currentFolder || currentFolder.parentId === targetParentId) return;

    const now = Date.now();
    const updatedFolders = noteFolders.map((f) =>
      f.id === folderId ? { ...f, parentId: targetParentId, updatedAt: now } : f
    );
    noteFoldersRef.current = updatedFolders;
    setNoteFolders(updatedFolders);
    saveNotesCache(updatedFolders, notesRef.current);

    enqueueMutation({
      type: 'UPDATE_NOTE_FOLDER',
      folderId,
      updates: { parentId: targetParentId },
      updatedAt: now,
    });
    setPendingCount(getPendingCount());
    void NativeBridge.hapticSwipeAction();
    void triggerSync();
  };

  const handleOpenNewFolderModal = (parentId?: string | null) => {
    setNewFolderParentId(
      parentId !== undefined
        ? parentId
        : activeFolderId === 'all'
        ? null
        : activeFolderId
    );
    setIsNewFolderModalOpen(true);
  };

  const handleCreateFolder = (
    name: string,
    color: string,
    parentId?: string | null
  ) => {
    const targetParentId = parentId !== undefined ? parentId : newFolderParentId;
    const now = Date.now();
    const newFolder: UINoteFolder = {
      id: `folder-${now}-${Math.random().toString(36).slice(2, 7)}`,
      name,
      color,
      icon: 'folder',
      parentId: targetParentId ?? null,
      sortOrder: noteFolders.length,
      createdAt: now,
      updatedAt: now,
    };
    const updatedFolders = [...noteFolders, newFolder];
    noteFoldersRef.current = updatedFolders;
    setNoteFolders(updatedFolders);
    saveNotesCache(updatedFolders, notesRef.current);
    enqueueMutation({
      type: 'CREATE_NOTE_FOLDER',
      folder: newFolder,
      createdAt: now,
    });
    setPendingCount(getPendingCount());
    setIsNewFolderModalOpen(false);
    setActiveFolderId(newFolder.id);
    void NativeBridge.hapticSwipeAction();
    void triggerSync();
  };

  const handleUpdateFolder = (
    folderId: string,
    updates: { name: string; color: string }
  ) => {
    const now = Date.now();
    const updatedFolders = noteFolders.map((f) =>
      f.id === folderId ? { ...f, ...updates, updatedAt: now } : f
    );
    noteFoldersRef.current = updatedFolders;
    setNoteFolders(updatedFolders);
    saveNotesCache(updatedFolders, notesRef.current);

    enqueueMutation({
      type: 'UPDATE_NOTE_FOLDER',
      folderId,
      updates,
      updatedAt: now,
    });
    setPendingCount(getPendingCount());
    setFolderToEdit(null);
    void NativeBridge.hapticSwipeAction();
    void triggerSync();
  };

  const handleConfirmDeleteFolder = () => {
    if (!folderToDelete) return;
    const targetFolderId = folderToDelete.id;
    const fallbackParentId = folderToDelete.parentId ?? null;
    const now = Date.now();
    // Subpastas e anotações voltam para a pasta pai (ou raiz)
    const updatedFolders = noteFolders
      .filter((f) => f.id !== targetFolderId)
      .map((f) =>
        f.parentId === targetFolderId
          ? { ...f, parentId: fallbackParentId, updatedAt: now }
          : f
      );
    const updatedNotes = notes.map((n) =>
      n.folderId === targetFolderId
        ? { ...n, folderId: fallbackParentId, updatedAt: now }
        : n
    );
    noteFoldersRef.current = updatedFolders;
    notesRef.current = updatedNotes;
    setNoteFolders(updatedFolders);
    setNotes(updatedNotes);
    saveNotesCache(updatedFolders, updatedNotes);
    enqueueMutation({
      type: 'DELETE_NOTE_FOLDER',
      folderId: targetFolderId,
      deletedAt: now,
    });
    setPendingCount(getPendingCount());
    if (activeFolderId === targetFolderId) {
      setActiveFolderId(fallbackParentId ?? 'all');
    }
    setFolderToDelete(null);
    void NativeBridge.hapticSwipeAction();
    void triggerSync();
  };

  // Excluir Tarefa GTD (Mover para a Lixeira se ativa; Exclusão permanente se já estiver na lixeira — apenas proprietário)
  const handleConfirmDeleteTask = () => {
    if (!taskToDelete) return;
    if (taskToDelete.accessRole && taskToDelete.accessRole !== 'owner') {
      setTaskToDelete(null);
      return;
    }
    const targetId = taskToDelete.id;
    const now = Date.now();

    void NativeBridge.hapticLightImpact();

    if (taskToDelete.deletedAt) {
      // Exclusão definitiva permanente
      const updatedTasks = tasks.filter((t) => t.id !== targetId);
      tasksRef.current = updatedTasks;
      setTasks(updatedTasks);
      saveCache(listsRef.current, updatedTasks);

      if (selectedTaskId === targetId) {
        setSelectedTaskId(null);
      }
      setTaskToDelete(null);
      enqueueMutation({ type: 'DELETE_TASK', taskId: targetId });
      setRecurrenceBanner('Tarefa apagada permanentemente');
      void triggerSync();
      return;
    }

    // Mover para a Lixeira
    const updatedTasks = tasks.map((t) => {
      if (t.id === targetId) {
        return { ...t, deletedAt: now, updatedAt: now };
      }
      return t;
    });
    tasksRef.current = updatedTasks;
    setTasks(updatedTasks);
    saveCache(listsRef.current, updatedTasks);

    if (selectedTaskId === targetId) {
      setSelectedTaskId(null);
    }
    if (taskToComplete?.id === targetId) {
      setTaskToComplete(null);
    }

    if (taskToDelete.listId === 'inbox' && activeView === 'inbox') {
      if (!hasPendingInboxTasks(updatedTasks)) {
        setActiveView('today');
        setRecurrenceBanner('Inbox zerado! Mostrando tarefas de Hoje.');
      }
    }

    setTaskToDelete(null);
    void NotificationService.cancelTaskReminders(targetId);

    enqueueMutation({
      type: 'UPDATE_TASK',
      taskId: targetId,
      updates: { deletedAt: now },
      updatedAt: now,
    });

    setRecurrenceBanner('Tarefa enviada para a Lixeira (apagada após 30 dias)');
    void triggerSync();
  };

  // Restaurar Tarefa da Lixeira
  const handleRestoreTask = (task: UITask) => {
    const now = Date.now();
    void NativeBridge.hapticMediumImpact();

    const listExists = lists.some((l) => l.id === task.listId);
    const targetListId = listExists ? task.listId : 'inbox';

    const updatedTasks = tasks.map((t) => {
      if (t.id === task.id) {
        return {
          ...t,
          listId: targetListId,
          deletedAt: null,
          updatedAt: now,
        };
      }
      return t;
    });

    tasksRef.current = updatedTasks;
    setTasks(updatedTasks);
    saveCache(listsRef.current, updatedTasks);

    enqueueMutation({
      type: 'UPDATE_TASK',
      taskId: task.id,
      updates: {
        listId: targetListId,
        deletedAt: null,
      },
      updatedAt: now,
    });

    if (task.dueDate && task.dueDate > now) {
      void NotificationService.scheduleTaskReminders({
        ...task,
        deletedAt: null,
      });
    }

    setRecurrenceBanner('Tarefa restaurada com sucesso!');
    void triggerSync();
  };

  // Limpar todas as tarefas concluídas próprias do sistema (Mover para a Lixeira)
  const handleConfirmClearCompleted = () => {
    void NativeBridge.hapticLightImpact();
    const now = Date.now();
    const completedTasksList = tasks.filter(
      (t) =>
        t.status === 'completed' &&
        !t.deletedAt &&
        (!t.accessRole || t.accessRole === 'owner')
    );
    const completedIds = new Set(completedTasksList.map((t) => t.id));

    const updatedTasks = tasks.map((t) => {
      if (completedIds.has(t.id)) {
        return { ...t, deletedAt: now, updatedAt: now };
      }
      return t;
    });

    tasksRef.current = updatedTasks;
    setTasks(updatedTasks);
    saveCache(listsRef.current, updatedTasks);

    if (selectedTask && selectedTask.status === 'completed') {
      setSelectedTaskId(null);
    }
    setIsClearCompletedModalOpen(false);

    for (const t of completedTasksList) {
      enqueueMutation({
        type: 'UPDATE_TASK',
        taskId: t.id,
        updates: { deletedAt: now },
        updatedAt: now,
      });
    }

    setRecurrenceBanner('Tarefas concluídas enviadas para a Lixeira');
    void triggerSync();
  };

  // Esvaziar Lixeira completamente (Tarefas e Anotações)
  const handleConfirmEmptyTrash = () => {
    void NativeBridge.hapticLightImpact();
    const now = Date.now();

    const tasksToDeleteIds = tasks.filter((t) => t.deletedAt != null).map((t) => t.id);
    const notesToDeleteIds = notes.filter((n) => n.deletedAt != null).map((n) => n.id);

    const updatedTasks = tasks.filter((t) => t.deletedAt == null);
    const updatedNotes = notes.filter((n) => n.deletedAt == null);

    tasksRef.current = updatedTasks;
    setTasks(updatedTasks);
    saveCache(listsRef.current, updatedTasks);

    notesRef.current = updatedNotes;
    setNotes(updatedNotes);
    saveNotesCache(noteFoldersRef.current, updatedNotes);

    for (const taskId of tasksToDeleteIds) {
      enqueueMutation({ type: 'DELETE_TASK', taskId, deletedAt: now });
    }
    for (const noteId of notesToDeleteIds) {
      enqueueMutation({ type: 'DELETE_NOTE', noteId, deletedAt: now });
    }

    setIsEmptyTrashModalOpen(false);
    setRecurrenceBanner('Lixeira esvaziada com sucesso!');
    void emptyTrashInDb('all');
    void triggerSync();
  };

  const selectedTask = useMemo(
    () => tasks.find((t) => t.id === selectedTaskId) ?? null,
    [tasks, selectedTaskId]
  );

  const listMap = useMemo(() => {
    const map: Record<string, UIList> = {};
    for (const l of lists) map[l.id] = l;
    return map;
  }, [lists]);

  const currentCustomProject = useMemo(
    () => lists.find((l) => !l.isGtdSystem && l.id === activeView) ?? null,
    [lists, activeView]
  );

  // Submeter Quick Capture com Parser NLP
  const handleQuickAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseQuickCaptureInput(quickInput);
    const finalTitle = parsed.cleanTitle || quickInput.trim();
    if (!finalTitle) return;

    const canCaptureInCurrentProject =
      Boolean(currentCustomProject) &&
      currentCustomProject?.accessRole !== 'viewer';

    let resolvedListId = canCaptureInCurrentProject && currentCustomProject
      ? currentCustomProject.id
      : 'inbox';

    if (parsed.targetListQuery) {
      const matchedList = lists.find(
        (l) =>
          l.accessRole !== 'viewer' &&
          (l.id.toLowerCase() === parsed.targetListQuery ||
            l.name.toLowerCase().includes(parsed.targetListQuery ?? ''))
      );
      if (matchedList) {
        resolvedListId = matchedList.id;
      }
    }

    const targetList = lists.find((l) => l.id === resolvedListId);
    const isSharedListTarget = Boolean(targetList?.isSharedWithMe);

    // Tarefas criadas sem data explícita nunca recebem vencimento automático, preservando o fluxo GTD
    const defaultDueDate = parsed.dueDate ?? null;

    const now = Date.now();
    const newTask: UITask = {
      id: `task-${now}-${Math.random().toString(36).slice(2, 6)}`,
      title: finalTitle,
      description: '',
      status: 'pending',
      priority: parsed.priority,
      isPinned: false,
      dueDate: defaultDueDate,
      recurrenceRule: parsed.recurrenceRule,
      recurrenceMode: parsed.recurrenceMode,
      reminders: parsed.reminders ?? [],
      listId: resolvedListId,
      kanbanColumnId:
        targetList && !targetList.isGtdSystem
          ? targetList.kanbanColumns?.[0]?.id ?? 'todo'
          : null,
      sortOrder: tasks.length + 1,
      createdAt: now,
      updatedAt: now,
      completedAt: null,
      ownerId: isSharedListTarget ? targetList?.ownerId : user.id,
      ownerEmail: isSharedListTarget ? targetList?.ownerEmail : user.email,
      accessRole: isSharedListTarget ? targetList?.accessRole ?? 'editor' : 'owner',
      sharedVia: isSharedListTarget ? 'list' : undefined,
      sharedListName: isSharedListTarget ? targetList?.name : undefined,
      shareCount: 0,
    };

    const nextTasks = [newTask, ...tasksRef.current];
    tasksRef.current = nextTasks;
    setTasks(nextTasks);
    saveCache(listsRef.current, nextTasks);
    setQuickInput('');
    if (!canCaptureInCurrentProject) {
      setViewLayout('list');
      handleSelectView('inbox');
    }
    void NativeBridge.hapticLightImpact();
    void NotificationService.scheduleTaskReminders(newTask);
    enqueueMutation({ type: 'CREATE_TASK', task: newTask, createdAt: now });
    void triggerSync();
  };

  // Executar a transição de status de fato (Pending / Completed) + Repetições GTD
  const executeToggleStatus = (task: UITask, nextStatus: TaskStatus) => {
    if (task.accessRole === 'viewer') return;
    const now = Date.now();

    if (nextStatus === 'completed') {
      void NativeBridge.hapticTaskComplete();
    } else {
      void NativeBridge.hapticLightImpact();
    }

    const latestTask =
      tasksRef.current.find((item) => item.id === task.id) ?? task;

    // Se a tarefa é recorrente e está sendo concluída agora:
    if (
      nextStatus === 'completed' &&
      latestTask.status !== 'completed' &&
      latestTask.recurrenceRule
    ) {
      const nextDueDate = calculateNextDueDate(
        latestTask.dueDate,
        now,
        latestTask.recurrenceRule,
        latestTask.recurrenceMode
      );

      const nextOccurrenceTaskId = `task-${now}-${Math.random().toString(36).slice(2, 5)}-rec`;
      const nextOccurrenceTask: UITask = {
        ...latestTask,
        id: nextOccurrenceTaskId,
        description: resetChecklistsInContent(latestTask.description),
        status: 'pending',
        dueDate: nextDueDate,
        reminders: latestTask.reminders,
        createdAt: now,
        updatedAt: now,
        completedAt: null,
      };

      const formattedNextDate = new Date(nextDueDate).toLocaleDateString('pt-BR', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });

      const modeDescription =
        latestTask.recurrenceMode === 'after_completion'
          ? 'calculada a partir da conclusão de hoje'
          : 'mantendo a data fixa do calendário';

      setRecurrenceBanner(
        `🔁 Próxima ocorrência de "${latestTask.title}" agendada para ${formattedNextDate} (${modeDescription}).`
      );

      void NotificationService.cancelTaskReminders(latestTask.id);
      void NotificationService.scheduleTaskReminders(nextOccurrenceTask);

      const nextTasks = [
        nextOccurrenceTask,
        ...tasksRef.current.map((item) =>
          item.id === latestTask.id
            ? {
                ...item,
                status: 'completed' as const,
                completedAt: now,
                updatedAt: now,
              }
            : item
        ),
      ];
      tasksRef.current = nextTasks;
      setTasks(nextTasks);
      saveCache(listsRef.current, nextTasks);

      const shouldPropagateTaskShares =
        latestTask.sharedVia === 'task' || (latestTask.shareCount ?? 0) > 0;

      // Enfileira atomicamente a criação da próxima ocorrência e a conclusão da atual
      enqueueMutation({
        type: 'CREATE_TASK',
        task: nextOccurrenceTask,
        createdAt: now,
        sourceSharedTaskId: shouldPropagateTaskShares ? latestTask.id : undefined,
      });
      enqueueMutation({
        type: 'UPDATE_TASK',
        taskId: latestTask.id,
        ownerId: latestTask.ownerId,
        updates: {
          status: 'completed',
          completedAt: now,
        },
        updatedAt: now,
      });
      void triggerSync();
      return;
    }

    const completedAt = nextStatus === 'completed' ? now : null;

    if (nextStatus === 'completed') {
      void NotificationService.cancelTaskReminders(task.id);
    } else {
      void NotificationService.scheduleTaskReminders({ ...task, status: 'pending' });
    }

    const nextTasks = tasksRef.current.map((item) =>
      item.id === task.id
        ? {
            ...item,
            status: nextStatus,
            completedAt,
            updatedAt: now,
          }
        : item
    );
    tasksRef.current = nextTasks;
    setTasks(nextTasks);
    saveCache(listsRef.current, nextTasks);

    enqueueMutation({
      type: 'UPDATE_TASK',
      taskId: task.id,
      ownerId: latestTask.ownerId,
      updates: {
        status: nextStatus,
        completedAt,
      },
      updatedAt: now,
    });
    void triggerSync();

    // Se estava na visualização do Inbox e concluiu a última tarefa pendente do Inbox, redireciona para Hoje
    if (
      activeView === 'inbox' &&
      nextStatus === 'completed' &&
      !task.sharedVia &&
      task.listId === 'inbox'
    ) {
      if (!hasPendingInboxTasks(nextTasks)) {
        setTimeout(() => {
          setActiveView('today');
          setRecurrenceBanner('Inbox zerado! Mostrando tarefas de Hoje.');
        }, 350);
      }
    }
  };

  // Alternar Status com confirmação para conclusão
  const handleToggleStatus = (task: UITask, targetStatus?: TaskStatus) => {
    if (task.accessRole === 'viewer') return;
    const nextStatus: TaskStatus =
      targetStatus ?? (task.status === 'completed' ? 'pending' : 'completed');

    if (nextStatus === 'completed' && task.status !== 'completed') {
      void NativeBridge.hapticLightImpact();
      setTaskToComplete(task);
      return;
    }

    executeToggleStatus(task, nextStatus);
  };

  // Confirmar conclusão de tarefa no modal
  const handleConfirmCompleteTask = () => {
    if (!taskToComplete) return;
    const target = taskToComplete;
    setTaskToComplete(null);
    executeToggleStatus(target, 'completed');
  };

  // Atualizar propriedades da tarefa
  const handleUpdateTask = async (
    taskId: string,
    updates: Partial<
      Pick<
        UITask,
        | 'title'
        | 'description'
        | 'listId'
        | 'kanbanColumnId'
        | 'priority'
        | 'dueDate'
        | 'recurrenceRule'
        | 'recurrenceMode'
        | 'reminders'
      >
    >
  ): Promise<void> => {
    const existingTask = tasksRef.current.find((item) => item.id === taskId);
    if (existingTask?.accessRole === 'viewer') return;

    const sanitizedUpdates =
      existingTask?.accessRole && existingTask.accessRole !== 'owner'
        ? (() => {
            const { listId: _ignored, ...rest } = updates;
            return rest;
          })()
        : updates;

    const now = Date.now();
    const nextTasks = tasksRef.current.map((item) => {
      if (item.id === taskId) {
        const updated = { ...item, ...sanitizedUpdates, updatedAt: now };
        void NotificationService.scheduleTaskReminders(updated);
        return updated;
      }
      return item;
    });
    tasksRef.current = nextTasks;
    setTasks(nextTasks);
    saveCache(listsRef.current, nextTasks);

    enqueueMutation({
      type: 'UPDATE_TASK',
      taskId,
      ownerId: existingTask?.ownerId,
      updates: sanitizedUpdates,
      updatedAt: now,
    });
    void triggerSync();
  };

  const handleManualSync = async () => {
    await triggerSync(true);
  };

  const currentFolder = useMemo(() => {
    if (activeFolderId === 'all') return null;
    return noteFolders.find((f) => f.id === activeFolderId) ?? null;
  }, [noteFolders, activeFolderId]);

  const activeViewTitle = useMemo(() => {
    if (activeView === 'settings') return 'Configurações';
    if (activeView === 'trash') return 'Lixeira';
    if (appMode === 'notes') {
      if (activeFolderId === 'all') return 'Todas as Anotações';
      return currentFolder?.name ?? 'Anotações';
    }
    if (activeView === 'today') return 'Hoje';
    if (activeView === 'next_days' || activeView === 'next_7_days') return 'Próximos Dias';
    if (activeView === 'calendar') return 'Calendário & Eventos';
    if (activeView === 'shared') return 'Compartilhadas';
    if (activeView === 'projects') return 'Lista de Projetos GTD';
    if (activeView === 'completed') return 'Concluídas';
    return listMap[activeView]?.name ?? 'Inbox';
  }, [appMode, activeFolderId, currentFolder, activeView, listMap]);

  const isShowingCalendar =
    (activeView === 'calendar' || viewLayout === 'calendar') &&
    activeView !== 'projects' &&
    activeView !== 'shared' &&
    activeView !== 'completed' &&
    activeView !== 'trash' &&
    activeView !== 'settings';

  const isShowingKanban =
    appMode === 'tasks' &&
    Boolean(currentCustomProject) &&
    viewLayout === 'kanban' &&
    !isShowingCalendar;

  const handleToggleAppMode = (mode: AppNavigationMode) => {
    setAppMode(mode);
    if (activeView === 'settings') {
      handleSelectView('inbox');
    }
  };

  const activePdfNote = useMemo(() => {
    if (!activePdfId) return null;
    return (
      notes.find(
        (n) => n.id === activePdfId && n.noteType === 'pdf' && !n.deletedAt
      ) ?? null
    );
  }, [activePdfId, notes]);

  const activeSpreadsheetNote = useMemo(() => {
    if (!activeSpreadsheetId) return null;
    return (
      notes.find(
        (n) =>
          n.id === activeSpreadsheetId &&
          n.noteType === 'spreadsheet' &&
          !n.deletedAt
      ) ?? null
    );
  }, [activeSpreadsheetId, notes]);

  // Página dedicada em tela cheia para edição de Planilha (sem modal)
  if (activeSpreadsheetNote) {
    return (
      <div onContextMenu={(e) => e.preventDefault()} className="h-full w-full">
        <SpreadsheetEditorSheet
          note={activeSpreadsheetNote}
          isOpen={true}
          folders={noteFolders}
          onClose={closeSpreadsheetPage}
          onUpdateNote={handleUpdateNote}
          onDeleteNote={(n) => setNoteToDelete(n)}
        />
        <ConfirmModal
          isOpen={Boolean(noteToDelete)}
          onClose={() => setNoteToDelete(null)}
          onConfirm={() => {
            handleConfirmDeleteNote();
            closeSpreadsheetPage();
          }}
          icon={<Trash2 className="w-5 h-5" />}
          title={
            noteToDelete?.deletedAt
              ? 'Apagar Definitivamente?'
              : 'Mover para a Lixeira?'
          }
          subtitle={noteToDelete?.title || 'Planilha'}
          description={
            noteToDelete?.deletedAt
              ? 'Esta planilha será excluída permanentemente e não poderá ser recuperada.'
              : 'A planilha será movida para a lixeira e poderá ser restaurada em até 30 dias.'
          }
          confirmLabel={
            noteToDelete?.deletedAt
              ? 'Apagar Definitivamente'
              : 'Mover para Lixeira'
          }
          cancelLabel="Cancelar"
        />
      </div>
    );
  }

  // Página dedicada em tela cheia para leitura de PDF (sem modal)
  if (activePdfNote) {
    return (
      <div onContextMenu={(e) => e.preventDefault()} className="h-full w-full">
        <PdfReaderPage
          note={activePdfNote}
          folders={noteFolders}
          onBack={closePdfPage}
          onUpdateNote={handleUpdateNote}
          onDeleteNote={(n) => setNoteToDelete(n)}
        />
        <ConfirmModal
          isOpen={Boolean(noteToDelete)}
          onClose={() => setNoteToDelete(null)}
          onConfirm={() => {
            handleConfirmDeleteNote();
            closePdfPage();
          }}
          icon={<Trash2 className="w-5 h-5" />}
          title={
            noteToDelete?.deletedAt
              ? 'Apagar Definitivamente?'
              : 'Mover para a Lixeira?'
          }
          subtitle={noteToDelete?.title || 'Documento PDF'}
          description={
            noteToDelete?.deletedAt
              ? 'Este arquivo PDF será excluído permanentemente e não poderá ser recuperado.'
              : 'O arquivo PDF será movido para a lixeira e poderá ser restaurado em até 30 dias.'
          }
          confirmLabel={
            noteToDelete?.deletedAt
              ? 'Apagar Definitivamente'
              : 'Mover para Lixeira'
          }
          cancelLabel="Cancelar"
        />
      </div>
    );
  }

  return (
    <div
      onContextMenu={(e) => e.preventDefault()}
      className="relative flex h-full w-full overflow-hidden bg-zinc-950 text-zinc-100 select-none"
    >
      {/* Sidebar Retrátil Desktop */}
      <Sidebar
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        appMode={appMode}
        onToggleMode={handleToggleAppMode}
        activeView={activeView}
        onSelectView={handleSelectView}
        lists={lists}
        noteFolders={noteFolders}
        activeFolderId={activeFolderId}
        onSelectFolder={(fId) => {
          setActiveFolderId(fId);
          if (activeView === 'trash' || activeView === 'settings') {
            setActiveView('inbox');
          }
        }}
        onCreateFolder={() => handleOpenNewFolderModal()}
        onDeleteFolder={(f) => setFolderToDelete(f)}
        getNoteCountForFolder={getNoteCountForFolder}
        totalNotesCount={totalNotesCount}
        trashNotesCount={trashNotesCount}
        onMoveNoteToFolder={handleMoveNoteToFolder}
        onMoveFolderToFolder={handleMoveFolderToFolder}
        syncState={syncState}
        pendingCount={pendingCount}
        onSync={() => void handleManualSync()}
        onCreateProject={() => setIsNewProjectModalOpen(true)}
        isProjectsCollapsed={isProjectsCollapsed}
        onToggleProjectsCollapsed={handleToggleProjectsCollapsed}
        getTaskCountForView={getTaskCountForView}
        pendingInvitationsCount={pendingInvitations.length}
        userEmail={user.email}
        mustChangePassword={user.mustChangePassword}
        onOpenSettings={() => handleSelectView('settings')}
      />

      {/* Menu Lateral Mobile Drawer */}
      <MobileDrawer
        isOpen={isMobileDrawerOpen}
        onClose={() => setIsMobileDrawerOpen(false)}
        appMode={appMode}
        onToggleMode={handleToggleAppMode}
        activeView={activeView}
        onSelectView={handleSelectView}
        lists={lists}
        noteFolders={noteFolders}
        activeFolderId={activeFolderId}
        onSelectFolder={(fId) => {
          setActiveFolderId(fId);
          if (activeView === 'trash' || activeView === 'settings') {
            setActiveView('inbox');
          }
        }}
        onCreateFolder={() => handleOpenNewFolderModal()}
        onDeleteFolder={(f) => setFolderToDelete(f)}
        getNoteCountForFolder={getNoteCountForFolder}
        totalNotesCount={totalNotesCount}
        trashNotesCount={trashNotesCount}
        onMoveNoteToFolder={handleMoveNoteToFolder}
        onMoveFolderToFolder={handleMoveFolderToFolder}
        syncState={syncState}
        pendingCount={pendingCount}
        onSync={() => void handleManualSync()}
        onCreateProject={() => setIsNewProjectModalOpen(true)}
        isProjectsCollapsed={isProjectsCollapsed}
        onToggleProjectsCollapsed={handleToggleProjectsCollapsed}
        getTaskCountForView={getTaskCountForView}
        pendingInvitationsCount={pendingInvitations.length}
        userEmail={user.email}
        mustChangePassword={user.mustChangePassword}
        onOpenSettings={() => handleSelectView('settings')}
      />

      {/* Área Principal */}
      <main className="flex-1 flex flex-col min-w-0 h-full relative overflow-hidden bg-zinc-950">
        {/* Cabeçalho fixo opaco no topo no mobile (evita sombreamento/scrim do Safari/iOS) */}
        <div
          ref={setHeaderBarEl}
          style={{ top: 'var(--app-translate-y, 0px)' }}
          className="fixed inset-x-0 top-0 z-20 bg-zinc-950 pt-[env(safe-area-inset-top)] md:static md:z-auto md:pt-0"
        >
          <MainHeader
            appMode={appMode}
            activeView={activeView}
            activeViewTitle={activeViewTitle}
            isShowingCalendar={isShowingCalendar}
            viewLayout={viewLayout}
            onSetViewLayout={handleSetViewLayout}
            onOpenMobileDrawer={() => setIsMobileDrawerOpen(true)}
            completedCount={completedRootTasks.length}
            onClearCompleted={() => setIsClearCompletedModalOpen(true)}
            currentCustomProject={currentCustomProject}
            onRenameCustomProject={(p) => setProjectToEdit(p)}
            onDeleteCustomProject={() => setProjectToDelete(currentCustomProject)}
            onShareCustomProject={() => {
              if (!currentCustomProject) return;
              setShareTarget({
                type: 'list',
                id: currentCustomProject.id,
                title: currentCustomProject.name,
                color: currentCustomProject.color,
                ownerId: currentCustomProject.ownerId,
              });
            }}
            currentFolder={currentFolder}
            onDeleteFolder={() => currentFolder && setFolderToDelete(currentFolder)}
            onRenameFolder={(f) => setFolderToEdit(f)}
            trashCount={trashTasks.length + trashNotes.length}
            onEmptyTrash={() => setIsEmptyTrashModalOpen(true)}
          />
        </div>

        <div
          aria-hidden
          className="shrink-0 md:hidden"
          style={{
            height:
              headerHeight > 0
                ? `${headerHeight}px`
                : 'calc(env(safe-area-inset-top, 0px) + 4rem)',
          }}
        />

        {/* Banner de Senha Temporária */}
        {user.mustChangePassword && activeView !== 'settings' && (
          <button
            type="button"
            onClick={() => {
              void NativeBridge.hapticLightImpact();
              handleSelectView('settings');
            }}
            className="w-full px-4 py-2 bg-indigo-500/15 hover:bg-indigo-500/20 border-b border-indigo-500/25 text-indigo-200 text-xs flex items-center justify-between gap-2 text-left transition-colors"
          >
            <div className="flex items-center gap-2 min-w-0">
              <KeyRound className="w-3.5 h-3.5 shrink-0 text-indigo-400" />
              <span className="truncate">
                Você está usando a senha temporária inicial. Defina sua senha definitiva em Configurações.
              </span>
            </div>
            <span className="text-xs font-semibold underline shrink-0 text-indigo-300">
              Alterar agora
            </span>
          </button>
        )}
        {/* Banner de Convites Pendentes */}
        {pendingInvitations.length > 0 && activeView !== 'shared' && activeView !== 'settings' && (
          <button
            type="button"
            onClick={() => {
              void NativeBridge.hapticLightImpact();
              setAppMode('tasks');
              handleSelectView('shared');
            }}
            className="w-full px-4 py-2 bg-cyan-500/12 hover:bg-cyan-500/18 border-b border-cyan-500/25 text-cyan-200 text-xs flex items-center justify-between gap-2 text-left transition-colors"
          >
            <div className="flex items-center gap-2 min-w-0">
              <MailOpen className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
              <span className="truncate">
                Você tem{' '}
                <strong>
                  {pendingInvitations.length}{' '}
                  {pendingInvitations.length === 1
                    ? 'convite pendente'
                    : 'convites pendentes'}
                </strong>{' '}
                de compartilhamento.
              </span>
            </div>
            <span className="text-xs font-semibold underline shrink-0 text-cyan-300">
              Ver convites
            </span>
          </button>
        )}

        {/* Banner de Aviso quando Offline */}
        {syncState === 'offline' && (
          <div
            onClick={() => void handleManualSync()}
            className="px-4 py-2 bg-amber-500/10 hover:bg-amber-500/15 border-b border-amber-500/20 text-amber-300 text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 text-amber-400" />
              <span className="truncate">
                <strong>Modo Offline (Local-First):</strong>{' '}
                {pendingCount > 0
                  ? `${pendingCount} alteração(ões) salva(s) localmente.`
                  : 'Você pode visualizar e concluir tarefas normalmente.'}{' '}
                Sincronização automática assim que reconectar.
              </span>
            </div>
            <span className="text-xs font-semibold underline shrink-0 hover:text-amber-200">
              Reconectar
            </span>
          </div>
        )}

        {/* Banner de Confirmação de Recorrência Gerada */}
        {recurrenceBanner && (
          <div className="mx-4 mt-2.5 px-3.5 py-2 rounded-xl bg-indigo-600/20 border border-indigo-500/40 text-indigo-200 text-xs flex items-center justify-between gap-2">
            <span>{recurrenceBanner}</span>
            <button
              type="button"
              aria-label="Fechar aviso"
              onClick={() => setRecurrenceBanner(null)}
              className="touch-hit-expand p-1 rounded-lg hover:bg-indigo-500/20 text-indigo-300"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Banner de Aviso de Sincronização Compartilhada */}
        {syncNoticeBanner && (
          <div className="mx-4 mt-2.5 px-3.5 py-2 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-200 text-xs flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 text-amber-400" />
              <span>{syncNoticeBanner}</span>
            </div>
            <button
              type="button"
              aria-label="Fechar aviso de sincronização"
              onClick={() => setSyncNoticeBanner(null)}
              className="touch-hit-expand p-1 rounded-lg hover:bg-amber-500/20 text-amber-300 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Conteúdo Central */}
        <section
          className={`flex-1 min-h-0 bg-zinc-950 px-4 py-3 pb-4 ${
            isShowingKanban ? 'overflow-hidden flex flex-col min-w-0' : 'native-scroll-container'
          }`}
        >
          {activeView === 'settings' ? (
            <SettingsView
              user={user}
              pendingCount={pendingCount}
              onUserUpdated={onUserUpdated}
              onLogout={onLogout}
            />
          ) : isLoading ? (
            <div className="h-64 flex flex-col items-center justify-center text-center px-6">
              <RefreshCw className="w-8 h-8 text-indigo-400 animate-spin mb-3" />
              <p className="text-xs text-zinc-400">Carregando...</p>
            </div>
          ) : activeView === 'trash' ? (
            <TrashView
              tasks={trashTasks}
              notes={trashNotes}
              lists={lists}
              folders={noteFolders}
              defaultTab={appMode === 'notes' ? 'notes' : 'tasks'}
              onRestoreTask={handleRestoreTask}
              onRestoreNote={handleRestoreNote}
              onDeletePermanentlyTask={(t) => setTaskToDelete(t)}
              onDeletePermanentlyNote={(n) => setNoteToDelete(n)}
              onEmptyTrash={() => setIsEmptyTrashModalOpen(true)}
            />
          ) : appMode === 'notes' ? (
            <NotesView
              notes={activeNotes}
              folders={noteFolders}
              activeFolderId={activeFolderId}
              onSelectFolder={setActiveFolderId}
              onSelectNote={(n) => {
                if (n.noteType === 'pdf') {
                  openPdfPage(n.id);
                  return;
                }
                if (n.noteType === 'spreadsheet') {
                  openSpreadsheetPage(n.id);
                  return;
                }
                setNoteEditorMode('preview');
                setSelectedNote(n);
              }}
              onCreateNote={handleCreateNote}
              onCreateSpreadsheet={handleCreateSpreadsheet}
              onUploadPdf={handleUploadPdf}
              isUploadingPdf={isUploadingPdf}
              onTogglePin={handleTogglePinNote}
              onDeleteNote={(n) => setNoteToDelete(n)}
              onCreateFolder={handleOpenNewFolderModal}
              onDeleteFolder={(f) => setFolderToDelete(f)}
              onMoveNoteToFolder={handleMoveNoteToFolder}
              onMoveFolderToFolder={handleMoveFolderToFolder}
            />
          ) : isShowingCalendar ? (
            <CalendarView
              tasks={activeTasks}
              listMap={listMap}
              selectedTaskId={selectedTaskId}
              onSelectTask={(t) => setSelectedTaskId(t.id)}
              onToggleStatus={handleToggleStatus}
              onDeleteTask={(t) => setTaskToDelete(t as UITask)}
            />
          ) : activeView === 'shared' ? (
            <SharedView
              pendingInvitations={pendingInvitations}
              sharedWithMeLists={sharedWithMeLists}
              sharedByMeLists={sharedByMeLists}
              sharedWithMeTasks={sharedWithMeTasks}
              sharedByMeTasks={sharedByMeTasks}
              listMap={listMap}
              selectedTaskId={selectedTaskId}
              respondingInviteId={respondingInviteId}
              onRespondInvitation={(inv, action) =>
                void handleRespondInvitation(inv, action)
              }
              onSelectList={handleSelectView}
              onRenameList={(list) => setProjectToEdit(list)}
              onOpenShareList={(list) =>
                setShareTarget({
                  type: 'list',
                  id: list.id,
                  title: list.name,
                  color: list.color,
                  ownerId: list.ownerId,
                })
              }
              onSelectTask={(t) => setSelectedTaskId(t.id)}
              onToggleStatus={handleToggleStatus}
              onDeleteTask={(t) => setTaskToDelete(t)}
              getTaskCountForList={getTaskCountForView}
            />
          ) : activeView === 'projects' ? (
            <ProjectsHub
              projectStats={projectStats}
              onSelectView={handleSelectView}
              onRenameProject={(p) => {
                const target = lists.find((l) => l.id === p.id);
                if (target) setProjectToEdit(target);
              }}
              onDeleteProject={(p) => {
                const target = lists.find((l) => l.id === p.id);
                if (target) setProjectToDelete(target);
              }}
              onShareProject={(p) => {
                setShareTarget({
                  type: 'list',
                  id: p.id,
                  title: p.name,
                  color: p.color,
                  ownerId: p.ownerId,
                });
              }}
              onCreateProject={() => setIsNewProjectModalOpen(true)}
            />
          ) : isShowingKanban && currentCustomProject ? (
            <KanbanBoard
              project={currentCustomProject}
              tasks={filteredRootTasks}
              selectedTaskId={selectedTaskId}
              onSelectTask={(t) => setSelectedTaskId(t.id)}
              onToggleStatus={handleToggleStatus}
              onMoveTaskToColumn={handleMoveTaskToColumn}
              onCreateTaskInColumn={handleCreateTaskInColumn}
              onUpdateColumns={(nextCols, deletedColId) =>
                handleUpdateProjectColumns(
                  currentCustomProject,
                  nextCols,
                  deletedColId
                )
              }
            />
          ) : (
            <TaskList
              activeView={activeView}
              pendingTasks={pendingRootTasks}
              futureTasks={futureRootTasks}
              completedTasks={completedRootTasks}
              listMap={listMap}
              selectedTaskId={selectedTaskId}
              onSelectTask={(t) => setSelectedTaskId(t.id)}
              onToggleStatus={handleToggleStatus}
              onDeleteTask={(t) => setTaskToDelete(t)}
              onGoToToday={() => handleSelectView('today')}
              todayCount={getTaskCountForView('today')}
            />
          )}
        </section>

        {/* Barra de Captura Rápida (Quick Capture - apenas no modo Tarefas e fora da Lixeira/Configurações) */}
        {appMode === 'tasks' &&
          activeView !== 'trash' &&
          activeView !== 'settings' &&
          (currentCustomProject?.accessRole === 'viewer' ? (
            <div className="shrink-0 px-4 py-2.5 border-t border-zinc-800/80 bg-zinc-950 text-xs text-amber-300/90 flex items-center justify-center gap-2 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
              <Eye className="w-3.5 h-3.5 shrink-0 text-amber-400" />
              <span>
                Lista somente leitura • Apenas editores e o proprietário podem
                adicionar ou alterar tarefas.
              </span>
            </div>
          ) : (
            <QuickCaptureBar
              value={quickInput}
              onChange={setQuickInput}
              onSubmit={handleQuickAddSubmit}
              activeView={activeView}
            />
          ))}
      </main>

      {/* Painel Lateral / Bottom Sheet de Detalhes da Tarefa */}
      <TaskDetailSheet
        selectedTask={selectedTask}
        onClose={() => setSelectedTaskId(null)}
        listMap={listMap}
        listSelectOptions={listSelectOptions}
        isKanbanView={isShowingKanban}
        onUpdateTask={handleUpdateTask}
        onToggleStatus={handleToggleStatus}
        onDeleteTask={(t) => setTaskToDelete(t)}
        onShareTask={(t) =>
          setShareTarget({
            type: 'task',
            id: t.id,
            title: t.title,
            ownerId: t.ownerId,
          })
        }
      />

      {/* Modal de Compartilhamento de Lista / Tarefa */}
      {shareTarget && (
        <ShareModal
          isOpen={Boolean(shareTarget)}
          targetType={shareTarget.type}
          targetId={shareTarget.id}
          targetTitle={shareTarget.title}
          targetColor={shareTarget.color}
          ownerId={shareTarget.ownerId}
          currentUserId={user.id}
          isOffline={syncState === 'offline'}
          onClose={() => setShareTarget(null)}
          onChanged={() => triggerSync(false, true)}
          onLeft={() => {
            if (shareTarget.type === 'list' && activeView === shareTarget.id) {
              setActiveView('shared');
            }
            if (shareTarget.type === 'task' && selectedTaskId === shareTarget.id) {
              setSelectedTaskId(null);
            }
          }}
        />
      )}

      {/* Drawer / Sheet de Leitura e Edição da Anotação */}
      <NoteEditorSheet
        note={
          selectedNote?.noteType === 'spreadsheet' ||
          selectedNote?.noteType === 'pdf'
            ? null
            : selectedNote
        }
        isOpen={Boolean(
          selectedNote &&
            selectedNote.noteType !== 'spreadsheet' &&
            selectedNote.noteType !== 'pdf'
        )}
        initialMode={noteEditorMode}
        folders={noteFolders}
        onClose={() => setSelectedNote(null)}
        onUpdateNote={handleUpdateNote}
        onDeleteNote={(n) => setNoteToDelete(n)}
      />

      {/* Modal de Criação / Edição de Pasta de Anotações */}
      <NewFolderModal
        isOpen={isNewFolderModalOpen || folderToEdit !== null}
        initialFolder={folderToEdit}
        parentFolder={
          folderToEdit
            ? folderToEdit.parentId
              ? noteFolders.find((f) => f.id === folderToEdit.parentId) ?? null
              : null
            : newFolderParentId
            ? noteFolders.find((f) => f.id === newFolderParentId) ?? null
            : null
        }
        onClose={() => {
          setIsNewFolderModalOpen(false);
          setFolderToEdit(null);
        }}
        onCreate={handleCreateFolder}
        onUpdate={handleUpdateFolder}
      />

      {/* Modal de Confirmação de Exclusão de Pasta */}
      <ConfirmModal
        isOpen={Boolean(folderToDelete)}
        onClose={() => setFolderToDelete(null)}
        onConfirm={handleConfirmDeleteFolder}
        icon={<Trash2 className="w-5 h-5" />}
        title="Excluir Pasta de Anotações?"
        subtitle={folderToDelete?.name}
        description="As anotações e subpastas desta pasta serão preservadas no diretório pai ou raiz."
        confirmLabel="Excluir Pasta"
        confirmClass="bg-red-600 hover:bg-red-500"
      />

      {/* Modal de Confirmação de Exclusão de Anotação */}
      <ConfirmModal
        isOpen={Boolean(noteToDelete)}
        onClose={() => setNoteToDelete(null)}
        onConfirm={handleConfirmDeleteNote}
        icon={<Trash2 className="w-5 h-5" />}
        title={noteToDelete?.deletedAt ? 'Apagar Definitivamente?' : 'Mover para a Lixeira?'}
        subtitle={noteToDelete?.title || 'Sem título'}
        description={
          noteToDelete?.deletedAt
            ? 'Tem certeza que deseja remover esta anotação permanentemente? Esta ação não pode ser desfeita.'
            : 'A anotação será enviada para a Lixeira e permanecerá salva por 30 dias antes de ser apagada definitivamente.'
        }
        confirmLabel={noteToDelete?.deletedAt ? 'Apagar Definitivamente' : 'Mover para Lixeira'}
        confirmClass="bg-red-600 hover:bg-red-500"
      />

      {/* Modal de Criação / Edição de Projeto GTD */}
      <NewProjectModal
        isOpen={isNewProjectModalOpen || projectToEdit !== null}
        initialProject={projectToEdit}
        onClose={() => {
          setIsNewProjectModalOpen(false);
          setProjectToEdit(null);
        }}
        onCreate={handleCreateProject}
        onUpdate={handleUpdateProject}
      />

      {/* Modal de Confirmação de Exclusão de Projeto */}
      <ConfirmModal
        isOpen={Boolean(projectToDelete)}
        onClose={() => setProjectToDelete(null)}
        onConfirm={handleConfirmDeleteProject}
        icon={<Trash2 className="w-5 h-5" />}
        title="Excluir Projeto GTD?"
        subtitle={projectToDelete?.name}
        description="O projeto e todas as tarefas vinculadas a ele serão excluídos permanentemente."
        confirmLabel="Excluir Projeto"
        confirmClass="bg-red-600 hover:bg-red-500"
      />

      {/* Modal de Confirmação de Conclusão de Tarefa */}
      <ConfirmModal
        isOpen={Boolean(taskToComplete)}
        onClose={() => setTaskToComplete(null)}
        onConfirm={handleConfirmCompleteTask}
        icon={<CheckCircle2 className="w-5 h-5" />}
        iconBgClass="bg-emerald-500/10 border-emerald-500/20 text-emerald-400"
        title="Concluir Tarefa?"
        subtitle={taskToComplete?.title}
        description={(() => {
          if (!taskToComplete) return '';
          if (taskToComplete.recurrenceRule) {
            return 'Esta tarefa é recorrente. Ao confirmar a conclusão, a próxima ocorrência será gerada e agendada automaticamente.';
          }
          return 'Deseja confirmar a conclusão desta tarefa?';
        })()}
        confirmLabel="Concluir"
        confirmClass="bg-emerald-600 hover:bg-emerald-500"
      />

      {/* Modal de Confirmação de Exclusão de Tarefa */}
      <ConfirmModal
        isOpen={Boolean(taskToDelete)}
        onClose={() => setTaskToDelete(null)}
        onConfirm={handleConfirmDeleteTask}
        icon={<Trash2 className="w-5 h-5" />}
        title={taskToDelete?.deletedAt ? 'Apagar Definitivamente?' : 'Mover para a Lixeira?'}
        subtitle={taskToDelete?.title}
        description={(() => {
          if (!taskToDelete) return '';
          if (taskToDelete.deletedAt) {
            return 'Esta tarefa será excluída permanentemente agora. Esta ação não pode ser desfeita.';
          }
          if (taskToDelete.recurrenceRule) {
            return 'Esta tarefa recorrente será enviada para a Lixeira e ficará guardada por 30 dias.';
          }
          return 'A tarefa será enviada para a Lixeira e permanecerá salva por 30 dias antes de ser apagada definitivamente.';
        })()}
        confirmLabel={taskToDelete?.deletedAt ? 'Apagar Definitivamente' : 'Mover para Lixeira'}
        confirmClass="bg-red-600 hover:bg-red-500"
      />

      {/* Modal de Confirmação para Esvaziar Lixeira */}
      <ConfirmModal
        isOpen={isEmptyTrashModalOpen}
        onClose={() => setIsEmptyTrashModalOpen(false)}
        onConfirm={handleConfirmEmptyTrash}
        icon={<Trash2 className="w-5 h-5" />}
        title="Esvaziar Lixeira?"
        description="Tem certeza que deseja apagar permanentemente todas as tarefas e anotações da lixeira? Esta operação não pode ser desfeita."
        confirmLabel="Esvaziar Tudo"
        confirmClass="bg-red-600 hover:bg-red-500"
      />

      {/* Modal de Confirmação de Limpeza de Concluídas */}
      <ConfirmModal
        isOpen={isClearCompletedModalOpen}
        onClose={() => setIsClearCompletedModalOpen(false)}
        onConfirm={handleConfirmClearCompleted}
        icon={<Trash2 className="w-5 h-5" />}
        title="Limpar Todas as Concluídas?"
        description="Deseja remover permanentemente todas as tarefas finalizadas do histórico? Esta operação não pode ser desfeita."
        confirmLabel="Limpar Tudo"
        confirmClass="bg-red-600 hover:bg-red-500"
      />

      {/* Modal de Erro de Banco de Dados */}
      <DatabaseErrorModal
        error={dbError}
        onClose={() => setDbError(null)}
      />
    </div>
  );
};
