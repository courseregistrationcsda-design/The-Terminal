export interface ScheduleTranche {
  stageNumber: number;
  stage: string;
  dueDate: string;
  share: string;
  amountDue: number;
  status: 'PAID' | 'UNPAID';
  paidAmount?: number;
  paidDate?: string;
  orReference?: string;
  confirmedBy?: string;
}

export interface ConfirmedSchedulePayment {
  amount: number | string;
  payment_date: string;
  or_reference: string;
  confirmed_by: string;
}

export function recalculateRemainingSchedule(
  originalStages: ScheduleTranche[],
  confirmedPayments: ConfirmedSchedulePayment[],
  netTotal: number,
): ScheduleTranche[] {
  const total = Math.max(0, Math.round((Number(netTotal) || 0) * 100) / 100);
  const paidTotal = confirmedPayments.reduce((sum, payment) => sum + Math.max(0, Number(payment.amount) || 0), 0);
  const remainingBalance = Math.max(0, Math.round((total - paidTotal) * 100) / 100);
  const stages: ScheduleTranche[] = originalStages.map((stage, index) => ({
    ...stage,
    stageNumber: Number(stage.stageNumber) || index + 1,
    amountDue: Math.max(0, Number(stage.amountDue) || 0),
    status: 'UNPAID',
  }));
  const payments = [...confirmedPayments];

  for (let index = 0; index < payments.length && index < stages.length; index += 1) {
    const payment = payments[index];
    const amount = Math.max(0, Math.round((Number(payment.amount) || 0) * 100) / 100);
    stages[index] = {
      ...stages[index],
      status: 'PAID',
      amountDue: amount,
      paidAmount: amount,
      paidDate: payment.payment_date,
      orReference: payment.or_reference,
      confirmedBy: payment.confirmed_by,
      share: total > 0 ? `${((amount / total) * 100).toFixed(1).replace(/\.0$/, '')}%` : '0%',
    };
  }

  const unpaidStages = stages.slice(payments.length);
  if (remainingBalance === 0) {
    for (const stage of unpaidStages) {
      stage.status = 'PAID';
      stage.amountDue = 0;
      stage.paidAmount = 0;
      stage.share = '0%';
    }
    return stages;
  }

  if (unpaidStages.length === 0) {
    stages.push({
      stageNumber: stages.length + 1,
      stage: 'Final Balance',
      dueDate: 'Due date to be confirmed',
      share: total > 0 ? `${((remainingBalance / total) * 100).toFixed(1).replace(/\.0$/, '')}%` : '0%',
      amountDue: remainingBalance,
      status: 'UNPAID',
    });
    return stages;
  }

  const weightSum = unpaidStages.reduce((sum, stage) => sum + stage.amountDue, 0);
  const weights = unpaidStages.map((stage) => weightSum > 0 ? stage.amountDue / weightSum : 1 / unpaidStages.length);
  let allocated = 0;
  unpaidStages.forEach((stage, index) => {
    const amount = index === unpaidStages.length - 1
      ? Math.round((remainingBalance - allocated) * 100) / 100
      : Math.round(remainingBalance * weights[index]);
    allocated = Math.round((allocated + amount) * 100) / 100;
    stage.status = 'UNPAID';
    stage.amountDue = amount;
    stage.share = total > 0 ? `${((amount / total) * 100).toFixed(1).replace(/\.0$/, '')}%` : '0%';
  });
  return stages;
}
