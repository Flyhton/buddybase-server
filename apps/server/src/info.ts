import { and, eq } from 'drizzle-orm';
import type { InfoChange, InfoContent, InfoFaqItem } from '@kidsplace/shared';
import { db } from './db/client.js';
import { familyTodos } from './db/schema.js';
import { id, now } from './crypto.js';
import type { AccountRow } from './auth.js';

export const INFO_ROOM_ID = 'sys_info';

type Language = 'de' | 'en';

interface TodoDefinition {
  id: string;
  audience: 'parent' | 'child';
  label: string;
}

interface LocalizedInfo {
  faq: InfoFaqItem[];
  changes: InfoChange[];
  todos: { parent: TodoDefinition[]; child: TodoDefinition[] };
}

const DE: LocalizedInfo = {
  faq: [
    {
      id: 'faq-friend-approval',
      question: 'Wie erfahre ich, wenn mein Kind einen neuen Freund freigeben möchte?',
      answer: 'Im Eltern-Dashboard unter „Freundschafts-Freigaben“. Sobald das Kind zugestimmt hat, wartet die Anfrage auf deine Freigabe – zusätzlich bekommst du eine E-Mail.',
    },
    {
      id: 'faq-strangers',
      question: 'Kann mein Kind von fremden Personen angeschrieben werden?',
      answer: 'Nein. Freundschaften entstehen nur über einen Benutzernamen und brauchen die Zustimmung des Kindes sowie die Freigabe der Eltern. Mit der Regel „Nur bekannte Freunde“ blockierst du Anfragen von Fremden komplett.',
    },
    {
      id: 'faq-time-limit',
      question: 'Was passiert, wenn die Spielzeit aufgebraucht ist?',
      answer: 'Der Client wechselt in den Ruhemodus und laufende Voice-Verbindungen werden getrennt. Über das Dashboard kannst du Zeit freigeben; Kinder können sich mit Lernaufgaben (Mathe, Deutsch, Englisch) Bonuszeit verdienen.',
    },
    {
      id: 'faq-pairing',
      question: 'Wie koppele ich einen neuen PC oder ein neues Gerät?',
      answer: 'Im Dashboard beim Kinderprofil auf „Gerät koppeln“ gehen. Der 6-stellige Code ist 15 Minuten gültig und wird automatisch erneuert. Das Kind gibt ihn im Client unter „Mit Eltern-Code verbinden“ ein.',
    },
    {
      id: 'faq-privacy',
      question: 'Kann ich Chatnachrichten meines Kindes mitlesen?',
      answer: 'Nein. Chats sind privat und werden nicht im Dashboard angezeigt. Das Audit-Log zeigt nur sicherheitsrelevante Aktionen (Freigaben, Regeländerungen, Geräte).',
    },
    {
      id: 'faq-delete',
      question: 'Wie lösche ich unser Familienkonto?',
      answer: 'Im Dashboard unter „Privatsphäre & Vertrauen“ → „Konto löschen“. Damit werden Kinderprofile, Regeln, Freundschaften, Nachrichten und Geräte dauerhaft entfernt (DSGVO).',
    },
  ],
  changes: [
    {
      version: '0.1.31',
      date: '02.12.2026',
      items: [
        'Chat zeigt jetzt die Namen der Kinder statt anonymer Codes.',
        'Drei neue illustrierte Avatare (Fuchs, Roboter, Kätzchen) und 12 neue Emoji-Avatare.',
        'Kopplungscode ist direkt im Eltern-Dashboard sichtbar und erneuert sich automatisch.',
        'Räume sind jetzt strikt pro Familie – keine fremden Räume mehr.',
      ],
    },
    {
      version: '0.1.30',
      date: '02.12.2026',
      items: [
        'Erststart-Onboarding: Familie, Kind und Regeln direkt im Client einrichten.',
        'Kinder dürfen Updates selbst installieren.',
        'Mikrofon- und Lautsprecher-Lautstärke in den Einstellungen.',
        'Familien-Anrufe und Anruf-Benachrichtigung mit Klingelton.',
      ],
    },
    {
      version: '0.1.29',
      date: '02.12.2026',
      items: [
        'Freundschafts-Freigabe repariert (Chatraum wird korrekt angelegt).',
        'Geschwister erscheinen unter „Familie“ in der Freundesliste.',
        'Lernbonus-Eingabe repariert, Chat-Bubbles wie bei iMessage.',
      ],
    },
  ],
  todos: {
    parent: [
      { id: 'parent-verify-email', audience: 'parent', label: 'E-Mail-Adresse des Elternkontos bestätigen' },
      { id: 'parent-set-window', audience: 'parent', label: 'Erlaubte Zeitfenster und Tageslimit festlegen' },
      { id: 'parent-pair-device', audience: 'parent', label: 'Kinder-PC mit einem Kopplungscode verbinden' },
      { id: 'parent-check-rules', audience: 'parent', label: 'Sicherheitsregeln prüfen (Fremde, PTT, Chat-Filter)' },
    ],
    child: [
      { id: 'child-avatar', audience: 'child', label: 'Lieblings-Avatar auswählen' },
      { id: 'child-ptt', audience: 'child', label: 'Push-to-Talk-Taste testen' },
      { id: 'child-audio', audience: 'child', label: 'Mikrofon und Lautsprecher einstellen' },
      { id: 'child-friend', audience: 'child', label: 'Ersten Freund oder Geschwister hinzufügen' },
    ],
  },
};

const EN: LocalizedInfo = {
  faq: [
    {
      id: 'faq-friend-approval',
      question: 'How do I know when my child wants to approve a new friend?',
      answer: 'In the parent dashboard under “Friendship approvals”. Once your child agrees, the request waits for your approval – you also get an email.',
    },
    {
      id: 'faq-strangers',
      question: 'Can strangers message my child?',
      answer: 'No. Friendships are only created via a username and require the child’s consent and parent approval. The “Known friends only” rule blocks requests from strangers entirely.',
    },
    {
      id: 'faq-time-limit',
      question: 'What happens when screen time runs out?',
      answer: 'The client switches to rest mode and active voice calls are disconnected. You can grant time in the dashboard; children can earn bonus time with learning tasks (maths, German, English).',
    },
    {
      id: 'faq-pairing',
      question: 'How do I pair a new PC or device?',
      answer: 'In the dashboard open the child profile and choose “Pair device”. The 6-digit code is valid for 15 minutes and renews automatically. The child enters it in the client under “Connect with parent code”.',
    },
    {
      id: 'faq-privacy',
      question: 'Can I read my child’s chat messages?',
      answer: 'No. Chats are private and are not shown in the dashboard. The audit log only shows security-relevant actions (approvals, rule changes, devices).',
    },
    {
      id: 'faq-delete',
      question: 'How do I delete our family account?',
      answer: 'In the dashboard under “Privacy & trust” → “Delete account”. This permanently removes child profiles, rules, friendships, messages and devices (GDPR).',
    },
  ],
  changes: [
    {
      version: '0.1.31',
      date: '2026-12-02',
      items: [
        'Chat now shows children’s names instead of anonymous codes.',
        'Three new illustrated avatars (fox, robot, kitten) and 12 new emoji avatars.',
        'Pairing code is visible in the parent dashboard and renews automatically.',
        'Rooms are strictly per family – no more rooms from other families.',
      ],
    },
    {
      version: '0.1.30',
      date: '2026-12-02',
      items: [
        'First-run onboarding: set up family, child and rules directly in the client.',
        'Children can install updates themselves.',
        'Microphone and speaker volume in the settings.',
        'Family calls and incoming-call notification with ringtone.',
      ],
    },
    {
      version: '0.1.29',
      date: '2026-12-02',
      items: [
        'Friend approval fixed (chat room is created correctly).',
        'Siblings appear under “Family” in the friend list.',
        'Learning bonus input fixed, chat bubbles like iMessage.',
      ],
    },
  ],
  todos: {
    parent: [
      { id: 'parent-verify-email', audience: 'parent', label: 'Verify the parent account email address' },
      { id: 'parent-set-window', audience: 'parent', label: 'Set allowed time windows and daily limit' },
      { id: 'parent-pair-device', audience: 'parent', label: 'Pair the child’s PC with a pairing code' },
      { id: 'parent-check-rules', audience: 'parent', label: 'Review safety rules (strangers, PTT, chat filter)' },
    ],
    child: [
      { id: 'child-avatar', audience: 'child', label: 'Pick a favourite avatar' },
      { id: 'child-ptt', audience: 'child', label: 'Test the push-to-talk key' },
      { id: 'child-audio', audience: 'child', label: 'Adjust microphone and speakers' },
      { id: 'child-friend', audience: 'child', label: 'Add your first friend or sibling' },
    ],
  },
};

function familyIdOf(account: AccountRow): string | null {
  return account.accountType === 'adult' ? account.id : account.parentAccountId ?? null;
}

function localized(language?: string): LocalizedInfo {
  return (language === 'en' ? EN : DE);
}

export async function getInfo(account: AccountRow, language?: string): Promise<InfoContent> {
  const lang: Language = language === 'en' ? 'en' : 'de';
  const content = localized(lang);
  const familyId = familyIdOf(account);
  const doneRows = familyId
    ? await db.select().from(familyTodos).where(eq(familyTodos.familyId, familyId))
    : [];
  const done = new Set(doneRows.map((row) => row.todoKey));
  const withState = (todo: TodoDefinition) => ({ id: todo.id, label: todo.label, done: done.has(todo.id) });
  return {
    language: lang,
    faq: content.faq,
    changes: content.changes,
    todos: {
      parent: content.todos.parent.map(withState),
      child: content.todos.child.map(withState),
    },
  };
}

export async function toggleInfoTodo(account: AccountRow, todoId: string, language?: string): Promise<InfoContent> {
  const familyId = familyIdOf(account);
  if (!familyId) throw new Error('NO_PARENT');
  const all = [...localized('de').todos.parent, ...localized('de').todos.child];
  const todo = all.find((entry) => entry.id === todoId);
  if (!todo) throw new Error('BAD_REQUEST');
  if (todo.audience === 'parent' && account.accountType !== 'adult') throw new Error('NOT_ALLOWED');

  const existing = await db.select().from(familyTodos)
    .where(and(eq(familyTodos.familyId, familyId), eq(familyTodos.todoKey, todoId)));
  if (existing.length) {
    await db.delete(familyTodos).where(and(eq(familyTodos.familyId, familyId), eq(familyTodos.todoKey, todoId)));
  } else {
    await db.insert(familyTodos).values({
      id: id('ftd'),
      familyId,
      todoKey: todoId,
      doneAt: now(),
      doneBy: account.id,
    });
  }
  return getInfo(account, language);
}
