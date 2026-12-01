import type { BonusSubject, BonusTaskQuestion, BonusTaskView } from '@kidsplace/shared';
import { and, eq } from 'drizzle-orm';
import { cache } from './cache.js';
import { db } from './db/client.js';
import { timeBonuses } from './db/schema.js';
import { getRules, localDayKey } from './usage.js';
import { now } from './crypto.js';

const TASK_TTL_SECONDS = 900;
export const TASK_REWARD_MINUTES = 5;
const TASK_DAILY_CAP_MINUTES = 30;

interface StoredTask {
  accountId: string;
  subject: BonusSubject;
  answers: string[];
}

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

const DEUTSCH_TASKS: Record<string, Array<{ q: string; a: string }>> = {
  '1-2': [
    { q: 'Schreibe richtig: „Ich mag _____ (diese/diesen) Apfel.“', a: 'diesen' },
    { q: 'Welcher Buchstabe fehlt: „To__ter“?', a: 'c' },
    { q: 'Groß oder klein: „eine schoene Blume“ — wie schreibt man es richtig?', a: 'schöne' },
    { q: 'Gegenteil von „kalt“?', a: 'warm' },
    { q: 'Welches Wort passt: „Der Hund _____ (bellt/bellt laut schreiend)“', a: 'bellt' },
  ],
  '3-4': [
    { q: 'Setze den Kommapunkt richtig: „Wir gehen schwimmen wenn die Sonne scheint“', a: 'schwimmen,' },
    { q: 'Vergangenheit von „laufen“?', a: 'lief' },
    { q: 'Gegenteil von „lautes Lachen“: ein ______ Lachen', a: 'leises' },
    { q: 'Welches Wort ist ein Nomen: „schnell / Geschwindigkeit / schnell laufen“?', a: 'geschwindigkeit' },
    { q: 'Richtig geschrieben: „Delphin“ oder „Delfin“?', a: 'delfin' },
  ],
  '5-13': [
    { q: 'Bestimme den Kasus: „Ich gebe dem Kind das Buch.“ → dem Kind = ______', a: 'dativ' },
    { q: 'Gegenteil von „zustimmen“?', a: 'widersprechen' },
    { q: 'Konjunktiv I von „er hat“?', a: 'er habe' },
    { q: 'Richtig: „die E-Mail“ oder „das E-Mail“?', a: 'die e-mail' },
    { q: 'Aktiv zu Passiv: „Der Junge liest das Buch“ → Das Buch ______', a: 'wird gelesen' },
  ],
};

const ENGLISCH_TASKS: Record<string, Array<{ q: string; a: string }>> = {
  '1-2': [
    { q: "Wie sagt man „Hund“ auf Englisch?", a: 'dog' },
    { q: "Wie sagt man „Katze“ auf Englisch?", a: 'cat' },
    { q: "Wie sagt man „Haus“ auf Englisch?", a: 'house' },
    { q: "Wie sagt man „Danke“ auf Englisch?", a: 'thank you' },
    { q: "Wie zählt man: 1, 2, …?", a: 'three' },
  ],
  '3-4': [
    { q: "Wie sagt man „Bibliothek“ auf Englisch?", a: 'library' },
    { q: "Vergangenheit von „go“?", a: 'went' },
    { q: "Vergangenheit von „eat“?", a: 'ate' },
    { q: "Wie sagt man „Schwester“ auf Englisch?", a: 'sister' },
    { q: "Wie fragt man nach der Uhrzeit? (Kurzform, 2 Wörter)", a: 'what time' },
  ],
  '5-13': [
    { q: "Wie sagt man „Aufgabe“ (Schule) auf Englisch?", a: 'assignment' },
    { q: "Simple Past von „to understand“?", a: 'understood' },
    { q: "Vergleichsform von „good“ (zwei Wörter, kürzer)", a: 'better' },
    { q: "Wie sagt man „sich erinnern“ auf Englisch?", a: 'remember' },
    { q: "Wie sagt man „umweltfreundlich“ auf Englisch?", a: 'environmentally friendly' },
  ],
};

function bandOf(grade: number): '1-2' | '3-4' | '5-13' {
  if (grade <= 2) return '1-2';
  if (grade <= 4) return '3-4';
  return '5-13';
}

function matheQuestion(grade: number): BonusTaskQuestion & { answer: string } {
  if (grade <= 2) {
    const a = randomInt(2, 12);
    const b = randomInt(1, 10);
    const plus = Math.random() < 0.5;
    return plus
      ? { id: crypto.randomUUID(), prompt: `${a} + ${b} = ?`, answer: String(a + b) }
      : { id: crypto.randomUUID(), prompt: `${a + b} − ${b} = ?`, answer: String(a) };
  }
  if (grade <= 4) {
    const a = randomInt(2, 10);
    const b = randomInt(2, 10);
    if (Math.random() < 0.6) return { id: crypto.randomUUID(), prompt: `${a} · ${b} = ?`, answer: String(a * b) };
    const product = a * b;
    return { id: crypto.randomUUID(), prompt: `${product} : ${a} = ?`, answer: String(b) };
  }
  if (grade <= 7) {
    const a = randomInt(11, 39);
    const b = randomInt(11, 29);
    if (Math.random() < 0.5) return { id: crypto.randomUUID(), prompt: `${a} + ${b} = ?`, answer: String(a + b) };
    return { id: crypto.randomUUID(), prompt: `${a * b} : ${b} = ?`, answer: String(a) };
  }
  const base = randomInt(3, 19);
  const factor = randomInt(11, 29);
  return { id: crypto.randomUUID(), prompt: `${base} · ${factor} = ?`, answer: String(base * factor) };
}

function poolQuestion(grade: number, subject: 'deutsch' | 'englisch'): BonusTaskQuestion & { answer: string } {
  const pool = (subject === 'deutsch' ? DEUTSCH_TASKS : ENGLISCH_TASKS)[bandOf(grade)]!;
  const item = pool[randomInt(0, pool.length - 1)]!;
  return { id: crypto.randomUUID(), prompt: item.q, answer: item.a };
}

export async function startBonusTask(accountId: string, grade: number, subject: BonusSubject): Promise<BonusTaskView> {
  const questions = Array.from({ length: 3 }, () =>
    subject === 'mathe' ? matheQuestion(grade) : poolQuestion(grade, subject),
  );
  const taskId = crypto.randomUUID();
  const stored: StoredTask = { accountId, subject, answers: questions.map((question) => normalize(question.answer)) };
  await cache.set(`bonustask:${taskId}`, JSON.stringify(stored), 'EX', TASK_TTL_SECONDS);
  return {
    taskId,
    subject,
    grade,
    questions: questions.map(({ id, prompt }) => ({ id, prompt })),
    rewardMinutes: TASK_REWARD_MINUTES,
  };
}

export async function submitBonusTask(accountId: string, taskId: string, answers: string[]): Promise<{ correct: boolean; bonusMinutes: number }> {
  const raw = await cache.get(`bonustask:${taskId}`);
  if (!raw) throw new Error('BONUS_TASK_EXPIRED');
  const stored = JSON.parse(raw) as StoredTask;
  if (stored.accountId !== accountId) throw new Error('NOT_ALLOWED');
  const correct = stored.answers.every((answer, index) => normalize(answers[index] ?? '') === answer);
  if (!correct) return { correct: false, bonusMinutes: 0 };

  const rules = await getRules(accountId);
  const day = localDayKey(now(), rules.timezone);
  const rows = await db.select({ minutes: timeBonuses.minutes }).from(timeBonuses)
    .where(and(eq(timeBonuses.accountId, accountId), eq(timeBonuses.day, day), eq(timeBonuses.source, 'task')));
  const taskMinutesToday = rows.reduce((sum, row) => sum + row.minutes, 0);
  if (taskMinutesToday + TASK_REWARD_MINUTES > TASK_DAILY_CAP_MINUTES) throw new Error('BONUS_CAP');

  await grantBonus(accountId, TASK_REWARD_MINUTES, 'task', stored.subject);
  await cache.del(`bonustask:${taskId}`);
  return { correct: true, bonusMinutes: TASK_REWARD_MINUTES };
}

export async function grantBonus(accountId: string, minutes: number, source: 'parent' | 'task', subject?: string, note?: string): Promise<void> {
  const rules = await getRules(accountId);
  const day = localDayKey(now(), rules.timezone);
  await db.insert(timeBonuses).values({
    id: crypto.randomUUID(),
    accountId,
    day,
    minutes,
    source,
    subject: subject ?? null,
    note: note ?? null,
    createdAt: now(),
  });
}
