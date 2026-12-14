import {
  AlertTriangle,
  ArrowLeft,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  MessageSquareText,
  Mic,
  PersonStanding,
  Volume2,
} from 'lucide-react';
import { CoachingFeedback, TurnLogEntry } from '../types/simulation';

interface CoachingPanelProps {
  latestCoaching: CoachingFeedback | null;
  feedbackVisible: boolean;
  onToggleFeedbackVisible: () => void;
  turnHistory: TurnLogEntry[];
  onPlayCoachAudio: (text: string) => void;
  isPlayingCoachAudio: boolean;
  onNextScenario: () => void;
  calmScore: number;
  nextActionLabel?: string;
}

const QUALITY_BADGES = {
  excellent: {
    label: 'נוכחות וסמכות מצוינת',
    classes: 'text-emerald-800 bg-emerald-50 border-emerald-200',
    icon: Award,
  },
  effective: {
    label: 'הנהגה יעילה',
    classes: 'text-sky-800 bg-sky-50 border-sky-200',
    icon: CheckCircle2,
  },
  mixed: {
    label: 'מסר מעורב',
    classes: 'text-amber-800 bg-amber-50 border-amber-200',
    icon: AlertTriangle,
  },
  poor: {
    label: 'החמרת ההפרעה',
    classes: 'text-rose-800 bg-rose-50 border-rose-200',
    icon: AlertTriangle,
  },
};

export function CoachingPanel({
  latestCoaching,
  feedbackVisible,
  onToggleFeedbackVisible,
  turnHistory,
  onPlayCoachAudio,
  isPlayingCoachAudio,
  onNextScenario,
  calmScore,
  nextActionLabel = 'עבור לתרחיש הבא',
}: CoachingPanelProps) {
  if (!latestCoaching) {
    return (
      <section className="bg-white border border-[#E2DDD2] rounded-xl p-3">
        <div className="flex items-center justify-between gap-2 mb-1">
          <h2 className="text-sm font-semibold text-[#1C1917] font-display">
            משוב ופידבק מהמאמן
          </h2>
          <span className="text-[11px] text-[#78716C]">ממתין לתגובה</span>
        </div>
        <p className="text-xs text-[#57534E] leading-relaxed">
          לחץ <strong>״התחל תגובה״</strong>, דבר או בצע סימן יד, סיים והקלק <strong>״הצג משוב״</strong> לקבלת פידבק על המילים, הטון, שפת הגוף והבעת הפנים.
        </p>
      </section>
    );
  }

  // Feedback is ready — user clicks dedicated button to reveal full coaching details
  if (!feedbackVisible) {
    return (
      <section className="bg-white border border-emerald-300 rounded-xl p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-[#1C1917] font-display">
              הפידבק מהמאמן מוכן לצפייה
            </h2>
            <p className="text-xs text-[#57534E] truncate mt-0.5">
              {latestCoaching.classResponseSummary}
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleFeedbackVisible}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            הצג משוב מלא
          </button>
        </div>
      </section>
    );
  }

  const badge = QUALITY_BADGES[latestCoaching.disciplineQuality];
  const BadgeIcon = badge.icon;

  const fullAudioSummary = `${latestCoaching.positiveFeedback} ${latestCoaching.textAndWords} ${latestCoaching.bodyLanguageAndPosture}`;

  return (
    <section className="bg-white border border-[#E2DDD2] rounded-xl p-3.5 space-y-3 max-h-[340px] overflow-y-auto">
      {/* Header & Quality Status */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#1C1917] font-display">
            משוב ופידבק מהמאמן
          </h2>
          <p className="text-xs text-[#57534E] mt-0.5">
            {latestCoaching.classResponseSummary}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium ${badge.classes}`}
          >
            <BadgeIcon className="w-3.5 h-3.5" />
            {badge.label}
          </span>
          <button
            type="button"
            disabled={isPlayingCoachAudio}
            onClick={() => onPlayCoachAudio(fullAudioSummary)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#DFD8CA] bg-[#F7F5F0] hover:bg-[#EDE9E0] text-xs font-medium text-[#1C1917] disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <Volume2 className="w-3.5 h-3.5 text-[#1E3A8A]" />
            {isPlayingCoachAudio ? 'משמיע...' : 'השמע משוב'}
          </button>
          <button
            type="button"
            onClick={onToggleFeedbackVisible}
            className="px-2.5 py-1 rounded-md border border-[#DFD8CA] bg-white hover:bg-[#F3EFE6] text-xs font-medium text-[#57534E] transition-colors whitespace-nowrap"
          >
            הסתר
          </button>
        </div>
      </div>

      {/* Positive Feedback Highlight */}
      <div className="rounded-lg bg-[#F4F8F5] border border-[#D4E6D8] px-4 py-3">
        <div className="text-xs font-semibold text-emerald-900 mb-1">
          משוב חיובי · מה עבד מצוין
        </div>
        <p className="text-sm text-[#1C1917] leading-relaxed">
          {latestCoaching.positiveFeedback}
        </p>
      </div>

      {/* 4 Coaching Dimensions */}
      <div className="divide-y divide-[#EEEAE0]">
        <div className="py-3 first:pt-0">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#1C1917] mb-1">
            <MessageSquareText className="w-3.5 h-3.5 text-[#1E3A8A]" />
            ניסוח ומילים
          </div>
          <p className="text-sm text-[#44403C] leading-relaxed">
            {latestCoaching.textAndWords}
          </p>
        </div>

        <div className="py-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#1C1917] mb-1">
            <Mic className="w-3.5 h-3.5 text-[#1E3A8A]" />
            טון דיבור וקול
          </div>
          <p className="text-sm text-[#44403C] leading-relaxed">
            {latestCoaching.toneAndVoice}
          </p>
        </div>

        <div className="py-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#1C1917] mb-1">
            <PersonStanding className="w-3.5 h-3.5 text-[#1E3A8A]" />
            שפת גוף, יציבה וקרבה לתלמידים
          </div>
          <p className="text-sm text-[#44403C] leading-relaxed">
            {latestCoaching.bodyLanguageAndPosture}
          </p>
        </div>

        <div className="py-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#1C1917] mb-1">
            <Eye className="w-3.5 h-3.5 text-[#1E3A8A]" />
            הבעת פנים וקשר עין
          </div>
          <p className="text-sm text-[#44403C] leading-relaxed">
            {latestCoaching.facialExpression}
          </p>
        </div>

        <div className="pt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-[#B45309] mb-1">
              הצעד הבא המומלץ
            </div>
            <p className="text-sm text-[#1C1917] font-medium leading-relaxed">
              {latestCoaching.nextStepPrompt}
            </p>
          </div>
          <button
            type="button"
            onClick={onNextScenario}
            className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              calmScore >= 72
                ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                : 'bg-[#EDE9E0] hover:bg-[#E2DDD2] text-[#1C1917]'
            }`}
          >
            {nextActionLabel}
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Session History */}
      {turnHistory.length > 0 && (
        <div className="pt-4 border-t border-[#E5E0D5]">
          <h3 className="text-xs font-semibold text-[#57534E] mb-2.5">
            מהלך השיעור האחרון ({turnHistory.length})
          </h3>
          <div className="space-y-2 max-h-48 overflow-y-auto pl-1">
            {turnHistory.slice().reverse().map((turn) => (
              <div
                key={turn.id}
                className="text-xs bg-[#FAF8F4] border border-[#EAE5DA] rounded-lg px-3 py-2"
              >
                <div className="flex items-center justify-between gap-2 text-[#57534E] mb-1">
                  <span>
                    {turn.timestamp} · {turn.proximityFeet.toFixed(1)} רגל
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-[#1C1917]" dir="ltr">
                    {turn.calmScore}/100
                  </span>
                </div>
                <div className="text-[#1C1917] font-medium">״{turn.teacherText}״</div>
                <div className="text-[#57534E] mt-0.5">{turn.classResponseSummary}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
