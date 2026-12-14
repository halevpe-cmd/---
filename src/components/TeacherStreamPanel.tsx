import {
  Camera,
  CameraOff,
  Crosshair,
  Headphones,
  Loader2,
  Mic,
  RefreshCw,
  Send,
  Square,
} from 'lucide-react';

import { NormalizedFaceBox } from '../hooks/useTeacherLiveSession';

interface TeacherStreamPanelProps {
  resetKey: string;
  stream: MediaStream | null;
  cameraActive: boolean;
  trackingLive: boolean;
  detectorReady: boolean;
  faceBox: NormalizedFaceBox | null;
  webcamProximityActive: boolean;
  cameraError: string | null;
  calibrationMessage: string | null;
  isResponding: boolean;
  isEvaluating: boolean;
  proximityFeet: number;
  micLevel: number;
  hearSelf: boolean;
  onToggleHearSelf: (v: boolean) => void;
  messageText: string;
  onMessageTextChange: (v: string) => void;
  onStartStream: () => void;
  onStopStream: () => void;
  onRestartStream: () => void;
  onToggleTeacherResponse: () => void;
  onSendTyped: () => void;
  onCalibrateFar: () => void;
  onCalibrateNear: () => void;
}

export function TeacherStreamPanel({
  cameraActive,
  trackingLive,
  detectorReady,
  webcamProximityActive,
  cameraError,
  calibrationMessage,
  isResponding,
  isEvaluating,
  proximityFeet,
  micLevel,
  hearSelf,
  onToggleHearSelf,
  messageText,
  onMessageTextChange,
  onStartStream,
  onStopStream,
  onRestartStream,
  onToggleTeacherResponse,
  onSendTyped,
  onCalibrateFar,
  onCalibrateNear,
}: TeacherStreamPanelProps) {
  const walkPercent = Math.max(0, Math.min(100, Math.round(((5.0 - proximityFeet) / 4.0) * 100)));
  const trackingNote = !webcamProximityActive
    ? 'מצב ידני'
    : !detectorReady
      ? 'טוען זיהוי פנים...'
      : trackingLive
        ? 'פנים מזוהות'
        : 'התמקם מול המצלמה';

  return (
    <section className="bg-white border border-[#E2DDD2] rounded-xl p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-[#1C1917] font-display">
            שמע ושליטה במצלמה
          </h2>
          <p className="text-[11px] text-[#57534E] truncate">
            חלונית המצלמה הקטנה מוצגת בצד מסך הכיתה
          </p>
        </div>

        {!cameraActive ? (
          <button
            type="button"
            onClick={onStartStream}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1E3A8A] hover:bg-[#172E6E] text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <Camera className="w-3.5 h-3.5" />
            הפעל מצלמה
          </button>
        ) : (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onRestartStream}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#DFD8CA] bg-white hover:bg-[#F3EFE6] text-[#1C1917] text-[11px] font-medium transition-colors whitespace-nowrap"
              title="אתחל מחדש את המצלמה אם התמונה נתקעה"
            >
              <RefreshCw className="w-3 h-3" />
              רענן
            </button>
            <button
              type="button"
              onClick={onStopStream}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#DFD8CA] bg-[#F7F5F0] hover:bg-[#EDE9E0] text-[#1C1917] text-[11px] font-medium transition-colors whitespace-nowrap"
            >
              <CameraOff className="w-3 h-3" />
              כבה
            </button>
          </div>
        )}
      </div>

      {/* Proximity Calibration & Live Mic Strip (self-camera window lives on side of classroom screen) */}
      <div className="bg-[#FAF8F4] border border-[#E5E0D5] rounded-lg p-2 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
          <span className="font-mono tabular-nums font-semibold text-[#1C1917]">
            {proximityFeet.toFixed(1)} רגל ({walkPercent}% אל התלמיד)
          </span>
          <span className={webcamProximityActive && trackingLive ? 'text-emerald-700 font-medium' : 'text-[#78716C]'}>
            {trackingNote}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={onCalibrateFar}
            disabled={!cameraActive}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-[#DFD8CA] hover:bg-[#F3EFE6] disabled:opacity-45 text-[11px] font-medium text-[#1C1917] transition-colors whitespace-nowrap"
            title="כייל את המיקום הנוכחי כמושב קדמי (5 רגל)"
          >
            <Crosshair className="w-3 h-3" />
            כיול 5 רגל
          </button>
          <button
            type="button"
            onClick={onCalibrateNear}
            disabled={!cameraActive}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-[#DFD8CA] hover:bg-[#F3EFE6] disabled:opacity-45 text-[11px] font-medium text-[#1C1917] transition-colors whitespace-nowrap"
            title="התקרב למסך וכייל את המיקום הקרוב כסוף הכיתה"
          >
            כיול קרוב
          </button>
          <button
            type="button"
            onClick={() => onToggleHearSelf(!hearSelf)}
            disabled={!cameraActive}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border transition-colors whitespace-nowrap disabled:opacity-45 ${
              hearSelf
                ? 'bg-[#1E3A8A] text-white border-[#1E3A8A]'
                : 'bg-white text-[#44403C] border-[#DFD8CA] hover:bg-[#F3EFE6]'
            }`}
            title="השמעה עצמית ברמקולים/אוזניות בזמן התגובה"
          >
            <Headphones className="w-3 h-3" />
            {hearSelf ? 'שמע פעיל' : 'שמע עצמי'}
          </button>
        </div>

        {/* Live Mic Meter */}
        <div className="flex items-center gap-2 text-[10px] text-[#57534E]">
          <span>מיקרופון</span>
          <div className="flex-1 h-1.5 rounded-full bg-[#E6E1D6] overflow-hidden">
            <div
              className={`h-full transition-all duration-75 ${
                isResponding ? 'bg-rose-600' : 'bg-[#1E3A8A]'
              }`}
              style={{ width: `${Math.max(3, Math.round(micLevel * 100))}%` }}
            />
          </div>
          <span className="font-mono tabular-nums">{Math.round(micLevel * 100)}%</span>
        </div>
      </div>

      {calibrationMessage && (
        <div className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-[11px] text-sky-900">
          {calibrationMessage}
        </div>
      )}

      {cameraError && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
          {cameraError}
        </div>
      )}

      {/* Teacher Speech Transcript / Optional Typed Response */}
      <div className="space-y-2.5">
        <textarea
          rows={2}
          value={messageText}
          onChange={(e) => onMessageTextChange(e.target.value)}
          placeholder="דבריך בזמן השידור מופיעים כאן אוטומטית — או שתוכל להקליד תגובה ידנית..."
          className="w-full rounded-lg border border-[#DFD8CA] bg-[#FCFBF8] px-3 py-2 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/25 focus:border-[#1E3A8A]"
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={isEvaluating}
            onClick={onToggleTeacherResponse}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-50 ${
              isResponding
                ? 'bg-rose-700 hover:bg-rose-800 text-white'
                : 'bg-[#1E3A8A] hover:bg-[#172E6E] text-white'
            }`}
          >
            {isResponding ? (
              <>
                <Square className="w-3.5 h-3.5" />
                סיים תגובת המלמד
              </>
            ) : (
              <>
                <Mic className="w-3.5 h-3.5" />
                התחל תגובת המלמד
              </>
            )}
          </button>

          <button
            type="button"
            disabled={isEvaluating || isResponding || (!messageText.trim() && !cameraActive)}
            onClick={onSendTyped}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#DFD8CA] bg-[#F7F5F0] hover:bg-[#EDE9E0] disabled:opacity-50 text-[#1C1917] text-xs font-medium transition-colors whitespace-nowrap"
          >
            {isEvaluating ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                מנתח תגובה...
              </>
            ) : (
              <>
                <Send className="w-3.5 h-3.5" />
                שלח טקסט לכיתה
              </>
            )}
          </button>
        </div>

        {/* Quick Practice Presets */}
        <div className="pt-2 border-t border-[#EEEAE0] flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-[#78716C]">דוגמאות מהירות:</span>
          <button
            type="button"
            onClick={() =>
              onMessageTextChange(
                'חמודים, אני שמח לראות את הערנות שלכם היום בשיעור חומש. בואו נחזיר כולנו עיניים לתוך הספר כדי שכולם ישמעו את הרש״י היטב.'
              )
            }
            className="px-2 py-1 rounded bg-[#F3EFE6] hover:bg-[#E8E2D4] text-[#44403C] transition-colors"
          >
            הכוונה רגועה ומכבדת
          </button>
          <button
            type="button"
            onClick={() =>
              onMessageTextChange(
                'שקט מיד! למה אתם תמיד הורסים את השיעור?! אתם רוצים לצאת החוצה עכשיו?'
              )
            }
            className="px-2 py-1 rounded bg-[#F3EFE6] hover:bg-[#E8E2D4] text-[#44403C] transition-colors"
          >
            נזיפה תקיפה מדי
          </button>
        </div>
      </div>
    </section>
  );
}
