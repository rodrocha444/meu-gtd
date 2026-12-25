import React, { useState } from 'react';
import { AlertCircle, ArrowRight, Loader2, Mail } from 'lucide-react';
import {
  loginWithEmailPassword,
  registerWithEmailPassword,
  type AuthUser,
} from '../../lib/auth';
import { NativeBridge } from '../../lib/native';
import { PasswordInput } from '../molecules/PasswordInput';
import { BuildInfo } from '../atoms/BuildInfo';

type AuthMode = 'login' | 'register';

interface AuthScreenProps {
  onAuthenticated: (user: AuthUser) => void;
  notice?: string | null;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onAuthenticated,
  notice,
}) => {
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleModeChange = (nextMode: AuthMode) => {
    if (nextMode === mode) return;
    void NativeBridge.hapticLightImpact();
    setMode(nextMode);
    setError(null);
    setConfirmPassword('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      void NativeBridge.hapticError();
      setError('Informe um endereço de e-mail válido.');
      return;
    }

    if (password.length < 6) {
      void NativeBridge.hapticError();
      setError('A senha deve ter pelo menos 6 caracteres.');
      return;
    }

    if (mode === 'register' && password !== confirmPassword) {
      void NativeBridge.hapticError();
      setError('As senhas informadas não conferem.');
      return;
    }

    setIsSubmitting(true);
    try {
      const user =
        mode === 'login'
          ? await loginWithEmailPassword(trimmedEmail, password)
          : await registerWithEmailPassword(trimmedEmail, password);

      void NativeBridge.hapticMediumImpact();
      onAuthenticated(user);
    } catch (err: unknown) {
      void NativeBridge.hapticError();
      const message =
        err instanceof Error
          ? err.message
          : 'Não foi possível concluir a autenticação. Tente novamente.';
      setError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      onContextMenu={(e) => e.preventDefault()}
      className="h-full w-full bg-zinc-950 text-zinc-100 flex flex-col pt-safe pb-safe overflow-y-auto native-scroll-container"
    >
      <div className="flex-1 flex flex-col items-center justify-center px-5 py-10">
        <div className="w-full max-w-sm space-y-6">
          {/* Logo & Cabeçalho */}
          <div className="flex flex-col items-center text-center space-y-2.5">
            <div className="w-14 h-14 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center shadow-lg shadow-indigo-500/10">
              <img
                src={`${import.meta.env.BASE_URL}icon.svg`}
                alt="Meu GTD"
                className="w-9 h-9 rounded-lg"
              />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-zinc-100">
                Meu GTD
              </h1>
              <p className="text-xs text-zinc-400 mt-1">
                {mode === 'login'
                  ? 'Entre com seu e-mail e senha para sincronizar suas tarefas'
                  : 'Crie sua conta para organizar tarefas e anotações na nuvem'}
              </p>
            </div>
          </div>

          {/* Aviso de sessão expirada */}
          {notice && (
            <div className="px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-300 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
              <span>{notice}</span>
            </div>
          )}

          {/* Card Principal */}
          <div className="bg-zinc-900/60 border border-zinc-800/80 rounded-2xl p-5 shadow-2xl space-y-5">
            {/* Switcher Entrar / Criar Conta */}
            <div className="grid grid-cols-2 p-1 bg-zinc-950 rounded-xl border border-zinc-800 text-xs font-semibold">
              <button
                type="button"
                onClick={() => handleModeChange('login')}
                className={`py-2 rounded-lg transition-all ${
                  mode === 'login'
                    ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Entrar
              </button>
              <button
                type="button"
                onClick={() => handleModeChange('register')}
                className={`py-2 rounded-lg transition-all ${
                  mode === 'register'
                    ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Criar Conta
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              {/* E-mail */}
              <div className="space-y-1.5">
                <label
                  htmlFor="auth-email"
                  className="block text-xs font-medium text-zinc-300"
                >
                  E-mail
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="auth-email"
                    type="email"
                    inputMode="email"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    autoComplete="email"
                    required
                    disabled={isSubmitting}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="voce@exemplo.com"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/40 disabled:opacity-50 transition-colors select-text"
                  />
                </div>
              </div>

              {/* Senha */}
              <PasswordInput
                id="auth-password"
                label="Senha"
                value={password}
                onChange={setPassword}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                disabled={isSubmitting}
                hint={
                  mode === 'register'
                    ? 'Mínimo de 6 caracteres.'
                    : undefined
                }
              />

              {/* Confirmar Senha (Cadastro) */}
              {mode === 'register' && (
                <PasswordInput
                  id="auth-confirm-password"
                  label="Confirmar senha"
                  value={confirmPassword}
                  onChange={setConfirmPassword}
                  autoComplete="new-password"
                  disabled={isSubmitting}
                />
              )}

              {/* Erro */}
              {error && (
                <div className="px-3.5 py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
                  <span>{error}</span>
                </div>
              )}

              {/* Botão Submit */}
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 active:scale-[0.99] disabled:opacity-60 disabled:pointer-events-none text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all shadow-lg shadow-indigo-600/20"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>
                      {mode === 'login' ? 'Entrando...' : 'Criando conta...'}
                    </span>
                  </>
                ) : (
                  <>
                    <span>{mode === 'login' ? 'Entrar' : 'Criar Conta'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          </div>

          <BuildInfo className="text-center" />
        </div>
      </div>
    </div>
  );
};
