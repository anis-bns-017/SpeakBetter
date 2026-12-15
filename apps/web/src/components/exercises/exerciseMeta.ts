// apps/web/src/components/exercises/exerciseMeta.ts
// Names, icons and colours for the Exercises page's skills, modes and question kinds.
import {
  BookOpen,
  FileText,
  GraduationCap,
  Headphones,
  ListChecks,
  Puzzle,
  RotateCcw,
  Shuffle,
  SpellCheck,
  Timer,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { msg } from "../../i18n/core";
import type { ExerciseKind, ExerciseMode, ExerciseSkill, PracticeAnswer, PracticeExercise } from "../../hooks/useExercises";

export interface SkillMeta {
  label: string;
  hint: string;
  icon: LucideIcon;
  /** Icon tile colours */
  tone: string;
}

export const SKILLS: Record<ExerciseSkill, SkillMeta> = {
  mixed: { label: msg("Mixed"), hint: msg("A bit of every skill"), icon: Shuffle, tone: "bg-indigo-50 text-indigo-700 dark:bg-indigo-400/15 dark:text-indigo-200" },
  grammar: { label: msg("Grammar"), hint: msg("Tenses, articles, sentence building"), icon: GraduationCap, tone: "bg-emerald-50 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-200" },
  vocabulary: { label: msg("Vocabulary"), hint: msg("Meanings and words in context"), icon: BookOpen, tone: "bg-sky-50 text-sky-700 dark:bg-sky-400/15 dark:text-sky-200" },
  usage: { label: msg("Word usage"), hint: msg("Prepositions, collocations, phrasal verbs"), icon: Puzzle, tone: "bg-violet-50 text-violet-700 dark:bg-violet-400/15 dark:text-violet-200" },
  spelling: { label: msg("Spelling"), hint: msg("Pick the right spelling"), icon: SpellCheck, tone: "bg-amber-50 text-amber-800 dark:bg-amber-400/15 dark:text-amber-200" },
  reading: { label: msg("Reading"), hint: msg("Short passages with a question"), icon: FileText, tone: "bg-rose-50 text-rose-700 dark:bg-rose-400/15 dark:text-rose-200" },
  listening: { label: msg("Listening"), hint: msg("Hear a sentence, catch the word"), icon: Headphones, tone: "bg-teal-50 text-teal-700 dark:bg-teal-400/15 dark:text-teal-200" },
};

export const SKILL_ORDER: ExerciseSkill[] = ["mixed", "grammar", "vocabulary", "usage", "spelling", "reading", "listening"];

export interface ModeMeta {
  label: string;
  hint: string;
  icon: LucideIcon;
}

export const MODES: Record<ExerciseMode, ModeMeta> = {
  quick: { label: msg("Quick set"), hint: msg("8 questions, about 3 minutes"), icon: Zap },
  full: { label: msg("Full set"), hint: msg("15 questions, about 6 minutes"), icon: ListChecks },
  sprint: { label: msg("Sprint"), hint: msg("As many as you can in 90 seconds"), icon: Timer },
  mistakes: { label: msg("Fix my mistakes"), hint: msg("Questions you got wrong before"), icon: RotateCcw },
};

/** What to do, above the question (the order question's prompt already says it) */
export const INSTRUCTION: Record<ExerciseKind, string> = {
  blank: msg("Choose the missing word"),
  gap: msg("Choose the missing word"),
  choose: msg("Choose the missing word"),
  correct: msg("Choose the correct sentence"),
  meaning: msg("Which word means this?"),
  spell: msg("Choose the correct spelling of the word that means:"),
  read: msg("Read, then answer"),
  order: msg("Put the words in order"),
  type: msg("Type the missing word"),
  form: msg("Type the right form of the word in brackets"),
  listen: msg("Listen and type the missing word"),
  spot: msg("Tap the word that is wrong"),
};

/** Kinds answered by picking one of the options */
export const OPTION_KINDS = new Set<ExerciseKind>(["blank", "gap", "choose", "correct", "meaning", "spell", "read"]);
/** Kinds answered by typing */
export const TYPED_KINDS = new Set<ExerciseKind>(["type", "form", "listen"]);

export type Draft = { pick: number | null; placed: number[]; typed: string };
export const emptyDraft: Draft = { pick: null, placed: [], typed: "" };

export const isReady = (ex: PracticeExercise, d: Draft): boolean => {
  if (ex.kind === "order") return d.placed.length === (ex.words?.length ?? 0);
  if (TYPED_KINDS.has(ex.kind)) return d.typed.trim().length > 0;
  return d.pick !== null;
};

export const toAnswer = (ex: PracticeExercise, d: Draft): PracticeAnswer => {
  if (ex.kind === "order") return d.placed.map((i) => ex.words?.[i] ?? "");
  if (TYPED_KINDS.has(ex.kind)) return d.typed.trim();
  return d.pick ?? 0;
};

/** "73%" (or a dash before anything was answered) */
export const percent = (correct: number, answered: number) => (answered ? `${Math.round((correct / answered) * 100)}%` : "–");
