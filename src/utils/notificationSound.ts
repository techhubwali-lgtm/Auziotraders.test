/**
 * Lightweight Web Audio API notification chime (zero external audio files).
 * Plays a crisp, pleasant two-tone chime: 880Hz (A5) -> 1174.66Hz (D6), ~250ms soft sine/triangle wave.
 */

const SOUND_STORAGE_KEY = 'auzio_notif_sound_enabled';

let sharedAudioContext: AudioContext | null = null;
let unlockListenersInstalled = false;
let lastChimeAtMs = 0;

function getAudioContextConstructor(): (typeof AudioContext) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext || w.webkitAudioContext || null;
}

function getOrCreateAudioContext(): AudioContext | null {
  const Ctor = getAudioContextConstructor();
  if (!Ctor) return null;
  if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
    try {
      sharedAudioContext = new Ctor();
    } catch {
      return null;
    }
  }
  return sharedAudioContext;
}

export function getNotificationSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(SOUND_STORAGE_KEY);
    if (raw === null) return true;
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function setNotificationSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SOUND_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

export async function unlockNotificationAudio(): Promise<boolean> {
  const ctx = getOrCreateAudioContext();
  if (!ctx) return false;
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      return false;
    }
  }
  return ctx.state === 'running';
}

export function installAudioUnlockListeners(): void {
  if (typeof window === 'undefined' || unlockListenersInstalled) return;
  unlockListenersInstalled = true;

  const handleFirstGesture = () => {
    void unlockNotificationAudio().then((unlocked) => {
      if (unlocked) {
        window.removeEventListener('pointerdown', handleFirstGesture);
        window.removeEventListener('keydown', handleFirstGesture);
        window.removeEventListener('touchstart', handleFirstGesture);
      }
    });
  };

  window.addEventListener('pointerdown', handleFirstGesture, { passive: true });
  window.addEventListener('keydown', handleFirstGesture, { passive: true });
  window.addEventListener('touchstart', handleFirstGesture, { passive: true });
}

/**
 * Plays a clean, pleasant two-tone notification chime (880Hz -> 1174.66Hz, 250ms soft sine/triangle blend).
 * Pass `{ force: true }` for explicit user tests (ignores mute setting and throttle).
 */
export function playNotificationSound(options?: { force?: boolean }): boolean {
  const force = Boolean(options?.force);
  if (!force && !getNotificationSoundEnabled()) {
    return false;
  }

  const nowMs = Date.now();
  if (!force && nowMs - lastChimeAtMs < 350) {
    return false;
  }
  lastChimeAtMs = nowMs;

  const ctx = getOrCreateAudioContext();
  if (!ctx) return false;

  const scheduleTwoToneChime = (audioCtx: AudioContext) => {
    try {
      const startTime = audioCtx.currentTime + 0.01;

      const playNote = (freqHz: number, offsetSec: number, durationSec: number, peakGain: number) => {
        const noteStart = startTime + offsetSec;
        const noteEnd = noteStart + durationSec;

        // Soft sine + subtle triangle blend for warm, crisp clarity
        const sineOsc = audioCtx.createOscillator();
        const triOsc = audioCtx.createOscillator();
        const sineGain = audioCtx.createGain();
        const triGain = audioCtx.createGain();
        const masterGain = audioCtx.createGain();

        sineOsc.type = 'sine';
        sineOsc.frequency.setValueAtTime(freqHz, noteStart);

        triOsc.type = 'triangle';
        triOsc.frequency.setValueAtTime(freqHz, noteStart);

        sineGain.gain.setValueAtTime(0.75, noteStart);
        triGain.gain.setValueAtTime(0.25, noteStart);

        // Smooth attack & natural decay envelope (zero audio pop/click)
        masterGain.gain.setValueAtTime(0.0001, noteStart);
        masterGain.gain.linearRampToValueAtTime(peakGain, noteStart + 0.012);
        masterGain.gain.exponentialRampToValueAtTime(0.0001, noteEnd);

        sineOsc.connect(sineGain);
        triOsc.connect(triGain);
        sineGain.connect(masterGain);
        triGain.connect(masterGain);
        masterGain.connect(audioCtx.destination);

        sineOsc.start(noteStart);
        triOsc.start(noteStart);
        sineOsc.stop(noteEnd + 0.02);
        triOsc.stop(noteEnd + 0.02);
      };

      // Two-tone chime: 880Hz (A5) -> 1174.66Hz (D6), ~250ms total
      playNote(880, 0, 0.135, 0.14);
      playNote(1174.66, 0.11, 0.155, 0.16);
    } catch {
      // Ignore Web Audio errors on restricted devices
    }
  };

  if (ctx.state === 'suspended') {
    void ctx
      .resume()
      .then(() => {
        if (ctx.state === 'running') {
          scheduleTwoToneChime(ctx);
        }
      })
      .catch(() => {
        // Browser autoplay policy waiting for user gesture
      });
    return true;
  }

  scheduleTwoToneChime(ctx);
  return true;
}
