import React from 'react';
import { Clock, Crown, Eye, Pencil, Users } from 'lucide-react';

export type ShareBadgeVariant =
  | 'shared'
  | 'readonly'
  | 'editor'
  | 'pending'
  | 'owner';

interface ShareBadgeProps {
  label: string;
  variant?: ShareBadgeVariant;
  size?: 'xs' | 'sm';
  className?: string;
}

const VARIANT_STYLES: Record<ShareBadgeVariant, string> = {
  shared: 'bg-cyan-500/10 text-cyan-300 border-cyan-500/25',
  readonly: 'bg-amber-500/10 text-amber-300 border-amber-500/25',
  editor: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25',
  pending: 'bg-violet-500/10 text-violet-300 border-violet-500/25',
  owner: 'bg-indigo-500/10 text-indigo-300 border-indigo-500/25',
};

export const ShareBadge: React.FC<ShareBadgeProps> = ({
  label,
  variant = 'shared',
  size = 'sm',
  className = '',
}) => {
  const iconClass = size === 'xs' ? 'w-2.5 h-2.5 shrink-0' : 'w-3 h-3 shrink-0';
  const textClass =
    size === 'xs' ? 'text-[10px] px-1.5 py-0.5' : 'text-[11px] px-1.5 py-0.5';

  const Icon =
    variant === 'readonly'
      ? Eye
      : variant === 'editor'
      ? Pencil
      : variant === 'pending'
      ? Clock
      : variant === 'owner'
      ? Crown
      : Users;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded font-medium border max-w-full ${textClass} ${VARIANT_STYLES[variant]} ${className}`}
    >
      <Icon className={iconClass} />
      <span className="truncate">{label}</span>
    </span>
  );
};
