import { CLASSROOM_STUDENTS } from '../data/scenarios';
import { StudentAction } from '../types/simulation';

interface RowChannel {
  row: 1 | 2 | 3;
  z: number;
  gainNode: GainNode;
  filterNode: BiquadFilterNode;
  pannerNode: StereoPannerNode;
}

export interface RowAudioMetrics {
  row1Db: number;
  row2Db: number;
  row3Db: number;
}

/**
 * Wraps raw 16-bit mono PCM (24kHz) into a standard RIFF/WAV buffer if the bytes
 * do not already contain a WAV header.
 */
function ensureWavBuffer(bytes: Uint8Array): ArrayBuffer {
  const isRiff =
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46; // F
  if (isRiff) {
    const out = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(out).set(bytes);
    return out;
  }

  const sampleRate = 24000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const dataSize = bytes.byteLength;
  const wav = new ArrayBuffer(44 + dataSize);
  const view = new DataView(wav);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * (bitsPerSample / 8), true);
  view.setUint16(32, numChannels * (bitsPerSample / 8), true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  new Uint8Array(wav, 44).set(bytes);
  return wav;
}

/**
 * Clean spatial classroom audio engine for Grade 5 boys.
 * - ZERO synthetic background noise / breathing / hissing loops.
 * - Only triggers soft pencil-tapping when a student's active action is explicitly 'tapping'.
 * - Spatializes real Hebrew student voices (Gemini TTS WAV or Web Speech API fallback)
 *   with live distance-based volume & frequency absorption per row.
 */
export class SpatialAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private rowChannels = new Map<1 | 2 | 3, RowChannel>();
  private tapTimer: number | null = null;
  private activeVoiceSources = new Set<AudioBufferSourceNode>();
  private childBufferCache = new Map<string, { buffer: AudioBuffer; playbackRate: number }>();
  private isSpeaking = false;
  private muted = false;
  private ambientActive = false;
  private activeActions: Record<string, StudentAction> = {};
  private teacherZ = -4.55;
  private currentMetrics: RowAudioMetrics = { row1Db: 0.75, row2Db: 0.35, row3Db: 0.14 };

  public async init(): Promise<void> {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.getVoices();
      } catch {}
    }

    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.muted ? 0 : 0.85;
    masterGain.connect(ctx.destination);
    this.masterGain = masterGain;

    const rows: Array<{ row: 1 | 2 | 3; z: number }> = [
      { row: 1, z: -2.2 },
      { row: 2, z: 0.0 },
      { row: 3, z: 2.2 },
    ];

    for (const r of rows) {
      const filterNode = ctx.createBiquadFilter();
      filterNode.type = 'lowpass';
      filterNode.frequency.value = 3400;

      const pannerNode = ctx.createStereoPanner();
      pannerNode.pan.value = 0;

      const gainNode = ctx.createGain();
      gainNode.gain.value = 0.28;

      filterNode.connect(pannerNode);
      pannerNode.connect(gainNode);
      gainNode.connect(masterGain);

      this.rowChannels.set(r.row, {
        row: r.row,
        z: r.z,
        gainNode,
        filterNode,
        pannerNode,
      });
    }

    this.updateTeacherPosition(this.teacherZ);
    this.startTapLoop();
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (muted) {
      this.stopAllVoices();
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.85, this.ctx.currentTime, 0.05);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public isVoicePlaying(): boolean {
    return this.isSpeaking || this.activeVoiceSources.size > 0;
  }

  public setAmbientActive(active: boolean) {
    this.ambientActive = active;
    if (!active) {
      this.stopAllVoices();
    }
  }

  public setStudentActions(actions: Record<string, StudentAction>) {
    this.activeActions = { ...actions };
  }

  public stopAllVoices() {
    for (const src of this.activeVoiceSources) {
      try {
        src.stop();
      } catch {}
    }
    this.activeVoiceSources.clear();
    this.isSpeaking = false;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
  }

  public updateTeacherPosition(cameraZ: number) {
    this.teacherZ = cameraZ;

    const computeRowGain = (rowZ: number) => {
      const dist = Math.abs(cameraZ - rowZ);
      return Math.min(1.0, Math.max(0.14, 1.0 / (1 + dist * 0.42)));
    };

    const g1 = computeRowGain(-2.2);
    const g2 = computeRowGain(0.0);
    const g3 = computeRowGain(2.2);

    this.currentMetrics = { row1Db: g1, row2Db: g2, row3Db: g3 };

    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    for (const ch of this.rowChannels.values()) {
      const dist = Math.abs(cameraZ - ch.z);
      const gain = computeRowGain(ch.z);
      const cutoffHz = Math.max(1000, Math.min(8400, 8000 / (1 + dist * 0.48)));
      ch.gainNode.gain.setTargetAtTime(gain, now, 0.06);
      ch.filterNode.frequency.setTargetAtTime(cutoffHz, now, 0.08);
    }
  }

  public getRowMetrics(): RowAudioMetrics {
    return this.currentMetrics;
  }

  private getRowVolume(row: 1 | 2 | 3): number {
    if (row === 1) return this.currentMetrics.row1Db;
    if (row === 2) return this.currentMetrics.row2Db;
    return this.currentMetrics.row3Db;
  }

  /**
   * Only fires subtle pencil taps when a student literally has action === 'tapping'.
   * Zero background noise, zero breathing/hissing loops.
   */
  private startTapLoop() {
    if (this.tapTimer !== null) return;
    this.tapTimer = window.setInterval(() => {
      if (
        !this.ctx ||
        this.muted ||
        !this.ambientActive ||
        this.ctx.state !== 'running'
      ) {
        return;
      }
      for (const student of CLASSROOM_STUDENTS) {
        if (this.activeActions[student.id] === 'tapping' && Math.random() < 0.68) {
          const ch = this.rowChannels.get(student.row);
          if (!ch) continue;
          const pan = Math.max(-0.85, Math.min(0.85, student.x / 3.2));
          this.triggerPencilTap(ch, pan);
        }
      }
    }, 390);
  }

  private triggerPencilTap(ch: RowChannel, pan: number) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const tapGain = this.ctx.createGain();
    const panner = this.ctx.createStereoPanner();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(500 + Math.random() * 110, now);
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.042);

    tapGain.gain.setValueAtTime(0.001, now);
    tapGain.gain.linearRampToValueAtTime(0.13, now + 0.005);
    tapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

    panner.pan.value = pan;
    osc.connect(tapGain);
    tapGain.connect(panner);
    panner.connect(ch.filterNode);

    osc.start(now);
    osc.stop(now + 0.06);
  }

  private estimateMedianPitchHz(src: Float32Array, sr: number): number {
    const winLen = Math.floor(sr * 0.036);
    const minLag = Math.floor(sr / 360);
    const maxLag = Math.ceil(sr / 85);
    if (src.length < winLen + maxLag + 10) return 185;
    const step = Math.max(1, Math.floor((src.length - winLen - maxLag) / 14));
    const pitches: number[] = [];

    for (let start = 0; start + winLen + maxLag < src.length; start += step) {
      let energy = 0;
      for (let i = 0; i < winLen; i += 2) {
        const v = src[start + i];
        energy += v * v;
      }
      if (Math.sqrt(energy / (winLen / 2)) < 0.015) continue;

      let bestLag = -1;
      let bestCorr = 0;
      for (let lag = minLag; lag <= maxLag; lag++) {
        let num = 0;
        let d1 = 0;
        let d2 = 0;
        for (let i = 0; i < winLen; i += 3) {
          const a = src[start + i];
          const b = src[start + i + lag];
          num += a * b;
          d1 += a * a;
          d2 += b * b;
        }
        const denom = Math.sqrt(d1 * d2);
        const c = denom > 1e-8 ? num / denom : 0;
        if (c > bestCorr) {
          bestCorr = c;
          bestLag = lag;
        }
      }
      if (bestCorr >= 0.5 && bestLag > 0) {
        pitches.push(sr / bestLag);
      }
    }

    if (pitches.length === 0) return 185;
    pitches.sort((a, b) => a - b);
    return pitches[Math.floor(pitches.length / 2)];
  }

  private wsolaTimeStretch(src: Float32Array, sr: number, stretchFactor: number): Float32Array {
    const W = Math.max(64, Math.round(sr * 0.032));
    const Hs = Math.max(32, Math.round(W / 2));
    const Ha = Hs / Math.max(0.5, stretchFactor);
    const delta = Math.round(sr * 0.008);
    const cmpLen = Hs;

    if (src.length <= W + delta + 4) return src;

    const win = new Float32Array(W);
    for (let i = 0; i < W; i++) {
      win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (W - 1)));
    }

    const outLen = Math.ceil(src.length * stretchFactor) + W;
    const out = new Float32Array(outLen);
    const wsum = new Float32Array(outLen);

    for (let i = 0; i < W && i < src.length; i++) {
      out[i] += src[i] * win[i];
      wsum[i] += win[i];
    }

    let inPos = Ha;
    let outPos = Hs;
    let prevRef = Hs;

    while (outPos + W < outLen && inPos + W + delta < src.length) {
      const target = Math.round(inPos);
      const minC = Math.max(0, target - delta);
      const maxC = Math.min(src.length - W - 1, target + delta);
      let bestC = target;
      let bestDot = -1;

      if (prevRef + cmpLen < src.length) {
        for (let c = minC; c <= maxC; c += 3) {
          let dot = 0;
          let n1 = 0;
          let n2 = 0;
          for (let k = 0; k < cmpLen; k += 3) {
            const a = src[prevRef + k];
            const b = src[c + k];
            dot += a * b;
            n1 += a * a;
            n2 += b * b;
          }
          const score = dot / (Math.sqrt(n1 * n2) + 1e-8);
          if (score > bestDot) {
            bestDot = score;
            bestC = c;
          }
        }
      }

      for (let i = 0; i < W; i++) {
        out[outPos + i] += src[bestC + i] * win[i];
        wsum[outPos + i] += win[i];
      }

      prevRef = bestC + Hs;
      outPos += Hs;
      inPos += Ha;
    }

    const finalLen = Math.min(outLen, outPos + Hs);
    const res = new Float32Array(finalLen);
    for (let i = 0; i < finalLen; i++) {
      res[i] = wsum[i] > 1e-4 ? out[i] / wsum[i] : 0;
    }
    return res;
  }

  private transformBufferToChildVoice(
    ctx: AudioContext,
    inputBuffer: AudioBuffer,
    cacheId: string,
    targetBoyHz: number
  ): { buffer: AudioBuffer; playbackRate: number } {
    const existing = this.childBufferCache.get(cacheId);
    if (existing) return existing;

    const sr = inputBuffer.sampleRate;
    const mono = inputBuffer.getChannelData(0);
    if (mono.length < sr * 0.18) {
      const fallback = { buffer: inputBuffer, playbackRate: 1.42 };
      this.childBufferCache.set(cacheId, fallback);
      return fallback;
    }

    const detectedF0 = this.estimateMedianPitchHz(mono, sr);
    const playbackRate =
      detectedF0 < 165
        ? Math.max(1.42, Math.min(1.75, targetBoyHz / detectedF0))
        : Math.max(0.88, Math.min(1.18, targetBoyHz / detectedF0));
    const stretchFactor = playbackRate / 1.03;
    const stretched = this.wsolaTimeStretch(mono, sr, stretchFactor);

    const outBuffer = ctx.createBuffer(1, stretched.length, sr);
    outBuffer.getChannelData(0).set(stretched);

    const entry = { buffer: outBuffer, playbackRate };
    if (this.childBufferCache.size > 48) {
      const first = this.childBufferCache.keys().next().value;
      if (first) this.childBufferCache.delete(first);
    }
    this.childBufferCache.set(cacheId, entry);
    return entry;
  }

  /**
   * Plays a WAV/PCM base64 audio clip (e.g., from Gemini TTS) through the spatialized
   * classroom row filter + stereo panner, scaling vocal pitch & formants into an authentic
   * 10-year-old Grade 5 boy's voice at natural speaking speed.
   */
  public async playSpatialWav(
    base64Audio: string,
    row: 1 | 2 | 3,
    studentX = 0,
    childLift = 1.0,
    volumeScale = 1.0
  ): Promise<boolean> {
    await this.init();
    if (!this.ctx || this.muted) return false;

    const ch = this.rowChannels.get(row);
    if (!ch) return false;

    try {
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume().catch(() => {});
      }

      // Target 10-year-old Grade 5 boy fundamental ~224-238 Hz (natural boy formants, never toddler or adult)
      const targetBoyHz = Math.max(224, Math.min(238, 230 + (childLift - 1.25) * 100));
      const cacheId = `${base64Audio.slice(0, 32)}:${base64Audio.length}:${Math.round(targetBoyHz)}`;

      let prepared = this.childBufferCache.get(cacheId);
      if (!prepared) {
        const binary = atob(base64Audio);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        const wavBuf = ensureWavBuffer(bytes);
        const decoded = await this.ctx.decodeAudioData(wavBuf);
        prepared = this.transformBufferToChildVoice(this.ctx, decoded, cacheId, targetBoyHz);
      }

      const source = this.ctx.createBufferSource();
      source.buffer = prepared.buffer;
      source.playbackRate.value = prepared.playbackRate;

      // Keep natural Grade 5 boy chest warmth without shrill toddler resonance
      const childHighpass = this.ctx.createBiquadFilter();
      childHighpass.type = 'highpass';
      childHighpass.frequency.value = 120;

      const childPresence = this.ctx.createBiquadFilter();
      childPresence.type = 'peaking';
      childPresence.frequency.value = 2400;
      childPresence.Q.value = 1.0;
      childPresence.gain.value = 1.2;

      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.85, Math.min(0.85, studentX / 3.0));

      const voiceBoost = this.ctx.createGain();
      voiceBoost.gain.value = 1.38 * Math.max(0.15, Math.min(1.2, volumeScale));

      source.connect(childHighpass);
      childHighpass.connect(childPresence);
      childPresence.connect(voiceBoost);
      voiceBoost.connect(panner);
      panner.connect(ch.filterNode);

      this.activeVoiceSources.add(source);
      this.isSpeaking = true;
      const expectedMs = Math.ceil((prepared.buffer.duration / Math.max(0.5, prepared.playbackRate)) * 1000) + 700;
      await new Promise<void>((resolve) => {
        let settled = false;
        let safetyTimer = 0;
        const finishPlayback = () => {
          if (settled) return;
          settled = true;
          clearTimeout(safetyTimer);
          this.activeVoiceSources.delete(source);
          if (this.activeVoiceSources.size === 0) {
            this.isSpeaking = false;
          }
          resolve();
        };
        safetyTimer = window.setTimeout(finishPlayback, expectedMs);
        source.onended = finishPlayback;
        source.start();
      });
      return true;
    } catch (err) {
      console.warn('Spatial WAV playback failed, will fallback:', err);
      this.isSpeaking = false;
      return false;
    }
  }

  /**
   * Reliable Israeli Hebrew Web Speech API fallback with proximity-scaled volume,
   * sanitized Hebrew (never reads 'ששש' as 66), and authentic Grade 5 boy pitch.
   */
  public async speakHebrewFallback(
    text: string,
    opts: { row?: 1 | 2 | 3; role: 'student' | 'coach'; pitchOffset?: number; volumeScale?: number }
  ): Promise<void> {
    if (this.muted || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }

    const synth = window.speechSynthesis;
    const trimmed = text
      .replace(/\*[^*]*\*/g, '')
      .replace(/ש{3,}/g, 'שֶׁקֶט')
      .replace(/פס+ט+/g, 'תִּשְׁמַע')
      .replace(/[—–]/g, ', ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!trimmed) return;

    // Wait briefly if browser voices haven't finished loading yet
    let voices = synth.getVoices();
    if (voices.length === 0) {
      voices = await new Promise<SpeechSynthesisVoice[]>((resolve) => {
        const timer = window.setTimeout(() => resolve(synth.getVoices()), 450);
        const onChanged = () => {
          clearTimeout(timer);
          synth.removeEventListener?.('voiceschanged', onChanged);
          resolve(synth.getVoices());
        };
        synth.addEventListener?.('voiceschanged', onChanged);
      });
    }

    const hebrewVoices = voices.filter((v) => {
      const lang = v.lang.toLowerCase();
      return (
        lang.startsWith('he') ||
        lang.includes('iw') ||
        /hebrew|עברית|carmit|hila|asaf|avri/i.test(v.name)
      );
    });

    let selectedVoice: SpeechSynthesisVoice | null = null;
    if (hebrewVoices.length > 0) {
      if (opts.role === 'student') {
        // Prefer local OS Hebrew voices (e.g., Hila / Carmit) that genuinely obey pitch shift to a 10yo boy,
        // rather than remote Google voices that ignore pitch and sound like adults
        selectedVoice =
          hebrewVoices.find((v) => v.localService && /hila|carmit/i.test(v.name)) ||
          hebrewVoices.find((v) => v.localService && !/asaf|avri|male/i.test(v.name)) ||
          hebrewVoices.find((v) => /hila|carmit/i.test(v.name)) ||
          hebrewVoices.find((v) => v.localService) ||
          hebrewVoices[0];
      } else {
        selectedVoice =
          hebrewVoices.find((v) => /asaf|avri|google/i.test(v.name)) ||
          hebrewVoices[0];
      }
    }

    const utterance = new SpeechSynthesisUtterance(trimmed);
    utterance.lang = 'he-IL';
    if (selectedVoice) {
      utterance.voice = selectedVoice;
    }

    if (opts.role === 'student') {
      const rowGain = opts.row ? this.getRowVolume(opts.row) : 0.7;
      const scale = Math.max(0.2, Math.min(1.0, opts.volumeScale ?? 1.0));
      utterance.volume = Math.max(0.14, Math.min(1.0, (0.28 + rowGain * 0.85) * scale));
      const isDeepVoice = selectedVoice ? /asaf|avri/i.test(selectedVoice.name) : false;
      if (isDeepVoice) {
        utterance.pitch = Math.max(1.55, Math.min(1.88, 1.72 + (opts.pitchOffset ?? 0)));
      } else {
        utterance.pitch = Math.max(1.02, Math.min(1.26, 1.12 + (opts.pitchOffset ?? 0) * 0.6));
      }
      utterance.rate = 1.04 + Math.abs(opts.pitchOffset ?? 0) * 0.15;
    } else {
      utterance.volume = 0.95;
      utterance.pitch = 0.94;
      utterance.rate = 0.98;
    }

    this.isSpeaking = true;
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        this.isSpeaking = false;
        resolve();
      };
      utterance.onend = done;
      utterance.onerror = done;
      window.setTimeout(done, Math.min(12000, Math.max(3500, trimmed.length * 140)));
      try {
        synth.speak(utterance);
      } catch {
        done();
      }
    });
  }

  public dispose() {
    this.stopAllVoices();
    if (this.tapTimer !== null) {
      clearInterval(this.tapTimer);
      this.tapTimer = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
