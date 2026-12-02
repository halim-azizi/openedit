export type PdfTool =
  | 'select'
  | 'edit-text'
  | 'pan'
  | 'text'
  | 'highlight'
  | 'underline'
  | 'strike'
  | 'draw'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'arrow'
  | 'note'
  | 'image'
  | 'signature'
  | 'stamp'
  | 'cover-replace'
  | 'redact';

export interface PdfUserSpaceBox {
  /** Left edge in unrotated PDF user-space points */
  x: number;
  /** Bottom edge in unrotated PDF user-space points */
  y: number;
  /** Width in PDF user-space points */
  width: number;
  /** Height in PDF user-space points */
  height: number;
  /** Text baseline Y in PDF user-space points */
  baselineY: number;
  /** Detected font size in PDF points */
  fontSizePt: number;
}

export interface PdfDetectedTextLine {
  id: string;
  pageId: string;
  text: string;
  rect: NormalizedRect;
  pdfBox: PdfUserSpaceBox;
  fontFamily: PdfFontChoice;
  fontSizePt: number;
  bold: boolean;
  italic: boolean;
}

export type PdfFontChoice = 'Helvetica' | 'TimesRoman' | 'Courier';

export interface NormalizedRect {
  /** Fraction [0..1] from visual left edge of the page */
  x: number;
  /** Fraction [0..1] from visual top edge of the page */
  y: number;
  /** Fraction [0..1] of visual width */
  w: number;
  /** Fraction [0..1] of visual height */
  h: number;
}

export interface NormalizedPoint {
  x: number;
  y: number;
}

export interface PdfPageModel {
  id: string;
  sourceDocId: string;
  /** 0-based page index in sourceDocId, or -1 for an inserted blank page */
  sourcePageIndex: number;
  /** Unrotated width in PDF points */
  widthPt: number;
  /** Unrotated height in PDF points */
  heightPt: number;
  /** Original page rotation in source PDF (0, 90, 180, 270) */
  originalRotation: number;
  /** Additional user rotation applied in OpenEdit (0, 90, 180, 270) */
  addedRotation: number;
}

export interface PdfAnnotationBase {
  id: string;
  pageId: string;
  zIndex: number;
  rect: NormalizedRect;
  opacity: number;
  rotation: number;
}

export interface PdfTextAnnotation extends PdfAnnotationBase {
  kind: 'text';
  text: string;
  fontFamily: PdfFontChoice;
  fontSize: number;
  color: string;
  bold: boolean;
  italic: boolean;
  align: 'left' | 'center' | 'right';
}

export interface PdfMarkupAnnotation extends PdfAnnotationBase {
  kind: 'highlight' | 'underline' | 'strike';
  rects: NormalizedRect[];
  color: string;
  isTextBased: boolean;
}

export interface PdfDrawAnnotation extends PdfAnnotationBase {
  kind: 'draw';
  points: NormalizedPoint[];
  strokeColor: string;
  strokeWidth: number;
}

export interface PdfShapeAnnotation extends PdfAnnotationBase {
  kind: 'rect' | 'ellipse' | 'line' | 'arrow';
  strokeColor: string;
  fillColor: string;
  strokeWidth: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
}

export interface PdfNoteAnnotation extends PdfAnnotationBase {
  kind: 'note';
  content: string;
  color: string;
  open: boolean;
}

export interface PdfImageAnnotation extends PdfAnnotationBase {
  kind: 'image' | 'signature';
  dataUrl: string;
  mimeType: 'image/png' | 'image/jpeg';
  aspectRatio: number;
  label?: string;
}

export interface PdfStampAnnotation extends PdfAnnotationBase {
  kind: 'stamp';
  label: string;
  color: string;
}

export interface PdfInlineTextEditAnnotation extends PdfAnnotationBase {
  kind: 'inline-edit';
  lineId: string;
  originalText: string;
  text: string;
  originalRect: NormalizedRect;
  pdfBox: PdfUserSpaceBox;
  backgroundColor: string;
  textColor: string;
  fontFamily: PdfFontChoice;
  fontSize: number;
  bold: boolean;
  italic: boolean;
}

export interface PdfCoverReplaceAnnotation extends PdfAnnotationBase {
  kind: 'cover-replace';
  originalText: string;
  replacementText: string;
  backgroundColor: string;
  textColor: string;
  fontFamily: PdfFontChoice;
  fontSize: number;
}

export interface PdfRedactAnnotation extends PdfAnnotationBase {
  kind: 'redact';
  reason?: string;
}

export type PdfAnnotation =
  | PdfTextAnnotation
  | PdfInlineTextEditAnnotation
  | PdfMarkupAnnotation
  | PdfDrawAnnotation
  | PdfShapeAnnotation
  | PdfNoteAnnotation
  | PdfImageAnnotation
  | PdfStampAnnotation
  | PdfCoverReplaceAnnotation
  | PdfRedactAnnotation;

export type PdfFormFieldKind = 'text' | 'multiline' | 'checkbox' | 'radio' | 'dropdown' | 'listbox';

export interface PdfFormFieldModel {
  id: string;
  name: string;
  pageId: string;
  kind: PdfFormFieldKind;
  rect: NormalizedRect;
  value: string | boolean;
  defaultValue: string | boolean;
  options?: string[];
  readOnly: boolean;
}

export interface PdfSearchMatch {
  id: string;
  pageId: string;
  pageIndex: number;
  snippet: string;
  rect: NormalizedRect;
}

export interface PdfSerializedState {
  pages: PdfPageModel[];
  annotations: PdfAnnotation[];
  formValues: Record<string, string | boolean>;
  zoom: number;
  viewMode: 'continuous' | 'single';
  activePageIndex: number;
}
