export type PaymentMilestone = { label: string; amount: string | number; due?: string };
export type PaymentFollowUp = { status: 'overdue' | 'due-soon'; label: string; amount: string | number; dueText: string; daysDiff: number; index: number };

function calendarDate(value: string | undefined, createdAt?: string): Date | null {
  const raw = (value || '').trim();
  if (!raw) return null;
  if (/^at enrollment$/i.test(raw)) {
    if (!createdAt) return null;
    const [year, month, day] = createdAt.slice(0, 10).split('-').map(Number);
    return new Date(year, month - 1, day);
  }
  const human = raw.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
  if (human) {
    const month = new Date(`${human[1]} 1, ${human[3]}`).getMonth();
    const date = new Date(Number(human[3]), month, Number(human[2]));
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

export function getPaymentFollowUps(milestones: PaymentMilestone[], createdAt?: string, paidKeys: Set<string> = new Set(), submissionId = '', status?: string, today = new Date()): PaymentFollowUp[] {
  if (String(status || '').toLowerCase() === 'archived') return [];
  const now = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return milestones.flatMap((milestone, index) => {
    if (paidKeys.has(`${submissionId}:${index}`)) return [];
    const due = calendarDate(milestone.due, createdAt);
    if (!due) return [];
    const daysDiff = Math.round((due.getTime() - now.getTime()) / 86400000);
    if (daysDiff < 0 || daysDiff <= 7) return [{ status: daysDiff < 0 ? 'overdue' as const : 'due-soon' as const, label: milestone.label, amount: milestone.amount, dueText: milestone.due || '—', daysDiff, index }];
    return [];
  });
}

export type TerminalChimeReason = 'new-submission' | 'email-reply' | 'payment-reminder';
let lastChimeAt = 0;
let gestureListenerArmed = false;
let pendingChime = false;
let activeAudioContext: AudioContext | null = null;

function playChimeNow(): void {
  try {
    const AudioContextCtor = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextCtor) return;
    const context = activeAudioContext || new AudioContextCtor();
    activeAudioContext = context;
    if (context.state === 'suspended') {
      pendingChime = true;
      armGestureUnlock();
      return;
    }
    const start = context.currentTime;
    [587.33, 880].forEach((frequency, index) => {
      const onset = start + index * 0.17;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, onset);
      gain.gain.linearRampToValueAtTime(0.24, onset + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, onset + 0.45);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(onset);
      oscillator.stop(onset + 0.46);
    });
  } catch { /* Audio is an optional enhancement; never interrupt the workflow. */ }
}

function armGestureUnlock(): void {
  if (gestureListenerArmed || typeof window === 'undefined') return;
  gestureListenerArmed = true;
  const unlock = () => {
    gestureListenerArmed = false;
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
    const context = activeAudioContext;
    if (context?.state === 'suspended') void context.resume().then(() => {
      if (pendingChime) { pendingChime = false; playChimeNow(); }
    }).catch(() => undefined);
  };
  window.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });
}

export function triggerTerminalChime(_reason: TerminalChimeReason = 'new-submission'): void {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  if (now - lastChimeAt < 1500) return;
  lastChimeAt = now;
  try {
    const Ctor = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctor && (!activeAudioContext || activeAudioContext.state === 'closed')) activeAudioContext = new Ctor();
    if (activeAudioContext?.state === 'suspended') {
      pendingChime = true;
      armGestureUnlock();
      return;
    }
    playChimeNow();
  } catch { pendingChime = true; armGestureUnlock(); }
}

export async function playNotificationChime(): Promise<boolean> {
  triggerTerminalChime('payment-reminder');
  return true;
}

export function queueNotificationChime(): void { triggerTerminalChime('payment-reminder'); }

export function armPaymentReminderChime(): () => void {
  let disposed = false;
  const interval = window.setInterval(() => { if (!disposed) triggerTerminalChime('payment-reminder'); }, 30 * 60 * 1000);
  return () => { disposed = true; window.clearInterval(interval); };
}
