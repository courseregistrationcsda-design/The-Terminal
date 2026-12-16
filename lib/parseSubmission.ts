export type SubmissionDetailLine = {
  id: string;
  label: string;
  price?: string | number;
};

export type PaymentScheduleItem = {
  stageNumber: number;
  label: string;
  amount: number;
  due: string;
  stage: string;
  dueDate: string;
  share: string;
  gross: number;
  discount: number;
  amountDue: number;
  ifLateAmount: number;
};

export type EnrolledCourse = { course: string; subtitle?: string; hours?: string | number; rate: number };

export type SubmissionExtraField = {
  key: string;
  label: string;
  value: string | number | boolean;
};

export type ParsedSubmissionDetails = {
  clientEmail: string;
  clientPhone: string;
  clientName: string;
  studentName: string;
  parentName: string;
  parentEmail: string;
  parentPhone: string;
  referenceId: string;
  appSource: string;
  submissionType: string;
  age: string;
  grade: string;
  modeLabel: string;
  planLabel: string;
  notes: string;
  quoteLines: SubmissionDetailLine[];
  paymentPlanTitle: string;
  paymentSchedule: PaymentScheduleItem[];
  paymentTotal: number | string | undefined;
  enrolledCourses: EnrolledCourse[];
  grossSubtotal: number;
  discountLabel: string;
  discountAmount: number;
  totalPayable: number;
  scheduleSummary: string;
  sessionDates: string[];
  agreementsAccepted: string[];
  submittedAt: string;
  savingsLabel: string;
  extraFields: SubmissionExtraField[];
};

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function readPayload(rawPayload: unknown): Record<string, unknown> {
  if (typeof rawPayload === 'string') {
    try {
      return asRecord(JSON.parse(rawPayload));
    } catch {
      return {};
    }
  }
  return asRecord(rawPayload);
}

function firstValue(...values: unknown[]): unknown {
  return values.find((value) => value !== null && value !== undefined && !(typeof value === 'string' && value.trim() === ''));
}

function asText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

function asPrice(value: unknown): string | number | undefined {
  return typeof value === 'string' || typeof value === 'number' ? value : undefined;
}

function numberFromAmount(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string') return undefined;
  const numeric = Number(value.replace(/[₱,$\s]/g, ''));
  return Number.isFinite(numeric) && value.trim() !== '' ? numeric : undefined;
}

function collectStrings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(collectStrings);
  if (value && typeof value === 'object') return Object.values(value as Record<string, unknown>).flatMap(collectStrings);
  return [];
}

function titleCase(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function humanize(value: unknown): string {
  const raw = asText(value);
  if (!raw) return '';
  const normalized = raw.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
  if (normalized === 'f2f' || normalized === 'face to face' || normalized === 'onsite') return 'Face to Face';
  if (normalized === 'online' || normalized === 'virtual') return 'Online';
  return normalized.replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function scheduleSource(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  const record = asRecord(value);
  for (const key of ['lines', 'items', 'installments', 'payments', 'schedule', 'tranches', 'milestones', 'stages', 'paymentDates']) {
    if (Array.isArray(record[key])) return record[key] as unknown[];
  }
  return [];
}

function normalizePaymentSchedule(value: unknown): PaymentScheduleItem[] {
  return scheduleSource(value).flatMap((entry, index) => {
    const item = asRecord(entry);
    const amount = numberFromAmount(firstValue(item.amount, item.price, item.total, item.value, item.paymentAmount, item.installmentAmount, item.milestoneAmount, item.amountDue, item.installment_amount, item.tranche_amount, item.payment_amount, item.amount_due));
    if (amount !== undefined && amount <= 0) return [];
    const due = asText(firstValue(item.due, item.dueDate, item.due_date, item.due_on, item.dueAt, item.payment_due, item.date, item.scheduledDate, item.subtitle, typeof entry === 'string' ? entry : undefined));
    return [{
      stageNumber: Number(firstValue(item.stageNumber, item.stage, item.installmentNumber, item.installment_number)) || index + 1,
      label: asText(firstValue(item.label, item.title, item.name, item.description, item.milestone, item.milestoneName, item.tranche, item.trancheLabel, item.installment, item.installmentLabel, `Payment ${index + 1}`)),
      amount: amount ?? 0,
      due: due || '—',
      stage: asText(firstValue(item.stage, item.label, item.title, item.name, `Payment ${index + 1}`)),
      dueDate: due || '—',
      share: asText(firstValue(item.share, item.percentage, item.percent, '')),
      gross: 0,
      discount: 0,
      amountDue: amount ?? 0,
      ifLateAmount: 0,
    }];
  }).filter((line) => line.amount > 0 || line.due !== '—');
}

const MAPPED_KEYS = new Set([
  'email', 'clientemail', 'client_email', 'parentemail', 'parent_email',
  'phone', 'clientphone', 'client_phone', 'parentphone', 'parent_phone', 'contactnumber', 'mobile',
  'student', 'studentname', 'student_name', 'learnername', 'clientname', 'client_name', 'fullname', 'full_name', 'name', 'parentname', 'parent_name', 'guardianname', 'guardian',
  'referenceid', 'reference_id', 'reference', 'ref', 'source', 'appsource', 'app_source',
  'submissiontype', 'submission_type', 'type', 'age', 'studentage', 'student_age', 'grade', 'gradelevel', 'grade_level',
  'notes', 'message', 'remarks', 'quote', 'plan', 'program', 'track', 'course', 'term', 'paymentoption', 'payment_option', 'total',
  'mode', 'deliverymode', 'classmode', 'paymentschedule', 'paymentdates', 'schedule', 'stages', 'schedulelines', 'tranches', 'installments', 'amountdue', 'savings', 'paymentplan', 'paymentschedulelabel', 'installmentplan',
  'step', 'submitting', 'legacyscope', 'legacy_scope', 'sourceemail', 'source_email', 'policiesagreed', 'policies_agreed',
  'id', 'created_at', 'updated_at', 'timestamp', 'submitted_at', 'raw_payload', 'app_id', 'appid', 'user_agent', 'metadata',
]);

export function parseSubmissionDetails(submission: Record<string, unknown>): ParsedSubmissionDetails {
  const payload = readPayload(submission.raw_payload);
  const quote = typeof payload.quote === 'string' ? readPayload(payload.quote) : asRecord(payload.quote);
  const studentRecord = asRecord(payload.student);
  const studentField = firstValue(
    typeof payload.student === 'string' ? payload.student : undefined,
    studentRecord.name, studentRecord.fullName, studentRecord.studentName,
    payload.studentName, payload.student_name, payload.learnerName,
  );
  const hasSeparateStudent = firstValue(
    payload.student, payload.studentName, payload.student_name, payload.learnerName,
  ) !== undefined;
  const fallbackPerson = firstValue(submission.client_name, payload.name, payload.fullName);
  const studentName = asText(firstValue(studentField, hasSeparateStudent ? undefined : fallbackPerson, ''));
  const explicitParent = firstValue(payload.parentName, payload.parent_name, payload.guardianName, payload.guardian);
  const alternateParent = [submission.client_name, payload.name]
    .map(asText)
    .find((name) => name && name.toLowerCase() !== studentName.toLowerCase());
  const parentName = asText(firstValue(
    explicitParent,
    hasSeparateStudent ? alternateParent : undefined,
    '',
  ));

  const parentEmail = asText(firstValue(
    submission.client_email, payload.email, payload.parentEmail, payload.parent_email,
    submission.email, submission.contact_email, payload.clientEmail, '',
  ));
  const parentPhone = asText(firstValue(
    submission.client_phone, payload.phone, payload.parentPhone, payload.parent_phone, payload.contactNumber,
    submission.phone, submission.contact_phone, payload.clientPhone, payload.mobile, '',
  ));
  const clientName = studentName || asText(firstValue(fallbackPerson, parentName, ''));
  const rawId = asText(submission.id);
  const referenceId = asText(firstValue(
    submission.reference_id, payload.referenceId, payload.reference_id, payload.reference, payload.ref,
    rawId ? rawId.slice(0, 8).toUpperCase() : '',
  ));
  const appSource = asText(firstValue(
    submission.app_source, payload.source, payload.appSource, submission.app_id, 'Website',
  ));
  const hasEnrollmentData = ['quote', 'plan', 'age', 'grade'].some((key) => payload[key] !== undefined && payload[key] !== null && payload[key] !== '');
  const submissionType = asText(firstValue(
    submission.submission_type, payload.submissionType, payload.type, hasEnrollmentData ? 'Enrollment' : 'Inquiry',
  ));
  const age = asText(firstValue(payload.age, payload.studentAge, ''));
  const grade = asText(firstValue(payload.grade, payload.gradeLevel, ''));
  const notes = asText(firstValue(payload.notes, payload.message, payload.remarks, ''));

  const modeRaw = firstValue(payload.mode, payload.deliveryMode, payload.classMode);
  const modeValue = asText(modeRaw);
  const modeNormalized = modeValue.toLowerCase().replace(/[_-]+/g, ' ').trim();
  const modeLabel = !modeValue ? ''
    : ['f2f', 'face to face', 'onsite'].includes(modeNormalized) ? 'Face to Face'
      : ['online', 'virtual'].includes(modeNormalized) ? 'Online'
        : humanize(modeValue);

  const planLabel = [
    payload.program, payload.track, payload.course, payload.plan, payload.term,
  ].map(humanize).filter(Boolean).filter((value, index, all) => all.findIndex((candidate) => candidate.toLowerCase() === value.toLowerCase()) === index).join(' · ');

  const quoteLines: SubmissionDetailLine[] = Array.isArray(quote.lines)
    ? quote.lines.map((line, index) => {
      const item = asRecord(line);
      const price = asPrice(firstValue(item.price, item.amount));
      return {
        id: asText(firstValue(item.id, `quote-line-${index + 1}`)),
        label: asText(firstValue(item.label, item.name, item.description, `Item ${index + 1}`)),
        ...(price !== undefined ? { price } : {}),
      };
    })
    : [];
  for (const [key, label] of [
    ['plan', 'Plan'], ['program', 'Program'], ['term', 'Term'], ['paymentOption', 'Payment Option'], ['payment_option', 'Payment Option'],
  ] as const) {
    const value = asText(payload[key]);
    if (value && !quoteLines.some((line) => line.label.toLowerCase() === label.toLowerCase())) {
      quoteLines.push({ id: `payload-${key}`, label, price: value });
    }
  }
  const total = asPrice(firstValue(payload.total, quote.total));
  if (total !== undefined && total !== '' && !quoteLines.some((line) => line.label.toLowerCase() === 'total')) {
    quoteLines.push({ id: 'quote-total', label: 'Total', price: total });
  }

  const rawCourseSource = firstValue(payload.courses, payload.enrolledCourses, quote.courses, quote.lines);
  const enrolledCourses: EnrolledCourse[] = Array.isArray(rawCourseSource) ? rawCourseSource.flatMap((entry: unknown) => {
    const item = asRecord(entry);
    const rate = numberFromAmount(firstValue(item.rate, item.price, item.amount, item.total));
    const course = asText(firstValue(item.course, item.name, item.title, item.label, item.description));
    if (!course || rate === undefined || rate <= 0) return [];
    const hours = firstValue(item.hours, item.durationHours, item.duration, item.sessions);
    return [{ course, ...(asText(firstValue(item.subtitle, item.description)) ? { subtitle: asText(firstValue(item.subtitle, item.description)) } : {}), ...(typeof hours === 'number' || typeof hours === 'string' ? { hours } : {}), rate }];
  }) : [];
  if (!enrolledCourses.length) {
    const positiveQuoteCourses = quoteLines.filter(line => typeof line.price === 'number' ? line.price > 0 : numberFromAmount(line.price) !== undefined && Number(numberFromAmount(line.price)) > 0)
      .filter(line => !/^(total|subtotal|discount|less)/i.test(line.label));
    positiveQuoteCourses.forEach(line => enrolledCourses.push({ course: line.label, rate: Number(numberFromAmount(line.price) || 0) }));
  }
  if (!enrolledCourses.length && planLabel) {
    const fallbackRate = numberFromAmount(firstValue(payload.grossSubtotal, payload.subtotal, quote.subtotal, payload.totalPayable, payload.total, quote.total));
    enrolledCourses.push({ course: planLabel, rate: fallbackRate || 0 });
  }
  const courseSum = enrolledCourses.reduce((sum, course) => sum + course.rate, 0);
  const grossSubtotal = numberFromAmount(firstValue(payload.grossSubtotal, payload.gross_subtotal, payload.subtotal, quote.grossSubtotal, quote.subtotal)) ?? courseSum;
  const rawDiscount = asRecord(payload.discount);
  const discountLabelSource = asText(firstValue(payload.discountLabel, payload.discount_label, rawDiscount.label, rawDiscount.name, payload.promoName, payload.discount, payload.promo));
  const discountPercent = numberFromAmount(firstValue(payload.discountPercent, payload.discount_percent, rawDiscount.percent, rawDiscount.percentage)) ?? (Number(discountLabelSource.match(/(\d+(?:\.\d+)?)\s*%/)?.[1] || 0) || undefined);
  const discountAmount = numberFromAmount(firstValue(payload.discountAmount, payload.discount_amount, rawDiscount.amount, quote.discountAmount, quote.discount, typeof payload.discount === 'number' ? payload.discount : undefined)) ?? (discountPercent !== undefined ? Math.round(grossSubtotal * discountPercent / 100 * 100) / 100 : 0);
  const discountLabel = asText(firstValue(payload.discountLabel, payload.discount_label, rawDiscount.label, rawDiscount.name, payload.promoName, typeof payload.discount === 'string' ? payload.discount : undefined, payload.promo, discountAmount > 0 ? 'Discount' : ''));
  const payableExplicit = numberFromAmount(firstValue(payload.totalPayable, payload.total_payable, payload.amountDue, payload.total, quote.total));
  let totalPayable = payableExplicit ?? Math.max(0, grossSubtotal - discountAmount);
  let scheduleSummary = asText(firstValue(payload.scheduleSummary, payload.schedule_summary, payload.classSchedule, payload.scheduleLabel));
  const rawSessionDates = firstValue(payload.sessionDates, payload.session_dates, payload.sessions);
  const sessionDates = Array.isArray(rawSessionDates) ? rawSessionDates.map(item => asText(firstValue(asRecord(item).date, asRecord(item).startsAt, asRecord(item).startDate, item))).filter(Boolean) : [];
  const rawAgreements = firstValue(payload.agreementsAccepted, payload.agreements_accepted, payload.policiesAgreed, payload.policies_agreed);
  const agreementRecord = asRecord(rawAgreements);
  const agreementsAccepted = Array.isArray(rawAgreements) ? rawAgreements.map(item => asText(firstValue(asRecord(item).label, asRecord(item).name, item))).filter(Boolean)
    : rawAgreements && typeof rawAgreements === 'object' ? Object.entries(agreementRecord).filter(([, value]) => Boolean(value)).map(([key]) => titleCase(key))
      : rawAgreements === true ? ['Privacy Policy', 'Terms and Conditions'] : rawAgreements ? [asText(rawAgreements)] : [];
  if (payload.privacyPolicyAccepted || payload.privacy_policy_accepted) agreementsAccepted.push('Privacy Policy');
  if (payload.termsAccepted || payload.terms_and_conditions_accepted || payload.terms_accepted) agreementsAccepted.push('Terms and Conditions');
  const submittedAt = asText(firstValue(submission.created_at, payload.submittedAt, payload.submitted_at));

  const extractedPaymentPlanTitle = asText(firstValue(
    payload.paymentPlan, payload.paymentOption, payload.paymentScheduleLabel, payload.installmentPlan,
    quote.paymentPlan, quote.paymentOption,
  ));
  const scheduleCandidates = [payload.paymentSchedule, payload.paymentDates, payload.schedule, payload.stages, payload.installments, quote.schedule, quote.lines, payload.tranches, payload.scheduleLines];
  const explicitSchedule = scheduleCandidates.map(normalizePaymentSchedule).reduce((best, candidate) => {
    const score = (schedule: PaymentScheduleItem[]) => schedule.length * 100 + schedule.filter((line) => line.due !== '—').length * 20;
    return score(candidate) > score(best) ? candidate : best;
  }, [] as PaymentScheduleItem[]);
  const explicitPaymentTotal = numberFromAmount(firstValue(payload.total, quote.total, payload.amountDue));
  const scheduleSum = explicitSchedule.reduce((sum, item) => sum + item.amount, 0);
  if (totalPayable === 0 && scheduleSum > 0) totalPayable = scheduleSum;
  const paymentTotal = totalPayable || explicitPaymentTotal || (explicitSchedule.length ? scheduleSum : undefined);
  const allPayloadStrings = collectStrings(payload).join(' ').toLowerCase();
  const planKeywords = `${extractedPaymentPlanTitle} ${allPayloadStrings}`.toLowerCase();
  let paymentSchedule = explicitSchedule;
  if (paymentSchedule.length === 0 && paymentTotal !== undefined && paymentTotal > 0) {
    const total = paymentTotal;
    const half = Math.round(total * 0.5);
    const isThreeStage = /option\s*3|\bthree\b|3\s*(payments?|stages?)|pay\s*in\s*3|50\s*\/\s*30\s*\/\s*20/.test(planKeywords);
    const isTwoPart = /option\s*2|\btwo\b|2\s*(payments?|stages?)|50\s*\/\s*50/.test(planKeywords);
    if (isThreeStage) {
      const down = Math.round(total * 0.5);
      const mid = Math.round(total * 0.3);
      paymentSchedule = [
        { stageNumber: 1, label: '50% down', amount: down, due: "On confirmation (within 3 days of registrar's call)", stage: 'Down payment', dueDate: "On confirmation (within 3 days of registrar's call)", share: '50%', gross: 0, discount: 0, amountDue: down, ifLateAmount: 0 },
        { stageNumber: 2, label: '30% mid-term', amount: mid, due: 'Mid-term (Before session 6)', stage: 'Mid-term (Before session 6)', dueDate: 'Mid-term (Before session 6)', share: '30%', gross: 0, discount: 0, amountDue: mid, ifLateAmount: 0 },
        { stageNumber: 3, label: '20% final', amount: total - down - mid, due: 'Final stage (Before session 8)', stage: 'Final (Before session 8)', dueDate: 'Final stage (Before session 8)', share: '20%', gross: 0, discount: 0, amountDue: total - down - mid, ifLateAmount: 0 },
      ];
    } else if (isTwoPart) {
      paymentSchedule = [
        { stageNumber: 1, label: '50% first installment', amount: half, due: "On confirmation (within 3 days of registrar's call)", stage: 'Down payment', dueDate: "On confirmation (within 3 days of registrar's call)", share: '50%', gross: 0, discount: 0, amountDue: half, ifLateAmount: 0 },
        { stageNumber: 2, label: '50% second installment', amount: total - half, due: 'Mid-term (Before session 6)', stage: 'Mid-term', dueDate: 'Mid-term (Before session 6)', share: '50%', gross: 0, discount: 0, amountDue: total - half, ifLateAmount: 0 },
      ];
    } else {
      paymentSchedule = [{ stageNumber: 1, label: '100% full payment', amount: total, due: "On confirmation (within 3 days of registrar's call)", stage: 'Full payment', dueDate: "On confirmation (within 3 days of registrar's call)", share: '100%', gross: 0, discount: 0, amountDue: total, ifLateAmount: 0 }];
    }
  }
  paymentSchedule = paymentSchedule.map(item => {
    const shareNumber = Number(String(item.share || '').replace('%', '').trim());
    const ratio = Number.isFinite(shareNumber) && shareNumber > 0 ? (shareNumber > 1 ? shareNumber / 100 : shareNumber) : (totalPayable > 0 ? item.amount / totalPayable : 0);
    const amountDue = item.amountDue || item.amount;
    const money = (value: number) => Math.round(value * 100) / 100;
    return { ...item, stage: item.stage || item.label, dueDate: item.dueDate || item.due, share: item.share || `${Math.round(ratio * 100)}%`, gross: money(grossSubtotal * ratio), discount: money(discountAmount * ratio), amountDue, ifLateAmount: money(amountDue * 1.03) };
  });
  if (!scheduleSummary && sessionDates.length) {
    const firstDate = new Date(sessionDates[0]); const lastDate = new Date(sessionDates[sessionDates.length - 1]);
    const dateLabel = (date: Date) => Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const count = numberFromAmount(firstValue(payload.sessionCount, payload.totalSessions, payload.numberOfSessions)) || sessionDates.length;
    const hours = asText(firstValue(payload.hoursPerSession, payload.sessionHours, payload.durationHours));
    const time = asText(firstValue(payload.classTime, payload.sessionTime, payload.time));
    scheduleSummary = `${count} sessions · ${dateLabel(firstDate)}${dateLabel(lastDate) ? ` → ${dateLabel(lastDate)}` : ''}${hours ? ` · ${hours} hrs each` : ''}${time ? ` · ${time}` : ''}`;
  }
  const paymentPlanTitle = extractedPaymentPlanTitle || (paymentSchedule.length > 1 ? 'Installment plan' : paymentTotal && paymentTotal > 0 ? 'Full payment' : '');
  const declaredSavings = numberFromAmount(payload.savings);
  const discounts = quoteLines.reduce((sum, line) => {
    const amount = numberFromAmount(line.price);
    return amount !== undefined && amount < 0 ? sum + Math.abs(amount) : sum;
  }, 0);
  const savingsAmount = declaredSavings && declaredSavings > 0 ? declaredSavings : discounts;
  const savingsLabel = savingsAmount > 0 ? `You save ₱${savingsAmount.toLocaleString()}` : '';

  const extraFields = Object.entries(payload)
    .filter(([key, value]) => !MAPPED_KEYS.has(key.toLowerCase()) && ['string', 'number', 'boolean'].includes(typeof value) && String(value).trim() !== '' && String(value).trim() !== '—')
    .map(([key, value]) => ({ key, label: titleCase(key), value: value as string | number | boolean }));

  return {
    clientEmail: parentEmail,
    clientPhone: parentPhone,
    clientName,
    studentName,
    parentName,
    parentEmail,
    parentPhone,
    referenceId,
    appSource,
    submissionType,
    age,
    grade,
    modeLabel,
    planLabel,
    notes,
    quoteLines,
    paymentPlanTitle,
    paymentSchedule,
    paymentTotal,
    enrolledCourses,
    grossSubtotal,
    discountLabel,
    discountAmount,
    totalPayable,
    scheduleSummary,
    sessionDates,
    agreementsAccepted: [...new Set(agreementsAccepted)],
    submittedAt,
    savingsLabel,
    extraFields,
  };
}
