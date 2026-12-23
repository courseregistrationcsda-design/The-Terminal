import { safeDateFormat } from '@/lib/safeDateFormat';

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
  selectedOptions: Array<{ label: string; value: string }>;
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

export function parseCurrencyNumber(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value !== 'string') return 0;
  const cleaned = value.replace(/[₱$P,\s]/gi, '');
  const match = cleaned.match(/-?\d+(?:\.\d+)?/);
  if (!match) return 0;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) ? parsed : 0;
}

function numberFromAmount(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string' || !/\d/.test(value)) return undefined;
  return parseCurrencyNumber(value);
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
      label: asText(firstValue(item.stage, item.label, item.payment, item.title, item.name, item.description, item.milestone, item.milestoneName, item.tranche, item.trancheLabel, item.installment, item.installmentLabel, `Payment ${index + 1}`)),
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
  }).filter((line) => line.amount > 0 || line.due !== '—' || line.share !== '');
}

function firstCandidate(layers: Record<string, unknown>[], keys: string[]): unknown {
  for (const key of keys) {
    const normalized = key.toLowerCase().replace(/[_-]/g, '');
    for (const layer of layers) {
      const found = Object.entries(layer).find(([candidate]) => candidate.toLowerCase().replace(/[_-]/g, '') === normalized);
      if (found && found[1] !== null && found[1] !== undefined && found[1] !== '') return found[1];
    }
  }
  return undefined;
}

const PROMO_PREFIX = /^(Early Bird|Legacy|Alumni|Sibling|Group|Bundle|Promo|Discount|Scholarship)\b/i;
function splitPlanCourse(value: unknown): { course: string; subtitle?: string; promo?: string } {
  const raw = asText(value);
  if (!raw) return { course: '' };
  const parenthetical = raw.match(/^(.*?)\s*\(([^()]*)\)\s*$/);
  const outer = parenthetical?.[1]?.trim() || '';
  let promo = outer.match(PROMO_PREFIX)?.[1];
  let term = outer.replace(PROMO_PREFIX, '').replace(/^\s*(?:discount)?\s*[—–:-]?\s*/i, '').trim();
  let course = parenthetical?.[2]?.trim() || raw;
  if (!parenthetical) {
    const leadingPromo = raw.match(PROMO_PREFIX);
    const trailingPromo = raw.match(/[—–:-]\s*(Early Bird|Legacy|Alumni|Sibling|Group|Bundle|Promo|Discount|Scholarship)(?:\s+Discount)?\s*$/i);
    if (leadingPromo) {
      promo = leadingPromo[1];
      course = raw.slice(leadingPromo[0].length).replace(/^\s*(?:discount)?\s*[—–:-]?\s*/i, '').trim();
      course = course.replace(/^(?:term\s+\d+\s*[—–:-]?\s*)/i, '');
    } else if (trailingPromo) {
      promo = trailingPromo[1];
      course = raw.slice(0, trailingPromo.index).trim();
    }
  }
  const termMatch = term.match(/\bTerm\s+([\w-]+)/i);
  const subtitle = termMatch ? `Term ${termMatch[1]}` : '';
  if (parenthetical && !subtitle && term && !PROMO_PREFIX.test(term)) course = `${parenthetical[2].trim()} — ${term}`;
  return { course: course || raw, ...(subtitle ? { subtitle } : {}), ...(promo ? { promo } : {}) };
}

const MAPPED_KEYS = new Set([
  'email', 'clientemail', 'client_email', 'parentemail', 'parent_email',
  'phone', 'clientphone', 'client_phone', 'parentphone', 'parent_phone', 'contactnumber', 'mobile',
  'student', 'studentname', 'student_name', 'studentemail', 'student_email', 'learnername', 'clientname', 'client_name', 'fullname', 'full_name', 'name', 'parent', 'parentname', 'parent_name', 'guardianname', 'guardian',
  'referenceid', 'reference_id', 'reference', 'ref', 'source', 'appsource', 'app_source',
  'submissiontype', 'submission_type', 'type', 'age', 'studentage', 'student_age', 'grade', 'gradelevel', 'grade_level',
  'notes', 'message', 'remarks', 'quote', 'plan', 'program', 'track', 'course', 'term', 'paymentoption', 'payment_option', 'total',
  'mode', 'learningmode', 'deliverymode', 'classmode', 'starts', 'paymentschedule', 'paymentdates', 'schedule', 'stages', 'schedulelines', 'tranches', 'installments', 'amountdue', 'savings', 'paymentplan', 'paymentschedulelabel', 'installmentplan',
  'step', 'submitting', 'legacyscope', 'legacy_scope', 'sourceemail', 'source_email', 'policiesagreed', 'policies_agreed',
  'id', 'created_at', 'updated_at', 'timestamp', 'submitted_at', 'raw_payload', 'app_id', 'appid', 'user_agent', 'metadata',
]);

export function parseSubmissionDetails(submission: Record<string, unknown>): ParsedSubmissionDetails {
  const payload = readPayload(submission.raw_payload);
  const quote = typeof payload.quote === 'string' ? readPayload(payload.quote) : asRecord(payload.quote);
  const quoteLinesAreSchedule = Array.isArray(quote.lines) && quote.lines.some((entry) => {
    const item = asRecord(entry);
    return firstValue(item.stage, item.stageNumber, item.share, item.due, item.dueDate, item.due_date) !== undefined;
  });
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
  const parentRecord = asRecord(payload.parent);
  const explicitParent = firstValue(payload.parentName, payload.parent_name, typeof payload.parent === 'string' ? payload.parent : undefined, parentRecord.name, parentRecord.fullName, parentRecord.parentName, payload.guardianName, payload.guardian);
  const alternateParent = [submission.client_name, payload.name]
    .map(asText)
    .find((name) => name && name.toLowerCase() !== studentName.toLowerCase());
  const parentName = asText(firstValue(
    explicitParent,
    hasSeparateStudent ? alternateParent : undefined,
    '',
  ));

  const parentEmail = asText(firstValue(
    submission.client_email, payload.email, payload.parentEmail, payload.parent_email, payload.studentEmail, payload.student_email,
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
  const hasEnrollmentData = ['quote', 'plan', 'program', 'course', 'age', 'grade', 'paymentPlan', 'payment_plan'].some((key) => payload[key] !== undefined && payload[key] !== null && payload[key] !== '');
  const submissionType = asText(firstValue(
    submission.submission_type, payload.submissionType, payload.submission_type, payload.type, hasEnrollmentData ? 'Enrollment' : 'Inquiry',
  ));
  const age = asText(firstValue(payload.age, payload.studentAge, ''));
  const grade = asText(firstValue(payload.grade, payload.gradeLevel, ''));
  const rawNotes = asText(firstValue(payload.notes, payload.message, payload.remarks, ''));
  const notes = rawNotes.replace(/^Enrollment request\s*[—-]\s*/i, '').trim();

  const modeRaw = firstValue(payload.mode, payload.deliveryMode, payload.classMode, payload.learningMode, payload.modality);
  const modeValue = asText(modeRaw);
  const modeNormalized = modeValue.toLowerCase().replace(/[_-]+/g, ' ').trim();
  const modeLabel = !modeValue ? ''
    : ['f2f', 'face to face', 'onsite'].includes(modeNormalized) ? 'Face to Face'
      : ['online', 'virtual'].includes(modeNormalized) ? 'Online'
        : humanize(modeValue);

  const appId = asText(firstValue(submission.app_id, payload.app_id, '')).toLowerCase();
  const isCsdaTerm2027 = appId === 'csda-term2027' || asText(firstValue(submission.app_source, payload.app_source, payload.source, '')).toLowerCase().includes('csda 2027 term classes');
  const isHomeschoolAds = appId === 'homeschoolads' || asText(firstValue(submission.app_source, payload.app_source, payload.source, '')).toLowerCase().includes('homeschool ads');
  const specializedPlan = isCsdaTerm2027
    ? asText(firstValue(payload.plan, payload.program, payload.course, ''))
    : isHomeschoolAds ? asText(firstValue(payload.program, payload.course, payload.plan, '')) : '';
  const planLabel = specializedPlan || [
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

  const layers = [payload, quote, asRecord(payload.pricing), asRecord(payload.summary), asRecord(payload.payment)];
  const totalKeys = ['totalPayable','total_payable','totalAmount','total_amount','netTotal','net_total','finalAmount','final_amount','amountDue','amount_due','total','amount','price','rate'];
  const discountKeys = ['discountAmount','discount_amount','saved','youSaved','you_saved','savings','promoDiscount','promo_discount','discount','lessDiscount'];
  const grossKeys = ['grossSubtotal','gross_subtotal','subtotal','sub_total','grossAmount','gross_amount','regularPrice','regular_price','originalPrice','original_price','rate'];
  const findSummaryAmount = (pattern: RegExp) => collectStrings(payload).map(text => text.match(pattern)?.[1]).find(Boolean);
  const totalRaw = firstCandidate(layers, totalKeys) ?? findSummaryAmount(/(?:total|amount\s*due)\s*[:=]?\s*[₱P]?\s*([\d,]+(?:\.\d+)?)/i);
  let totalPayable = parseCurrencyNumber(totalRaw);
  const discountRaw = firstCandidate(layers, discountKeys);
  const savedFromText = findSummaryAmount(/saved\s*[₱P]?\s*([\d,]+(?:\.\d+)?)/i);
  const rawDiscount = asRecord(discountRaw);
  const discountLabelSource = asText(firstValue(payload.discountLabel, payload.discount_label, payload.promoName, payload.promo_name, rawDiscount.label, rawDiscount.name, payload.discount, payload.promo, payload.earlyBird, payload.early_bird, payload.legacy, payload.sibling, payload.bringAFriend, payload.bring_a_friend));
  const promoFromPlan = splitPlanCourse(firstCandidate(layers, ['planName','plan_name','selectedPlan','plan','courseName','course_name','course','program','track','subject'])).promo;
  const detectedPromoLabel = promoFromPlan || discountLabelSource.match(PROMO_PREFIX)?.[1] || '';
  const discountPercent = numberFromAmount(firstValue(payload.discountPercent, payload.discount_percent, payload.promoPercent, payload.promo_percent, payload.earlyBirdPercent, payload.early_bird_percent, rawDiscount.percent, rawDiscount.percentage)) ?? (Number(discountLabelSource.match(/(\d+(?:\.\d+)?)\s*%/)?.[1] || 0) || undefined);
  let discountAmount = parseCurrencyNumber(firstValue(rawDiscount.amount, discountRaw && typeof discountRaw !== 'object' && !(typeof discountRaw === 'string' && /%/.test(discountRaw)) ? discountRaw : undefined)) || parseCurrencyNumber(savedFromText);
  if (!discountAmount && discountPercent) discountAmount = Math.round((parseCurrencyNumber(firstCandidate(layers, grossKeys)) || 0) * discountPercent) / 100;
  let discountLabel = asText(firstValue(payload.discountLabel, payload.discount_label, payload.promoName, payload.promo_name, detectedPromoLabel, discountAmount > 0 ? 'Discount' : ''));
  discountLabel = discountLabel.replace(/^less\s*[—–:-]?\s*/i, '').replace(/\s*\(\d+(?:\.\d+)?%\)\s*$/, '').trim() || (discountAmount > 0 ? 'Discount' : '');
  discountLabel = discountLabel.match(PROMO_PREFIX)?.[1] || discountLabel;
  if (isCsdaTerm2027 && discountAmount > 0) discountLabel = 'Promo / Early Bird Discount';
  const explicitGross = parseCurrencyNumber(firstCandidate(layers, grossKeys));
  const promoFlagNames = Object.entries(payload)
    .filter(([key, value]) => /^(earlyBird|early_bird|legacy|sibling|bringAFriend|bring_a_friend)$/i.test(key) && value === true)
    .map(([key]) => key);
  const promoSignal = /early.?bird|legacy|sibling|bring.?a.?friend|\bpromo\b|\d+(?:\.\d+)?\s*%\s*off/i.test(`${discountLabelSource} ${promoFlagNames.join(' ')} ${promoFromPlan}`);
  if (discountAmount <= 0 && explicitGross > 0 && totalPayable > 0 && explicitGross > totalPayable) {
    discountAmount = Math.round((explicitGross - totalPayable) * 100) / 100;
  }
  if (discountAmount > 0 && (promoSignal || isCsdaTerm2027)) discountLabel = 'Promo / Early Bird Discount';
  else if (discountAmount > 0 && !discountLabel) discountLabel = 'Discount';

  const explicitCourseValue = firstCandidate(layers, ['courseName','course_name','course','subject','program','track']);
  const coursePlanValue = firstCandidate(layers, ['planName','plan_name','selectedPlan','plan']);
  const rawCourseCollections = [payload.courses, payload.enrolledCourses, payload.selectedCourses, quote.courses, quoteLinesAreSchedule ? undefined : quote.lines].find(Array.isArray) as unknown[] | undefined;
  const enrolledCourses: EnrolledCourse[] = [];
  if (rawCourseCollections) rawCourseCollections.forEach((entry: unknown) => {
    const item = asRecord(entry);
    const rawName = typeof entry === 'string' ? entry : firstValue(item.course, item.courseName, item.course_name, item.name, item.title, item.label, item.description);
    const parsedName = splitPlanCourse(rawName);
    const rate = parseCurrencyNumber(firstValue(item.rate, item.price, item.amount, item.total));
    if (rawCourseCollections === quote.lines && /^(total|subtotal|discount|less|down payment|mid.?term|final|installment|payment)/i.test(parsedName.course)) return;
    if (rawCourseCollections === quote.lines && rate <= 0) return;
    if (parsedName.course && !/^(total|subtotal|discount|less)/i.test(parsedName.course)) enrolledCourses.push({ course: parsedName.course, ...(parsedName.subtitle ? { subtitle: parsedName.subtitle } : {}), ...(asText(firstValue(item.hours, item.durationHours, item.duration)) ? { hours: firstValue(item.hours, item.durationHours, item.duration) as string | number } : {}), rate });
  });
  if (!enrolledCourses.length) {
    const source = firstValue(specializedPlan, explicitCourseValue, coursePlanValue, planLabel);
    const parsedName = splitPlanCourse(source);
    if (parsedName.course) enrolledCourses.push({ course: parsedName.course, ...(parsedName.subtitle ? { subtitle: parsedName.subtitle } : {}), rate: 0 });
  }
  if (specializedPlan && enrolledCourses.length) {
    enrolledCourses[0].course = specializedPlan;
    enrolledCourses[0].subtitle = undefined;
  }
  const quoteCourseRows = quoteLines.filter(line => parseCurrencyNumber(line.price) > 0 && !/^(total|subtotal|discount|less)/i.test(line.label));
  if (rawCourseCollections === quote.lines && enrolledCourses.length === 0) quoteCourseRows.forEach(line => enrolledCourses.push({ course: splitPlanCourse(line.label).course, rate: parseCurrencyNumber(line.price) }));
  const courseSum = enrolledCourses.reduce((sum, course) => sum + course.rate, 0);
  let grossSubtotal = explicitGross || courseSum;
  if (!explicitGross && discountAmount <= 0 && discountPercent && discountPercent < 100 && totalPayable > 0 && grossSubtotal <= totalPayable) {
    grossSubtotal = Math.round(totalPayable / (1 - discountPercent / 100) * 100) / 100;
    discountAmount = Math.round((grossSubtotal - totalPayable) * 100) / 100;
  } else if (discountAmount <= 0 && discountPercent && grossSubtotal > 0) {
    discountAmount = Math.round(grossSubtotal * discountPercent) / 100;
  }
  if (discountAmount <= 0 && grossSubtotal > totalPayable && totalPayable > 0) discountAmount = Math.round((grossSubtotal - totalPayable) * 100) / 100;
  if (discountAmount > 0 && (promoSignal || isCsdaTerm2027)) discountLabel = 'Promo / Early Bird Discount';
  else if (discountAmount > 0 && !discountLabel) discountLabel = 'Discount';
  if (totalPayable === 0 && grossSubtotal > 0) totalPayable = Math.max(0, grossSubtotal - discountAmount);
  if (grossSubtotal === 0 && totalPayable > 0) grossSubtotal = totalPayable + discountAmount;
  if (!explicitGross && totalPayable > 0 && discountAmount > 0 && grossSubtotal <= totalPayable) grossSubtotal = totalPayable + discountAmount;
  if (enrolledCourses.length === 1) enrolledCourses[0].rate = grossSubtotal || enrolledCourses[0].rate;
  if (enrolledCourses.length > 1 && !courseSum && grossSubtotal > 0) enrolledCourses.forEach(course => { course.rate = Math.round(grossSubtotal / enrolledCourses.length * 100) / 100; });
  let scheduleSummary = asText(firstValue(payload.scheduleSummary, payload.schedule_summary, payload.classSchedule, payload.daysAndTime, payload.days_and_time, payload.scheduleLabel, typeof payload.schedule === 'string' ? payload.schedule : undefined));
  if (/^(?:installments?|full|full payment)$/i.test(scheduleSummary.trim())) scheduleSummary = '';
  if (!scheduleSummary) {
    const days = asText(firstValue(payload.days, payload.daysOfWeek, payload.days_of_week, payload.classDays, payload.class_days));
    const time = asText(firstValue(payload.classTime, payload.sessionTime, payload.session_time, payload.time));
    scheduleSummary = [days, time].filter(Boolean).join(days && time ? ' — ' : '');
  }
  if (scheduleSummary && modeLabel && !scheduleSummary.toLowerCase().includes(modeLabel.toLowerCase())) scheduleSummary = `${scheduleSummary} — ${modeLabel}`;
  const rawSessionDates = firstValue(payload.sessionDates, payload.session_dates, payload.sessions, payload.starts);
  const sessionDates = Array.isArray(rawSessionDates) ? rawSessionDates.map(item => asText(firstValue(asRecord(item).date, asRecord(item).startsAt, asRecord(item).startDate, item))).filter(Boolean) : asText(payload.starts) ? [asText(payload.starts)] : [];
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
  const quoteScheduleLines = quoteLinesAreSchedule ? quote.lines : undefined;
  const scheduleCandidates = [payload.paymentSchedule, payload.payment_schedule, payload.schedule, payload.installments, payload.payments, quote.schedule, quoteScheduleLines, payload.paymentDates, payload.stages, payload.tranches, payload.scheduleLines];
  let explicitSchedule = scheduleCandidates.map(normalizePaymentSchedule).reduce((best, candidate) => {
    const score = (schedule: PaymentScheduleItem[]) => schedule.length * 100 + schedule.filter((line) => line.due !== '—').length * 20;
    return score(candidate) > score(best) ? candidate : best;
  }, [] as PaymentScheduleItem[]);
  if (!explicitSchedule.length) {
    const flatStages = [
      { names: ['downpayment','down_payment','downpaymentAmount','down_payment_amount'], due: ['downpaymentDueDate','down_payment_due_date','downpaymentDue','down_payment_due'], label: 'Down payment', share: '50%' },
      { names: ['midterm','mid_term','midtermAmount','mid_term_amount'], due: ['midtermDueDate','mid_term_due_date','midtermDue','mid_term_due'], label: 'Mid-term', share: '30%' },
      { names: ['final','finalPayment','final_payment','finalAmount','final_amount'], due: ['finalDueDate','final_due_date','finalDue','final_payment_due'], label: 'Final payment', share: '20%' },
    ];
    explicitSchedule = flatStages.flatMap((stage,index) => {
      const raw = firstCandidate(layers, stage.names);
      const object = asRecord(raw);
      const amount = numberFromAmount(firstValue(object.amount, object.amountDue, object.amount_due, raw));
      if (!amount) return [];
      const due = asText(firstValue(object.dueDate, object.due_date, object.due, firstCandidate(layers, stage.due), '—'));
      const share = asText(firstValue(object.share, object.percent, object.percentage, firstCandidate(layers, [`${stage.names[0]}Share`, `${stage.names[0]}_share`],), stage.share));
      return [{ stageNumber:index+1,label:stage.label,amount,due,stage:stage.label,dueDate:due,share,gross:0,discount:0,amountDue:amount,ifLateAmount:0 }];
    });
  }
  const explicitPaymentTotal = numberFromAmount(firstValue(payload.total, quote.total, payload.amountDue));
  const scheduleSum = explicitSchedule.reduce((sum, item) => sum + item.amount, 0);
  if (totalPayable === 0 && scheduleSum > 0) totalPayable = scheduleSum;
  if (grossSubtotal === 0 && totalPayable > 0) grossSubtotal = totalPayable + discountAmount;
  if (enrolledCourses.length === 1) enrolledCourses[0].rate = grossSubtotal || enrolledCourses[0].rate;
  if (enrolledCourses.length > 1 && !courseSum && grossSubtotal > 0) enrolledCourses.forEach(course => { course.rate = Math.round(grossSubtotal / enrolledCourses.length * 100) / 100; });
  const paymentTotal = totalPayable || explicitPaymentTotal || (explicitSchedule.length ? scheduleSum : undefined);
  const planKeywords = `${extractedPaymentPlanTitle} ${collectStrings(payload).join(' ')}`.toLowerCase();
  let paymentSchedule = explicitSchedule;
  if (paymentSchedule.length === 0 && paymentTotal !== undefined && paymentTotal > 0) {
    const total = paymentTotal;
    const isFullPayment = /full payment|one[- ]time|100\s*%|pay in full|lump sum/.test(planKeywords);
    if (isFullPayment) {
      paymentSchedule = [{ stageNumber:1,label:'100% full payment',amount:total,due:'at enrollment',stage:'Full payment',dueDate:'at enrollment',share:'100%',gross:0,discount:0,amountDue:total,ifLateAmount:0 }];
    } else if (/two halves|two payments|2 payments|50\s*%\s*(?:and|then|,)\s*50\s*%/.test(planKeywords)) {
      const half = Math.round(total / 2 * 100) / 100;
      paymentSchedule = [
        { stageNumber:1,label:'50% first half',amount:half,due:'at enrollment',stage:'50% first half',dueDate:'at enrollment',share:'50%',gross:0,discount:0,amountDue:half,ifLateAmount:0 },
        { stageNumber:2,label:'50% second half',amount:Math.round((total-half)*100)/100,due:'Second payment',stage:'50% second half',dueDate:'Second payment',share:'50%',gross:0,discount:0,amountDue:Math.round((total-half)*100)/100,ifLateAmount:0 },
      ];
    } else {
      const down = Math.round(total * 0.5 * 100) / 100;
      const mid = Math.round(total * 0.3 * 100) / 100;
      paymentSchedule = [
        { stageNumber:1,label:'50% down',amount:down,due:'at enrollment',stage:'50% down',dueDate:'at enrollment',share:'50%',gross:0,discount:0,amountDue:down,ifLateAmount:0 },
        { stageNumber:2,label:'30% mid-term',amount:mid,due:'Mid-term (Before session 6)',stage:'30% mid-term',dueDate:'Mid-term (Before session 6)',share:'30%',gross:0,discount:0,amountDue:mid,ifLateAmount:0 },
        { stageNumber:3,label:'20% final',amount:Math.round((total-down-mid)*100)/100,due:'Final (Before session 8)',stage:'20% final',dueDate:'Final (Before session 8)',share:'20%',gross:0,discount:0,amountDue:Math.round((total-down-mid)*100)/100,ifLateAmount:0 },
      ];
    }
  }
  paymentSchedule = paymentSchedule.map(item => {
    const shareNumber = Number(String(item.share || '').replace('%', '').trim());
    const ratio = Number.isFinite(shareNumber) && shareNumber > 0 ? (shareNumber > 1 ? shareNumber / 100 : shareNumber) : (totalPayable > 0 ? item.amount / totalPayable : 0);
    const money = (value: number) => Math.round(value * 100) / 100;
    const amountDue = item.amount > 0 ? item.amount : money(totalPayable * ratio);
    return { ...item, stage: item.stage || item.label, dueDate: item.dueDate || item.due, share: item.share || `${Math.round(ratio * 100)}%`, gross: money(grossSubtotal * ratio), discount: money(discountAmount * ratio), amountDue, ifLateAmount: money(amountDue * 1.03) };
  });
  if (!scheduleSummary && sessionDates.length) {
    const firstDate = new Date(sessionDates[0]); const lastDate = new Date(sessionDates[sessionDates.length - 1]);
    const dateLabel = (date: Date) => Number.isNaN(date.getTime()) ? '' : safeDateFormat(date, { month: 'short', day: 'numeric', year: 'numeric' }, 'en-US', '');
    const count = numberFromAmount(firstValue(payload.sessionCount, payload.totalSessions, payload.numberOfSessions)) || sessionDates.length;
    const hours = asText(firstValue(payload.hoursPerSession, payload.sessionHours, payload.durationHours));
    const time = asText(firstValue(payload.classTime, payload.sessionTime, payload.time));
    scheduleSummary = `${count} sessions · ${dateLabel(firstDate)}${dateLabel(lastDate) ? ` → ${dateLabel(lastDate)}` : ''}${hours ? ` · ${hours} hrs each` : ''}${time ? ` · ${time}` : ''}`;
  }
  const paymentCadence = extractedPaymentPlanTitle.trim().toLowerCase();
  const paymentPlanTitle = /^(?:installments?|installment plan)$/.test(paymentCadence) ? 'Installment plan'
    : /^(?:full|full payment)$/.test(paymentCadence) ? 'Full payment'
      : extractedPaymentPlanTitle || (paymentSchedule.length > 1 ? 'Installment plan' : paymentTotal && paymentTotal > 0 ? 'Full payment' : '');
  const declaredSavings = numberFromAmount(payload.savings);
  const discounts = quoteLines.reduce((sum, line) => {
    const amount = numberFromAmount(line.price);
    return amount !== undefined && amount < 0 ? sum + Math.abs(amount) : sum;
  }, 0);
  const savingsAmount = declaredSavings && declaredSavings > 0 ? declaredSavings : discounts;
  const savingsLabel = savingsAmount > 0 ? `You save ₱${savingsAmount.toLocaleString()}` : '';

  const normalizedEnrollmentKeys = new Set(['grosssubtotal', 'gross_subtotal', 'discountamount', 'discount_amount', 'discountlabel', 'discount_label', 'totalpayable', 'total_payable', 'rate', 'courses', 'starts', 'learningmode', 'studentemail', 'student_email']);
  const reportExtraFieldOmissions = new Set(['courses','paymentschedule','quote','initialemail','lines','items','legacy','testdrive','form','formtype','consentaccepted','agreementsaccepted','siblings','termid','planid','paymentplanid','discountslist','planinstalments','installments','submittedat','appid','appsource','sourceemail','referenceid','agebracket','earlybird','earlybirdpercent','earlybird_percent','legacy','sibling','bringafriend','bring_a_friend','promo','grosssubtotal','discountamount','discountlabel','totalpayable','debug','metadata','trace','internal']);
  const extraFields = Object.entries(payload)
    .filter(([key, value]) => {
      const compactKey = key.toLowerCase().replace(/[\s_-]/g, '');
      if (reportExtraFieldOmissions.has(compactKey) || /(?:debug|internal|trace)/i.test(compactKey)) return false;
      if (compactKey === 'consentaccepted' && agreementsAccepted.length > 0) return false;
      if (typeof value === 'string' && /^[\[{]/.test(value.trim())) return false;
      return !MAPPED_KEYS.has(key.toLowerCase()) && (!(isCsdaTerm2027 || isHomeschoolAds) || !normalizedEnrollmentKeys.has(key.toLowerCase())) && ['string', 'number', 'boolean'].includes(typeof value) && String(value).trim() !== '' && String(value).trim() !== '—';
    })
    .map(([key, value]) => ({ key, label: titleCase(key), value: value as string | number | boolean }));
  const rawAgeGrade = asText(firstValue(payload.ageBracket, payload.age_bracket, payload.gradeLevel, payload.grade_level, payload.grade, age));
  const rawProgram = asText(firstValue(specializedPlan, payload.program, payload.course, payload.track, planLabel));
  const cleanProgram = rawProgram && !/^[\[{]/.test(rawProgram.trim()) ? splitPlanCourse(rawProgram).course.replace(/\s*[-–—]\s*(?:early bird|legacy|sibling|promo).*$/i, '').trim() : '';
  const rawPromo = asText(firstValue(payload.discountLabel, payload.discount_label, payload.promoName, payload.promo_name, payload.promo, detectedPromoLabel, promoFlagNames.length ? promoFlagNames[0] : '', discountAmount > 0 ? discountLabel : ''));
  const promoText = /early.?bird/i.test(`${rawPromo} ${promoFromPlan}`) ? 'Early Bird'
    : /legacy/i.test(rawPromo) ? 'Legacy Discount'
      : /sibling/i.test(rawPromo) ? 'Sibling Discount'
        : /bring.?a.?friend/i.test(rawPromo) ? 'Bring a Friend Discount'
          : rawPromo && !/^(?:none|false|true|promo|discount)$/i.test(rawPromo) ? titleCase(rawPromo.replace(/[_-]+/g, ' ')) : '';
  const paymentRaw = asText(firstValue(extractedPaymentPlanTitle, payload.planInstalments, payload.plan_instalments, payload.installments, payload.paymentPlanId, payload.payment_plan_id)).toLowerCase();
  const paymentPlanOption = /^(?:three|3|installments?|three installments?)$/.test(paymentRaw) || paymentSchedule.length >= 3 ? '3 Installments (50% / 30% / 20%)'
    : /^(?:two|2|two installments?)$/.test(paymentRaw) || paymentSchedule.length === 2 ? '2 Installments (50% / 50%)'
      : /^(?:full|one|1|full payment)$/.test(paymentRaw) || /full payment/i.test(paymentRaw) ? 'Full Payment (100%)'
        : extractedPaymentPlanTitle ? titleCase(extractedPaymentPlanTitle) : '';
  const scheduleParts = [scheduleSummary && !/^(?:installments?|full|full payment)$/i.test(scheduleSummary.trim()) ? scheduleSummary : '', sessionDates[0] ? `Starts ${safeDateFormat(sessionDates[0], { month: 'short', day: 'numeric', year: 'numeric' }, 'en-US', '')}` : ''].filter(Boolean);
  const selectedOptions = [
    { label: 'Program / Course', value: cleanProgram },
    { label: 'Learning Mode', value: modeLabel },
    { label: 'Age / Grade Level', value: rawAgeGrade },
    { label: 'Class Schedule', value: scheduleParts.join(' · ') },
    { label: 'Promo / Discount', value: promoText },
    { label: 'Payment Plan', value: paymentPlanOption },
  ].filter((item) => item.value.trim());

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
    selectedOptions,
  };
}
