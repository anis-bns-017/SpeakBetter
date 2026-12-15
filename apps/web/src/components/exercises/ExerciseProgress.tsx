// apps/web/src/components/exercises/ExerciseProgress.tsx
/**
 * How practice is going over the last 30 days: accuracy, accuracy per skill, the topics that trip you up (each
 * with a button to practise it) and the last two weeks.
 */
import React from "react";
import { Flame, Target, Timer, TrendingDown, CheckCheck } from "lucide-react";
import { Card, Skeleton, Stat } from "../ui";
import { msg, tr } from "../../i18n/core";
import type { ExerciseSkill, ExerciseStats } from "../../hooks/useExercises";
import { SKILLS, percent } from "./exerciseMeta";

const weekday = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, { weekday: "narrow", timeZone: "UTC" });
};
const longDay = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
};

export const ExerciseProgress: React.FC<{
  stats: ExerciseStats | undefined;
  loading: boolean;
  onPractise: (skill: ExerciseSkill, topic: string | null) => void;
}> = ({ stats, loading, onPractise }) => {
  if (loading || !stats) {
    return (
      <Card className="space-y-4" aria-busy>
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-16" />
        <Skeleton className="h-32" />
      </Card>
    );
  }

  const empty = stats.answered === 0;
  const peak = Math.max(1, ...stats.activity.map((d) => d.answers));

  return (
    <Card className="space-y-6">
      <div>
        <h2 className="text-[15px] font-bold text-slate-900 dark:text-slate-100">{tr("Your progress")}</h2>
        <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">{tr("The last 30 days")}</p>
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-5">
        <Stat label={msg("Accuracy")} icon={Target} value={percent(stats.correct, stats.answered)} hint={stats.answered === 1 ? tr("1 answer") : tr("{count} answers", { count: stats.answered })} />
        <Stat label={msg("Day streak")} icon={Flame} value={stats.streak} hint={stats.setsDone === 1 ? tr("1 set done") : tr("{count} sets done", { count: stats.setsDone })} />
        <Stat label={msg("Best sprint")} icon={Timer} value={stats.bestSprint ?? "–"} hint={tr("right in 90 seconds")} />
        <Stat label={msg("To fix")} icon={CheckCheck} value={stats.mistakesWaiting} hint={tr("questions you got wrong")} />
      </div>

      {empty ? (
        <p className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-600 dark:bg-white/[0.03] dark:text-slate-300">
          {tr("Finish your first set and your accuracy for each skill will show here.")}
        </p>
      ) : (
        <>
          <section aria-labelledby="ex-skills">
            <h3 id="ex-skills" className="t-eyebrow text-slate-600 dark:text-slate-400">
              {tr("Accuracy by skill")}
            </h3>
            <ul className="mt-3 space-y-2.5">
              {stats.perSkill.map((s) => {
                const meta = SKILLS[s.skill];
                const Icon = meta.icon;
                const share = s.answered ? s.correct / s.answered : 0;
                return (
                  <li key={s.skill} className="grid grid-cols-[7.5rem_1fr_3rem] items-center gap-3 text-sm">
                    <span className="flex min-w-0 items-center gap-1.5 text-slate-700 dark:text-slate-200">
                      <Icon className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden />
                      <span className="truncate">{tr(meta.label)}</span>
                    </span>
                    <span
                      className="h-2 rounded-full bg-slate-100 dark:bg-white/[0.07] overflow-hidden"
                      role="img"
                      aria-label={
                        s.answered
                          ? tr("{skill}: {correct} of {answered} right", { skill: tr(meta.label), correct: s.correct, answered: s.answered })
                          : tr("{skill}: not practised yet", { skill: tr(meta.label) })
                      }
                    >
                      <span className="block h-full rounded-full bg-indigo-500 dark:bg-indigo-400" style={{ width: `${share * 100}%` }} />
                    </span>
                    <span className="text-right tabular-nums text-xs font-semibold text-slate-700 dark:text-slate-300">{percent(s.correct, s.answered)}</span>
                  </li>
                );
              })}
            </ul>
          </section>

          {stats.weakTopics.length > 0 && (
            <section aria-labelledby="ex-weak">
              <h3 id="ex-weak" className="t-eyebrow flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
                <TrendingDown className="h-3.5 w-3.5" aria-hidden /> {tr("Needs work")}
              </h3>
              <ul className="mt-3 space-y-2">
                {stats.weakTopics.map((t) => (
                  <li key={t.topicKey} className="flex items-center justify-between gap-3 rounded-2xl border border-line px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">{tr(t.topic)}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {tr("{correct} of {answered} right", { correct: t.correct, answered: t.answered })}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onPractise(t.focus.skill as ExerciseSkill, t.focus.topic)}
                      className="shrink-0 h-9 rounded-xl bg-indigo-50 px-3 text-[13px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-400/15 dark:text-indigo-200 dark:hover:bg-indigo-400/25"
                    >
                      {tr("Practise")}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      <section aria-labelledby="ex-days">
        <h3 id="ex-days" className="t-eyebrow text-slate-600 dark:text-slate-400">
          {tr("Last 14 days")}
        </h3>
        <div className="mt-3 flex h-20 items-end gap-1" role="list">
          {stats.activity.map((d) => {
            const label = d.answers === 1 ? tr("{day}: 1 answer", { day: longDay(d.day) }) : tr("{day}: {count} answers", { day: longDay(d.day), count: d.answers });
            return (
              <div key={d.day} role="listitem" className="group relative flex h-full flex-1 flex-col items-center justify-end gap-1" title={label} aria-label={label}>
                <span className="flex w-full flex-1 items-end justify-center">
                  <span
                    className={`w-full max-w-[18px] rounded-t-[4px] ${d.answers ? "bg-indigo-500 dark:bg-indigo-400" : "bg-slate-200 dark:bg-white/[0.08]"}`}
                    style={{ height: d.answers ? `${Math.max(8, (d.answers / peak) * 100)}%` : "3px" }}
                  />
                </span>
                <span className="text-[10px] leading-none text-slate-500 dark:text-slate-400" aria-hidden>
                  {weekday(d.day)}
                </span>
              </div>
            );
          })}
        </div>
      </section>
    </Card>
  );
};
