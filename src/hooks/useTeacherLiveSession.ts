import { useCallback, useEffect, useRef, useState } from 'react';
import { FaceDetector, FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend?: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export interface NormalizedFaceBox {
  x: number; // 0..1 in unmirrored video coordinates
  y: number;
  width: number;
  height: number;
}

export interface TeacherSubmissionPayload {
  teacherMessage: string;
  imageBase64?: string;
  imageFramesBase64?: string[];
  audioBase64?: string;
  audioMimeType?: string;
}

interface UseTeacherLiveSessionOptions {
  resetKey: string;
  webcamProximityActive: boolean;
  onDetectedProximity: (feet: number) => void;
  onSubmitIntervention: (payload: TeacherSubmissionPayload) => Promise<void>;
  onBeforeTeacherStart?: () => void;
}

function medianOf(values: number[]): number {
  if (values.length === 0) return 0.14;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

// Singleton promises so MediaPipe WASM, BlazeFace, and HandLandmarker load only once per session
let visionFilesetPromise: ReturnType<typeof FilesetResolver.forVisionTasks> | null = null;
let faceDetectorPromise: Promise<FaceDetector | null> | null = null;
let handLandmarkerPromise: Promise<HandLandmarker | null> | null = null;

function getSharedVisionFileset() {
  if (!visionFilesetPromise) {
    visionFilesetPromise = FilesetResolver.forVisionTasks('/src/assets/mediapipe/wasm').catch((err) => {
      visionFilesetPromise = null;
      throw err;
    });
  }
  return visionFilesetPromise;
}

function withMutedTfliteLogs<T>(fn: () => Promise<T>): Promise<T> {
  const originalConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    const first = typeof args[0] === 'string' ? args[0] : '';
    if (first.includes('INFO:') && first.includes('TensorFlow Lite')) {
      return;
    }
    originalConsoleError.apply(console, args);
  };
  return fn().finally(() => {
    console.error = originalConsoleError;
  });
}

function getSharedFaceDetector(): Promise<FaceDetector | null> {
  if (!faceDetectorPromise) {
    faceDetectorPromise = withMutedTfliteLogs(async () => {
      try {
        const vision = await getSharedVisionFileset();
        return await FaceDetector.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: '/src/assets/mediapipe/blaze_face_short_range.tflite',
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          minDetectionConfidence: 0.45,
        });
      } catch (err) {
        console.warn('MediaPipe FaceDetector initialization failed:', err);
        faceDetectorPromise = null;
        return null;
      }
    });
  }
  return faceDetectorPromise;
}

function getSharedHandLandmarker(): Promise<HandLandmarker | null> {
  if (!handLandmarkerPromise) {
    handLandmarkerPromise = withMutedTfliteLogs(async () => {
      try {
        const vision = await getSharedVisionFileset();
        return await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: '/src/assets/mediapipe/hand_landmarker.task',
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.45,
          minHandPresenceConfidence: 0.45,
          minTrackingConfidence: 0.45,
        });
      } catch (err) {
        console.warn('MediaPipe HandLandmarker initialization failed:', err);
        handLandmarkerPromise = null;
        return null;
      }
    });
  }
  return handLandmarkerPromise;
}

function countExtendedFingers(
  lm: ReadonlyArray<{ x: number; y: number; z?: number }>
): { isUprightSignal: boolean; fingersOpen: number } {
  if (lm.length < 21) return { isUprightSignal: false, fingersOpen: 0 };
  const wrist = lm[0];
  const middleMcp = lm[9];
  const palmSize = Math.hypot(middleMcp.x - wrist.x, middleMcp.y - wrist.y);
  if (palmSize < 0.035) return { isUprightSignal: false, fingersOpen: 0 };

  // Hand should be held up / visible rather than hanging downward at desk level
  const isUprightSignal = middleMcp.y < 0.9 && wrist.y > middleMcp.y - palmSize * 0.2;
  if (!isUprightSignal) return { isUprightSignal: false, fingersOpen: 0 };

  let openCount = 0;

  // Index (5,6,8), Middle (9,10,12), Ring (13,14,16), Pinky (17,18,20)
  const fingerPairs: Array<[number, number]> = [
    [6, 8],
    [10, 12],
    [14, 16],
    [18, 20],
  ];
  for (const [pipIdx, tipIdx] of fingerPairs) {
    const dTip = Math.hypot(lm[tipIdx].x - wrist.x, lm[tipIdx].y - wrist.y);
    const dPip = Math.hypot(lm[pipIdx].x - wrist.x, lm[pipIdx].y - wrist.y);
    if (dTip > dPip * 1.12 && dTip > palmSize * 1.28) {
      openCount++;
    }
  }

  // Thumb (2,3,4) measured against pinky MCP (17) and index MCP (5) for mirror/handedness invariance
  const pinkyMcp = lm[17];
  const indexMcp = lm[5];
  const dThumbTipPinky = Math.hypot(lm[4].x - pinkyMcp.x, lm[4].y - pinkyMcp.y);
  const dThumbMcpPinky = Math.hypot(lm[2].x - pinkyMcp.x, lm[2].y - pinkyMcp.y);
  const dThumbTipIndex = Math.hypot(lm[4].x - indexMcp.x, lm[4].y - indexMcp.y);
  const dThumbTipWrist = Math.hypot(lm[4].x - wrist.x, lm[4].y - wrist.y);
  const dThumbIpWrist = Math.hypot(lm[3].x - wrist.x, lm[3].y - wrist.y);

  if (
    dThumbTipPinky > dThumbMcpPinky * 1.14 &&
    dThumbTipIndex > palmSize * 0.45 &&
    dThumbTipWrist > dThumbIpWrist * 1.04
  ) {
    openCount++;
  }

  return { isUprightSignal: true, fingersOpen: openCount };
}

export function useTeacherLiveSession({
  resetKey,
  webcamProximityActive,
  onDetectedProximity,
  onSubmitIntervention,
  onBeforeTeacherStart,
}: UseTeacherLiveSessionOptions) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [calibrationMessage, setCalibrationMessage] = useState<string | null>(null);
  const [isResponding, setIsResponding] = useState(false);
  const [messageText, setMessageText] = useState('');
  const [micLevel, setMicLevel] = useState(0);
  const [hearSelf, setHearSelf] = useState(false);
  const [trackingLive, setTrackingLive] = useState(false);
  const [detectorReady, setDetectorReady] = useState(false);
  const [faceBox, setFaceBox] = useState<NormalizedFaceBox | null>(null);
  const [speechLang, setSpeechLangState] = useState<'he-IL' | 'en-US'>('he-IL');

  const streamRef = useRef<MediaStream | null>(null);
  const hiddenVideoRef = useRef<HTMLVideoElement | null>(null);
  const snapshotCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const capturedFramesRef = useRef<string[]>([]);
  const frameCaptureTimerRef = useRef<number | null>(null);
  const frameCaptureInitialTimerRef = useRef<number | null>(null);
  const speechRecRef = useRef<SpeechRecognitionLike | null>(null);
  const speechLangRef = useRef<'he-IL' | 'en-US'>('he-IL');
  const isRespondingRef = useRef<boolean>(false);
  const speechPrefixRef = useRef<string>('');

  const monitorCtxRef = useRef<AudioContext | null>(null);
  const monitorGainRef = useRef<GainNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const levelRafRef = useRef<number | null>(null);
  const micLevelRef = useRef<number>(0);

  // Pinhole optical face-scale calibration refs (immune to lighting/beards/hats)
  const scaleWindowRef = useRef<number[]>([]);
  const farScaleRef = useRef<number>(0.13);
  const nearScaleRef = useRef<number | null>(null);
  const autoAnchoredRef = useRef<boolean>(false);
  const lastMedianScaleRef = useRef<number>(0.13);
  const smoothedFeetRef = useRef<number>(5.0);
  const lastEmittedFeetRef = useRef<number>(5.0);
  const lastVideoTsRef = useRef<number>(0);
  const lastHandVideoTsRef = useRef<number>(0);
  const handLandmarkerRef = useRef<HandLandmarker | null>(null);
  const handLoadAttemptedRef = useRef<boolean>(false);
  const missedFramesRef = useRef<number>(0);
  const calibTimerRef = useRef<number | null>(null);

  const messageTextRef = useRef('');
  messageTextRef.current = messageText;

  const webcamActiveRef = useRef(webcamProximityActive);
  webcamActiveRef.current = webcamProximityActive;

  const onDetectedProximityRef = useRef(onDetectedProximity);
  onDetectedProximityRef.current = onDetectedProximity;

  const onSubmitRef = useRef(onSubmitIntervention);
  onSubmitRef.current = onSubmitIntervention;

  const onBeforeTeacherStartRef = useRef(onBeforeTeacherStart);
  onBeforeTeacherStartRef.current = onBeforeTeacherStart;

  const showCalibNotice = useCallback((msg: string) => {
    setCalibrationMessage(msg);
    if (calibTimerRef.current) clearTimeout(calibTimerRef.current);
    calibTimerRef.current = window.setTimeout(() => setCalibrationMessage(null), 5000);
  }, []);

  // Mount hidden analysis video IN THE DOM (opacity 0.001) so browsers NEVER freeze video decoding
  useEffect(() => {
    const vid = document.createElement('video');
    vid.muted = true;
    vid.playsInline = true;
    vid.autoplay = true;
    vid.setAttribute('aria-hidden', 'true');
    vid.style.position = 'fixed';
    vid.style.bottom = '0';
    vid.style.right = '0';
    vid.style.width = '160px';
    vid.style.height = '120px';
    vid.style.opacity = '0.001';
    vid.style.pointerEvents = 'none';
    vid.style.zIndex = '-1';
    document.body.appendChild(vid);
    hiddenVideoRef.current = vid;

    const sCanvas = document.createElement('canvas');
    sCanvas.width = 360;
    sCanvas.height = 270;
    snapshotCanvasRef.current = sCanvas;

    return () => {
      if (calibTimerRef.current) clearTimeout(calibTimerRef.current);
      stopStream();
      if (vid.parentNode) {
        vid.parentNode.removeChild(vid);
      }
      hiddenVideoRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reset recording, transcript & smoothing cleanly whenever scenario switches OR is retried
  useEffect(() => {
    setMessageText('');
    speechPrefixRef.current = '';
    isRespondingRef.current = false;
    setCameraError(null);
    smoothedFeetRef.current = 5.0;
    lastEmittedFeetRef.current = 5.0;

    if (frameCaptureInitialTimerRef.current) {
      clearTimeout(frameCaptureInitialTimerRef.current);
      frameCaptureInitialTimerRef.current = null;
    }
    if (frameCaptureTimerRef.current) {
      clearInterval(frameCaptureTimerRef.current);
      frameCaptureTimerRef.current = null;
    }
    capturedFramesRef.current = [];
    if (speechRecRef.current) {
      try {
        speechRecRef.current.onend = null;
        speechRecRef.current.stop();
      } catch {}
      speechRecRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {}
      mediaRecorderRef.current = null;
    }
    setIsResponding(false);

    const vid = hiddenVideoRef.current;
    if (vid && streamRef.current && streamRef.current.active) {
      if (vid.srcObject !== streamRef.current) {
        vid.srcObject = streamRef.current;
      }
      if (vid.paused) {
        vid.play().catch(() => {});
      }
    }
  }, [resetKey]);

  // Toggle live speaker monitor gain
  useEffect(() => {
    if (monitorGainRef.current && monitorCtxRef.current) {
      monitorGainRef.current.gain.setTargetAtTime(
        hearSelf && isResponding ? 0.85 : 0,
        monitorCtxRef.current.currentTime,
        0.04
      );
    }
  }, [hearSelf, isResponding]);

  // Real-time MediaPipe BlazeFace neural face & inter-ocular proximity tracker (10 FPS)
  useEffect(() => {
    if (!cameraActive) {
      setTrackingLive(false);
      setFaceBox(null);
      return;
    }

    let cancelled = false;
    let timer: number | null = null;

    (async () => {
      const detector = await getSharedFaceDetector();
      if (cancelled) return;
      if (!detector) {
        setDetectorReady(false);
        return;
      }
      setDetectorReady(true);

      timer = window.setInterval(() => {
        const video = hiddenVideoRef.current;
        const activeStream = streamRef.current;
        if (cancelled || !video || !activeStream) return;

        const liveVideoTrack = activeStream
          .getVideoTracks()
          .find((t) => t.readyState === 'live');
        if (!liveVideoTrack) {
          setCameraActive(false);
          setStream(null);
          streamRef.current = null;
          return;
        }

        if (video.paused) {
          video.play().catch(() => {});
        }
        if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) return;

        const nowTs = Math.max(lastVideoTsRef.current + 1, Math.round(performance.now()));
        lastVideoTsRef.current = nowTs;

        let detections;
        try {
          detections = detector.detectForVideo(video, nowTs).detections;
        } catch {
          return;
        }

        if (!detections || detections.length === 0) {
          missedFramesRef.current++;
          if (missedFramesRef.current >= 6) {
            setTrackingLive(false);
            setFaceBox(null);
          }
          return;
        }

        // Pick largest / most prominent face (the teacher)
        let best = detections[0];
        for (let i = 1; i < detections.length; i++) {
          const wA = best.boundingBox?.width ?? 0;
          const wB = detections[i].boundingBox?.width ?? 0;
          if (wB > wA) best = detections[i];
        }

        const bbox = best.boundingBox;
        if (!bbox || bbox.width <= 0) return;

        missedFramesRef.current = 0;
        const vw = video.videoWidth;
        const vh = video.videoHeight;

        const normBox: NormalizedFaceBox = {
          x: Math.max(0, Math.min(1, bbox.originX / vw)),
          y: Math.max(0, Math.min(1, bbox.originY / vh)),
          width: Math.max(0.02, Math.min(1, bbox.width / vw)),
          height: Math.max(0.02, Math.min(1, bbox.height / vh)),
        };
        setFaceBox(normBox);
        setTrackingLive(true);

        // Combine inter-ocular bone distance (keypoints 0 & 1) with face bounding box width
        let faceScale = normBox.width;
        if (best.keypoints && best.keypoints.length >= 2) {
          const k0 = best.keypoints[0];
          const k1 = best.keypoints[1];
          const eyeDistNorm =
            Math.hypot((k0.x - k1.x) * vw, (k0.y - k1.y) * vh) / vw;
          if (eyeDistNorm > 0.015 && eyeDistNorm < 0.65) {
            faceScale = 0.55 * (eyeDistNorm * 2.55) + 0.45 * normBox.width;
          }
        }

        // Median-of-5 eliminates any single-frame jitter
        const win = scaleWindowRef.current;
        win.push(faceScale);
        if (win.length > 5) win.shift();
        const medScale = medianOf(win);
        lastMedianScaleRef.current = medScale;

        // Auto-anchor teacher's initial position as 5.0 ft after 4 stable face detections
        if (!autoAnchoredRef.current && win.length >= 4) {
          autoAnchoredRef.current = true;
          farScaleRef.current = medScale;
          nearScaleRef.current = null;
        }

        if (webcamActiveRef.current && autoAnchoredRef.current) {
          const farScale = Math.max(0.03, farScaleRef.current);
          const nearScale =
            nearScaleRef.current !== null
              ? Math.max(farScale * 1.15, nearScaleRef.current)
              : Math.min(0.85, farScale * 2.35);

          // Inverse pinhole optical formula: 1 / faceScale is strictly linear with physical distance!
          const invFar = 1 / farScale;
          const invNear = 1 / nearScale;
          const invCur = 1 / Math.max(0.02, medScale);

          const progress = Math.max(
            0,
            Math.min(1, (invFar - invCur) / Math.max(0.001, invFar - invNear))
          );
          const targetFeet = 5.0 - progress * 4.0;

          smoothedFeetRef.current = smoothedFeetRef.current * 0.55 + targetFeet * 0.45;
          const rounded = Math.round(smoothedFeetRef.current * 10) / 10;
          if (Math.abs(rounded - lastEmittedFeetRef.current) >= 0.1) {
            lastEmittedFeetRef.current = rounded;
            onDetectedProximityRef.current(rounded);
          }
        }
      }, 100);
    })();

    return () => {
      cancelled = true;
      if (timer !== null) clearInterval(timer);
    };
  }, [cameraActive]);

  const setupAudioMonitor = useCallback((mediaStream: MediaStream) => {
    if (monitorCtxRef.current) {
      monitorCtxRef.current.close().catch(() => {});
      monitorCtxRef.current = null;
    }
    const audioTracks = mediaStream.getAudioTracks();
    if (audioTracks.length === 0) return;

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(mediaStream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      const gain = ctx.createGain();
      gain.gain.value = 0;

      source.connect(analyser);
      analyser.connect(gain);
      gain.connect(ctx.destination);

      monitorCtxRef.current = ctx;
      analyserRef.current = analyser;
      monitorGainRef.current = gain;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      const freqData = new Uint8Array(analyser.frequencyBinCount);
      let lastTick = 0;
      const pollLevel = (now: number) => {
        if (!analyserRef.current) return;
        if (now - lastTick > 70) {
          lastTick = now;
          analyserRef.current.getByteTimeDomainData(freqData);
          let sum = 0;
          for (let i = 0; i < freqData.length; i++) {
            const v = (freqData[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / freqData.length);
          const normLevel = Math.min(1, rms * 3.8);
          micLevelRef.current = normLevel;
          setMicLevel(normLevel);
        }
        levelRafRef.current = requestAnimationFrame(pollLevel);
      };
      levelRafRef.current = requestAnimationFrame(pollLevel);
    } catch {
      // Non-blocking
    }
  }, []);

  const stopStream = useCallback(() => {
    if (frameCaptureInitialTimerRef.current) {
      clearTimeout(frameCaptureInitialTimerRef.current);
      frameCaptureInitialTimerRef.current = null;
    }
    if (frameCaptureTimerRef.current) {
      clearInterval(frameCaptureTimerRef.current);
      frameCaptureTimerRef.current = null;
    }
    capturedFramesRef.current = [];
    if (levelRafRef.current !== null) {
      cancelAnimationFrame(levelRafRef.current);
      levelRafRef.current = null;
    }
    if (speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {}
      speechRecRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {}
      mediaRecorderRef.current = null;
    }
    if (monitorCtxRef.current) {
      monitorCtxRef.current.close().catch(() => {});
      monitorCtxRef.current = null;
      analyserRef.current = null;
      monitorGainRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (hiddenVideoRef.current) {
      hiddenVideoRef.current.srcObject = null;
    }
    scaleWindowRef.current = [];
    autoAnchoredRef.current = false;
    nearScaleRef.current = null;
    setStream(null);
    setCameraActive(false);
    setIsResponding(false);
    setMicLevel(0);
    setTrackingLive(false);
    setFaceBox(null);
  }, []);

  const streamStartPromiseRef = useRef<Promise<MediaStream | null> | null>(null);

  const startStream = useCallback(async (): Promise<MediaStream | null> => {
    if (
      streamRef.current &&
      streamRef.current.active &&
      streamRef.current.getVideoTracks().some((t) => t.readyState === 'live')
    ) {
      if (hiddenVideoRef.current) {
        if (hiddenVideoRef.current.srcObject !== streamRef.current) {
          hiddenVideoRef.current.srcObject = streamRef.current;
        }
        hiddenVideoRef.current.play().catch(() => {});
      }
      return streamRef.current;
    }

    if (streamStartPromiseRef.current) {
      return streamStartPromiseRef.current;
    }

    stopStream();
    setCameraError(null);

    const promise = (async (): Promise<MediaStream | null> => {
      try {
        const mediaStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });

        streamRef.current = mediaStream;
        scaleWindowRef.current = [];
        autoAnchoredRef.current = false;
        nearScaleRef.current = null;

        if (hiddenVideoRef.current) {
          hiddenVideoRef.current.srcObject = mediaStream;
          await hiddenVideoRef.current.play().catch(() => {});
        }

        mediaStream.getVideoTracks().forEach((track) => {
          track.onended = () => {
            setCameraActive(false);
            setStream(null);
            streamRef.current = null;
          };
        });

        setupAudioMonitor(mediaStream);
        setStream(mediaStream);
        setCameraActive(true);
        return mediaStream;
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'לא ניתן לגשת למצלמה או למיקרופון.';
        setCameraError(
          `${msg} עדיין ניתן לתרגל באמצעות מחוון המיקום ולהקליד תגובה מטה.`
        );
        setCameraActive(false);
        return null;
      } finally {
        streamStartPromiseRef.current = null;
      }
    })();

    streamStartPromiseRef.current = promise;
    return promise;
  }, [setupAudioMonitor, stopStream]);

  const captureWebcamJpeg = useCallback((): string | undefined => {
    const video = hiddenVideoRef.current;
    const canvas = snapshotCanvasRef.current;
    if (!video || !canvas || !streamRef.current || video.readyState < 2) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.65);
  }, []);

  const stopFrameCaptureTimers = useCallback(() => {
    if (frameCaptureInitialTimerRef.current) {
      clearTimeout(frameCaptureInitialTimerRef.current);
      frameCaptureInitialTimerRef.current = null;
    }
    if (frameCaptureTimerRef.current) {
      clearInterval(frameCaptureTimerRef.current);
      frameCaptureTimerRef.current = null;
    }
  }, []);

  /**
   * Selects up to 5 evenly-spaced chronological keyframes captured DURING the teacher's response
   * so mid-response hand signals (e.g. finger-to-lips quiet sign) are preserved even after the
   * teacher lowers their hand to click Stop.
   */
  const collectRepresentativeFrames = useCallback((): {
    imageBase64?: string;
    imageFramesBase64?: string[];
  } => {
    const frames = [...capturedFramesRef.current];
    const finalFrame = captureWebcamJpeg();
    if (frames.length === 0 && finalFrame) {
      frames.push(finalFrame);
    } else if (finalFrame && frames.length < 3) {
      frames.push(finalFrame);
    }

    if (frames.length === 0) return {};

    const maxFrames = 6;
    let selected: string[];
    if (frames.length <= maxFrames) {
      selected = frames;
    } else {
      selected = [];
      for (let i = 0; i < maxFrames; i++) {
        const idx = Math.round((i * (frames.length - 1)) / (maxFrames - 1));
        selected.push(frames[idx]);
      }
    }

    return {
      imageBase64: selected[Math.floor(selected.length / 2)],
      imageFramesBase64: selected,
    };
  }, [captureWebcamJpeg]);

  const startTeacherResponse = useCallback(async () => {
    onBeforeTeacherStartRef.current?.();
    setCameraError(null);
    setMessageText('');
    stopFrameCaptureTimers();
    capturedFramesRef.current = [];

    const activeStream = await startStream();
    if (!activeStream) {
      return;
    }

    if (monitorCtxRef.current && monitorCtxRef.current.state === 'suspended') {
      monitorCtxRef.current.resume().catch(() => {});
    }

    // Continuously capture keyframes throughout the live response to catch hand signals & expressions
    const pushFrame = () => {
      const snap = captureWebcamJpeg();
      if (snap) {
        capturedFramesRef.current.push(snap);
        if (capturedFramesRef.current.length > 36) {
          capturedFramesRef.current.shift();
        }
      }
    };
    frameCaptureInitialTimerRef.current = window.setTimeout(() => {
      pushFrame();
      frameCaptureTimerRef.current = window.setInterval(pushFrame, 950);
    }, 400);

    audioChunksRef.current = [];
    const audioTracks = activeStream.getAudioTracks().filter((t) => t.readyState === 'live');
    if (audioTracks.length > 0) {
      const audioOnlyStream = new MediaStream(audioTracks);
      const mimeType = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const recorder = mimeType
        ? new MediaRecorder(audioOnlyStream, { mimeType })
        : new MediaRecorder(audioOnlyStream);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.start();
      mediaRecorderRef.current = recorder;
    }

    const spawnSpeechRec = () => {
      const SpeechRec =
        (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike }).SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike }).webkitSpeechRecognition;
      if (!SpeechRec || !isRespondingRef.current) return;

      try {
        const rec = new SpeechRec();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = speechLangRef.current;
        rec.onresult = (event) => {
          let segment = '';
          for (let i = 0; i < event.results.length; i++) {
            segment += event.results[i][0].transcript + ' ';
          }
          const cleanSeg = segment.trim();
          const joined = [speechPrefixRef.current, cleanSeg].filter(Boolean).join(' ').trim();
          setMessageText(joined);
        };
        rec.onerror = () => {};
        rec.onend = () => {
          if (speechRecRef.current === rec) {
            speechRecRef.current = null;
          }
          if (!isRespondingRef.current) return;
          speechPrefixRef.current = messageTextRef.current.trim();
          window.setTimeout(() => {
            if (isRespondingRef.current && !speechRecRef.current) {
              spawnSpeechRec();
            }
          }, 150);
        };
        rec.start();
        speechRecRef.current = rec;
      } catch {
        // MediaRecorder audio still works
      }
    };

    speechPrefixRef.current = '';
    isRespondingRef.current = true;
    setIsResponding(true);
    spawnSpeechRec();
  }, [captureWebcamJpeg, startStream, stopFrameCaptureTimers]);

  const setSpeechLang = useCallback((lang: 'he-IL' | 'en-US') => {
    speechLangRef.current = lang;
    setSpeechLangState(lang);
    if (isRespondingRef.current && speechRecRef.current) {
      speechPrefixRef.current = messageTextRef.current.trim();
      const prevRec = speechRecRef.current;
      speechRecRef.current = null;
      try {
        prevRec.stop();
      } catch {}
      // prevRec.onend will respawn cleanly with speechLangRef.current; fallback timer ensures respawn
      window.setTimeout(() => {
        if (isRespondingRef.current && !speechRecRef.current) {
          const SpeechRec =
            (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike }).SpeechRecognition ||
            (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike }).webkitSpeechRecognition;
          if (!SpeechRec) return;
          try {
            const rec = new SpeechRec();
            rec.continuous = true;
            rec.interimResults = true;
            rec.lang = speechLangRef.current;
            rec.onresult = (event) => {
              let segment = '';
              for (let i = 0; i < event.results.length; i++) {
                segment += event.results[i][0].transcript + ' ';
              }
              const joined = [speechPrefixRef.current, segment.trim()].filter(Boolean).join(' ').trim();
              setMessageText(joined);
            };
            rec.onerror = () => {};
            rec.onend = () => {
              if (speechRecRef.current === rec) speechRecRef.current = null;
              if (!isRespondingRef.current) return;
              speechPrefixRef.current = messageTextRef.current.trim();
              window.setTimeout(() => {
                if (isRespondingRef.current && !speechRecRef.current) {
                  setSpeechLang(speechLangRef.current);
                }
              }, 150);
            };
            rec.start();
            speechRecRef.current = rec;
          } catch {}
        }
      }, 220);
    }
  }, []);

  const stopTeacherResponse = useCallback(
    async (submit = true) => {
      isRespondingRef.current = false;
      setIsResponding(false);
      stopFrameCaptureTimers();

      if (speechRecRef.current) {
        try {
          speechRecRef.current.onend = null;
          speechRecRef.current.stop();
        } catch {}
        speechRecRef.current = null;
      }

      const { imageBase64, imageFramesBase64 } = collectRepresentativeFrames();
      capturedFramesRef.current = [];

      const recorder = mediaRecorderRef.current;
      if (!recorder) {
        if (submit) {
          await onSubmitRef.current({
            teacherMessage: messageTextRef.current.trim(),
            imageBase64,
            imageFramesBase64,
          });
          setMessageText('');
        }
        return;
      }

      await new Promise<void>((resolve) => {
        recorder.onstop = () => resolve();
        if (recorder.state !== 'inactive') {
          recorder.stop();
        } else {
          resolve();
        }
      });
      if (mediaRecorderRef.current === recorder) {
        mediaRecorderRef.current = null;
      }

      if (!submit) return;

      const rawMime = (recorder.mimeType || 'audio/webm').split(';')[0].trim() || 'audio/webm';
      const blob = new Blob(audioChunksRef.current, { type: rawMime });
      const spokenText = messageTextRef.current.trim();

      if (blob.size > 200) {
        await new Promise<void>((resolve) => {
          const reader = new FileReader();
          reader.onloadend = async () => {
            const audioBase64 = typeof reader.result === 'string' ? reader.result : undefined;
            await onSubmitRef.current({
              teacherMessage: spokenText,
              imageBase64,
              imageFramesBase64,
              audioBase64,
              audioMimeType: rawMime,
            });
            setMessageText('');
            resolve();
          };
          reader.onerror = () => resolve();
          reader.readAsDataURL(blob);
        });
      } else {
        await onSubmitRef.current({
          teacherMessage: spokenText,
          imageBase64,
          imageFramesBase64,
        });
        setMessageText('');
      }
    },
    [collectRepresentativeFrames, stopFrameCaptureTimers]
  );

  const sendTypedMessage = useCallback(async () => {
    if (!messageTextRef.current.trim() && !streamRef.current) return;
    const imageBase64 = captureWebcamJpeg();
    await onSubmitRef.current({
      teacherMessage: messageTextRef.current.trim(),
      imageBase64,
    });
    setMessageText('');
  }, [captureWebcamJpeg]);

  const calibrateFar = useCallback(() => {
    if (!trackingLive) {
      showCalibNotice('הפנים עדיין לא זוהו במצלמה — הסתכל לעבר המצלמה ונסה שוב.');
      return;
    }
    autoAnchoredRef.current = true;
    farScaleRef.current = Math.max(0.03, lastMedianScaleRef.current);
    nearScaleRef.current = null;
    smoothedFeetRef.current = 5.0;
    lastEmittedFeetRef.current = 5.0;
    onDetectedProximityRef.current(5.0);
    showCalibNotice('כוויל: מיקום נוכחי נקבע כסטנדר (5.0 רגל). כעת התקרב למסך או לחץ ״כיול קרוב״ מקרוב.');
  }, [showCalibNotice, trackingLive]);

  const calibrateNear = useCallback(() => {
    if (!trackingLive) {
      showCalibNotice('הפנים לא מזוהות כרגע — ודא שפניך בתוך המסגרת הירוקה ונסה שוב.');
      return;
    }
    const current = lastMedianScaleRef.current;
    if (current < farScaleRef.current * 1.15) {
      showCalibNotice('יש להתקרב עוד קצת אל המצלמה (לפחות חצי צעד) ואז ללחוץ ״כיול קרוב״.');
      return;
    }
    autoAnchoredRef.current = true;
    nearScaleRef.current = current;
    smoothedFeetRef.current = 1.0;
    lastEmittedFeetRef.current = 1.0;
    onDetectedProximityRef.current(1.0);
    showCalibNotice('כוויל במדויק: טווח ההתקדמות מכויל בין הסטנדר (5.0 רגל) לבין המיקום הקרוב (1.0 רגל).');
  }, [showCalibNotice, trackingLive]);

  const restartStream = useCallback(async (): Promise<MediaStream | null> => {
    stopStream();
    return startStream();
  }, [startStream, stopStream]);

  const getMicLevel = useCallback(() => micLevelRef.current, []);

  const appendExternalTranscript = useCallback((chunk: string) => {
    const clean = chunk.trim();
    if (!clean) return;
    setMessageText((prev) => {
      const joined = [prev.trim(), clean].filter(Boolean).join(' ').trim();
      speechPrefixRef.current = joined;
      return joined;
    });
  }, []);

  const detectHandSignal = useCallback(
    async (previousHandRaised: boolean): Promise<{
      source: 'local' | 'unavailable';
      handStage: 'none' | 'raised_open' | 'closed_after_drop';
      fingersOpen: number;
      handPresent: boolean;
    }> => {
      const video = hiddenVideoRef.current;
      const activeStream = streamRef.current;
      if (!video || !activeStream || video.readyState < 2 || video.videoWidth === 0) {
        return { source: 'unavailable', handStage: 'none', fingersOpen: 0, handPresent: false };
      }

      if (!handLandmarkerRef.current && !handLoadAttemptedRef.current) {
        handLoadAttemptedRef.current = true;
        handLandmarkerRef.current = await getSharedHandLandmarker();
      }
      const landmarker = handLandmarkerRef.current;
      if (!landmarker) {
        return { source: 'unavailable', handStage: 'none', fingersOpen: 0, handPresent: false };
      }

      try {
        const nowTs = Math.max(lastHandVideoTsRef.current + 1, Math.round(performance.now()));
        lastHandVideoTsRef.current = nowTs;
        const result = landmarker.detectForVideo(video, nowTs);
        const hands = result.landmarks;
        if (!hands || hands.length === 0) {
          return { source: 'local', handStage: 'none', fingersOpen: 0, handPresent: false };
        }

        const { isUprightSignal, fingersOpen } = countExtendedFingers(hands[0]);
        if (!isUprightSignal) {
          return {
            source: 'local',
            handStage: previousHandRaised ? 'closed_after_drop' : 'none',
            fingersOpen: 0,
            handPresent: false,
          };
        }

        if (previousHandRaised) {
          return {
            source: 'local',
            handStage: fingersOpen === 0 ? 'closed_after_drop' : 'raised_open',
            fingersOpen,
            handPresent: true,
          };
        }

        return {
          source: 'local',
          handStage: fingersOpen >= 3 ? 'raised_open' : 'none',
          fingersOpen,
          handPresent: true,
        };
      } catch {
        return { source: 'unavailable', handStage: 'none', fingersOpen: 0, handPresent: false };
      }
    },
    []
  );

  return {
    stream,
    cameraActive,
    cameraError,
    calibrationMessage,
    isResponding,
    messageText,
    setMessageText,
    appendExternalTranscript,
    micLevel,
    getMicLevel,
    hearSelf,
    setHearSelf,
    trackingLive,
    detectorReady,
    faceBox,
    speechLang,
    setSpeechLang,
    startStream,
    stopStream,
    restartStream,
    startTeacherResponse,
    stopTeacherResponse,
    sendTypedMessage,
    calibrateFar,
    calibrateNear,
    captureWebcamJpeg,
    detectHandSignal,
  };
}
