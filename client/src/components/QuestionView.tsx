import type { ActiveQuestionPublic, QuestionAtom, RoomPhase } from '../../../shared/types';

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
        className="max-h-[46vh] w-auto max-w-full rounded-md border border-[#2a52ad] object-contain mx-auto"
      />
    );
  }
  if (atom.type === 'audio') {
    return (
      <div className="flex flex-col items-center gap-2 w-full max-w-md mx-auto bg-[#0b1f54] border border-[#2a52ad] rounded-md p-4">
        <div className="text-slate-300 text-xs font-medium">Аудиовопрос</div>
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
        className="max-h-[48vh] w-full max-w-3xl rounded-md border border-[#2a52ad] mx-auto bg-black"
      />
    );
  }
  return (
    <p className="text-xl sm:text-3xl font-semibold text-center leading-snug text-slate-50 whitespace-pre-line">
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
  const maxTimerSec = phase === 'FINAL_QUESTION' ? 30 : 10;
  const progressPct =
    timerRemainingSec !== null ? Math.min(100, Math.max(0, (timerRemainingSec / maxTimerSec) * 100)) : 0;

  return (
    <div className="si-panel rounded-lg overflow-hidden flex flex-col min-h-[300px]">
      {timerRemainingSec !== null && timerRemainingSec >= 0 && (
        <div className="h-1 w-full bg-[#0b1f54]">
          <div
            className={`h-full transition-[width] duration-200 ${
              timerRemainingSec <= 3 ? 'bg-rose-500' : 'bg-[#facc15]'
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}

      {(question.kind === 'cat' ||
        question.kind === 'auction' ||
        (timerRemainingSec !== null && timerRemainingSec >= 0)) && (
        <div className="px-5 py-3 border-b border-[#2a52ad] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 flex-wrap">
            {question.kind === 'cat' && (
              <span className="text-xs px-2 py-0.5 rounded-md bg-[#193e99] text-amber-200 border border-[#3a66cc] font-medium">
                Кот в мешке{question.catTheme ? `: ${question.catTheme}` : ''}
              </span>
            )}
            {question.kind === 'auction' && (
              <span className="text-xs px-2 py-0.5 rounded-md bg-[#193e99] text-amber-200 border border-[#3a66cc] font-medium">
                Аукцион
              </span>
            )}
          </div>

          {timerRemainingSec !== null && timerRemainingSec >= 0 && (
            <div className="flex items-center gap-2 ml-auto">
              {timerLabel && <span className="text-xs text-slate-300">{timerLabel}</span>}
              <span
                className={`font-mono tabular-nums text-sm font-semibold px-2 py-0.5 rounded-md bg-[#0b1f54] border ${
                  timerRemainingSec <= 3
                    ? 'border-rose-500/60 text-rose-300'
                    : 'border-[#2a52ad] text-slate-200'
                }`}
              >
                {timerRemainingSec}с
              </span>
            </div>
          )}
        </div>
      )}

      <div className="flex-1 flex flex-col justify-center gap-5 p-6 sm:p-8">
        {isSpecialWaiting ? (
          <div className="text-center py-6">
            <div className="text-2xl sm:text-3xl font-bold si-gold mb-2">
              {phase === 'CAT_SELECT' ? 'Кот в мешке' : 'Вопрос-аукцион'}
            </div>
            <p className="text-sm text-slate-300">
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
        <div className="border-t border-emerald-700/70 bg-emerald-950/40 px-6 py-5 flex flex-col items-center text-center gap-1.5">
          {question.rightAnswers && question.rightAnswers.length > 0 && (
            <div className="text-2xl sm:text-3xl font-bold text-emerald-100 leading-tight">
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
            <p className="text-sm text-emerald-200/80 mt-0.5">{question.comment}</p>
          )}
        </div>
      ) : null}
    </div>
  );
}
