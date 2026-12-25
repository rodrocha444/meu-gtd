import React, { useCallback, useEffect, useState } from 'react';
import { TaskManagerApp } from './components/TaskManagerApp';
import { AuthScreen } from './components/organisms/AuthScreen';
import {
  clearStoredAuth,
  fetchCurrentUser,
  getStoredAuthUser,
  logoutSession,
  persistAuthUser,
  type AuthUser,
} from './lib/auth';
import { AUTH_EXPIRED_EVENT } from './lib/api';
import { setActiveSyncUserId } from './db/syncQueue';

export function App(): React.ReactElement {
  const [user, setUser] = useState<AuthUser | null>(() => {
    const stored = getStoredAuthUser();
    setActiveSyncUserId(stored?.id ?? null);
    return stored;
  });
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  // Valida a sessão em background quando online (sem bloquear o arranque Local-First)
  useEffect(() => {
    if (!user) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    let cancelled = false;
    void fetchCurrentUser()
      .then((freshUser) => {
        if (!cancelled) {
          setUser(freshUser);
        }
      })
      .catch(() => {
        // Erros 401 já disparam AUTH_EXPIRED_EVENT; erros de rede mantêm modo offline-first
      });

    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  // Escuta expiração/revogação de sessão disparada pelo cliente de API
  useEffect(() => {
    const handleExpired = () => {
      clearStoredAuth();
      setActiveSyncUserId(null);
      setUser(null);
      setSessionNotice('Sua sessão expirou. Faça login novamente para continuar.');
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, handleExpired);
    return () => {
      window.removeEventListener(AUTH_EXPIRED_EVENT, handleExpired);
    };
  }, []);

  const handleAuthenticated = useCallback((authenticatedUser: AuthUser) => {
    setActiveSyncUserId(authenticatedUser.id);
    setSessionNotice(null);
    setUser(authenticatedUser);
  }, []);

  const handleUserUpdated = useCallback((updatedUser: AuthUser) => {
    persistAuthUser(updatedUser);
    setUser(updatedUser);
  }, []);

  const handleLogout = useCallback(async () => {
    await logoutSession();
    setActiveSyncUserId(null);
    setSessionNotice(null);
    setUser(null);
  }, []);

  if (!user) {
    return (
      <AuthScreen
        onAuthenticated={handleAuthenticated}
        notice={sessionNotice}
      />
    );
  }

  return (
    <TaskManagerApp
      key={user.id}
      user={user}
      onUserUpdated={handleUserUpdated}
      onLogout={handleLogout}
    />
  );
}

export default App;
