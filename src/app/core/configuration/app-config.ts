import { AppSettings, DocumentType } from '../models/document.models';

export const APP_VERSION = '1.0.0';
export const PERSISTENCE_SCHEMA_VERSION = 1;
export const PERSISTENCE_DB_NAME = 'openedit-local-db';

export const SECURITY_LIMITS = {
  /** Maximum entries allowed inside a single OOXML ZIP archive (ZIP bomb safeguard). */
  maxZipEntries: 5000,
  /** Maximum total decompressed bytes allowed across all entries in a ZIP archive (250 MB). */
  maxZipUncompressedBytes: 250 * 1024 * 1024,
  /** Maximum single XML entry size (25 MB). */
  maxXmlEntryBytes: 25 * 1024 * 1024,
  /** Maximum single embedded image size (40 MB). */
  maxImageBytes: 40 * 1024 * 1024,
  /** Maximum PDF render canvas cache entries kept in memory simultaneously. */
  maxPdfCachedPages: 12,
  /** Default undo/redo stack depth per document (>= 100 required). */
  maxUndoHistory: 150,
  /** Debounce delay in ms for local IndexedDB autosave. */
  autosaveDebounceMs: 1200,
} as const;

export const SUPPORTED_DOCUMENT_TYPES: Record<
  DocumentType,
  {
    extension: string;
    mimeTypes: string[];
    label: string;
    route: string;
  }
> = {
  pdf: {
    extension: '.pdf',
    mimeTypes: ['application/pdf'],
    label: 'PDF Document',
    route: '/pdf',
  },
  docx: {
    extension: '.docx',
    mimeTypes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    label: 'Word Document (DOCX)',
    route: '/docx',
  },
  pptx: {
    extension: '.pptx',
    mimeTypes: ['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
    label: 'PowerPoint Presentation (PPTX)',
    route: '/pptx',
  },
};

export const UNSUPPORTED_LEGACY_EXTENSIONS: Record<string, string> = {
  '.doc':
    'Legacy binary Word (.doc) files are not supported. Convert the file to .docx first in a local office suite.',
  '.ppt':
    'Legacy binary PowerPoint (.ppt) files are not supported. Convert the file to .pptx first in a local office suite.',
  '.docm':
    'Macro-enabled Word (.docm) documents are blocked for security. OpenEdit never executes macros.',
  '.pptm':
    'Macro-enabled PowerPoint (.pptm) presentations are blocked for security. OpenEdit never executes macros.',
  '.xls': 'Spreadsheet (.xls) editing is not supported by OpenEdit.',
  '.xlsx': 'Spreadsheet (.xlsx) editing is not supported by OpenEdit.',
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: 'system',
  sessionOnlyMode: false,
  recentDocumentsEnabled: true,
  defaultRedactionDpi: 200,
  locale: 'en-US',
};

/**
 * Resolves a static asset path relative to the document's <base href> so the app
 * works identically at both root ("/") and GitHub Pages subpaths (e.g. "/openedit/").
 */
export function resolveAppAssetUrl(relativePath: string): string {
  const clean = relativePath.replace(/^\/+/, '');
  if (typeof document !== 'undefined' && document.baseURI) {
    try {
      return new URL(clean, document.baseURI).toString();
    } catch {
      // fall through
    }
  }
  return `/${clean}`;
}
