// The Android release build shrinks and renames code (R8). expo-camera's QR scanner then stops working without
// any error on screen (it logs "Failed to initialize BarcodeAnalyzer" and the camera never reports a code), and
// a keep rule that is too narrow crashes the app at launch. These rules are what a phone showed to work.
type Plugin = string | [string, Record<string, unknown>];

const config = jest.requireActual<{ expo: { icon?: string; plugins: Plugin[]; ios: { bundleIdentifier: string; buildNumber?: string; config?: { usesNonExemptEncryption?: boolean }; infoPlist: Record<string, unknown> } } }>('../../app.json');

function androidOptions(): { extraProguardRules?: string } {
  const plugin = config.expo.plugins.find((entry): entry is [string, Record<string, unknown>] => Array.isArray(entry) && entry[0] === 'expo-build-properties');
  return ((plugin?.[1] ?? {}) as { android?: { extraProguardRules?: string } }).android ?? {};
}

describe('app.json', () => {
  it('keeps ML Kit out of the release build shrinking, so the QR scanner works', () => {
    const rules = androidOptions().extraProguardRules ?? '';
    expect(rules).toContain('-keep class com.google.mlkit.** { *; }');
    expect(rules).toContain('-keep class com.google.android.gms.internal.mlkit_** { *; }');
    expect(rules).toContain('-keep class com.google.firebase.components.** { *; }');
    expect(rules).toContain('-keep class * implements com.google.firebase.components.ComponentRegistrar { *; }');
  });

  // What the App Store build needs (codemagic.yaml): the product's own identifier, an icon, a build
  // number the pipeline can replace, the export-compliance answer, and wording in the product's name.
  it('carries the iPhone identity the store build signs', () => {
    expect(config.expo.ios.bundleIdentifier).toBe('com.noumenon.chief');
    expect(config.expo.icon).toBe('./assets/icon.png');
    expect(config.expo.ios.buildNumber).toMatch(/^[0-9]+$/);
    expect(config.expo.ios.config?.usesNonExemptEncryption).toBe(false);
    expect(String(config.expo.ios.infoPlist.NSLocalNetworkUsageDescription)).toMatch(/^Chief of Noumenon connects to your own server/);
  });

  // Expo's native code is compiled against one exact React Native. A drift here cannot be seen by
  // JavaScript tests and crashes the iPhone app at launch (2026-12-02: Expo core 58.1 with React
  // Native 0.88.0, missing RCTStatusBarAppearance). `npx expo install --fix` restores the match.
  it('uses the React Native version this Expo release was built for', () => {
    const bundled = jest.requireActual<Record<string, string>>('expo/bundledNativeModules.json');
    const installed = jest.requireActual<{ version: string }>('react-native/package.json').version;
    const declared = jest.requireActual<{ dependencies: Record<string, string> }>('../../package.json').dependencies['react-native'];
    expect(installed).toBe(bundled['react-native']);
    expect(declared).toBe(bundled['react-native']);
  });
});
