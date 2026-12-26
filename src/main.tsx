import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles/globals.css';
import { Capacitor } from '@capacitor/core';
import { initPwaUpdater } from './lib/pwa';

// Marcação de plataforma para refinamento de layout (PWA vs iOS/Android Nativo)
if (typeof document !== 'undefined') {
  const platform = Capacitor.getPlatform();
  const isNative = Capacitor.isNativePlatform();
  document.documentElement.classList.add(`platform-${platform}`);
  if (isNative) {
    document.documentElement.classList.add('is-native');
  } else {
    document.documentElement.classList.add('is-pwa');
  }
}

// Recuperação automática para falhas de carregamento de chunks dinâmicos após novo deploy
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    const key = 'meu_gtd_preload_recovery_ts';
    try {
      const last = Number(sessionStorage.getItem(key) || '0');
      if (Date.now() - last < 30000) return;
      sessionStorage.setItem(key, String(Date.now()));
    } catch {
      // ignora restrições de sessionStorage
    }
    window.location.reload();
  });
}

initPwaUpdater();

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Elemento #root não encontrado no DOM.');
}

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
