import React, { useEffect, useRef, useState } from 'react';
import {
  AlignLeft,
  Bell,
  Check,
  CheckSquare,
  Edit3,
  Eye,
  Image as ImageIcon,
  List,
  ListOrdered,
  Maximize2,
  Minimize2,
  RefreshCw,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { RecurrenceMode, TaskPriority, TaskStatus } from '../../db/schema';
import { NativeBridge } from '../../lib/native';
import { getPriorityMeta } from '../../constants/priority';
import { SheetHandle } from '../atoms/SheetHandle';
import { ShareBadge } from '../atoms/ShareBadge';
import {
  CustomDatePicker,
  CustomRecurrencePicker,
  CustomReminderPicker,
  CustomSelect,
  type CustomSelectOption,
} from '../ui/CustomControls';
import { DropdownMenu, type DropdownMenuItem } from '../ui/DropdownMenu';
import {
  compressAndUploadImage,
  deleteUploadedImageByUrl,
  pickImageFile,
  extractImageFromClipboard,
  extractImagesFromMarkdown,
  combineMarkdownWithImages,
  type TaskImageAttachment,
} from '../../utils/imageUpload';
import { TaskImageGallery } from '../molecules/TaskImageGallery';
import { RichMarkdownRenderer } from '../molecules/RichMarkdownRenderer';
import {
  resolveProjectKanbanColumns,
  resolveTaskKanbanColumnId,
} from '../../utils/kanban';
import type { UIList, UITask, TaskReminder } from '../../types/task';

interface TaskDetailSheetProps {
  selectedTask: UITask | null;
  onClose: () => void;
  listMap: Record<string, UIList>;
  listSelectOptions: CustomSelectOption<string>[];
  isKanbanView?: boolean;
  onUpdateTask: (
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
  ) => Promise<void> | void;
  onToggleStatus: (task: UITask, targetStatus?: TaskStatus) => void;
  onDeleteTask: (task: UITask) => void;
  onShareTask?: (task: UITask) => void;
}

export const TaskDetailSheet: React.FC<TaskDetailSheetProps> = ({
  selectedTask,
  onClose,
  listMap,
  listSelectOptions,
  isKanbanView = false,
  onUpdateTask,
  onToggleStatus,
  onDeleteTask,
  onShareTask,
}) => {
  // Rascunho local de edição da tarefa
  const [draftTitle, setDraftTitle] = useState('');
  const [draftDescription, setDraftDescription] = useState('');
  const [cleanDescription, setCleanDescription] = useState('');
  const [attachedImages, setAttachedImages] = useState<TaskImageAttachment[]>([]);
  const attachedImagesRef = useRef<TaskImageAttachment[]>([]);
  const [imageError, setImageError] = useState<string | null>(null);
  const imageErrorTimerRef = useRef<number | null>(null);

  const showImageError = (err: unknown) => {
    const msg =
      err instanceof Error
        ? err.message
        : 'Não foi possível enviar a imagem.';
    setImageError(msg);
    if (imageErrorTimerRef.current !== null) {
      window.clearTimeout(imageErrorTimerRef.current);
    }
    imageErrorTimerRef.current = window.setTimeout(() => {
      setImageError(null);
    }, 4000);
  };

  useEffect(() => {
    return () => {
      if (imageErrorTimerRef.current !== null) {
        window.clearTimeout(imageErrorTimerRef.current);
      }
    };
  }, []);
  const [draftListId, setDraftListId] = useState('inbox');
  const [draftKanbanColumnId, setDraftKanbanColumnId] = useState<string | null>(null);
  const [draftDueDate, setDraftDueDate] = useState<number | null>(null);
  const [draftRecurrenceRule, setDraftRecurrenceRule] = useState<string | null>(null);
  const [draftRecurrenceMode, setDraftRecurrenceMode] = useState<RecurrenceMode>('fixed');
  const [draftPriority, setDraftPriority] = useState<TaskPriority>(0);
  const [draftReminders, setDraftReminders] = useState<TaskReminder[]>([]);

  // Estados de expansão e visualização da descrição
  const [isExpandedModalOpen, setIsExpandedModalOpen] = useState(false);
  const [isPreviewMode, setIsPreviewMode] = useState(() =>
    Boolean(selectedTask?.description && selectedTask.description.trim().length > 0)
  );
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const expandedTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const titleTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const adjustTitleHeight = () => {
    const el = titleTextareaRef.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${Math.max(el.scrollHeight, 32)}px`;
    }
  };

  // Auto-dimensionamento da altura do título em múltiplas linhas
  useEffect(() => {
    adjustTitleHeight();
    const frame = requestAnimationFrame(adjustTitleHeight);
    return () => cancelAnimationFrame(frame);
  }, [draftTitle, selectedTask?.id]);

  // Status de auto-save offline-first
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  // Refs para manter sempre a versão mais recente em memória para auto-save
  const draftTitleRef = useRef(draftTitle);
  const draftDescriptionRef = useRef(draftDescription);
  const draftListIdRef = useRef(draftListId);
  const draftKanbanColumnIdRef = useRef(draftKanbanColumnId);
  const draftDueDateRef = useRef(draftDueDate);
  const draftRecurrenceRuleRef = useRef(draftRecurrenceRule);
  const draftRecurrenceModeRef = useRef(draftRecurrenceMode);
  const draftPriorityRef = useRef(draftPriority);
  const draftRemindersRef = useRef(draftReminders);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => { draftTitleRef.current = draftTitle; }, [draftTitle]);
  useEffect(() => { draftDescriptionRef.current = draftDescription; }, [draftDescription]);
  useEffect(() => { draftListIdRef.current = draftListId; }, [draftListId]);
  useEffect(() => { draftKanbanColumnIdRef.current = draftKanbanColumnId; }, [draftKanbanColumnId]);
  useEffect(() => { draftDueDateRef.current = draftDueDate; }, [draftDueDate]);
  useEffect(() => { draftRecurrenceRuleRef.current = draftRecurrenceRule; }, [draftRecurrenceRule]);
  useEffect(() => { draftRecurrenceModeRef.current = draftRecurrenceMode; }, [draftRecurrenceMode]);
  useEffect(() => { draftPriorityRef.current = draftPriority; }, [draftPriority]);
  useEffect(() => { draftRemindersRef.current = draftReminders; }, [draftReminders]);

  // Executa o salvamento imediato das alterações no banco / estado local
  const flushSave = async (
    overrides?: Partial<{
      title: string;
      description: string;
      listId: string;
      kanbanColumnId: string | null;
      dueDate: number | null;
      recurrenceRule: string | null;
      recurrenceMode: RecurrenceMode;
      priority: TaskPriority;
      reminders: TaskReminder[];
    }>
  ) => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (!selectedTask) return;

    const newTitle =
      overrides?.title !== undefined
        ? overrides.title
        : draftTitleRef.current.trim() || selectedTask.title;
    const newDescription =
      overrides?.description !== undefined
        ? overrides.description
        : draftDescriptionRef.current;
    const newListId =
      overrides?.listId !== undefined
        ? overrides.listId
        : draftListIdRef.current;
    const newKanbanColumnId =
      overrides?.kanbanColumnId !== undefined
        ? overrides.kanbanColumnId
        : draftKanbanColumnIdRef.current;
    const newDueDate =
      overrides?.dueDate !== undefined
        ? overrides.dueDate
        : draftDueDateRef.current;
    const newRecurrenceRule =
      overrides?.recurrenceRule !== undefined
        ? overrides.recurrenceRule
        : draftRecurrenceRuleRef.current;
    const newRecurrenceMode =
      overrides?.recurrenceMode !== undefined
        ? overrides.recurrenceMode
        : draftRecurrenceModeRef.current;
    const newPriority =
      overrides?.priority !== undefined
        ? overrides.priority
        : draftPriorityRef.current;
    const newReminders =
      overrides?.reminders !== undefined
        ? overrides.reminders
        : draftRemindersRef.current;

    const updates = {
      title: newTitle,
      description: newDescription,
      listId: newListId,
      kanbanColumnId: newKanbanColumnId,
      dueDate: newDueDate,
      recurrenceRule: newRecurrenceRule,
      recurrenceMode: newRecurrenceMode,
      priority: newPriority,
      reminders: newReminders,
    };

    const hasAnyChange =
      updates.title !== selectedTask.title ||
      updates.description !== selectedTask.description ||
      updates.listId !== selectedTask.listId ||
      (updates.kanbanColumnId ?? null) !== (selectedTask.kanbanColumnId ?? null) ||
      updates.dueDate !== selectedTask.dueDate ||
      updates.recurrenceRule !== selectedTask.recurrenceRule ||
      updates.recurrenceMode !== selectedTask.recurrenceMode ||
      updates.priority !== selectedTask.priority ||
      JSON.stringify(updates.reminders ?? []) !==
        JSON.stringify(selectedTask.reminders ?? []);

    if (!hasAnyChange) return;

    try {
      setSaveStatus('saving');
      await onUpdateTask(selectedTask.id, updates);
      setSaveStatus('saved');
      setTimeout(() => {
        setSaveStatus((curr) => (curr === 'saved' ? 'idle' : curr));
      }, 2000);
    } catch {
      setSaveStatus('error');
    }
  };

  // Agenda salvamento com debounce de 400ms para digitação contínua
  const scheduleDebouncedSave = () => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    setSaveStatus('saving');
    debounceTimerRef.current = setTimeout(() => {
      void flushSave();
    }, 400);
  };

  // Salva imediatamente um campo modificado (dropdowns, datas, prioridade, etc.)
  const saveImmediate = (overrides: Partial<Parameters<typeof flushSave>[0]>) => {
    void flushSave(overrides);
  };

  // Inicializa o rascunho quando a tarefa selecionada muda
  const prevTaskIdRef = useRef(selectedTask?.id);
  const lastLoadedUpdatedAtRef = useRef<number>(selectedTask?.updatedAt ?? 0);

  useEffect(() => {
    if (prevTaskIdRef.current && prevTaskIdRef.current !== selectedTask?.id) {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
        void flushSave();
      }
    }
    prevTaskIdRef.current = selectedTask?.id;

    if (selectedTask) {
      lastLoadedUpdatedAtRef.current = selectedTask.updatedAt;
      setDraftTitle(selectedTask.title);
      draftTitleRef.current = selectedTask.title;
      const { cleanText, images } = extractImagesFromMarkdown(
        selectedTask.description || ''
      );
      setCleanDescription(cleanText);
      setAttachedImages(images);
      attachedImagesRef.current = images;
      setDraftDescription(selectedTask.description);
      draftDescriptionRef.current = selectedTask.description;
      setDraftListId(selectedTask.listId);
      draftListIdRef.current = selectedTask.listId;
      setDraftKanbanColumnId(selectedTask.kanbanColumnId ?? null);
      draftKanbanColumnIdRef.current = selectedTask.kanbanColumnId ?? null;
      setDraftDueDate(selectedTask.dueDate);
      draftDueDateRef.current = selectedTask.dueDate;
      setDraftRecurrenceRule(selectedTask.recurrenceRule);
      draftRecurrenceRuleRef.current = selectedTask.recurrenceRule;
      setDraftRecurrenceMode(selectedTask.recurrenceMode);
      draftRecurrenceModeRef.current = selectedTask.recurrenceMode;
      setDraftPriority(selectedTask.priority);
      draftPriorityRef.current = selectedTask.priority;
      setDraftReminders(selectedTask.reminders ?? []);
      draftRemindersRef.current = selectedTask.reminders ?? [];
      setSaveStatus('idle');
      const hasDescription = Boolean(
        selectedTask.description && selectedTask.description.trim().length > 0
      );
      setIsPreviewMode(hasDescription || selectedTask.accessRole === 'viewer');
      setIsExpandedModalOpen(false);
    }
  }, [selectedTask?.id]);

  // Reflete alterações remotas vindas da sincronização em segundo plano quando o usuário não está digitando
  useEffect(() => {
    if (!selectedTask) return;
    if (selectedTask.updatedAt <= lastLoadedUpdatedAtRef.current) return;
    if (debounceTimerRef.current || saveStatus === 'saving') return;

    lastLoadedUpdatedAtRef.current = selectedTask.updatedAt;
    setDraftTitle(selectedTask.title);
    draftTitleRef.current = selectedTask.title;
    const { cleanText, images } = extractImagesFromMarkdown(
      selectedTask.description || ''
    );
    setCleanDescription(cleanText);
    setAttachedImages(images);
    attachedImagesRef.current = images;
    setDraftDescription(selectedTask.description);
    draftDescriptionRef.current = selectedTask.description;
    setDraftListId(selectedTask.listId);
    draftListIdRef.current = selectedTask.listId;
    setDraftDueDate(selectedTask.dueDate);
    draftDueDateRef.current = selectedTask.dueDate;
    setDraftRecurrenceRule(selectedTask.recurrenceRule);
    draftRecurrenceRuleRef.current = selectedTask.recurrenceRule;
    setDraftRecurrenceMode(selectedTask.recurrenceMode);
    draftRecurrenceModeRef.current = selectedTask.recurrenceMode;
    setDraftPriority(selectedTask.priority);
    draftPriorityRef.current = selectedTask.priority;
    setDraftReminders(selectedTask.reminders ?? []);
    draftRemindersRef.current = selectedTask.reminders ?? [];
  }, [selectedTask?.updatedAt, saveStatus]);

  // Garante salvar alterações pendentes ao fechar ou desmontar
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        void flushSave();
      }
    };
  }, []);

  // Fecha o painel garantindo que tudo foi salvo
  const handleClose = () => {
    void flushSave();
    onClose();
  };

  // Atalho de teclado Ctrl+S / Cmd+S para forçar flush imediato
  useEffect(() => {
    if (!selectedTask) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void flushSave();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedTask?.id]);

  if (!selectedTask) return null;

  const isOwner = !selectedTask.accessRole || selectedTask.accessRole === 'owner';
  const isReadOnly = selectedTask.accessRole === 'viewer';
  const effectivePreviewMode = isReadOnly || isPreviewMode;
  const headerListLabel =
    selectedTask.sharedVia === 'task'
      ? selectedTask.sharedListName
        ? `${selectedTask.sharedListName} • Compartilhada`
        : 'Tarefa compartilhada'
      : listMap[draftListId]?.name ?? selectedTask.sharedListName ?? 'Inbox';

  const handlePriorityChange = (priority: TaskPriority) => {
    if (isReadOnly) return;
    void NativeBridge.hapticLightImpact();
    setDraftPriority(priority);
    draftPriorityRef.current = priority;
    saveImmediate({ priority });
  };

  const handleToggleTaskStatus = () => {
    if (isReadOnly) return;
    void flushSave();
    onToggleStatus(
      selectedTask,
      selectedTask.status === 'completed' ? 'pending' : 'completed'
    );
  };

  const isTaskShared = Boolean(
    selectedTask.sharedVia || (selectedTask.shareCount ?? 0) > 0
  );

  const taskMenuItems: DropdownMenuItem[] = [];
  if (!isReadOnly) {
    taskMenuItems.push({
      id: 'toggle-status',
      label:
        selectedTask.status === 'completed'
          ? 'Reativar tarefa'
          : 'Concluir tarefa',
      icon: <Check className="w-4 h-4 stroke-[2.5]" />,
      variant: 'success',
      onSelect: handleToggleTaskStatus,
    });
  }
  if (onShareTask) {
    taskMenuItems.push({
      id: 'share',
      label: selectedTask.sharedVia
        ? 'Membros'
        : (selectedTask.shareCount ?? 0) > 0
        ? `Compartilhar (${selectedTask.shareCount})`
        : 'Compartilhar',
      icon: <Users className="w-4 h-4" />,
      variant: isTaskShared ? 'accent' : 'default',
      onSelect: () => onShareTask(selectedTask),
    });
  }
  if (isOwner) {
    taskMenuItems.push({
      id: 'delete',
      label: 'Excluir tarefa',
      icon: <Trash2 className="w-4 h-4" />,
      variant: 'danger',
      dividerBefore: taskMenuItems.length > 0,
      onSelect: () => onDeleteTask(selectedTask),
    });
  }

  // Inserção inteligente de listas dentro da descrição
  const insertListPrefix = (
    type: 'todo' | 'bullet' | 'ordered',
    targetRef: React.RefObject<HTMLTextAreaElement | null>
  ) => {
    void NativeBridge.hapticLightImpact();
    const textarea = targetRef.current;
    if (!textarea) return;

    const { selectionStart, selectionEnd, value } = textarea;
    const selectedText = value.slice(selectionStart, selectionEnd);

    if (selectedText.length > 0) {
      const lines = selectedText.split('\n');
      const formattedLines = lines.map((line, idx) => {
        const clean = line.replace(
          /^(\s*[-*]\s*\[[ xX]\]|\s*[-*]|\s*\d+\.)\s*/,
          ''
        );
        if (type === 'todo') return `- [ ] ${clean}`;
        if (type === 'bullet') return `- ${clean}`;
        if (type === 'ordered') return `${idx + 1}. ${clean}`;
        return line;
      });
      const replacement = formattedLines.join('\n');
      const newValue =
        value.slice(0, selectionStart) + replacement + value.slice(selectionEnd);
      syncDescriptionAndImages(newValue, attachedImagesRef.current, true);
      setTimeout(() => {
        textarea.focus();
        textarea.selectionStart = selectionStart;
        textarea.selectionEnd = selectionStart + replacement.length;
      }, 0);
    } else {
      const lineStart = value.lastIndexOf('\n', selectionStart - 1) + 1;
      const currentLine = value.slice(lineStart, selectionStart);
      const prefix =
        type === 'todo' ? '- [ ] ' : type === 'bullet' ? '- ' : '1. ';

      if (currentLine.trim() === '') {
        const newValue =
          value.slice(0, lineStart) + prefix + value.slice(selectionStart);
        syncDescriptionAndImages(newValue, attachedImagesRef.current, true);
        setTimeout(() => {
          textarea.focus();
          textarea.selectionStart = textarea.selectionEnd =
            lineStart + prefix.length;
        }, 0);
      } else {
        const insertStr = `\n${prefix}`;
        const newValue =
          value.slice(0, selectionStart) +
          insertStr +
          value.slice(selectionEnd);
        syncDescriptionAndImages(newValue, attachedImagesRef.current, true);
        setTimeout(() => {
          textarea.focus();
          textarea.selectionStart = textarea.selectionEnd =
            selectionStart + insertStr.length;
        }, 0);
      }
    }
  };

  // Continuação automática de listas ao pressionar Enter
  const handleDescriptionKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>
  ) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      const textarea = e.currentTarget;
      const { selectionStart, selectionEnd, value } = textarea;

      if (selectionStart === selectionEnd) {
        const lineStart = value.lastIndexOf('\n', selectionStart - 1) + 1;
        const lineEnd = value.indexOf('\n', selectionStart);
        const currentLine = value.slice(
          lineStart,
          lineEnd === -1 ? value.length : lineEnd
        );

        // 1. Checklist: `- [ ] ` ou `- [x] `
        const todoMatch = currentLine.match(/^(\s*[-*]\s*\[[ xX]\]\s*)(.*)$/);
        if (todoMatch) {
          e.preventDefault();
          const content = todoMatch[2] ?? '';

          // Se a linha estava vazia (apenas o marcador), apaga o marcador (sai da lista)
          if (!content.trim()) {
            const newValue =
              value.slice(0, lineStart) + value.slice(selectionStart);
            syncDescriptionAndImages(newValue, attachedImagesRef.current, false);
            setTimeout(() => {
              textarea.selectionStart = textarea.selectionEnd = lineStart;
            }, 0);
            return;
          }

          const indentMatch = currentLine.match(/^(\s*)/);
          const indent = indentMatch?.[1] ?? '';
          const newPrefix = `\n${indent}- [ ] `;
          const newValue =
            value.slice(0, selectionStart) +
            newPrefix +
            value.slice(selectionStart);
          syncDescriptionAndImages(newValue, attachedImagesRef.current, false);
          setTimeout(() => {
            textarea.selectionStart = textarea.selectionEnd =
              selectionStart + newPrefix.length;
          }, 0);
          return;
        }

        // 2. Lista com marcadores: `- ` ou `* `
        const bulletMatch = currentLine.match(/^(\s*[-*]\s+)(.*)$/);
        if (bulletMatch) {
          e.preventDefault();
          const prefix = bulletMatch[1] ?? '-';
          const content = bulletMatch[2] ?? '';

          if (!content.trim()) {
            const newValue =
              value.slice(0, lineStart) + value.slice(selectionStart);
            syncDescriptionAndImages(newValue, attachedImagesRef.current, false);
            setTimeout(() => {
              textarea.selectionStart = textarea.selectionEnd = lineStart;
            }, 0);
            return;
          }

          const indentMatch = currentLine.match(/^(\s*)/);
          const indent = indentMatch?.[1] ?? '';
          const bulletChar = prefix.trim()[0] || '-';
          const newPrefix = `\n${indent}${bulletChar} `;
          const newValue =
            value.slice(0, selectionStart) +
            newPrefix +
            value.slice(selectionStart);
          syncDescriptionAndImages(newValue, attachedImagesRef.current, false);
          setTimeout(() => {
            textarea.selectionStart = textarea.selectionEnd =
              selectionStart + newPrefix.length;
          }, 0);
          return;
        }

        // 3. Lista numerada: `1. `, `2. `, etc.
        const orderedMatch = currentLine.match(/^(\s*)(\d+)\.\s+(.*)$/);
        if (orderedMatch) {
          e.preventDefault();
          const indent = orderedMatch[1] ?? '';
          const num = parseInt(orderedMatch[2] ?? '1', 10);
          const content = orderedMatch[3] ?? '';

          if (!content.trim()) {
            const newValue =
              value.slice(0, lineStart) + value.slice(selectionStart);
            syncDescriptionAndImages(newValue, attachedImagesRef.current, false);
            setTimeout(() => {
              textarea.selectionStart = textarea.selectionEnd = lineStart;
            }, 0);
            return;
          }

          const newPrefix = `\n${indent}${num + 1}. `;
          const newValue =
            value.slice(0, selectionStart) +
            newPrefix +
            value.slice(selectionStart);
          syncDescriptionAndImages(newValue, attachedImagesRef.current, false);
          setTimeout(() => {
            textarea.selectionStart = textarea.selectionEnd =
              selectionStart + newPrefix.length;
          }, 0);
          return;
        }
      }
    }

    // Indentação com Tab
    if (e.key === 'Tab') {
      e.preventDefault();
      const textarea = e.currentTarget;
      const { selectionStart, selectionEnd, value } = textarea;
      const insertText = '  ';
      const newValue =
        value.slice(0, selectionStart) + insertText + value.slice(selectionEnd);
      syncDescriptionAndImages(newValue, attachedImagesRef.current, false);
      setTimeout(() => {
        textarea.selectionStart = textarea.selectionEnd =
          selectionStart + insertText.length;
      }, 0);
    }
  };

  const syncDescriptionAndImages = (
    newCleanText: string,
    newImages: TaskImageAttachment[] = attachedImagesRef.current,
    immediate = false
  ) => {
    setCleanDescription(newCleanText);
    setAttachedImages(newImages);
    attachedImagesRef.current = newImages;
    const combined = combineMarkdownWithImages(newCleanText, newImages);
    setDraftDescription(combined);
    draftDescriptionRef.current = combined;
    if (immediate) {
      saveImmediate({ description: combined });
    } else {
      scheduleDebouncedSave();
    }
  };

  const handleRemoveImage = (imageId: string) => {
    const removed = attachedImages.find((img) => img.id === imageId);
    const nextImages = attachedImages.filter((img) => img.id !== imageId);
    syncDescriptionAndImages(cleanDescription, nextImages, true);
    if (removed?.src) {
      void deleteUploadedImageByUrl(removed.src);
    }
    if (nextImages.length === 0 && cleanDescription.trim().length === 0) {
      setIsPreviewMode(false);
    }
  };

  const handleInsertImage = async () => {
    void NativeBridge.hapticLightImpact();
    const file = await pickImageFile();
    if (!file) return;

    try {
      const url = await compressAndUploadImage(file);
      const newImage: TaskImageAttachment = {
        id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        alt: 'imagem',
        src: url,
      };
      const nextImages = [...attachedImagesRef.current, newImage];
      syncDescriptionAndImages(cleanDescription, nextImages, true);
      void NativeBridge.hapticLightImpact();
    } catch (err) {
      console.error('Erro ao enviar imagem:', err);
      showImageError(err);
    }
  };

  const handleDescriptionPaste = (
    e: React.ClipboardEvent<HTMLTextAreaElement>
  ) => {
    const imageFile = extractImageFromClipboard(e);
    if (imageFile) {
      e.preventDefault();
      void (async () => {
        try {
          const url = await compressAndUploadImage(imageFile);
          const newImage: TaskImageAttachment = {
            id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            alt: 'screenshot',
            src: url,
          };
          const nextImages = [...attachedImagesRef.current, newImage];
          syncDescriptionAndImages(cleanDescription, nextImages, true);
          void NativeBridge.hapticLightImpact();
        } catch (err) {
          console.error('Erro ao colar imagem:', err);
          showImageError(err);
        }
      })();
    }
  };

  // Alternar checkbox interativo no preview Markdown
  const toggleChecklistLine = (lineIdx: number, currentChecked: boolean) => {
    void NativeBridge.hapticLightImpact();
    const lines = cleanDescription.split('\n');
    if (lines[lineIdx] !== undefined) {
      const targetLine = lines[lineIdx];
      const newChecked = !currentChecked;
      lines[lineIdx] = targetLine.replace(
        /^(\s*[-*]\s*\[)[ xX](\]\s*)/,
        `$1${newChecked ? 'x' : ' '}$2`
      );
      const newCleanText = lines.join('\n');
      syncDescriptionAndImages(newCleanText, attachedImagesRef.current, true);
    }
  };

  return (
    <>
      <div
        className="absolute inset-0 z-40 md:static md:inset-auto md:z-auto flex items-end md:items-stretch bg-black/60 md:bg-transparent backdrop-blur-xs md:backdrop-blur-none pt-[calc(var(--safe-top,0px)+0.75rem)] md:pt-0"
        onClick={handleClose}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full md:w-[410px] max-h-[calc(100%-var(--safe-top,0px)-0.75rem)] md:max-h-none bg-zinc-900 md:border-l border-t md:border-t-0 border-zinc-800 rounded-t-3xl md:rounded-none flex flex-col overflow-hidden shadow-2xl"
        >
          <SheetHandle />

          {/* Header do Detalhe */}
          <div className="flex items-start justify-between px-4 py-2.5 border-b border-zinc-800 gap-2">
            <div className="flex-1 min-w-0 pt-1 md:pt-0.5">
              <textarea
                ref={(el) => {
                  titleTextareaRef.current = el;
                  if (el) {
                    el.style.height = 'auto';
                    el.style.height = `${Math.max(el.scrollHeight, 32)}px`;
                  }
                }}
                rows={1}
                readOnly={isReadOnly}
                value={draftTitle}
                onInput={(e) => {
                  const target = e.currentTarget;
                  target.style.height = 'auto';
                  target.style.height = `${Math.max(target.scrollHeight, 32)}px`;
                }}
                onChange={(e) => {
                  if (isReadOnly) return;
                  setDraftTitle(e.target.value);
                  draftTitleRef.current = e.target.value;
                  scheduleDebouncedSave();
                }}
                onBlur={() => void flushSave()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void flushSave();
                    (e.target as HTMLElement).blur();
                  }
                }}
                placeholder="Título da tarefa..."
                style={{ fieldSizing: 'content' } as React.CSSProperties}
                className="w-full bg-transparent text-base md:text-lg font-bold text-zinc-100 placeholder-zinc-500 focus:outline-none focus:ring-1 focus:ring-indigo-500/50 rounded-lg px-1.5 py-1 -mx-1.5 resize-none break-words whitespace-pre-wrap overflow-y-auto max-h-[25vh] min-h-[32px] leading-snug"
              />
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {saveStatus === 'saving' && (
                <span className="flex items-center gap-1 text-xs text-zinc-400 shrink-0">
                  <RefreshCw className="w-2.5 h-2.5 animate-spin text-indigo-400" />
                  <span className="hidden sm:inline">Salvando...</span>
                </span>
              )}
              {saveStatus === 'saved' && (
                <span className="flex items-center gap-1 text-xs text-emerald-400/80 shrink-0">
                  <Check className="w-2.5 h-2.5 text-emerald-400" />
                  <span className="hidden sm:inline">Salvo</span>
                </span>
              )}

              {/* Menu Unificado de Ações da Tarefa */}
              {taskMenuItems.length > 0 && (
                <DropdownMenu
                  items={taskMenuItems}
                  ariaLabel={`Opções da tarefa ${selectedTask.title}`}
                  triggerVariant="surface"
                  showIndicator={isTaskShared}
                />
              )}

              <button
                type="button"
                aria-label="Fechar detalhes"
                onClick={handleClose}
                className="min-w-11 min-h-11 md:min-w-9 md:min-h-9 flex items-center justify-center rounded-xl text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 active:scale-95 transition-all"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Corpo do Detalhe com Scroll Nativo */}
          <div className="flex-1 native-scroll-container p-4 space-y-4 pb-[max(2rem,calc(var(--safe-bottom,0px)+1.5rem))]">
            {/* Banner de Compartilhamento / Somente Leitura */}
            {selectedTask.sharedVia && (
              <div className="p-2.5 rounded-xl bg-zinc-950/80 border border-zinc-800 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0 text-xs text-zinc-300">
                  <Users className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span className="truncate">
                    Compartilhada por{' '}
                    <strong className="text-zinc-100">
                      {selectedTask.ownerEmail ?? 'outro usuário'}
                    </strong>
                  </span>
                </div>
                <ShareBadge
                  size="xs"
                  variant={isReadOnly ? 'readonly' : 'editor'}
                  label={isReadOnly ? 'Somente leitura' : 'Editor'}
                />
              </div>
            )}

            {/* Descrição / Notas */}
            <div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1">
                    <AlignLeft className="w-3 h-3 text-zinc-400" />
                    <span>Descrição / Notas</span>
                  </span>

                  <div className="flex items-center gap-1.5">
                    {/* Alternar Visualizar / Editar */}
                    {!isReadOnly && draftDescription.trim().length > 0 && (
                      <button
                        type="button"
                        onClick={() => setIsPreviewMode((v) => !v)}
                        className={`min-h-9 md:min-h-7 px-2.5 py-1 rounded-lg text-xs font-medium border flex items-center gap-1.5 transition-all active:scale-95 touch-hit-expand ${
                          isPreviewMode
                            ? 'bg-indigo-600/20 text-indigo-300 border-indigo-500/40'
                            : 'bg-zinc-800/60 text-zinc-400 border-zinc-700/60 hover:text-zinc-200'
                        }`}
                      >
                        {isPreviewMode ? <Edit3 className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        <span>{isPreviewMode ? 'Editar' : 'Ver'}</span>
                      </button>
                    )}

                    {/* Expandir em Tela Cheia / Modal focado */}
                    <button
                      type="button"
                      onClick={() => {
                        void NativeBridge.hapticLightImpact();
                        setIsExpandedModalOpen(true);
                      }}
                      className="min-h-9 md:min-h-7 px-2.5 py-1 rounded-lg text-xs font-semibold bg-indigo-600/15 hover:bg-indigo-600/25 text-indigo-300 border border-indigo-500/30 flex items-center gap-1.5 transition-all active:scale-95 touch-hit-expand"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                      <span>Expandir</span>
                    </button>
                  </div>
                </div>

                {/* Barra de Ferramentas de Criação de Listas (apenas no modo de edição) */}
                {!effectivePreviewMode && (
                  <div className="flex flex-wrap items-center gap-1.5 mb-2 p-1.5 rounded-xl bg-zinc-950/40 border border-zinc-800/80">
                    <button
                      type="button"
                      aria-label="Inserir Checklist"
                      onClick={() => insertListPrefix('todo', textareaRef)}
                      className="min-h-11 min-w-11 md:min-h-9 md:min-w-9 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-zinc-700/50 flex items-center justify-center transition-all active:scale-95"
                    >
                      <CheckSquare className="w-4 h-4 text-emerald-400" />
                    </button>

                    <button
                      type="button"
                      aria-label="Inserir Marcadores"
                      onClick={() => insertListPrefix('bullet', textareaRef)}
                      className="min-h-11 min-w-11 md:min-h-9 md:min-w-9 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-zinc-700/50 flex items-center justify-center transition-all active:scale-95"
                    >
                      <List className="w-4 h-4 text-indigo-400" />
                    </button>

                    <button
                      type="button"
                      aria-label="Inserir Lista Numerada"
                      onClick={() => insertListPrefix('ordered', textareaRef)}
                      className="min-h-11 min-w-11 md:min-h-9 md:min-w-9 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-zinc-700/50 flex items-center justify-center transition-all active:scale-95"
                    >
                      <ListOrdered className="w-4 h-4 text-amber-400" />
                    </button>

                    <button
                      type="button"
                      aria-label="Inserir Imagem"
                      onClick={() => void handleInsertImage()}
                      className="min-h-11 min-w-11 md:min-h-9 md:min-w-9 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-zinc-700/50 flex items-center justify-center transition-all active:scale-95"
                    >
                      <ImageIcon className="w-4 h-4 text-sky-400" />
                    </button>
                  </div>
                )}

                {/* Área de Texto ou Pré-visualização Markdown */}
                {effectivePreviewMode ? (
                  (cleanDescription.trim().length > 0 || attachedImages.length === 0) && (
                    <div
                      onDoubleClick={() => {
                        if (!isReadOnly) setIsPreviewMode(false);
                      }}
                      className={`w-full px-3.5 py-3 rounded-r-xl rounded-l-xs bg-zinc-800/35 border-l-2 border-indigo-500/60 text-sm text-zinc-200 leading-relaxed overflow-y-auto max-h-[260px] select-text ${
                        isReadOnly ? '' : 'cursor-pointer hover:bg-zinc-800/45 transition-colors'
                      }`}
                    >
                      <RichMarkdownRenderer
                        content={cleanDescription}
                        onToggleChecklist={
                          isReadOnly
                            ? undefined
                            : (lineIndex, newChecked) =>
                                toggleChecklistLine(lineIndex, !newChecked)
                        }
                      />
                    </div>
                  )
                ) : (
                  <textarea
                    ref={textareaRef}
                    rows={4}
                    value={cleanDescription}
                    onChange={(e) => {
                      const { cleanText, images } = extractImagesFromMarkdown(e.target.value);
                      if (images.length > 0) {
                        syncDescriptionAndImages(cleanText, [...attachedImages, ...images], false);
                      } else {
                        syncDescriptionAndImages(e.target.value, attachedImages, false);
                      }
                    }}
                    onBlur={() => void flushSave()}
                    onKeyDown={handleDescriptionKeyDown}
                    onPaste={handleDescriptionPaste}
                    placeholder="Notas em Markdown, listas (- item, 1. item) ou checklist (- [ ] item)..."
                    className="w-full bg-zinc-950/70 border border-zinc-800 rounded-xl p-2.5 text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-indigo-500 font-mono leading-relaxed transition-all resize-y"
                  />
                )}

                {/* Galeria de Imagens & Anexos (estável e única) */}
                <TaskImageGallery
                  images={attachedImages}
                  onRemoveImage={isReadOnly ? undefined : handleRemoveImage}
                  readOnly={isReadOnly}
                />
              </div>
            </div>

            {/* Lista / Destino GTD usando CustomSelect (somente proprietário pode mover entre listas) */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                Lista / Destino GTD
              </label>
              {isOwner ? (
                <CustomSelect<string>
                  value={draftListId}
                  options={listSelectOptions}
                  onChange={(nextListId) => {
                    setDraftListId(nextListId);
                    draftListIdRef.current = nextListId;
                    saveImmediate({ listId: nextListId });
                  }}
                />
              ) : (
                <div className="px-3 py-2.5 rounded-xl bg-zinc-950/60 border border-zinc-800/80 text-xs text-zinc-300 flex items-center justify-between gap-2">
                  <span className="truncate">{headerListLabel}</span>
                  <span className="text-2xs text-zinc-500 shrink-0">
                    Gerenciado pelo dono
                  </span>
                </div>
              )}
            </div>

            {/* Coluna Kanban (exibida apenas quando estiver na visualização Kanban) */}
            {isKanbanView && (() => {
              const targetProject = listMap[draftListId];
              if (!targetProject || targetProject.isGtdSystem) return null;
              const cols = resolveProjectKanbanColumns(targetProject);
              const currentColId = resolveTaskKanbanColumnId(
                { kanbanColumnId: draftKanbanColumnId },
                cols
              );
              const colOptions: CustomSelectOption<string>[] = cols.map((c) => ({
                value: c.id,
                label: c.title,
                dotColor: c.color,
              }));

              return (
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                    Coluna do Kanban
                  </label>
                  <div className={isReadOnly ? 'opacity-60 pointer-events-none' : ''}>
                    <CustomSelect<string>
                      value={currentColId}
                      options={colOptions}
                      onChange={(nextColId) => {
                        if (isReadOnly) return;
                        setDraftKanbanColumnId(nextColId);
                        draftKanbanColumnIdRef.current = nextColId;
                        saveImmediate({ kanbanColumnId: nextColId });
                      }}
                    />
                  </div>
                </div>
              );
            })()}

            {/* Campos editáveis (bloqueados quando somente leitura) */}
            <div className={isReadOnly ? 'opacity-60 pointer-events-none space-y-4' : 'space-y-4'}>
              {/* Data de Vencimento / Evento usando CustomDatePicker */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                  Data Agendada / Calendário
                </label>
                <CustomDatePicker
                  value={draftDueDate}
                  onChange={(nextDueDate) => {
                    if (isReadOnly) return;
                    setDraftDueDate(nextDueDate);
                    draftDueDateRef.current = nextDueDate;
                    saveImmediate({ dueDate: nextDueDate });
                  }}
                />
              </div>

              {/* Repetições usando CustomRecurrencePicker */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                  Repetição & Recorrência
                </label>
                <CustomRecurrencePicker
                  recurrenceRule={draftRecurrenceRule}
                  recurrenceMode={draftRecurrenceMode}
                  onChange={({ recurrenceRule, recurrenceMode }) => {
                    if (isReadOnly) return;
                    setDraftRecurrenceRule(recurrenceRule);
                    draftRecurrenceRuleRef.current = recurrenceRule;
                    setDraftRecurrenceMode(recurrenceMode);
                    draftRecurrenceModeRef.current = recurrenceMode;
                    let newDue = draftDueDate;
                    if (recurrenceRule && draftDueDate === null) {
                      newDue = Date.now();
                      setDraftDueDate(newDue);
                      draftDueDateRef.current = newDue;
                    }
                    saveImmediate({
                      recurrenceRule,
                      recurrenceMode,
                      dueDate: newDue,
                    });
                  }}
                />
              </div>

              {/* Lembretes com Antecedência usando CustomReminderPicker */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-1.5 flex items-center gap-1.5">
                  <Bell className="w-3.5 h-3.5 text-amber-400" />
                  Lembretes & Notificações
                </label>
                <CustomReminderPicker
                  dueDate={draftDueDate}
                  reminders={draftReminders}
                  onChange={(nextReminders) => {
                    if (isReadOnly) return;
                    setDraftReminders(nextReminders);
                    draftRemindersRef.current = nextReminders;
                    if (draftDueDateRef.current === null) {
                      const now = Date.now();
                      setDraftDueDate(now);
                      draftDueDateRef.current = now;
                      saveImmediate({ dueDate: now, reminders: nextReminders });
                    } else {
                      saveImmediate({ reminders: nextReminders });
                    }
                  }}
                  onSetDueDateDefault={() => {
                    if (isReadOnly) return;
                    const now = Date.now();
                    setDraftDueDate(now);
                    draftDueDateRef.current = now;
                    saveImmediate({ dueDate: now });
                  }}
                />
              </div>

              {/* Seletor de Prioridade com Haptics */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                  Prioridade (TickTick Color)
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {([0, 1, 2, 3] as TaskPriority[]).map((p) => {
                    const meta = getPriorityMeta(p);
                    return (
                      <button
                        key={p}
                        type="button"
                        disabled={isReadOnly}
                        onClick={() => handlePriorityChange(p)}
                        className={`py-1.5 px-2 rounded-lg text-xs font-medium border flex items-center justify-center gap-1.5 transition-all ${
                          draftPriority === p
                            ? meta.badgeClass
                            : 'border-zinc-800 bg-zinc-950/50 text-zinc-400'
                        }`}
                      >
                        <span className={`w-2 h-2 rounded-full ${meta.dotClass}`} />
                        <span>{meta.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
        </div>
      </div>
    </div>

    {/* =========================================================================
        MODAL EXPANDIDO DE DESCRIÇÃO / NOTAS EM TELA CHEIA
        ========================================================================= */}
    {isExpandedModalOpen && (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/80 backdrop-blur-sm pt-[calc(var(--safe-top,0px)+0.75rem)] pb-[calc(var(--safe-bottom,0px)+0.75rem)]"
        onClick={() => setIsExpandedModalOpen(false)}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-3xl h-[85vh] max-h-[calc(100%-var(--safe-top,0px)-1.5rem)] bg-zinc-900 border border-zinc-800 rounded-2xl flex flex-col overflow-hidden shadow-2xl"
        >
          {/* Header do Editor Expandido */}
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-zinc-800 bg-zinc-950/60">
            <div className="flex items-center gap-2.5 min-w-0">
              <AlignLeft className="w-4 h-4 text-indigo-400 shrink-0" />
              <span className="text-sm font-bold text-zinc-100 truncate">
                Notas & Descrição — {draftTitle || selectedTask.title}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {/* Alternar Visualização / Edição Markdown */}
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={() => setIsPreviewMode((prev) => !prev)}
                  className={`min-h-11 md:min-h-9 px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-1.5 border active:scale-95 transition-all ${
                    isPreviewMode
                      ? 'bg-indigo-600/20 text-indigo-300 border-indigo-500/40'
                      : 'bg-zinc-800/80 text-zinc-300 border-zinc-700/60 hover:text-white'
                  }`}
                >
                  {isPreviewMode ? <Edit3 className="w-4 h-4 md:w-3.5 md:h-3.5" /> : <Eye className="w-4 h-4 md:w-3.5 md:h-3.5" />}
                  <span>{isPreviewMode ? 'Editar' : 'Visualizar'}</span>
                </button>
              )}

              <button
                type="button"
                aria-label="Minimizar editor"
                onClick={() => setIsExpandedModalOpen(false)}
                className="min-w-11 min-h-11 md:min-w-9 md:min-h-9 flex items-center justify-center rounded-xl text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 active:scale-95 transition-all"
              >
                <Minimize2 className="w-5 h-5 md:w-4 md:h-4" />
              </button>
            </div>
          </div>

          {/* Barra de Ferramentas com Criadores de Listas (apenas em modo de edição) */}
          {!effectivePreviewMode && (
            <div className="flex items-center justify-between px-4 py-2 border-b border-zinc-800/80 bg-zinc-950/40 gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Adicionar Checklist"
                  onClick={() => insertListPrefix('todo', expandedTextareaRef)}
                  className="min-h-11 min-w-11 md:min-h-9 md:min-w-9 rounded-lg bg-zinc-800/70 hover:bg-zinc-700/80 text-zinc-300 border border-zinc-700/50 flex items-center justify-center active:scale-95 transition-all"
                >
                  <CheckSquare className="w-4 h-4 text-emerald-400" />
                </button>

                <button
                  type="button"
                  aria-label="Adicionar Marcadores"
                  onClick={() => insertListPrefix('bullet', expandedTextareaRef)}
                  className="min-h-11 min-w-11 md:min-h-9 md:min-w-9 rounded-lg bg-zinc-800/70 hover:bg-zinc-700/80 text-zinc-300 border border-zinc-700/50 flex items-center justify-center active:scale-95 transition-all"
                >
                  <List className="w-4 h-4 text-indigo-400" />
                </button>

                <button
                  type="button"
                  aria-label="Adicionar Lista Numerada"
                  onClick={() => insertListPrefix('ordered', expandedTextareaRef)}
                  className="min-h-11 min-w-11 md:min-h-9 md:min-w-9 rounded-lg bg-zinc-800/70 hover:bg-zinc-700/80 text-zinc-300 border border-zinc-700/50 flex items-center justify-center active:scale-95 transition-all"
                >
                  <ListOrdered className="w-4 h-4 text-amber-400" />
                </button>

                <button
                  type="button"
                  aria-label="Inserir Imagem"
                  onClick={() => void handleInsertImage()}
                  className="min-h-11 min-w-11 md:min-h-9 md:min-w-9 rounded-lg bg-zinc-800/70 hover:bg-zinc-700/80 text-zinc-300 border border-zinc-700/50 flex items-center justify-center active:scale-95 transition-all"
                >
                  <ImageIcon className="w-4 h-4 text-sky-400" />
                </button>
              </div>

              <span className="text-xs text-zinc-500 font-medium hidden sm:inline">
                {cleanDescription.split('\n').filter(Boolean).length} linhas
              </span>
            </div>
          )}

          {/* Corpo do Editor Expandido: Edição vs Pré-visualização */}
          <div className="flex-1 p-5 overflow-y-auto native-scroll-container bg-zinc-950/20 flex flex-col">
            {effectivePreviewMode ? (
              (cleanDescription.trim().length > 0 || attachedImages.length === 0) && (
                <div
                  onDoubleClick={() => {
                    if (!isReadOnly) setIsPreviewMode(false);
                  }}
                  className={`max-w-none px-4 py-3.5 rounded-r-2xl rounded-l-xs bg-zinc-800/30 border-l-2 border-indigo-500/60 text-zinc-200 flex-1 select-text ${
                    isReadOnly ? '' : 'cursor-pointer'
                  }`}
                >
                  <RichMarkdownRenderer
                    content={cleanDescription}
                    onToggleChecklist={
                      isReadOnly
                        ? undefined
                        : (lineIndex, newChecked) =>
                            toggleChecklistLine(lineIndex, !newChecked)
                    }
                  />
                </div>
              )
            ) : (
              <textarea
                ref={expandedTextareaRef}
                value={cleanDescription}
                onChange={(e) => {
                  const { cleanText, images } = extractImagesFromMarkdown(e.target.value);
                  if (images.length > 0) {
                    syncDescriptionAndImages(cleanText, [...attachedImages, ...images], false);
                  } else {
                    syncDescriptionAndImages(e.target.value, attachedImages, false);
                  }
                }}
                onBlur={() => void flushSave()}
                onKeyDown={handleDescriptionKeyDown}
                onPaste={handleDescriptionPaste}
                placeholder="Digite notas em Markdown, tarefas com checklist (- [ ]), links e listas..."
                className="w-full flex-1 min-h-[220px] bg-transparent text-sm text-zinc-200 placeholder-zinc-500 focus:outline-none resize-none font-mono leading-relaxed"
              />
            )}

            {/* Galeria de Imagens e Anexos (estável e fora do duplo clique) */}
            <TaskImageGallery
              images={attachedImages}
              onRemoveImage={isReadOnly ? undefined : handleRemoveImage}
              readOnly={isReadOnly}
            />
          </div>

          {/* Rodapé do Editor Expandido */}
          <div className="px-5 py-3 border-t border-zinc-800 bg-zinc-950/70 flex items-center justify-between">
            <span className="text-xs text-zinc-500 hidden sm:inline">
              Dica: <kbd className="px-1.5 py-0.5 rounded bg-zinc-800 text-2xs text-zinc-300 border border-zinc-700">Enter</kbd> continua a lista • <kbd className="px-1.5 py-0.5 rounded bg-zinc-800 text-2xs text-zinc-300 border border-zinc-700">Tab</kbd> indenta
            </span>
            <div className="flex items-center gap-2.5 ml-auto">
              <button
                type="button"
                onClick={() => {
                  void flushSave();
                  setIsExpandedModalOpen(false);
                }}
                className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white shadow-sm flex items-center gap-1.5 transition-colors"
              >
                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>Concluir</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    )}

    {imageError && (
      <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[60] px-4 py-2 rounded-xl bg-zinc-900/95 border border-red-500/60 text-red-100 text-xs font-medium shadow-2xl backdrop-blur-md">
        {imageError}
      </div>
    )}
  </>
  );
};
