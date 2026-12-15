// apps/web/src/hooks/useExercises.ts
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '../lib/api/client';

export type ExerciseLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1';
export type ExerciseSkill = 'mixed' | 'grammar' | 'vocabulary' | 'usage' | 'spelling' | 'reading' | 'listening';
export type ItemSkill = Exclude<ExerciseSkill, 'mixed'>;
export type ExerciseMode = 'quick' | 'full' | 'sprint' | 'mistakes';

export type ExerciseKind = 'blank' | 'correct' | 'meaning' | 'gap' | 'choose' | 'spell' | 'read' | 'order' | 'type' | 'form' | 'listen' | 'spot';

export interface PracticeExercise {
  id: string;
  skill: ItemSkill;
  topic: string;
  kind: ExerciseKind;
  prompt: string;
  /** Choices, as shown */
  options?: string[];
  /** Words to put in order, or the sentence's words to tap the wrong one in */
  words?: string[];
  /** The sentences a reading question is about */
  passage?: string[];
  /** What the device reads aloud for a listening question */
  audio?: string;
}

/** The position of an option or tapped word, the words in order, or the typed text */
export type PracticeAnswer = number | string | string[];

export interface ExerciseSet {
  level: ExerciseLevel;
  skill: ExerciseSkill;
  mode: ExerciseMode;
  topic: string | null;
  day: string;
  round: number;
  levels: ExerciseLevel[];
  skills: ExerciseSkill[];
  modes: ExerciseMode[];
  topics: { grammar: Array<{ id: string; title: string }>; usage: Array<{ id: string; title: string }> };
  sprintSeconds: number;
  mistakesWaiting: number;
  doneToday: number;
  xpAvailable: boolean;
  xp: number;
  passMark: number;
  items: PracticeExercise[];
}

export interface ExerciseCheck {
  id: string;
  correct: boolean;
  correctText: string;
  explanation: string;
}

export interface ExerciseResult {
  mode: ExerciseMode;
  score: number;
  total: number;
  skipped: number;
  passed: boolean;
  perfect: boolean;
  passMark: number;
  xp: number;
  cardsAdded: number;
  bySkill: Array<{ skill: ItemSkill; answered: number; correct: number }>;
  results: Array<{ id: string; skill: ItemSkill; topic: string; correct: boolean; original: string; correctText: string; explanation: string }>;
}

export interface ExerciseStats {
  days: number;
  answered: number;
  correct: number;
  setsDone: number;
  bestSprint: number | null;
  mistakesWaiting: number;
  streak: number;
  perSkill: Array<{ skill: ItemSkill; answered: number; correct: number }>;
  weakTopics: Array<{
    skill: string;
    topicKey: string;
    topic: string;
    answered: number;
    correct: number;
    focus: { skill: string; topic: string | null };
  }>;
  activity: Array<{ day: string; answers: number }>;
}

export interface SetChoice {
  level?: ExerciseLevel;
  skill: ExerciseSkill;
  mode: ExerciseMode;
  topic?: string;
}

export const useExerciseSet = (choice: SetChoice) =>
  useQuery({
    queryKey: ['exercise-set', choice.level ?? 'mine', choice.skill, choice.mode, choice.topic ?? ''],
    queryFn: async () =>
      (await apiClient.get<ExerciseSet>('/learning/exercises', { params: { level: choice.level, skill: choice.skill, mode: choice.mode, topic: choice.topic } }))
        .data,
    // A set must not change while someone is answering it, and must be fresh when they come back
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });

export const useExerciseStats = () =>
  useQuery({
    queryKey: ['exercise-stats'],
    queryFn: async () => (await apiClient.get<ExerciseStats>('/learning/exercises/stats')).data,
    staleTime: 60_000,
  });

export const useCheckExercise = () =>
  useMutation({
    mutationFn: async (input: { id: string; answer: PracticeAnswer }) =>
      (await apiClient.post<ExerciseCheck>('/learning/exercises/check', input)).data,
  });

export const useFinishExercises = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      level: ExerciseLevel;
      skill: ExerciseSkill;
      mode: ExerciseMode;
      topic?: string;
      day: string;
      round: number;
      answers: Record<string, PracticeAnswer>;
    }) => (await apiClient.post<ExerciseResult>('/learning/exercises/finish', input)).data,
    onSuccess: () => {
      // The set itself is refetched only when they ask for a new one, so the result stays on screen
      for (const key of ['exercise-stats', 'plan-today', 'learning-dashboard', 'streak', 'quests', 'review-queue', 'progress']) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
};
