// The phone's language, for the two things the app has in Hebrew: the demo's words and its sample content.
// Everything else in the phone app is in English. No library: the platform already knows.

import { I18nManager, Platform, Settings } from 'react-native';

import type { DemoLanguage } from './demo-content';

/** `he` for a Hebrew locale tag (`he`, `he-IL`, or the older `iw`), else `en`. */
export function languageOf(tag: unknown): DemoLanguage {
  return typeof tag === 'string' && /^(he|iw)([-_]|$)/i.test(tag.trim()) ? 'he' : 'en';
}

function localeTag(): unknown {
  try {
    if (Platform.OS === 'ios') {
      // The person's own list of languages, first choice first, whatever languages the app itself declares.
      const preferred: unknown = Settings.get('AppleLanguages');
      if (Array.isArray(preferred) && typeof preferred[0] === 'string') return preferred[0];
    } else if (Platform.OS === 'android') {
      const tag = (I18nManager.getConstants() as { localeIdentifier?: string | null }).localeIdentifier;
      if (tag) return tag;
    }
  } catch {
    // fall through to what the JavaScript engine reports
  }
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale;
  } catch {
    return null;
  }
}

export function deviceLanguage(): DemoLanguage {
  return languageOf(localeTag());
}
