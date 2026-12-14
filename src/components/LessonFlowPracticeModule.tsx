import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Compass,
  Footprints,
  Loader2,
  Mic,
  Play,
  RotateCcw,
  Square,
  Volume2,
  XCircle,
} from 'lucide-react';
import { CLASSROOM_STUDENTS } from '../data/scenarios';
import {
  TeacherSubmissionPayload,
  useTeacherLiveSession,
} from '../hooks/useTeacherLiveSession';
import { DemoTeacherState } from '../simulation/ClassroomScene';
import { RowAudioMetrics, SpatialAudioEngine } from '../simulation/SpatialAudioEngine';
import {
  LessonFlowEvaluationResponse,
  StudentAction,
  StudentProfile,
  TurnLogEntry,
  TwoWeekStepCheck,
} from '../types/simulation';
import { ClassroomViewport } from './ClassroomViewport';
import { CoachingPanel } from './CoachingPanel';

const LESSON_FLOW_STUDENTS: StudentProfile[] = CLASSROOM_STUDENTS.map((s) =>
  s.id === 'chaim' ? { ...s, id: 'itai', name: 'איתי' } : s
);

interface SceneStepDef {
  sceneNumber: number; // 2..9
  title: string;
  goal: string;
  sampleLine: string;
  audioSeekSeconds: number;
}

// Offset accounts for the updated Scene 1 segment (~140s vs original 46.5s)
const EDITED_AUDIO_SCENES_2_TO_9: SceneStepDef[] = [
  {
    sceneNumber: 2,
    title: 'פנייה שקטה לאיתי',
    goal: 'התקרב מעט ופנה בשמו בקול שקט בלי לעצור את כל השיעור ובלי להביך.',
    sampleLine: '״איתי, אני מבקש שתצטרף אלינו ותתארגן.״',
    audioSeekSeconds: 140,
  },
  {
    sceneNumber: 3,
    title: 'התחלת השיעור מהלוח',
    goal: 'חזור ללוח ותן הוראה קצרה וברורה לפתוח מחברות ולהתבונן בלוח.',
    sampleLine: '״פתחו בבקשה את המחברות. היום נתחיל בנושא חדש. תסתכלו על הלוח.״',
    audioSeekSeconds: 174,
  },
  {
    sceneNumber: 4,
    title: 'קרבה פיזית תוך כדי הוראה',
    goal: 'כשאיתי חוזר לדבר, התקרב במעבר (עד ~2.8 רגל) תוך כדי המשך ההסבר בלי לעצור.',
    sampleLine: '״השלב הראשון הוא לקרוא את השאלה ולזהות מה מבקשים מאיתנו.״',
    audioSeekSeconds: 203,
  },
  {
    sceneNumber: 5,
    title: 'הצבת גבול ענייני על המחברת',
    goal: 'עצור ליד השולחן, הצבע על השאלה במחברת ואמור קצר וברור ללא ויכוח.',
    sampleLine: '״איתי, עכשיו עובדים. תתחיל בבקשה בשאלה הראשונה.״',
    audioSeekSeconds: 232,
  },
  {
    sceneNumber: 6,
    title: 'חיזוק מיידי לאיתי',
    goal: 'כשאיתי מתחיל לכתוב, חייך חיוך קטן וחזק מיד בלי להזכיר את ההפרעה.',
    sampleLine: '״יפה, איתי. תודה שהתחלת לעבוד.״',
    audioSeekSeconds: 259,
  },
  {
    sceneNumber: 7,
    title: 'חיזוק הכיתה כולה',
    goal: 'חזור למרכז הכיתה ושבח בטון חם ומעודד את התלמידים העובדים בשקט.',
    sampleLine: '״אני רואה שרבים מכם כבר התחילו לעבוד בצורה מסודרת. מצוין.״',
    audioSeekSeconds: 285,
  },
  {
    sceneNumber: 8,
    title: 'הצעת בחירה מובנית',
    goal: 'כשהפרעה חוזרת, הצע שתי אפשרויות מקובלות (כאן או בשולחן הפנוי) בלי מאבק כוח.',
    sampleLine: '״איתי, אתה יכול להמשיך לעבוד כאן, או לעבור לשולחן הפנוי כדי להתרכז. תבחר בבקשה.״',
    audioSeekSeconds: 312,
  },
  {
    sceneNumber: 9,
    title: 'חזרה מיידית ללמידה',
    goal: 'ברגע שאיתי בוחר ועובד, המשך מיד בהוראה בלי להיתקע בהפרעה.',
    sampleLine: '״מצוין. עכשיו נבדוק יחד איך פותרים את השאלה.״',
    audioSeekSeconds: 343,
  },
];

const INITIAL_ACTIONS: Record<string, StudentAction> = {
  yosef: 'attentive',
  mendel: 'attentive',
  avi: 'attentive',
  shmuel: 'attentive',
  dovid: 'attentive',
  yanky: 'attentive',
  itai: 'chatting',
  moshe: 'whispering',
  sruli: 'attentive',
  eli: 'attentive',
  naftali: 'attentive',
  pinchas: 'attentive',
};

const ALL_ATTENTIVE_ACTIONS: Record<string, StudentAction> = {
  yosef: 'attentive',
  mendel: 'attentive',
  avi: 'attentive',
  shmuel: 'attentive',
  dovid: 'attentive',
  yanky: 'attentive',
  itai: 'attentive',
  moshe: 'attentive',
  sruli: 'attentive',
  eli: 'attentive',
  naftali: 'attentive',
  pinchas: 'attentive',
};

const SCENE_2_REGEX =
  /(איתי|אתי|הייתי|יתי|תצטרף|תתארגן|שקט|להפסיק|לדבר|בבקשה|להקשיב|שים\s+לב|itai|join\s+us|quiet|listen|stop\s+talking|get\s+(ready|organized|settled))/i;
const SCENE_3_REGEX =
  /(מחברות|מחברת|נושא\s+חדש|תסתכלו\s+על\s+הלוח|הסתכלו\s+על\s+הלוח|פתחו|notebook|open\s+your\s+books|look\s+at\s+the\s+board|new\s+topic)/i;
const SCENE_4_TEACHING_REGEX =
  /(שלב\s+ראשון|לקרוא\s+את\s+השאלה|מבקשים|הוראה|שאלה|נלמד|פותרים|first\s+step|read\s+the\s+question|asking|problem|lesson)/i;
const SCENE_5_BOUNDARY_REGEX =
  /(איתי|אתי|הייתי|עכשיו\s+עובדים|עובדים|שאלה\s+הראשונה|תתחיל|התחל|לעבוד|לכתוב|מחברת|להתרכז|work\s+now|time\s+to\s+work|start\s+with|first\s+question)/i;
const SCENE_6_PRAISE_ITAI_REGEX =
  /(יפה\s*,?\s*איתי|יפה\s*,?\s*אתי|תודה\s+שהתחלת|כל\s+הכבוד|מצוין|נהדר|יפה\s+מאוד|nice\s*,?\s*itai|good\s+job|thank\s+you\s+for\s+starting)/i;
const SCENE_7_PRAISE_CLASS_REGEX =
  /(רבים\s+מכם|עובדים\s+בצורה\s+מסודרת|כולם\s+עובדים|יפה\s+כיתה|כל\s+הכבוד|מצוין|נהדר|many\s+of\s+you|working\s+quietly|working\s+nicely|well\s+done\s+class)/i;
const SCENE_8_CHOICE_REGEX =
  /(יכול\s+להמשיך|שולחן\s+הפנוי|תבחר|בחירה|אפשרות|אפשרויות|להתרכז|לעבור|להישאר|כאן|work\s+here|empty\s+desk|other\s+desk|choose|choice|concentrate|focus)/i;
const SCENE_9_RESUME_REGEX =
  /(מצוין|נבדוק\s+יחד|פותרים|נמשיך\s+בשיעור|ממשיכים|עכשיו\s+נבדוק|now\s+let'?s|solve|check\s+together|move\s+on|back\s+to\s+the\s+lesson)/i;

interface LessonFlowPracticeModuleProps {
  onBackToDiscipline?: () => void;
}

export function LessonFlowPracticeModule({
  onBackToDiscipline,
}: LessonFlowPracticeModuleProps) {
  const audioEngineRef = useRef<SpatialAudioEngine | null>(null);
  const companionAudioRef = useRef<HTMLAudioElement | null>(null);
  const ttsCacheRef = useRef<Map<string, string>>(new Map());
  const ttsQuotaUntilRef = useRef<number>(0);
  const evalAbortRef = useRef<AbortController | null>(null);
  const lastSubmissionRef = useRef<TeacherSubmissionPayload | null>(null);
  const practiceStartTimeRef = useRef<number>(Date.now());
  const closestProximityRef = useRef<number>(5.0);
  const pendingTimerRef = useRef<number | null>(null);
  const stageCursorRef = useRef<number>(0);
  const lastSceneAdvanceAtRef = useRef<number>(0);
  const lastTeacherSpeechAtRef = useRef<number>(0);
  const demoAbortRef = useRef<{ aborted: boolean }>({ aborted: false });
  const activeDemoAudioRef = useRef<HTMLAudioElement | null>(null);

  const [phase, setPhase] = useState<'demo_idle' | 'demo_running' | 'demo_done' | 'practice'>(
    'demo_idle'
  );
  const [demoTeacherState, setDemoTeacherState] = useState<DemoTeacherState>({
    pose: 'scene2_calm_address',
    smileIntensity: 0.45,
  });
  const [demoTeacherQuote, setDemoTeacherQuote] = useState<string>('');
  const [demoStepLabel, setDemoStepLabel] = useState<string>(
    'מוכן להדגמת מלמד (סצנות 2–9): התמודדות רגועה, קרבה במעבר, בחירה וחזרה להוראה'
  );

  const [resetKey, setResetKey] = useState<string>('lessonflow-0');
  const [activeSceneIndex, setActiveSceneIndex] = useState<number>(0); // 0..7 => Scenes 2..9
  const [completedScenes, setCompletedScenes] = useState<number[]>([]);
  const [proximityFeet, setProximityFeet] = useState<number>(5.0);
  const [webcamProximityActive, setWebcamProximityActive] = useState<boolean>(true);
  const [calmScore, setCalmScore] = useState<number>(58);
  const [studentsActive, setStudentsActive] = useState<boolean>(true);
  const [studentActions, setStudentActions] = useState<Record<string, StudentAction>>(INITIAL_ACTIONS);
  const [movedToFocusDeskId, setMovedToFocusDeskId] = useState<string | null>(null);
  const [activeDialogueLines, setActiveDialogueLines] = useState<
    Array<{ studentId: string; name: string; row: 1 | 2 | 3; line: string }>
  >([
    {
      studentId: 'itai',
      name: 'איתי',
      row: 2,
      line: 'משה, שמעת מה היה בהפסקה? חכה שנייה אני מספר לך...',
    },
  ]);

  const [audioMuted, setAudioMuted] = useState<boolean>(false);
  const [audioMetrics, setAudioMetrics] = useState<RowAudioMetrics>({
    row1Db: 0,
    row2Db: 0.45,
    row3Db: 0,
  });
  const [isEvaluating, setIsEvaluating] = useState<boolean>(false);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [evaluation, setEvaluation] = useState<LessonFlowEvaluationResponse | null>(null);
  const [feedbackVisible, setFeedbackVisible] = useState<boolean>(false);
  const [turnHistory, setTurnHistory] = useState<TurnLogEntry[]>([]);
  const [isPlayingCoachAudio, setIsPlayingCoachAudio] = useState<boolean>(false);
  const [sceneStatusBanner, setSceneStatusBanner] = useState<string>(
    'סצנה 2: איתי מדבר עם משה. פנה אליו בשקט ובקש שיצטרף ויתארגן.'
  );
  const [companionPlaying, setCompanionPlaying] = useState<boolean>(false);

  const currentScene = EDITED_AUDIO_SCENES_2_TO_9[activeSceneIndex];
  const activeSceneIndexRef = useRef<number>(activeSceneIndex);
  activeSceneIndexRef.current = activeSceneIndex;
  const studentActionsRef = useRef<Record<string, StudentAction>>(studentActions);
  studentActionsRef.current = studentActions;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  useEffect(() => {
    const engine = new SpatialAudioEngine();
    audioEngineRef.current = engine;
    return () => {
      demoAbortRef.current.aborted = true;
      activeDemoAudioRef.current?.pause();
      if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
      evalAbortRef.current?.abort();
      engine.dispose();
    };
  }, []);

  const handleInitAudio = useCallback(() => {
    audioEngineRef.current?.init().catch(() => {});
  }, []);

  const speakHebrewLine = useCallback(
    async (
      studentId: string,
      row: 1 | 2 | 3,
      text: string,
      role: 'student' | 'coach' = 'student',
      volumeScale = 1.0
    ) => {
      if (audioMuted || !text.trim()) return;
      const engine = audioEngineRef.current;
      if (!engine) return;
      await engine.init().catch(() => {});

      const student = LESSON_FLOW_STUDENTS.find((s) => s.id === studentId);
      const studentX = student?.x ?? 1.15;
      const childLift = 1.25;
      const pitchOffset = ((studentX + 2.5) / 5) * 0.22 - 0.11;

      const cacheKey = `${role}::${studentId}::${text}`;
      const cached = ttsCacheRef.current.get(cacheKey);
      if (cached) {
        await engine.playSpatialWav(cached, row, studentX, childLift, volumeScale);
        return;
      }

      if (Date.now() < ttsQuotaUntilRef.current) {
        await engine.speakHebrewFallback(text, { row, role, pitchOffset, volumeScale });
        return;
      }

      try {
        const resp = await fetch('/api/coach/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, role, studentId }),
        });
        if (resp.ok) {
          const data = (await resp.json()) as {
            audioBase64?: string;
            fallbackToBrowserSpeech?: boolean;
          };
          if (data.audioBase64) {
            ttsCacheRef.current.set(cacheKey, data.audioBase64);
            await engine.playSpatialWav(data.audioBase64, row, studentX, childLift, volumeScale);
            return;
          }
        } else if (resp.status === 429) {
          ttsQuotaUntilRef.current = Date.now() + 60000;
        }
      } catch {
        // Fallback below
      }
      await engine.speakHebrewFallback(text, { row, role, pitchOffset, volumeScale });
    },
    [audioMuted]
  );

  const speakCoachDemoLine = useCallback(
    async (text: string, guard: { aborted: boolean }) => {
      if (guard.aborted || audioMuted || !text.trim()) return;
      const engine = audioEngineRef.current;
      await engine?.init().catch(() => {});

      const clean = text.trim();
      const cacheKey = `coach::coach::${clean}`;
      const playWav = (b64: string) =>
        new Promise<void>((res) => {
          if (guard.aborted) {
            res();
            return;
          }
          const audio = new Audio(`data:audio/wav;base64,${b64}`);
          activeDemoAudioRef.current = audio;
          audio.onended = () => {
            if (activeDemoAudioRef.current === audio) activeDemoAudioRef.current = null;
            res();
          };
          audio.onerror = () => {
            if (activeDemoAudioRef.current === audio) activeDemoAudioRef.current = null;
            res();
          };
          audio.play().catch(() => res());
        });

      const cached = ttsCacheRef.current.get(cacheKey);
      if (cached) {
        await playWav(cached);
        return;
      }

      if (Date.now() > ttsQuotaUntilRef.current) {
        try {
          const resp = await fetch('/api/coach/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: clean, role: 'coach' }),
          });
          if (guard.aborted) return;
          if (resp.ok) {
            const data = (await resp.json()) as {
              audioBase64?: string;
              fallbackToBrowserSpeech?: boolean;
            };
            if (data.fallbackToBrowserSpeech) {
              ttsQuotaUntilRef.current = Date.now() + 10 * 60 * 1000;
            } else if (data.audioBase64) {
              ttsCacheRef.current.set(cacheKey, data.audioBase64);
              await playWav(data.audioBase64);
              return;
            }
          } else if (resp.status === 429) {
            ttsQuotaUntilRef.current = Date.now() + 60000;
          }
        } catch {
          // Fall through to browser speech
        }
      }

      if (!guard.aborted) {
        await engine?.speakHebrewFallback(clean, { role: 'coach' });
      }
    },
    [audioMuted]
  );

  // Maintain ambient classroom murmur & student actions whenever Itai is disrupting
  useEffect(() => {
    const itaiAct = studentActions.itai;
    const isDisrupting = itaiAct === 'chatting' || itaiAct === 'whispering';
    audioEngineRef.current?.setMuted(audioMuted);
    audioEngineRef.current?.setStudentActions(studentActions);
    audioEngineRef.current?.setAmbientActive(studentsActive && isDisrupting && !audioMuted);
  }, [audioMuted, studentActions, studentsActive]);

  const handleSubmitLessonFlow = useCallback(
    async (payload: TeacherSubmissionPayload) => {
      evalAbortRef.current?.abort();
      lastSubmissionRef.current = payload;
      const controller = new AbortController();
      evalAbortRef.current = controller;
      const timeoutId = window.setTimeout(() => controller.abort(), 65000);

      setIsEvaluating(true);
      setEvalError(null);
      audioEngineRef.current?.stopAllVoices();
      audioEngineRef.current?.setAmbientActive(false);

      const elapsedSec = Math.max(
        1,
        Math.round((Date.now() - practiceStartTimeRef.current) / 1000)
      );

      // If teacher just addressed Itai via audio/text in Scene 2/5/8 and STT missed it, quiet him immediately while evaluating
      const submittingIdx = activeSceneIndexRef.current;
      const submittingSceneNum = submittingIdx + 2;
      const hasTeacherInput =
        Boolean(payload.teacherMessage?.trim()) || Boolean(payload.audioBase64);
      const itaiWasDisrupting =
        studentActionsRef.current.itai === 'chatting' ||
        studentActionsRef.current.itai === 'whispering';
      if (
        hasTeacherInput &&
        itaiWasDisrupting &&
        (submittingSceneNum === 2 ||
          submittingSceneNum === 5 ||
          submittingSceneNum === 8 ||
          (submittingSceneNum === 4 && closestProximityRef.current <= 2.95))
      ) {
        setStudentActions((prev) => ({
          ...prev,
          itai: 'calming',
          moshe: 'attentive',
        }));
      }

      try {
        const res = await fetch('/api/coach/evaluate-lesson-flow', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            teacherMessage: payload.teacherMessage,
            imageFramesBase64: payload.imageFramesBase64,
            imageBase64: payload.imageBase64,
            audioBase64: payload.audioBase64,
            audioMimeType: payload.audioMimeType,
            completedSceneIds: completedScenes,
            closestProximityFeet: closestProximityRef.current,
            durationSeconds: elapsedSec,
            students: LESSON_FLOW_STUDENTS.map((s) => ({
              id: s.id,
              name: s.name,
              row: s.row,
            })),
          }),
        });

        const data = (await res.json()) as LessonFlowEvaluationResponse & { error?: string };
        if (controller.signal.aborted) return;
        if (!res.ok) {
          throw new Error(data.error || 'לא ניתן היה לנתח את תרגול סצנות השיעור.');
        }

        const nextDialogue: Array<{ studentId: string; name: string; row: 1 | 2 | 3; line: string }> =
          [];
        for (const r of data.studentReactions) {
          if (r.dialogue && r.dialogue.trim()) {
            nextDialogue.push({
              studentId: r.studentId,
              name: r.name,
              row: r.row,
              line: r.dialogue.trim(),
            });
          }
        }

        // Preserve sequential calm/relapse behavior for Itai if teacher addressed him cleanly
        const currentIdx = activeSceneIndexRef.current;
        const currentNum = currentIdx + 2;
        if (
          hasTeacherInput &&
          data.disciplineQuality !== 'poor' &&
          (currentNum === 2 ||
            currentNum === 5 ||
            currentNum === 8 ||
            (currentNum === 4 && closestProximityRef.current <= 2.95))
        ) {
          const wantsDesk = /(לעבור|שולחן\s+הפנוי|empty\s+desk|other\s+desk|move)/i.test(
            payload.teacherMessage || ''
          );
          advanceFromSceneRef.current(currentIdx, wantsDesk ? 'move_desk' : 'stay');
        } else {
          setStudentActions((prev) => {
            const merged: Record<string, StudentAction> = { ...prev };
            for (const r of data.studentReactions) {
              if (r.studentId !== 'itai' && r.studentId !== 'moshe') {
                merged[r.studentId] = r.action;
              }
            }
            return merged;
          });
        }

        if (nextDialogue.length > 0 && studentActionsRef.current.itai !== 'calming') {
          setActiveDialogueLines(nextDialogue);
        }
        setCalmScore(data.updatedCalmScore);
        setEvaluation(data);
        setFeedbackVisible(true);
        setTurnHistory((prev) => [
          ...prev,
          {
            id: `${Date.now()}`,
            timestamp: new Date().toLocaleTimeString('he-IL', {
              hour: '2-digit',
              minute: '2-digit',
            }),
            teacherText: payload.teacherMessage || '(תרגול מצולם ומוקלט · סצנות 2–9)',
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

        if (nextDialogue.length > 0 && !audioMuted && !hasTeacherInput) {
          speakHebrewLine(nextDialogue[0].studentId, nextDialogue[0].row, nextDialogue[0].line);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          if (evalAbortRef.current === controller) {
            setEvalError('זמן ההמתנה להערכת הסצנות הסתיים. לחץ ״נסה שוב להערכה״.');
          }
          return;
        }
        setEvalError(err instanceof Error ? err.message : 'שגיאה בהערכת תרגול סצנות השיעור.');
      } finally {
        clearTimeout(timeoutId);
        if (evalAbortRef.current === controller) {
          evalAbortRef.current = null;
          setIsEvaluating(false);
        }
      }
    },
    [audioMuted, completedScenes, proximityFeet, speakHebrewLine]
  );

  const liveSession = useTeacherLiveSession({
    resetKey,
    webcamProximityActive,
    onDetectedProximity: (feet) => {
      setProximityFeet(feet);
      if (feet < closestProximityRef.current) {
        closestProximityRef.current = feet;
      }
    },
    onSubmitIntervention: handleSubmitLessonFlow,
    onBeforeTeacherStart: () => {
      practiceStartTimeRef.current = Date.now();
      handleInitAudio();
    },
  });

  // Track closest proximity even when set via manual slider
  useEffect(() => {
    if (proximityFeet < closestProximityRef.current) {
      closestProximityRef.current = proximityFeet;
    }
  }, [proximityFeet]);

  const advanceFromScene = useCallback(
    (sceneIdx: number, option?: 'stay' | 'move_desk') => {
      if (pendingTimerRef.current) {
        clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = null;
      }
      lastSceneAdvanceAtRef.current = Date.now();
      const sceneNum = sceneIdx + 2;
      setCompletedScenes((prev) => (prev.includes(sceneNum) ? prev : [...prev, sceneNum]));
      stageCursorRef.current = liveSession.messageText.length;

      if (sceneNum === 2) {
        // Immediately silence any ongoing chatter when addressed!
        audioEngineRef.current?.stopAllVoices();
        setStudentActions({ ...ALL_ATTENTIVE_ACTIONS, itai: 'calming' });
        setCalmScore(74);
        setActiveDialogueLines([
          { studentId: 'itai', name: 'איתי', row: 2, line: 'סליחה הרבי, אני מתארגן.' },
        ]);
        speakHebrewLine('itai', 2, 'סְלִיחָה הָרַבִּי, אֲנִי מִתְאַרְגֵּן.');
        setActiveSceneIndex(1);
        setSceneStatusBanner(
          'סצנה 3: איתי הפסיק לדבר ונרגע! התחל ללמד מהלוח (״פתחו בבקשה מחברות...״) — בעוד רגע הוא עלול לחזור להתלחש.'
        );
        // Automatic relapse after ~6.5s so Itai clearly stays quiet first, then returns to disturbing like in demo
        pendingTimerRef.current = window.setTimeout(() => {
          if (phaseRef.current !== 'practice') return;
          setCompletedScenes((prev) => (prev.includes(3) ? prev : [...prev, 3]));
          setStudentActions({
            ...ALL_ATTENTIVE_ACTIONS,
            itai: 'whispering',
            moshe: 'fidgeting',
          });
          setCalmScore(64);
          setActiveSceneIndex(2);
          setActiveDialogueLines([
            { studentId: 'itai', name: 'איתי', row: 2, line: 'משה, תראה רגע מה כתבתי כאן...' },
          ]);
          speakHebrewLine('itai', 2, 'מֹשֶׁה, תִּרְאֶה רֶגַע מָה כָּתַבְתִּי כָּאן.');
          setSceneStatusBanner(
            'סצנה 4: איתי שוב חזר להפריע ומתלחש! המשך ללמד ותוך כדי כך התקרב במעבר לכיוון שולחנו (עד ~2.8 רגל).'
          );
        }, 6500);
      } else if (sceneNum === 3) {
        audioEngineRef.current?.stopAllVoices();
        setStudentActions(ALL_ATTENTIVE_ACTIONS);
        setCalmScore(84);
        setActiveDialogueLines([]);
        setActiveSceneIndex(2);
        setSceneStatusBanner(
          'הכיתה פתחה מחברות ואיתי שקט! המשך ללמד — בעוד כמה שניות איתי יחזור להתלחש...'
        );
        pendingTimerRef.current = window.setTimeout(() => {
          if (phaseRef.current !== 'practice') return;
          setStudentActions({
            ...ALL_ATTENTIVE_ACTIONS,
            itai: 'whispering',
            moshe: 'fidgeting',
          });
          setCalmScore(64);
          setActiveDialogueLines([
            { studentId: 'itai', name: 'איתי', row: 2, line: 'משה, תראה רגע מה כתבתי כאן...' },
          ]);
          speakHebrewLine('itai', 2, 'מֹשֶׁה, תִּרְאֶה רֶגַע מָה כָּתַבְתִּי כָּאן.');
          setSceneStatusBanner(
            'סצנה 4: איתי שוב חזר להפריע! המשך ללמד ותוך כדי כך התקרב במעבר לכיוון שולחנו (עד ~2.8 רגל).'
          );
        }, 5000);
      } else if (sceneNum === 4) {
        audioEngineRef.current?.stopAllVoices();
        setStudentActions({ ...ALL_ATTENTIVE_ACTIONS, itai: 'fidgeting' });
        setCalmScore(72);
        setActiveSceneIndex(3);
        setSceneStatusBanner(
          'סצנה 5: הגעת סמוך לשולחן תוך כדי הוראה ואיתי עצר. הצבע על השאלה במחברת ואמור: ״איתי, עכשיו עובדים, תתחיל בשאלה הראשונה.״'
        );
      } else if (sceneNum === 5) {
        audioEngineRef.current?.stopAllVoices();
        setStudentActions(ALL_ATTENTIVE_ACTIONS);
        setCalmScore(80);
        setActiveDialogueLines([
          { studentId: 'itai', name: 'איתי', row: 2, line: 'טוב הרבי, אני מתחיל בשאלה א׳.' },
        ]);
        speakHebrewLine('itai', 2, 'טוֹב הָרַבִּי, אֲנִי מַתְחִיל בִּשְׁאֵלָה אָלֶף.');
        setActiveSceneIndex(4);
        setSceneStatusBanner(
          'סצנה 6: איתי עצר, פתח מחברת וכותב בשקט! חייך וחזק אותו מיד בלי להזכיר את ההפרעה (״יפה איתי, תודה שהתחלת לעבוד״).'
        );
      } else if (sceneNum === 6) {
        audioEngineRef.current?.stopAllVoices();
        setStudentActions(ALL_ATTENTIVE_ACTIONS);
        setCalmScore(88);
        setActiveSceneIndex(5);
        setSceneStatusBanner(
          'סצנה 7: מצוין! חזור למרכז הכיתה ושבח את הכיתה כולה (״אני רואה שרבים מכם עובדים בצורה מסודרת״).'
        );
        // Automatic final relapse after ~6.5s so Scene 8 choice triggers reliably like in demo
        pendingTimerRef.current = window.setTimeout(() => {
          if (phaseRef.current !== 'practice') return;
          setCompletedScenes((prev) => (prev.includes(7) ? prev : [...prev, 7]));
          setStudentActions({
            ...ALL_ATTENTIVE_ACTIONS,
            itai: 'whispering',
          });
          setCalmScore(70);
          setActiveSceneIndex(6);
          setActiveDialogueLines([
            { studentId: 'itai', name: 'איתי', row: 2, line: 'רגע משה, איזה מחק יש לך?' },
          ]);
          speakHebrewLine('itai', 2, 'רֶגַע מֹשֶׁה, אֵיזֶה מַחַק יֵשׁ לְךָ?');
          setSceneStatusBanner(
            'סצנה 8: איתי חזר שוב להפריע! במקום מאבק כוח, הצע לו 2 אפשרויות (להמשיך לעבוד כאן או לעבור לשולחן הפנוי).'
          );
        }, 6500);
      } else if (sceneNum === 7) {
        audioEngineRef.current?.stopAllVoices();
        setStudentActions(ALL_ATTENTIVE_ACTIONS);
        setCalmScore(90);
        setActiveSceneIndex(6);
        setSceneStatusBanner('הכיתה כולה עובדת בשקט! המשך רגע ונראה איך איתי מגיב...');
        pendingTimerRef.current = window.setTimeout(() => {
          if (phaseRef.current !== 'practice') return;
          setStudentActions({
            ...ALL_ATTENTIVE_ACTIONS,
            itai: 'whispering',
          });
          setCalmScore(70);
          setActiveDialogueLines([
            { studentId: 'itai', name: 'איתי', row: 2, line: 'רגע משה, איזה מחק יש לך?' },
          ]);
          speakHebrewLine('itai', 2, 'רֶגַע מֹשֶׁה, אֵיזֶה מַחַק יֵשׁ לְךָ?');
          setSceneStatusBanner(
            'סצנה 8: איתי חזר להפריע. במקום מאבק כוח, הצע לו 2 אפשרויות (להמשיך לעבוד כאן או לעבור לשולחן הפנוי).'
          );
        }, 5000);
      } else if (sceneNum === 8) {
        audioEngineRef.current?.stopAllVoices();
        const moveDesk = option === 'move_desk';
        if (moveDesk) {
          setMovedToFocusDeskId('itai');
          setActiveDialogueLines([
            {
              studentId: 'itai',
              name: 'איתי',
              row: 1,
              line: 'אני עובר לשולחן הפנוי כדי להתרכז, הרבי.',
            },
          ]);
          speakHebrewLine('itai', 1, 'אֲנִי עוֹבֵר לַשֻּׁלְחָן הַפָּנוּי כְּדֵי לְהִתְרַכֵּז, הָרַבִּי.');
        } else {
          setActiveDialogueLines([
            {
              studentId: 'itai',
              name: 'איתי',
              row: 2,
              line: 'אני בוחר להמשיך לעבוד כאן בשקט, הרבי.',
            },
          ]);
          speakHebrewLine('itai', 2, 'אֲנִי בּוֹחֵר לְהַמְשִׁיךְ לַעֲבֹד כָּאן בְּשֶׁקֶט, הָרַבִּי.');
        }
        setStudentActions(ALL_ATTENTIVE_ACTIONS);
        setCalmScore(88);
        setActiveSceneIndex(7);
        setSceneStatusBanner(
          'סצנה 9: איתי עצר וחזר ללמידה! המשך מיד ללמד בלי להיתקע בהפרעה (״מצוין, עכשיו נבדוק יחד איך פותרים את השאלה״).'
        );
      } else if (sceneNum === 9) {
        audioEngineRef.current?.stopAllVoices();
        setStudentActions(ALL_ATTENTIVE_ACTIONS);
        setCalmScore(96);
        setSceneStatusBanner(
          'כל הכבוד! השלמת את כל סצנות 2–9. לחץ ״סיים תגובת המלמד״ לקבלת הערכת מאמן מלאה.'
        );
      }
    },
    [liveSession.messageText.length, speakHebrewLine]
  );

  const advanceFromSceneRef = useRef(advanceFromScene);
  advanceFromSceneRef.current = advanceFromScene;

  // Immediately pause Itai's disturbing chatter when the teacher starts speaking to address him
  const micLevelRef = useRef<number>(0);
  micLevelRef.current = liveSession.micLevel;
  const prevMsgLenRef = useRef<number>(0);
  useEffect(() => {
    if (phase !== 'practice' || !liveSession.isResponding) {
      prevMsgLenRef.current = liveSession.messageText.length;
      return;
    }
    const grew = liveSession.messageText.length > prevMsgLenRef.current;
    prevMsgLenRef.current = liveSession.messageText.length;
    if (liveSession.micLevel > 0.08 || grew) {
      lastTeacherSpeechAtRef.current = Date.now();
      if (
        studentActionsRef.current.itai === 'chatting' ||
        studentActionsRef.current.itai === 'whispering'
      ) {
        audioEngineRef.current?.stopAllVoices();
      }
    }
  }, [liveSession.isResponding, liveSession.messageText.length, liveSession.micLevel, phase]);

  // Spoken boy chatter loop in Practice Mode whenever Itai is disrupting (pauses while teacher speaks)
  useEffect(() => {
    if (phase !== 'practice' || !studentsActive || audioMuted || isEvaluating) return;
    const isDisrupting =
      studentActions.itai === 'chatting' || studentActions.itai === 'whispering';
    if (!isDisrupting) return;

    const chatterBank =
      activeSceneIndex <= 1
        ? [
            'מֹשֶׁה, שָׁמַעְתָּ מָה הָיָה בַּהַפְסָקָה? חַכֵּה שְׁנִיָּה אֲנִי מְסַפֵּר לְךָ.',
            'מֹשֶׁה, רָאִיתָ אֶת הַכַּדּוּר בֶּחָצֵר?',
          ]
        : activeSceneIndex <= 4
          ? [
              'מֹשֶׁה, תִּרְאֶה רֶגַע מָה כָּתַבְתִּי כָּאן.',
              'מֹשֶׁה, בְּאֵיזֶה עַמּוּד אֲנַחְנוּ עַכְשָׁו?',
            ]
          : [
              'רֶגַע מֹשֶׁה, אֵיזֶה מַחַק יֵשׁ לְךָ?',
              'מֹשֶׁה, תָּבִיא לִי רֶגַע אֶת הָעִפָּרוֹן.',
            ];

    let idx = 0;
    const playLine = () => {
      if (
        micLevelRef.current > 0.08 ||
        Date.now() - lastTeacherSpeechAtRef.current < 2600
      ) {
        return;
      }
      const line = chatterBank[idx % chatterBank.length];
      idx++;
      speakHebrewLine('itai', 2, line, 'student', 0.95);
    };

    const firstTimer = window.setTimeout(playLine, 400);
    const repeatTimer = window.setInterval(playLine, 4600);
    return () => {
      clearTimeout(firstTimer);
      clearInterval(repeatTimer);
    };
  }, [
    activeSceneIndex,
    audioMuted,
    isEvaluating,
    phase,
    resetKey,
    speakHebrewLine,
    studentActions.itai,
    studentsActive,
  ]);

  // Automatic real-time local detection (0 API calls!) of teacher speech + proximity per scene 2..9
  useEffect(() => {
    if (phase !== 'practice' || !studentsActive || isEvaluating) return;
    // Cooldown prevents one multi-clause sentence from skipping two scenes immediately
    if (Date.now() - lastSceneAdvanceAtRef.current < 2200) return;
    const recentSlice = liveSession.messageText.slice(stageCursorRef.current).trim();
    const sceneNum = activeSceneIndex + 2;

    if (
      sceneNum === 2 &&
      recentSlice &&
      (SCENE_2_REGEX.test(recentSlice) || recentSlice.length >= 14)
    ) {
      advanceFromScene(0);
    } else if (
      sceneNum === 3 &&
      recentSlice &&
      (SCENE_3_REGEX.test(recentSlice) || recentSlice.length >= 16)
    ) {
      advanceFromScene(1);
    } else if (
      sceneNum === 4 &&
      proximityFeet <= 2.95 &&
      (SCENE_4_TEACHING_REGEX.test(recentSlice) || recentSlice.length >= 14)
    ) {
      advanceFromScene(2);
    } else if (
      sceneNum === 5 &&
      recentSlice &&
      (SCENE_5_BOUNDARY_REGEX.test(recentSlice) || recentSlice.length >= 14)
    ) {
      advanceFromScene(3);
    } else if (
      sceneNum === 6 &&
      recentSlice &&
      (SCENE_6_PRAISE_ITAI_REGEX.test(recentSlice) || recentSlice.length >= 16)
    ) {
      advanceFromScene(4);
    } else if (
      sceneNum === 7 &&
      recentSlice &&
      (SCENE_7_PRAISE_CLASS_REGEX.test(recentSlice) || recentSlice.length >= 16)
    ) {
      advanceFromScene(5);
    } else if (
      sceneNum === 8 &&
      recentSlice &&
      (SCENE_8_CHOICE_REGEX.test(recentSlice) || recentSlice.length >= 16)
    ) {
      const wantsDesk = /(לעבור|שולחן\s+הפנוי|empty\s+desk|other\s+desk|move)/i.test(recentSlice);
      advanceFromScene(6, wantsDesk ? 'move_desk' : 'stay');
    } else if (
      sceneNum === 9 &&
      recentSlice &&
      (SCENE_9_RESUME_REGEX.test(recentSlice) || recentSlice.length >= 16)
    ) {
      advanceFromScene(7);
    }
  }, [
    activeSceneIndex,
    advanceFromScene,
    isEvaluating,
    liveSession.messageText,
    phase,
    proximityFeet,
    studentsActive,
  ]);

  const waitDemoMs = (ms: number, guard: { aborted: boolean }) =>
    new Promise<boolean>((resolve) => {
      const id = window.setTimeout(() => resolve(!guard.aborted), ms);
      if (guard.aborted) {
        clearTimeout(id);
        resolve(false);
      }
    });

  const stopDemoPlayback = useCallback(() => {
    demoAbortRef.current.aborted = true;
    activeDemoAudioRef.current?.pause();
    activeDemoAudioRef.current = null;
    if (pendingTimerRef.current) {
      clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
    audioEngineRef.current?.stopAllVoices();
  }, []);

  // Full choreographed 3D Model Teacher Demonstration across Scenes 2–9
  const startDemonstration = useCallback(async () => {
    stopDemoPlayback();
    const guard = { aborted: false };
    demoAbortRef.current = guard;

    evalAbortRef.current?.abort();
    if (liveSession.isResponding) {
      liveSession.stopTeacherResponse(false);
    }

    await audioEngineRef.current?.init().catch(() => {});

    setPhase('demo_running');
    setActiveSceneIndex(0);
    setCompletedScenes([]);
    setMovedToFocusDeskId(null);
    setStudentsActive(true);
    setStudentActions(INITIAL_ACTIONS);
    setCalmScore(58);
    setDemoTeacherQuote('');
    setEvaluation(null);
    setFeedbackVisible(false);
    setEvalError(null);

    // Scene 2: Quiet, authoritative individual request without stopping class or shaming Itai
    setDemoStepLabel('סצנה 2: המלמד מביט באיתי ופונה אליו בשמו בשקט ובכבוד מבלי להביך');
    setSceneStatusBanner('הדגמה · סצנה 2: פנייה שקטה לאיתי בלי צעקות ובלי איומים.');
    setDemoTeacherState({ pose: 'scene2_calm_address', smileIntensity: 0.42 });
    setActiveDialogueLines([
      {
        studentId: 'itai',
        name: 'איתי',
        row: 2,
        line: 'משה, שמעת מה היה בהפסקה? חכה שנייה...',
      },
    ]);
    speakHebrewLine('itai', 2, 'מֹשֶׁה, שָׁמַעְתָּ מָה הָיָה בַּהַפְסָקָה?');
    if (!(await waitDemoMs(1700, guard))) return;

    const line2 = 'איתי, אני מבקש שתצטרף אלינו ותתארגן.';
    setDemoTeacherQuote(line2);
    await speakCoachDemoLine(line2, guard);
    if (guard.aborted) return;

    setStudentActions({ ...ALL_ATTENTIVE_ACTIONS, itai: 'calming' });
    setCalmScore(72);
    setActiveDialogueLines([
      { studentId: 'itai', name: 'איתי', row: 2, line: 'סליחה הרבי, אני מתארגן.' },
    ]);
    speakHebrewLine('itai', 2, 'סְלִיחָה הָרַבִּי, אֲנִי מִתְאַרְגֵּן.');
    setCompletedScenes([2]);
    if (!(await waitDemoMs(1400, guard))) return;

    // Scene 3: Start lesson clearly from chalkboard
    setActiveSceneIndex(1);
    setDemoStepLabel('סצנה 3: פתיחת השיעור מהלוח — הוראה קצרה וברורה לפתוח מחברות');
    setSceneStatusBanner('הדגמה · סצנה 3: המלמד מצביע על הלוח ומבקש לפתוח מחברות.');
    setDemoTeacherState({ pose: 'scene3_board_start', smileIntensity: 0.52 });
    setStudentActions(ALL_ATTENTIVE_ACTIONS);
    setCalmScore(82);
    setActiveDialogueLines([]);
    const line3 = 'פתחו בבקשה את המחברות. היום נתחיל בנושא חדש. תסתכלו על הלוח.';
    setDemoTeacherQuote(line3);
    await speakCoachDemoLine(line3, guard);
    if (guard.aborted) return;
    setCompletedScenes([2, 3]);
    if (!(await waitDemoMs(1100, guard))) return;

    // Scene 4: Itai whispers again -> teacher walks smoothly down the aisle WITHOUT stopping instruction
    setActiveSceneIndex(2);
    setDemoStepLabel('סצנה 4: איתי שוב מתלחש — המלמד ממשיך ללמד ומתקרב במעבר לשולחנו');
    setSceneStatusBanner('הדגמה · סצנה 4: קרבה פיזית מודעת תוך כדי המשך ההסבר בלי להיתקע.');
    setStudentActions({ ...ALL_ATTENTIVE_ACTIONS, itai: 'whispering', moshe: 'fidgeting' });
    setCalmScore(64);
    setActiveDialogueLines([
      { studentId: 'itai', name: 'איתי', row: 2, line: 'משה, תראה רגע מה כתבתי כאן...' },
    ]);
    speakHebrewLine('itai', 2, 'מֹשֶׁה, תִּרְאֶה רֶגַע מָה כָּתַבְתִּי כָּאן.');
    if (!(await waitDemoMs(1500, guard))) return;

    setDemoTeacherState({ pose: 'scene4_walk_teach', smileIntensity: 0.45 });
    const line4 = 'השלב הראשון הוא לקרוא את השאלה ולזהות מה מבקשים מאיתנו.';
    setDemoTeacherQuote(line4);
    await speakCoachDemoLine(line4, guard);
    if (guard.aborted) return;
    setCompletedScenes([2, 3, 4]);
    if (!(await waitDemoMs(900, guard))) return;

    // Scene 5: Pause calmly by desk, point to notebook (not student), give short clear boundary
    setActiveSceneIndex(3);
    setDemoStepLabel('סצנה 5: עצירה ליד השולחן, הצבעה על השאלה במחברת והצבת גבול קצר וענייני');
    setSceneStatusBanner('הדגמה · סצנה 5: המלמד מצביע על המחברת בלי ויכוח ובלי לחזור שוב ושוב.');
    setDemoTeacherState({ pose: 'scene5_desk_boundary', smileIntensity: 0.35 });
    setStudentActions({ ...ALL_ATTENTIVE_ACTIONS, itai: 'fidgeting' });
    setCalmScore(70);
    const line5 = 'איתי, עכשיו עובדים. תתחיל בבקשה בשאלה הראשונה.';
    setDemoTeacherQuote(line5);
    await speakCoachDemoLine(line5, guard);
    if (guard.aborted) return;
    setCompletedScenes([2, 3, 4, 5]);
    if (!(await waitDemoMs(1100, guard))) return;

    // Scene 6: Itai starts writing -> immediate warm smile & concise praise (no mention of disruption)
    setActiveSceneIndex(4);
    setDemoStepLabel('סצנה 6: איתי מתחיל לעבוד — חיוך קטן וחיזוק ספציפי ומיידי בלי להזכיר את ההפרעה');
    setSceneStatusBanner('הדגמה · סצנה 6: חיזוק חיובי מיידי כשרואים שינוי לטובה.');
    setStudentActions(ALL_ATTENTIVE_ACTIONS);
    setCalmScore(82);
    setActiveDialogueLines([
      { studentId: 'itai', name: 'איתי', row: 2, line: 'טוב הרבי, אני מתחיל בשאלה א׳.' },
    ]);
    speakHebrewLine('itai', 2, 'טוֹב הָרַבִּי, אֲנִי מַתְחִיל בִּשְׁאֵלָה אָלֶף.');
    if (!(await waitDemoMs(1300, guard))) return;

    setDemoTeacherState({ pose: 'scene6_praise_itai', smileIntensity: 0.92 });
    const line6 = 'יפה, איתי. תודה שהתחלת לעבוד.';
    setDemoTeacherQuote(line6);
    await speakCoachDemoLine(line6, guard);
    if (guard.aborted) return;
    setCompletedScenes([2, 3, 4, 5, 6]);
    if (!(await waitDemoMs(1000, guard))) return;

    // Scene 7: Return to center front & praise whole class warmly
    setActiveSceneIndex(5);
    setDemoStepLabel('סצנה 7: חזרה למרכז הכיתה ושבח חם לכיתה כולה על עבודה מסודרת');
    setSceneStatusBanner('הדגמה · סצנה 7: חיזוק התלמידים העובדים בשקט כדי לבסס נורמה כיתתית.');
    setDemoTeacherState({ pose: 'scene7_praise_class', smileIntensity: 0.85 });
    setCalmScore(90);
    setActiveDialogueLines([]);
    const line7 = 'אני רואה שרבים מכם כבר התחילו לעבוד בצורה מסודרת. מצוין.';
    setDemoTeacherQuote(line7);
    await speakCoachDemoLine(line7, guard);
    if (guard.aborted) return;
    setCompletedScenes([2, 3, 4, 5, 6, 7]);
    if (!(await waitDemoMs(1100, guard))) return;

    // Scene 8: Itai slips once more -> structured 2-option choice without power struggle
    setActiveSceneIndex(6);
    setDemoStepLabel('סצנה 8: כשהפרעה חוזרת — הצעת 2 אפשרויות מקובלות במקום מאבק כוח');
    setSceneStatusBanner('הדגמה · סצנה 8: בחירה בין עבודה במקומו לבין השולחן הפנוי להתרכזות.');
    setStudentActions({ ...ALL_ATTENTIVE_ACTIONS, itai: 'whispering' });
    setCalmScore(68);
    setActiveDialogueLines([
      { studentId: 'itai', name: 'איתי', row: 2, line: 'רגע משה, איזה מחק יש לך?' },
    ]);
    speakHebrewLine('itai', 2, 'רֶגַע מֹשֶׁה, אֵיזֶה מַחַק יֵשׁ לְךָ?');
    if (!(await waitDemoMs(1400, guard))) return;

    setDemoTeacherState({ pose: 'scene8_offer_choice', smileIntensity: 0.48 });
    const line8 = 'איתי, אתה יכול להמשיך לעבוד כאן, או לעבור לשולחן הפנוי כדי להתרכז. תבחר בבקשה.';
    setDemoTeacherQuote(line8);
    await speakCoachDemoLine(line8, guard);
    if (guard.aborted) return;

    setMovedToFocusDeskId('itai');
    setStudentActions(ALL_ATTENTIVE_ACTIONS);
    setCalmScore(90);
    setActiveDialogueLines([
      { studentId: 'itai', name: 'איתי', row: 1, line: 'אני עובר לשולחן הפנוי כדי להתרכז, הרבי.' },
    ]);
    speakHebrewLine('itai', 1, 'אֲנִי עוֹבֵר לַשֻּׁלְחָן הַפָּנוּי כְּדֵי לְהִתְרַכֵּז, הָרַבִּי.');
    setCompletedScenes([2, 3, 4, 5, 6, 7, 8]);
    if (!(await waitDemoMs(1600, guard))) return;

    // Scene 9: Immediately back to teaching without dwelling on the disruption
    setActiveSceneIndex(7);
    setDemoStepLabel('סצנה 9: חזרה מיידית ללמידה עם הכיתה בלי להיתקע בהפרעה');
    setSceneStatusBanner('הדגמה · סצנה 9: המלמד ממשיך מיד בשיעור בסמכות רגועה.');
    setDemoTeacherState({ pose: 'scene9_resume_teach', smileIntensity: 0.65 });
    setActiveDialogueLines([]);
    setCalmScore(96);
    const line9 = 'מצוין. עכשיו נבדוק יחד איך פותרים את השאלה.';
    setDemoTeacherQuote(line9);
    await speakCoachDemoLine(line9, guard);
    if (guard.aborted) return;

    setCompletedScenes([2, 3, 4, 5, 6, 7, 8, 9]);
    setPhase('demo_done');
    setDemoStepLabel('ההדגמה הושלמה — לחץ על ״עבור לתרגול עצמי״ כדי לתרגל בעצמך מול איתי והכיתה');
    setSceneStatusBanner('סיימת לצפות בהדגמה! לחץ על ״עבור לתרגול עצמי״ כדי ליישם את השלבים בקולך.');
  }, [liveSession, speakCoachDemoLine, speakHebrewLine, stopDemoPlayback]);

  const enterPracticeMode = useCallback(() => {
    stopDemoPlayback();
    audioEngineRef.current?.init().catch(() => {});
    evalAbortRef.current?.abort();
    if (liveSession.isResponding) {
      liveSession.stopTeacherResponse(false);
    }
    setPhase('practice');
    setDemoTeacherQuote('');
    setDemoStepLabel('');
    setResetKey(`lessonflow-${Date.now()}`);
    setActiveSceneIndex(0);
    setCompletedScenes([]);
    setProximityFeet(5.0);
    closestProximityRef.current = 5.0;
    stageCursorRef.current = 0;
    lastSceneAdvanceAtRef.current = 0;
    lastTeacherSpeechAtRef.current = 0;
    setCalmScore(58);
    setStudentsActive(true);
    setStudentActions(INITIAL_ACTIONS);
    setMovedToFocusDeskId(null);
    setEvaluation(null);
    setEvalError(null);
    setFeedbackVisible(false);
    setTurnHistory([]);
    setActiveDialogueLines([
      {
        studentId: 'itai',
        name: 'איתי',
        row: 2,
        line: 'משה, שמעת מה היה בהפסקה? חכה שנייה אני מספר לך...',
      },
    ]);
    setSceneStatusBanner(
      'סצנה 2: איתי מדבר עם משה. פנה אליו בשקט ובקש שיצטרף ויתארגן.'
    );
    practiceStartTimeRef.current = Date.now();
  }, [liveSession, stopDemoPlayback]);

  const resetDemoScene = useCallback(() => {
    stopDemoPlayback();
    evalAbortRef.current?.abort();
    if (liveSession.isResponding) {
      liveSession.stopTeacherResponse(false);
    }
    setPhase('demo_idle');
    setResetKey(`lessonflow-demo-${Date.now()}`);
    setActiveSceneIndex(0);
    setCompletedScenes([]);
    setProximityFeet(5.0);
    closestProximityRef.current = 5.0;
    stageCursorRef.current = 0;
    lastSceneAdvanceAtRef.current = 0;
    lastTeacherSpeechAtRef.current = 0;
    setCalmScore(58);
    setStudentsActive(true);
    setStudentActions(INITIAL_ACTIONS);
    setMovedToFocusDeskId(null);
    setEvaluation(null);
    setEvalError(null);
    setFeedbackVisible(false);
    setTurnHistory([]);
    setDemoTeacherQuote('');
    setDemoTeacherState({ pose: 'scene2_calm_address', smileIntensity: 0.45 });
    setDemoStepLabel(
      'מוכן להדגמת מלמד (סצנות 2–9): התמודדות רגועה, קרבה במעבר, בחירה וחזרה להוראה'
    );
    setActiveDialogueLines([
      {
        studentId: 'itai',
        name: 'איתי',
        row: 2,
        line: 'משה, שמעת מה היה בהפסקה? חכה שנייה אני מספר לך...',
      },
    ]);
    setSceneStatusBanner(
      'סצנה 2: איתי מדבר עם משה. פנה אליו בשקט ובקש שיצטרף ויתארגן.'
    );
    practiceStartTimeRef.current = Date.now();
  }, [liveSession, stopDemoPlayback]);

  const handleResetAll = useCallback(() => {
    if (phase === 'practice') {
      enterPracticeMode();
    } else {
      resetDemoScene();
    }
  }, [enterPracticeMode, phase, resetDemoScene]);

  const handlePlayCueAt = useCallback((seekSec: number) => {
    const el = companionAudioRef.current;
    if (!el) return;
    el.currentTime = seekSec;
    el.play().catch(() => {});
  }, []);

  const renderStepIcon = (status: TwoWeekStepCheck['status']) => {
    if (status === 'done') return <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />;
    if (status === 'partial') return <Compass className="w-4 h-4 text-amber-600 shrink-0" />;
    return <XCircle className="w-4 h-4 text-rose-600 shrink-0" />;
  };

  const completedCount = completedScenes.length;
  const focusRow = useMemo<1 | 2 | 3>(() => (movedToFocusDeskId ? 1 : 2), [movedToFocusDeskId]);

  return (
    <div className="space-y-2.5">
      {/* Compact Header Summary Strip */}
      <section className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E0D5] pb-2">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <h1 className="font-display text-lg sm:text-xl font-bold text-[#1C1917] tracking-tight">
            תרגול המשך השיעור: התמודדות עם הפרעה מתמשכת (סצנות 2–9)
          </h1>
          <span className="text-xs text-[#57534E] tabular-nums">
            סצנה נוכחית {currentScene.sceneNumber}/9 · הושלמו {completedCount}/8 · תלמיד מרכזי: איתי (שורה 2)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={startDemonstration}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E3A8A] hover:bg-[#172E6E] text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
          >
            <Play className="w-3.5 h-3.5" />
            {phase === 'demo_idle' ? 'הפעל הדגמת מלמד' : 'הפעל הדגמה מחדש'}
          </button>
          <button
            type="button"
            onClick={resetDemoScene}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#DFD8CA] bg-white hover:bg-[#F3EFE6] text-xs font-medium text-[#1C1917] whitespace-nowrap shrink-0 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#1E3A8A]" />
            איפוס הדגמה
          </button>
          <button
            type="button"
            onClick={enterPracticeMode}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
          >
            {phase === 'practice' ? <RotateCcw className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
            {phase === 'practice' ? 'איפוס סצנת תרגול' : 'עבור לתרגול עצמי'}
          </button>
          {onBackToDiscipline && (
            <button
              type="button"
              onClick={onBackToDiscipline}
              className="px-3 py-1.5 rounded-lg border border-[#DFD8CA] bg-[#FAF8F4] hover:bg-[#EDE9E0] text-xs font-medium text-[#1C1917] whitespace-nowrap shrink-0 transition-colors"
            >
              חזור לתרחישים
            </button>
          )}
        </div>
      </section>

      {/* Two-Zone Sandbox Layout (~67% Stage, ~33% Scene Deck & Coaching) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left/Top Stage (~67% width) */}
        <div className="lg:col-span-8 space-y-2.5">
          {/* Live Scene Cue Banner */}
          <div className="bg-white border border-[#E2DDD2] rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="text-xs font-semibold text-[#1E3A8A]">
                סצנה {currentScene.sceneNumber}: {currentScene.title}
                {phase !== 'practice' ? ' · מצב הדגמה' : ' · מצב תרגול'}
              </div>
              <p className="text-xs text-[#1C1917] leading-snug">{sceneStatusBanner}</p>
            </div>
            <button
              type="button"
              onClick={() => handlePlayCueAt(currentScene.audioSeekSeconds)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#DFD8CA] bg-[#FAF8F4] hover:bg-[#EDE9E0] text-xs font-medium text-[#1C1917] whitespace-nowrap shrink-0 transition-colors"
            >
              <Play className="w-3 h-3 text-[#1E3A8A]" />
              האזן לקטע בהקלטה
            </button>
          </div>

          <ClassroomViewport
            resetKey={resetKey}
            students={LESSON_FLOW_STUDENTS}
            includeEmptyFocusDesk
            movedToFocusDeskStudentId={movedToFocusDeskId}
            enableDemoTeacher
            demoTeacherMode={phase === 'practice' ? 'practice' : 'demo'}
            demoTeacherState={demoTeacherState}
            demoTeacherQuote={demoTeacherQuote}
            demoStepLabel={demoStepLabel}
            onResetDemo={resetDemoScene}
            onResetPractice={enterPracticeMode}
            demoTopControls={
              <>
                <button
                  type="button"
                  onClick={startDemonstration}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1E3A8A] hover:bg-[#172E6E] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" />
                  {phase === 'demo_idle' ? 'הפעל הדגמת מלמד' : 'הפעל הדגמה מחדש'}
                </button>
                {phase === 'demo_running' && (
                  <button
                    type="button"
                    onClick={resetDemoScene}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DFD8CA] bg-white hover:bg-[#F3EFE6] text-xs font-semibold text-[#1C1917] transition-colors whitespace-nowrap"
                  >
                    <Square className="w-3 h-3 text-rose-600" />
                    עצור הדגמה
                  </button>
                )}
                <button
                  type="button"
                  onClick={enterPracticeMode}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  <Mic className="w-3.5 h-3.5" />
                  עבור לתרגול עצמי
                </button>
              </>
            }
            proximityFeet={proximityFeet}
            onProximityChange={setProximityFeet}
            webcamProximityActive={webcamProximityActive}
            onToggleWebcamProximity={setWebcamProximityActive}
            hasWebcam={liveSession.cameraActive}
            trackingLive={liveSession.trackingLive}
            studentActions={studentActions}
            focusStudentIds={['itai']}
            focusRow={focusRow}
            calmScore={calmScore}
            studentsActive={studentsActive}
            onToggleStudentsActive={() => {
              handleInitAudio();
              setStudentsActive((v) => !v);
            }}
            isTeacherResponding={liveSession.isResponding}
            onToggleTeacherResponse={() => {
              handleInitAudio();
              if (liveSession.isResponding) {
                liveSession.stopTeacherResponse(true);
              } else {
                liveSession.startTeacherResponse();
              }
            }}
            isEvaluating={isEvaluating}
            evalError={evalError}
            canRetryEvaluation={Boolean(lastSubmissionRef.current)}
            onRetryEvaluation={() => {
              if (lastSubmissionRef.current) {
                handleSubmitLessonFlow(lastSubmissionRef.current);
              }
            }}
            teacherStream={liveSession.stream}
            faceBox={liveSession.faceBox}
            teacherMicLevel={liveSession.micLevel}
            liveTranscript={liveSession.messageText}
            hasFeedbackReady={Boolean(evaluation)}
            feedbackVisible={feedbackVisible}
            onOpenFeedback={() => setFeedbackVisible((v) => !v)}
            activeDialogueLines={activeDialogueLines}
            audioMetrics={audioMetrics}
            audioMuted={audioMuted}
            onToggleAudioMute={() => setAudioMuted((m) => !m)}
            onInitAudio={handleInitAudio}
            onCameraPositionTick={(camZ) => {
              const engine = audioEngineRef.current;
              if (!engine) return;
              engine.updateTeacherPosition(camZ);
              const next = engine.getRowMetrics();
              setAudioMetrics((prev) =>
                Math.abs(prev.row1Db - next.row1Db) < 0.02 &&
                Math.abs(prev.row2Db - next.row2Db) < 0.02 &&
                Math.abs(prev.row3Db - next.row3Db) < 0.02
                  ? prev
                  : next
              );
            }}
            onReplayStudentLine={(line) =>
              speakHebrewLine(line.studentId, line.row, line.line)
            }
          />
        </div>

        {/* Right Deck (~33% width): Scene Progression, Live Controls & Coaching */}
        <div className="lg:col-span-4 space-y-2.5">
          {evalError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900 flex flex-wrap items-center justify-between gap-2">
              <span>{evalError}</span>
              {lastSubmissionRef.current && !isEvaluating && (
                <button
                  type="button"
                  onClick={() =>
                    lastSubmissionRef.current && handleSubmitLessonFlow(lastSubmissionRef.current)
                  }
                  className="px-2.5 py-1 rounded-md bg-rose-700 hover:bg-rose-800 text-white font-semibold whitespace-nowrap"
                >
                  נסה שוב
                </button>
              )}
            </div>
          )}

          {/* Live Voice / Camera / Transcript Controls */}
          <section className="bg-white border border-[#E2DDD2] rounded-xl p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-[#1C1917] font-display truncate">
                  תרגול חי מול איתי והכיתה
                </h2>
                <span className="text-[11px] text-[#57534E] tabular-nums">
                  מרחק במעבר: {proximityFeet.toFixed(1)} רגל · {liveSession.trackingLive ? 'מצלמה פעילה' : 'שליטה ידנית'}
                </span>
              </div>
              <div className="inline-flex rounded-lg border border-[#DFD8CA] bg-[#F7F5F0] p-0.5 text-[11px] font-semibold shrink-0">
                <button
                  type="button"
                  onClick={() => liveSession.setSpeechLang('he-IL')}
                  className={`px-2 py-0.5 rounded-md whitespace-nowrap transition-colors ${
                    liveSession.speechLang === 'he-IL'
                      ? 'bg-[#1E3A8A] text-white'
                      : 'text-[#57534E] hover:text-[#1C1917]'
                  }`}
                >
                  עברית
                </button>
                <button
                  type="button"
                  onClick={() => liveSession.setSpeechLang('en-US')}
                  className={`px-2 py-0.5 rounded-md whitespace-nowrap transition-colors ${
                    liveSession.speechLang === 'en-US'
                      ? 'bg-[#1E3A8A] text-white'
                      : 'text-[#57534E] hover:text-[#1C1917]'
                  }`}
                >
                  English
                </button>
              </div>
            </div>

            {/* Aisle Walking Slider (mirrors Scene 4 gradual approach) */}
            <div className="space-y-1 pt-1 border-t border-[#F0ECE2]">
              <div className="flex items-center justify-between text-[11px] text-[#44403C]">
                <span className="inline-flex items-center gap-1 font-medium">
                  <Footprints className="w-3.5 h-3.5 text-[#1E3A8A]" />
                  הליכה במעבר (סצנה 4): {proximityFeet.toFixed(1)} רגל
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setWebcamProximityActive(false);
                      setProximityFeet(4.8);
                    }}
                    className="px-2 py-0.5 rounded bg-[#F7F5F0] hover:bg-[#EDE9E0] border border-[#DFD8CA] text-[11px]"
                  >
                    ללוח
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWebcamProximityActive(false);
                      setProximityFeet(2.4);
                    }}
                    className="px-2 py-0.5 rounded bg-[#F7F5F0] hover:bg-[#EDE9E0] border border-[#DFD8CA] text-[11px]"
                  >
                    ליד איתי
                  </button>
                </div>
              </div>
              <input
                type="range"
                aria-label="מרחק המורה משולחנו של איתי (רגל)"
                min={1.0}
                max={5.0}
                step={0.1}
                value={Math.round((6.0 - proximityFeet) * 10) / 10}
                onChange={(e) => {
                  handleInitAudio();
                  setWebcamProximityActive(false);
                  setProximityFeet(Math.round((6.0 - Number(e.target.value)) * 10) / 10);
                }}
                className="w-full accent-[#1E3A8A] cursor-pointer"
              />
            </div>

            <textarea
              rows={2}
              value={liveSession.messageText}
              onChange={(e) => liveSession.setMessageText(e.target.value)}
              placeholder="אמור בקול או הקלד את דבריך לסצנה הנוכחית..."
              className="w-full rounded-lg border border-[#DFD8CA] bg-[#FCFBF8] px-2.5 py-1.5 text-xs text-[#1C1917]"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={isEvaluating}
                onClick={() => {
                  handleInitAudio();
                  if (phase !== 'practice') {
                    enterPracticeMode();
                  }
                  if (liveSession.isResponding) {
                    liveSession.stopTeacherResponse(true);
                  } else {
                    liveSession.startTeacherResponse();
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                  liveSession.isResponding
                    ? 'bg-rose-700 hover:bg-rose-800 text-white'
                    : 'bg-[#1E3A8A] hover:bg-[#172E6E] text-white'
                }`}
              >
                {isEvaluating ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    מנתח משוב...
                  </>
                ) : liveSession.isResponding ? (
                  <>
                    <Square className="w-3.5 h-3.5" />
                    סיים תרגול ושלח למשוב
                  </>
                ) : (
                  <>
                    <Mic className="w-3.5 h-3.5" />
                    התחל תרגול קולי ומצלמה
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={isEvaluating || liveSession.isResponding || phase === 'demo_running'}
                onClick={() => {
                  if (phase !== 'practice') {
                    stopDemoPlayback();
                    setPhase('practice');
                  }
                  practiceStartTimeRef.current = Date.now() - 20000;
                  liveSession.sendTypedMessage();
                }}
                className="px-3 py-1.5 rounded-lg border border-[#DFD8CA] bg-[#F7F5F0] hover:bg-[#EDE9E0] disabled:opacity-50 text-xs font-medium text-[#1C1917] whitespace-nowrap transition-colors"
              >
                שלח להערכה
              </button>
            </div>
          </section>

          {/* Interactive 8-Scene Progression Checklist (Scenes 2–9) */}
          <section className="bg-white border border-[#E2DDD2] rounded-xl p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#1C1917] font-display">
                רצף התרגול (סצנות 2–9)
              </h2>
              <span className="text-[11px] text-[#57534E] tabular-nums">
                {completedCount}/8 הושלמו
              </span>
            </div>

            <div className="divide-y divide-[#F0ECE2]">
              {EDITED_AUDIO_SCENES_2_TO_9.map((scene, idx) => {
                const isDone = completedScenes.includes(scene.sceneNumber);
                const isCurrent = idx === activeSceneIndex && !isDone;
                return (
                  <div key={scene.sceneNumber} className="py-2 first:pt-0.5 last:pb-0.5 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        {isDone ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-700 mt-0.5 shrink-0" />
                        ) : (
                          <Circle
                            className={`w-4 h-4 mt-0.5 shrink-0 ${
                              isCurrent ? 'text-[#1E3A8A]' : 'text-[#A8A29E]'
                            }`}
                          />
                        )}
                        <div className="min-w-0">
                          <div
                            className={`text-xs font-semibold ${
                              isCurrent
                                ? 'text-[#1E3A8A]'
                                : isDone
                                  ? 'text-emerald-900'
                                  : 'text-[#44403C]'
                            }`}
                          >
                            {scene.sceneNumber}. {scene.title}
                          </div>
                          {isCurrent && (
                            <>
                              <p className="text-[11px] text-[#57534E] leading-snug mt-0.5">
                                {scene.goal}
                              </p>
                              <p className="text-[11px] text-[#1C1917] mt-0.5">
                                {scene.sampleLine}
                              </p>
                            </>
                          )}
                        </div>
                      </div>

                      {isCurrent && phase === 'practice' && (
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          {scene.sceneNumber === 8 ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => advanceFromScene(idx, 'stay')}
                                className="px-2 py-1 rounded-md border border-[#DFD8CA] bg-[#FAF8F4] hover:bg-[#EDE9E0] text-[11px] font-medium text-[#1C1917] whitespace-nowrap"
                              >
                                בחר להישאר
                              </button>
                              <button
                                type="button"
                                onClick={() => advanceFromScene(idx, 'move_desk')}
                                className="px-2 py-1 rounded-md border border-[#1E3A8A] bg-[#1E3A8A] hover:bg-[#172E6E] text-[11px] font-medium text-white whitespace-nowrap"
                              >
                                לשולחן הפנוי
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => advanceFromScene(idx)}
                              className="px-2 py-1 rounded-md border border-[#DFD8CA] bg-[#FAF8F4] hover:bg-[#EDE9E0] text-[11px] font-medium text-[#1C1917] whitespace-nowrap"
                            >
                              בצע שלב
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Companion Recording Player (Synced to Scenes 2–9) */}
          <section className="bg-white border border-[#E2DDD2] rounded-xl p-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1C1917]">
                <Volume2 className="w-3.5 h-3.5 text-[#1E3A8A]" />
                הקלטת סצנות 2–9 (המשך השיעור)
              </span>
              <span className="text-[11px] text-[#57534E]">
                {companionPlaying ? 'מתנגן' : 'מוכן להשמעה'}
              </span>
            </div>
            <audio
              ref={companionAudioRef}
              controls
              preload="metadata"
              src="/assets/aistudio/classroom_routine_edited.mp3"
              onPlay={() => setCompanionPlaying(true)}
              onPause={() => setCompanionPlaying(false)}
              onEnded={() => setCompanionPlaying(false)}
              className="w-full h-9"
            />
          </section>

          {evaluation && evaluation.stepChecks.length > 0 && (
            <section className="bg-white border border-[#E2DDD2] rounded-xl p-3 space-y-2 max-h-48 overflow-y-auto">
              <h3 className="text-xs font-semibold text-[#1C1917] font-display">
                סיכום סצנות 2–9 ({evaluation.completedScenesCount}/8)
              </h3>
              <div className="space-y-1.5">
                {evaluation.stepChecks.map((chk, idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-1.5 text-[11px] bg-[#FAF8F4] border border-[#EAE5DA] rounded-lg px-2.5 py-1.5"
                  >
                    {renderStepIcon(chk.status)}
                    <div className="min-w-0">
                      <div className="font-semibold text-[#1C1917]">{chk.stepTitle}</div>
                      <div className="text-[#57534E] leading-snug">{chk.note}</div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <CoachingPanel
            latestCoaching={
              evaluation
                ? {
                    disciplineQuality: evaluation.disciplineQuality,
                    calmDelta: evaluation.calmDelta,
                    classResponseSummary: evaluation.classResponseSummary,
                    positiveFeedback: evaluation.positiveFeedback,
                    textAndWords: evaluation.textAndWords,
                    toneAndVoice: evaluation.toneAndVoice,
                    bodyLanguageAndPosture: evaluation.bodyLanguageAndPosture,
                    facialExpression: evaluation.facialExpression,
                    nextStepPrompt: evaluation.nextStepPrompt,
                  }
                : null
            }
            feedbackVisible={feedbackVisible}
            onToggleFeedbackVisible={() => setFeedbackVisible((v) => !v)}
            turnHistory={turnHistory}
            onPlayCoachAudio={async (txt) => {
              setIsPlayingCoachAudio(true);
              try {
                await speakHebrewLine('coach', 1, txt, 'coach');
              } finally {
                setIsPlayingCoachAudio(false);
              }
            }}
            isPlayingCoachAudio={isPlayingCoachAudio}
            onNextScenario={handleResetAll}
            calmScore={calmScore}
            nextActionLabel="תרגל סצנות שוב"
          />
        </div>
      </div>
    </div>
  );
}
