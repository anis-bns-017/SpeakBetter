// server/src/learning/exercises.engine.ts
/**
 * Exercises: practice across seven skills, built from the app's real content. The server picks every set and marks
 * every answer, so a score always means something. Pure functions, so they can be tested without a database.
 *
 *   grammar     the grammar course's exercises (choose, correct sentence, word order, type)
 *   vocabulary  word-pack words (meaning and gap questions)
 *   usage       hand-written prepositions, collocations, phrasal verbs, word forms, spot the mistake
 *   spelling    pack words next to believable misspellings
 *   reading     short passages from the library with a question about them
 *   listening   a library sentence read aloud by the device, with one word to catch and type
 *   mixed       a bit of everything
 */

import { GRAMMAR, LESSON_BY_ID, type GrammarExercise, type GrammarLesson, type GrammarLevel } from '../grammar/grammar.content';
import { fillGap, judge as judgeGrammar, normalizeAnswer, shuffledWords } from '../grammar/grammar.engine';
import { LIBRARY, TEXT_BY_ID, optionOrder, type LibraryText, type Question } from '../library/library.content';
import { itemById as dictationItem, normalizeWord, poolFor as dictationPool, type DictationItem } from '../dictation/dictation.engine';
import { PACKS, PACK_BY_ID, type PackWord, type VocabPack } from '../vocab-packs/packs.content';
import { judge as judgePack, questionFor, shownOrder, type QuizQuestion } from '../vocab-packs/packs.engine';
import { USAGE, USAGE_BY_ID, USAGE_CATEGORIES, USAGE_TITLES, spotFixed, spotWords, type UsageCategory, type UsageItem } from './exercise-bank';

/** Questions in a quick set (kept as the default) */
export const SET_SIZE = 8;
/** Share of a set that must be right to pass */
export const PASS_RATIO = 0.6;
/** XP for the first set passed each day */
export const EXERCISES_XP = 8;
export const EXERCISE_LEVELS: GrammarLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1'];
export const EXERCISE_SKILLS = ['mixed', 'grammar', 'vocabulary', 'usage', 'spelling', 'reading', 'listening'] as const;
export type ExerciseSkill = (typeof EXERCISE_SKILLS)[number];
export type ItemSkill = Exclude<ExerciseSkill, 'mixed'>;

/**
 * quick: 8 questions · full: 15 · sprint: as many of 20 as you can in 90 seconds · mistakes: questions you got
 * wrong last time (built from your answers, not from the level)
 */
export const EXERCISE_MODES = ['quick', 'full', 'sprint', 'mistakes'] as const;
export type ExerciseMode = (typeof EXERCISE_MODES)[number];
export const MODE_SIZE: Record<ExerciseMode, number> = { quick: SET_SIZE, full: 15, sprint: 20, mistakes: 10 };
export const SPRINT_SECONDS = 90;
/** Right answers needed to pass a sprint */
export const SPRINT_PASS = 8;

export const passMark = (total: number): number => Math.ceil(total * PASS_RATIO);
export const isExerciseLevel = (value: unknown): value is GrammarLevel => EXERCISE_LEVELS.includes(value as GrammarLevel);
export const isExerciseSkill = (value: unknown): value is ExerciseSkill => EXERCISE_SKILLS.includes(value as ExerciseSkill);
export const isExerciseMode = (value: unknown): value is ExerciseMode => EXERCISE_MODES.includes(value as ExerciseMode);

export type ExerciseRef =
  | { skill: 'grammar'; id: string; lesson: GrammarLesson; exercise: GrammarExercise }
  | { skill: 'vocabulary'; id: string; pack: VocabPack; word: PackWord }
  | { skill: 'usage'; id: string; item: UsageItem }
  | { skill: 'spelling'; id: string; pack: VocabPack; word: PackWord; wrong: string[] }
  | { skill: 'reading'; id: string; text: LibraryText; question: Question }
  | { skill: 'listening'; id: string; item: DictationItem; target: number };

// ------------------------------------------------------------------ building each kind

const grammarRef = (lesson: GrammarLesson, exercise: GrammarExercise): ExerciseRef => ({ skill: 'grammar', id: `g|${lesson.id}|${exercise.id}`, lesson, exercise });
const wordRef = (pack: VocabPack, word: PackWord): ExerciseRef => ({ skill: 'vocabulary', id: `v|${pack.id}|${word.id}`, pack, word });
const usageRef = (item: UsageItem): ExerciseRef => ({ skill: 'usage', id: `u|${item.category}|${item.id}`, item });
const readingRef = (text: LibraryText, question: Question): ExerciseRef => ({ skill: 'reading', id: `r|${text.id}|${question.id}`, text, question });

/** Every pack word, so a "misspelling" that is really another word is never offered */
const KNOWN_WORDS = new Set(PACKS.flatMap((p) => p.words.map((w) => w.word.toLowerCase())));

const VOWELS = 'aeiou';
const VOWEL_SWAPS: Record<string, string[]> = { a: ['e'], e: ['a', 'i'], i: ['e', 'y'], o: ['u'], u: ['o'] };
const ENDING_SWAPS: Array<[string, string]> = [
  ['ible', 'able'],
  ['able', 'ible'],
  ['ance', 'ence'],
  ['ence', 'ance'],
  ['ant', 'ent'],
  ['ent', 'ant'],
  ['tion', 'sion'],
  ['sion', 'tion'],
  ['ise', 'ize'],
  ['ful', 'full'],
  ['ly', 'ley'],
];

/**
 * Believable wrong spellings of a word, the kind people really make: a double letter made single or a single one
 * doubled, ie/ei, a wrong vowel, a wrong ending. (Swapped neighbouring letters look like typing slips, so none.)
 */
export function misspellingsOf(word: string): string[] {
  const w = word.toLowerCase();
  const out = new Set<string>();
  const add = (candidate: string) => {
    if (candidate !== w && /^[a-z]+$/.test(candidate) && !KNOWN_WORDS.has(candidate)) out.add(candidate);
  };
  for (const [from, to] of ENDING_SWAPS) if (w.endsWith(from)) add(w.slice(0, -from.length) + to);
  for (let i = 1; i < w.length - 1; i++) {
    if (w[i] === w[i + 1]) add(w.slice(0, i) + w.slice(i + 1));
  }
  for (let i = 1; i < w.length - 1; i++) {
    const c = w[i];
    if (!VOWELS.includes(c) && VOWELS.includes(w[i - 1]) && VOWELS.includes(w[i + 1]) && w[i + 1] !== c) {
      add(w.slice(0, i + 1) + c + w.slice(i + 1));
    }
  }
  if (w.includes('ie')) add(w.replace('ie', 'ei'));
  if (w.includes('ei')) add(w.replace('ei', 'ie'));
  for (let i = 1; i < w.length - 1; i++) {
    for (const swap of VOWEL_SWAPS[w[i]] ?? []) add(w.slice(0, i) + swap + w.slice(i + 1));
  }
  return [...out];
}

function spellingRef(pack: VocabPack, word: PackWord): ExerciseRef | null {
  if (!/^[a-z]{5,}$/.test(word.word)) return null;
  const candidates = misspellingsOf(word.word);
  if (candidates.length < 3) return null;
  // Three of them, the same three every time, preferring the most believable (they are listed in that order)
  const picked = candidates.slice(0, Math.min(candidates.length, 6));
  const order = optionOrder(`spell:${word.id}`, picked.length);
  return { skill: 'spelling', id: `s|${pack.id}|${word.id}`, pack, word, wrong: order.slice(0, 3).map((i) => picked[i]) };
}

/** The word to catch in a listening sentence: the longest ordinary word (not a name, not the first word) */
export function listeningTarget(text: string): number {
  const words = text.split(/\s+/);
  let best = -1;
  let bestLength = 0;
  words.forEach((raw, i) => {
    const core = normalizeWord(raw);
    if (i === 0 || !/^[a-z]{4,}$/.test(core) || /^[A-Z]/.test(raw)) return;
    if (core.length > bestLength) {
      best = i;
      bestLength = core.length;
    }
  });
  return best;
}

function listeningRef(item: DictationItem): ExerciseRef | null {
  const target = listeningTarget(item.text);
  if (target < 0) return null;
  const [textId, index] = item.id.split(':');
  return { skill: 'listening', id: `l|${textId}|${index}`, item, target };
}

/** Reading needs the answer to sit in a short passage, so only questions about a detail or a word */
const readableQuestion = (q: Question) => !q.fixed && q.options.length === 4 && (q.type === 'detail' || q.type === 'vocab');

// ------------------------------------------------------------------ pools

const levelIndex = (level: GrammarLevel) => EXERCISE_LEVELS.indexOf(level);
/** Enough for a sprint without repeats; lower levels join in when a level has fewer */
const POOL_TARGET = 24;

function withLowerLevels(level: GrammarLevel, at: (lv: GrammarLevel) => ExerciseRef[]): ExerciseRef[] {
  const pool = [...at(level)];
  for (let i = levelIndex(level) - 1; i >= 0 && pool.length < POOL_TARGET; i--) pool.push(...at(EXERCISE_LEVELS[i]));
  return pool;
}

const cache = new Map<string, ExerciseRef[]>();
const cached = (key: string, build: () => ExerciseRef[]) => {
  let pool = cache.get(key);
  if (!pool) {
    pool = build();
    cache.set(key, pool);
  }
  return pool;
};

/** Each pack word once per level */
const uniqueWords = (packs: VocabPack[]) => {
  const seen = new Set<string>();
  return packs.flatMap((p) =>
    p.words
      .filter((w) => {
        const key = w.word.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((w) => [p, w] as const),
  );
};

/** The pool for one skill at one level, optionally narrowed to a topic (a grammar lesson or a usage kind) */
export function poolFor(level: GrammarLevel, skill: ItemSkill, topic?: string): ExerciseRef[] {
  switch (skill) {
    case 'grammar': {
      if (topic) {
        const lesson = LESSON_BY_ID.get(topic);
        return lesson ? lesson.exercises.map((e) => grammarRef(lesson, e)) : [];
      }
      return cached(`g:${level}`, () =>
        withLowerLevels(level, (lv) => GRAMMAR.filter((l) => l.level === lv).flatMap((l) => l.exercises.map((e) => grammarRef(l, e)))),
      );
    }
    case 'usage': {
      const category = USAGE_CATEGORIES.includes(topic as UsageCategory) ? (topic as UsageCategory) : null;
      return cached(`u:${level}:${category ?? ''}`, () => {
        const at = (lv: GrammarLevel) => USAGE.filter((i) => i.level === lv && (!category || i.category === category)).map(usageRef);
        // A single kind has five per level, so it always borrows from the levels below
        const pool = [...at(level)];
        const target = category ? 10 : POOL_TARGET;
        for (let i = levelIndex(level) - 1; i >= 0 && pool.length < target; i--) pool.push(...at(EXERCISE_LEVELS[i]));
        return pool;
      });
    }
    case 'vocabulary':
      return cached(`v:${level}`, () =>
        withLowerLevels(level, (lv) => uniqueWords(PACKS.filter((p) => p.level === lv && p.words.length >= 4)).map(([p, w]) => wordRef(p, w))),
      );
    case 'spelling':
      return cached(`s:${level}`, () =>
        withLowerLevels(level, (lv) =>
          uniqueWords(PACKS.filter((p) => p.level === lv))
            .map(([p, w]) => spellingRef(p, w))
            .filter((r): r is ExerciseRef => !!r),
        ),
      );
    case 'reading':
      return cached(`r:${level}`, () =>
        withLowerLevels(level, (lv) => LIBRARY.filter((t) => t.level === lv).flatMap((t) => t.questions.filter(readableQuestion).map((q) => readingRef(t, q)))),
      );
    case 'listening':
      return cached(`l:${level}`, () => dictationPool(level).map(listeningRef).filter((r): r is ExerciseRef => !!r));
  }
}

/** What can be chosen as a topic at a level: the level's grammar lessons and the usage kinds */
export function topicsFor(level: GrammarLevel) {
  return {
    grammar: GRAMMAR.filter((l) => l.level === level).map((l) => ({ id: l.id, title: l.title })),
    usage: USAGE_CATEGORIES.map((id) => ({ id, title: USAGE_TITLES[id] })),
  };
}

/** A topic is only kept when it belongs to the skill (a lesson id for grammar, a usage kind for usage) */
export function validTopic(skill: ExerciseSkill, topic: unknown): string | undefined {
  if (typeof topic !== 'string' || !topic) return undefined;
  if (skill === 'grammar' && LESSON_BY_ID.has(topic)) return topic;
  if (skill === 'usage' && USAGE_CATEGORIES.includes(topic as UsageCategory)) return topic;
  return undefined;
}

const take = (pool: ExerciseRef[], count: number, seed: string) =>
  optionOrder(seed, pool.length)
    .slice(0, Math.min(count, pool.length))
    .map((i) => pool[i]);

/** The order a mixed set visits the skills in */
const MIXED_ORDER: ItemSkill[] = ['grammar', 'vocabulary', 'usage', 'reading', 'spelling', 'listening'];

/** The seed of one set: the same set every time it is asked for, a different one for the next round */
export const setSeed = (userId: string, day: string, level: GrammarLevel, skill: ExerciseSkill, round: number, mode: ExerciseMode = 'quick', topic = '') =>
  `exercises:${userId}:${day}:${level}:${skill}:${round}${mode === 'quick' ? '' : `:${mode}`}${topic ? `:${topic}` : ''}`;

/** The exercises of one set. A mixed set takes turns between the skills. */
export function pickSet(level: GrammarLevel, skill: ExerciseSkill, seed: string, size = SET_SIZE, topic?: string): ExerciseRef[] {
  if (skill !== 'mixed') return take(poolFor(level, skill, validTopic(skill, topic)), size, `${seed}:${skill[0]}`);
  const perSkill = Math.ceil(size / MIXED_ORDER.length);
  const bySkill = MIXED_ORDER.map((s) => take(poolFor(level, s), perSkill, `${seed}:${s[0]}`));
  const mixed: ExerciseRef[] = [];
  for (let round = 0; round < perSkill && mixed.length < size; round++) {
    for (const list of bySkill) {
      if (list[round] && mixed.length < size) mixed.push(list[round]);
    }
  }
  return mixed;
}

/** Any exercise by its id, or null */
export function findExercise(id: unknown): ExerciseRef | null {
  const [type, parent, child, ...rest] = String(id ?? '').split('|');
  if (!parent || !child || rest.length) return null;
  switch (type) {
    case 'g': {
      const lesson = LESSON_BY_ID.get(parent);
      const exercise = lesson?.exercises.find((e) => e.id === child);
      return lesson && exercise ? grammarRef(lesson, exercise) : null;
    }
    case 'v': {
      const pack = PACK_BY_ID.get(parent);
      const word = pack?.words.find((w) => w.id === child);
      return pack && word && pack.words.length >= 4 ? wordRef(pack, word) : null;
    }
    case 'u': {
      const item = USAGE_BY_ID.get(child);
      return item && item.category === parent ? usageRef(item) : null;
    }
    case 's': {
      const pack = PACK_BY_ID.get(parent);
      const word = pack?.words.find((w) => w.id === child);
      return pack && word ? spellingRef(pack, word) : null;
    }
    case 'r': {
      const text = TEXT_BY_ID.get(parent);
      const question = text?.questions.find((q) => q.id === child);
      return text && question && readableQuestion(question) ? readingRef(text, question) : null;
    }
    case 'l': {
      const item = /^\d+$/.test(child) ? dictationItem(`${parent}:${child}`) : undefined;
      return item ? listeningRef(item) : null;
    }
    default:
      return null;
  }
}

// ------------------------------------------------------------------ what the page sees

/** Keeps one learner's option order the same each time they see an exercise */
const itemSeed = (userId: string, id: string) => `${userId}:exercises:${id}`;

const wordQuestion = (ref: Extract<ExerciseRef, { skill: 'vocabulary' }>, seed: string): QuizQuestion =>
  questionFor(ref.pack, ref.word, optionOrder(`${seed}:kind`, 2)[0] === 1, seed);

export type ExerciseKind =
  | 'blank'
  | 'correct'
  | 'meaning'
  | 'gap'
  | 'choose'
  | 'spell'
  | 'read'
  | 'order'
  | 'type'
  | 'form'
  | 'listen'
  | 'spot';

export interface PublicExercise {
  id: string;
  skill: ItemSkill;
  /** What it practises: the lesson, pack, usage kind or text */
  topic: string;
  kind: ExerciseKind;
  prompt: string;
  /** Choices, as shown (answer with the position) */
  options?: string[];
  /** Words to put in order, or the sentence's words to tap the wrong one in */
  words?: string[];
  /** The few sentences a reading question is about */
  passage?: string[];
  /** The sentence the device reads aloud for a listening question */
  audio?: string;
}

/** Topic name and key for statistics ("which topics trip you up") */
export function topicOf(ref: ExerciseRef): { key: string; title: string } {
  switch (ref.skill) {
    case 'grammar':
      return { key: `grammar:${ref.lesson.id}`, title: ref.lesson.title };
    case 'vocabulary':
      return { key: `vocabulary:${ref.pack.id}`, title: ref.pack.title };
    case 'usage':
      return { key: `usage:${ref.item.category}`, title: USAGE_TITLES[ref.item.category] };
    case 'spelling':
      return { key: `spelling:${ref.pack.level}`, title: `Spelling ${ref.pack.level}` };
    case 'reading':
      return { key: `reading:${ref.question.type}`, title: ref.question.type === 'vocab' ? 'Words in context' : 'Reading for detail' };
    case 'listening':
      return { key: `listening:${ref.item.level}`, title: `Listening ${ref.item.level}` };
  }
}

const shuffled = (seed: string, options: string[]) => optionOrder(seed, options.length).map((i) => options[i]);

const passageOf = (text: LibraryText, sentence: number): string[] => {
  const from = Math.max(0, sentence - 1);
  const to = Math.min(text.sentences.length - 1, sentence + 1);
  return text.sentences.slice(from, to + 1).map((s) => (s.speaker ? `${s.speaker}: ${s.text}` : s.text));
};

/** The listening sentence with its word to catch replaced by a gap (punctuation around it stays) */
const gappedSentence = (ref: Extract<ExerciseRef, { skill: 'listening' }>) =>
  ref.item.text
    .split(/\s+/)
    .map((w, i) => (i === ref.target ? w.replace(/[\p{L}']+/u, '___') : w))
    .join(' ');

/** What the page shows, without the answer */
export function presentExercise(ref: ExerciseRef, userId: string): PublicExercise {
  const seed = itemSeed(userId, ref.id);
  const base = { id: ref.id, skill: ref.skill, topic: topicOf(ref).title };
  switch (ref.skill) {
    case 'vocabulary': {
      const q = wordQuestion(ref, seed);
      return { ...base, topic: ref.pack.title, kind: q.kind, prompt: q.prompt, options: shownOrder(seed, q).map((i) => q.options[i]) };
    }
    case 'grammar': {
      const ex = ref.exercise;
      const g = { ...base, prompt: ex.prompt };
      switch (ex.kind) {
        case 'blank':
        case 'correct':
          return { ...g, kind: ex.kind, options: shuffled(seed, ex.options) };
        case 'order':
          return { ...g, kind: 'order', words: shuffledWords(seed, ex.words) };
        case 'type':
          return { ...g, kind: 'type' };
      }
      break;
    }
    case 'usage': {
      const item = ref.item;
      if (item.kind === 'choose') return { ...base, kind: 'choose', prompt: item.prompt, options: shuffled(seed, item.options) };
      if (item.kind === 'form') return { ...base, kind: 'form', prompt: item.prompt };
      return { ...base, kind: 'spot', prompt: item.sentence, words: spotWords(item.sentence) };
    }
    case 'spelling': {
      const what = ref.word.pos ? `${ref.word.meaning} (${ref.word.pos})` : ref.word.meaning;
      return { ...base, kind: 'spell', prompt: what, options: shuffled(seed, [ref.word.word, ...ref.wrong]) };
    }
    case 'reading':
      return {
        ...base,
        kind: 'read',
        prompt: ref.question.question,
        passage: passageOf(ref.text, ref.question.sentence),
        options: shuffled(seed, ref.question.options),
      };
    case 'listening':
      return { ...base, kind: 'listen', prompt: gappedSentence(ref), audio: ref.item.text };
  }
  throw new Error(`Unknown exercise ${(ref as ExerciseRef).id}`);
}

export interface ExerciseJudgement {
  answered: boolean;
  correct: boolean;
  original: string;
  corrected: string;
  explanation: string;
}

const pickedIndex = (answer: unknown, count: number): number | null => {
  const pick = typeof answer === 'number' || typeof answer === 'string' ? Number(answer) : NaN;
  return Number.isInteger(pick) && pick >= 0 && pick < count ? pick : null;
};

/** A choice question whose bank lists the right answer first */
function judgeChoice(options: string[], answer: unknown, seed: string, show: (option: string) => string, explanation: string): ExerciseJudgement {
  const order = optionOrder(seed, options.length);
  const pick = pickedIndex(answer, order.length);
  const corrected = show(options[0]);
  if (pick === null) return { answered: false, correct: false, original: '', corrected, explanation };
  return { answered: true, correct: order[pick] === 0, original: show(options[order[pick]]), corrected, explanation };
}

const typedText = (answer: unknown) => (typeof answer === 'string' ? answer.trim().slice(0, 120) : '');

/** Marks one answer: the option's position as shown, the words in order, the typed text, or the tapped word */
export function judgeExercise(ref: ExerciseRef, answer: unknown, userId: string): ExerciseJudgement {
  const seed = itemSeed(userId, ref.id);
  switch (ref.skill) {
    case 'grammar': {
      const r = judgeGrammar(ref.exercise, answer, seed);
      return { answered: r.answered, correct: r.correct, original: r.original, corrected: r.corrected, explanation: ref.exercise.explanation };
    }
    case 'vocabulary': {
      const r = judgePack(wordQuestion(ref, seed), answer, seed);
      return { answered: r.answered, correct: r.correct, original: r.chosen ?? '', corrected: r.right, explanation: `${ref.word.word}: ${ref.word.meaning}` };
    }
    case 'usage': {
      const item = ref.item;
      if (item.kind === 'choose') return judgeChoice(item.options, answer, seed, (o) => fillGap(item.prompt, o), item.explanation);
      if (item.kind === 'form') {
        const typed = typedText(answer);
        const corrected = fillGap(item.prompt, item.answers[0]);
        if (!typed) return { answered: false, correct: false, original: '', corrected, explanation: item.explanation };
        const correct = item.answers.some((a) => normalizeAnswer(a) === normalizeAnswer(typed));
        return { answered: true, correct, original: fillGap(item.prompt, typed), corrected, explanation: item.explanation };
      }
      const words = spotWords(item.sentence);
      const pick = pickedIndex(answer, words.length);
      const corrected = spotFixed(item);
      if (pick === null) return { answered: false, correct: false, original: '', corrected, explanation: item.explanation };
      return { answered: true, correct: pick === item.wrong, original: item.sentence, corrected, explanation: item.explanation };
    }
    case 'spelling':
      return judgeChoice([ref.word.word, ...ref.wrong], answer, seed, (o) => o, `${ref.word.word}: ${ref.word.meaning}`);
    case 'reading':
      return judgeChoice(ref.question.options, answer, seed, (o) => o, ref.question.explanation);
    case 'listening': {
      const words = ref.item.text.split(/\s+/);
      const target = normalizeWord(words[ref.target]);
      const typed = typedText(answer);
      const explanation = `The word was "${target}".`;
      if (!typed) return { answered: false, correct: false, original: '', corrected: ref.item.text, explanation };
      const correct = normalizeWord(typed) === target;
      return { answered: true, correct, original: gappedSentence(ref).replace('___', typed), corrected: ref.item.text, explanation };
    }
  }
}
