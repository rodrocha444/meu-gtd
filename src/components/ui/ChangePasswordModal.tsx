import React, { useEffect, useState } from 'react';
import { AlertCircle, KeyRound, Loader2, X } from 'lucide-react';
import { NativeBridge } from '../../lib/native';
import { SheetHandle } from '../atoms/SheetHandle';
import { IconButton } from '../atoms/IconButton';
import { Button } from '../atoms/Button';
import { PasswordInput } from '../molecules/PasswordInput';

interface ChangePasswordModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (currentPassword: string, newPassword: string) => Promise<void>;
}

export const ChangePasswordModal: React.FC<ChangePasswordModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
}) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setError(null);
      setIsSaving(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSaving, onClose]);

  if (!isOpen) return null;

  const handleClose = () => {
    if (isSaving) return;
    void NativeBridge.hapticLightImpact();
    onClose();
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!currentPassword) {
      void NativeBridge.hapticError();
      setError('Informe sua senha atual.');
      return;
    }

    if (newPassword.length < 6) {
      void NativeBridge.hapticError();
      setError('A nova senha deve ter pelo menos 6 caracteres.');
      return;
    }

    if (newPassword !== confirmPassword) {
      void NativeBridge.hapticError();
      setError('A confirmação da nova senha não confere.');
      return;
    }

    if (currentPassword === newPassword) {
      void NativeBridge.hapticError();
      setError('A nova senha deve ser diferente da senha atual.');
      return;
    }

    setIsSaving(true);
    try {
      await onSubmit(currentPassword, newPassword);
      void NativeBridge.hapticMediumImpact();
      onClose();
    } catch (err: unknown) {
      void NativeBridge.hapticError();
      const message =
        err instanceof Error
          ? err.message
          : 'Não foi possível alterar a senha. Tente novamente.';
      setError(message);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="absolute inset-0 z-50 flex items-end md:items-center justify-center bg-black/75 backdrop-blur-xs p-0 md:p-4"
      onClick={handleClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          paddingBottom:
            'max(1.25rem, calc(var(--safe-bottom, 0px) - var(--keyboard-height, 0px)))',
        }}
        className="w-full max-w-md max-h-full overflow-y-auto native-scroll-container bg-zinc-900 border-t md:border border-zinc-800 rounded-t-3xl md:rounded-2xl p-5 space-y-4 shadow-2xl"
      >
        <SheetHandle />

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400 flex items-center justify-center shrink-0">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
                Segurança da Conta
              </span>
              <h3 className="text-base font-bold text-zinc-100">Alterar Senha</h3>
            </div>
          </div>

          <IconButton
            aria-label="Fechar modal"
            disabled={isSaving}
            onClick={handleClose}
          >
            <X className="w-5 h-5" />
          </IconButton>
        </div>

        <form onSubmit={(e) => void handleFormSubmit(e)} className="space-y-4">
          <PasswordInput
            id="settings-current-password"
            label="Senha atual"
            value={currentPassword}
            onChange={setCurrentPassword}
            autoComplete="current-password"
            disabled={isSaving}
          />

          <PasswordInput
            id="settings-new-password"
            label="Nova senha"
            value={newPassword}
            onChange={setNewPassword}
            autoComplete="new-password"
            disabled={isSaving}
            hint="Mínimo de 6 caracteres."
          />

          <PasswordInput
            id="settings-confirm-password"
            label="Confirmar nova senha"
            value={confirmPassword}
            onChange={setConfirmPassword}
            autoComplete="new-password"
            disabled={isSaving}
          />

          {error && (
            <div className="px-3.5 py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex gap-2.5 pt-1">
            <Button
              variant="secondary"
              onClick={handleClose}
              disabled={isSaving}
              className="flex-1"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={isSaving}
              className="flex-1 shadow-lg shadow-indigo-600/20"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Salvando...</span>
                </>
              ) : (
                <>
                  <KeyRound className="w-4 h-4" />
                  <span>Atualizar Senha</span>
                </>
              )}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};
