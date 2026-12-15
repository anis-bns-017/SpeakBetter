// apps/web/src/components/exercises/QuestionCard.tsx
/**
 * One exercise, whatever its kind: choices, word order, typing, spot the wrong word, a reading passage or a
 * sentence read aloud. Number keys pick a choice or a word; Enter checks and moves on (the page handles those).
 */
import React, { useEffect, useRef, useState } from "react";
import { CheckCircle2, Snail, Volume2, XCircle } from "lucide-react";
import { tr } from "../../i18n/core";
import { canSpeak, speak, stopSpeaking } from "../../lib/speech";
import type { ExerciseCheck, PracticeExercise } from "../../hooks/useExercises";
import { INSTRUCTION, OPTION_KINDS, SKILLS, TYPED_KINDS, type Draft } from "./exerciseMeta";

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" ");

const optionClass = (selected: boolean, locked: boolean) =>
  cx(
    "group flex w-full min-h-12 items-center gap-3 rounded-2xl border px-4 py-3 text-left text-[15px] transition-[background-color,border-color,box-shadow] duration-150",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 focus-visible:ring-offset-page",
    selected
      ? "border-indigo-500 bg-indigo-50 text-indigo-950 shadow-[0_0_0_1px_var(--color-indigo-500)] dark:border-indigo-400 dark:bg-indigo-400/15 dark:text-indigo-50"
      : "border-line bg-surface text-slate-800 dark:text-slate-100",
    !locked && !selected && "hover:border-slate-300 hover:bg-slate-50 dark:hover:bg-white/[0.05]",
    locked && "cursor-default",
  );

export const QuestionCard: React.FC<{
  item: PracticeExercise;
  draft: Draft;
  onDraft: (draft: Draft) => void;
  feedback: ExerciseCheck | null;
  /** Enter in a text box */
  onSubmit: () => void;
}> = ({ item, draft, onDraft, feedback, onSubmit }) => {
  const locked = !!feedback;
  const inputRef = useRef<HTMLInputElement>(null);
  const skill = SKILLS[item.skill];
  const SkillIcon = skill.icon;

  // Typing questions are ready to type into; listening questions play once on their own
  useEffect(() => {
    if (!feedback && TYPED_KINDS.has(item.kind)) inputRef.current?.focus();
  }, [item.id, item.kind, feedback]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className={cx("inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-bold", skill.tone)}>
          <SkillIcon className="h-3.5 w-3.5" aria-hidden /> {tr(skill.label)}
        </span>
        <span className="text-xs text-slate-500 dark:text-slate-400 truncate">{tr(item.topic)}</span>
      </div>

      <div>
        {/* An order question's prompt is its own instruction */}
        {item.kind !== "order" && <p className="text-sm font-medium text-slate-600 dark:text-slate-400">{tr(INSTRUCTION[item.kind])}</p>}

        {item.kind === "read" && item.passage && (
          <blockquote className="mt-3 rounded-2xl border-l-4 border-rose-300 bg-rose-50/60 px-4 py-3 text-[15px] leading-relaxed text-slate-800 dark:border-rose-400/50 dark:bg-rose-400/[0.07] dark:text-slate-200">
            {item.passage.map((sentence, i) => {
              // Dialogue lines come as "Speaker: words" and get a line each
              const said = /^([A-Z][\w .'-]{0,30}): (.+)$/.exec(sentence);
              return said ? (
                <span key={i} className="block">
                  <strong className="font-semibold text-slate-900 dark:text-white">{said[1]}:</strong> {said[2]}
                </span>
              ) : (
                <span key={i}>{sentence} </span>
              );
            })}
          </blockquote>
        )}

        {item.kind === "listen" ? (
          <ListenPrompt key={item.id} item={item} />
        ) : item.kind === "spot" ? null : (
          <p className={cx("mt-2 font-semibold text-slate-900 dark:text-white", item.kind === "read" ? "text-[17px]" : "text-xl leading-snug")}>
            {item.prompt}
          </p>
        )}
      </div>

      {OPTION_KINDS.has(item.kind) && item.options && (
        <div className="grid gap-2" role="radiogroup" aria-label={tr("Choices")}>
          {item.options.map((option, i) => (
            <button
              key={`${option}-${i}`}
              type="button"
              role="radio"
              aria-checked={draft.pick === i}
              disabled={locked}
              onClick={() => onDraft({ ...draft, pick: i })}
              className={optionClass(draft.pick === i, locked)}
            >
              <kbd
                className={cx(
                  "hidden sm:inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-[11px] font-bold tabular-nums",
                  draft.pick === i ? "border-indigo-400 text-indigo-700 dark:text-indigo-200" : "border-line text-slate-500",
                )}
              >
                {i + 1}
              </kbd>
              <span className={item.kind === "spell" ? "font-mono tracking-wide" : undefined}>{option}</span>
            </button>
          ))}
        </div>
      )}

      {item.kind === "spot" && item.words && (
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={tr("Words of the sentence")}>
          {item.words.map((word, i) => (
            <button
              key={i}
              type="button"
              role="radio"
              aria-checked={draft.pick === i}
              disabled={locked}
              onClick={() => onDraft({ ...draft, pick: i })}
              className={cx(
                "h-11 rounded-xl border px-3.5 text-[16px] font-medium transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500",
                draft.pick === i
                  ? "border-rose-400 bg-rose-50 text-rose-900 line-through decoration-2 dark:border-rose-400/60 dark:bg-rose-400/15 dark:text-rose-100"
                  : "border-line bg-surface text-slate-800 hover:bg-slate-50 dark:text-slate-100 dark:hover:bg-white/[0.05]",
              )}
            >
              {word}
            </button>
          ))}
        </div>
      )}

      {item.kind === "order" && item.words && (
        <div className="space-y-3">
          <div
            className="min-h-14 rounded-2xl border-2 border-dashed border-slate-300 dark:border-white/15 p-2 flex flex-wrap gap-1.5"
            aria-label={tr("Your answer")}
            aria-live="polite"
          >
            {draft.placed.length === 0 && <span className="self-center px-2 text-sm text-slate-400">{tr("Tap the words in order")}</span>}
            {draft.placed.map((wordIndex, at) => (
              <button
                key={wordIndex}
                type="button"
                disabled={locked}
                onClick={() => onDraft({ ...draft, placed: draft.placed.filter((_, p) => p !== at) })}
                className="h-10 px-3 rounded-xl bg-indigo-600 text-white text-[15px] font-medium dark:bg-indigo-500"
              >
                {item.words?.[wordIndex]}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {item.words.map((word, wordIndex) =>
              draft.placed.includes(wordIndex) ? null : (
                <button
                  key={wordIndex}
                  type="button"
                  disabled={locked}
                  onClick={() => onDraft({ ...draft, placed: [...draft.placed, wordIndex] })}
                  className="h-10 px-3 rounded-xl border border-line bg-surface text-[15px] font-medium text-slate-800 hover:bg-slate-50 dark:text-slate-100 dark:hover:bg-white/[0.05]"
                >
                  {word}
                </button>
              ),
            )}
          </div>
        </div>
      )}

      {TYPED_KINDS.has(item.kind) && (
        <input
          ref={inputRef}
          type="text"
          value={draft.typed}
          disabled={locked}
          maxLength={80}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-label={tr("Your answer")}
          placeholder={tr("Type your answer here...")}
          onChange={(e) => onDraft({ ...draft, typed: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.stopPropagation();
              onSubmit();
            }
          }}
          className="w-full h-12 px-4 rounded-2xl border border-line bg-surface text-[16px] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
        />
      )}

      {feedback && (
        <div
          role="status"
          className={cx(
            "rounded-2xl p-4 text-sm",
            feedback.correct
              ? "bg-emerald-50 text-emerald-950 dark:bg-emerald-400/10 dark:text-emerald-100"
              : "bg-rose-50 text-rose-950 dark:bg-rose-400/10 dark:text-rose-100",
          )}
        >
          <p className="font-semibold flex items-start gap-1.5">
            {feedback.correct ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" aria-hidden /> : <XCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden />}
            <span>{feedback.correct ? tr("Correct!") : feedback.correctText}</span>
          </p>
          {feedback.explanation && <p className="mt-1 opacity-90">{feedback.explanation}</p>}
        </div>
      )}
    </div>
  );
};

/** A listening question: the sentence with a gap, and buttons to hear it (it plays once by itself) */
const ListenPrompt: React.FC<{ item: PracticeExercise }> = ({ item }) => {
  const [playing, setPlaying] = useState(false);
  const supported = canSpeak();

  const play = (rate: number) => {
    if (!item.audio) return;
    setPlaying(true);
    void speak(item.audio, { rate }).then(() => setPlaying(false));
  };

  useEffect(() => {
    if (!supported || !item.audio) return;
    const t = window.setTimeout(() => {
      setPlaying(true);
      void speak(item.audio ?? "", { rate: 0.9 }).then(() => setPlaying(false));
    }, 250);
    return () => {
      window.clearTimeout(t);
      stopSpeaking();
    };
  }, [item.audio, supported]);

  return (
    <div className="mt-3 space-y-3">
      {supported ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => play(0.9)}
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-teal-600 px-4 text-sm font-semibold text-white hover:bg-teal-700 dark:bg-teal-500 dark:hover:bg-teal-600"
          >
            <Volume2 className={cx("h-4 w-4", playing && "animate-pulse")} aria-hidden /> {tr("Play again")}
          </button>
          <button
            type="button"
            onClick={() => play(0.65)}
            className="inline-flex h-11 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-white/[0.05]"
          >
            <Snail className="h-4 w-4" aria-hidden /> {tr("Slower")}
          </button>
        </div>
      ) : (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-400/10 dark:text-amber-100">
          {tr("This browser can't read aloud. Try Chrome, Edge or Safari for listening questions.")}
        </p>
      )}
      <p className="text-xl leading-snug font-semibold text-slate-900 dark:text-white">{item.prompt}</p>
    </div>
  );
};
