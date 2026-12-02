import { DocumentMetadata, FidelityReport } from '../../../core/models/document.models';

export type DocxPageSize = 'Letter' | 'A4' | 'Legal';
export type DocxOrientation = 'portrait' | 'landscape';

export interface DocxPageSettings {
  pageSize: DocxPageSize;
  orientation: DocxOrientation;
  marginTopIn: number;
  marginBottomIn: number;
  marginLeftIn: number;
  marginRightIn: number;
  headerText: string;
  footerText: string;
  pageBackground: string;
}

export const DEFAULT_DOCX_PAGE_SETTINGS: DocxPageSettings = {
  pageSize: 'Letter',
  orientation: 'portrait',
  marginTopIn: 1,
  marginBottomIn: 1,
  marginLeftIn: 1,
  marginRightIn: 1,
  headerText: '',
  footerText: '',
  pageBackground: '#ffffff',
};

export const PAGE_SIZE_INCHES: Record<DocxPageSize, { width: number; height: number }> = {
  Letter: { width: 8.5, height: 11 },
  A4: { width: 8.27, height: 11.69 },
  Legal: { width: 8.5, height: 14 },
};

export interface DocxImportedDocument {
  html: string;
  pageSettings: DocxPageSettings;
  metadata: DocumentMetadata;
  fidelityReport: FidelityReport;
}

export interface DocxSerializedState {
  html: string;
  pageSettings: DocxPageSettings;
  zoom: number;
}
