/**
 * FloatGPT Voice Transcription Service
 * 
 * Enterprise-Grade Hybrid Engine:
 * 1. Web Speech API for real-time live preview (where supported).
 * 2. MediaRecorder + Groq Whisper Large-v3 / OpenAI Whisper fallback (100% reliability in Electron & all browsers).
 * 3. Multi-key pool rotation for Whisper API.
 * 4. Automatic alias resolution for OS commands & app names.
 */

import { resolveAlias } from '../agent/aliasResolver';
import { chooseHeardSpeech, isUnwantedWhisperLanguage, isUrduOrArabicScript } from './heardSpeech';

export interface VoiceServiceOptions {
  apiKey?: string;
  fallbackKeys?: string[];
  provider?: 'groq' | 'openai' | 'auto';
  onInterimResult?: (text: string) => void;
  onFinalResult?: (text: string) => void;
  onError?: (error: string) => void;
  onStateChange?: (isRecording: boolean) => void;
}

export class VoiceService {
  private isRecording = false;
  private sessionId = 0;
  private mediaRecorder: MediaRecorder | null = null;
  private audioChunks: Blob[] = [];
  private speechRecognition: any = null;
  private stream: MediaStream | null = null;
  private interimText = '';
  private finalTranscript = '';
  private options: VoiceServiceOptions;

  constructor(options: VoiceServiceOptions = {}) {
    this.options = options;
  }

  public updateOptions(options: Partial<VoiceServiceOptions>) {
    this.options = { ...this.options, ...options };
  }

  public getIsRecording(): boolean {
    return this.isRecording;
  }

  /**
   * Get all candidate API keys for Whisper transcription
   */
  private getCandidateKeys(): { key: string; provider: 'groq' | 'openai' }[] {
    const list: { key: string; provider: 'groq' | 'openai' }[] = [];
    const seen = new Set<string>();

    const add = (k?: string, p?: 'groq' | 'openai' | 'auto') => {
      if (!k || typeof k !== 'string') return;
      const trimmed = k.trim();
      if (!trimmed || seen.has(trimmed)) return;
      seen.add(trimmed);
      let provider: 'groq' | 'openai';
      if (trimmed.startsWith('gsk_')) {
        provider = 'groq';
      } else if (trimmed.startsWith('sk-')) {
        provider = 'openai';
      } else if (p === 'openai' || p === 'groq') {
        provider = p;
      } else {
        provider = 'groq';
      }
      list.push({ key: trimmed, provider });
    };

    // 1. User supplied keys
    add(this.options.apiKey, this.options.provider);
    if (this.options.fallbackKeys) {
      this.options.fallbackKeys.forEach(k => add(k));
    }

    // 2. Vite environment bundled keys
    try {
      if (typeof import.meta !== 'undefined' && import.meta.env) {
        add(import.meta.env.VITE_GROQ_API_KEY, 'groq');
        add(import.meta.env.VITE_GROQ_API_KEY_2, 'groq');
        add(import.meta.env.VITE_GROQ_API_KEY_3, 'groq');
        add(import.meta.env.VITE_GROQ_API_KEY_4, 'groq');
        add(import.meta.env.VITE_GROQ_API_KEY_5, 'groq');
        add(import.meta.env.VITE_GROQ_API_KEY_6, 'groq');
        add(import.meta.env.VITE_GROQ_API_KEY_7, 'groq');
        add(import.meta.env.VITE_GROQ_API_KEY_8, 'groq');
        add(import.meta.env.VITE_GROQ_API_KEY_9, 'groq');
        add(import.meta.env.VITE_GROQ_API_KEY_10, 'groq');
        add(import.meta.env.VITE_OPENAI_API_KEY, 'openai');
      }
    } catch (e) {}

    return list;
  }

  /**
   * Start listening to microphone input
   */
  public async start(): Promise<void> {
    if (this.isRecording) return;

    const mySession = ++this.sessionId;
    this.audioChunks = [];
    this.interimText = '';
    this.finalTranscript = '';
    this.isRecording = true;
    if (this.options.onStateChange) this.options.onStateChange(true);
    let speechRecognitionActive = false;

    // 1. Initialize Web Speech API for real-time live preview (if supported by environment)
    const SpeechRecognition = typeof window !== 'undefined' 
      ? ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)
      : null;

    if (SpeechRecognition) {
      try {
        const rec = new SpeechRecognition();
        this.speechRecognition = rec;
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = 'en-IN';

        rec.onresult = (event: any) => {
          if (this.sessionId !== mySession || !this.isRecording) return;
          let finals = '';
          let interim = '';
          for (let i = 0; i < event.results.length; i++) {
            const transcript = event.results[i][0].transcript;
            if (event.results[i].isFinal) {
              finals += transcript + ' ';
            } else {
              interim += transcript;
            }
          }
          this.finalTranscript = finals;
          const fullCurrent = (finals + interim).trim();
          this.interimText = fullCurrent;
          if (this.options.onInterimResult && fullCurrent) {
            this.options.onInterimResult(resolveAlias(fullCurrent));
          }
        };

        rec.onerror = (event: any) => {
          console.warn('[VoiceService] WebSpeech notice (will transcribe with Whisper):', event.error);
        };

        rec.onend = () => {
          if (this.sessionId === mySession && this.isRecording && this.speechRecognition === rec) {
            try { rec.start(); } catch (e) {}
          }
        };

        rec.start();
        speechRecognitionActive = true;
      } catch (err) {
        console.warn('[VoiceService] WebSpeech API unavailable, continuing with MediaRecorder:', err);
      }
    }

    // 2. Initialize MediaRecorder for high-fidelity audio capture (Whisper backend)
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        const acquiredStream = await navigator.mediaDevices.getUserMedia({ 
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          } 
        });

        // If the user released or cancelled before getUserMedia finished, release mic immediately!
        if (this.sessionId !== mySession || !this.isRecording) {
          acquiredStream.getTracks().forEach((track) => track.stop());
          return;
        }
        this.stream = acquiredStream;

        let mimeType = '';
        if (typeof MediaRecorder !== 'undefined') {
          const supportedTypes = [
            'audio/webm;codecs=opus',
            'audio/webm',
            'audio/mp4;codecs=mp4a.40.2',
            'audio/mp4',
            'audio/aac',
            'audio/ogg;codecs=opus',
            'audio/wav'
          ];
          for (const type of supportedTypes) {
            if (MediaRecorder.isTypeSupported(type)) {
              mimeType = type;
              break;
            }
          }
        }

        const recorder = mimeType 
          ? new MediaRecorder(this.stream, { mimeType }) 
          : new MediaRecorder(this.stream);
        this.mediaRecorder = recorder;

        recorder.ondataavailable = (event: BlobEvent) => {
          if (this.sessionId === mySession && event.data && event.data.size > 0) {
            this.audioChunks.push(event.data);
          }
        };

        // One recording, not slices. Slices drop the last word when the button is released.
        recorder.start();
      }
    } catch (mediaErr: any) {
      if (this.sessionId !== mySession) return;
      console.error('[VoiceService] Microphone access error:', mediaErr);
      if (!speechRecognitionActive) {
        this.isRecording = false;
        if (this.options.onStateChange) this.options.onStateChange(false);
        if (this.options.onError) {
          this.options.onError(`Microphone error: ${mediaErr.message || 'Permission denied'}`);
        }
        return;
      }
    }
  }

  /**
   * Immediately abort active capture without transcribing or emitting old text.
   */
  public cancel(): void {
    this.sessionId += 1;
    this.isRecording = false;
    if (this.options.onStateChange) this.options.onStateChange(false);
    const recognition = this.speechRecognition;
    this.speechRecognition = null;
    if (recognition) {
      try {
        recognition.onend = null;
        recognition.onresult = null;
        recognition.abort ? recognition.abort() : recognition.stop();
      } catch {}
    }
    const recorder = this.mediaRecorder;
    this.mediaRecorder = null;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.onstop = null;
        recorder.ondataavailable = null;
        recorder.stop();
      } catch {}
    }
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    this.finalTranscript = '';
    this.interimText = '';
    this.audioChunks = [];
  }

  /**
   * Stop recording and return transcribed text
   */
  public async stop(): Promise<string> {
    const mySession = this.sessionId;
    if (!this.isRecording) return '';

    // The last word is still in the air when the button comes up. Keep the mic
    // open briefly so that word is recorded, then stop.
    await new Promise((resolve) => setTimeout(resolve, 380));
    if (this.sessionId !== mySession) return '';

    this.isRecording = false;
    if (this.options.onStateChange) this.options.onStateChange(false);

    // 1. Stop Web Speech, then let the final result land.
    const recognition = this.speechRecognition;
    this.speechRecognition = null;
    if (recognition) {
      try {
        recognition.onend = null;
        recognition.stop();
      } catch (e) {}
      await new Promise((resolve) => setTimeout(resolve, 180));
    }
    if (this.sessionId !== mySession) return '';

    // 2. Stop MediaRecorder and grab audio blob
    let audioBlob: Blob | null = null;
    const recorder = this.mediaRecorder;
    this.mediaRecorder = null;
    if (recorder && recorder.state !== 'inactive') {
      await Promise.race([
        new Promise<void>((resolve) => {
          recorder.onstop = () => {
            const type = recorder.mimeType || 'audio/webm';
            audioBlob = new Blob(this.audioChunks, { type });
            resolve();
          };
          try {
            recorder.stop();
          } catch (e) {
            resolve();
          }
        }),
        new Promise<void>((resolve) => setTimeout(resolve, 2000))
      ]);
    }

    // Fallback: If onstop didn't set audioBlob but audio chunks exist
    if (!audioBlob && this.audioChunks.length > 0) {
      const type = recorder?.mimeType || 'audio/webm';
      audioBlob = new Blob(this.audioChunks, { type });
    }

    // 3. Release microphone hardware tracks
    if (this.stream) {
      this.stream.getTracks().forEach(track => track.stop());
      this.stream = null;
    }

    if (this.sessionId !== mySession) return '';

    const browserHeard = this.finalTranscript.trim() || this.interimText.trim();
    const chunks = this.audioChunks;
    this.finalTranscript = '';
    this.interimText = '';
    this.audioChunks = [];

    let whisperHeard = '';
    if (audioBlob && (audioBlob as Blob).size > 1000 && chunks.length > 0) {
      try {
        whisperHeard = (await this.transcribeWithWhisper(audioBlob)).trim();
      } catch (err: any) {
        console.error('[VoiceService] Whisper transcription error:', err);
      }
    }

    const chosen = chooseHeardSpeech(browserHeard, whisperHeard);
    let finalResult = chosen ? resolveAlias(chosen) : '';

    if (this.options.onFinalResult && finalResult) {
      this.options.onFinalResult(finalResult);
    }

    return finalResult;
  }

  /**
   * Transcribes audio using Groq Whisper Large-v3 or OpenAI Whisper
   */
  private async transcribeWithWhisper(blob: Blob): Promise<string> {
    return transcribeBlobWithWhisper(blob, {
      apiKey: this.options.apiKey,
      fallbackKeys: this.options.fallbackKeys,
      provider: this.options.provider
    });
  }
}

async function callWhisperApi(options: {
  blob: Blob;
  extension: string;
  key: string;
  provider: 'groq' | 'openai';
  mode: 'transcriptions' | 'translations';
  language?: string;
  responseFormat: 'verbose_json' | 'json';
  fetchImpl: typeof fetch;
}): Promise<{ ok: boolean; status: number; text: string; language?: string }> {
  const { blob, extension, key, provider, mode, language, responseFormat, fetchImpl } = options;
  const formData = new FormData();
  formData.append('file', blob, `recording.${extension}`);
  formData.append('model', provider === 'groq' ? 'whisper-large-v3' : 'whisper-1');
  formData.append('temperature', '0');
  formData.append('response_format', responseFormat);
  formData.append('prompt', 'FloatGPT.');
  if (language && mode === 'transcriptions') {
    formData.append('language', language);
  }

  const base = provider === 'groq'
    ? 'https://api.groq.com/openai/v1/audio'
    : 'https://api.openai.com/v1/audio';

  const response = await fetchImpl(`${base}/${mode}`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${key}`
    },
    body: formData
  });

  if (!response.ok) {
    return { ok: false, status: response.status, text: '' };
  }
  const data = await response.json();
  return {
    ok: true,
    status: response.status,
    text: typeof data?.text === 'string' ? data.text.trim() : '',
    language: typeof data?.language === 'string' ? data.language.trim() : undefined,
  };
}

/**
 * Exported standalone helper for transcribing an audio blob using Groq Whisper Large-v3 or OpenAI Whisper.
 * Available to VoiceService, AmbientWakeEngine, and other voice subagents.
 */
export async function transcribeBlobWithWhisper(
  blob: Blob,
  customKeys?: {
    apiKey?: string;
    fallbackKeys?: string[];
    provider?: 'groq' | 'openai' | 'auto';
    fetchImpl?: typeof fetch;
  }
): Promise<string> {
  const fetchImpl = customKeys?.fetchImpl || fetch;
  const candidateKeys: { key: string; provider: 'groq' | 'openai' }[] = [];
  const seen = new Set<string>();

  const add = (k?: string, p?: 'groq' | 'openai' | 'auto') => {
    if (!k || typeof k !== 'string') return;
    const trimmed = k.trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    let provider: 'groq' | 'openai';
    if (trimmed.startsWith('gsk_')) {
      provider = 'groq';
    } else if (trimmed.startsWith('sk-')) {
      provider = 'openai';
    } else if (p === 'openai' || p === 'groq') {
      provider = p;
    } else {
      provider = 'groq';
    }
    candidateKeys.push({ key: trimmed, provider });
  };

  if (customKeys) {
    add(customKeys.apiKey, customKeys.provider);
    if (customKeys.fallbackKeys) {
      customKeys.fallbackKeys.forEach(k => add(k));
    }
  }

  // Vite environment bundled keys
  try {
    if (typeof import.meta !== 'undefined' && (import.meta as any).env) {
      const env = (import.meta as any).env;
      add(env.VITE_GROQ_API_KEY, 'groq');
      add(env.VITE_GROQ_API_KEY_2, 'groq');
      add(env.VITE_GROQ_API_KEY_3, 'groq');
      add(env.VITE_GROQ_API_KEY_4, 'groq');
      add(env.VITE_GROQ_API_KEY_5, 'groq');
      add(env.VITE_GROQ_API_KEY_6, 'groq');
      add(env.VITE_GROQ_API_KEY_7, 'groq');
      add(env.VITE_GROQ_API_KEY_8, 'groq');
      add(env.VITE_GROQ_API_KEY_9, 'groq');
      add(env.VITE_GROQ_API_KEY_10, 'groq');
      add(env.VITE_OPENAI_API_KEY, 'openai');
    }
  } catch (e) {}

  if (candidateKeys.length === 0) {
    console.warn('[VoiceService] No API keys available for Whisper transcription');
    return '';
  }

  let extension = 'webm';
  if (blob.type.includes('mp4') || blob.type.includes('aac') || blob.type.includes('m4a')) {
    extension = 'mp4';
  } else if (blob.type.includes('wav')) {
    extension = 'wav';
  } else if (blob.type.includes('ogg')) {
    extension = 'ogg';
  }

  for (const { key, provider } of candidateKeys) {
    try {
      let primary = await callWhisperApi({
        blob,
        extension,
        key,
        provider,
        mode: 'transcriptions',
        responseFormat: 'verbose_json',
        fetchImpl
      });
      if (!primary.ok && primary.status === 400) {
        primary = await callWhisperApi({
          blob,
          extension,
          key,
          provider,
          mode: 'transcriptions',
          responseFormat: 'json',
          fetchImpl
        });
      }
      if (!primary.ok) continue;
      if (!primary.text) return '';

      // Spoken Hindi/Hinglish is often misclassified by Whisper as Urdu (ur) in Perso-Arabic script.
      // Re-run the same audio through English translation first, then Devanagari Hindi fallback.
      if (isUrduOrArabicScript(primary.text) || isUnwantedWhisperLanguage(primary.language)) {
        const translated = await callWhisperApi({
          blob,
          extension,
          key,
          provider,
          mode: 'translations',
          responseFormat: 'json',
          fetchImpl
        });
        if (translated.ok && translated.text && !isUrduOrArabicScript(translated.text)) {
          return translated.text;
        }

        const hindi = await callWhisperApi({
          blob,
          extension,
          key,
          provider,
          mode: 'transcriptions',
          language: 'hi',
          responseFormat: 'json',
          fetchImpl
        });
        if (hindi.ok && hindi.text && !isUrduOrArabicScript(hindi.text)) {
          return hindi.text;
        }
        return '';
      }

      return primary.text;
    } catch (err) {
      console.warn(`[VoiceService] Failed to transcribe with key:`, err);
    }
  }

  return '';
}
