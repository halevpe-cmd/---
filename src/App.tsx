import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, BookOpen, CalendarRange, Layers, RefreshCw } from 'lucide-react';
import { ClassroomViewport } from './components/ClassroomViewport';
import { CoachingPanel } from './components/CoachingPanel';
import { LessonFlowPracticeModule } from './components/LessonFlowPracticeModule';
import { TeacherStreamPanel } from './components/TeacherStreamPanel';
import { TwoWeekProgramModule } from './components/TwoWeekProgramModule';
import { CLASSROOM_STUDENTS, SIMULATION_SCENARIOS } from './data/scenarios';
import {
  TeacherSubmissionPayload,
  useTeacherLiveSession,
} from './hooks/useTeacherLiveSession';
import { RowAudioMetrics, SpatialAudioEngine } from './simulation/SpatialAudioEngine';
import {
  CoachingFeedback,
  EvaluationResponse,
  SimulationScenario,
  StudentAction,
  TurnLogEntry,
} from './types/simulation';

const CALM_IDLE_ACTIONS: Record<string, StudentAction> = Object.fromEntries(
  CLASSROOM_STUDENTS.map((s) => [s.id, 'attentive'])
);

export default function App() {
  const [activeModule, setActiveModule] = useState<'discipline' | 'two-week' | 'lesson-flow'>(
    'discipline'
  );
  const [selectedScenario, setSelectedScenario] = useState<SimulationScenario>(
    SIMULATION_SCENARIOS[0]
  );
  const [resetNonce, setResetNonce] = useState<number>(0);
  const [proximityFeet, setProximityFeet] = useState<number>(5.0);
  const [webcamProximityActive, setWebcamProximityActive] = useState<boolean>(true);
  const resetKey = `${selectedScenario.id}-${resetNonce}`;

  // Students start calm & silent until the user presses "התחל התנהגות ודיבור תלמידים"
  const [studentsActive, setStudentsActive] = useState<boolean>(false);
  const [studentActions, setStudentActions] = useState<Record<string, StudentAction>>(
    CALM_IDLE_ACTIONS
  );
  const [calmScore, setCalmScore] = useState<number>(SIMULATION_SCENARIOS[0].initialCalm);
  const [activeDialogueLines, setActiveDialogueLines] = useState(
    SIMULATION_SCENARIOS[0].openingLines
  );
  const [latestCoaching, setLatestCoaching] = useState<CoachingFeedback | null>(null);
  const [feedbackVisible, setFeedbackVisible] = useState<boolean>(false);
  const [turnHistory, setTurnHistory] = useState<TurnLogEntry[]>([]);

  const [isEvaluating, setIsEvaluating] = useState<boolean>(false);
  const [evalError, setEvalError] = useState<string | null>(null);

  const audioEngineRef = useRef<SpatialAudioEngine | null>(null);
  const evalAbortRef = useRef<AbortController | null>(null);
  const openingRunIdRef = useRef<number>(0);
  const lastSubmissionRef = useRef<TeacherSubmissionPayload | null>(null);
  const pendingOpenFeedbackRef = useRef<boolean>(false);
  const ttsCacheRef = useRef<Map<string, string>>(new Map());
  const ttsQuotaBlockedUntilRef = useRef<number>(0);
  const lastAudioPctRef = useRef<{ r1: number; r2: number; r3: number }>({
    r1: 75,
    r2: 35,
    r3: 14,
  });

  const [audioMuted, setAudioMuted] = useState<boolean>(false);
  const [audioMetrics, setAudioMetrics] = useState<RowAudioMetrics>({
    row1Db: 0.75,
    row2Db: 0.35,
    row3Db: 0.14,
  });
  const [isPlayingCoachAudio, setIsPlayingCoachAudio] = useState<boolean>(false);

  useEffect(() => {
    const engine = new SpatialAudioEngine();
    engine.setStudentActions(CALM_IDLE_ACTIONS);
    engine.setAmbientActive(false);
    audioEngineRef.current = engine;

    return () => {
      evalAbortRef.current?.abort();
      engine.dispose();
      audioEngineRef.current = null;
    };
  }, []);

  useEffect(() => {
    audioEngineRef.current?.setStudentActions(studentActions);
  }, [studentActions]);

  useEffect(() => {
    audioEngineRef.current?.setAmbientActive(studentsActive);
  }, [studentsActive]);

  const handleInitAudio = useCallback(() => {
    audioEngineRef.current?.init().catch(() => {});
  }, []);

  const handleToggleAudioMute = useCallback(() => {
    const engine = audioEngineRef.current;
    if (!engine) return;
    const nextMuted = !engine.isMuted();
    engine.setMuted(nextMuted);
    setAudioMuted(nextMuted);
  }, []);

  const handleCameraPositionTick = useCallback((cameraZ: number) => {
    const engine = audioEngineRef.current;
    if (!engine) return;
    engine.updateTeacherPosition(cameraZ);
    const metrics = engine.getRowMetrics();
    const r1 = Math.round(metrics.row1Db * 100);
    const r2 = Math.round(metrics.row2Db * 100);
    const r3 = Math.round(metrics.row3Db * 100);
    const prev = lastAudioPctRef.current;
    if (prev.r1 !== r1 || prev.r2 !== r2 || prev.r3 !== r3) {
      lastAudioPctRef.current = { r1, r2, r3 };
      setAudioMetrics(metrics);
    }
  }, []);

  const playStudentVoiceLine = useCallback(
    async (lineObj: {
      studentId: string;
      name: string;
      row: 1 | 2 | 3;
      line: string;
      spokenLine?: string;
    }) => {
      const engine = audioEngineRef.current;
      if (!engine || engine.isMuted()) return;

      await engine.init().catch(() => {});
      const student = CLASSROOM_STUDENTS.find((s) => s.id === lineObj.studentId);
      const studentX = student?.x ?? 0;
      const pitchOffset = ((studentX + 2.5) / 5) * 0.2 - 0.1;
      const spokenText = (lineObj.spokenLine || lineObj.line).trim();
      const childLift = 1.21 + ((studentX + 2.5) / 5) * 0.08;
      const cacheKey = `student::${lineObj.studentId}::${spokenText}`;

      const cachedAudio = ttsCacheRef.current.get(cacheKey);
      if (cachedAudio) {
        const played = await engine.playSpatialWav(cachedAudio, lineObj.row, studentX, childLift);
        if (played) return;
      }

      // Always check server /api/coach/tts (hits instant server disk cache even if live quota is cooling down)
      try {
        const res = await fetch('/api/coach/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: spokenText,
            role: 'student',
            studentId: lineObj.studentId,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            audioBase64?: string;
            fallbackToBrowserSpeech?: boolean;
          };
          if (data.audioBase64) {
            ttsCacheRef.current.set(cacheKey, data.audioBase64);
            const played = await engine.playSpatialWav(
              data.audioBase64,
              lineObj.row,
              studentX,
              childLift
            );
            if (played) return;
          }
        }
      } catch {
        // Fall through to local Hebrew speech synthesis
      }

      // Always fall back cleanly to proximity-scaled Hebrew browser speech so students are ALWAYS heard
      await engine.speakHebrewFallback(spokenText, {
        row: lineObj.row,
        role: 'student',
        pitchOffset,
      });
    },
    []
  );

  const handleToggleStudentsActive = useCallback(async () => {
    if (studentsActive) {
      openingRunIdRef.current++;
      setStudentsActive(false);
      setStudentActions(CALM_IDLE_ACTIONS);
      audioEngineRef.current?.setAmbientActive(false);
      return;
    }

    const runId = ++openingRunIdRef.current;
    audioEngineRef.current?.stopAllVoices();
    await audioEngineRef.current?.init().catch(() => {});
    setStudentsActive(true);
    setStudentActions({ ...selectedScenario.initialReactions });
    setActiveDialogueLines([...selectedScenario.openingLines]);
    audioEngineRef.current?.setStudentActions(selectedScenario.initialReactions);
    audioEngineRef.current?.setAmbientActive(true);

    // Speak opening scenario lines sequentially in spatial audio
    if (!audioMuted) {
      for (const line of selectedScenario.openingLines) {
        if (openingRunIdRef.current !== runId) break;
        await playStudentVoiceLine(line);
      }
    }
  }, [audioMuted, playStudentVoiceLine, selectedScenario, studentsActive]);

  const loadScenario = useCallback((scenario: SimulationScenario, scrollToStage = false) => {
    if (evalAbortRef.current) {
      evalAbortRef.current.abort();
      evalAbortRef.current = null;
    }
    openingRunIdRef.current++;
    setIsEvaluating(false);
    setSelectedScenario(scenario);
    setResetNonce((n) => n + 1);
    setStudentsActive(false);
    setStudentActions(CALM_IDLE_ACTIONS);
    setCalmScore(scenario.initialCalm);
    setActiveDialogueLines([...scenario.openingLines]);
    setLatestCoaching(null);
    setFeedbackVisible(false);
    setTurnHistory([]);
    setEvalError(null);
    lastSubmissionRef.current = null;
    pendingOpenFeedbackRef.current = false;
    setProximityFeet(5.0);
    setWebcamProximityActive(true);
    audioEngineRef.current?.setAmbientActive(false);
    audioEngineRef.current?.setStudentActions(CALM_IDLE_ACTIONS);

    if (scrollToStage) {
      const stageEl = document.getElementById('classroom-stage');
      stageEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const handleNextScenario = useCallback(() => {
    const idx = SIMULATION_SCENARIOS.findIndex((s) => s.id === selectedScenario.id);
    const next = SIMULATION_SCENARIOS[(idx + 1) % SIMULATION_SCENARIOS.length];
    handleInitAudio();
    loadScenario(next, true);
  }, [handleInitAudio, loadScenario, selectedScenario.id]);

  const handlePlayCoachAudio = useCallback(async (text: string) => {
    setIsPlayingCoachAudio(true);
    try {
      const cacheKey = `coach::${text.trim().slice(0, 320)}`;
      let audioBase64 = ttsCacheRef.current.get(cacheKey);

      if (!audioBase64 && Date.now() > ttsQuotaBlockedUntilRef.current) {
        const res = await fetch('/api/coach/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, role: 'coach' }),
        });
        if (res.status === 429) {
          ttsQuotaBlockedUntilRef.current = Date.now() + 10 * 60 * 1000;
        } else if (res.ok) {
          const data = (await res.json()) as {
            audioBase64?: string;
            fallbackToBrowserSpeech?: boolean;
          };
          if (data.fallbackToBrowserSpeech) {
            ttsQuotaBlockedUntilRef.current = Date.now() + 10 * 60 * 1000;
          } else if (data.audioBase64) {
            audioBase64 = data.audioBase64;
            ttsCacheRef.current.set(cacheKey, audioBase64);
          }
        }
      }

      if (audioBase64) {
        const audio = new Audio(`data:audio/wav;base64,${audioBase64}`);
        await new Promise<void>((resolve) => {
          audio.onended = () => resolve();
          audio.onerror = () => resolve();
          audio.play().catch(() => resolve());
        });
        return;
      }

      await audioEngineRef.current?.speakHebrewFallback(text, { role: 'coach' });
    } finally {
      setIsPlayingCoachAudio(false);
    }
  }, []);

  const handleSubmitIntervention = useCallback(
    async (payload: TeacherSubmissionPayload) => {
      if (evalAbortRef.current) {
        evalAbortRef.current.abort();
      }
      lastSubmissionRef.current = payload;
      const controller = new AbortController();
      evalAbortRef.current = controller;
      const timeoutId = window.setTimeout(() => controller.abort(), 45000);

      setIsEvaluating(true);
      setEvalError(null);
      handleInitAudio();

      try {
        const response = await fetch('/api/coach/evaluate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            scenarioTitle: selectedScenario.title,
            scenarioSubject: selectedScenario.subject,
            scenarioSummary: selectedScenario.summary,
            focusStudentIds: selectedScenario.focusStudentIds,
            students: CLASSROOM_STUDENTS.map((s) => ({
              id: s.id,
              name: s.name,
              row: s.row,
            })),
            teacherMessage: payload.teacherMessage,
            proximityFeet,
            currentCalmScore: calmScore,
            imageBase64: payload.imageBase64,
            imageFramesBase64: payload.imageFramesBase64,
            audioBase64: payload.audioBase64,
            audioMimeType: payload.audioMimeType,
            turnHistory: turnHistory.map((t) => ({
              teacherText: t.teacherText,
              disciplineQuality: t.disciplineQuality,
              calmScore: t.calmScore,
            })),
          }),
        });

        const data = (await response.json()) as EvaluationResponse & { error?: string };
        if (controller.signal.aborted) return;

        if (!response.ok) {
          throw new Error(data.error || 'לא ניתן היה לנתח את התגובה ברגע זה.');
        }

        const nextActions: Record<string, StudentAction> = {};
        const nextDialogue: Array<{
          studentId: string;
          name: string;
          row: 1 | 2 | 3;
          line: string;
        }> = [];

        for (const r of data.studentReactions) {
          nextActions[r.studentId] = r.action;
          if (r.dialogue && r.dialogue.trim()) {
            nextDialogue.push({
              studentId: r.studentId,
              name: r.name,
              row: r.row,
              line: r.dialogue.trim(),
            });
          }
        }

        setStudentsActive(true);
        setStudentActions(nextActions);
        setCalmScore(data.updatedCalmScore);
        setActiveDialogueLines(nextDialogue);
        setLatestCoaching({
          disciplineQuality: data.disciplineQuality,
          calmDelta: data.calmDelta,
          classResponseSummary: data.classResponseSummary,
          positiveFeedback: data.positiveFeedback,
          textAndWords: data.textAndWords,
          toneAndVoice: data.toneAndVoice,
          bodyLanguageAndPosture: data.bodyLanguageAndPosture,
          facialExpression: data.facialExpression,
          nextStepPrompt: data.nextStepPrompt,
        });
        // Auto-open feedback if the user already pressed the Feedback button; otherwise keep ready behind button
        const shouldAutoOpen = pendingOpenFeedbackRef.current;
        pendingOpenFeedbackRef.current = false;
        setFeedbackVisible(shouldAutoOpen);
        if (shouldAutoOpen) {
          window.setTimeout(() => {
            document.getElementById('coach-panel')?.scrollIntoView({
              behavior: 'smooth',
              block: 'nearest',
            });
          }, 80);
        }

        setTurnHistory((prev) => [
          ...prev,
          {
            id: `${Date.now()}`,
            timestamp: new Date().toLocaleTimeString('he-IL', {
              hour: '2-digit',
              minute: '2-digit',
            }),
            teacherText:
              payload.teacherMessage ||
              (payload.imageFramesBase64?.length
                ? '(תגובה לא מילולית — סימני ידיים ושפת גוף)'
                : '(תגובה קולית / שפת גוף בשידור חי)'),
            proximityFeet,
            disciplineQuality: data.disciplineQuality,
            calmScore: data.updatedCalmScore,
            classResponseSummary: data.classResponseSummary,
            dialogueLines: nextDialogue,
            coaching: {
              disciplineQuality: data.disciplineQuality,
              calmDelta: data.calmDelta,
              classResponseSummary: data.classResponseSummary,
              positiveFeedback: data.positiveFeedback,
              textAndWords: data.textAndWords,
              toneAndVoice: data.toneAndVoice,
              bodyLanguageAndPosture: data.bodyLanguageAndPosture,
              facialExpression: data.facialExpression,
              nextStepPrompt: data.nextStepPrompt,
            },
          },
        ]);

        if (nextDialogue.length > 0 && !audioMuted) {
          playStudentVoiceLine(nextDialogue[0]);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          if (evalAbortRef.current === controller) {
            setEvalError('זמן ההמתנה לתגובת המאמן הסתיים. נסה שוב או עבור לתרחיש הבא.');
          }
          return;
        }
        setEvalError(err instanceof Error ? err.message : 'אירעה שגיאה בניתוח התגובה.');
      } finally {
        clearTimeout(timeoutId);
        if (evalAbortRef.current === controller) {
          evalAbortRef.current = null;
          setIsEvaluating(false);
        }
      }
    },
    [
      audioMuted,
      calmScore,
      handleInitAudio,
      playStudentVoiceLine,
      proximityFeet,
      selectedScenario,
      turnHistory,
    ]
  );

  const liveSession = useTeacherLiveSession({
    resetKey,
    webcamProximityActive,
    onDetectedProximity: setProximityFeet,
    onSubmitIntervention: handleSubmitIntervention,
    onBeforeTeacherStart: () => {
      // Quiet overlapping student TTS voices while the teacher speaks
      openingRunIdRef.current++;
      audioEngineRef.current?.stopAllVoices();
      if (!studentsActive) {
        setStudentsActive(true);
        setStudentActions({ ...selectedScenario.initialReactions });
      }
    },
  });

  // Periodic realistic student speech while scenario is active and students are still disrupting
  // (so walking closer dynamically raises their real voices — zero synthetic noise/breathing!)
  useEffect(() => {
    if (!studentsActive || liveSession.isResponding || isEvaluating || audioMuted || calmScore >= 70) {
      return;
    }
    let idx = 0;
    const timer = window.setInterval(() => {
      if (audioEngineRef.current?.isVoicePlaying()) return;
      const lines = activeDialogueLines.length > 0 ? activeDialogueLines : selectedScenario.openingLines;
      if (lines.length === 0) return;
      const chosen = lines[idx % lines.length];
      idx++;
      playStudentVoiceLine(chosen);
    }, 8500);

    return () => clearInterval(timer);
  }, [
    activeDialogueLines,
    audioMuted,
    calmScore,
    isEvaluating,
    liveSession.isResponding,
    playStudentVoiceLine,
    selectedScenario.openingLines,
    studentsActive,
  ]);

  const handleToggleTeacherResponse = useCallback(() => {
    if (liveSession.isResponding) {
      liveSession.stopTeacherResponse(true);
    } else {
      liveSession.startTeacherResponse();
    }
  }, [liveSession]);

  const handleOpenFeedback = useCallback(() => {
    if (liveSession.isResponding) {
      pendingOpenFeedbackRef.current = true;
      liveSession.stopTeacherResponse(true);
      return;
    }
    if (isEvaluating) {
      pendingOpenFeedbackRef.current = true;
      return;
    }
    if (!latestCoaching) return;
    setFeedbackVisible((prev) => {
      const next = !prev;
      if (next) {
        window.setTimeout(() => {
          document.getElementById('coach-panel')?.scrollIntoView({
            behavior: 'smooth',
            block: 'nearest',
          });
        }, 60);
      }
      return next;
    });
  }, [isEvaluating, latestCoaching, liveSession]);

  const handleRetryEvaluation = useCallback(() => {
    if (lastSubmissionRef.current && !isEvaluating) {
      pendingOpenFeedbackRef.current = true;
      handleSubmitIntervention(lastSubmissionRef.current);
    }
  }, [handleSubmitIntervention, isEvaluating]);

  const switchModule = useCallback(
    (target: 'discipline' | 'two-week' | 'lesson-flow') => {
      if (target === activeModule) return;
      if (evalAbortRef.current) {
        evalAbortRef.current.abort();
        evalAbortRef.current = null;
      }
      openingRunIdRef.current++;
      setIsEvaluating(false);
      setStudentsActive(false);
      setStudentActions(CALM_IDLE_ACTIONS);
      audioEngineRef.current?.setAmbientActive(false);
      audioEngineRef.current?.stopAllVoices();
      if (liveSession.isResponding) {
        liveSession.stopTeacherResponse(false);
      }
      if (liveSession.cameraActive) {
        liveSession.stopStream();
      }
      setActiveModule(target);
      handleInitAudio();
    },
    [activeModule, handleInitAudio, liveSession]
  );

  const currentScenarioIndex = SIMULATION_SCENARIOS.findIndex((s) => s.id === selectedScenario.id);

  return (
    <div dir="rtl" className="min-h-screen flex flex-col bg-[#F7F5F0] text-[#1C1917]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-[#F7F5F0]/95 border-b border-[#E2DDD2] px-4 lg:px-5 py-2">
        <div className="w-full flex items-center justify-between gap-8">
          <a
            href="#classroom-stage"
            onClick={() => switchModule('discipline')}
            className="font-display text-lg font-bold tracking-tight text-[#1C1917] whitespace-nowrap shrink-0"
          >
            מאמן החדר
          </a>

          <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-[#57534E]">
            <button
              type="button"
              onClick={() => switchModule('discipline')}
              className={`transition-colors whitespace-nowrap shrink-0 ${
                activeModule === 'discipline' ? 'text-[#1C1917] font-semibold' : 'hover:text-[#1C1917]'
              }`}
            >
              תרחישי משמעת
            </button>
            <button
              type="button"
              onClick={() => switchModule('two-week')}
              className={`transition-colors whitespace-nowrap shrink-0 ${
                activeModule === 'two-week' ? 'text-[#1E3A8A] font-semibold' : 'hover:text-[#1C1917]'
              }`}
            >
              תוכנית שני השבועות
            </button>
            <button
              type="button"
              onClick={() => switchModule('lesson-flow')}
              className={`transition-colors whitespace-nowrap shrink-0 ${
                activeModule === 'lesson-flow'
                  ? 'text-[#0F766E] font-semibold'
                  : 'hover:text-[#1C1917]'
              }`}
            >
              סצנות 2–9: המשך השיעור
            </button>
            {activeModule === 'discipline' && (
              <>
                <a
                  href="#stream-panel"
                  className="hover:text-[#1C1917] transition-colors whitespace-nowrap shrink-0"
                >
                  שידור חי
                </a>
                <a
                  href="#coach-panel"
                  className="hover:text-[#1C1917] transition-colors whitespace-nowrap shrink-0"
                >
                  משוב ואימון
                </a>
              </>
            )}
          </nav>

          <div className="shrink-0">
            {activeModule === 'discipline' ? (
              <button
                type="button"
                onClick={handleNextScenario}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#1E3A8A] hover:bg-[#172E6E] text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                תרחיש הבא
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => switchModule('discipline')}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#1E3A8A] hover:bg-[#172E6E] text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                תרחישי משמעת
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 w-full px-3 lg:px-5 py-2.5 space-y-2.5">
        {/* Built-in Module Access Strip Right Near the Simulation Screen */}
        <div className="flex flex-wrap items-center justify-between gap-2 bg-[#FCFBF8] border border-[#DFD8CA] rounded-xl px-3 py-1.5 shadow-sm">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => switchModule('discipline')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                activeModule === 'discipline'
                  ? 'bg-[#1C1917] text-white'
                  : 'bg-white border border-[#DFD8CA] text-[#44403C] hover:bg-[#F3EFE6]'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              תרחישי משמעת בכיתה
            </button>

            <button
              type="button"
              onClick={() => switchModule('two-week')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                activeModule === 'two-week'
                  ? 'bg-[#1E3A8A] text-white shadow-sm'
                  : 'bg-amber-50 border border-amber-300 text-amber-950 hover:bg-amber-100'
              }`}
            >
              <CalendarRange className="w-3.5 h-3.5" />
              תוכנית שני השבועות
            </button>

            <button
              type="button"
              onClick={() => switchModule('lesson-flow')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                activeModule === 'lesson-flow'
                  ? 'bg-[#0F766E] text-white shadow-sm'
                  : 'bg-teal-50 border border-teal-300 text-teal-950 hover:bg-teal-100'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              סצנות 2–9: המשך השיעור
            </button>
          </div>

          <span className="text-[11px] text-[#57534E]">
            {activeModule === 'two-week'
              ? 'מודול הכשרת פתיחת השיעור · הדגמת מלמד ותרגול מעשי'
              : activeModule === 'lesson-flow'
              ? 'מודול סצנות 2–9 · ניהול איתי, קרבה, בחירה והמשך הוראה'
              : 'מודול תרגול התמודדות עם הפרעות וקרבה בכיתה'}
          </span>
        </div>

        {activeModule === 'two-week' ? (
          <TwoWeekProgramModule onBackToDiscipline={() => switchModule('discipline')} />
        ) : activeModule === 'lesson-flow' ? (
          <LessonFlowPracticeModule onBackToDiscipline={() => switchModule('discipline')} />
        ) : (
          <>
        {/* Compact Scenario Switcher + Context Bar (keeps full classroom & all controls in 1 screen) */}
        <section className="bg-white border border-[#E2DDD2] rounded-xl px-3 py-2 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {SIMULATION_SCENARIOS.map((scenario, idx) => {
                const isSelected = scenario.id === selectedScenario.id;
                return (
                  <button
                    key={scenario.id}
                    type="button"
                    onClick={() => {
                      handleInitAudio();
                      loadScenario(scenario);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      isSelected
                        ? 'bg-[#1E3A8A] text-white shadow-sm'
                        : 'text-[#44403C] hover:bg-[#F3EFE6] hover:text-[#1C1917]'
                    }`}
                  >
                    {idx + 1}. {scenario.title}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => loadScenario(selectedScenario)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#DFD8CA] bg-[#FAF8F4] hover:bg-[#EDE9E0] text-xs font-medium text-[#44403C] transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3 h-3" />
              איפוס תרחיש נוכחי
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs border-t border-[#F0ECE2] pt-1.5">
            <div className="flex flex-wrap items-center gap-1.5 text-[#1C1917]">
              <span className="font-bold">
                תרחיש {currentScenarioIndex + 1}/{SIMULATION_SCENARIOS.length}: {selectedScenario.title}
              </span>
              <span aria-hidden="true" className="text-[#A8A29E]">·</span>
              <span className="text-[#57534E]">{selectedScenario.subject}</span>
              <span aria-hidden="true" className="text-[#A8A29E]">·</span>
              <span className="text-[#57534E]">
                מרחק מומלץ {selectedScenario.recommendedProximityFeet.toFixed(1)} רגל
              </span>
            </div>
            <div className="text-[11px] text-[#1E3A8A] font-medium truncate max-w-xl" title={selectedScenario.promptHint}>
              דגש: {selectedScenario.promptHint}
            </div>
          </div>
        </section>

        {/* Primary Two-Zone Interactive Sandbox */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Classroom Stage (~67% width) */}
          <div id="classroom-stage" className="lg:col-span-8 xl:col-span-8">
            <ClassroomViewport
              resetKey={resetKey}
              proximityFeet={proximityFeet}
              onProximityChange={setProximityFeet}
              webcamProximityActive={webcamProximityActive}
              onToggleWebcamProximity={setWebcamProximityActive}
              hasWebcam={liveSession.cameraActive}
              trackingLive={liveSession.trackingLive}
              studentActions={studentActions}
              focusStudentIds={selectedScenario.focusStudentIds}
              focusRow={selectedScenario.ambientWhisperRow}
              calmScore={calmScore}
              studentsActive={studentsActive}
              onToggleStudentsActive={handleToggleStudentsActive}
              isTeacherResponding={liveSession.isResponding}
              onToggleTeacherResponse={handleToggleTeacherResponse}
              isEvaluating={isEvaluating}
              evalError={evalError}
              canRetryEvaluation={Boolean(lastSubmissionRef.current)}
              onRetryEvaluation={handleRetryEvaluation}
              teacherStream={liveSession.stream}
              faceBox={liveSession.faceBox}
              teacherMicLevel={liveSession.micLevel}
              liveTranscript={liveSession.messageText}
              hasFeedbackReady={Boolean(latestCoaching)}
              feedbackVisible={feedbackVisible}
              onOpenFeedback={handleOpenFeedback}
              activeDialogueLines={activeDialogueLines}
              audioMetrics={audioMetrics}
              audioMuted={audioMuted}
              onToggleAudioMute={handleToggleAudioMute}
              onInitAudio={handleInitAudio}
              onCameraPositionTick={handleCameraPositionTick}
              onReplayStudentLine={playStudentVoiceLine}
            />
          </div>

          {/* Control & Coaching Deck (~33% width) */}
          <div className="lg:col-span-4 xl:col-span-4 space-y-2.5">
            {evalError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">
                {evalError}
              </div>
            )}

            <div id="stream-panel">
              <TeacherStreamPanel
                resetKey={resetKey}
                stream={liveSession.stream}
                cameraActive={liveSession.cameraActive}
                trackingLive={liveSession.trackingLive}
                detectorReady={liveSession.detectorReady}
                faceBox={liveSession.faceBox}
                webcamProximityActive={webcamProximityActive}
                cameraError={liveSession.cameraError}
                calibrationMessage={liveSession.calibrationMessage}
                isResponding={liveSession.isResponding}
                isEvaluating={isEvaluating}
                proximityFeet={proximityFeet}
                micLevel={liveSession.micLevel}
                hearSelf={liveSession.hearSelf}
                onToggleHearSelf={liveSession.setHearSelf}
                messageText={liveSession.messageText}
                onMessageTextChange={liveSession.setMessageText}
                onStartStream={() => {
                  setWebcamProximityActive(true);
                  liveSession.startStream();
                }}
                onStopStream={liveSession.stopStream}
                onRestartStream={() => {
                  setWebcamProximityActive(true);
                  liveSession.restartStream();
                }}
                onToggleTeacherResponse={handleToggleTeacherResponse}
                onSendTyped={liveSession.sendTypedMessage}
                onCalibrateFar={() => {
                  setWebcamProximityActive(true);
                  liveSession.calibrateFar();
                }}
                onCalibrateNear={() => {
                  setWebcamProximityActive(true);
                  liveSession.calibrateNear();
                }}
              />
            </div>

            <div id="coach-panel">
              <CoachingPanel
                latestCoaching={latestCoaching}
                feedbackVisible={feedbackVisible}
                onToggleFeedbackVisible={handleOpenFeedback}
                turnHistory={turnHistory}
                onPlayCoachAudio={handlePlayCoachAudio}
                isPlayingCoachAudio={isPlayingCoachAudio}
                onNextScenario={handleNextScenario}
                calmScore={calmScore}
              />
            </div>
          </div>
        </div>
          </>
        )}
      </main>
    </div>
  );
}
