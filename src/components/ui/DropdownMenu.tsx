import React, { useEffect, useRef, useState } from 'react';
import { Check, MoreVertical } from 'lucide-react';
import { NativeBridge } from '../../lib/native';
import {
  IconButton,
  type IconButtonSize,
  type IconButtonVariant,
} from '../atoms/IconButton';

export type DropdownMenuItemVariant = 'default' | 'accent' | 'success' | 'danger';

export interface DropdownMenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  variant?: DropdownMenuItemVariant;
  active?: boolean;
  dividerBefore?: boolean;
  sectionLabel?: string;
  onSelect: () => void;
}

interface DropdownMenuProps {
  items: DropdownMenuItem[];
  ariaLabel: string;
  align?: 'left' | 'right';
  triggerVariant?: IconButtonVariant;
  triggerSize?: IconButtonSize;
  triggerClassName?: string;
  showIndicator?: boolean;
  indicatorClassName?: string;
}

const ITEM_VARIANT_CLASSES: Record<DropdownMenuItemVariant, string> = {
  default: 'text-zinc-200 hover:bg-zinc-800/80 active:bg-zinc-800',
  accent: 'text-cyan-300 hover:bg-cyan-500/10 active:bg-cyan-500/15',
  success: 'text-emerald-300 hover:bg-emerald-500/10 active:bg-emerald-500/15',
  danger: 'text-red-400 hover:bg-red-500/10 active:bg-red-500/15',
};

const ICON_VARIANT_CLASSES: Record<DropdownMenuItemVariant, string> = {
  default: 'text-zinc-400',
  accent: 'text-cyan-400',
  success: 'text-emerald-400',
  danger: 'text-red-400',
};

export const DropdownMenu: React.FC<DropdownMenuProps> = ({
  items,
  ariaLabel,
  align = 'right',
  triggerVariant = 'ghost',
  triggerSize = 'md',
  triggerClassName = '',
  showIndicator = false,
  indicatorClassName = 'bg-cyan-400',
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (
        containerRef.current &&
        e.target instanceof Node &&
        !containerRef.current.contains(e.target)
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  if (items.length === 0) return null;

  return (
    <div ref={containerRef} className="relative inline-flex">
      <IconButton
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        variant={triggerVariant}
        size={triggerSize}
        onClick={(e) => {
          e.stopPropagation();
          void NativeBridge.hapticLightImpact();
          setOpen((prev) => !prev);
        }}
        className={`relative ${open ? 'bg-zinc-800 text-zinc-100 border-zinc-700' : ''} ${triggerClassName}`}
      >
        <MoreVertical className="w-4 h-4" />
        {showIndicator && (
          <span
            className={`absolute top-1.5 right-1.5 w-2 h-2 rounded-full ring-2 ring-zinc-900 ${indicatorClassName}`}
          />
        )}
      </IconButton>

      {open && (
        <div
          role="menu"
          aria-label={ariaLabel}
          onClick={(e) => e.stopPropagation()}
          className={`absolute ${
            align === 'right' ? 'right-0' : 'left-0'
          } top-full z-50 mt-1.5 min-w-48 rounded-2xl bg-zinc-900 border border-zinc-700/90 shadow-2xl py-1.5 backdrop-blur-xl`}
        >
          {items.map((item) => {
            const variant = item.variant ?? 'default';
            const isActive = Boolean(item.active);
            return (
              <React.Fragment key={item.id}>
                {item.dividerBefore && (
                  <div className="my-1 border-t border-zinc-800/80" />
                )}
                {item.sectionLabel && (
                  <div className="px-3.5 pt-1.5 pb-1 text-2xs font-semibold uppercase tracking-wider text-zinc-500">
                    {item.sectionLabel}
                  </div>
                )}
                <button
                  type="button"
                  role="menuitem"
                  aria-checked={item.active !== undefined ? isActive : undefined}
                  onClick={() => {
                    void NativeBridge.hapticLightImpact();
                    setOpen(false);
                    item.onSelect();
                  }}
                  className={`w-full min-h-11 md:min-h-9 flex items-center justify-between gap-2.5 px-3.5 py-2 text-left text-xs sm:text-sm transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-indigo-600/20 text-indigo-200 font-semibold'
                      : `font-medium ${ITEM_VARIANT_CLASSES[variant]}`
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    {item.icon && (
                      <span
                        className={`shrink-0 ${
                          isActive
                            ? 'text-indigo-400'
                            : ICON_VARIANT_CLASSES[variant]
                        }`}
                      >
                        {item.icon}
                      </span>
                    )}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {isActive && (
                    <Check className="w-4 h-4 text-indigo-400 shrink-0" />
                  )}
                </button>
              </React.Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
};
