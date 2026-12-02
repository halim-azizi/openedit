export type DocumentType = 'pdf' | 'docx' | 'pptx';

export type SaveStatus =
  'idle' | 'unsaved' | 'saving' | 'saved-browser' | 'downloaded' | 'error' | 'session-only';

export type FidelityStatus =
  'preserved' | 'approximated' | 'flattened' | 'unsupported' | 'not-verified';

export interface DocumentMetadata {
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string;
  creator?: string;
  producer?: string;
  createdAt?: string;
  modifiedAt?: string;
  pageCount?: number;
  wordCount?: number;
  slideCount?: number;
  fileSize: number;
}

export interface DocumentCapabilities {
  canEditText: boolean;
  canAnnotate: boolean;
  canFillForms: boolean;
  canRedact: boolean;
  canExportNative: boolean;
  isEncrypted: boolean;
  isReadOnly: boolean;
  warnings: string[];
}

export interface FidelityItem {
  id: string;
  feature: string;
  category: string;
  status: FidelityStatus;
  count: number;
  locations: string[];
  explanation: string;
  exportEffect: string;
  workaround?: string;
}

export interface FidelityReport {
  documentType: DocumentType;
  generatedAt: string;
  fileName: string;
  items: FidelityItem[];
  summary: Record<FidelityStatus, number>;
  hasCriticalLoss: boolean;
  overallMessage: string;
}

export interface DocumentSession {
  id: string;
  schemaVersion: number;
  type: DocumentType;
  fileName: string;
  originalFileName: string;
  createdAt: number;
  updatedAt: number;
  fileSize: number;
  isSessionOnly: boolean;
  hasUnsavedChanges: boolean;
  metadata: DocumentMetadata;
  editorStateJson: string;
  fidelityReport?: FidelityReport;
  binaryAssetKeys: string[];
  revision: number;
}

export interface RecentDocument {
  id: string;
  type: DocumentType;
  fileName: string;
  updatedAt: number;
  fileSize: number;
  countLabel?: string;
  hasRecoverableSession: boolean;
}

export interface BinaryAssetRecord {
  key: string;
  sessionId: string;
  mimeType: string;
  data: ArrayBuffer;
  updatedAt: number;
}

export interface AppSettings {
  theme: 'system' | 'light' | 'dark';
  sessionOnlyMode: boolean;
  recentDocumentsEnabled: boolean;
  defaultRedactionDpi: number;
  locale: string;
}

export interface ExportOptions {
  fileName: string;
  mimeType: string;
  useFileSystemAccess?: boolean;
}

export interface ExportResult {
  success: boolean;
  fileName: string;
  byteLength: number;
  method: 'file-system-access' | 'blob-download';
  canceled?: boolean;
  error?: string;
}

export interface RecoverableError {
  id: string;
  code: string;
  title: string;
  message: string;
  technicalDetails?: string;
  timestamp: number;
}

export interface AppNotification {
  id: string;
  severity: 'info' | 'success' | 'warning' | 'error';
  title: string;
  message?: string;
  technicalDetails?: string;
  durationMs: number;
  timestamp: number;
}

export interface WorkerRequest<TPayload = unknown> {
  jobId: string;
  type: string;
  payload: TPayload;
}

export interface WorkerProgressEvent {
  jobId: string;
  kind: 'progress';
  progress: number;
  message?: string;
}

export interface WorkerSuccessEvent<TResult = unknown> {
  jobId: string;
  kind: 'success';
  result: TResult;
}

export interface WorkerErrorEvent {
  jobId: string;
  kind: 'error';
  error: string;
  code?: string;
}

export type WorkerMessageEvent<TResult = unknown> =
  WorkerProgressEvent | WorkerSuccessEvent<TResult> | WorkerErrorEvent;

export interface DocumentHandoffPayload {
  kind: 'file' | 'session' | 'blank' | 'sample';
  type: DocumentType;
  file?: File;
  bytes?: ArrayBuffer;
  fileName?: string;
  sessionId?: string;
  sampleUrl?: string;
}

export function createEmptyFidelitySummary(): Record<FidelityStatus, number> {
  return {
    preserved: 0,
    approximated: 0,
    flattened: 0,
    unsupported: 0,
    'not-verified': 0,
  };
}

export function buildFidelityReport(
  documentType: DocumentType,
  fileName: string,
  items: FidelityItem[],
): FidelityReport {
  const summary = createEmptyFidelitySummary();
  for (const item of items) {
    summary[item.status] += 1;
  }
  const hasCriticalLoss = summary.unsupported > 0 || summary.flattened > 0;
  let overallMessage =
    'All detected document structures in this file are supported for local browser editing.';
  if (summary.unsupported > 0) {
    overallMessage = `Detected ${summary.unsupported} unsupported feature group(s) and ${summary.approximated} approximated feature group(s). Review details before exporting to avoid unexpected layout differences.`;
  } else if (summary.flattened > 0 || summary.approximated > 0) {
    overallMessage = `Detected ${summary.approximated} approximated and ${summary.flattened} flattened feature group(s). Core content remains editable, though visual layout may differ from desktop Office.`;
  }

  return {
    documentType,
    generatedAt: new Date().toISOString(),
    fileName,
    items,
    summary,
    hasCriticalLoss,
    overallMessage,
  };
}
