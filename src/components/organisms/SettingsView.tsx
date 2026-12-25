import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Info,
  KeyRound,
  LogOut,
  Mail,
  RefreshCw,
  ShieldAlert,
  User as UserIcon,
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { changeUserPassword, type AuthUser } from '../../lib/auth';
import { NativeBridge } from '../../lib/native';
import { checkForAppUpdate, type PwaUpdateCheckResult } from '../../lib/pwa';
import { BuildInfo } from '../atoms/BuildInfo';
import { ChangePasswordModal } from '../ui/ChangePasswordModal';
import { ConfirmModal } from '../ui/ConfirmModal';

interface SettingsViewProps {
  user: AuthUser;
  pendingCount: number;
  onUserUpdated: (user: AuthUser) => void;
  onLogout: () => Promise<void> | void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  user,
  pendingCount,
  onUserUpdated,
  onLogout,
}) => {
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isLogoutModalOpen, setIsLogoutModalOpen] = useState(false);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [updateResult, setUpdateResult] = useState<PwaUpdateCheckResult | null>(
    null
  );

  const isNative = Capacitor.isNativePlatform();
  const emailInitial = user.email.slice(0, 1).toUpperCase();

  const handleCheckUpdate = async () => {
    if (isCheckingUpdate) return;
    void NativeBridge.hapticLightImpact();
    setIsCheckingUpdate(true);
    setUpdateResult(null);
    try {
      const result = await checkForAppUpdate();
      setUpdateResult(result);
    } finally {
      setIsCheckingUpdate(false);
    }
  };

  const handleChangePassword = async (
    currentPassword: string,
    newPassword: string
  ) => {
    const updatedUser = await changeUserPassword(currentPassword, newPassword);
    onUserUpdated(updatedUser);
    setSuccessMessage('Senha alterada com sucesso.');
  };

  const handleConfirmLogout = () => {
    setIsLogoutModalOpen(false);
    void NativeBridge.hapticMediumImpact();
    void onLogout();
  };

  return (
    <div className="max-w-xl mx-auto py-2 space-y-5">
      {/* Alerta de Senha Temporária */}
      {user.mustChangePassword && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-amber-200">
              Altere sua senha temporária
            </h2>
            <p className="text-xs text-amber-300/90 leading-relaxed">
              Esta conta foi migrada com uma senha genérica inicial. Use o botão
              Alterar Senha na seção Conta para definir uma senha pessoal segura.
            </p>
          </div>
        </div>
      )}

      {/* Card da Conta */}
      <section className="rounded-2xl bg-zinc-900/60 border border-zinc-800/80 p-5 space-y-4">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
          <UserIcon className="w-3.5 h-3.5" />
          <span>Conta</span>
        </div>

        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 font-bold text-base flex items-center justify-center shrink-0">
            {emailInitial}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-zinc-100 truncate">
              <Mail className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <span className="truncate select-text">{user.email}</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              void NativeBridge.hapticLightImpact();
              setSuccessMessage(null);
              setIsPasswordModalOpen(true);
            }}
            className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-zinc-800 hover:bg-indigo-500/15 hover:text-indigo-300 hover:border-indigo-500/30 border border-zinc-700/80 text-xs font-semibold text-zinc-200 transition-colors active:scale-[0.99]"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Alterar Senha</span>
          </button>

          <button
            type="button"
            onClick={() => {
              void NativeBridge.hapticLightImpact();
              setIsLogoutModalOpen(true);
            }}
            className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-400 hover:text-red-300 border border-red-500/30 hover:border-red-500/50 text-xs font-semibold transition-colors active:scale-[0.99]"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sair da Conta</span>
          </button>
        </div>

        {successMessage && (
          <div className="px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
            <span>{successMessage}</span>
          </div>
        )}
      </section>

      {/* Card Sobre / Versão */}
      <section className="rounded-2xl bg-zinc-900/60 border border-zinc-800/80 p-5 space-y-4">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
          <Info className="w-3.5 h-3.5" />
          <span>Sobre</span>
        </div>

        <BuildInfo variant="detailed" showCommit={false} />

        {!isNative && (
          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              disabled={isCheckingUpdate}
              onClick={() => void handleCheckUpdate()}
              className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-zinc-800 hover:bg-indigo-500/15 hover:text-indigo-300 hover:border-indigo-500/30 border border-zinc-700/80 text-xs font-semibold text-zinc-200 transition-colors active:scale-[0.99] disabled:opacity-60 disabled:pointer-events-none"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isCheckingUpdate ? 'animate-spin' : ''}`}
              />
              <span>
                {isCheckingUpdate
                  ? 'Verificando atualizações...'
                  : 'Verificar atualizações'}
              </span>
            </button>

            {updateResult && (
              <div
                className={`px-3.5 py-2.5 rounded-xl text-xs flex items-start gap-2 border ${
                  updateResult.status === 'updated' ||
                  updateResult.status === 'up-to-date'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : updateResult.status === 'error'
                      ? 'bg-red-500/10 border-red-500/30 text-red-300'
                      : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                }`}
              >
                {updateResult.status === 'updated' ||
                updateResult.status === 'up-to-date' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
                ) : (
                  <AlertCircle
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      updateResult.status === 'error'
                        ? 'text-red-400'
                        : 'text-amber-400'
                    }`}
                  />
                )}
                <span>{updateResult.message}</span>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Modal de Alteração de Senha */}
      <ChangePasswordModal
        isOpen={isPasswordModalOpen}
        onClose={() => setIsPasswordModalOpen(false)}
        onSubmit={handleChangePassword}
      />

      {/* Modal de Confirmação de Logout */}
      <ConfirmModal
        isOpen={isLogoutModalOpen}
        onClose={() => setIsLogoutModalOpen(false)}
        onConfirm={handleConfirmLogout}
        icon={<LogOut className="w-5 h-5" />}
        title="Sair da Conta?"
        subtitle={user.email}
        description={
          pendingCount > 0
            ? `Atenção: existem ${pendingCount} alteração(ões) pendente(s) de sincronização neste dispositivo. Se sair agora sem sincronizar, elas ficarão aguardando apenas quando esta conta entrar novamente.`
            : 'Você precisará informar seu e-mail e senha para entrar novamente neste dispositivo.'
        }
        confirmLabel="Sair"
        confirmClass="bg-red-600 hover:bg-red-500"
      />
    </div>
  );
};
