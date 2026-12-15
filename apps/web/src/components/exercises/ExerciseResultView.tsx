// apps/web/src/components/exercises/ExerciseResultView.tsx
/** The end of a set: score, how each skill went, every answer with its explanation, and what to do next. */
import React, { useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Layers, RotateCcw, Settings2, Trophy, XCircle } from "lucide-react";
import { Button, Card, Tabs } from "../ui";
import { msg, tr } from "../../i18n/core";
import type { ExerciseResult } from "../../hooks/useExercises";
import { SKILLS, percent } from "./exerciseMeta";

type Filter = "all" | "wrong";

export const ExerciseResultView: React.FC<{
  result: ExerciseResult;
  busy: boolean;
  onAgain: () => void;
  onFixMistakes: () => void;
  onChange: () => void;
}> = ({ result, busy, onAgain, onFixMistakes, onChange }) => {
  const wrong = result.results.filter((r) => !r.correct);
  const [filter, setFilter] = useState<Filter>(wrong.length ? "wrong" : "all");
  const shown = filter === "wrong" ? wrong : result.results;
  const share = result.total ? result.score / result.total : 0;
  const R = 44;
  const C = 2 * Math.PI * R;

  const headline = result.perfect
    ? tr("Perfect!")
    : result.passed
      ? tr("You passed!")
      : result.mode === "sprint"
        ? tr("Get {passMark} right to pass a sprint.", { passMark: result.passMark })
        : tr("Not yet. You need {passMark} to pass.", { passMark: result.passMark });

  return (
    <div className="space-y-5">
      <Card className="text-center space-y-5 !p-7 max-sm:!p-5">
        <div className="relative mx-auto h-28 w-28">
          <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden>
            <circle cx="50" cy="50" r={R} fill="none" strokeWidth="8" className="stroke-slate-100 dark:stroke-white/[0.08]" />
            <circle
              cx="50"
              cy="50"
              r={R}
              fill="none"
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray={C}
              strokeDashoffset={C * (1 - share)}
              className={result.passed ? "stroke-emerald-500" : "stroke-amber-500"}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-display text-3xl font-semibold tabular-nums text-slate-900 dark:text-white">
              {result.score}/{result.total}
            </span>
          </div>
        </div>
        <div className="space-y-1">
          <p className="flex items-center justify-center gap-2 text-lg font-bold text-slate-900 dark:text-white">
            {result.passed && <Trophy className="h-5 w-5 text-amber-500" aria-hidden />}
            {headline}
          </p>
          {result.mode === "sprint" && result.skipped > 0 && (
            <p className="text-sm text-slate-600 dark:text-slate-400">{tr("{count} left when time ran out", { count: result.skipped })}</p>
          )}
          {result.xp > 0 && <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">+{result.xp} XP</p>}
          {result.cardsAdded > 0 && (
            <p className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
              <Layers className="w-3.5 h-3.5" aria-hidden /> {tr("{count} added to your flashcard review", { count: result.cardsAdded })}
            </p>
          )}
        </div>

        {result.bySkill.length > 1 && (
          <ul className="mx-auto grid max-w-md grid-cols-2 gap-2 text-left sm:grid-cols-3">
            {result.bySkill.map((s) => {
              const meta = SKILLS[s.skill];
              const Icon = meta.icon;
              return (
                <li key={s.skill} className="rounded-2xl border border-line px-3 py-2">
                  <p className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
                    <Icon className="h-3.5 w-3.5" aria-hidden /> {tr(meta.label)}
                  </p>
                  <p className="mt-0.5 text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                    {s.correct}/{s.answered} <span className="font-medium text-slate-500">· {percent(s.correct, s.answered)}</span>
                  </p>
                </li>
              );
            })}
          </ul>
        )}

        <div className="flex flex-wrap justify-center gap-2">
          <Button icon={RotateCcw} onClick={onAgain} loading={busy}>
            {tr("New set")}
          </Button>
          {wrong.length > 0 && (
            <Button variant="soft" onClick={onFixMistakes} disabled={busy}>
              {tr("Try my mistakes again")}
            </Button>
          )}
          <Button variant="secondary" icon={Settings2} onClick={onChange} disabled={busy}>
            {tr("Change practice")}
          </Button>
        </div>
      </Card>

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[15px] font-bold text-slate-900 dark:text-slate-100">{tr("Your answers")}</h2>
          <Tabs<Filter>
            label={msg("Show answers")}
            value={filter}
            onChange={setFilter}
            items={[
              { value: "wrong", label: msg("Mistakes"), count: wrong.length },
              { value: "all", label: msg("All"), count: result.results.length },
            ]}
          />
        </div>
        {shown.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-400">{tr("No mistakes in this set. Well done!")}</p>
        ) : (
          <ol className="space-y-2.5">
            {shown.map((r) => (
              <li key={r.id} className="rounded-2xl bg-slate-50 p-3.5 text-sm dark:bg-white/[0.03]">
                <p className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                  {r.correct ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-label={tr("Right")} />
                  ) : (
                    <XCircle className="h-3.5 w-3.5 text-rose-600" aria-label={tr("Wrong")} />
                  )}
                  {tr(SKILLS[r.skill].label)} · {tr(r.topic)}
                </p>
                {!r.correct && r.original && <p className="mt-1.5 text-slate-500 line-through decoration-rose-400">{r.original}</p>}
                <p className="mt-1 font-semibold text-slate-900 dark:text-white">{r.correctText}</p>
                {r.explanation && <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{r.explanation}</p>}
              </li>
            ))}
          </ol>
        )}
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {tr("Want the rules behind these?")}{" "}
          <Link to="/grammar" className="font-semibold text-indigo-700 hover:underline dark:text-indigo-300">
            {tr("Grammar lessons")}
          </Link>
        </p>
      </Card>
    </div>
  );
};
