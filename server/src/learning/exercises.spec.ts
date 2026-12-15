import { BadRequestException, NotFoundException } from '@nestjs/common';
import { GRAMMAR } from '../grammar/grammar.content';
import { LIBRARY } from '../library/library.content';
import { USAGE, USAGE_CATEGORIES, spotWords } from './exercise-bank';
import {
  EXERCISE_LEVELS,
  EXERCISE_SKILLS,
  MODE_SIZE,
  SET_SIZE,
  SPRINT_PASS,
  findExercise,
  judgeExercise,
  listeningTarget,
  misspellingsOf,
  pickSet,
  poolFor,
  presentExercise,
  setSeed,
  type ExerciseRef,
  type ItemSkill,
} from './exercises.engine';
import { EXERCISES_GAME, ExercisesService, SPRINT_GAME } from './exercises.service';

/** The answer that is right for this learner, in the shape the page sends */
function rightAnswer(ref: ExerciseRef, userId: string): unknown {
  const shown = presentExercise(ref, userId);
  switch (shown.kind) {
    case 'order':
      return ref.skill === 'grammar' && ref.exercise.kind === 'order' ? ref.exercise.words : [];
    case 'type':
      return ref.skill === 'grammar' && ref.exercise.kind === 'type' ? ref.exercise.answers[0] : '';
    case 'form':
      return ref.skill === 'usage' && ref.item.kind === 'form' ? ref.item.answers[0] : '';
    case 'spot':
      return ref.skill === 'usage' && ref.item.kind === 'spot' ? ref.item.wrong : -1;
    case 'listen':
      return ref.skill === 'listening' ? ref.item.text.split(/\s+/)[ref.target] : '';
  }
  for (let i = 0; i < (shown.options ?? []).length; i++) {
    if (judgeExercise(ref, i, userId).correct) return i;
  }
  throw new Error(`No right option for ${ref.id}`);
}

/** A wrong answer that still counts as answered */
function wrongAnswer(ref: ExerciseRef, userId: string): unknown {
  const shown = presentExercise(ref, userId);
  switch (shown.kind) {
    case 'order':
      return (shown.words ?? []).map(() => 'x');
    case 'type':
    case 'form':
    case 'listen':
      return 'zzzz';
    case 'spot':
      return ref.skill === 'usage' && ref.item.kind === 'spot' ? (ref.item.wrong === 0 ? 1 : 0) : 0;
  }
  for (let i = 0; i < (shown.options ?? []).length; i++) {
    if (!judgeExercise(ref, i, userId).correct) return i;
  }
  throw new Error(`No wrong option for ${ref.id}`);
}

const ITEM_SKILLS = EXERCISE_SKILLS.filter((s): s is ItemSkill => s !== 'mixed');

describe('exercise content', () => {
  it('has hand-written usage items of every kind at every level, with unique ids', () => {
    expect(new Set(USAGE.map((i) => i.id)).size).toBe(USAGE.length);
    for (const level of EXERCISE_LEVELS) {
      for (const category of USAGE_CATEGORIES) {
        expect(USAGE.filter((i) => i.level === level && i.category === category).length).toBeGreaterThanOrEqual(5);
      }
    }
  });

  it('writes every usage item correctly: one gap, distinct options, the wrong word really in the sentence', () => {
    for (const item of USAGE) {
      if (item.kind === 'choose') {
        expect(item.prompt.split('___')).toHaveLength(2);
        expect(new Set(item.options).size).toBe(4);
      } else if (item.kind === 'form') {
        expect(item.prompt).toMatch(/___.*\([a-z]+\)$/);
        expect(item.answers.length).toBeGreaterThan(0);
      } else {
        const words = spotWords(item.sentence);
        expect(item.wrong).toBeGreaterThanOrEqual(0);
        expect(item.wrong).toBeLessThan(words.length);
        expect(words[item.wrong]).not.toBe(item.fix);
      }
    }
  });

  it('makes believable misspellings that are never the word itself or another real word', () => {
    const wrong = misspellingsOf('necessary');
    expect(wrong.length).toBeGreaterThanOrEqual(3);
    expect(wrong).not.toContain('necessary');
    for (const w of wrong) expect(w).toMatch(/^[a-z]+$/);
    expect(misspellingsOf('believe')).toContain('beleive');
  });

  it('picks a word to catch in a listening sentence that is not a name or the first word', () => {
    expect(listeningTarget('My friend Rahim travelled to Sylhet yesterday.')).toBe(3);
    expect(listeningTarget('Go now.')).toBe(-1);
    // Every library text has enough listening sentences
    for (const level of EXERCISE_LEVELS) expect(poolFor(level, 'listening').length).toBeGreaterThanOrEqual(MODE_SIZE.sprint);
    expect(LIBRARY.length).toBeGreaterThan(0);
  });
});

describe('exercise sets', () => {
  it('has a full set of every size for every level and skill, with no repeats', () => {
    for (const level of EXERCISE_LEVELS) {
      for (const skill of EXERCISE_SKILLS) {
        for (const size of [SET_SIZE, MODE_SIZE.full, MODE_SIZE.sprint]) {
          const set = pickSet(level, skill, `seed:${size}`, size);
          // A1 grammar has 18 exercises, so its sprint is 18 long; every other pool fills a whole sprint
          const expected = skill === 'mixed' ? size : Math.min(size, poolFor(level, skill).length);
          expect(set).toHaveLength(expected);
          expect(expected).toBeGreaterThanOrEqual(Math.min(size, MODE_SIZE.full));
          expect(new Set(set.map((r) => r.id)).size).toBe(expected);
        }
      }
    }
  });

  it('keeps a set stable, changes it next round, and mixes every skill', () => {
    const a = pickSet('B1', 'mixed', setSeed('u1', '2026-11-05', 'B1', 'mixed', 0));
    const same = pickSet('B1', 'mixed', setSeed('u1', '2026-11-05', 'B1', 'mixed', 0));
    const next = pickSet('B1', 'mixed', setSeed('u1', '2026-11-05', 'B1', 'mixed', 1));
    expect(same.map((r) => r.id)).toEqual(a.map((r) => r.id));
    expect(next.map((r) => r.id)).not.toEqual(a.map((r) => r.id));
    const full = pickSet('B1', 'mixed', 'full', MODE_SIZE.full);
    for (const skill of ITEM_SKILLS) expect(full.some((r) => r.skill === skill)).toBe(true);
  });

  it('narrows a set to one grammar lesson or one usage kind', () => {
    const lesson = GRAMMAR.find((l) => l.level === 'A2')!;
    for (const ref of pickSet('A2', 'grammar', 'seed', SET_SIZE, lesson.id)) {
      expect(ref.skill === 'grammar' && ref.lesson.id).toBe(lesson.id);
    }
    const preps = pickSet('B2', 'usage', 'seed', SET_SIZE, 'prepositions');
    expect(preps).toHaveLength(SET_SIZE);
    for (const ref of preps) expect(ref.skill === 'usage' && ref.item.category).toBe('prepositions');
  });

  it('finds an exercise by id and rejects made-up ones', () => {
    for (const skill of ITEM_SKILLS) {
      const [ref] = pickSet('A2', skill, 'seed');
      expect(findExercise(ref.id)?.id).toBe(ref.id);
    }
    const bad = ['', 'nope', 'g|nope|q1', 'v|nope|w1', 'u|prepositions|nope', 'u|collocations|p-a1-1', 'r|nope|q1', 'l|nope|0', 'l|x|abc', 's|nope|w', 'x|a|b', null];
    for (const id of bad) expect(findExercise(id)).toBeNull();
  });

  it('never sends the answer, and marks every kind of question correctly', () => {
    for (const level of EXERCISE_LEVELS) {
      for (const skill of ITEM_SKILLS) {
        for (const ref of pickSet(level, skill, `marking:${level}`, 6)) {
          const shown = presentExercise(ref, 'u1') as unknown as Record<string, unknown>;
          expect(shown).not.toHaveProperty('answers');
          expect(shown).not.toHaveProperty('explanation');
          expect(shown).not.toHaveProperty('wrong');
          expect(judgeExercise(ref, rightAnswer(ref, 'u1'), 'u1')).toMatchObject({ answered: true, correct: true });
          expect(judgeExercise(ref, wrongAnswer(ref, 'u1'), 'u1')).toMatchObject({ answered: true, correct: false });
          expect(judgeExercise(ref, undefined, 'u1').answered).toBe(false);
        }
      }
    }
  });

  it('shows reading questions with their passage and listening questions with a gap', () => {
    const [reading] = pickSet('B1', 'reading', 'seed');
    const shownReading = presentExercise(reading, 'u1');
    expect(shownReading.kind).toBe('read');
    expect(shownReading.passage?.length).toBeGreaterThan(0);
    const [listening] = pickSet('B1', 'listening', 'seed');
    const shownListening = presentExercise(listening, 'u1');
    expect(shownListening.kind).toBe('listen');
    expect(shownListening.prompt).toContain('___');
    expect(shownListening.audio).toBeTruthy();
  });
});

type StoredAnswer = { itemId: string; correct: boolean; createdAt?: Date; skill?: string; topicKey?: string; topic?: string };

function setup(options: { answers?: StoredAnswer[] } = {}) {
  const results: any[] = [];
  const answers: any[] = [...(options.answers ?? [])].map((a, i) => ({
    skill: 'grammar',
    topicKey: 'grammar:x',
    topic: 'X',
    day: '2026-11-05',
    createdAt: new Date(Date.UTC(2026, 10, 5, 9, 0, i)),
    ...a,
  }));
  const matches = (r: any, where: any) =>
    r.userId === where.userId &&
    (typeof where.game === 'string' ? r.game === where.game : where.game?.in ? where.game.in.includes(r.game) : true) &&
    (where.day === undefined || r.day === where.day) &&
    (where.won === undefined || r.won === where.won);
  const prisma: any = {
    profile: { findUnique: jest.fn().mockResolvedValue({ level: 'B1', timezone: 'UTC' }) },
    gameResult: {
      count: jest.fn(async ({ where }: any) => results.filter((r) => matches(r, where)).length),
      create: jest.fn(async ({ data }: any) => results.push(data)),
      findFirst: jest.fn(async ({ where }: any) => {
        const own = results.filter((r) => matches(r, where)).sort((a, b) => b.score - a.score);
        return own[0] ? { score: own[0].score } : null;
      }),
    },
    exerciseAnswer: {
      findMany: jest.fn(async ({ orderBy }: any) =>
        orderBy ? [...answers].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()) : answers,
      ),
      createMany: jest.fn(async ({ data }: any) => {
        data.forEach((d: any, i: number) => answers.push({ ...d, createdAt: new Date(Date.UTC(2026, 10, 5, 11, 0, i)) }));
        return { count: data.length };
      }),
    },
  };
  const activity: any = { recordActivity: jest.fn().mockResolvedValue(undefined) };
  const review: any = {
    addCorrectionCard: jest.fn().mockResolvedValue({ created: true }),
    addWordCard: jest.fn().mockResolvedValue({ created: true }),
  };
  return { service: new ExercisesService(prisma, activity, review), results, answers, activity, review };
}

const at = new Date(Date.UTC(2026, 10, 5, 10, 0));
const day = '2026-11-05';

const answersFor = (set: ExerciseRef[], wrongCount: number) =>
  Object.fromEntries(set.map((ref, i) => [ref.id, i < wrongCount ? wrongAnswer(ref, 'u1') : rightAnswer(ref, 'u1')]));

describe('ExercisesService', () => {
  const setFor = (round: number, mode: 'quick' | 'full' | 'sprint' = 'quick') =>
    pickSet('B1', 'mixed', setSeed('u1', day, 'B1', 'mixed', round, mode), MODE_SIZE[mode]);

  it('starts at your level and moves to a new set after you finish one', async () => {
    const { service } = setup();
    const first = await service.session('u1', {}, at);
    expect(first).toMatchObject({ level: 'B1', skill: 'mixed', mode: 'quick', round: 0, xpAvailable: true });
    expect(first.items.map((i) => i.id)).toEqual(setFor(0).map((r) => r.id));
    await service.finish('u1', { level: 'B1', skill: 'mixed', day, round: 0, answers: answersFor(setFor(0), 0) }, at);
    const second = await service.session('u1', {}, at);
    expect(second.round).toBe(1);
    expect(second.xpAvailable).toBe(false);
  });

  it('ignores a level, skill, mode or topic that does not exist', async () => {
    const { service } = setup();
    expect(await service.session('u1', { level: 'Z9', skill: 'nope', mode: 'x', topic: 'nope' }, at)).toMatchObject({
      level: 'B1',
      skill: 'mixed',
      mode: 'quick',
      topic: null,
    });
  });

  it('gives a longer set in full mode and a 20-question sprint', async () => {
    const { service } = setup();
    expect((await service.session('u1', { mode: 'full' }, at)).items).toHaveLength(MODE_SIZE.full);
    const sprint = await service.session('u1', { mode: 'sprint' }, at);
    expect(sprint.items).toHaveLength(MODE_SIZE.sprint);
    expect(sprint.passMark).toBe(SPRINT_PASS);
  });

  it('checks one answer without saving', async () => {
    const { service, results, answers } = setup();
    const [ref] = setFor(0);
    const r = service.check('u1', ref.id, rightAnswer(ref, 'u1'));
    expect(r).toMatchObject({ id: ref.id, correct: true });
    expect(results).toHaveLength(0);
    expect(answers).toHaveLength(0);
    expect(() => service.check('u1', 'g|nope|q1', 0)).toThrow(NotFoundException);
    expect(() => service.check('u1', ref.id, undefined)).toThrow(BadRequestException);
  });

  it('pays XP only for the first set passed each day, and keeps every answer', async () => {
    const { service, activity, answers } = setup();
    const first = await service.finish('u1', { level: 'B1', skill: 'mixed', day, round: 0, answers: answersFor(setFor(0), 0) }, at);
    expect(first).toMatchObject({ passed: true, perfect: true, xp: 8 });
    expect(activity.recordActivity).toHaveBeenCalledTimes(1);
    expect(answers).toHaveLength(SET_SIZE);
    const second = await service.finish('u1', { level: 'B1', skill: 'mixed', day, round: 1, answers: answersFor(setFor(1), 0) }, at);
    expect(second.xp).toBe(0);
    expect(activity.recordActivity).toHaveBeenCalledTimes(1);
  });

  it('pays nothing for a failed set, records it, and sends mistakes to review', async () => {
    const { service, results, review } = setup();
    const wrong = SET_SIZE - 2;
    const r = await service.finish('u1', { level: 'B1', skill: 'mixed', day, round: 0, answers: answersFor(setFor(0), wrong) }, at);
    expect(r).toMatchObject({ score: 2, total: SET_SIZE, passed: false, xp: 0 });
    expect(results[0]).toMatchObject({ game: EXERCISES_GAME, won: false, score: 2 });
    const cards = review.addCorrectionCard.mock.calls.length + review.addWordCard.mock.calls.length;
    // Reading mistakes make no card
    const readingMistakes = setFor(0).slice(0, wrong).filter((ref) => ref.skill === 'reading').length;
    expect(cards).toBe(wrong - readingMistakes);
    expect(r.bySkill.reduce((n, s) => n + s.answered, 0)).toBe(SET_SIZE);
  });

  it('lets a sprint stop early and counts only what was answered', async () => {
    const { service, results } = setup();
    const set = setFor(0, 'sprint');
    const answered = set.slice(0, 10);
    const r = await service.finish('u1', { level: 'B1', skill: 'mixed', mode: 'sprint', day, round: 0, answers: answersFor(answered, 1) }, at);
    expect(r).toMatchObject({ mode: 'sprint', score: 9, total: 10, skipped: 10, passed: true, perfect: false, passMark: SPRINT_PASS });
    expect(results[0]).toMatchObject({ game: SPRINT_GAME, score: 9 });
  });

  it('brings back what you got wrong and takes it off the list once you get it right', async () => {
    const [missed, fixed] = setFor(0);
    const { service } = setup({
      answers: [
        { itemId: fixed.id, correct: false },
        { itemId: fixed.id, correct: true },
        { itemId: missed.id, correct: false },
      ],
    });
    const round = await service.session('u1', { mode: 'mistakes' }, at);
    expect(round.items.map((i) => i.id)).toEqual([missed.id]);
    expect(round.mistakesWaiting).toBe(1);

    await expect(
      service.finish('u1', { level: 'B1', skill: 'mixed', mode: 'mistakes', day, round: 0, answers: { [fixed.id]: rightAnswer(fixed, 'u1') } }, at),
    ).rejects.toThrow(BadRequestException);

    const r = await service.finish('u1', { level: 'B1', skill: 'mixed', mode: 'mistakes', day, round: 0, answers: { [missed.id]: rightAnswer(missed, 'u1') } }, at);
    expect(r).toMatchObject({ score: 1, total: 1, passed: true });
    expect((await service.session('u1', { mode: 'mistakes' }, at)).items).toHaveLength(0);
  });

  it('rejects unfinished, invalid and expired sets', async () => {
    const { service } = setup();
    const set = setFor(0);
    const all = answersFor(set, 0);
    const bad = [
      { level: 'B1', skill: 'mixed', day, round: 0, answers: { ...all, [set[0].id]: undefined } },
      { level: 'B9', skill: 'mixed', day, round: 0, answers: all },
      { level: 'B1', skill: 'mixed', mode: 'nope', day, round: 0, answers: all },
      { level: 'B1', skill: 'mixed', day, round: -1, answers: all },
      { level: 'B1', skill: 'mixed', day, round: 0, answers: [] },
      { level: 'B1', skill: 'mixed', day: '2026-10-01', round: 0, answers: all },
      { level: 'B1', skill: 'mixed', mode: 'sprint', day, round: 0, answers: {} },
    ];
    for (const body of bad) {
      await expect(service.finish('u1', body, at)).rejects.toThrow(BadRequestException);
    }
  });

  it('still accepts a set started just before midnight', async () => {
    const { service } = setup();
    const justAfter = new Date(Date.UTC(2026, 10, 6, 0, 5));
    const r = await service.finish('u1', { level: 'B1', skill: 'mixed', day, round: 0, answers: answersFor(setFor(0), 0) }, justAfter);
    expect(r.passed).toBe(true);
  });

  it('reports progress: accuracy per skill, weak topics, best sprint and the days practised', async () => {
    const { service } = setup({
      answers: [
        { itemId: 'u|prepositions|p-b1-1', correct: false, skill: 'usage', topicKey: 'usage:prepositions', topic: 'Prepositions' },
        { itemId: 'u|prepositions|p-b1-2', correct: false, skill: 'usage', topicKey: 'usage:prepositions', topic: 'Prepositions' },
        { itemId: 'u|prepositions|p-b1-3', correct: true, skill: 'usage', topicKey: 'usage:prepositions', topic: 'Prepositions' },
        { itemId: 'g|x|q1', correct: true, skill: 'grammar', topicKey: 'grammar:x', topic: 'X' },
      ],
    });
    const before = await service.stats('u1', at);
    expect(before.bestSprint).toBeNull();
    expect(before.mistakesWaiting).toBe(2);
    expect(before.weakTopics[0]).toMatchObject({ topicKey: 'usage:prepositions', answered: 3, correct: 1, focus: { skill: 'usage', topic: 'prepositions' } });
    expect(before.perSkill.find((s) => s.skill === 'usage')).toMatchObject({ answered: 3, correct: 1 });
    expect(before.activity).toHaveLength(14);
    expect(before.activity[13]).toMatchObject({ day, answers: 4 });
    expect(before.streak).toBe(1);

    await service.finish('u1', { level: 'B1', skill: 'mixed', mode: 'sprint', day, round: 0, answers: answersFor(setFor(0, 'sprint').slice(0, 12), 0) }, at);
    const after = await service.stats('u1', at);
    expect(after.bestSprint).toBe(12);
    expect(after.setsDone).toBe(1);
    expect(after.activity[13].answers).toBe(16);
  });
});
