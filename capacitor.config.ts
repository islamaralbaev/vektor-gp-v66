import type { CapacitorConfig } from '@capacitor/cli';

/** Vektor GP on Android and iOS: the web build (dist) runs in the app's WebView, fully offline. */
const config: CapacitorConfig = {
  appId: 'uz.vektorgp.game',
  appName: 'Vektor GP',
  webDir: 'dist',
  android: {
    // multiplayer talks to a LAN / hosted server over ws:// (see README-ANDROID.md)
    allowMixedContent: true,
    // touch controls: no long-press menus or overscroll glow inside the game
    backgroundColor: '#0b0d12',
  },
  ios: {
    backgroundColor: '#0b0d12',
    contentInset: 'never', // CSS env(safe-area-inset-*) positions the HUD once.
    scrollEnabled: false, // Internal menu panels keep their own scrolling.
    allowsLinkPreview: false,
    preferredContentMode: 'mobile',
    zoomEnabled: false,
  },
  server: {
    androidScheme: 'https',
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 3000,
      launchAutoHide: false,
      backgroundColor: '#0b0d12',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
    },
  },
};

export default config;
