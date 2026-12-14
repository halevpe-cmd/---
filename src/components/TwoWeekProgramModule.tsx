import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  Footprints,
  Hand,
  Loader2,
  Maximize2,
  Mic,
  Minimize2,
  Play,
  RotateCcw,
  Square,
  Timer,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import {
  TeacherSubmissionPayload,
  useTeacherLiveSession,
} from '../hooks/useTeacherLiveSession';
import { SpatialAudioEngine } from '../simulation/SpatialAudioEngine';
import {
  TWO_WEEK_STUDENTS,
  TwoWeekRoutineScene,
} from '../simulation/TwoWeekRoutineScene';
import {
  StudentAction,
  TurnLogEntry,
  TwoWeekEvaluationResponse,
  TwoWeekStepCheck,
} from '../types/simulation';
import { CoachingPanel } from './CoachingPanel';

const FINGER_NAMES_HE = ['אגודל', 'אצבע מורה', 'אמה', 'קמיצה', 'זרת'];

const PRACTICE_BOY_CHATTER: Array<{
  studentId: string;
  row: 1 | 2 | 3;
  line: string;
  spokenLine: string;
}> = [
  {
    studentId: 'yossi',
    row: 1,
    line: 'דוד, איפה המחברת שלי? לא מצאתי אותה!',
    spokenLine: 'דוד, איפה המחברת שלי? לא מצאתי אותה!',
  },
  {
    studentId: 'david',
    row: 1,
    line: 'הנה, היא נפלה מתחת לשולחן שלך!',
    spokenLine: 'הִנֵּה, הִיא נָפְלָה מִתַּחַת לַשֻּׁלְחָן שֶׁלְּךָ!',
  },
  {
    studentId: 'moshe',
    row: 2,
    line: 'חבר׳ה, באיזה עמוד אנחנו לומדים היום?',
    spokenLine: 'חֶבְרֶה, בְּאֵיזֶה עַמּוּד אֲנַחְנוּ לוֹמְדִים הַיּוֹם?',
  },
  {
    studentId: 'shimmy',
    row: 1,
    line: 'מה הרבי אמר עכשיו?',
    spokenLine: 'מַה הוּא אָמַר?',
  },
  {
    studentId: 'sruli',
    row: 3,
    line: 'אלי, ראית מה קרה בהפסקה בחצר?',
    spokenLine: 'אֵלִי, רָאִיתָ מָה קָרָה בַּהַפְסָקָה בֶּחָצֵר?',
  },
  {
    studentId: 'avi',
    row: 2,
    line: 'מנדל, תזוז קצת, אתה מסתיר לי!',
    spokenLine: 'מֶנְדֶּל, תָּזוּז קְצָת, אַתָּה מַסְתִּיר לִי!',
  },
];

const PRACTICE_PARTIAL_CHATTER: Array<{
  studentId: string;
  row: 1 | 2 | 3;
  spokenLine: string;
}> = [
  { studentId: 'yossi', row: 1, spokenLine: 'רֶגַע, הָרַבִּי מֵרִים יָד...' },
  { studentId: 'moshe', row: 2, spokenLine: 'שֶׁקֶט חֶבְרֶה...' },
  { studentId: 'shimmy', row: 1, spokenLine: 'מַה הוּא אָמַר?' },
];

type PracticeQuietStage = 'noisy' | 'partly_quiet' | 'totally_quiet';

const PRAISE_CORE_PATTERN =
  '(?:יפה\\s+מאוד|כל\\s+הכבוד|יישר\\s+כוח|טוב\\s+מאוד|איזה\\s+יופי|מצוין|מצויין|נהדר|מעולה|אלוף|אלופים|יופי|אשריכם|צדיק|very\\s+good|good\\s+job|well\\s+done|nice\\s+job|excellent|great\\s+job)';
const STUDENT_NAMES_PATTERN =
  '(?:דוד|יוסי|משה|שימי|יעקב|אבי|מנדל|חיים|שרולי|אלי|נפתלי|פנחס|david|yossi|moshe|shimmy|yaakov|avi|mendel|chaim|sruli|eli|naftali|pinchas)';
const COMPLIMENT_PHRASE_REGEX = new RegExp(
  `${PRAISE_CORE_PATTERN}(?:\\s+(?:ל)?${STUDENT_NAMES_PATTERN})?|(?:יפה|טוב)\\s+(?:ל)?${STUDENT_NAMES_PATTERN}|${STUDENT_NAMES_PATTERN}(?:\\s+(?:[^,\\s]+\\s+){0,2}(?:${PRAISE_CORE_PATTERN}|יפה|טוב|good)|\\s+(?:פתח|יושב|התיישב|opened|sitting))`,
  'gi'
);
const FOLLOW_UP_GOOD_REQUEST_REGEX =
  /(בבקשה|אני מבקש|כולם בבקשה|בנחת|ברצון|עוד רגע|שאר התלמידים|מי שעוד עומד|מחכה לכם|מחכה לכולם|סומך עליכם|בואו נשב|קדימה כולם|אשמח שכולם|please|everyone\s+please|sit\s+quietly|waiting\s+for\s+everyone|rest\s+of\s+the\s+class)/i;
const TIMER_OR_BOOKS_REGEX =
  /(טיימר|שעון|מפעיל\s+(?:את\s+)?ה?טיימר|מתחיל\s+(?:את\s+)?ה?טיימר|שם\s+טיימר|לוחץ\s+על\s+ה?טיימר|ספר|ספרים|פתחו|תפתחו|לפתוח|עמוד|תוציאו|לשבת|שבו|במקומות|במקום|(?:שתי|שני|2|1|אחת)\s*דקות?|דקה|דקות|מיניטס?|מינוטס?|טו\s*מיניטס|וואן\s*מיניט|סיט\s*דאון|סיטס|או?פן\s*בוק|בוק\s*אופן|timer|start(?:ing)?\s+(?:the\s+)?timer|(?:one|two|1|2)\s*minutes?|books?\s*opened?|open\s+(?:your\s+)?books?|take\s+(?:your\s+)?seats?|in\s+(?:your\s+)?seats?|in\s+place|quiet(?:ly)?\s+(?:in\s+place\s+)?with\s+(?:your\s+)?(?:open\s+)?book|sit\s+down)/i;

function countDistinctCompliments(sliceText: string): number {
  if (!sliceText) return 0;
  COMPLIMENT_PHRASE_REGEX.lastIndex = 0;
  let count = 0;
  while (COMPLIMENT_PHRASE_REGEX.exec(sliceText) !== null) {
    count++;
  }
  return count;
}

interface TwoWeekProgramModuleProps {
  onBackToDiscipline: () => void;
}

export function TwoWeekProgramModule({ onBackToDiscipline }: TwoWeekProgramModuleProps) {
  const stageWrapperRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<TwoWeekRoutineScene | null>(null);
  const audioRef = useRef<SpatialAudioEngine | null>(null);
  const practiceVideoRef = useRef<HTMLVideoElement | null>(null);
  const demoAbortRef = useRef<{ aborted: boolean }>({ aborted: false });
  const practiceStartTimeRef = useRef<number>(0);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  const [phase, setPhase] = useState<'demo_idle' | 'demo_running' | 'demo_done' | 'practice'>('demo_idle');
  const [stepLabel, setStepLabel] = useState<string>('מוכן להדגמת השגרה של תוכנית שני השבועות');
  const [teacherQuote, setTeacherQuote] = useState<string>('');
  const [fingersOpen, setFingersOpen] = useState<number>(5);
  const [showHandBadge, setShowHandBadge] = useState<boolean>(false);
  const [boardWritten, setBoardWritten] = useState<boolean>(false);
  const [bonusMinutes, setBonusMinutes] = useState<number>(0);
  const [timerSecondsLeft, setTimerSecondsLeft] = useState<number | null>(null);
  const [audioMuted, setAudioMuted] = useState<boolean>(false);

  // Practice evaluation, 3-stage hand-signal silencing & staggered sitting state
  const [resetNonce, setResetNonce] = useState<number>(0);
  const [isEvaluating, setIsEvaluating] = useState<boolean>(false);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [evaluation, setEvaluation] = useState<TwoWeekEvaluationResponse | null>(null);
  const [feedbackVisible, setFeedbackVisible] = useState<boolean>(false);
  const [turnHistory, setTurnHistory] = useState<TurnLogEntry[]>([]);
  const [calmScore, setCalmScore] = useState<number>(35);
  const [isPlayingCoachAudio, setIsPlayingCoachAudio] = useState<boolean>(false);
  const [seatedStatusText, setSeatedStatusText] = useState<string>('כל התלמידים עומדים ומרעישים מחוץ למקומות');
  const [practiceQuietStage, setPracticeQuietStage] = useState<PracticeQuietStage>('noisy');
  const [handRound, setHandRound] = useState<1 | 2>(1);
  const [detectedFingersOpen, setDetectedFingersOpen] = useState<number | null>(null);
  const [booksRequestedLive, setBooksRequestedLive] = useState<boolean>(false);
  const [complimentsGiven, setComplimentsGiven] = useState<number>(0);
  const [goodRequestTriggered, setGoodRequestTriggered] = useState<boolean>(false);
  const [proximityFeet, setProximityFeet] = useState<number>(5.0);
  const [webcamProximityActive, setWebcamProximityActive] = useState<boolean>(true);
  const [chatterEpoch, setChatterEpoch] = useState<number>(0);

  const ttsCacheRef = useRef<Map<string, string>>(new Map());
  const ttsQuotaUntilRef = useRef<number>(0);
  const evalAbortRef = useRef<AbortController | null>(null);
  const lastSubmissionRef = useRef<TeacherSubmissionPayload | null>(null);
  const handDetectInFlightRef = useRef<boolean>(false);
  const handOpenStreakRef = useRef<number>(0);
  const handClosedStreakRef = useRef<number>(0);
  const handMissingStreakRef = useRef<number>(0);
  const remoteHandNextAllowedAtRef = useRef<number>(0);
  const partialQuietSinceRef = useRef<number>(0);
  const voiceEpochRef = useRef<number>(0);
  const quietStageRef = useRef<PracticeQuietStage>('noisy');
  quietStageRef.current = practiceQuietStage;
  const handRoundRef = useRef<1 | 2>(1);
  handRoundRef.current = handRound;
  const wasRound1QuietRef = useRef<boolean>(false);
  const round2DetectStartAtRef = useRef<number>(0);
  const booksRequestedRef = useRef<boolean>(false);
  booksRequestedRef.current = booksRequestedLive;
  const instructionCursorRef = useRef<number>(0);
  const instructionTimeRef = useRef<number>(0);
  const triggeredComplimentsRef = useRef<number>(0);
  const goodRequestTriggeredRef = useRef<boolean>(false);
  const messageTextRef = useRef<string>('');
  const autoStartPracticeOnResetRef = useRef<boolean>(false);
  const lastTextChangeAtRef = useRef<number>(0);
  const skipNextTextTsRef = useRef<boolean>(false);
  const lastTextComplimentAtRef = useRef<number>(0);
  const lastAudioComplimentAtRef = useRef<number>(0);
  const audioTurnInFlightRef = useRef<boolean>(false);
  const lastAudioTurnSentAtRef = useRef<number>(0);
  const audioTurnCooldownUntilRef = useRef<number>(0);

  useEffect(() => {
    const engine = new SpatialAudioEngine();
    audioRef.current = engine;

    if (mountRef.current) {
      const scene = new TwoWeekRoutineScene({ container: mountRef.current });
      scene.setMode('demo');
      scene.resetToNoisyClass();
      sceneRef.current = scene;
    }

    return () => {
      demoAbortRef.current.aborted = true;
      evalAbortRef.current?.abort();
      engine.dispose();
      audioRef.current = null;
      sceneRef.current?.dispose();
      sceneRef.current = null;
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

  useEffect(() => {
    sceneRef.current?.setTeacherProximityFeet(proximityFeet);
  }, [proximityFeet]);

  useEffect(() => {
    if (phase !== 'practice') return;
    const syncId = window.setInterval(() => {
      if (sceneRef.current && audioRef.current) {
        audioRef.current.updateTeacherPosition(sceneRef.current.getCurrentCameraZ());
      }
    }, 60);
    return () => clearInterval(syncId);
  }, [phase]);

  const toggleFullscreen = useCallback(() => {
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
  }, [isFullscreen]);

  // Countdown timer tick (2:00 -> 0:00)
  useEffect(() => {
    if (timerSecondsLeft === null || timerSecondsLeft <= 0) return;
    const t = window.setInterval(() => {
      setTimerSecondsLeft((prev) => (prev !== null && prev > 0 ? prev - 1 : prev));
    }, 1000);
    return () => clearInterval(t);
  }, [timerSecondsLeft]);

  const speakCoachLine = useCallback(async (text: string) => {
    const engine = audioRef.current;
    if (!engine || engine.isMuted()) return;
    await engine.init().catch(() => {});

    const clean = text.trim();
    if (!clean) return;
    const cached = ttsCacheRef.current.get(clean);
    if (cached) {
      const audio = new Audio(`data:audio/wav;base64,${cached}`);
      await new Promise<void>((res) => {
        audio.onended = () => res();
        audio.onerror = () => res();
        audio.play().catch(() => res());
      });
      return;
    }

    if (Date.now() > ttsQuotaUntilRef.current) {
      try {
        const resp = await fetch('/api/coach/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: clean, role: 'coach' }),
        });
        if (resp.ok) {
          const data = (await resp.json()) as {
            audioBase64?: string;
            fallbackToBrowserSpeech?: boolean;
          };
          if (data.fallbackToBrowserSpeech) {
            ttsQuotaUntilRef.current = Date.now() + 10 * 60 * 1000;
          } else if (data.audioBase64) {
            ttsCacheRef.current.set(clean, data.audioBase64);
            const audio = new Audio(`data:audio/wav;base64,${data.audioBase64}`);
            await new Promise<void>((res) => {
              audio.onended = () => res();
              audio.onerror = () => res();
              audio.play().catch(() => res());
            });
            return;
          }
        }
      } catch {
        // Fall through to browser speech
      }
    }

    await engine.speakHebrewFallback(clean, { role: 'coach' });
  }, []);

  const speakBoyLine = useCallback(
    async (studentId: string, row: 1 | 2 | 3, text: string, volumeScale = 1.0) => {
      const engine = audioRef.current;
      if (!engine || engine.isMuted()) return;
      const myEpoch = voiceEpochRef.current;
      await engine.init().catch(() => {});
      if (voiceEpochRef.current !== myEpoch || engine.isMuted()) return;

      const clean = text.trim();
      if (!clean) return;

      const student = TWO_WEEK_STUDENTS.find((s) => s.id === studentId);
      const studentX = student?.x ?? 0;
      const childLift = 1.21 + ((studentX + 2.5) / 5) * 0.08;
      const pitchOffset = ((studentX + 2.5) / 5) * 0.22 - 0.11;
      const cacheKey = `student::${studentId}::${clean}`;

      const cachedAudio = ttsCacheRef.current.get(cacheKey);
      if (cachedAudio) {
        if (voiceEpochRef.current !== myEpoch) return;
        const played = await engine.playSpatialWav(cachedAudio, row, studentX, childLift, volumeScale);
        if (played) return;
      }

      try {
        const resp = await fetch('/api/coach/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: clean, role: 'student', studentId }),
        });
        if (voiceEpochRef.current !== myEpoch || engine.isMuted()) return;
        if (resp.ok) {
          const data = (await resp.json()) as {
            audioBase64?: string;
            fallbackToBrowserSpeech?: boolean;
          };
          if (data.audioBase64) {
            ttsCacheRef.current.set(cacheKey, data.audioBase64);
            if (voiceEpochRef.current !== myEpoch || engine.isMuted()) return;
            const played = await engine.playSpatialWav(
              data.audioBase64,
              row,
              studentX,
              childLift,
              volumeScale
            );
            if (played) return;
          }
        }
      } catch {
        // Fall back to child-pitched Hebrew Web Speech
      }

      if (voiceEpochRef.current !== myEpoch || engine.isMuted()) return;
      await engine.speakHebrewFallback(clean, {
        role: 'student',
        row,
        pitchOffset,
        volumeScale,
      });
    },
    []
  );

  const waitMs = (ms: number, guard: { aborted: boolean }) =>
    new Promise<boolean>((resolve) => {
      const id = window.setTimeout(() => resolve(!guard.aborted), ms);
      if (guard.aborted) {
        clearTimeout(id);
        resolve(false);
      }
    });

  // Full choreographed Model Teacher Demonstration matching every step of the user's specification
  const startDemonstration = useCallback(async () => {
    demoAbortRef.current.aborted = true;
    const guard = { aborted: false };
    demoAbortRef.current = guard;

    const scene = sceneRef.current;
    if (!scene) return;

    await audioRef.current?.init().catch(() => {});
    audioRef.current?.stopAllVoices();

    scene.setMode('demo');
    scene.resetToNoisyClass();

    setPhase('demo_running');
    setEvaluation(null);
    setFeedbackVisible(false);
    setBoardWritten(false);
    setBonusMinutes(0);
    setTimerSecondsLeft(null);
    setShowHandBadge(false);
    setFingersOpen(5);
    setTeacherQuote('');
    setStepLabel('שלב 1: כניסה לכיתה רועשת ורישום השיעור והעמוד על הלוח');

    // Noisy classroom entrance sound (brief boy chatter while standing out of seats)
    speakBoyLine('yossi', 1, 'דוד, איפה המחברת שלי? לא מצאתי אותה!');
    scene.setModelTeacherState({ pose: 'entering', fingersOpen: 5, smileIntensity: 0.45 });
    if (!(await waitMs(1800, guard))) return;

    // Teacher goes to chalkboard and writes lesson name, sefer & page
    scene.setModelTeacherState({ pose: 'writing_lesson', fingersOpen: 5, smileIntensity: 0.4 });
    if (!(await waitMs(1600, guard))) return;
    scene.setBoardState({ lessonWritten: true });
    setBoardWritten(true);
    if (!(await waitMs(1400, guard))) return;

    // Step 2: Halt sign & 5-finger countdown (~1s per finger: thumb -> index -> middle -> ring -> pinky)
    setStepLabel('שלב 2: סימן עצירה והורדת 5 אצבעות אחת-אחת (אגודל ← זרת) עד לשקט');
    setShowHandBadge(true);
    setFingersOpen(5);
    scene.setModelTeacherState({ pose: 'halt_countdown', fingersOpen: 5, smileIntensity: 0.4 });
    if (!(await waitMs(1000, guard))) return;

    for (let open = 4; open >= 0; open--) {
      if (guard.aborted) return;
      setFingersOpen(open);
      scene.setModelTeacherState({ pose: 'halt_countdown', fingersOpen: open, smileIntensity: 0.42 });
      if (open === 2) {
        scene.setAllStudentsAction('calming');
      }
      if (open === 0) {
        scene.setAllStudentsAction('attentive');
        audioRef.current?.stopAllVoices();
      }
      if (!(await waitMs(1000, guard))) return;
    }

    setShowHandBadge(false);
    if (!(await waitMs(500, guard))) return;

    // Step 3: Praise + write "+2" in corner of board + press desk timer + "Two minutes..."
    setStepLabel('שלב 3: שבח על השקט, כתיבת 2+ בפינת הלוח והפעלת הטיימר על השולחן');
    const praise1 = 'יפה מאוד כיתה, השתתקתם בדיוק בזמן!';
    setTeacherQuote(praise1);
    scene.setModelTeacherState({ pose: 'praising', fingersOpen: 5, smileIntensity: 0.85 });
    await speakCoachLine(praise1);
    if (guard.aborted) return;

    scene.setModelTeacherState({ pose: 'writing_bonus', fingersOpen: 5, smileIntensity: 0.7 });
    if (!(await waitMs(1100, guard))) return;
    scene.setBoardState({ bonusMinutes: 2 });
    setBonusMinutes(2);
    if (!(await waitMs(900, guard))) return;

    scene.setModelTeacherState({ pose: 'pressing_timer', fingersOpen: 5, smileIntensity: 0.5 });
    if (!(await waitMs(900, guard))) return;
    scene.setBoardState({ timerActive: true });
    setTimerSecondsLeft(120);

    const timerInstruction = 'יש לכם שתי דקות לפתוח את הספרים בעמוד כ״ד ולשבת בשקט במקום.';
    setTeacherQuote(timerInstruction);
    scene.setModelTeacherState({ pose: 'praising', fingersOpen: 5, smileIntensity: 0.55 });
    await speakCoachLine(timerInstruction);
    if (guard.aborted) return;

    // Step 4: Wait ~5 seconds while boys begin moving to seats, then praise individually one-by-one!
    setStepLabel('שלב 4: התלמידים יושבים ופותחים ספרים בזה אחר זה תוך חיזוק אישי');
    scene.setModelTeacherState({ pose: 'scanning_praise', fingersOpen: 5, smileIntensity: 0.78 });
    if (!(await waitMs(2200, guard))) return;
    scene.setStudentSeated('david', true, true, 'attentive');
    if (!(await waitMs(1400, guard))) return;
    scene.setStudentSeated('yossi', true, true, 'attentive');
    if (!(await waitMs(1400, guard))) return;

    // Praise David, Yossi, Moshe, Shimmy as each one sits with open book
    const praiseSequence: Array<{ id: string; line: string }> = [
      { id: 'david', line: 'יפה מאוד, דוד כבר עם הספר פתוח.' },
      { id: 'yossi', line: 'יוסי פתח את הספר, מצוין.' },
      { id: 'moshe', line: 'משה, יפה מאוד.' },
      { id: 'shimmy', line: 'שימי, כל הכבוד!' },
    ];

    for (let i = 0; i < praiseSequence.length; i++) {
      if (guard.aborted) return;
      const item = praiseSequence[i];
      if (item.id === 'moshe') {
        scene.setStudentSeated('moshe', true, true, 'attentive');
        scene.setStudentSeated('yosef', true, true, 'attentive');
        scene.setStudentSeated('mendel', true, true, 'attentive');
      }
      if (item.id === 'shimmy') {
        scene.setStudentSeated('shimmy', true, true, 'attentive');
        scene.setStudentSeated('chaim', true, true, 'attentive');
        scene.setStudentSeated('avi', true, true, 'attentive');
      }
      setTeacherQuote(item.line);
      scene.setModelTeacherState({
        pose: 'scanning_praise',
        fingersOpen: 5,
        smileIntensity: 0.9,
        scanTargetId: item.id,
      });
      await speakCoachLine(item.line);
      if (!(await waitMs(450, guard))) return;
    }

    // Back row finishes sitting with open books
    ['sruli', 'eli', 'naftali', 'pinchas'].forEach((sid) => {
      scene.setStudentSeated(sid, true, true, 'attentive');
    });
    if (!(await waitMs(1100, guard))) return;

    // Step 5: Second halt sign + 5-finger countdown
    setStepLabel('שלב 5: סימן עצירה שני והורדת האצבעות אחת-אחת לשקט מוחלט');
    setTeacherQuote('');
    setShowHandBadge(true);
    setFingersOpen(5);
    scene.setModelTeacherState({ pose: 'halt_countdown', fingersOpen: 5, smileIntensity: 0.45 });
    if (!(await waitMs(900, guard))) return;

    for (let open = 4; open >= 0; open--) {
      if (guard.aborted) return;
      setFingersOpen(open);
      scene.setModelTeacherState({ pose: 'halt_countdown', fingersOpen: open, smileIntensity: 0.48 });
      if (open === 0) {
        scene.setAllStudentsAction('attentive');
      }
      if (!(await waitMs(950, guard))) return;
    }
    setShowHandBadge(false);
    if (!(await waitMs(450, guard))) return;

    // Step 6: Praise completion + extra bonus minute (+1 added to +2 = +3)
    setStepLabel('שלב 6: שבח על ההצלחה תוך 2 דקות והוספת דקה נוספת בפינת הלוח');
    const finalPraise = 'כל הכבוד כיתה! הצלחתם לשבת בשקט עם הספרים פתוחים בתוך שתי דקות. עוד דקה בונוס, יפה מאוד!';
    setTeacherQuote(finalPraise);
    scene.setModelTeacherState({ pose: 'praising', fingersOpen: 5, smileIntensity: 0.96 });
    await speakCoachLine(finalPraise);
    if (guard.aborted) return;

    scene.setModelTeacherState({ pose: 'writing_bonus', fingersOpen: 5, smileIntensity: 0.85 });
    if (!(await waitMs(1200, guard))) return;
    scene.setBoardState({ bonusMinutes: 3, timerActive: false });
    setBonusMinutes(3);
    setTimerSecondsLeft(null);
    scene.setModelTeacherState({ pose: 'idle_front', fingersOpen: 5, smileIntensity: 0.85 });

    if (!(await waitMs(900, guard))) return;
    setStepLabel('ההדגמה הסתיימה בהצלחה');
    setPhase('demo_done');
  }, [speakBoyLine, speakCoachLine]);

  // Evaluate Teacher's Practice Attempt of the Two-Week Routine
  const handleSubmitRoutine = useCallback(
    async (payload: TeacherSubmissionPayload) => {
      evalAbortRef.current?.abort();
      lastSubmissionRef.current = payload;
      const controller = new AbortController();
      evalAbortRef.current = controller;
      const timeoutId = window.setTimeout(() => controller.abort(), 65000);

      setPracticeQuietStage('totally_quiet');
      audioRef.current?.stopAllVoices();
      setIsEvaluating(true);
      setEvalError(null);
      const elapsedSec = Math.max(
        1,
        Math.round((Date.now() - practiceStartTimeRef.current) / 1000)
      );

      try {
        const res = await fetch('/api/coach/evaluate-routine', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            teacherMessage: payload.teacherMessage,
            imageFramesBase64: payload.imageFramesBase64,
            imageBase64: payload.imageBase64,
            audioBase64: payload.audioBase64,
            audioMimeType: payload.audioMimeType,
            usedBoardWrite: true,
            usedTimerPress: true,
            bonusPointsWritten: 3,
            durationSeconds: elapsedSec,
            students: TWO_WEEK_STUDENTS.map((s) => ({
              id: s.id,
              name: s.name,
              row: s.row,
            })),
          }),
        });

        const data = (await res.json()) as TwoWeekEvaluationResponse & { error?: string };
        if (controller.signal.aborted) return;
        if (!res.ok) {
          throw new Error(data.error || 'לא ניתן היה לנתח את תרגול השגרה.');
        }

        const actionMap: Record<string, StudentAction> = {};
        const nextDialogue: Array<{ studentId: string; name: string; row: 1 | 2 | 3; line: string }> = [];
        for (const r of data.studentReactions) {
          actionMap[r.studentId] = r.action;
          if (r.dialogue && r.dialogue.trim()) {
            nextDialogue.push({
              studentId: r.studentId,
              name: r.name,
              row: r.row,
              line: r.dialogue.trim(),
            });
          }
        }

        const isStrong = data.seatedStudentsTarget >= 11 && data.settleDurationSeconds <= 6;
        setSeatedStatusText(
          isStrong
            ? `התלמידים מתיישבים ופותחים ספרים בזה אחר זה (${data.seatedStudentsTarget}/12)`
            : `חלק מהתלמידים מתעכבים בעמידה והיתר מתיישבים באיטיות (${data.seatedStudentsTarget}/12)`
        );

        sceneRef.current?.applyPracticeSettlement(
          data.seatedStudentsTarget,
          data.settleDurationSeconds,
          actionMap,
          (studentName, totalSeatedNow) => {
            setSeatedStatusText(
              isStrong
                ? `${studentName} התיישב ופתח ספר (${totalSeatedNow}/${data.seatedStudentsTarget})`
                : `${studentName} התיישב באיטיות (${totalSeatedNow}/${data.seatedStudentsTarget})`
            );
          }
        );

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
            teacherText: payload.teacherMessage || '(תרגול שגרה מצולם ומוקלט)',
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
          speakBoyLine(nextDialogue[0].studentId, nextDialogue[0].row, nextDialogue[0].line);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          if (evalAbortRef.current === controller) {
            setEvalError('זמן ההמתנה להערכת השגרה הסתיים. לחץ ״נסה שוב להערכה״.');
          }
          return;
        }
        setEvalError(err instanceof Error ? err.message : 'שגיאה בניתוח תרגול השגרה.');
      } finally {
        clearTimeout(timeoutId);
        if (evalAbortRef.current === controller) {
          evalAbortRef.current = null;
          setIsEvaluating(false);
        }
      }
    },
    [audioMuted, proximityFeet, speakBoyLine]
  );

  const liveSession = useTeacherLiveSession({
    resetKey: `twoweek-${resetNonce}`,
    webcamProximityActive: phase === 'practice' && webcamProximityActive,
    onDetectedProximity: setProximityFeet,
    onSubmitIntervention: handleSubmitRoutine,
    onBeforeTeacherStart: () => {
      practiceStartTimeRef.current = Date.now();
      // IMPORTANT: Keep boys talking until the teacher actually shows a hand signal!
    },
  });

  const {
    cameraActive,
    isResponding,
    messageText,
    stream: teacherStream,
    trackingLive,
    startStream,
    startTeacherResponse,
    stopTeacherResponse,
    captureWebcamJpeg,
    detectHandSignal,
    getMicLevel,
    appendExternalTranscript,
  } = liveSession;
  if (messageText !== messageTextRef.current) {
    if (skipNextTextTsRef.current) {
      skipNextTextTsRef.current = false;
    } else if (messageText.trim().length > 0) {
      lastTextChangeAtRef.current = Date.now();
    }
  }
  messageTextRef.current = messageText;

  const setPartialQuietFromRaisedHand = useCallback((openCount: number | null) => {
    setDetectedFingersOpen(openCount);
    setPracticeQuietStage((prev) => {
      if (prev === 'totally_quiet') return prev;
      if (prev !== 'partly_quiet') {
        partialQuietSinceRef.current = Date.now();
        voiceEpochRef.current++;
        audioRef.current?.stopAllVoices();
        sceneRef.current?.setPartialQuietState();
      }
      return 'partly_quiet';
    });
    const isSecondRound = handRoundRef.current === 2;
    setSeatedStatusText(
      openCount && openCount > 0
        ? isSecondRound
          ? `יד מורמת בפעם השנייה (${openCount} אצבעות פתוחות) — התלמידים בשקט חלקי בלבד. הורד אצבעות לשקט מוחלט!`
          : `היד מורמת (${openCount} אצבעות פתוחות) — התלמידים בשקט חלקי בלבד. הורד אצבעות לשקט מוחלט!`
        : isSecondRound
          ? 'יד מורמת בפעם השנייה — התלמידים בשקט חלקי בלבד. הורד אצבעות לשקט מוחלט!'
          : 'היד מורמת — התלמידים בשקט חלקי בלבד. הורד אצבעות לשקט מוחלט!'
    );
  }, []);

  const silenceClassAfterFingersDropped = useCallback(() => {
    handOpenStreakRef.current = 0;
    handClosedStreakRef.current = 0;
    handMissingStreakRef.current = 0;
    setDetectedFingersOpen(0);
    setPracticeQuietStage('totally_quiet');
    voiceEpochRef.current++;
    audioRef.current?.stopAllVoices();
    sceneRef.current?.setTotallyQuietState();
    setSeatedStatusText(
      handRoundRef.current === 2
        ? 'כל האצבעות ירדו בפעם השנייה — הכיתה כולה בשקט מוחלט עם ספרים פתוחים!'
        : 'האצבעות ירדו והיד נסגרה — הכיתה בשקט מוחלט! כעת הפעל טיימר ובקש לפתוח ספרים ולשבת.'
    );
  }, []);

  const triggerBooksAndSitOneByOne = useCallback(() => {
    if (booksRequestedRef.current) return;
    booksRequestedRef.current = true;
    instructionCursorRef.current = messageTextRef.current.length;
    instructionTimeRef.current = Date.now();
    setBooksRequestedLive(true);

    const wasRound1Quiet = quietStageRef.current === 'totally_quiet';
    wasRound1QuietRef.current = wasRound1Quiet;

    // Start Round 2: activate timer, seat 2 boys, and kids GO BACK TO TALKING while sitting down
    // until teacher raises hand a second time (partly quiet) and drops all fingers (totally quiet)!
    voiceEpochRef.current++;
    audioRef.current?.stopAllVoices();
    audioRef.current?.init().catch(() => {});
    handOpenStreakRef.current = 0;
    handClosedStreakRef.current = 0;
    handMissingStreakRef.current = 0;
    partialQuietSinceRef.current = 0;
    setHandRound(2);
    round2DetectStartAtRef.current = Date.now() + 3400;
    quietStageRef.current = 'noisy';
    setPracticeQuietStage('noisy');
    setChatterEpoch((e) => e + 1);
    setDetectedFingersOpen(null);
    setTimerSecondsLeft((prev) => prev ?? 120);
    sceneRef.current?.setBoardState({ timerActive: true });
    sceneRef.current?.setResumedChatterState();

    const initialCount = wasRound1Quiet ? 2 : 1;
    const gapMs = wasRound1Quiet ? 2100 : 3600;

    setSeatedStatusText(
      wasRound1Quiet
        ? '2 תלמידים מתיישבים ופותחים ספר, והכיתה חזרה לדבר — שבח/בקש, ואז הרם יד בפעם השנייה והורד אצבעות לשקט מוחלט'
        : 'תלמיד 1 מתיישב באיטיות והכיתה מדברת — הרם יד בפעם השנייה והורד אצבעות לשקט מוחלט'
    );

    sceneRef.current?.enqueueSeatBoys(initialCount, gapMs, (studentName, seatedTotal, totalBoys) => {
      if (quietStageRef.current === 'totally_quiet') {
        setSeatedStatusText(`${studentName} יושב בשקט עם ספר פתוח (${seatedTotal}/${totalBoys})`);
      } else {
        setSeatedStatusText(
          `${studentName} התיישב עם ספר (${seatedTotal}/${totalBoys}) — עדיין מדברים עד להרמת יד שנייה והורדת אצבעות`
        );
      }
    });
  }, []);

  const triggerComplimentSeatOne = useCallback((countToAdd = 1) => {
    if (!booksRequestedRef.current) return;
    const queued = sceneRef.current?.enqueueSeatBoys(countToAdd, 1900, (studentName, seatedTotal, totalBoys) => {
      if (quietStageRef.current === 'totally_quiet') {
        setSeatedStatusText(
          seatedTotal >= totalBoys
            ? `מצוין! כל ${totalBoys} התלמידים יושבים בשקט עם ספרים פתוחים (${studentName} אחרון)`
            : `${studentName} התיישב בשקט עם ספר פתוח (${seatedTotal}/${totalBoys})`
        );
      } else {
        setSeatedStatusText(
          seatedTotal >= totalBoys
            ? `כל ${totalBoys} התלמידים יושבים עם ספרים — הרם יד בפעם השנייה והורד אצבעות לשקט מוחלט!`
            : `${studentName} שמע את השבח והתיישב (${seatedTotal}/${totalBoys}) — עדיין מדברים עד סימן היד השני`
        );
      }
    }) ?? 0;

    if (queued > 0) {
      setComplimentsGiven((prev) => prev + queued);
      setSeatedStatusText('שבח נרשם! תלמיד נוסף בדרכו לשבת ולפתוח ספר...');
    }
  }, []);

  const triggerGoodRequestSeatRemaining = useCallback(() => {
    if (!booksRequestedRef.current || goodRequestTriggeredRef.current) return;
    goodRequestTriggeredRef.current = true;
    setGoodRequestTriggered(true);

    const wasRound1Quiet = wasRound1QuietRef.current || quietStageRef.current === 'totally_quiet';
    const remaining = 12 - (sceneRef.current?.getPendingOrSeatedCount() ?? 0);
    if (remaining <= 0) return;

    setSeatedStatusText(
      wasRound1Quiet
        ? 'בקשה טובה וברורה! שאר התלמידים מתיישבים תוך כדי דיבור עד סימן היד השני...'
        : 'נתת בקשה, אך התלמידים מתיישבים באיטיות וממשיכים לדבר עד סימן היד השני...'
    );

    sceneRef.current?.enqueueSeatBoys(
      remaining,
      wasRound1Quiet ? 2000 : 3500,
      (studentName, seatedTotal, totalBoys) => {
        if (quietStageRef.current === 'totally_quiet') {
          setSeatedStatusText(
            seatedTotal >= totalBoys
              ? `כל ${totalBoys} התלמידים יושבים בשקט עם ספרים פתוחים (${studentName})`
              : `${studentName} התיישב בשקט (${seatedTotal}/${totalBoys})`
          );
        } else {
          setSeatedStatusText(
            seatedTotal >= totalBoys
              ? `כל ${totalBoys} התלמידים התיישבו (${studentName}) — הרם יד בפעם השנייה והורד אצבעות לשקט מוחלט!`
              : `${studentName} התיישב (${seatedTotal}/${totalBoys}) — הרם יד שנייה והורד אצבעות לשקט`
          );
        }
      }
    );
  }, []);

  // Watch live transcript in Practice Mode:
  // 1. After initial timer / book / sit instruction -> 2 boys sit down AND kids resume talking (Round 2)
  // 2. After that, every compliment seats 1 different boy, OR a good follow-up request seats the rest
  useEffect(() => {
    if (phase !== 'practice' || isEvaluating) return;
    const txt = messageText;
    if (!txt) return;

    if (!booksRequestedLive) {
      if (TIMER_OR_BOOKS_REGEX.test(txt)) {
        triggerBooksAndSitOneByOne();
      }
      return;
    }

    const afterInstruction = txt.slice(instructionCursorRef.current);
    if (!afterInstruction.trim()) return;

    const detectedCompliments = countDistinctCompliments(afterInstruction);
    if (detectedCompliments > triggeredComplimentsRef.current) {
      const delta = detectedCompliments - triggeredComplimentsRef.current;
      triggeredComplimentsRef.current = detectedCompliments;
      if (Date.now() - lastAudioComplimentAtRef.current > 3200) {
        lastTextComplimentAtRef.current = Date.now();
        triggerComplimentSeatOne(delta);
      }
    }

    if (
      !goodRequestTriggeredRef.current &&
      Date.now() - instructionTimeRef.current > 2800 &&
      afterInstruction.trim().length >= 14 &&
      FOLLOW_UP_GOOD_REQUEST_REGEX.test(afterInstruction)
    ) {
      triggerGoodRequestSeatRemaining();
    }
  }, [
    booksRequestedLive,
    isEvaluating,
    messageText,
    phase,
    triggerBooksAndSitOneByOne,
    triggerComplimentSeatOne,
    triggerGoodRequestSeatRemaining,
  ]);

  // Bilingual (English + Hebrew) live microphone listener via Gemini Audio:
  // Works reliably even if browser SpeechRecognition is silent, paused, or set to the wrong language.
  useEffect(() => {
    if (phase !== 'practice' || !cameraActive || !teacherStream || isEvaluating) {
      return;
    }
    const sourceAudioTrack = teacherStream
      .getAudioTracks()
      .find((t) => t.readyState === 'live');
    if (!sourceAudioTrack || typeof MediaRecorder === 'undefined') {
      return;
    }

    let cancelled = false;
    let clonedTrack: MediaStreamTrack | null = null;
    try {
      clonedTrack = sourceAudioTrack.clone();
    } catch {
      return;
    }
    const chunkStream = new MediaStream([clonedTrack]);
    const mimeType = MediaRecorder.isTypeSupported('audio/webm')
      ? 'audio/webm'
      : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : '';

    let peakMic = 0;
    let boyWasPlaying = false;
    let currentRecorder: MediaRecorder | null = null;
    let stopTimer = 0;

    const micSampler = window.setInterval(() => {
      const lvl = getMicLevel();
      if (lvl > peakMic) peakMic = lvl;
      if (audioRef.current?.isVoicePlaying()) boyWasPlaying = true;
    }, 100);

    const processAudioBlob = async (blob: Blob, clipMime: string, clipPeak: number, clipHadBoys: boolean) => {
      if (cancelled || audioTurnInFlightRef.current) return;
      if (goodRequestTriggeredRef.current) return;
      if (booksRequestedRef.current && quietStageRef.current === 'totally_quiet') return;
      const now = Date.now();
      // Skip Gemini audio transcription when browser SpeechRecognition is already actively capturing text
      if (now - lastTextChangeAtRef.current < 4000) return;
      if (now < audioTurnCooldownUntilRef.current) return;
      if (now - lastAudioTurnSentAtRef.current < 5000) return;

      const minThreshold = clipHadBoys ? 0.065 : 0.032;
      if (blob.size < 650 || clipPeak < minThreshold) return;

      audioTurnInFlightRef.current = true;
      lastAudioTurnSentAtRef.current = now;
      try {
        const dataUrl = await new Promise<string | null>((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () =>
            resolve(typeof reader.result === 'string' ? reader.result : null);
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(blob);
        });
        if (!dataUrl || cancelled) return;

        const resp = await fetch('/api/coach/listen-practice-turn', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64: dataUrl,
            audioMimeType: clipMime,
            alreadyRequestedBooks: booksRequestedRef.current,
          }),
        });
        if (!resp.ok || cancelled) return;

        const data = (await resp.json()) as {
          transcript?: string;
          gaveTimerOrBooks?: boolean;
          complimentCount?: number;
          gaveGoodRequest?: boolean;
          rateLimited?: boolean;
        };

        if (data.rateLimited) {
          audioTurnCooldownUntilRef.current = Date.now() + 35000;
          return;
        }

        const spoken = (data.transcript || '').trim();
        if (spoken && Date.now() - lastTextChangeAtRef.current > 2400) {
          skipNextTextTsRef.current = true;
          appendExternalTranscript(spoken);
        }

        if (
          !booksRequestedRef.current &&
          (data.gaveTimerOrBooks || (spoken && TIMER_OR_BOOKS_REGEX.test(spoken)))
        ) {
          triggerBooksAndSitOneByOne();
        } else if (booksRequestedRef.current) {
          const compCount = Math.max(0, Number(data.complimentCount) || 0);
          if (compCount > 0 && Date.now() - lastTextComplimentAtRef.current > 3200) {
            lastAudioComplimentAtRef.current = Date.now();
            triggerComplimentSeatOne(compCount);
          }
          if (
            !goodRequestTriggeredRef.current &&
            (data.gaveGoodRequest || (spoken && FOLLOW_UP_GOOD_REQUEST_REGEX.test(spoken)))
          ) {
            triggerGoodRequestSeatRemaining();
          }
        }
      } catch {
        // Non-blocking
      } finally {
        audioTurnInFlightRef.current = false;
      }
    };

    const startNextClip = () => {
      if (cancelled || clonedTrack?.readyState !== 'live') return;
      const chunks: Blob[] = [];
      const clipPeakRef = { val: 0 };
      const clipBoysRef = { val: false };
      peakMic = 0;
      boyWasPlaying = false;

      let recorder: MediaRecorder;
      try {
        recorder = mimeType
          ? new MediaRecorder(chunkStream, { mimeType })
          : new MediaRecorder(chunkStream);
      } catch {
        return;
      }
      currentRecorder = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = () => {
        const rawMime = (recorder.mimeType || mimeType || 'audio/webm').split(';')[0].trim();
        const blob = new Blob(chunks, { type: rawMime });
        if (!cancelled) {
          processAudioBlob(blob, rawMime, clipPeakRef.val, clipBoysRef.val);
          startNextClip();
        }
      };

      try {
        recorder.start();
      } catch {
        return;
      }

      stopTimer = window.setTimeout(() => {
        clipPeakRef.val = peakMic;
        clipBoysRef.val = boyWasPlaying;
        if (recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch {}
        }
      }, 3000);
    };

    startNextClip();

    return () => {
      cancelled = true;
      clearInterval(micSampler);
      clearTimeout(stopTimer);
      if (currentRecorder && currentRecorder.state !== 'inactive') {
        try {
          currentRecorder.onstop = null;
          currentRecorder.stop();
        } catch {}
      }
      try {
        clonedTrack?.stop();
      } catch {}
    };
  }, [
    appendExternalTranscript,
    cameraActive,
    getMicLevel,
    isEvaluating,
    phase,
    teacherStream,
    triggerBooksAndSitOneByOne,
    triggerComplimentSeatOne,
    triggerGoodRequestSeatRemaining,
  ]);

  // Boys talk loudly while 'noisy', whisper softly while 'partly_quiet', and stay TOTALLY silent when 'totally_quiet'
  useEffect(() => {
    if (
      phase !== 'practice' ||
      practiceQuietStage === 'totally_quiet' ||
      isEvaluating ||
      audioMuted
    ) {
      return;
    }

    const isPartial = practiceQuietStage === 'partly_quiet';
    let idx = 0;
    const speakNext = () => {
      if (audioRef.current?.isVoicePlaying()) return;
      if (isPartial) {
        const chosen = PRACTICE_PARTIAL_CHATTER[idx % PRACTICE_PARTIAL_CHATTER.length];
        idx++;
        speakBoyLine(chosen.studentId, chosen.row, chosen.spokenLine, 0.42);
      } else {
        const chosen = PRACTICE_BOY_CHATTER[idx % PRACTICE_BOY_CHATTER.length];
        idx++;
        speakBoyLine(chosen.studentId, chosen.row, chosen.spokenLine, 1.0);
      }
    };

    const initialTimer = window.setTimeout(speakNext, isPartial ? 350 : 60);
    const loopTimer = window.setInterval(speakNext, isPartial ? 2600 : 1350);

    return () => {
      clearTimeout(initialTimer);
      clearInterval(loopTimer);
    };
  }, [audioMuted, chatterEpoch, isEvaluating, phase, practiceQuietStage, speakBoyLine]);

  // Real-time local MediaPipe HandLandmarker detector (0 API calls/min),
  // with throttled server fallback ONLY if local WASM model fails to initialize:
  // 1. Hand raised steadily with open fingers (>= 3 fingers for 2 consecutive checks) -> PARTLY QUIET
  // 2. Fingers dropped / hand closed -> TOTALLY QUIET
  useEffect(() => {
    if (
      phase !== 'practice' ||
      practiceQuietStage === 'totally_quiet' ||
      !cameraActive ||
      isEvaluating
    ) {
      return;
    }

    let cancelled = false;
    const pollId = window.setInterval(async () => {
      if (cancelled || handDetectInFlightRef.current) return;
      const now = Date.now();
      if (now < round2DetectStartAtRef.current) return;

      handDetectInFlightRef.current = true;
      try {
        const isPartial = quietStageRef.current === 'partly_quiet';
        const local = await detectHandSignal(isPartial);
        if (cancelled) return;

        if (local.source === 'local') {
          if (isPartial) {
            if (local.handStage === 'raised_open') {
              handClosedStreakRef.current = 0;
              handMissingStreakRef.current = 0;
              setPartialQuietFromRaisedHand(local.fingersOpen > 0 ? local.fingersOpen : null);
            } else if (now - partialQuietSinceRef.current >= 900) {
              if (local.handStage === 'closed_after_drop' && local.handPresent) {
                handMissingStreakRef.current = 0;
                handClosedStreakRef.current += 1;
                if (handClosedStreakRef.current >= 2) {
                  silenceClassAfterFingersDropped();
                }
              } else if (!local.handPresent) {
                handClosedStreakRef.current = 0;
                handMissingStreakRef.current += 1;
                if (handMissingStreakRef.current >= 4) {
                  silenceClassAfterFingersDropped();
                }
              }
            }
          } else if (local.handStage === 'raised_open' && local.fingersOpen >= 3) {
            handOpenStreakRef.current += 1;
            if (handOpenStreakRef.current >= 2) {
              setPartialQuietFromRaisedHand(local.fingersOpen);
            }
          } else {
            handOpenStreakRef.current = 0;
          }
          return;
        }

        // Throttled remote fallback only when local MediaPipe HandLandmarker is unavailable
        if (now < remoteHandNextAllowedAtRef.current) return;
        const frame = captureWebcamJpeg();
        if (!frame) return;

        remoteHandNextAllowedAtRef.current = now + 4000;
        const res = await fetch('/api/coach/detect-hand-signal', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: frame,
            previousHandRaised: isPartial,
          }),
        });
        if (!cancelled && res.ok) {
          const data = (await res.json()) as {
            handStage?: 'none' | 'raised_open' | 'closed_after_drop';
            fingersOpen?: number;
            rateLimited?: boolean;
          };
          if (data.rateLimited) {
            remoteHandNextAllowedAtRef.current = Date.now() + 35000;
            return;
          }
          const openFingers = typeof data.fingersOpen === 'number' ? data.fingersOpen : 0;
          if (data.handStage === 'raised_open') {
            if (quietStageRef.current === 'partly_quiet') {
              setPartialQuietFromRaisedHand(openFingers > 0 ? openFingers : null);
            } else if (openFingers >= 3) {
              handOpenStreakRef.current += 1;
              if (handOpenStreakRef.current >= 2) {
                setPartialQuietFromRaisedHand(openFingers);
              }
            } else {
              handOpenStreakRef.current = 0;
            }
          } else if (
            data.handStage === 'closed_after_drop' &&
            quietStageRef.current === 'partly_quiet' &&
            Date.now() - partialQuietSinceRef.current >= 900
          ) {
            silenceClassAfterFingersDropped();
          } else {
            handOpenStreakRef.current = 0;
          }
        }
      } catch {
        // Ignore transient errors
      } finally {
        handDetectInFlightRef.current = false;
      }
    }, 450);

    return () => {
      cancelled = true;
      clearInterval(pollId);
    };
  }, [
    cameraActive,
    captureWebcamJpeg,
    detectHandSignal,
    isEvaluating,
    phase,
    practiceQuietStage,
    setPartialQuietFromRaisedHand,
    silenceClassAfterFingersDropped,
  ]);

  // Switch cleanly into Practice Mode (students start standing up & talking)
  const enterPracticeMode = useCallback(() => {
    demoAbortRef.current.aborted = true;
    audioRef.current?.init().catch(() => {});
    audioRef.current?.stopAllVoices();

    sceneRef.current?.setMode('practice');
    sceneRef.current?.resetToNoisyClass();

    setPhase('practice');
    setStepLabel('מצב תרגול: התלמידים עומדים ומדברים עד שתרים יד ותוריד את כל האצבעות');
    setTeacherQuote('');
    setBoardWritten(false);
    setBonusMinutes(0);
    setTimerSecondsLeft(null);
    setShowHandBadge(false);
    setEvaluation(null);
    setFeedbackVisible(false);
    setEvalError(null);
    setCalmScore(35);
    setPracticeQuietStage('noisy');
    setHandRound(1);
    wasRound1QuietRef.current = false;
    round2DetectStartAtRef.current = 0;
    handOpenStreakRef.current = 0;
    handClosedStreakRef.current = 0;
    handMissingStreakRef.current = 0;
    partialQuietSinceRef.current = 0;
    voiceEpochRef.current++;
    setChatterEpoch((e) => e + 1);
    setDetectedFingersOpen(null);
    setBooksRequestedLive(false);
    setComplimentsGiven(0);
    setGoodRequestTriggered(false);
    setProximityFeet(5.0);
    setWebcamProximityActive(true);
    instructionCursorRef.current = 0;
    instructionTimeRef.current = 0;
    triggeredComplimentsRef.current = 0;
    goodRequestTriggeredRef.current = false;
    setSeatedStatusText('כל התלמידים עומדים ומדברים — הרם יד ואז הורד את האצבעות לשקט מוחלט');
    autoStartPracticeOnResetRef.current = true;
    setResetNonce((n) => n + 1);
  }, []);

  // Auto-start microphone, SpeechRecognition & recording cleanly after entering/resetting Practice Mode
  useEffect(() => {
    if (phase === 'practice' && autoStartPracticeOnResetRef.current) {
      autoStartPracticeOnResetRef.current = false;
      startTeacherResponse();
    }
  }, [phase, resetNonce, startTeacherResponse]);

  // Keep practice & PiP video streams attached
  useEffect(() => {
    const attach = (el: HTMLVideoElement | null) => {
      if (!el) return;
      if (teacherStream && teacherStream.active) {
        if (el.srcObject !== teacherStream) {
          el.srcObject = teacherStream;
        }
        el.play().catch(() => {});
      } else {
        el.srcObject = null;
      }
    };
    attach(practiceVideoRef.current);
  }, [teacherStream, cameraActive, isResponding, phase]);

  const handleTogglePracticeRecording = useCallback(() => {
    if (isResponding) {
      setPracticeQuietStage('totally_quiet');
      stopTeacherResponse(true);
    } else {
      audioRef.current?.init().catch(() => {});
      sceneRef.current?.resetToNoisyClass();
      setTimerSecondsLeft(null);
      setPracticeQuietStage('noisy');
      setHandRound(1);
      wasRound1QuietRef.current = false;
      round2DetectStartAtRef.current = 0;
      handOpenStreakRef.current = 0;
      handClosedStreakRef.current = 0;
      handMissingStreakRef.current = 0;
      partialQuietSinceRef.current = 0;
      voiceEpochRef.current++;
      setChatterEpoch((e) => e + 1);
      setDetectedFingersOpen(null);
      setBooksRequestedLive(false);
      setComplimentsGiven(0);
      setGoodRequestTriggered(false);
      setProximityFeet(5.0);
      setWebcamProximityActive(true);
      instructionCursorRef.current = 0;
      instructionTimeRef.current = 0;
      triggeredComplimentsRef.current = 0;
      goodRequestTriggeredRef.current = false;
      setSeatedStatusText('כל התלמידים עומדים ומרעישים — הרם יד ואז הורד אצבעות לשקט מוחלט');
      startTeacherResponse();
    }
  }, [isResponding, startTeacherResponse, stopTeacherResponse]);

  const resetPracticeFromStart = useCallback(() => {
    if (isResponding) {
      stopTeacherResponse(false);
    }
    evalAbortRef.current?.abort();
    evalAbortRef.current = null;
    setIsEvaluating(false);
    enterPracticeMode();
  }, [enterPracticeMode, isResponding, stopTeacherResponse]);

  const resetBackToDemo = useCallback(() => {
    if (isResponding) {
      stopTeacherResponse(false);
    }
    evalAbortRef.current?.abort();
    evalAbortRef.current = null;
    setIsEvaluating(false);
    startDemonstration();
  }, [isResponding, startDemonstration, stopTeacherResponse]);

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const renderCheckIcon = (status: TwoWeekStepCheck['status']) => {
    if (status === 'done') return <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />;
    if (status === 'partial') return <Clock className="w-4 h-4 text-amber-600 shrink-0" />;
    return <XCircle className="w-4 h-4 text-rose-600 shrink-0" />;
  };

  return (
    <div className="space-y-2.5">
      {/* Compact Single-Row Module Header */}
      <section className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E0D5] pb-2">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <h1 className="font-display text-lg sm:text-xl font-bold text-[#1C1917] tracking-tight">
            תוכנית שני השבועות
          </h1>
          <span className="text-xs text-[#57534E]">
            הדגמת שגרת פתיחת השיעור + תרגול מעשי מול הכיתה וקבלת משוב
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {phase !== 'practice' ? (
            <button
              type="button"
              onClick={enterPracticeMode}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Mic className="w-3.5 h-3.5" />
              עבור לתרגול עצמי
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={resetPracticeFromStart}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950 text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                איפוס תרגול מהתחלה
              </button>
              <button
                type="button"
                onClick={resetBackToDemo}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E3A8A] hover:bg-[#172E6E] text-white text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                איפוס וחזרה להדגמה
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onBackToDiscipline}
            className="px-3 py-1.5 rounded-lg border border-[#DFD8CA] bg-white hover:bg-[#F3EFE6] text-xs font-medium text-[#44403C] transition-colors whitespace-nowrap"
          >
            חזרה לתרחישי משמעת
          </button>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Main 3D Stage (fills 75% width on desktop, and 100% computer width in Full Screen) */}
        <div className="lg:col-span-8 xl:col-span-9">
          <div
            ref={stageWrapperRef}
            dir="rtl"
            className={
              isFullscreen
                ? 'fixed inset-0 z-50 w-screen h-screen overflow-hidden bg-[#EFE9DC]'
                : 'relative w-full h-[calc(100vh-150px)] min-h-[420px] rounded-xl overflow-hidden border border-[#DFD8CA] bg-[#EFE9DC]'
            }
          >
            <div ref={mountRef} className="w-full h-full" />

            {/* Top Corner Controls & Status */}
            <div className="pointer-events-none absolute top-3.5 left-3.5 right-3.5 z-10 flex flex-wrap items-start justify-between gap-2.5">
              <div className="pointer-events-auto flex flex-col gap-2 max-w-[72%]">
                <div className="flex flex-wrap items-center gap-2 bg-[#FCFBF8]/95 border border-[#DFD8CA] rounded-xl p-1.5 shadow-sm">
                  {phase !== 'practice' ? (
                    <>
                      <button
                        type="button"
                        onClick={startDemonstration}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1E3A8A] hover:bg-[#172E6E] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {phase === 'demo_idle' ? 'הפעל הדגמת מלמד' : 'הפעל הדגמה מחדש'}
                      </button>
                      <button
                        type="button"
                        onClick={enterPracticeMode}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <Mic className="w-3.5 h-3.5" />
                        התחל תרגול
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={isEvaluating}
                        onClick={handleTogglePracticeRecording}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-60 ${
                          liveSession.isResponding
                            ? 'bg-rose-700 hover:bg-rose-800 text-white'
                            : 'bg-[#1E3A8A] hover:bg-[#172E6E] text-white'
                        }`}
                      >
                        {isEvaluating ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            בודק תרגול...
                          </>
                        ) : liveSession.isResponding ? (
                          <>
                            <Square className="w-3.5 h-3.5" />
                            סיים תרגול ושלח למשוב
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
                        onClick={() => {
                          if (evaluation) setFeedbackVisible((v) => !v);
                        }}
                        disabled={!evaluation}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                          evaluation
                            ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                            : 'bg-[#F3EFE6] text-[#A8A29E] cursor-not-allowed'
                        }`}
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" />
                        {feedbackVisible ? 'הסתר משוב' : 'הצג משוב'}
                      </button>
                      <button
                        type="button"
                        onClick={resetPracticeFromStart}
                        title="אפס את התרגול והתחל מההתחלה"
                        className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950 text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        תרגול חדש
                      </button>
                      <button
                        type="button"
                        onClick={resetBackToDemo}
                        title="אפס וחזור להדגמת המלמד"
                        className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-[#DFD8CA] bg-white hover:bg-[#F3EFE6] text-[#1C1917] text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5 text-[#1E3A8A]" />
                        להדגמה
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      const next = !audioMuted;
                      setAudioMuted(next);
                      audioRef.current?.setMuted(next);
                    }}
                    className="p-2 rounded-lg border border-[#DFD8CA] bg-white hover:bg-[#F3EFE6] text-[#1C1917]"
                    title={audioMuted ? 'בטל השתקה' : 'השתק קול'}
                  >
                    {audioMuted ? <VolumeX className="w-3.5 h-3.5 text-rose-600" /> : <Volume2 className="w-3.5 h-3.5 text-[#1E3A8A]" />}
                  </button>

                  <button
                    type="button"
                    onClick={toggleFullscreen}
                    className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-[#DFD8CA] bg-white hover:bg-[#F3EFE6] text-xs font-semibold text-[#1C1917] transition-colors whitespace-nowrap"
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

                <div className="self-start bg-[#FCFBF8]/94 border border-[#DFD8CA] rounded-lg px-3 py-1.5 text-xs font-medium text-[#1C1917] shadow-sm">
                  {stepLabel}
                </div>

                {phase === 'practice' && (
                  <div className="inline-flex items-center gap-2 self-start bg-[#FCFBF8]/94 border border-[#DFD8CA] rounded-lg px-2.5 py-1 text-[11px] text-[#1C1917] shadow-sm">
                    <Footprints className="w-3.5 h-3.5 text-[#1E3A8A] shrink-0" />
                    <span className="font-semibold">
                      {proximityFeet >= 4.0
                        ? 'סטנדר קדמי'
                        : proximityFeet >= 2.4
                          ? 'מרכז המעבר'
                          : 'קרוב לתלמידים'}
                    </span>
                    <span aria-hidden="true" className="text-[#A8A29E]">·</span>
                    <span className="font-mono tabular-nums">{proximityFeet.toFixed(1)} רגל</span>
                    <span aria-hidden="true" className="text-[#A8A29E]">·</span>
                    <span
                      className={`text-[10px] font-medium ${
                        cameraActive && webcamProximityActive && trackingLive
                          ? 'text-emerald-800'
                          : 'text-[#57534E]'
                      }`}
                    >
                      {cameraActive && webcamProximityActive
                        ? trackingLive
                          ? 'מעקב התקרבות פעיל'
                          : 'מזהה פנים...'
                        : 'הליכה ידנית'}
                    </span>
                  </div>
                )}
              </div>

              {/* Top-Left Corner: Board Tally (Demo), Timer, Hand Signal Status & PiP */}
              <div className="pointer-events-auto flex flex-col items-end gap-2">
                {phase !== 'practice' ? (
                  <div className="flex items-center gap-2 bg-[#1F362B] text-[#FAF8F5] border border-[#365948] rounded-lg px-3 py-1.5 text-xs shadow-sm">
                    <span>לוח: {boardWritten ? 'נושא ועמוד נרשמו' : 'ריק'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono font-bold text-amber-300">
                      בונוס: +{bonusMinutes}
                    </span>
                  </div>
                ) : (
                  <div
                    className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold border shadow-sm ${
                      practiceQuietStage === 'totally_quiet'
                        ? 'bg-emerald-900 text-emerald-100 border-emerald-600'
                        : practiceQuietStage === 'partly_quiet'
                          ? 'bg-sky-900 text-sky-100 border-sky-500'
                          : 'bg-amber-900/95 text-amber-100 border-amber-500'
                    }`}
                  >
                    <Hand className="w-3.5 h-3.5" />
                    {practiceQuietStage === 'totally_quiet'
                      ? `סבב ${handRound}: האצבעות ירדו · שקט מוחלט`
                      : practiceQuietStage === 'partly_quiet'
                        ? `סבב ${handRound}: יד מורמת (${detectedFingersOpen ?? 'פתוחה'}) · שקט חלקי`
                        : `סבב ${handRound}: התלמידים מדברים · ממתין להרמת יד`}
                  </div>
                )}

                {timerSecondsLeft !== null && (
                  <div className="flex items-center gap-1.5 bg-[#1C1917] text-emerald-300 border border-emerald-700 rounded-lg px-3 py-1.5 text-xs font-mono font-semibold shadow-sm" dir="ltr">
                    <Timer className="w-3.5 h-3.5" />
                    {formatTimer(timerSecondsLeft)}
                  </div>
                )}

                {showHandBadge && (
                  <div className="bg-[#FCFBF8]/96 border border-[#DFD8CA] rounded-lg px-3 py-2 text-xs shadow-md flex flex-col items-end gap-1">
                    <div className="flex items-center gap-1.5 font-semibold text-[#1E3A8A]">
                      <Hand className="w-3.5 h-3.5" />
                      ספירת שקט: {fingersOpen} / 5 אצבעות פתוחות
                    </div>
                    <div className="flex items-center gap-1">
                      {FINGER_NAMES_HE.map((fname, idx) => {
                        const isOpen = idx >= 5 - fingersOpen;
                        return (
                          <span
                            key={fname}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                              isOpen
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                                : 'bg-[#EDE9E0] border-[#DFD8CA] text-[#A8A29E] line-through'
                            }`}
                          >
                            {fname}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Little self-camera window pinned neatly on the side of the classroom screen */}
                {phase === 'practice' && liveSession.cameraActive && (
                  <div
                    className={`w-28 rounded-lg overflow-hidden bg-[#1C1917] border-2 shadow-lg ${
                      liveSession.isResponding ? 'border-rose-500' : 'border-[#DFD8CA]/80'
                    }`}
                  >
                    <div className="relative aspect-video bg-black">
                      <video
                        ref={practiceVideoRef}
                        autoPlay
                        muted
                        playsInline
                        className="w-full h-full object-cover scale-x-[-1]"
                      />
                      {liveSession.faceBox && (
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute border border-emerald-400/90 rounded transition-all duration-100"
                          style={{
                            left: `${Math.max(0, (1 - liveSession.faceBox.x - liveSession.faceBox.width) * 100)}%`,
                            top: `${Math.max(0, liveSession.faceBox.y * 100)}%`,
                            width: `${Math.min(100, liveSession.faceBox.width * 100)}%`,
                            height: `${Math.min(100, liveSession.faceBox.height * 100)}%`,
                          }}
                        />
                      )}
                      {liveSession.isResponding && (
                        <span className="absolute top-1 right-1 bg-rose-700 text-white text-[9px] font-semibold px-1 py-0.5 rounded">
                          חי
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Spoken Line Caption */}
            {teacherQuote && phase === 'demo_running' && (
              <div className="pointer-events-none absolute left-6 right-6 bottom-5 z-10 flex justify-center">
                <div className="max-w-xl bg-[#1C1917]/92 text-[#FAF8F5] text-sm px-4 py-2.5 rounded-xl border border-white/15 shadow-md text-center">
                  ״{teacherQuote}״
                </div>
              </div>
            )}

            {/* Idle Start Prompt */}
            {phase === 'demo_idle' && (
              <div className="absolute inset-x-6 bottom-6 z-10 flex justify-center">
                <div className="bg-[#FCFBF8]/96 border border-[#DFD8CA] rounded-xl px-5 py-4 shadow-lg flex flex-col sm:flex-row items-center gap-4 max-w-xl">
                  <div className="text-right">
                    <div className="text-sm font-bold text-[#1C1917]">
                      שלב ראשון: צפה במלמד המדגים את השגרה מול הכיתה
                    </div>
                    <p className="text-xs text-[#57534E] mt-0.5">
                      המלמד פונה אלינו בחיוך סמכותי וידידותי, כותב על הלוח, מוריד 5 אצבעות אחת-אחת, מפעיל טיימר ומחזק את התלמידים בשמם.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={startDemonstration}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#1E3A8A] hover:bg-[#172E6E] text-white text-xs font-semibold whitespace-nowrap shrink-0"
                  >
                    <Play className="w-4 h-4" />
                    התחל הדגמה
                  </button>
                </div>
              </div>
            )}

            {/* Demo Finished Prompt ("Would you like to try?" -> Begin Practice) */}
            {phase === 'demo_done' && (
              <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/35 p-4">
                <div className="bg-[#FCFBF8] border border-[#DFD8CA] rounded-2xl p-6 max-w-md w-full shadow-xl text-center space-y-4">
                  <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-emerald-100 text-emerald-800 mx-auto">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <div>
                    <h2 className="font-display text-xl font-bold text-[#1C1917]">
                      ההדגמה הסתיימה — האם תרצה לנסות בעצמך?
                    </h2>
                    <p className="text-xs text-[#57534E] mt-1.5 leading-relaxed">
                      עכשיו תורך לעמוד מול הכיתה הרועשת ולבצע את שגרת תוכנית שני השבועות. אם תבצע היטב — התלמידים יתיישבו במהירות עם ספרים פתוחים; אם תדלג או תמהר — ייקח להם זמן רב יותר להתארגן.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={enterPracticeMode}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors"
                    >
                      <Play className="w-4 h-4" />
                      התחל תרגול
                    </button>
                    <button
                      type="button"
                      onClick={startDemonstration}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-[#DFD8CA] bg-white hover:bg-[#F3EFE6] text-xs font-medium text-[#1C1917] transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      צפה שוב בהדגמה
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Practice Mode Status Bar + Full-Screen Quick Controls */}
            {phase === 'practice' && (
              <div className="pointer-events-none absolute left-4 right-4 bottom-3 z-10 flex flex-col items-center gap-1.5">
                {isFullscreen && (
                  <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 bg-[#FCFBF8]/95 border border-[#DFD8CA] rounded-xl px-2.5 py-1.5 shadow-md">
                    <div className="flex items-center gap-1.5 border-l border-[#E5E0D5] pl-2 ml-0.5">
                      <Footprints className="w-3.5 h-3.5 text-[#1E3A8A]" />
                      <span className="text-[11px] font-semibold text-[#1C1917] whitespace-nowrap">
                        התקרבות:
                      </span>
                      <input
                        type="range"
                        aria-label="התקרבות לתלמידים"
                        min={1.0}
                        max={5.0}
                        step={0.1}
                        value={Math.round((6.0 - proximityFeet) * 10) / 10}
                        onChange={(e) => {
                          setWebcamProximityActive(false);
                          setProximityFeet(Math.round((6.0 - Number(e.target.value)) * 10) / 10);
                        }}
                        className="w-24 accent-[#1E3A8A] cursor-pointer"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setWebcamProximityActive(false);
                          setProximityFeet(5.0);
                        }}
                        className="px-1.5 py-0.5 rounded bg-[#EDE9E0] hover:bg-[#E2DDD2] text-[10px] font-medium text-[#1C1917]"
                      >
                        קדימה
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setWebcamProximityActive(false);
                          setProximityFeet(1.4);
                        }}
                        className="px-1.5 py-0.5 rounded bg-[#EDE9E0] hover:bg-[#E2DDD2] text-[10px] font-medium text-[#1C1917]"
                      >
                        קרוב לכיתה
                      </button>
                    </div>
                    {practiceQuietStage === 'noisy' && (
                      <button
                        type="button"
                        onClick={() => setPartialQuietFromRaisedHand(5)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-sky-300 bg-sky-50 hover:bg-sky-100 text-[11px] font-medium text-sky-950"
                      >
                        <Hand className="w-3 h-3" />
                        {handRound === 2 ? 'הרמתי יד שנייה (שקט חלקי)' : 'הרמתי יד (שקט חלקי)'}
                      </button>
                    )}
                    {practiceQuietStage !== 'totally_quiet' && (
                      <button
                        type="button"
                        onClick={silenceClassAfterFingersDropped}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-medium text-emerald-950"
                      >
                        <Hand className="w-3 h-3" />
                        {handRound === 2 ? 'הורדתי אצבעות שנייה (שקט מוחלט)' : 'הורדתי אצבעות (שקט מוחלט)'}
                      </button>
                    )}
                    {!booksRequestedLive && (
                      <button
                        type="button"
                        onClick={triggerBooksAndSitOneByOne}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-amber-300 bg-amber-50 hover:bg-amber-100 text-[11px] font-medium text-amber-950"
                      >
                        הפעלתי טיימר / לפתוח ספרים (2 יושבים ומדברים)
                      </button>
                    )}
                    {booksRequestedLive && !goodRequestTriggered && (
                      <>
                        <button
                          type="button"
                          onClick={() => triggerComplimentSeatOne(1)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-medium text-emerald-950"
                        >
                          + שבח לתלמיד שהתיישב (+1 יושב)
                        </button>
                        <button
                          type="button"
                          onClick={triggerGoodRequestSeatRemaining}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-[11px] font-medium text-indigo-950"
                        >
                          נתתי בקשה טובה וברורה (השאר מתיישבים)
                        </button>
                      </>
                    )}
                    {liveSession.messageText.trim() && (
                      <span className="text-[11px] text-[#1C1917] bg-[#F3EFE6] px-2 py-0.5 rounded max-w-xs truncate">
                        ״{liveSession.messageText.trim()}״
                      </span>
                    )}
                  </div>
                )}
                <div className="bg-[#1C1917]/90 text-[#FAF8F5] text-xs px-4 py-2 rounded-lg border border-white/15 shadow-sm">
                  {seatedStatusText}
                </div>
              </div>
            )}

            {/* Floating Coaching Summary Drawer when viewing Feedback inside Full Screen */}
            {isFullscreen && feedbackVisible && evaluation && (
              <div className="absolute top-20 right-4 z-30 w-[min(92vw,380px)] max-h-[calc(100vh-140px)] overflow-y-auto bg-[#FCFBF8]/98 border border-[#DFD8CA] rounded-xl p-3.5 shadow-xl space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2 border-b border-[#E5E0D5] pb-2">
                  <strong className="text-sm text-[#1C1917] font-display">משוב המאמן על השגרה</strong>
                  <button
                    type="button"
                    onClick={() => setFeedbackVisible(false)}
                    className="px-2 py-0.5 rounded border border-[#DFD8CA] bg-white hover:bg-[#F3EFE6] text-[11px]"
                  >
                    סגור
                  </button>
                </div>
                <p className="text-[#1C1917] font-medium leading-snug">{evaluation.classResponseSummary}</p>
                <p className="text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg p-2 leading-snug">
                  <strong>חיזוק:</strong> {evaluation.positiveFeedback}
                </p>
                <p className="text-[#44403C] leading-snug">
                  <strong>מילים והנחיות:</strong> {evaluation.textAndWords}
                </p>
                <p className="text-[#44403C] leading-snug">
                  <strong>טון וקול:</strong> {evaluation.toneAndVoice}
                </p>
                <p className="text-[#44403C] leading-snug">
                  <strong>שפת גוף והבעה:</strong> {evaluation.bodyLanguageAndPosture} · {evaluation.facialExpression}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Right Panel (~25%–33%): Compact Practice Controls, Classroom Props & Coaching Feedback */}
        <div className="lg:col-span-4 xl:col-span-3 space-y-2.5">
          {evalError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900 flex flex-wrap items-center justify-between gap-2">
              <span>{evalError}</span>
              {lastSubmissionRef.current && !isEvaluating && (
                <button
                  type="button"
                  onClick={() => lastSubmissionRef.current && handleSubmitRoutine(lastSubmissionRef.current)}
                  className="px-2.5 py-1 rounded-md bg-rose-700 hover:bg-rose-800 text-white font-semibold whitespace-nowrap"
                >
                  נסה שוב להערכה
                </button>
              )}
            </div>
          )}

          {phase === 'practice' ? (
            <section className="bg-white border border-[#E2DDD2] rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-[#1C1917] font-display truncate">
                    תרגול מול הכיתה בשידור חי
                  </h2>
                  <p className="text-[11px] text-[#57534E] truncate">
                    חלונית המצלמה בצד מסך הכיתה מזהה סימן יד (5 אצבעות), טון והבעת פנים.
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <div className="inline-flex rounded-lg border border-[#DFD8CA] bg-[#F7F5F0] p-0.5 text-[10px] font-semibold">
                    <button
                      type="button"
                      onClick={() => liveSession.setSpeechLang('he-IL')}
                      className={`px-1.5 py-0.5 rounded-md transition-colors ${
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
                      className={`px-1.5 py-0.5 rounded-md transition-colors ${
                        liveSession.speechLang === 'en-US'
                          ? 'bg-[#1E3A8A] text-white'
                          : 'text-[#57534E] hover:text-[#1C1917]'
                      }`}
                    >
                      English
                    </button>
                  </div>
                  {!liveSession.cameraActive ? (
                    <button
                      type="button"
                      onClick={() => liveSession.startStream()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1E3A8A] hover:bg-[#172E6E] text-white text-[11px] font-medium whitespace-nowrap shrink-0"
                    >
                      <Camera className="w-3 h-3" />
                      הפעל מצלמה
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => liveSession.stopStream()}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#DFD8CA] bg-[#F7F5F0] text-[11px] font-medium text-[#1C1917] shrink-0"
                    >
                      <CameraOff className="w-3 h-3" />
                      כבה מצלמה
                    </button>
                  )}
                </div>
              </div>

              {/* Walk Closer to Students Controls (Webcam Auto-Tracking + Manual Slider) */}
              <div className="bg-[#FAF8F4] border border-[#E5E0D5] rounded-lg px-2.5 py-2 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                  <span className="inline-flex items-center gap-1 font-semibold text-[#1C1917]">
                    <Footprints className="w-3.5 h-3.5 text-[#1E3A8A]" />
                    תנועה והתקרבות לתלמידים ({proximityFeet.toFixed(1)} רגל)
                  </span>
                  <div className="flex items-center gap-1">
                    {cameraActive && (
                      <button
                        type="button"
                        onClick={() => setWebcamProximityActive((v) => !v)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold transition-colors ${
                          webcamProximityActive
                            ? 'bg-[#1E3A8A] text-white'
                            : 'bg-[#EDE9E0] text-[#44403C] hover:bg-[#E2DDD2]'
                        }`}
                      >
                        {webcamProximityActive ? 'מעקב מצלמה' : 'שליטה ידנית'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setWebcamProximityActive(false);
                        setProximityFeet(5.0);
                      }}
                      className="px-1.5 py-0.5 rounded bg-[#EDE9E0] hover:bg-[#E2DDD2] text-[10px] font-medium text-[#44403C]"
                    >
                      סטנדר
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setWebcamProximityActive(false);
                        setProximityFeet(1.4);
                      }}
                      className="px-1.5 py-0.5 rounded bg-[#EDE9E0] hover:bg-[#E2DDD2] text-[10px] font-medium text-[#44403C]"
                    >
                      התקרב לכיתה
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-[#78716C] whitespace-nowrap">קדימה</span>
                  <input
                    type="range"
                    aria-label="הליכה והתקרבות לתלמידים"
                    min={1.0}
                    max={5.0}
                    step={0.1}
                    value={Math.round((6.0 - proximityFeet) * 10) / 10}
                    onChange={(e) => {
                      audioRef.current?.init().catch(() => {});
                      setWebcamProximityActive(false);
                      setProximityFeet(Math.round((6.0 - Number(e.target.value)) * 10) / 10);
                    }}
                    className="w-full accent-[#1E3A8A] cursor-pointer"
                  />
                  <span className="text-[10px] text-[#78716C] whitespace-nowrap">קרוב (1 רגל)</span>
                </div>
              </div>

              {/* Make-Believe Role-Play Guidance + Hand-Signal & Book-Request Controls */}
              <div className="bg-[#FAF8F4] border border-[#E5E0D5] rounded-lg p-2.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#1C1917]">
                    משחק תפקידים (״כאילו״ — ללא צורך בכתיבה על הלוח):
                  </span>
                  {booksRequestedLive && (
                    <span className="text-[11px] font-medium text-[#57534E]">
                      שבחים שניתנו: {complimentsGiven}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#57534E] leading-snug">
                  הרמת יד = שקט חלקי · הורדת אצבעות = שקט מוחלט · הפעלת טיימר/ספרים = 2 יושבים וממשיכים לדבר עד סימן היד השני!
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {practiceQuietStage === 'noisy' && (
                    <button
                      type="button"
                      onClick={() => setPartialQuietFromRaisedHand(5)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-sky-300 bg-sky-50 hover:bg-sky-100 text-[11px] font-medium text-sky-950 transition-colors"
                    >
                      <Hand className="w-3 h-3" />
                      {handRound === 2 ? 'הרמתי יד שנייה (שקט חלקי)' : 'הרמתי יד (שקט חלקי)'}
                    </button>
                  )}
                  {practiceQuietStage !== 'totally_quiet' && (
                    <button
                      type="button"
                      onClick={silenceClassAfterFingersDropped}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-medium text-emerald-950 transition-colors"
                    >
                      <Hand className="w-3 h-3" />
                      {handRound === 2 ? 'הורדתי אצבעות שנייה (שקט מוחלט)' : 'הורדתי אצבעות (שקט מוחלט)'}
                    </button>
                  )}
                  {!booksRequestedLive && (
                    <button
                      type="button"
                      onClick={triggerBooksAndSitOneByOne}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-amber-300 bg-amber-50 hover:bg-amber-100 text-[11px] font-medium text-amber-950 transition-colors"
                    >
                      הפעלתי טיימר / לפתוח ספרים (2 יושבים ומדברים)
                    </button>
                  )}
                  {booksRequestedLive && !goodRequestTriggered && (
                    <>
                      <button
                        type="button"
                        onClick={() => triggerComplimentSeatOne(1)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-medium text-emerald-950 transition-colors"
                      >
                        + שבח לתלמיד שהתיישב (+1 יושב)
                      </button>
                      <button
                        type="button"
                        onClick={triggerGoodRequestSeatRemaining}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-[11px] font-medium text-indigo-950 transition-colors"
                      >
                        נתתי בקשה טובה וברורה (השאר מתיישבים)
                      </button>
                    </>
                  )}
                </div>
              </div>

              <textarea
                rows={2}
                value={liveSession.messageText}
                onChange={(e) => liveSession.setMessageText(e.target.value)}
                placeholder="דבריך בזמן התרגול יופיעו כאן אוטומטית (או הקלד תגובה לבדיקה)..."
                className="w-full rounded-lg border border-[#DFD8CA] bg-[#FCFBF8] px-2.5 py-1.5 text-xs text-[#1C1917]"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={isEvaluating}
                  onClick={handleTogglePracticeRecording}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    liveSession.isResponding
                      ? 'bg-rose-700 hover:bg-rose-800 text-white'
                      : 'bg-[#1E3A8A] hover:bg-[#172E6E] text-white'
                  }`}
                >
                  {liveSession.isResponding ? (
                    <>
                      <Square className="w-3.5 h-3.5" />
                      סיים תרגול ושלח למשוב
                    </>
                  ) : (
                    <>
                      <Mic className="w-3.5 h-3.5" />
                      התחל תרגול במצלמה ומיקרופון
                    </>
                  )}
                </button>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isEvaluating || liveSession.isResponding || !liveSession.messageText.trim()}
                    onClick={() => {
                      practiceStartTimeRef.current = Date.now() - 12000;
                      liveSession.sendTypedMessage();
                    }}
                    className="px-3 py-1.5 rounded-lg border border-[#DFD8CA] bg-[#F7F5F0] hover:bg-[#EDE9E0] disabled:opacity-50 text-xs font-medium text-[#1C1917]"
                  >
                    שלח טקסט להערכה
                  </button>
                  <button
                    type="button"
                    onClick={resetPracticeFromStart}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-[11px] font-semibold text-amber-950 transition-colors"
                  >
                    <RotateCcw className="w-3 h-3" />
                    התחל תרגול מחדש
                  </button>
                  <button
                    type="button"
                    onClick={resetBackToDemo}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DFD8CA] bg-white hover:bg-[#F3EFE6] text-[11px] font-semibold text-[#1C1917] transition-colors"
                  >
                    <Play className="w-3 h-3 text-[#1E3A8A]" />
                    חזור להדגמה
                  </button>
                </div>
              </div>
            </section>
          ) : (
            /* Demo Mode Guide: Compact 5-step routine reference alongside the video */
            <section className="bg-white border border-[#E2DDD2] rounded-xl p-3.5 space-y-2">
              <h2 className="text-sm font-semibold text-[#1C1917] font-display">
                מהלך השגרה בהדגמה (תוכנית שני השבועות)
              </h2>
              <ol className="space-y-1.5 text-xs text-[#44403C] list-decimal list-inside leading-snug">
                <li>
                  <strong>כניסה ולוח:</strong> רישום שם השיעור, הספר והעמוד.
                </li>
                <li>
                  <strong>סימן עצירה (5 אצבעות):</strong> הרמת יד והורדת האצבעות אחת-אחת עד לשקט.
                </li>
                <li>
                  <strong>שבח, 2+ בפינה וטיימר:</strong> ״יפה מאוד, השתתקתם בזמן״ + ״2 דקות לספרים פתוחים״.
                </li>
                <li>
                  <strong>חיזוק אישי בשמות:</strong> שבח לדוד, יוסי, משה ושימי כשהספר פתוח והם יושבים.
                </li>
                <li>
                  <strong>סימן עצירה שני ובונוס:</strong> הורדת 5 אצבעות שוב, שבח סיום והוספת דקה (+1).
                </li>
              </ol>
            </section>
          )}

          {/* Companion Classroom Management Audio Recording (Updated Scene 1 + Full Simulation) */}
          <section className="bg-white border border-[#E2DDD2] rounded-xl p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Volume2 className="w-3.5 h-3.5 text-[#1E3A8A] shrink-0" />
                <h3 className="text-xs font-semibold text-[#1C1917] font-display truncate">
                  הקלטת השגרה המלאה (קריינות וסימולציה)
                </h3>
              </div>
              <a
                href="/assets/aistudio/classroom_routine_edited.mp3"
                download="classroom_routine_edited.mp3"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#DFD8CA] bg-[#FAF8F4] hover:bg-[#EDE9E0] text-[11px] font-medium text-[#1C1917] shrink-0 transition-colors"
              >
                <Download className="w-3 h-3 text-[#1E3A8A]" />
                הורד MP3
              </a>
            </div>
            <audio
              controls
              preload="metadata"
              src="/assets/aistudio/classroom_routine_edited.mp3"
              className="w-full h-9"
            />
          </section>

          {/* Routine Step Checklist after Practice Evaluation */}
          {evaluation && evaluation.stepChecks.length > 0 && (
            <section className="bg-white border border-[#E2DDD2] rounded-xl p-3 space-y-2 max-h-44 overflow-y-auto">
              <h3 className="text-xs font-semibold text-[#1C1917] font-display">
                בדיקת שלבי השגרה בתרגול שלך
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {evaluation.stepChecks.map((chk, idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-1.5 text-[11px] bg-[#FAF8F4] border border-[#EAE5DA] rounded-lg px-2.5 py-1.5"
                  >
                    {renderCheckIcon(chk.status)}
                    <div className="min-w-0">
                      <div className="font-semibold text-[#1C1917] truncate">{chk.stepTitle}</div>
                      <div className="text-[#57534E] line-clamp-2">{chk.note}</div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Full Coaching Panel (Wording, Tone, Body Language, Facial Expression & Positive Feedback) */}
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
                await speakCoachLine(txt);
              } finally {
                setIsPlayingCoachAudio(false);
              }
            }}
            isPlayingCoachAudio={isPlayingCoachAudio}
            onNextScenario={enterPracticeMode}
            calmScore={calmScore}
            nextActionLabel="נסה תרגול נוסף"
          />
        </div>
      </div>
    </div>
  );
}
