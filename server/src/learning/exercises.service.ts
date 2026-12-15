import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { localParts } from '../notifications/daily-reminder.engine';
import { practiceLevel } from '../pronunciation/pronunciation.service';
import { ActivityService } from './activity.service';
import { ReviewService } from './review.service';
import {
  EXERCISES_XP,
  EXERCISE_LEVELS,
  EXERCISE_MODES,
  EXERCISE_SKILLS,
  MODE_SIZE,
  SPRINT_PASS,
  SPRINT_SECONDS,
  findExercise,
  isExerciseLevel,
  isExerciseMode,
  isExerciseSkill,
  judgeExercise,
  passMark,
  pickSet,
  presentExercise,
  setSeed,
  topicOf,
  topicsFor,
  validTopic,
  type ExerciseJudgement,
  type ExerciseRef,
  type ItemSkill,
} from './exercises.engine';

/** Finished sets are kept with the word games' results */
export const EXERCISES_GAME = 'exercises';
/** Sprints are kept apart so the best one can be shown */
export const SPRINT_GAME = 'exercises-sprint';
const GAMES = [EXERCISES_GAME, SPRINT_GAME];
const MAX_ROUND = 9999;
const DAY_MS = 24 * 60 * 60 * 1000;
/** How far back progress looks */
const STATS_DAYS = 30;
/** Answers looked at to find what is still wrong */
const MISTAKE_LOOKBACK = 1000;
const ITEM_SKILLS = EXERCISE_SKILLS.filter((s): s is ItemSkill => s !== 'mixed');

@Injectable()
export class ExercisesService {
  constructor(
    private prisma: PrismaService,
    private activity: ActivityService,
    private review: ReviewService,
  ) {}

  /** Exercises whose latest answer was wrong, newest first (answering one right takes it off the list) */
  private async openMistakes(userId: string): Promise<string[]> {
    const rows: Array<{ itemId: string; correct: boolean }> = await this.prisma.exerciseAnswer.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: MISTAKE_LOOKBACK,
      select: { itemId: true, correct: true },
    });
    const seen = new Set<string>();
    const open: string[] = [];
    for (const row of rows) {
      if (seen.has(row.itemId)) continue;
      seen.add(row.itemId);
      if (!row.correct && findExercise(row.itemId)) open.push(row.itemId);
    }
    return open;
  }

  private async today(userId: string, now: Date) {
    const profile = await this.prisma.profile.findUnique({ where: { userId }, select: { level: true, timezone: true } });
    return { profile, day: localParts(now, profile?.timezone).day };
  }

  /** The next set for the level, skill, mode and topic asked for (your own level and a quick mixed set by default) */
  async session(userId: string, query: { level?: unknown; skill?: unknown; mode?: unknown; topic?: unknown }, now = new Date()) {
    const { profile, day } = await this.today(userId, now);
    const level = isExerciseLevel(query.level) ? query.level : practiceLevel(profile?.level);
    const skill = isExerciseSkill(query.skill) ? query.skill : 'mixed';
    const mode = isExerciseMode(query.mode) ? query.mode : 'quick';
    const topic = validTopic(skill, query.topic);
    const [doneToday, passedToday, mistakes] = await Promise.all([
      this.prisma.gameResult.count({ where: { userId, game: { in: GAMES }, day } }),
      this.prisma.gameResult.count({ where: { userId, game: { in: GAMES }, day, won: true } }),
      this.openMistakes(userId),
    ]);
    const round = Math.min(doneToday, MAX_ROUND);

    const refs =
      mode === 'mistakes'
        ? mistakes
            .slice(0, MODE_SIZE.mistakes)
            .map((id) => findExercise(id))
            .filter((r): r is ExerciseRef => !!r)
        : pickSet(level, skill, setSeed(userId, day, level, skill, round, mode, topic), MODE_SIZE[mode], topic);
    const items = refs.map((ref) => presentExercise(ref, userId));

    return {
      level,
      skill,
      mode,
      topic: topic ?? null,
      day,
      round,
      levels: EXERCISE_LEVELS,
      skills: EXERCISE_SKILLS,
      modes: EXERCISE_MODES,
      topics: topicsFor(level),
      sprintSeconds: SPRINT_SECONDS,
      mistakesWaiting: mistakes.length,
      doneToday,
      xpAvailable: passedToday === 0,
      xp: EXERCISES_XP,
      passMark: mode === 'sprint' ? Math.min(SPRINT_PASS, items.length) : passMark(items.length || MODE_SIZE[mode]),
      items,
    };
  }

  /** Marks one answer now, for instant feedback. Saves nothing. */
  check(userId: string, id: unknown, answer: unknown) {
    const ref = findExercise(id);
    if (!ref) throw new NotFoundException('Exercise not found');
    const result = judgeExercise(ref, answer, userId);
    if (!result.answered) throw new BadRequestException('Send an answer');
    return { id: ref.id, correct: result.correct, correctText: result.corrected, explanation: result.explanation };
  }

  /**
   * Marks a whole set from the server's own copy of it. The first set passed each day earns XP, every answer is
   * kept for progress, and each mistake goes into flashcard review. A sprint may stop before the end; a mistakes
   * round is checked against the mistakes still open.
   */
  async finish(
    userId: string,
    body: { level?: unknown; skill?: unknown; mode?: unknown; topic?: unknown; day?: unknown; round?: unknown; answers?: unknown },
    now = new Date(),
  ) {
    const { level, skill, day, round, answers } = body ?? {};
    const mode = body?.mode === undefined ? 'quick' : body.mode;
    if (!isExerciseLevel(level) || !isExerciseSkill(skill) || !isExerciseMode(mode)) throw new BadRequestException('Choose a level and a skill');
    const roundNumber = Number(round);
    if (!Number.isInteger(roundNumber) || roundNumber < 0 || roundNumber > MAX_ROUND) throw new BadRequestException('This set is not valid');
    if (!answers || typeof answers !== 'object' || Array.isArray(answers)) throw new BadRequestException('Send your answers');
    const topic = validTopic(skill, body?.topic);

    const { profile, day: today } = await this.today(userId, now);
    // A set started just before midnight can still be finished
    const yesterday = localParts(new Date(now.getTime() - DAY_MS), profile?.timezone).day;
    if (day !== today && day !== yesterday) throw new BadRequestException('This set has expired. Start a new one.');

    const given = answers as Record<string, unknown>;
    let set: ExerciseRef[];
    if (mode === 'mistakes') {
      const open = new Set(await this.openMistakes(userId));
      const ids = Object.keys(given);
      if (!ids.length || ids.length > MODE_SIZE.mistakes || ids.some((id) => !open.has(id))) {
        throw new BadRequestException('These are not your open mistakes. Start a new round.');
      }
      set = ids.map((id) => findExercise(id)).filter((r): r is ExerciseRef => !!r);
    } else {
      set = pickSet(level, skill, setSeed(userId, day, level, skill, roundNumber, mode, topic), MODE_SIZE[mode], topic);
    }

    const all = set.map((ref) => ({ ref, result: judgeExercise(ref, given[ref.id], userId) }));
    // A sprint ends when time runs out: what was answered counts
    const judged = mode === 'sprint' ? all.filter((j) => j.result.answered) : all;
    if (!judged.length || (mode !== 'sprint' && judged.some((j) => !j.result.answered))) throw new BadRequestException('Answer every exercise first');

    const total = judged.length;
    const score = judged.filter((j) => j.result.correct).length;
    const needed = mode === 'sprint' ? SPRINT_PASS : passMark(total);
    const passed = score >= needed;

    const alreadyPassed = await this.prisma.gameResult.count({ where: { userId, game: { in: GAMES }, day: today, won: true } });
    await this.prisma.gameResult.create({ data: { userId, game: mode === 'sprint' ? SPRINT_GAME : EXERCISES_GAME, day: today, won: passed, score } });
    const xp = passed && alreadyPassed === 0 ? EXERCISES_XP : 0;
    if (xp) await this.activity.recordActivity(userId, xp, 'EXERCISE_COMPLETED');

    await this.prisma.exerciseAnswer.createMany({
      data: judged.map(({ ref, result }) => {
        const t = topicOf(ref);
        return { userId, itemId: ref.id, skill: ref.skill, topicKey: t.key, topic: t.title, correct: result.correct, day: today };
      }),
    });

    let cardsAdded = 0;
    for (const { ref, result } of judged) {
      if (result.correct) continue;
      const added = await this.cardFor(userId, ref, result);
      if (added?.created) cardsAdded++;
    }

    const bySkill = ITEM_SKILLS.map((s) => {
      const of = judged.filter((j) => j.ref.skill === s);
      return { skill: s, answered: of.length, correct: of.filter((j) => j.result.correct).length };
    }).filter((s) => s.answered > 0);

    return {
      mode,
      score,
      total,
      skipped: all.length - judged.length,
      passed,
      perfect: score === total && (mode !== 'sprint' || total === all.length),
      passMark: needed,
      xp,
      cardsAdded,
      bySkill,
      results: judged.map(({ ref, result }) => ({
        id: ref.id,
        skill: ref.skill,
        topic: topicOf(ref).title,
        correct: result.correct,
        original: result.original,
        correctText: result.corrected,
        explanation: result.explanation,
      })),
    };
  }

  /** A wrong answer becomes a review card. The source ids match the lessons and packs, so nothing is added twice. */
  private cardFor(userId: string, ref: ExerciseRef, result: ExerciseJudgement) {
    switch (ref.skill) {
      case 'grammar':
        return this.review.addCorrectionCard(
          userId,
          {
            source: 'grammar',
            sourceId: `${ref.lesson.id}:${ref.exercise.id}`,
            original: result.original,
            corrected: result.corrected,
            note: `${ref.lesson.title}: ${ref.exercise.explanation}`,
            pattern: ref.lesson.pattern,
          },
          { ignoreDailyLimit: true },
        );
      case 'usage':
        return this.review.addCorrectionCard(
          userId,
          { source: 'grammar', sourceId: `usage:${ref.item.id}`, original: result.original, corrected: result.corrected, note: result.explanation },
          { ignoreDailyLimit: true },
        );
      case 'listening':
        return this.review.addCorrectionCard(
          userId,
          { source: 'dictation', sourceId: `exercise:${ref.id}`, original: result.original, corrected: result.corrected, note: result.explanation },
          { ignoreDailyLimit: true },
        );
      case 'vocabulary':
      case 'spelling':
        return this.review.addWordCard(userId, {
          source: 'pack',
          sourceId: `${ref.pack.id}:${ref.word.id}`,
          word: ref.word.word,
          meaning: ref.word.meaning,
          example: ref.word.example,
        });
      case 'reading':
        // A question about one text makes a poor flashcard; the text is in the library to read again
        return Promise.resolve(null);
    }
  }

  /** Progress over the last 30 days: accuracy per skill, topics that trip you up, days practised, best sprint */
  async stats(userId: string, now = new Date()) {
    const { profile, day: today } = await this.today(userId, now);
    const since = new Date(now.getTime() - STATS_DAYS * DAY_MS);
    const [answers, setsDone, bestSprint, mistakes] = await Promise.all([
      this.prisma.exerciseAnswer.findMany({
        where: { userId, createdAt: { gte: since } },
        select: { skill: true, topicKey: true, topic: true, correct: true, day: true },
        take: 10_000,
      }) as Promise<Array<{ skill: string; topicKey: string; topic: string; correct: boolean; day: string }>>,
      this.prisma.gameResult.count({ where: { userId, game: { in: GAMES } } }),
      this.prisma.gameResult.findFirst({ where: { userId, game: SPRINT_GAME }, orderBy: { score: 'desc' }, select: { score: true } }),
      this.openMistakes(userId),
    ]);

    const correct = answers.filter((a) => a.correct).length;
    const perSkill = ITEM_SKILLS.map((skill) => {
      const of = answers.filter((a) => a.skill === skill);
      return { skill, answered: of.length, correct: of.filter((a) => a.correct).length };
    });

    const topics = new Map<string, { skill: string; topicKey: string; topic: string; answered: number; correct: number }>();
    for (const a of answers) {
      const t = topics.get(a.topicKey) ?? { skill: a.skill, topicKey: a.topicKey, topic: a.topic, answered: 0, correct: 0 };
      t.answered++;
      if (a.correct) t.correct++;
      topics.set(a.topicKey, t);
    }
    const weakTopics = [...topics.values()]
      .filter((t) => t.answered >= 3 && t.correct / t.answered < 0.75)
      .sort((a, b) => a.correct / a.answered - b.correct / b.answered || b.answered - a.answered)
      .slice(0, 5)
      .map((t) => {
        const [kind, id] = t.topicKey.split(':');
        // Grammar lessons and usage kinds can be practised on their own
        const focus = kind === 'grammar' || kind === 'usage' ? { skill: kind, topic: id } : { skill: t.skill, topic: null };
        return { ...t, focus };
      });

    // The last 14 days on the learner's own calendar
    const perDay = new Map<string, number>();
    for (const a of answers) perDay.set(a.day, (perDay.get(a.day) ?? 0) + 1);
    const days = Array.from({ length: 14 }, (_, i) => {
      const d = localParts(new Date(now.getTime() - (13 - i) * DAY_MS), profile?.timezone).day;
      return { day: d, answers: perDay.get(d) ?? 0 };
    });
    let streak = 0;
    for (let i = days.length - 1; i >= 0; i--) {
      if (days[i].answers > 0) streak++;
      else if (days[i].day !== today) break;
    }

    return {
      days: STATS_DAYS,
      answered: answers.length,
      correct,
      setsDone,
      bestSprint: bestSprint?.score ?? null,
      mistakesWaiting: mistakes.length,
      streak,
      perSkill,
      weakTopics,
      activity: days,
    };
  }
}
