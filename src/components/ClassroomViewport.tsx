import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Compass,
  Footprints,
  Loader2,
  Maximize2,
  Mic,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  ClassroomScene,
  DemoTeacherState,
} from '../simulation/ClassroomScene';
import { NormalizedFaceBox } from '../hooks/useTeacherLiveSession';
import { RowAudioMetrics } from '../simulation/SpatialAudioEngine';
import { StudentAction, StudentProfile } from '../types/simulation';

interface ClassroomViewportProps {
  resetKey: string;
  proximityFeet: number;
  onProximityChange: (feet: number) => void;
  webcamProximityActive: boolean;
  onToggleWebcamProximity: (useWebcam: boolean) => void;
  hasWebcam: boolean;
  trackingLive: boolean;
  studentActions: Record<string, StudentAction>;
  focusStudentIds: string[];
  focusRow: 1 | 2 | 3;
  calmScore: number;
  studentsActive: boolean;
  onToggleStudentsActive: () => void;
  isTeacherResponding: boolean;
  onToggleTeacherResponse: () => void;
  isEvaluating: boolean;
  evalError: string | null;
  canRetryEvaluation: boolean;
  onRetryEvaluation: () => void;
  teacherStream: MediaStream | null;
  faceBox?: NormalizedFaceBox | null;
  teacherMicLevel: number;
  liveTranscript: string;
  hasFeedbackReady: boolean;
  feedbackVisible: boolean;
  onOpenFeedback: () => void;
  activeDialogueLines: Array<{ studentId: string; name: string; row: 1 | 2 | 3; line: string }>;
  audioMetrics: RowAudioMetrics;
  audioMuted: boolean;
  onToggleAudioMute: () => void;
  onInitAudio: () => void;
  onCameraPositionTick: (cameraZ: number) => void;
  onReplayStudentLine?: (line: { studentId: string; name: string; row: 1 | 2 | 3; line: string }) => void;
  students?: StudentProfile[];
  includeEmptyFocusDesk?: boolean;
  movedToFocusDeskStudentId?: string | null;
  enableDemoTeacher?: boolean;
  demoTeacherMode?: 'demo' | 'practice';
  demoTeacherState?: DemoTeacherState;
  demoTeacherQuote?: string;
  demoStepLabel?: string;
  demoTopControls?: ReactNode;
  onResetDemo?: () => void;
  onResetPractice?: () => void;
}

export function ClassroomViewport({
  resetKey,
  proximityFeet,
  onProximityChange,
  webcamProximityActive,
  onToggleWebcamProximity,
  hasWebcam,
  trackingLive,
  studentActions,
  focusStudentIds,
  focusRow,
  calmScore,
  studentsActive,
  onToggleStudentsActive,
  isTeacherResponding,
  onToggleTeacherResponse,
  isEvaluating,
  evalError,
  canRetryEvaluation,
  onRetryEvaluation,
  teacherStream,
  faceBox = null,
  teacherMicLevel,
  liveTranscript,
  hasFeedbackReady,
  feedbackVisible,
  onOpenFeedback,
  activeDialogueLines,
  audioMetrics,
  audioMuted,
  onToggleAudioMute,
  onInitAudio,
  onCameraPositionTick,
  onReplayStudentLine,
  students,
  includeEmptyFocusDesk = false,
  movedToFocusDeskStudentId = null,
  enableDemoTeacher = false,
  demoTeacherMode = 'practice',
  demoTeacherState,
  demoTeacherQuote = '',
  demoStepLabel = '',
  demoTopControls,
  onResetDemo,
  onResetPractice,
}: ClassroomViewportProps) {
  const stageWrapperRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const pipVideoRef = useRef<HTMLVideoElement | null>(null);
  const sceneRef = useRef<ClassroomScene | null>(null);
  const [webglLost, setWebglLost] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [feedbackHint, setFeedbackHint] = useState<string | null>(null);
  const hintTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (hintTimerRef.current) clearTimeout(hintTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
      requestAnimationFrame(() => sceneRef.current?.resize());
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    const raf = requestAnimationFrame(() => sceneRef.current?.resize());
    return () => cancelAnimationFrame(raf);
  }, [isFullscreen]);

  const toggleFullscreen = () => {
    const el = stageWrapperRef.current;
    if (!isFullscreen) {
      setIsFullscreen(true);
      el?.requestFullscreen?.().catch(() => {});
    } else {
      setIsFullscreen(false);
      if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      }
    }
  };

  const showTempHint = (msg: string) => {
    setFeedbackHint(msg);
    if (hintTimerRef.current) clearTimeout(hintTimerRef.current);
    hintTimerRef.current = window.setTimeout(() => setFeedbackHint(null), 4000);
  };

  const onCameraTickRef = useRef(onCameraPositionTick);
  onCameraTickRef.current = onCameraPositionTick;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const classroom = new ClassroomScene({
      container,
      students,
      includeEmptyFocusDesk,
      enableDemoTeacher,
      onWebGLContextLost: () => setWebglLost(true),
    });
    sceneRef.current = classroom;

    const syncInterval = window.setInterval(() => {
      if (sceneRef.current) {
        onCameraTickRef.current(sceneRef.current.getCurrentCameraZ());
      }
    }, 60);

    return () => {
      clearInterval(syncInterval);
      classroom.dispose();
      sceneRef.current = null;
    };
  }, [enableDemoTeacher, includeEmptyFocusDesk, students]);

  // Reset manual camera drag angle whenever scenario switches or is retried
  useEffect(() => {
    sceneRef.current?.resetCameraAngle();
  }, [resetKey]);

  // Attach shared teacher webcam stream to the side-of-screen camera window whenever camera is active
  useEffect(() => {
    const vid = pipVideoRef.current;
    if (!vid) return;
    if (teacherStream && hasWebcam) {
      if (vid.srcObject !== teacherStream) {
        vid.srcObject = teacherStream;
      }
      vid.play().catch(() => {});
    } else {
      vid.srcObject = null;
    }
  }, [teacherStream, hasWebcam, isTeacherResponding, resetKey]);

  useEffect(() => {
    sceneRef.current?.setTeacherProximityFeet(proximityFeet);
  }, [proximityFeet]);

  useEffect(() => {
    sceneRef.current?.applyStudentActions(studentActions);
  }, [studentActions]);

  useEffect(() => {
    sceneRef.current?.setFocusStudents(focusStudentIds);
  }, [focusStudentIds]);

  useEffect(() => {
    sceneRef.current?.setFocusRow(focusRow);
  }, [focusRow]);

  useEffect(() => {
    sceneRef.current?.setStudentAtFocusDesk(movedToFocusDeskStudentId);
  }, [movedToFocusDeskStudentId]);

  useEffect(() => {
    sceneRef.current?.setDemoTeacherMode(demoTeacherMode);
  }, [demoTeacherMode]);

  useEffect(() => {
    if (demoTeacherState) {
      sceneRef.current?.setDemoTeacherState(demoTeacherState);
    }
  }, [demoTeacherState]);

  const locationLabel =
    proximityFeet >= 4.0
      ? 'סטנדר קדמי'
      : proximityFeet >= 2.4
        ? 'מרכז המעבר'
        : 'השורה האחורית';

  const calmStatus =
    calmScore >= 75
      ? { label: 'קשובים ורגועים', color: 'text-emerald-800 bg-emerald-50 border-emerald-200', icon: ShieldCheck }
      : calmScore >= 48
        ? { label: 'הסחת דעת קלה', color: 'text-amber-800 bg-amber-50 border-amber-200', icon: Compass }
        : { label: 'הפרעה בשיעור', color: 'text-rose-800 bg-rose-50 border-rose-200', icon: ShieldAlert };

  const StatusIcon = calmStatus.icon;

  // Progress from front lectern (5.0 ft -> 0%) toward disrupting student (1.0 ft -> 100%)
  const walkPercent = Math.max(0, Math.min(100, Math.round(((5.0 - proximityFeet) / 4.0) * 100)));
  const trackingStatusLabel = !hasWebcam
    ? 'שליטה ידנית'
    : !webcamProximityActive
      ? 'שליטה ידנית'
      : trackingLive
        ? 'מעקב מצלמה פעיל'
        : 'מזהה פנים...';

  // In RTL, slider min is on the right (5.0 ft front) and max is on the left (1.0 ft back)
  const walkSliderValue = Math.round((6.0 - proximityFeet) * 10) / 10;

  return (
    <div
      ref={stageWrapperRef}
      dir="rtl"
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 w-screen h-screen overflow-hidden bg-[#EFE9DC]'
          : 'relative w-full h-[calc(100vh-165px)] min-h-[420px] rounded-xl overflow-hidden border border-[#DFD8CA] bg-[#EFE9DC]'
      }
      onPointerDown={onInitAudio}
    >
      {/* Isolated WebGL mount */}
      <div ref={mountRef} className="w-full h-full" />

      {/* Fallback backdrop if WebGL context is unavailable */}
      {webglLost && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#F7F5F0]">
          <img
            src="/src/assets/images/classroom_preview_backdrop_1796914747225.jpg"
            alt="תצוגת כיתה ה׳ בתלמוד תורה"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover opacity-90"
          />
          <div className="absolute bottom-6 left-6 right-6 bg-white/95 border border-[#E2DDD2] rounded-lg px-4 py-3 text-sm text-[#1C1917]">
            תצוגת התלת-ממד הושהתה. רענן את העמוד כדי לחדש את ההדמיה המרחבית.
          </div>
        </div>
      )}

      {/* Top Corner Simulation Controls + Status HUD */}
      <div className="pointer-events-none absolute top-3.5 left-3.5 right-3.5 z-10 flex flex-wrap items-start justify-between gap-2.5">
        {/* Top-Right Corner (RTL Start): Demo Controls OR Practice Controls */}
        <div className="pointer-events-auto flex flex-col gap-2 max-w-[75%]">
          {demoTeacherMode === 'demo' && demoTopControls ? (
            <>
              <div className="flex flex-wrap items-center gap-2 bg-[#FCFBF8]/95 border border-[#DFD8CA] rounded-xl p-1.5 shadow-sm">
                {demoTopControls}
                {onResetDemo && (
                  <button
                    type="button"
                    onClick={() => {
                      onInitAudio();
                      onResetDemo();
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-[#DFD8CA] bg-white hover:bg-[#F3EFE6] text-xs font-medium text-[#1C1917] transition-colors whitespace-nowrap"
                    title="אפס את ההדגמה להתחלה"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-[#1E3A8A]" />
                    <span>איפוס הדגמה</span>
                  </button>
                )}
                {onResetPractice && (
                  <button
                    type="button"
                    onClick={() => {
                      onInitAudio();
                      onResetPractice();
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-[#DFD8CA] bg-white hover:bg-[#F3EFE6] text-xs font-medium text-[#1C1917] transition-colors whitespace-nowrap"
                    title="אפס והפעל סצנת תרגול מחדש"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-emerald-700" />
                    <span>איפוס תרגול</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onInitAudio();
                    onToggleAudioMute();
                  }}
                  className="p-2 rounded-lg border border-[#DFD8CA] bg-white hover:bg-[#F3EFE6] text-[#1C1917]"
                  title={audioMuted ? 'בטל השתקה' : 'השתק קול'}
                >
                  {audioMuted ? (
                    <VolumeX className="w-3.5 h-3.5 text-rose-600" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5 text-[#1E3A8A]" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-[#DFD8CA] bg-white hover:bg-[#F3EFE6] text-xs font-medium text-[#1C1917] transition-colors whitespace-nowrap"
                  title={isFullscreen ? 'יציאה ממסך מלא' : 'הרחב כיתה למסך מלא'}
                >
                  {isFullscreen ? (
                    <>
                      <Minimize2 className="w-3.5 h-3.5 text-[#1E3A8A]" />
                      <span>יציאה ממסך מלא</span>
                    </>
                  ) : (
                    <>
                      <Maximize2 className="w-3.5 h-3.5 text-[#1E3A8A]" />
                      <span>מסך מלא</span>
                    </>
                  )}
                </button>
              </div>
              {demoStepLabel && (
                <div className="self-start bg-[#FCFBF8]/94 border border-[#DFD8CA] rounded-lg px-3 py-1.5 text-xs font-medium text-[#1C1917] shadow-sm">
                  {demoStepLabel}
                </div>
              )}
            </>
          ) : (
            <div className="flex flex-wrap items-center gap-2 bg-[#FCFBF8]/95 border border-[#DFD8CA] rounded-xl p-1.5 shadow-sm">
              {/* Button 1: Start/Stop Student Behavior & Speech */}
              <button
                type="button"
                onClick={onToggleStudentsActive}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  studentsActive
                    ? 'bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300'
                    : 'bg-[#1C1917] hover:bg-[#292524] text-white'
                }`}
              >
                {studentsActive ? (
                  <>
                    <Pause className="w-3.5 h-3.5" />
                    עצור תלמידים
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" />
                    התחל התנהגות ודיבור תלמידים
                  </>
                )}
              </button>

            {/* Button 2: Same Toggle Button — Start Teacher Response / Stop Teacher Response */}
            <button
              type="button"
              disabled={isEvaluating}
              onClick={onToggleTeacherResponse}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-60 ${
                isTeacherResponding
                  ? 'bg-rose-700 hover:bg-rose-800 text-white shadow-sm'
                  : 'bg-[#1E3A8A] hover:bg-[#172E6E] text-white'
              }`}
            >
              {isEvaluating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  מעבד תגובה...
                </>
              ) : isTeacherResponding ? (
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

            {/* Button 3: Open Feedback Button (always responsive with clear status) */}
            <button
              type="button"
              onClick={() => {
                if (hasFeedbackReady || isEvaluating || isTeacherResponding) {
                  setFeedbackHint(null);
                  onOpenFeedback();
                } else if (evalError && canRetryEvaluation) {
                  setFeedbackHint(null);
                  onRetryEvaluation();
                } else {
                  showTempHint('לחץ תחילה על ״התחל תגובת המלמד״, הגב, ואז לחץ ״סיים תגובת המלמד״.');
                }
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                isEvaluating
                  ? 'bg-sky-700 hover:bg-sky-800 text-white'
                  : hasFeedbackReady
                    ? feedbackVisible
                      ? 'bg-emerald-100 text-emerald-950 border border-emerald-300 hover:bg-emerald-200'
                      : 'bg-emerald-700 hover:bg-emerald-800 text-white shadow-sm'
                    : evalError
                      ? 'bg-amber-600 hover:bg-amber-700 text-white'
                      : isTeacherResponding
                        ? 'bg-[#EDE9E0] hover:bg-[#E2DDD2] text-[#1C1917]'
                        : 'bg-[#F3EFE6] hover:bg-[#E8E2D4] text-[#57534E]'
              }`}
              title={
                isEvaluating
                  ? 'מנתח את תגובת המלמד — לחץ לפתיחה אוטומטית כשהמשוב מוכן'
                  : hasFeedbackReady
                    ? 'הצג או הסתר את משוב המאמן על התגובה שלך'
                    : isTeacherResponding
                      ? 'סיים את התגובה ופתח מיד את המשוב מהמאמן'
                      : 'הצג משוב מהמאמן לאחר תגובת המלמד'
              }
            >
              {isEvaluating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  מכין משוב...
                </>
              ) : (
                <>
                  <ClipboardCheck className="w-3.5 h-3.5" />
                  {feedbackVisible
                    ? 'הסתר משוב'
                    : hasFeedbackReady
                      ? 'הצג משוב מהמאמן'
                      : evalError
                        ? 'נסה שוב להפיק משוב'
                        : isTeacherResponding
                          ? 'סיים ופתח משוב'
                          : 'משוב מהמאמן'}
                </>
              )}
            </button>

            {onResetDemo && (
              <button
                type="button"
                onClick={() => {
                  onInitAudio();
                  onResetDemo();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-[#DFD8CA] bg-white hover:bg-[#F3EFE6] text-xs font-medium text-[#1C1917] transition-colors whitespace-nowrap"
                title="חזור להדגמה ואפס אותה להתחלה"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#1E3A8A]" />
                <span>איפוס הדגמה</span>
              </button>
            )}

            {onResetPractice && (
              <button
                type="button"
                onClick={() => {
                  onInitAudio();
                  onResetPractice();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-[#DFD8CA] bg-white hover:bg-[#F3EFE6] text-xs font-medium text-[#1C1917] transition-colors whitespace-nowrap"
                title="אפס את סצנת התרגול להתחלה"
              >
                <RotateCcw className="w-3.5 h-3.5 text-emerald-700" />
                <span>איפוס סצנת תרגול</span>
              </button>
            )}

            <button
              type="button"
              onClick={toggleFullscreen}
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-[#DFD8CA] bg-white hover:bg-[#F3EFE6] text-xs font-medium text-[#1C1917] transition-colors whitespace-nowrap"
              title={isFullscreen ? 'יציאה ממסך מלא' : 'הרחב כיתה למסך מלא'}
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5 text-[#1E3A8A]" />
                  <span>יציאה ממסך מלא</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5 text-[#1E3A8A]" />
                  <span>מסך מלא</span>
                </>
              )}
            </button>
          </div>
          )}

          {/* Inline Error / Hint / Ready Banner directly under the corner buttons */}
          {evalError && (
            <div className="self-start flex items-center gap-2 bg-rose-50/96 border border-rose-300 text-rose-900 rounded-lg px-3 py-1.5 text-xs shadow-sm max-w-md">
              <span className="leading-snug">{evalError}</span>
              {canRetryEvaluation && (
                <button
                  type="button"
                  onClick={onRetryEvaluation}
                  className="px-2 py-0.5 rounded bg-rose-700 hover:bg-rose-800 text-white text-[11px] font-semibold shrink-0 whitespace-nowrap"
                >
                  נסה שוב
                </button>
              )}
            </div>
          )}

          {!evalError && feedbackHint && (
            <div className="self-start bg-[#1C1917]/92 text-[#FAF8F5] rounded-lg px-3 py-1.5 text-xs shadow-sm max-w-md">
              {feedbackHint}
            </div>
          )}

          {!evalError && !feedbackHint && hasFeedbackReady && !feedbackVisible && !isEvaluating && (
            <button
              type="button"
              onClick={onOpenFeedback}
              className="self-start inline-flex items-center gap-1.5 bg-emerald-50/96 hover:bg-emerald-100 border border-emerald-300 text-emerald-950 rounded-lg px-3 py-1 text-xs font-medium shadow-sm transition-colors"
            >
              <ClipboardCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              המשוב מהמאמן מוכן — לחץ כאן לצפייה
            </button>
          )}

          {/* Teacher Advancement Progress Toward Student + Proximity Readout */}
          <div className="inline-flex flex-col gap-1 self-start bg-[#FCFBF8]/94 border border-[#DFD8CA] rounded-lg px-3 py-1.5 text-[11px] text-[#57534E] min-w-[270px] shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-1.5">
                <Footprints className="w-3.5 h-3.5 text-[#1E3A8A] shrink-0" />
                <span className="font-semibold text-[#1C1917]">{locationLabel}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{proximityFeet.toFixed(1)} רגל</span>
              </div>
              <span
                className={`text-[10px] font-medium ${
                  hasWebcam && webcamProximityActive && trackingLive
                    ? 'text-emerald-800'
                    : 'text-[#78716C]'
                }`}
              >
                {trackingStatusLabel}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[10px] text-[#78716C] whitespace-nowrap">סטנדר</span>
              <div className="flex-1 h-1.5 rounded-full bg-[#E6E1D6] overflow-hidden">
                <div
                  className="h-full bg-[#1E3A8A] transition-all duration-150"
                  style={{ width: `${Math.max(4, walkPercent)}%` }}
                />
              </div>
              <span className="text-[10px] font-semibold text-[#1E3A8A] whitespace-nowrap font-mono tabular-nums">
                אל התלמיד {walkPercent}%
              </span>
            </div>
          </div>
        </div>

        {/* Top-Left Corner (RTL End): Calm Score + Live Teacher Camera PiP when Responding */}
        <div className="pointer-events-auto flex flex-col items-end gap-2">
          <div
            className={`flex items-center gap-2 border rounded-lg px-3 py-1.5 text-xs font-medium shadow-sm ${calmStatus.color}`}
          >
            <StatusIcon className="w-3.5 h-3.5 shrink-0" />
            <span>{studentsActive ? calmStatus.label : 'ממתין להפעלה'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums font-semibold" dir="ltr">
              {calmScore}/100
            </span>
          </div>

          {/* Compact Side-of-Classroom Teacher Camera Window + Live Mic Meter */}
          {(hasWebcam || isTeacherResponding) && (
            <div
              className={`w-28 rounded-lg overflow-hidden bg-[#1C1917] border-2 shadow-lg ${
                isTeacherResponding ? 'border-rose-500' : 'border-[#DFD8CA]/80'
              }`}
            >
              <div className="relative aspect-video bg-black">
                {teacherStream && hasWebcam ? (
                  <video
                    ref={pipVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className="w-full h-full object-cover scale-x-[-1]"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-[10px] text-white/80 px-1.5 text-center">
                    מצלמה כבויה
                  </div>
                )}
                {teacherStream && hasWebcam && faceBox && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute border border-emerald-400/90 rounded transition-all duration-100"
                    style={{
                      left: `${Math.max(0, (1 - faceBox.x - faceBox.width) * 100)}%`,
                      top: `${Math.max(0, faceBox.y * 100)}%`,
                      width: `${Math.min(100, faceBox.width * 100)}%`,
                      height: `${Math.min(100, faceBox.height * 100)}%`,
                    }}
                  />
                )}
                {isTeacherResponding && (
                  <div className="absolute top-1 right-1 bg-rose-700 text-white text-[9px] font-semibold px-1 py-0.5 rounded">
                    חי
                  </div>
                )}
              </div>
              {isTeacherResponding && (
                <div className="px-2 py-1 bg-[#1C1917] text-white space-y-0.5">
                  <div className="flex items-center justify-between text-[9px] text-white/80">
                    <span>קול</span>
                    <span className="font-mono tabular-nums">{Math.round(teacherMicLevel * 100)}%</span>
                  </div>
                  <div className="h-1 w-full rounded-full bg-white/15 overflow-hidden">
                    <div
                      className="h-full bg-emerald-400 transition-all duration-75"
                      style={{ width: `${Math.max(4, Math.round(teacherMicLevel * 100))}%` }}
                    />
                  </div>
                  {liveTranscript && (
                    <p className="text-[9px] text-amber-200 line-clamp-2 pt-0.5 leading-snug">
                      ״{liveTranscript}״
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Model Teacher Demo Speech Subtitle */}
      {demoTeacherMode === 'demo' && demoTeacherQuote && (
        <div className="pointer-events-none absolute left-4 right-4 bottom-[188px] z-10 flex justify-center">
          <div className="max-w-xl bg-[#1E3A8A]/95 text-white text-xs sm:text-sm font-medium px-4 py-2 rounded-xl border border-white/25 shadow-md text-center">
            <span className="text-amber-200 font-semibold ml-1.5">המלמד אומר:</span>
            ״{demoTeacherQuote}״
          </div>
        </div>
      )}

      {/* Active Student Dialogue Captions (only shown once students are active or after response) */}
      {studentsActive && activeDialogueLines.length > 0 && !isTeacherResponding && (
        <div className="pointer-events-none absolute left-4 right-4 bottom-[132px] z-10 flex flex-col items-center gap-1.5">
          {activeDialogueLines.slice(0, 2).map((item, idx) => (
            <button
              key={`${item.studentId}-${idx}`}
              type="button"
              onClick={() => onReplayStudentLine?.(item)}
              title="השמע שוב את דברי התלמיד בשמע מרחבי"
              className="pointer-events-auto max-w-xl bg-[#1C1917]/90 hover:bg-[#1C1917] text-[#FAF8F5] text-xs px-3.5 py-2 rounded-lg border border-white/15 shadow-sm transition-colors text-right flex items-center gap-2"
            >
              <Volume2 className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span>
                <strong className="font-semibold text-amber-200">
                  {item.name} (שורה {item.row}):
                </strong>{' '}
                ״{item.line}״
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Calm waiting hint before user clicks Start Students */}
      {demoTeacherMode !== 'demo' && !studentsActive && !isTeacherResponding && (
        <div className="pointer-events-none absolute left-4 right-4 bottom-[136px] z-10 flex justify-center">
          <div className="bg-[#1C1917]/88 text-[#FAF8F5] text-xs px-4 py-2 rounded-lg border border-white/15 shadow-sm">
            לחץ על <strong>״התחל התנהגות ודיבור תלמידים״</strong> בפינה העליונה כדי להפעיל את התרחיש
          </div>
        </div>
      )}

      {/* Collapsible Bottom Control Dock */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 w-[min(94%,780px)] flex flex-col items-center">
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          className="mb-1.5 inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#FCFBF8]/95 border border-[#DFD8CA] text-[11px] font-medium text-[#44403C] hover:text-[#1C1917] shadow-sm transition-colors whitespace-nowrap"
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              הצג פקדים
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              הסתר פקדים
            </>
          )}
        </button>

        {!dockCollapsed && (
          <div className="w-full bg-[#FCFBF8]/95 border border-[#DFD8CA] rounded-xl px-4 py-3 shadow-md grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
            {/* Proximity Walk Slider */}
            <div className="md:col-span-7 flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#1C1917] whitespace-nowrap">
                  מיקום בכיתה ({proximityFeet.toFixed(1)} רגל)
                </span>
                <div className="flex items-center gap-1.5">
                  {hasWebcam && (
                    <button
                      type="button"
                      onClick={() => onToggleWebcamProximity(!webcamProximityActive)}
                      className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                        webcamProximityActive
                          ? 'bg-[#1E3A8A] text-white'
                          : 'bg-[#EDE9E0] text-[#44403C] hover:bg-[#E2DDD2]'
                      }`}
                    >
                      {webcamProximityActive ? 'מעקב מצלמה פעיל' : 'שליטה ידנית'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onToggleWebcamProximity(false);
                      onProximityChange(5.0);
                    }}
                    className="px-2 py-0.5 rounded bg-[#EDE9E0] hover:bg-[#E2DDD2] text-[11px] font-medium text-[#44403C] whitespace-nowrap"
                  >
                    קדימה (5 רגל)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onToggleWebcamProximity(false);
                      onProximityChange(1.4);
                    }}
                    className="px-2 py-0.5 rounded bg-[#EDE9E0] hover:bg-[#E2DDD2] text-[11px] font-medium text-[#44403C] whitespace-nowrap"
                  >
                    שורה אחורית
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <span className="text-[11px] text-[#78716C] whitespace-nowrap">קדימה (5 רגל)</span>
                <input
                  type="range"
                  aria-label="מרחק המלמד מהמחשב ברגל"
                  min={1.0}
                  max={5.0}
                  step={0.1}
                  value={walkSliderValue}
                  onChange={(e) => {
                    onInitAudio();
                    onToggleWebcamProximity(false);
                    const nextFeet = Math.round((6.0 - Number(e.target.value)) * 10) / 10;
                    onProximityChange(nextFeet);
                  }}
                  className="w-full accent-[#1E3A8A] cursor-pointer"
                />
                <span className="text-[11px] text-[#78716C] whitespace-nowrap">אחורה (1 רגל)</span>
              </div>
            </div>

            {/* Dynamic Spatial Audio Balance & Camera Reset */}
            <div className="md:col-span-5 flex items-center justify-between gap-3 md:border-r md:border-[#E5E0D5] md:pr-3">
              <div className="flex-1">
                <div className="text-[11px] font-medium text-[#57534E] mb-1">
                  עוצמת שמע מרחבי לפי שורה
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-[10px] text-[#57534E]">
                  <div>
                    <div className="flex justify-between">
                      <span>שורה 1</span>
                      <span className="font-mono tabular-nums">{Math.round(audioMetrics.row1Db * 100)}%</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[#E6E1D6] overflow-hidden mt-0.5">
                      <div
                        className="h-full bg-[#1E3A8A] transition-all duration-150"
                        style={{ width: `${Math.round(audioMetrics.row1Db * 100)}%` }}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between">
                      <span>שורה 2</span>
                      <span className="font-mono tabular-nums">{Math.round(audioMetrics.row2Db * 100)}%</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[#E6E1D6] overflow-hidden mt-0.5">
                      <div
                        className="h-full bg-[#1E3A8A] transition-all duration-150"
                        style={{ width: `${Math.round(audioMetrics.row2Db * 100)}%` }}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between">
                      <span>שורה 3</span>
                      <span className="font-mono tabular-nums">{Math.round(audioMetrics.row3Db * 100)}%</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[#E6E1D6] overflow-hidden mt-0.5">
                      <div
                        className="h-full bg-[#B45309] transition-all duration-150"
                        style={{ width: `${Math.round(audioMetrics.row3Db * 100)}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    onInitAudio();
                    onToggleAudioMute();
                  }}
                  aria-label={audioMuted ? 'בטל השתקה לשמע הכיתה' : 'השתק את שמע הכיתה'}
                  className="p-2 rounded-lg border border-[#DFD8CA] bg-white hover:bg-[#F3EFE6] text-[#1C1917] transition-colors"
                  title={audioMuted ? 'בטל השתקת שמע' : 'השתק שמע כיתה'}
                >
                  {audioMuted ? <VolumeX className="w-4 h-4 text-rose-600" /> : <Volume2 className="w-4 h-4 text-[#1E3A8A]" />}
                </button>
                <button
                  type="button"
                  onClick={() => sceneRef.current?.resetCameraAngle()}
                  aria-label="אפס זווית מבט"
                  className="p-2 rounded-lg border border-[#DFD8CA] bg-white hover:bg-[#F3EFE6] text-[#1C1917] transition-colors"
                  title="אפס זווית מצלמה"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
