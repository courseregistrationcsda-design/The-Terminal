export type TriageReplyTemplateId = 'bank-details' | 'slot-orientation' | 'missing-info' | 'follow-up';

export type TriageReplyTemplate = {
  id: TriageReplyTemplateId;
  label: string;
  createMessage: (applicantName: string, courseName: string, referenceId: string) => string;
};

export type PhilippineMobileContact = {
  display: string;
  e164: string;
  telHref: string;
  viberHref: string;
};

function greetingName(applicantName: string) {
  return applicantName.trim().split(/\s+/)[0] || 'Applicant';
}

function applicationContext(courseName: string, referenceId: string) {
  const course = courseName.trim() || 'your selected CSDA program';
  const reference = referenceId.trim() ? `Reference ${referenceId.trim()}` : 'your application';
  return { course, reference };
}

export const TRIAGE_REPLY_TEMPLATES: TriageReplyTemplate[] = [
  {
    id: 'bank-details',
    label: 'Send Bank Details',
    createMessage: (applicantName, courseName, referenceId) => {
      const name = greetingName(applicantName);
      const { course, reference } = applicationContext(courseName, referenceId);
      return `Hello ${name},\n\nFor your ${course} enrollment (${reference}), you may deposit your tuition to the CSDA Security Bank account:\n\nAccount name: Cordillera School of Digital Arts, Inc.\nAccount number: 0000007820893\n\nAfter depositing, please reply to this same email thread with a clear photo of your deposit slip so our registrar can verify your payment.\n\nBest regards,\nCSDA Registrar Team`;
    },
  },
  {
    id: 'slot-orientation',
    label: 'Confirm Slot & Orientation',
    createMessage: (applicantName, courseName, referenceId) => {
      const name = greetingName(applicantName);
      const { course, reference } = applicationContext(courseName, referenceId);
      return `Hello ${name},\n\nWe are pleased to confirm your enrollment slot for ${course} (${reference}) at Cordillera School of Digital Arts in Baguio City. Our team will share your orientation schedule and next steps before classes begin.\n\nPlease reply to this email if you need any assistance.\n\nBest regards,\nCSDA Registrar Team`;
    },
  },
  {
    id: 'missing-info',
    label: 'Request Missing Info',
    createMessage: (applicantName, courseName, referenceId) => {
      const name = greetingName(applicantName);
      const { course, reference } = applicationContext(courseName, referenceId);
      return `Hello ${name},\n\nWe are reviewing your ${course} application (${reference}). To complete your file, please reply with any item that is still missing: a valid ID, a portfolio link, or guardian contact details. If you have already sent an item, please let us know and we will check again.\n\nThank you,\nCSDA Registrar Team`;
    },
  },
  {
    id: 'follow-up',
    label: 'Follow-Up Check-In',
    createMessage: (applicantName, courseName, referenceId) => {
      const name = greetingName(applicantName);
      const { course, reference } = applicationContext(courseName, referenceId);
      return `Hello ${name},\n\nWe are checking in about your ${course} application (${reference}). Do you have any questions about class schedules or tuition installments? We are happy to help with the next steps.\n\nWarm regards,\nCSDA Registrar Team`;
    },
  },
];

export function normalizePhilippineMobile(value: unknown): PhilippineMobileContact | null {
  let digits = String(value ?? '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('63')) digits = digits.slice(2);
  if (digits.startsWith('0')) digits = digits.slice(1);
  if (!/^9\d{9}$/.test(digits)) return null;

  const local = `0${digits}`;
  const e164 = `+63${digits}`;
  return {
    display: `${local.slice(0, 4)}-${local.slice(4, 7)}-${local.slice(7)}`,
    e164,
    telHref: `tel:${e164}`,
    viberHref: `viber://chat?number=${encodeURIComponent(e164)}`,
  };
}
