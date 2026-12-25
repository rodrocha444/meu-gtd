import React from 'react';

export type IconButtonVariant =
  | 'ghost'
  | 'surface'
  | 'danger'
  | 'accent';

export type IconButtonSize = 'sm' | 'md' | 'lg';

export interface IconButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'title'> {
  'aria-label': string;
  variant?: IconButtonVariant;
  size?: IconButtonSize;
}

const VARIANT_CLASSES: Record<IconButtonVariant, string> = {
  ghost:
    'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/80 border border-transparent',
  surface:
    'text-zinc-300 hover:text-zinc-100 bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-800 hover:border-zinc-700',
  danger:
    'text-zinc-400 hover:text-red-400 hover:bg-red-500/10 border border-transparent hover:border-red-500/25',
  accent:
    'text-indigo-300 hover:text-indigo-200 bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/30',
};

const SIZE_CLASSES: Record<IconButtonSize, string> = {
  sm: 'min-w-10 min-h-10 md:min-w-8 md:min-h-8 rounded-xl touch-hit-expand',
  md: 'min-w-11 min-h-11 md:min-w-9 md:min-h-9 rounded-xl',
  lg: 'min-w-12 min-h-12 rounded-xl',
};

/**
 * Botão de ícone atômico mobile-first que garante alvo de toque mínimo de 44x44px
 * no mobile (diretamente ou via expansão de hit-area) sem quebrar o layout.
 */
export const IconButton: React.FC<IconButtonProps> = ({
  variant = 'ghost',
  size = 'md',
  type = 'button',
  className = '',
  children,
  ...props
}) => {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center shrink-0 transition-all active:scale-95 disabled:opacity-40 disabled:pointer-events-none cursor-pointer select-none ${
        VARIANT_CLASSES[variant]
      } ${SIZE_CLASSES[size]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
};
