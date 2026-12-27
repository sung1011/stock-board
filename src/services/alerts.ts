import type { AlertRecord } from '../types/stock';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  type: OscillatorType = 'sine',
  peakGain = 0.16,
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffsetSec);

  gain.gain.setValueAtTime(0.0001, ctx.currentTime + startOffsetSec);
  gain.gain.exponentialRampToValueAtTime(peakGain, ctx.currentTime + startOffsetSec + 0.02);
  gain.gain.exponentialRampToValueAtTime(
    0.0001,
    ctx.currentTime + startOffsetSec + durationSec,
  );

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + startOffsetSec);
  osc.stop(ctx.currentTime + startOffsetSec + durationSec + 0.02);
}

/**
 * Synthesizes crisp offline-compatible Web Audio chimes for Buy/Sell crossings & 14:55 reminder.
 */
export function playAlertSound(kind: AlertRecord['kind']): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    if (kind === 'BUY_CROSS') {
      // Calm, distinctive double-ping for limit-buy trigger
      scheduleTone(ctx, 659.25, 0, 0.18, 'triangle', 0.18);
      scheduleTone(ctx, 880.0, 0.21, 0.26, 'sine', 0.18);
    } else if (kind === 'SELL_CROSS') {
      // Bright rising 3-note chime for take-profit trigger
      scheduleTone(ctx, 523.25, 0, 0.14, 'sine', 0.16);
      scheduleTone(ctx, 659.25, 0.15, 0.14, 'sine', 0.16);
      scheduleTone(ctx, 783.99, 0.3, 0.28, 'sine', 0.18);
    } else {
      // Gentle bell for 14:55 tail-confirm reminder
      scheduleTone(ctx, 587.33, 0, 0.28, 'sine', 0.14);
    }
  } catch {
    // Ignore autoplay-blocked audio context errors
  }
}

export type BrowserNotifyStatus = 'granted' | 'denied' | 'default' | 'unsupported';

export function getBrowserNotifyStatus(): BrowserNotifyStatus {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestBrowserNotifyPermission(): Promise<BrowserNotifyStatus> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const res = await Notification.requestPermission();
    return res;
  } catch {
    return Notification.permission;
  }
}

export function sendBrowserNotification(record: AlertRecord): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  const prefix =
    record.kind === 'BUY_CROSS'
      ? `🔴 买点触发 · ${record.name}`
      : record.kind === 'SELL_CROSS'
        ? `🔵 止盈触发 · ${record.name}`
        : '⏰ 14:55 尾盘确认提醒';

  try {
    new Notification(prefix, {
      body: record.message,
      icon: './pwa-192.png',
      tag: record.id,
    });
  } catch {
    // Ignore in environments where direct Notification construction is restricted
  }
}
