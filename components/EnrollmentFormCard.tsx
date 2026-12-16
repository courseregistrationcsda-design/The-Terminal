import type { ParsedSubmissionDetails } from '@/lib/parseSubmission';

type EnrollmentFormCardProps = {
  details: ParsedSubmissionDetails;
  appName: string;
  receivedAt: string;
};

function quoteValue(value: string | number | undefined) {
  if (value === undefined || value === '') return '—';
  const numeric = typeof value === 'number' ? value : Number(String(value).replace(/[₱,\s]/g, ''));
  return Number.isFinite(numeric) ? `₱${numeric.toLocaleString()}` : String(value);
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="enrollment-detail-row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export default function EnrollmentFormCard({ details, appName, receivedAt }: EnrollmentFormCardProps) {
  const programLabels = new Set(['plan', 'program', 'term', 'payment option']);
  const programLines = details.quoteLines.filter((line) => programLabels.has(line.label.toLowerCase()));
  const itemLines = details.quoteLines.filter((line) => !programLabels.has(line.label.toLowerCase()) && line.label.toLowerCase() !== 'total');
  const explicitTotal = details.quoteLines.find((line) => line.label.toLowerCase() === 'total');
  const paymentMode = details.extraFields.find((field) => /payment\s*mode/i.test(field.label));
  const numericItems = itemLines.map((line) => typeof line.price === 'number' ? line.price : Number(String(line.price ?? '').replace(/[₱,\s]/g, ''))).filter(Number.isFinite);
  const computedTotal = explicitTotal?.price ?? (numericItems.length ? numericItems.reduce((sum, price) => sum + price, 0) : undefined);
  const showPayment = details.quoteLines.length > 0 || paymentMode !== undefined;
  const subject = details.clientName || details.clientEmail || '—';

  return (
    <article className="enrollment-form-card">
      <header className="enrollment-form-brand-header">
        <div>Cordillera School of Digital Arts</div>
        <p>{appName} · Official Enrollment / Inquiry Form</p>
      </header>
      <div className="enrollment-form-body">
        <div className="enrollment-form-summary">
          <h3>New {details.submissionType} — {subject}</h3>
          <p>Reference: {details.referenceId || '—'} · Received {receivedAt}</p>
        </div>
        <dl className="enrollment-form-rows">
          <DetailRow label="Student / Applicant">{details.clientName || '—'}</DetailRow>
          {(details.age || details.grade) && (
            <DetailRow label="Age & Grade">
              {[details.age ? `Age: ${details.age}` : '', details.grade ? `Grade: ${details.grade}` : ''].filter(Boolean).join(' · ')}
            </DetailRow>
          )}
          <DetailRow label="Email">{details.clientEmail || '—'}</DetailRow>
          <DetailRow label="Phone">{details.clientPhone || '—'}</DetailRow>
          {programLines.length > 0 && (
            <DetailRow label="Program / Plan">
              {programLines.map((line) => line.price ? String(line.price) : line.label).join(' · ')}
            </DetailRow>
          )}
        </dl>

        {showPayment && (
          <section className="enrollment-payment-section">
            <h4>Payment & Quote Breakdown</h4>
            <dl className="enrollment-form-rows">
              {paymentMode && <DetailRow label="Payment Mode">{String(paymentMode.value)}</DetailRow>}
              {itemLines.map((line) => (
                <DetailRow key={line.id} label={line.label}>{quoteValue(line.price)}</DetailRow>
              ))}
              {computedTotal !== undefined && (
                <div className="enrollment-total-row"><dt>Total</dt><dd>{quoteValue(computedTotal)}</dd></div>
              )}
            </dl>
          </section>
        )}

        {details.extraFields.length > 0 && (
          <section className="enrollment-extra-section">
            <h4>Course-Specific Details</h4>
            <dl className="enrollment-form-rows">
              {details.extraFields.map((field) => (
                <DetailRow key={field.key} label={field.label}>{String(field.value)}</DetailRow>
              ))}
            </dl>
          </section>
        )}

        {details.notes && <div className="enrollment-applicant-notes"><strong>Applicant Notes</strong><p>{details.notes}</p></div>}
      </div>
    </article>
  );
}
