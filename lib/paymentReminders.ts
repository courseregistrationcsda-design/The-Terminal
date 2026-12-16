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

export async function playPaymentFollowUpChime(): Promise<boolean> {
  try {
    const AudioContextCtor = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextCtor) return false;
    const context = new AudioContextCtor();
    await context.resume();
    [587.33, 880].forEach((frequency, index) => {
      const start = context.currentTime + index * 0.2;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = 'sine'; oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.22, start + 0.025);
      gain.gain.setTargetAtTime(0.0001, start + 0.06, 0.13);
      oscillator.connect(gain); gain.connect(context.destination);
      oscillator.start(start); oscillator.stop(start + 0.46);
    });
    window.setTimeout(() => { void context.close().catch(() => undefined); }, 1100);
    return true;
  } catch { return false; }
}

export function armPaymentFollowUpChime(): () => void {
  let disposed = false;
  let armed = false;
  const disarm = () => {
    if (!armed) return;
    armed = false;
    window.removeEventListener('pointerdown', onGesture);
    window.removeEventListener('keydown', onGesture);
  };
  const onGesture = () => {
    disarm();
    void playPaymentFollowUpChime();
  };
  const arm = () => {
    if (disposed || armed) return;
    armed = true;
    window.addEventListener('pointerdown', onGesture, { once: true });
    window.addEventListener('keydown', onGesture, { once: true });
  };
  arm();
  const timer = window.setInterval(() => { disarm(); arm(); }, 30 * 60 * 1000);
  return () => { disposed = true; disarm(); window.clearInterval(timer); };
}
