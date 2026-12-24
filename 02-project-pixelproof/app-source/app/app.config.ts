import type { ConfigContext, ExpoConfig } from 'expo/config';

// Profiles (eas.json) set APP_VARIANT, EXPO_PUBLIC_API_BASE_URL, EXPO_PUBLIC_EMAIL_DOMAIN
// and PXP_VM_HOST.
const variant = (process.env.APP_VARIANT ?? 'development') as 'development' | 'preview' | 'production';
const isDev = variant === 'development';
const vmHost = process.env.PXP_VM_HOST ?? '192.168.43.10';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: isDev ? 'PixelProof (dev)' : 'PixelProof',
  slug: 'pixelproof',
  scheme: 'pixelproof',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  platforms: ['android'],
  android: {
    package: 'org.pixelproof.app',
    allowBackup: false,
    adaptiveIcon: {
      backgroundColor: '#E6F4FE',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
    // Only what the flows need; no location, no internet-wide extras.
    permissions: ['android.permission.USE_BIOMETRIC'],
    blockedPermissions: [
      'android.permission.ACCESS_FINE_LOCATION',
      'android.permission.ACCESS_COARSE_LOCATION',
      'android.permission.ACCESS_MEDIA_LOCATION',
      'android.permission.RECORD_AUDIO',
      'android.permission.READ_MEDIA_AUDIO',
      'android.permission.READ_MEDIA_VIDEO',
      // Overlay permission is only for the dev client's debug menu.
      ...(isDev ? [] : ['android.permission.SYSTEM_ALERT_WINDOW']),
      'android.permission.VIBRATE',
    ],
  },
  extra: {
    appVariant: variant,
    apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL ?? `https://${vmHost}`,
  },
  plugins: [
    'expo-router',
    [
      'expo-secure-store',
      { configureAndroidBackup: true, faceIDPermission: 'Unlock your PixelProof signing key.' },
    ],
    ['expo-local-authentication', { faceIDPermission: 'Unlock your PixelProof signing key.' }],
    [
      'expo-media-library',
      { photosPermission: 'Save protected photos to your gallery.', savePhotosPermission: 'Save protected photos to your gallery.', isAccessMediaLocationEnabled: false, granularPermissions: ['photo'] },
    ],
    ['expo-image-picker', { photosPermission: 'Choose a photo to protect.', cameraPermission: false, microphonePermission: false }],
    'expo-sharing',
    'expo-sqlite',
    'expo-asset',
    'expo-status-bar',
    [
      'expo-build-properties',
      {
        android: {
          enableMinifyInReleaseBuilds: true,
          enableShrinkResourcesInReleaseBuilds: true,
          // Release builds never talk plain HTTP; the dev client needs it for Metro.
          usesCleartextTraffic: isDev,
        },
      },
    ],
    [
      './plugins/withNetworkSecurity.js',
      { vmHost, caFile: './certs/pixelproof_ca.crt', allowCleartext: isDev },
    ],
  ],
  experiments: { typedRoutes: false },
});
