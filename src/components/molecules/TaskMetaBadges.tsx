import React from 'react';
import { AlignLeft } from 'lucide-react';
import type { RecurrenceMode, TaskStatus } from '../../db/schema';
import type { TaskReminder } from '../../types/task';
import { RecurrenceBadge } from '../atoms/RecurrenceBadge';
import { DateBadge } from '../atoms/DateBadge';
import { ReminderBadge } from '../atoms/ReminderBadge';
import { ShareBadge, type ShareBadgeVariant } from '../atoms/ShareBadge';

interface TaskMetaBadgesProps {
  listName: string;
  recurrenceLabel: string | null;
  recurrenceMode: RecurrenceMode;
  hasDescription: boolean;
  status: TaskStatus;
  formattedDate: string | null;
  formattedCompletion: string | null;
  reminders?: TaskReminder[];
  isOverdue?: boolean;
  shareBadge?: { label: string; variant: ShareBadgeVariant } | null;
  hideListBadge?: boolean;
}

export const TaskMetaBadges: React.FC<TaskMetaBadgesProps> = ({
  listName,
  recurrenceLabel,
  recurrenceMode,
  hasDescription,
  status,
  formattedDate,
  formattedCompletion,
  reminders,
  isOverdue = false,
  shareBadge = null,
  hideListBadge = false,
}) => (
  <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
    {!hideListBadge && (
      <span className="text-xs text-zinc-400 bg-zinc-800/90 px-1.5 py-0.5 rounded">
        {listName}
      </span>
    )}

    {shareBadge && (
      <ShareBadge
        label={shareBadge.label}
        variant={shareBadge.variant}
        size="sm"
      />
    )}

    {recurrenceLabel && (
      <RecurrenceBadge
        label={recurrenceLabel}
        recurrenceMode={recurrenceMode}
      />
    )}

    {hasDescription && (
      <span
        aria-label="Possui anotações"
        className="text-xs px-1.5 py-0.5 rounded font-medium flex items-center gap-1 bg-zinc-800/80 text-zinc-400 border border-zinc-700/50"
      >
        <AlignLeft className="w-3 h-3 text-zinc-400" />
        <span>Nota</span>
      </span>
    )}

    {status === 'completed' && formattedCompletion && (
      <DateBadge label={formattedCompletion} variant="completed" />
    )}

    {formattedDate && !formattedCompletion && (
      <DateBadge
        label={formattedDate}
        variant={isOverdue ? 'overdue' : 'due'}
      />
    )}

    {status === 'pending' && reminders && reminders.length > 0 && (
      <ReminderBadge reminders={reminders} />
    )}
  </div>
);
