import type { CapacitorConfig } from '@capacitor/cli';
import { KeyboardResize, KeyboardStyle } from '@capacitor/keyboard';
import os from 'os';

function getLocalIp(): string {
  const ifaces = os.networkInterfaces();
  for (const name of ['en0', 'en1', ...Object.keys(ifaces)]) {
    for (const iface of ifaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return 'localhost';
}

const capServerUrl = process.env.CAP_SERVER_URL?.trim();
const isLiveReload = Boolean(capServerUrl) || process.env.CAP_DEV === 'true';
const devUrl = capServerUrl || (isLiveReload ? `http://${getLocalIp()}:5173` : undefined);

const config: CapacitorConfig = {
  appId: 'com.meugtd.tasks',
  appName: 'Meu GTD',
  webDir: 'dist',
  backgroundColor: '#09090b', // Evita flash branco ao iniciar no iOS/Android
  server: devUrl
    ? {
        url: devUrl,
        cleartext: devUrl.startsWith('http://'),
      }
    : {
        androidScheme: 'https',
        iosScheme: 'capacitor',
      },
  ios: {
    contentInset: 'never', // Controle 100% via CSS env(safe-area-inset-*)
    allowsLinkPreview: false, // Bloqueia preview de links longo no WKWebView
    scrollEnabled: false, // Desativa bounce na janela raiz do WKWebView
    backgroundColor: '#09090b',
    preferredContentMode: 'mobile',
  },
  android: {
    backgroundColor: '#09090b',
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    Keyboard: {
      resize: KeyboardResize.Body,
      style: KeyboardStyle.Dark,
      resizeOnFullScreen: true,
    },
    StatusBar: {
      overlaysWebView: false,
      style: 'DARK',
      backgroundColor: '#09090b',
    },
  },
};

export default config;
