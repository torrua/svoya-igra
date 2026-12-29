import type { ActiveQuestionPublic, QuestionAtom, RoomPhase } from '../../../shared/types';
import { Sparkles, Volume2 } from 'lucide-react';

interface QuestionViewProps {
  question: ActiveQuestionPublic;
  phase: RoomPhase;
  showAnswer: boolean;
  timerRemainingSec: number | null;
  timerLabel: string | null;
}

function AtomRenderer({ atom }: { atom: QuestionAtom }) {
  if (atom.type === 'image') {
    return (
      <img
        src={atom.content}
        alt="Изображение к вопросу"
        className="max-h-[46vh] w-auto max-w-full rounded-xl border border-amber-300/30 shadow-lg object-contain mx-auto"
      />
    );
  }
  if (atom.type === 'audio') {
    return (
      <div className="flex flex-col items-center gap-2 w-full max-w-md mx-auto bg-slate-950/40 border border-amber-300/25 rounded-xl p-4">
        <div className="flex items-center gap-2 text-amber-300 text-sm font-medium">
          <Volume2 className="w-4 h-4" />
          Аудиовопрос
        </div>
        <audio src={atom.content} controls autoPlay className="w-full" />
      </div>
    );
  }
  if (atom.type === 'video') {
    return (
      <video
        src={atom.content}
        controls
        autoPlay
        playsInline
        className="max-h-[48vh] w-full max-w-3xl rounded-xl border border-amber-300/30 shadow-lg mx-auto bg-black"
      />
    );
  }
  return (
    <p className="text-xl sm:text-3xl font-semibold text-center leading-snug text-white whitespace-pre-line">
      {atom.content}
    </p>
  );
}

export function QuestionView({
  question,
  phase,
  showAnswer,
  timerRemainingSec,
  timerLabel,
}: QuestionViewProps) {
  const isSpecialWaiting = phase === 'CAT_SELECT' || phase === 'AUCTION';

  return (
    <div className="si-panel rounded-2xl p-5 sm:p-8 flex flex-col gap-5 min-h-[320px] justify-between">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-300/20 pb-3">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs uppercase tracking-wider px-2.5 py-1 rounded-full bg-amber-400/15 text-amber-300 border border-amber-400/30 font-semibold">
            {question.themeName}
          </span>
          <span className="si-gold text-xl font-extrabold">{question.price}</span>
          {question.kind === 'cat' && (
            <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full bg-purple-500/20 text-purple-200 border border-purple-400/40 font-semibold">
              <Sparkles className="w-3.5 h-3.5" />
              Кот в мешке{question.catTheme ? `: ${question.catTheme}` : ''}
            </span>
          )}
          {question.kind === 'auction' && (
            <span className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full bg-orange-500/20 text-orange-200 border border-orange-400/40 font-semibold">
              Аукцион
            </span>
          )}
        </div>

        {timerRemainingSec !== null && timerRemainingSec >= 0 && (
          <div className="flex items-center gap-2">
            {timerLabel && <span className="text-xs text-slate-300">{timerLabel}</span>}
            <span className="font-mono text-lg font-bold px-2.5 py-0.5 rounded-lg bg-slate-950/60 border border-amber-300/40 text-amber-300 min-w-[3rem] text-center">
              {timerRemainingSec}с
            </span>
          </div>
        )}
      </div>

      <div className="flex-1 flex flex-col justify-center gap-5 py-2">
        {isSpecialWaiting ? (
          <div className="text-center py-8">
            <div className="text-3xl sm:text-4xl font-extrabold si-gold mb-2">
              {phase === 'CAT_SELECT' ? 'КОТ В МЕШКЕ' : 'ВОПРОС-АУКЦИОН'}
            </div>
            <p className="text-slate-300">
              {phase === 'CAT_SELECT'
                ? 'Ведущий назначает игрока и стоимость вопроса.'
                : 'Ведущий назначает победителя торгов и ставку.'}
            </p>
          </div>
        ) : (
          question.scenario.map((atom, idx) => <AtomRenderer key={idx} atom={atom} />)
        )}
      </div>

      {showAnswer && (question.rightAnswers?.length || question.answer?.length) ? (
        <div className="mt-2 pt-4 border-t border-emerald-400/30 bg-emerald-950/30 rounded-xl p-4 flex flex-col gap-2">
          <div className="text-xs uppercase tracking-wider text-emerald-300 font-bold">
            Ответ
          </div>
          {question.rightAnswers && question.rightAnswers.length > 0 && (
            <div className="text-lg sm:text-xl font-bold text-emerald-100">
              {question.rightAnswers.join(' / ')}
            </div>
          )}
          {question.answer && question.answer.length > 0 && (
            <div className="flex flex-col gap-3 mt-1">
              {question.answer.map((a, idx) => (
                <AtomRenderer key={idx} atom={a} />
              ))}
            </div>
          )}
          {question.comment && (
            <p className="text-xs text-slate-300 mt-1">{question.comment}</p>
          )}
        </div>
      ) : null}
    </div>
  );
}
