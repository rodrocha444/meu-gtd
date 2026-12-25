import React from 'react';
import { Check } from 'lucide-react';
import type { TaskPriority, TaskStatus } from '../../db/schema';
import { getPriorityMeta } from '../../constants/priority';

interface PriorityCheckboxProps {
  status: TaskStatus;
  priority: TaskPriority;
  onToggle: () => void;
  size?: 'sm' | 'md';
  disabled?: boolean;
}

export const PriorityCheckbox: React.FC<PriorityCheckboxProps> = ({
  status,
  priority,
  onToggle,
  size = 'md',
  disabled = false,
}) => {
  const pMeta = getPriorityMeta(priority);
  const sizeClass = size === 'sm' ? 'w-4 h-4' : 'w-5 h-5';
  const iconClass = size === 'sm' ? 'w-2.5 h-2.5' : 'w-3.5 h-3.5';

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={
        disabled
          ? 'Tarefa somente leitura'
          : 'Alternar conclusão da tarefa'
      }
      onClick={(e) => {
        e.stopPropagation();
        if (disabled) return;
        onToggle();
      }}
      className={`${sizeClass} rounded-md border-2 flex items-center justify-center shrink-0 transition-all touch-hit-expand active:scale-90 ${
        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
      } ${
        status === 'completed' ? pMeta.checkboxBgActive : pMeta.checkboxBorder
      }`}
    >
      {status === 'completed' && <Check className={`${iconClass} stroke-[3]`} />}
    </button>
  );
};
