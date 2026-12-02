// The words of the demo itself (the label, the way in and out, and what is not part of it), in English and Hebrew.
// The rest of the phone app is in English only; a phone set to any other language sees these in English.

import type { DemoLanguage } from './demo-content';

const en = {
  'demo.try': 'Try the demo',
  'demo.tryHelp': 'See how it works with sample content. Nothing is sent anywhere.',
  'demo.bar': 'Demo: sample content. Nothing is sent or saved.',
  'demo.exit': 'Exit demo',
  'demo.exitHint': 'Leaves the demo and returns to the pairing screen.',
  'demo.settingsTitle': 'This is the demo',
  'demo.settingsBody':
    'The conversations and bots you see are sample content that lives only inside this app. Nothing you type is sent to a bot or to any server, and nothing is saved. There is no server address, device or sign-in to show, because the demo is not connected to anything.',
  'demo.settingsNext': 'To talk to your real bots, pair the app with your own Chief server.',
  'demo.pair': 'Pair with your server',
  'demo.bots': 'Sample bots, read-only',
  'demo.notAvailable': 'This is not available in the demo. Pair the app with your own Chief server to use it.',
  'demo.attach': 'Attachments, photos and the camera are not available in the demo. Pair the app with your own Chief server to send files.',
  'demo.notifications': 'There are no notifications in the demo. On a paired phone this screen lists what your bots did while you were away.',
  'demo.readOnly': 'Bots are read-only in the demo. Nothing you change here is saved. Pair the app with your own Chief server to create and edit bots.',
} as const;

export type DemoMessageKey = keyof typeof en;

const he: Record<DemoMessageKey, string> = {
  'demo.try': 'נסו את ההדגמה',
  'demo.tryHelp': 'ראו איך זה עובד עם תוכן לדוגמה. שום דבר לא נשלח לשום מקום.',
  'demo.bar': 'הדגמה: תוכן לדוגמה. שום דבר לא נשלח ולא נשמר.',
  'demo.exit': 'יציאה מההדגמה',
  'demo.exitHint': 'יוצא מההדגמה וחוזר למסך החיבור.',
  'demo.settingsTitle': 'זו ההדגמה',
  'demo.settingsBody':
    'השיחות והבוטים שמוצגים כאן הם תוכן לדוגמה שקיים רק בתוך האפליקציה. שום דבר שתכתבו לא נשלח לבוט או לשרת כלשהו, ושום דבר לא נשמר. אין כאן כתובת שרת, מכשיר או התחברות, כי ההדגמה לא מחוברת לשום דבר.',
  'demo.settingsNext': 'כדי לדבר עם הבוטים האמיתיים שלכם, חברו את האפליקציה לשרת Chief שלכם.',
  'demo.pair': 'חיבור לשרת שלכם',
  'demo.bots': 'בוטים לדוגמה, לקריאה בלבד',
  'demo.notAvailable': 'זה לא זמין בהדגמה. חברו את האפליקציה לשרת Chief שלכם כדי להשתמש בזה.',
  'demo.attach': 'קבצים מצורפים, תמונות והמצלמה לא זמינים בהדגמה. חברו את האפליקציה לשרת Chief שלכם כדי לשלוח קבצים.',
  'demo.notifications': 'אין התראות בהדגמה. בטלפון מחובר המסך הזה מציג מה הבוטים שלכם עשו בזמן שלא הייתם.',
  'demo.readOnly': 'הבוטים בהדגמה הם לקריאה בלבד. שום שינוי שתעשו כאן לא נשמר. חברו את האפליקציה לשרת Chief שלכם כדי ליצור ולערוך בוטים.',
};

export const demoMessages: Record<DemoLanguage, Record<DemoMessageKey, string>> = { en, he };

export function demoText(key: DemoMessageKey, language: DemoLanguage = 'en'): string {
  return demoMessages[language][key] ?? en[key];
}
