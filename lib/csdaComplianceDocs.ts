'use server';

import { cookies } from 'next/headers';
import { REGISTRAR_SESSION_COOKIE, verifyRegistrarSession } from '@/lib/registrarSession';
import type { ComplianceDocument } from '@/lib/csdaComplianceTypes';

/**
 * CSDA's in-app compliance pack. These are operational working documents, not
 * NPC-issued forms or a substitute for review by CSDA's designated DPO/counsel.
 * Confirm bracketed owners, contact details, vendors, retention periods and
 * implementation facts before adopting or externally distributing a document.
 */
const CSDA_COMPLIANCE_DOCS: ComplianceDocument[] = [
  {
    id: 'privacy-notice',
    number: '01',
    title: 'Student & Applicant Privacy Notice and Data Consent Form',
    shortTitle: 'Privacy Notice & Consent',
    subtitle: 'Cordillera School of Digital Arts (CSDA) · Baguio City, Philippines',
    authority: 'Republic Act No. 10173 · Data Privacy Act of 2012 and its Implementing Rules and Regulations',
    version: 'CSDA working copy · 1.0',
    updated: '18 December 2026',
    classification: 'Student / applicant-facing',
    summary: 'Explains how CSDA handles application, enrollment, payment-verification and communications data, and provides a separate, optional marketing choice.',
    sections: [
      { kind: 'callout', title: 'Before issuing this notice', text: 'This is a CSDA operational template, not a form issued or approved by the National Privacy Commission (NPC). The school must verify its actual processing, lawful bases, processors, retention schedule and designated Data Protection Officer (DPO) contact, then approve the final version before giving it to applicants or students. A consent checkbox does not replace another lawful basis where processing is necessary for a contract or required by law.' },
      { kind: 'paragraph', title: '1. Who is responsible for your data?', text: [
        'Cordillera School of Digital Arts (CSDA), Baguio City, Philippines, is the personal information controller for the school activities described here, subject to confirmation of the legal entity that operates each program. CSDA decides why and how these records are used and remains accountable when it engages a personal information processor.',
        'Privacy inquiries: courseregistration.csda@gmail.com. DPO name, direct contact details and any alternate complaint channel: [CSDA must insert and verify the designated DPO details before publication]. You may also raise a concern with the National Privacy Commission (privacy.gov.ph).'
      ] },
      { kind: 'paragraph', title: '2. What information may be collected?', text: [
        'Depending on your application, enrollment and payment interactions, CSDA may process the following information. Only information reasonably needed for the stated purpose should be requested.'
      ] },
      { kind: 'table', title: 'Information and why it is used', table: {
        headers: ['Information category', 'Examples / purpose'],
        rows: [
          ['Identity and contact', 'Name, email address, telephone number and information you provide to identify or contact you about an application or enrollment.'],
          ['Application and enrollment', 'Program or term selected, application answers, enrollment status, course or schedule details, and communications needed to administer the service.'],
          ['Payment and accounting references', 'Payment amount, date, method, bank or transaction reference, and receipts or deposit evidence supplied for verification, reconciliation and accounting. CSDA does not request raw card numbers in The Terminal.'],
          ['Verification and supporting media', 'A receipt, supporting image or registrar verification selfie where the applicable workflow requires it. These records can be sensitive in context and should be access-restricted.'],
          ['Correspondence and preference', 'Messages, email replies, consent or opt-out choices, and contact history needed to answer a request or respect your communication preference.'],
          ['Security and audit records', 'Account or session events, record status changes and administrator notes needed to protect the workspace, investigate errors and maintain an accountability trail.']
        ]
      } },
      { kind: 'paragraph', title: '3. Purposes and lawful bases', text: [
        'CSDA uses data only for specific, declared purposes and applies the appropriate lawful basis to each activity. Depending on the facts, a basis may include steps requested before entering a contract, performance of an enrollment or education-service agreement, compliance with a legal obligation, legitimate interests assessed against your rights, or your freely given consent for a genuinely optional activity.',
        'Application and enrollment information is used to assess and administer the requested service, communicate decisions and coordinate schedules. Payment evidence and transaction references are used to verify and reconcile payments, respond to disputes and meet applicable accounting obligations. Contact details are used for service notices and replies. Security records and verification evidence are used to prevent misuse, detect discrepancies and investigate incidents. Optional promotional email is separate from essential service communications and may be sent only after CSDA has a recorded affirmative opt-in for that person. The Terminal’s audience tool tracks unsubscribe status but does not validate or store each contact’s original opt-in; staff must verify and retain consent evidence separately before importing or sending to an audience. If individual proof cannot be confirmed, exclude that address from promotional campaigns.'
      ] },
      { kind: 'callout', title: 'No bundled consent', text: 'Refusing optional marketing consent must not prevent an application, enrollment or service that does not need that consent. Where CSDA relies on consent, you may withdraw it for future processing without affecting the lawfulness of processing already carried out or another lawful basis that applies.' },
      { kind: 'paragraph', title: '4. Whether providing information is required', text: [
        'Some fields are necessary to respond to an application, administer enrollment or verify a payment. CSDA will identify required fields at collection where practicable. If required information is not provided, CSDA may be unable to complete the requested step. Optional information and optional promotional consent are not required for enrollment unless a specific legal or service requirement is explained to you.'
      ] },
      { kind: 'paragraph', title: '5. Who may receive the information?', text: [
        'Access is limited to authorized CSDA registrars and personnel who need the information for their assigned duties. CSDA may use contracted service providers for hosting, database, email, payment processing or communications, and may disclose information to a competent authority when required by law. Before relying on a vendor, CSDA must confirm the current provider, role, contract, security commitments, data location and any cross-border transfer safeguards. Providers must be given only the information needed to perform their service and must not use it for their own unrelated purposes.',
        'CSDA does not sell student or applicant personal information. A disclosure to a bank, payment channel, adviser or other recipient must be limited to what is necessary and covered by an applicable lawful basis and appropriate safeguards.'
      ] },
      { kind: 'paragraph', title: '6. Retention and secure disposal', text: [
        'CSDA keeps records only as long as necessary for the declared purpose, applicable legal and accounting requirements, dispute handling and security accountability. The final retention schedule is maintained by CSDA and must identify the record type, retention trigger, period, accountable owner and secure disposal method. There is no single fixed period stated in this template; do not retain a record indefinitely merely because it is convenient.',
        'When a record is no longer required and no legal hold applies, CSDA will securely delete, anonymize or destroy it and will require relevant processors to do likewise, subject to verified backup and recovery procedures.'
      ] },
      { kind: 'paragraph', title: '7. Security and confidentiality', text: [
        'CSDA applies organizational, physical and technical safeguards appropriate to the nature and volume of the information and the risks of processing. Access should be role-limited, credentials kept confidential, devices protected, transfers restricted, changes traceable and suspected incidents reported immediately. A privacy notice cannot guarantee that every risk is eliminated; report suspected exposure promptly using the privacy contact above.'
      ] },
      { kind: 'paragraph', title: '8. Your data privacy rights', text: [
        'Subject to the Data Privacy Act, its IRR and applicable exceptions, you may ask to be informed about processing; request access to or a copy of your personal data; request correction of inaccurate or incomplete data; object to processing or withdraw consent where consent is the basis; request erasure or blocking where the law permits; request data portability where applicable; be indemnified for damages caused by inaccurate, incomplete, outdated, false, unlawfully obtained or unauthorized use of data; and lodge a complaint with the NPC.',
        'Send a request to courseregistration.csda@gmail.com with enough information for CSDA to locate the record and verify your identity safely. Do not send passwords, full card numbers or unnecessary sensitive information. CSDA may ask for proportionate identity verification and will respond within the period required by law. Some requests may be limited by a legal obligation, another person’s rights or a lawful retention requirement; CSDA will explain any applicable limitation.'
      ] },
      { kind: 'paragraph', title: '9. Updates and questions', text: [
        'CSDA may revise this notice when its processing changes or the law requires an update. The current approved version and effective date should be provided at or before collection. For questions or concerns, contact courseregistration.csda@gmail.com or the DPO using the verified contact details published by CSDA.'
      ] },
      { kind: 'signoff', title: '10. Acknowledgment and separate optional choices', roles: [
        'Applicant / student full name: ______________________________________________',
        'Parent or legal guardian name (if applicable): _________________________________',
        'Relationship to applicant / student: __________________________________________',
        'Program / term: __________________________   Date: __________________________',
        'I acknowledge that I received and read this notice. I understand the purposes, categories, recipients, retention approach and rights described above. This acknowledgment is not a waiver of my rights.',
        'Signature of applicant / student: __________________________   Date: ____________',
        'Signature of parent / legal guardian (if applicable): __________   Date: ____________'
      ] },
      { kind: 'bullets', title: 'Optional promotional email consent — choose separately', items: [
        '☐ YES. I freely agree to receive optional CSDA promotional news, offers and campaign emails at the email address I provided. I understand that this choice is optional and I may withdraw it at any time using the Unsubscribe link in a CSDA promotional email or by contacting courseregistration.csda@gmail.com.',
        '☐ NO. I do not agree to receive optional promotional email. This choice does not affect service or enrollment communications that are needed for my request.'
      ] },
      { kind: 'paragraph', title: 'For staff: record and honor the choice', text: [
        'Record the consent version, date, collection method, address and affirmative choice outside the campaign audience import; do not pre-tick consent. The audience tool does not enforce affirmative consent. Before each promotional campaign, reconcile its audience against this consent register and exclude anyone without evidence. Apply link-based and direct opt-outs promptly to every relevant audience and retain only the minimal suppression record needed to avoid sending further promotions. A reply such as STOP is not automatically synchronized to the suppression list; staff must process a received opt-out request immediately before the next send and must not represent it as automatically handled.'
      ] }
    ]
  },
  {
    id: 'pia-report',
    number: '02',
    title: 'Internal Privacy Impact Assessment (PIA) Report — The Terminal',
    shortTitle: 'Internal PIA Report',
    subtitle: 'Cordillera School of Digital Arts (CSDA) · Registrar operations workspace',
    authority: 'RA 10173 · Implementing Rules and Regulations, Rule VI (Security of Personal Data)',
    version: 'Internal working assessment · 1.0',
    updated: '18 December 2026',
    classification: 'Internal · restricted to authorized staff and auditors',
    summary: 'Documents the purpose, information flows, proportionality, risks, safeguards and treatment actions for the registrar workspace. It deliberately distinguishes known application behavior from controls that still require evidence.',
    sections: [
      { kind: 'callout', title: 'Assessment status and limitations', text: 'This is a structured working PIA, not a certification of compliance or a substitute for a CSDA risk assessment signed by the designated DPO. Confirm the production configuration, lawful bases, vendor contracts, cross-border transfers, retention periods, user roles, backup lifecycle and test evidence before approval. Unknown facts are recorded as validation actions rather than assumed controls.' },
      { kind: 'table', title: 'Document control', table: {
        headers: ['Field', 'Assessment record'],
        rows: [
          ['Processing activity', 'The Terminal — registrar intake, enrollment review, payment verification, operational communications, security and audit.'],
          ['Personal information controller', 'Cordillera School of Digital Arts (CSDA), Baguio City, subject to confirmation of the contracting/legal entity for each program.'],
          ['System owner / business owner', '[Name and role to be assigned by CSDA].'],
          ['DPO / reviewer', '[Insert designated DPO name, contact and review date].'],
          ['Assessment boundary', 'The Terminal application, its configured hosting/database/email/payment-related integrations, authorized users, backups and exports. External school workflows not connected to the workspace are out of scope unless linked.'],
          ['Review triggers', 'New data category or purpose; new processor or transfer; material security incident; major application change; changed retention period; or at least annual review.']
        ]
      } },
      { kind: 'paragraph', title: '1. Processing description and necessity', text: [
        'The Terminal supports CSDA registrars with submissions, status review, registrar notes, payment evidence and references, applicant communications, campaign preferences and operational audit. It may process identity and contact details, enrollment information, payment records and supporting media including verification selfies where a specific workflow requires them. The application includes an Operations workspace with governance materials and backup controls.',
        'The business need is to receive and administer applications, verify payment claims, communicate about requested services, manage records and investigate irregularities. Each field and image must be justified against that need. Collecting a selfie or a copy of a payment document should be avoided when a less intrusive verification method is reasonably sufficient. Marketing audiences must be restricted to documented opt-ins and kept separate from necessary service messages.'
      ] },
      { kind: 'table', title: '2. Data-flow and inventory register', table: {
        headers: ['Stage / asset', 'Data and purpose', 'Access / validation required'],
        rows: [
          ['Collection and intake', 'Applicant-provided identity, contact, application and payment-reference fields; supporting materials; used to receive and route requests.', 'Verify every intake source, required field, privacy notice display, lawful basis, transport protection, spam/rate limits and the actual `/api/catch` authentication configuration.'],
          ['Registrar workspace', 'Submission details, status, notes, search and follow-up information; used to assess and administer the requested service.', 'Confirm role matrix, least privilege, account lifecycle, administrator list, MFA availability, audit coverage and whether note fields can hold unnecessary sensitive data.'],
          ['Payment verification', 'Amounts, dates, methods, transaction references, receipts and verification media; used to reconcile claims and prevent error or fraud.', 'Restrict access, redact irrelevant account details, define when proof is required, prohibit collection of raw card data, and document secure disposal.'],
          ['Email and campaign tools', 'Contact address, correspondence, consent/opt-out status and campaign content; used for replies and separate opt-in promotions.', 'Verify mail providers, data locations, account security, reply/STOP suppression synchronization, delivery logs and retention.'],
          ['Hosting, database and integrations', 'Application data, credentials/secrets, logs and backups; used to operate, store, transmit and recover records.', 'Confirm actual provider roles and regions, data-processing terms, access logs, encryption settings, backup schedule/retention, recovery tests, subprocessors and transfer safeguards.'],
          ['Export and backup', 'CSV data and associated media included in a time-limited backup link; used for authorized recovery or portability.', 'Verify recipient authentication, link expiration and one-time behavior, export scope, audit event, storage/access controls and secure deletion after download/expiry.']
        ]
      } },
      { kind: 'paragraph', title: '3. Lawfulness, fairness, transparency and proportionality', text: [
        'Before processing, CSDA must map each purpose to a lawful basis under the Act and IRR and provide the corresponding notice. Processing necessary to respond to or perform an enrollment service should not be disguised as consent. Optional promotional activity requires a separate, affirmative and demonstrable choice, a working opt-out and suppression controls. If a child or a person lacking capacity is involved, verify applicable guardian and child-protection requirements and use age-appropriate communication.',
        'Minimization actions: collect only fields necessary for the step; avoid raw card numbers; request verification images only when justified; restrict access to full images and payment evidence; avoid duplicating exports; and use aggregate or anonymized information for analytics whenever possible. Accuracy controls should allow staff to correct records and preserve a trace of material changes.'
      ] },
      { kind: 'table', title: '4. Risk register and treatment plan', table: {
        headers: ['Risk scenario', 'Impact / likelihood (initial)', 'Treatment and evidence required', 'Residual assessment'],
        rows: [
          ['Unauthorized account or session access exposes applicant records or selfies.', 'High / Medium', 'Enforce unique accounts, strong authentication and least privilege; revoke access promptly; test idle/logout and lockout behavior; monitor unusual access; maintain a tested incident runbook.', 'Medium only after controls are evidenced; DPO to reassess.'],
          ['Public or misconfigured intake endpoint enables bulk submission, tampering or disclosure.', 'High / Medium', 'Verify ingest-key protection, request validation, rate limits, origin behavior, secret rotation, alerting and negative/abuse tests. Never rely on a browser-visible secret.', 'Medium / unknown until production test evidence is attached.'],
          ['Payment proof, audit selfie or CSV backup link is copied, forwarded or retained too long.', 'High / Medium', 'Restrict access and exports, time-limit links, record access, redact extraneous data, set a retention schedule and test link revocation/deletion.', 'Medium / unknown pending configuration and deletion test.'],
          ['Campaign audience includes contacts without documented consent; the audience tool does not record or verify affirmative opt-in and reply-STOP is not automatically synchronized.', 'High / Medium', 'Do not send promotions until staff reconcile each address to dated affirmative-consent evidence and a current suppression list. Use the embedded unsubscribe link, process direct/reply opt-outs manually before subsequent sends, and verify campaign output before release. Confirm any campaign footer promise matches the actual handling process.', 'High until the manual consent/suppression controls are evidenced; DPO to approve before campaigns resume.'],
          ['Processor compromise, insecure transfer or unreviewed cross-border processing.', 'High / Low–Medium', 'Maintain an up-to-date processor/subprocessor register, written processing terms, security review, region and transfer assessment, breach escalation clauses and exit/deletion plan.', 'Unknown until contracts and locations are reviewed.'],
          ['Incomplete logs or unclear incident ownership delays containment and statutory notice.', 'High / Medium', 'Appoint an incident lead and alternate, test a 72-hour tabletop exercise, preserve evidence, define decision authority and maintain NPC/data-subject notice templates.', 'Medium after a successful drill and signed roster.']
        ]
      } },
      { kind: 'paragraph', title: '5. Safeguards mapped to the IRR', text: [
        'Rule VI calls for reasonable and appropriate organizational, physical and technical safeguards, taking into account the nature of the personal data, risks of processing, size and complexity of the organization, current privacy best practices and cost of security. CSDA should maintain a documented security program, designate responsible personnel, manage access and credentials, secure physical and electronic environments, protect data in transit and at rest where appropriate, and review safeguards as risks change.',
        'Evidence folder to retain for audit: approved privacy notice and lawful-basis register; access/role review; processor agreements and transfer assessment; secure configuration review; backup and restore test; retention and disposal register; staff training and confidentiality acknowledgments; incident drill record; and approvals for risk acceptance.'
      ] },
      { kind: 'bullets', title: '6. Required actions before approval', items: [
        'Confirm the legal entity acting as PIC for CSDA programs and appoint a named DPO, incident lead and alternate with reliable after-hours contacts.',
        'Inventory current processors, subprocessors, data locations, transfer routes, contracts, security terms and breach-notice deadlines; resolve any missing agreements.',
        'Approve a record-by-record retention schedule and test deletion from live systems, exports, email, and backups, including any legal hold exception.',
        'Test authentication, access revocation, intake controls, encryption/configuration, logging, backup link expiry and restore procedures in production-like conditions.',
        'Review each collected field and image for necessity; remove or make optional anything not required; verify the privacy notice is presented before collection.',
        'Suspend promotional sends until every recipient can be matched to dated affirmative-consent evidence and an effective suppression list; confirm unsubscribe links and manually process any reply-based or direct opt-out before the next send.',
        'Run and document a breach tabletop exercise that measures discovery-to-escalation and notification readiness against the applicable 72-hour window.',
        'Obtain DPO, system-owner and school-management approval; record accepted residual risks, owner, due date and evidence reference.'
      ] },
      { kind: 'paragraph', title: '7. Monitoring, review and conclusion', text: [
        'This assessment is a point-in-time risk record and must be refreshed after a material system or purpose change, a processor change, a serious security incident, or a significant change in risk. Until the validation actions are completed, the identified residual risks remain open and this report must not be described as proof of complete compliance.',
        'Overall disposition: CONDITIONAL — continue only with the organization’s existing authorization and safeguards; close high-priority validation actions promptly. The designated DPO and system owner must determine whether any residual risk is acceptable and whether further mitigation or a processing change is required.'
      ] },
      { kind: 'signoff', title: '8. Review and approval record', roles: [
        'Prepared by (name / role): ______________________________   Date: ______________',
        'System owner (name / role): _____________________________   Date: ______________',
        'DPO review and recommendation: _________________________   Date: ______________',
        'School management approval / risk decision: ______________   Date: ______________',
        'Open actions register reference: _________________________   Next review: ________'
      ] }
    ]
  },
  {
    id: 'breach-manual',
    number: '03',
    title: '72-Hour Personal Data Breach & Incident Response Manual',
    shortTitle: '72-Hour Breach Manual',
    subtitle: 'Cordillera School of Digital Arts (CSDA) · The Terminal incident playbook',
    authority: 'NPC Circular No. 16-03 · Personal Data Breach Management',
    version: 'Operational working copy · 1.0',
    updated: '18 December 2026',
    classification: 'Internal · incident response',
    summary: 'A practical containment and notification playbook. The statutory clock is tied to knowledge or reasonable belief; do not wait for forensic certainty before escalating or making a required initial notification.',
    sections: [
      { kind: 'callout', title: 'Critical timing rule', text: 'When a notifiable breach is known or reasonably believed to have occurred, the PIC must notify the NPC within 72 hours. Affected data subjects must also be notified within the applicable 72-hour period when the breach is likely to create a real risk of serious harm. Use available information for the initial notice and supplement it. Do not wait for a complete investigation. The full breach report is due within five (5) days unless the NPC grants additional time.' },
      { kind: 'paragraph', title: '1. Purpose and scope', text: [
        'Use this manual for suspected or confirmed loss, unauthorized access, disclosure, alteration, destruction or unavailability of personal data processed by CSDA, including events involving The Terminal, registrar devices, exports, email accounts, payment evidence, verification images, hosting or service providers. A security alert or unsuccessful attack is still recorded and assessed even when the legal notification threshold is not met.',
        'CSDA, as the PIC, owns the notification decision even when an incident originates at a processor. Require every processor to alert CSDA immediately under its contract; do not allow a vendor investigation to consume the statutory response window.'
      ] },
      { kind: 'paragraph', title: '2. When notification is required', text: [
        'Assess the statutory conditions under NPC Circular 16-03 and the Data Privacy Act. Notification is generally required when all applicable conditions are met: the breach involves sensitive personal information or other information that may be used to enable identity fraud; there is reason to believe an unauthorized person acquired the information; and the PIC or NPC believes the acquisition is likely to give rise to a real risk of serious harm to an affected data subject. The DPO/incident lead must document the basis for the decision and promptly consult counsel where needed.',
        'Do not treat a low initial confidence as a reason to delay escalation. Where it is not yet clear whether the threshold is met, preserve the earliest knowledge/reasonable-belief timestamp, make a documented provisional assessment and reassess as facts develop. The Circular also identifies circumstances in which there must be no delay in NPC notification, including a breach involving at least 100 data subjects or disclosure of sensitive personal information that will harm or adversely affect a data subject.'
      ] },
      { kind: 'checklist', title: '3. Quick emergency lockdown — complete immediately', items: [
        'Contain access: disable or restrict affected accounts, revoke active sessions and exposed links, rotate compromised credentials/secrets through the approved owner, and isolate affected devices or integrations without destroying evidence.',
        'Preserve evidence: start an incident log; record discovery time, reporter, systems, actions and decision-makers; preserve relevant logs, messages and copies securely; do not alter or erase source evidence.',
        'Scope the exposure: identify affected systems, dates, data categories, likely recipients, number of people and whether data was accessed or acquired; mark unknowns for immediate follow-up.',
        'Escalate and start the clock: contact the DPO/incident lead and alternate immediately; record the earliest knowledge or reasonable-belief time; notify school management and counsel as appropriate; open the NPC/data-subject decision checklist.'
      ] },
      { kind: 'table', title: '4. Response timeline and accountability', table: {
        headers: ['Time from discovery / reasonable belief', 'Required actions', 'Accountable lead'],
        rows: [
          ['0–2 hours · contain and escalate', 'Report immediately to the incident lead and DPO. Record the earliest discovery/knowledge time. Preserve evidence. Contain compromised accounts, sessions, tokens, devices and links. Ask the processor to preserve logs and provide its incident facts. Do not delete evidence or make public statements.', 'Reporter + incident lead; technical owner executes containment.'],
          ['2–24 hours · assess and prepare', 'Build a timeline and affected-data inventory. Identify categories, approximate volume, data subjects, likely acquisition, safeguards, risks and jurisdictions. Determine whether the notification conditions are met. Prepare an initial NPC notice and a clear data-subject notice from known facts. Document uncertainties and owners.', 'DPO leads legal threshold assessment with system owner and counsel.'],
          ['24–48 hours · decide and validate', 'Review the threshold and evidence; confirm contact channels and assistance; assess whether a permitted delay or request to the NPC is appropriate. A request does not itself suspend the deadline—continue preparing and notifying unless the NPC grants the required relief in writing. Obtain management approval without creating a bottleneck.', 'DPO / PIC decision-maker.'],
          ['No later than 72 hours · notify when required', 'Submit the initial NPC notification through the NPC-designated channel and notify affected data subjects within the applicable period. Use available information and state what remains under investigation. Keep submission receipts and exact timestamps. For required NPC notice, do not delay where the Circular prohibits delay.', 'PIC through authorized DPO / incident lead.'],
          ['Within five (5) days · full report', 'Submit the complete breach report within five days unless the NPC grants additional time. Include investigation findings, impact, root cause, mitigation, notifications, remediation and remaining risks. Maintain a record of any written extension.', 'DPO coordinates; PIC approves and submits.'],
          ['After response · recover and improve', 'Complete containment, restore only from trusted state, monitor for misuse, respond to affected people, close corrective actions, preserve the incident file under retention rules and conduct a lessons-learned review. Update the PIA, controls and training where needed.', 'Incident lead + system owner + DPO.']
        ]
      } },
      { kind: 'paragraph', title: '5. Initial NPC notification — minimum content', text: [
        'Prepare a written notice using the current NPC-prescribed channel and form. NPC Circular 16-03, Section 17 requires notification within 72 hours from knowledge of or reasonable belief that a notifiable breach occurred. The initial notice must, at minimum, describe the nature of the breach, the sensitive personal information possibly involved and the measures taken to address it. Include the additional required particulars and use the current NPC process; verify form and portal requirements at the time of filing.',
        'A delay is permitted only to the extent necessary to determine scope, prevent further disclosures or restore reasonable integrity to the information and communications system. It is not a reason to wait for absolute certainty. The full breach report must be submitted within five days unless additional time is granted by the NPC. When the Circular bars delay, notify within 72 hours based on available information and supplement later.'
      ] },
      { kind: 'bullets', title: '6. Affected data-subject notice', items: [
        'Describe in clear, direct language what happened and when, including what is known and what remains under investigation.',
        'Identify the personal data possibly involved and the practical risks without exposing another person’s information or revealing exploitable security details.',
        'Explain containment and harm-reduction measures already taken, and specific steps the affected person can take to protect themselves.',
        'Provide the name and working contact details of the CSDA representative from whom additional information can be obtained, plus available assistance.',
        'Notify individually where required and practicable, securely and without undue delay within the applicable 72-hour period. If an exemption, postponement or alternative means is sought, follow the Circular and obtain the NPC’s required approval; a pending request is not approval.'
      ] },
      { kind: 'paragraph', title: '7. Incident log and evidence register', text: [
        'Maintain a restricted incident file with a unique incident ID, reporter and contact, first alert time, earliest knowledge/reasonable-belief time, systems and processors involved, facts and uncertainties, evidence references and chain of custody, containment actions, threshold assessment, decision rationale, approvers, notices and submission receipts, affected-person support, remediation owner and due date, and closure review. Use UTC timestamps plus the local time zone where useful. Restrict the file to the response team and preserve it under the approved retention and legal-hold rules.',
        'Do not place passwords, live access tokens, raw card numbers or unnecessary copies of sensitive data in the incident log. Preserve evidence in an access-controlled location and record any transfer or access.'
      ] },
      { kind: 'paragraph', title: '8. Communications and recovery safeguards', text: [
        'Only the designated spokesperson communicates externally. Coordinate with the DPO, counsel and school management before making statements, but do not allow internal approval steps to make a required filing late. Notify a processor and request preservation, facts, containment, affected-record counts and its recovery plan. Do not speculate, blame individuals, promise that no harm occurred, or disclose another person’s data.',
        'Restore affected systems from known-good sources only after the technical owner verifies containment and integrity. Rotate credentials through approved channels, review logs after recovery, monitor for misuse, and confirm that time-limited links or sessions cannot be reused. Keep a record of each control test and unresolved risk.'
      ] },
      { kind: 'signoff', title: '9. CSDA incident contacts and approval (complete before operational use)', roles: [
        'DPO / primary incident lead: __________________________   Secure phone: __________',
        'Alternate incident lead: ______________________________   Secure phone: __________',
        'Technical / hosting owner: ____________________________   Secure phone: __________',
        'School management decision-maker: ____________________   Secure phone: __________',
        'Approved NPC filing account owner / backup: ____________________________________',
        'Approved affected-person communication channel: ________________________________',
        'Last tabletop drill date / actions: _____________________   Next drill: _____________',
        'Approved by (PIC representative): _____________________   Date: ________________'
      ] },
      { kind: 'paragraph', title: '10. Authorities and version control', text: [
        'Primary references: Republic Act No. 10173, particularly Section 20(f); its Implementing Rules and Regulations; and NPC Circular No. 16-03, Personal Data Breach Management (15 December 2016), including Sections 11, 17 and 18. Consult the current official text, NPC forms and current Commission guidance at privacy.gov.ph when an incident occurs. This playbook is an internal aid and does not replace the statutory text, professional legal advice or an NPC determination.',
        'Document owner: [CSDA DPO]. Review at least annually and after a material incident, legal change, vendor change or system redesign. Keep prior approved versions and training records in the controlled policy register.'
      ] }
    ]
  }
];


export async function loadCsdaComplianceDocument(id: string): Promise<ComplianceDocument | null> {
  const cookieStore = await cookies();
  const session = cookieStore.get(REGISTRAR_SESSION_COOKIE)?.value || '';
  if (!verifyRegistrarSession(session)) throw new Error('Unauthorized — registrar login required.');
  return CSDA_COMPLIANCE_DOCS.find(document => document.id === id) || null;
}
