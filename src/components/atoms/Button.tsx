import React from 'react';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'ghost'
  | 'danger'
  | 'danger-solid'
  | 'accent';

export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'title'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-indigo-600 hover:bg-indigo-500 text-white border border-indigo-500/40 shadow-sm',
  secondary:
    'bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 hover:border-zinc-700',
  ghost:
    'bg-transparent hover:bg-zinc-800/80 text-zinc-300 hover:text-zinc-100 border border-transparent',
  danger:
    'bg-red-500/10 hover:bg-red-500/20 text-red-400 hover:text-red-300 border border-red-500/25',
  'danger-solid':
    'bg-red-600 hover:bg-red-500 text-white border border-red-500/40 shadow-sm',
  accent:
    'bg-violet-600 hover:bg-violet-500 text-white border border-violet-500/40 shadow-sm',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-10 md:min-h-9 px-3 py-2 text-xs sm:text-sm gap-1.5 rounded-xl touch-hit-expand',
  md: 'min-h-11 md:min-h-10 px-4 py-2.5 text-sm gap-2 rounded-xl',
  lg: 'min-h-12 px-5 py-3 text-base gap-2 rounded-xl',
};

/**
 * Botão atômico mobile-first com alvo de toque mínimo (>= 44px no mobile)
 * e tipografia em rem que acompanha a escala de fonte do dispositivo.
 */
export const Button: React.FC<ButtonProps> = ({
  variant = 'secondary',
  size = 'md',
  fullWidth = false,
  type = 'button',
  className = '',
  children,
  ...props
}) => {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center font-semibold transition-all active:scale-[0.98] disabled:opacity-45 disabled:pointer-events-none cursor-pointer select-none ${
        VARIANT_CLASSES[variant]
      } ${SIZE_CLASSES[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
};
