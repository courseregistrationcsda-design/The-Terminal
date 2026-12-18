export type ComplianceTable = {
  headers: string[];
  rows: string[][];
};

export type ComplianceSection =
  | { kind: 'paragraph'; title?: string; text: string[] }
  | { kind: 'bullets'; title?: string; items: string[] }
  | { kind: 'callout'; title: string; text: string }
  | { kind: 'table'; title?: string; table: ComplianceTable }
  | { kind: 'checklist'; title: string; items: string[] }
  | { kind: 'signoff'; title: string; roles: string[] };

export type ComplianceDocument = {
  id: 'privacy-notice' | 'pia-report' | 'breach-manual';
  number: string;
  title: string;
  shortTitle: string;
  subtitle: string;
  authority: string;
  version: string;
  updated: string;
  classification: string;
  summary: string;
  sections: ComplianceSection[];
};
