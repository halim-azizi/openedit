import { DocumentMetadata, FidelityReport } from '../../../core/models/document.models';

export type SlideObjectKind =
  | 'text'
  | 'rect'
  | 'roundRect'
  | 'ellipse'
  | 'triangle'
  | 'line'
  | 'arrow'
  | 'image'
  | 'unsupported';

export type SlideLayoutPreset =
  'blank' | 'title' | 'title-content' | 'two-column' | 'section-heading' | 'image-caption';

export interface SlideObject {
  id: string;
  kind: SlideObjectKind;
  name: string;
  /** All geometry stored in slide inches (never rendered screen pixels) */
  xIn: number;
  yIn: number;
  wIn: number;
  hIn: number;
  rotation: number;
  zIndex: number;
  opacity: number;
  locked: boolean;
  groupId?: string;

  // Text properties
  text?: string;
  fontFamily?: string;
  fontSizePt?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: string;
  align?: 'left' | 'center' | 'right';
  valign?: 'top' | 'middle' | 'bottom';
  listType?: 'none' | 'bullet' | 'number';
  lineHeight?: number;

  // Shape properties
  fillColor?: string;
  strokeColor?: string;
  strokeWidthPt?: number;

  // Image properties
  dataUrl?: string;
  mimeType?: 'image/png' | 'image/jpeg';
  aspectRatio?: number;
  aspectLocked?: boolean;
  altText?: string;

  // Unsupported placeholder info
  unsupportedLabel?: string;
}

export interface SlideModel {
  id: string;
  backgroundColor: string;
  backgroundImageDataUrl?: string;
  objects: SlideObject[];
  notes: string;
}

export interface PresentationModel {
  title: string;
  slideWidthIn: number;
  slideHeightIn: number;
  slides: SlideModel[];
}

export interface PptxImportedDeck {
  presentation: PresentationModel;
  metadata: DocumentMetadata;
  fidelityReport: FidelityReport;
}

export interface PptxSerializedState {
  presentation: PresentationModel;
  activeSlideIndex: number;
  zoom: number;
}
