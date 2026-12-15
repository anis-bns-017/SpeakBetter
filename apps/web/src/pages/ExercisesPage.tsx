// apps/web/src/pages/ExercisesPage.tsx
/**
 * Exercises: practice across seven skills (grammar, vocabulary, word usage, spelling, reading, listening, or all
 * mixed) in four modes (a quick set, a full set, a 90-second sprint, or the questions you got wrong). The server
 * picks and marks everything. Mistakes go into flashcard review, and progress shows accuracy per skill and the
 * topics that need work.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowRight, Dumbbell, Loader2, LogOut, PartyPopper, Play, RotateCcw, SkipForward, Timer } from "lucide-react";
import { Badge, Button, Card, Chip, EmptyState, PageHeader, Select } from "../components/ui";
import {
  useCheckExercise,
  useExerciseSet,
  useExerciseStats,
  useFinishExercises,
  type ExerciseCheck,
  type ExerciseResult,
  type ExerciseSkill,
  type PracticeAnswer,
  type SetChoice,
} from "../hooks/useExercises";
import { playSfx } from "../lib/sfx";
import { stopSpeaking } from "../lib/speech";
import { useNow } from "../hooks/useNow";
import { msg, tr } from "../i18n/core";
import { QuestionCard } from "../components/exercises/QuestionCard";
import { ExerciseProgress } from "../components/exercises/ExerciseProgress";
import { ExerciseResultView } from "../components/exercises/ExerciseResultView";
import { MODES, OPTION_KINDS, SKILLS, SKILL_ORDER, emptyDraft, isReady, toAnswer, type Draft } from "../components/exercises/exerciseMeta";

const errorMessage = (e: unknown, fallback: string) =>
  (e as { response?: { data?: { message?: string } } })?.response?.data?.message || tr(fallback);

type Step = "home" | "running" | "result";

/** In a sprint, how long the answer stays on screen before the next question */
const SPRINT_PAUSE = { right: 600, wrong: 1500 };

/** When a sprint started now would end (only ever called from a click) */
const sprintEnd = (seconds: number) => Date.now() + seconds * 1000;

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" ");

export const ExercisesPage: React.FC = () => {
  const [choice, setChoice] = useState<SetChoice>({ skill: "mixed", mode: "quick" });
  const queryClient = useQueryClient();
  const { data: set, isLoading, isError, isFetching, refetch } = useExerciseSet(choice);
  const stats = useExerciseStats();
  const check = useCheckExercise();
  const finish = useFinishExercises();

  const [step, setStep] = useState<Step>("home");
  const [index, setIndex] = useState(0);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [feedback, setFeedback] = useState<ExerciseCheck | null>(null);
  const [answers, setAnswers] = useState<Record<string, PracticeAnswer>>({});
  const [result, setResult] = useState<ExerciseResult | null>(null);
  const [deadline, setDeadline] = useState<number | null>(null);
  const finishing = useRef(false);
  const advanceTimer = useRef<number | null>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const now = useNow(250);

  const item = set?.items[index];
  const isSprint = set?.mode === "sprint";
  const secondsLeft = deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) : null;

  const clearAdvance = () => {
    if (advanceTimer.current) window.clearTimeout(advanceTimer.current);
    advanceTimer.current = null;
  };
  useEffect(() => () => clearAdvance(), []);

  const reset = () => {
    clearAdvance();
    stopSpeaking();
    setIndex(0);
    setDraft(emptyDraft);
    setFeedback(null);
    setAnswers({});
    setResult(null);
    setDeadline(null);
    finishing.current = false;
  };

  const choose = (next: Partial<SetChoice>) => {
    // After a finished set, what is on offer has changed (a new round, fewer mistakes to fix)
    if (step === "result") void queryClient.invalidateQueries({ queryKey: ["exercise-set"] });
    reset();
    setStep("home");
    setChoice((c) => {
      const merged = { ...c, ...next };
      // A topic belongs to grammar or word usage only
      if (merged.skill !== "grammar" && merged.skill !== "usage") merged.topic = undefined;
      if ("skill" in next && next.skill !== c.skill && !("topic" in next)) merged.topic = undefined;
      return merged;
    });
  };

  const start = async () => {
    // After a result the next round is a different set
    const fresh = step === "result" ? (await refetch()).data : set;
    reset();
    setStep("running");
    if (fresh?.mode === "sprint") setDeadline(sprintEnd(fresh.sprintSeconds));
    topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const quit = () => {
    reset();
    setStep("home");
  };

  const finishSet = useCallback(
    async (given: Record<string, PracticeAnswer>) => {
      if (!set || finishing.current) return;
      if (set.mode === "sprint" && Object.keys(given).length === 0) {
        toast.info(tr("Time's up! Answer at least one question to get a score."));
        reset();
        setStep("home");
        return;
      }
      finishing.current = true;
      clearAdvance();
      stopSpeaking();
      try {
        const r = await finish.mutateAsync({
          level: set.level,
          skill: set.skill,
          mode: set.mode,
          topic: set.topic ?? undefined,
          day: set.day,
          round: set.round,
          answers: given,
        });
        setResult(r);
        setDeadline(null);
        setStep("result");
        if (r.passed) playSfx("win");
        if (r.xp > 0) toast.success(tr("Exercise set passed! +{xp} XP", { xp: r.xp }));
        topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      } catch (e) {
        finishing.current = false;
        toast.error(errorMessage(e, "Couldn't save your result. Try again."));
      }
    },
    // reset is stable enough for this: it only touches state setters and refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [set, finish],
  );

  const goNext = useCallback(
    (given: Record<string, PracticeAnswer>) => {
      clearAdvance();
      if (!set) return;
      if (index < set.items.length - 1) {
        setIndex(index + 1);
        setDraft(emptyDraft);
        setFeedback(null);
        return;
      }
      void finishSet(given);
    },
    [set, index, finishSet],
  );

  const checkNow = async () => {
    if (!item || !isReady(item, draft) || check.isPending || feedback) return;
    const answer = toAnswer(item, draft);
    try {
      const r = await check.mutateAsync({ id: item.id, answer });
      const given = { ...answers, [item.id]: answer };
      setAnswers(given);
      setFeedback(r);
      playSfx(r.correct ? "good" : "bad");
      if (isSprint) advanceTimer.current = window.setTimeout(() => goNext(given), r.correct ? SPRINT_PAUSE.right : SPRINT_PAUSE.wrong);
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't check that. Try again."));
    }
  };

  // The sprint ends when time runs out: what was answered counts
  useEffect(() => {
    if (step === "running" && isSprint && secondsLeft === 0 && !finishing.current) void finishSet(answers);
  }, [step, isSprint, secondsLeft, answers, finishSet]);

  // Keys: 1-9 pick a choice (or a word to mark wrong), Enter checks and then moves on
  const keyState = useRef({ checkNow, goNext, answers, feedback, item, draft });
  useEffect(() => {
    keyState.current = { checkNow, goNext, answers, feedback, item, draft };
  });
  useEffect(() => {
    if (step !== "running") return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const s = keyState.current;
      if (!s.item) return;
      if (e.key === "Enter") {
        // A focused button handles its own Enter
        if (target?.tagName === "BUTTON") return;
        e.preventDefault();
        if (s.feedback) s.goNext(s.answers);
        else void s.checkNow();
        return;
      }
      const n = Number(e.key);
      if (!s.feedback && Number.isInteger(n) && n >= 1 && n <= 9) {
        const count = OPTION_KINDS.has(s.item.kind) ? (s.item.options?.length ?? 0) : s.item.kind === "spot" ? (s.item.words?.length ?? 0) : 0;
        if (n <= count) {
          e.preventDefault();
          setDraft({ ...s.draft, pick: n - 1 });
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step]);

  const onPractise = (skill: ExerciseSkill, topic: string | null) => {
    choose({ skill, topic: topic ?? undefined, mode: "quick" });
    topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const total = set?.items.length ?? 0;
  const done = index + (feedback ? 1 : 0);
  const topicOptions = set ? (choice.skill === "grammar" ? set.topics.grammar : choice.skill === "usage" ? set.topics.usage : []) : [];

  return (
    <div ref={topRef} className="max-w-6xl mx-auto px-4 sm:px-6 py-6 lg:py-10 space-y-6 scroll-mt-4">
      {step !== "running" && (
        <PageHeader
          icon={Dumbbell}
          tone="emerald"
          title={tr("Exercises")}
          subtitle={tr("Grammar, words, usage, spelling, reading and listening. Short sets, instant feedback, and your mistakes come back until you get them right.")}
        />
      )}

      {isLoading ? (
        <div className="flex justify-center py-16" role="status">
          <Loader2 className="w-7 h-7 animate-spin text-slate-400" aria-label={tr("Loading")} />
        </div>
      ) : isError || !set ? (
        <Card className="text-center space-y-3 !p-8">
          <p className="text-sm text-slate-600 dark:text-slate-300">{tr("Failed to load exercises")}</p>
          <Button icon={RotateCcw} onClick={() => void refetch()}>
            {tr("Try again")}
          </Button>
        </Card>
      ) : step === "running" && item ? (
        <div className="mx-auto max-w-2xl space-y-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={quit}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl px-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-900/[0.05] dark:text-slate-300 dark:hover:bg-white/[0.06]"
            >
              <LogOut className="h-4 w-4 rotate-180" aria-hidden /> {tr("End")}
            </button>
            <div
              className="flex-1 h-2.5 rounded-full bg-slate-100 dark:bg-white/[0.08] overflow-hidden"
              role="progressbar"
              aria-label={tr("Progress")}
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={done}
            >
              <div className="h-full rounded-full bg-indigo-500 transition-[width] duration-300" style={{ width: `${(done / total) * 100}%` }} />
            </div>
            <span className="text-xs font-semibold text-slate-500 tabular-nums">
              {index + 1}/{total}
            </span>
            {isSprint && secondsLeft !== null && (
              <span
                className={cx(
                  "inline-flex h-9 min-w-[4.5rem] items-center justify-center gap-1 rounded-xl px-2.5 text-sm font-bold tabular-nums",
                  secondsLeft <= 10 ? "bg-rose-100 text-rose-800 dark:bg-rose-400/15 dark:text-rose-200" : "bg-slate-100 text-slate-800 dark:bg-white/[0.08] dark:text-slate-100",
                )}
                role="timer"
                aria-label={tr("{seconds} seconds left", { seconds: secondsLeft })}
              >
                <Timer className="h-4 w-4" aria-hidden /> {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}
              </span>
            )}
          </div>

          <Card className="!p-6 max-sm:!p-4">
            <QuestionCard item={item} draft={draft} onDraft={setDraft} feedback={feedback} onSubmit={() => void (feedback ? goNext(answers) : checkNow())} />
            <div className="mt-6 flex items-center justify-between gap-3">
              <p className="hidden sm:block text-xs text-slate-500 dark:text-slate-400">
                {OPTION_KINDS.has(item.kind) || item.kind === "spot" ? tr("Keys 1–9 choose, Enter checks") : tr("Enter checks")}
              </p>
              <div className="ml-auto flex gap-2">
                {isSprint && !feedback && (
                  <Button variant="ghost" icon={SkipForward} onClick={() => goNext(answers)} disabled={finish.isPending}>
                    {tr("Skip")}
                  </Button>
                )}
                {feedback ? (
                  <Button onClick={() => goNext(answers)} loading={finish.isPending}>
                    {index < total - 1 ? tr("Next") : tr("See result")} <ArrowRight className="w-4 h-4" aria-hidden />
                  </Button>
                ) : (
                  <Button onClick={() => void checkNow()} disabled={!isReady(item, draft)} loading={check.isPending}>
                    {tr("Check")}
                  </Button>
                )}
              </div>
            </div>
          </Card>
        </div>
      ) : step === "result" && result ? (
        <div className="mx-auto max-w-2xl">
          <ExerciseResultView
            result={result}
            busy={isFetching}
            onAgain={() => void start()}
            onFixMistakes={() => choose({ mode: "mistakes" })}
            onChange={() => choose({})}
          />
        </div>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="space-y-6 min-w-0">
            <section aria-labelledby="ex-mode">
              <h2 id="ex-mode" className="mb-3 text-[15px] font-bold text-slate-900 dark:text-slate-100">
                {tr("How do you want to practise?")}
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {set.modes.map((m) => {
                  const meta = MODES[m];
                  const Icon = meta.icon;
                  const active = set.mode === m;
                  const waiting = m === "mistakes" ? set.mistakesWaiting : null;
                  return (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={active}
                      onClick={() => choose({ mode: m })}
                      className={cx(
                        "flex items-start gap-3 rounded-3xl border p-4 text-left transition-[border-color,box-shadow,background-color] duration-150",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 focus-visible:ring-offset-page",
                        active
                          ? "border-indigo-500 bg-indigo-50/70 shadow-[0_0_0_1px_var(--color-indigo-500)] dark:border-indigo-400 dark:bg-indigo-400/10"
                          : "border-line bg-surface hover:border-slate-300 hover:shadow-sm dark:hover:border-white/15",
                      )}
                    >
                      <span
                        className={cx(
                          "flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl",
                          active ? "bg-indigo-600 text-white dark:bg-indigo-500" : "bg-slate-100 text-slate-700 dark:bg-white/[0.07] dark:text-slate-200",
                        )}
                      >
                        <Icon className="h-5 w-5" aria-hidden />
                      </span>
                      <span className="min-w-0">
                        <span className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                          {tr(meta.label)}
                          {waiting !== null && waiting > 0 && <Badge tone="warning">{waiting}</Badge>}
                        </span>
                        <span className="mt-0.5 block text-sm text-slate-600 dark:text-slate-400">{tr(meta.hint)}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {set.mode !== "mistakes" && (
              <>
                <section aria-labelledby="ex-level">
                  <h2 id="ex-level" className="mb-3 text-[15px] font-bold text-slate-900 dark:text-slate-100">
                    {tr("Level")}
                  </h2>
                  <div className="flex flex-wrap gap-1.5">
                    {set.levels.map((l) => (
                      <Chip key={l} selected={set.level === l} onClick={() => choose({ level: l, topic: undefined })}>
                        {l}
                      </Chip>
                    ))}
                  </div>
                </section>

                <section aria-labelledby="ex-skill">
                  <h2 id="ex-skill" className="mb-3 text-[15px] font-bold text-slate-900 dark:text-slate-100">
                    {tr("Skill")}
                  </h2>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
                    {SKILL_ORDER.filter((s) => set.skills.includes(s)).map((s) => {
                      const meta = SKILLS[s];
                      const Icon = meta.icon;
                      const active = set.skill === s;
                      return (
                        <button
                          key={s}
                          type="button"
                          aria-pressed={active}
                          onClick={() => choose({ skill: s })}
                          className={cx(
                            "flex min-h-[4.25rem] items-center gap-2.5 rounded-2xl border px-3 py-2.5 text-left transition-[border-color,background-color] duration-150",
                            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 focus-visible:ring-offset-page",
                            active
                              ? "border-indigo-500 bg-indigo-50/70 dark:border-indigo-400 dark:bg-indigo-400/10"
                              : "border-line bg-surface hover:border-slate-300 dark:hover:border-white/15",
                          )}
                        >
                          <span className={cx("flex h-8 w-8 shrink-0 items-center justify-center rounded-xl", meta.tone)}>
                            <Icon className="h-4 w-4" aria-hidden />
                          </span>
                          <span className="min-w-0">
                            <span className="block text-sm font-semibold text-slate-900 dark:text-white">{tr(meta.label)}</span>
                            <span className="block text-[11px] leading-tight text-slate-500 dark:text-slate-400">{tr(meta.hint)}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>

                {topicOptions.length > 0 && (
                  <section aria-labelledby="ex-topic" className="max-w-sm">
                    <label id="ex-topic" htmlFor="ex-topic-select" className="mb-2 block text-[15px] font-bold text-slate-900 dark:text-slate-100">
                      {tr("Topic")}
                    </label>
                    <Select id="ex-topic-select" value={choice.topic ?? ""} onChange={(e) => choose({ topic: e.target.value || undefined })}>
                      <option value="">{tr("All topics")}</option>
                      {topicOptions.map((t) => (
                        <option key={t.id} value={t.id}>
                          {tr(t.title)}
                        </option>
                      ))}
                    </Select>
                  </section>
                )}
              </>
            )}

            <Card tone="tint" className="flex flex-wrap items-center justify-between gap-4">
              {set.items.length === 0 ? (
                <EmptyState
                  icon={PartyPopper}
                  title={set.mode === "mistakes" ? msg("Nothing to fix right now") : msg("No questions here yet")}
                  text={set.mode === "mistakes" ? msg("Every question you got wrong has since been answered right. Try a new set.") : msg("Try another level or skill.")}
                />
              ) : (
                <>
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {set.mode === "sprint"
                        ? tr("{seconds} seconds, up to {count} questions", { seconds: set.sprintSeconds, count: set.items.length })
                        : set.mode === "mistakes"
                          ? set.items.length === 1
                            ? tr("1 question to fix")
                            : tr("{count} questions to fix", { count: set.items.length })
                          : tr("{count} questions at {level}", { count: set.items.length, level: set.level })}
                    </p>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                      {tr("Get {passMark} right to pass.", { passMark: set.passMark })}{" "}
                      {set.xpAvailable ? tr("Your first pass today earns {xp} XP.", { xp: set.xp }) : tr("Today's XP is earned. Keep practising!")}
                      {set.doneToday > 0 && <> · {tr("{doneToday} done today", { doneToday: set.doneToday })}</>}
                    </p>
                  </div>
                  <Button size="lg" icon={Play} onClick={() => void start()} loading={isFetching}>
                    {tr("Start")}
                  </Button>
                </>
              )}
            </Card>
          </div>

          <ExerciseProgress stats={stats.data} loading={stats.isLoading} onPractise={onPractise} />
        </div>
      )}
    </div>
  );
};
