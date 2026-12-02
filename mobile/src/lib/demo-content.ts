// The sample content of the demo (docs/MOBILE.md, "Demo mode"): two sample bots and three sample conversations,
// in English and Hebrew. This is the whole data set; nothing here comes from a server and nothing is sent to one.
// Plain TypeScript with no React Native imports.
//
// Rules for this file, checked by `demo-content.test.ts`: both languages have every string; no real names,
// addresses, numbers to call, links or anything that looks like a key; times are minutes before "now", so the
// content never looks stale.

export type DemoLanguage = 'en' | 'he';

export type DemoBotKey = 'chief' | 'inbox';

export type DemoBot = { name: string; title: string; description: string; instructions: string };

/** One thing a turn shows. A turn starts with what the person wrote; one that ends on an approval is still waiting. */
export type DemoStep =
  | { type: 'user'; text: string }
  | { type: 'tool'; summary: string }
  | { type: 'assistant'; text: string }
  | { type: 'approval'; summary: string; input: Record<string, string> };

export type DemoConversation = { title: string; bot: DemoBotKey; minutesAgo: number; turns: DemoStep[][] };

export type DemoContent = {
  /** The one answer to anything typed in the demo. */
  reply: string;
  /** What the sample bot says after its request was allowed or denied. */
  allowed: string;
  denied: string;
  /** The name of the engine the sample bots are listed with. */
  engine: string;
  bots: Record<DemoBotKey, DemoBot>;
  /** Newest first. The first one holds the request that waits for an answer. */
  conversations: DemoConversation[];
};

/** The tool the sample request asks to use. */
export const DEMO_TOOL = 'send_reply';

// Shown in both languages, so the English demo also shows right-to-left text.
const HEBREW_REQUEST = 'תענה לו בבקשה שיום חמישי מתאים לי.';
const HEBREW_ANSWER = 'ניסחתי תשובה קצרה. היא לא תישלח עד שתאשר אותה.';

const en: DemoContent = {
  reply: 'This is the demo, so nothing was sent to a bot. Pair the app with your own Chief server to talk to your real bots.',
  allowed: 'Allowed. On your own server, Inbox would send the reply now. This is the demo, so nothing was sent.',
  denied: 'Denied. Inbox will not send the reply.',
  engine: 'Sample engine',
  bots: {
    chief: {
      name: 'Chief',
      title: 'Leads the team',
      description: 'Takes your requests and hands them to the right bot.',
      instructions: 'Lead the team. Hand each request to the bot that fits it best.',
    },
    inbox: {
      name: 'Inbox',
      title: 'Drafts replies',
      description: 'Reads new mail and drafts replies for you to approve.',
      instructions: 'Read new mail and draft short replies. Always ask before sending.',
    },
  },
  conversations: [
    {
      title: 'Reply about Thursday',
      bot: 'inbox',
      minutesAgo: 2,
      turns: [
        [
          { type: 'user', text: 'Is there anything new in my mail?' },
          { type: 'tool', summary: 'Read 3 new messages' },
          { type: 'assistant', text: 'Three new messages. One needs an answer: a neighbour asks whether Thursday at 10:00 still works. The other two are newsletters.' },
        ],
        [
          { type: 'user', text: HEBREW_REQUEST },
          { type: 'assistant', text: HEBREW_ANSWER },
          {
            type: 'approval',
            summary: 'Inbox wants to send a reply',
            input: { to: 'Your neighbour (sample contact)', subject: 'Thursday', message: 'Thursday at 10:00 works for me. See you then.' },
          },
        ],
      ],
    },
    {
      title: 'Plan for the week',
      bot: 'chief',
      minutesAgo: 180,
      turns: [
        [
          { type: 'user', text: 'What should I look at this week?' },
          { type: 'assistant', text: 'A sample plan:\n\n- Answer the neighbour about Thursday\n- Read the reply Inbox drafted\n- Decide which requests can wait' },
        ],
      ],
    },
    {
      title: 'Who is on the team',
      bot: 'chief',
      minutesAgo: 2880,
      turns: [
        [
          { type: 'user', text: 'Who is on the team?' },
          { type: 'assistant', text: 'Two sample bots. **Chief** leads: it takes your requests and hands them to the right bot. **Inbox** reads new mail and drafts replies, and asks before it sends anything.' },
        ],
      ],
    },
  ],
};

const he: DemoContent = {
  reply: 'זו הדגמה, ולכן שום דבר לא נשלח לבוט. חברו את האפליקציה לשרת Chief שלכם כדי לדבר עם הבוטים האמיתיים שלכם.',
  allowed: 'אושר. בשרת שלך Inbox היה שולח עכשיו את התשובה. זו הדגמה, ולכן שום דבר לא נשלח.',
  denied: 'נדחה. Inbox לא ישלח את התשובה.',
  engine: 'מנוע לדוגמה',
  bots: {
    chief: {
      name: 'Chief',
      title: 'מוביל את הצוות',
      description: 'מקבל את הבקשות שלך ומעביר אותן לבוט המתאים.',
      instructions: 'הובל את הצוות. העבר כל בקשה לבוט שמתאים לה ביותר.',
    },
    inbox: {
      name: 'Inbox',
      title: 'מנסח תשובות',
      description: 'קורא דואר חדש ומנסח תשובות לאישורך.',
      instructions: 'קרא דואר חדש ונסח תשובות קצרות. בקש תמיד אישור לפני שליחה.',
    },
  },
  conversations: [
    {
      title: 'תשובה לגבי יום חמישי',
      bot: 'inbox',
      minutesAgo: 2,
      turns: [
        [
          { type: 'user', text: 'יש משהו חדש בדואר שלי?' },
          { type: 'tool', summary: 'נקראו 3 הודעות חדשות' },
          { type: 'assistant', text: 'שלוש הודעות חדשות. אחת מחכה לתשובה: שכן שואל אם יום חמישי בשעה 10:00 עדיין מתאים. שתי האחרות הן ידיעונים.' },
        ],
        [
          { type: 'user', text: HEBREW_REQUEST },
          { type: 'assistant', text: HEBREW_ANSWER },
          {
            type: 'approval',
            summary: 'Inbox רוצה לשלוח תשובה',
            input: { to: 'השכן שלך (איש קשר לדוגמה)', subject: 'יום חמישי', message: 'יום חמישי בשעה 10:00 מתאים לי. נתראה.' },
          },
        ],
      ],
    },
    {
      title: 'תוכנית לשבוע',
      bot: 'chief',
      minutesAgo: 180,
      turns: [
        [
          { type: 'user', text: 'במה כדאי לי לטפל השבוע?' },
          { type: 'assistant', text: 'תוכנית לדוגמה:\n\n- לענות לשכן לגבי יום חמישי\n- לקרוא את התשובה ש-Inbox ניסח\n- להחליט אילו בקשות יכולות לחכות' },
        ],
      ],
    },
    {
      title: 'מי בצוות',
      bot: 'chief',
      minutesAgo: 2880,
      turns: [
        [
          { type: 'user', text: 'מי בצוות?' },
          { type: 'assistant', text: 'שני בוטים לדוגמה. **Chief** מוביל: הוא מקבל את הבקשות שלך ומעביר אותן לבוט המתאים. **Inbox** קורא דואר חדש ומנסח תשובות, ומבקש אישור לפני שהוא שולח משהו.' },
        ],
      ],
    },
  ],
};

export const DEMO_CONTENT: Record<DemoLanguage, DemoContent> = { en, he };
