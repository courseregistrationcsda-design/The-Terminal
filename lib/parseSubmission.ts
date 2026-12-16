export type SubmissionDetailLine = {
  id: string;
  label: string;
  price?: string | number;
};

export type SubmissionExtraField = {
  key: string;
  label: string;
  value: string | number | boolean;
};

export type ParsedSubmissionDetails = {
  clientEmail: string;
  clientPhone: string;
  clientName: string;
  referenceId: string;
  appSource: string;
  submissionType: string;
  age: string;
  grade: string;
  notes: string;
  quoteLines: SubmissionDetailLine[];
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

function titleCase(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

const MAPPED_KEYS = new Set([
  'email', 'clientemail', 'client_email', 'parentemail', 'parent_email',
  'phone', 'clientphone', 'client_phone', 'contactnumber', 'mobile',
  'studentname', 'student_name', 'clientname', 'client_name', 'fullname', 'full_name', 'name', 'parentname', 'parent_name',
  'referenceid', 'reference_id', 'reference', 'ref', 'source', 'appsource', 'app_source',
  'submissiontype', 'submission_type', 'type', 'age', 'studentage', 'student_age', 'grade', 'gradelevel', 'grade_level',
  'notes', 'message', 'remarks', 'quote', 'plan', 'program', 'term', 'paymentoption', 'payment_option', 'total',
  'id', 'created_at', 'updated_at', 'timestamp', 'submitted_at', 'raw_payload', 'app_id', 'user_agent', 'metadata',
]);

export function parseSubmissionDetails(submission: Record<string, unknown>): ParsedSubmissionDetails {
  const payload = readPayload(submission.raw_payload);
  const quote = asRecord(payload.quote);
  const clientEmail = asText(firstValue(
    submission.client_email, submission.email, submission.contact_email,
    payload.email, payload.clientEmail, payload.parentEmail, payload.parent_email,
  ));
  const clientPhone = asText(firstValue(
    submission.client_phone, submission.phone, submission.contact_phone,
    payload.phone, payload.clientPhone, payload.contactNumber, payload.mobile,
  ));
  const clientName = asText(firstValue(
    submission.client_name, submission.name, submission.full_name, submission.parent_name,
    payload.studentName, payload.student_name, payload.clientName, payload.fullName, payload.name, payload.parentName,
  ));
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
  const total = asPrice(firstValue(quote.total, payload.total));
  if (total !== undefined && total !== '' && !quoteLines.some((line) => line.label.toLowerCase() === 'total')) {
    quoteLines.push({ id: 'quote-total', label: 'Total', price: total });
  }

  const extraFields = Object.entries(payload)
    .filter(([key, value]) => !MAPPED_KEYS.has(key.toLowerCase()) && ['string', 'number', 'boolean'].includes(typeof value))
    .map(([key, value]) => ({ key, label: titleCase(key), value: value as string | number | boolean }));

  return {
    clientEmail,
    clientPhone,
    clientName,
    referenceId,
    appSource,
    submissionType,
    age,
    grade,
    notes,
    quoteLines,
    extraFields,
  };
}
