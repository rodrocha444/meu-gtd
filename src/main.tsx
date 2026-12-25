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
