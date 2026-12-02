import { Injectable, inject } from '@angular/core';
import JSZip from 'jszip';
import {
  DocumentMetadata,
  FidelityItem,
  FidelityReport,
  buildFidelityReport,
} from '../../../core/models/document.models';
import { SanitizationService } from '../../../core/security/sanitization.service';
import { ZipSecurityService } from '../../../core/security/zip-security.service';
import { PptxImportedDeck, SlideModel, SlideObject, SlideObjectKind } from '../models/pptx.models';
import { emuToInches, ooxmlAngleToDegrees } from '../utilities/pptx-units';

interface RelationshipEntry {
  id: string;
  type: string;
  target: string;
  targetMode?: string;
}

@Injectable({ providedIn: 'root' })
export class PptxImportService {
  private readonly zipSecurity = inject(ZipSecurityService);
  private readonly sanitizer = inject(SanitizationService);

  async importPptx(bytes: ArrayBuffer, fileName: string): Promise<PptxImportedDeck> {
    const { zip } = await this.zipSecurity.loadAndValidateZip(bytes);

    const presXml = await this.zipSecurity.readSafeXmlText(zip, 'ppt/presentation.xml');
    if (!presXml) {
      throw new Error('Missing ppt/presentation.xml inside PPTX package.');
    }

    const parser = new DOMParser();
    const presDoc = parser.parseFromString(presXml, 'application/xml');
    const presRels = await this.readRels(zip, 'ppt/_rels/presentation.xml.rels');
    const themeColors = await this.readThemeColors(zip);

    // Slide dimensions in EMU
    const sldSz = presDoc.getElementsByTagNameNS('*', 'sldSz')[0];
    const slideWidthIn = sldSz ? emuToInches(Number(sldSz.getAttribute('cx') || 9144000)) : 10;
    const slideHeightIn = sldSz ? emuToInches(Number(sldSz.getAttribute('cy') || 5143500)) : 5.625;

    // Resolve ordered slides from sldIdLst
    const sldIdNodes = Array.from(presDoc.getElementsByTagNameNS('*', 'sldId'));
    const slidePaths: string[] = [];
    for (const sldId of sldIdNodes) {
      const rId =
        sldId.getAttribute('r:id') ||
        sldId.getAttributeNS(
          'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
          'id',
        );
      if (!rId) continue;
      const rel = presRels.get(rId);
      if (!rel || rel.targetMode === 'External') continue;
      slidePaths.push(this.sanitizer.resolveRelationshipPath('ppt', rel.target));
    }

    const slides: SlideModel[] = [];
    const fidelityAccumulator = {
      textCount: 0,
      shapeCount: 0,
      imageCount: 0,
      notesCount: 0,
      animationSlides: [] as string[],
      transitionSlides: [] as string[],
      unsupportedGraphicSlides: [] as string[],
      tableSlides: [] as string[],
      gradientSlides: [] as string[],
      shadowSlides: [] as string[],
      externalLinks: 0,
    };

    for (let sIdx = 0; sIdx < slidePaths.length; sIdx++) {
      const slidePath = slidePaths[sIdx];
      const slideXml = await this.zipSecurity.readSafeXmlText(zip, slidePath);
      if (!slideXml) continue;

      const slideDir = slidePath.slice(0, slidePath.lastIndexOf('/'));
      const slideFile = slidePath.slice(slidePath.lastIndexOf('/') + 1);
      const slideRels = await this.readRels(zip, `${slideDir}/_rels/${slideFile}.rels`);

      const slideDoc = parser.parseFromString(slideXml, 'application/xml');
      const slideLabel = `Slide ${sIdx + 1}`;

      if (slideDoc.getElementsByTagNameNS('*', 'timing').length > 0) {
        fidelityAccumulator.animationSlides.push(slideLabel);
      }
      if (slideDoc.getElementsByTagNameNS('*', 'transition').length > 0) {
        fidelityAccumulator.transitionSlides.push(slideLabel);
      }
      if (slideDoc.getElementsByTagNameNS('*', 'gradFill').length > 0) {
        fidelityAccumulator.gradientSlides.push(slideLabel);
      }
      if (slideDoc.getElementsByTagNameNS('*', 'outerShdw').length > 0) {
        fidelityAccumulator.shadowSlides.push(slideLabel);
      }
      for (const rel of slideRels.values()) {
        if (rel.targetMode === 'External') fidelityAccumulator.externalLinks += 1;
      }

      // Slide background
      const backgroundColor = this.extractBackgroundColor(slideDoc, themeColors) ?? '#ffffff';

      // Speaker notes
      let notes = '';
      for (const rel of slideRels.values()) {
        if (rel.type.includes('notesSlide') && rel.targetMode !== 'External') {
          const notesPath = this.sanitizer.resolveRelationshipPath(slideDir, rel.target);
          const notesXml = await this.zipSecurity.readSafeXmlText(zip, notesPath);
          if (notesXml) {
            notes = this.extractNotesText(parser.parseFromString(notesXml, 'application/xml'));
            if (notes) fidelityAccumulator.notesCount += 1;
          }
          break;
        }
      }

      // Parse shape tree objects in stacking order
      const spTree = slideDoc.getElementsByTagNameNS('*', 'spTree')[0];
      const objects: SlideObject[] = [];
      let zCounter = 1;

      if (spTree) {
        for (const child of Array.from(spTree.children)) {
          const local = child.localName;
          if (local === 'sp' || local === 'cxnSp') {
            const obj = this.parseShapeOrText(child, zCounter++, themeColors);
            if (obj) {
              objects.push(obj);
              if (obj.kind === 'text') fidelityAccumulator.textCount += 1;
              else fidelityAccumulator.shapeCount += 1;
            }
          } else if (local === 'pic') {
            const imgObj = await this.parsePicture(child, zCounter++, slideDir, slideRels, zip);
            if (imgObj) {
              objects.push(imgObj);
              fidelityAccumulator.imageCount += 1;
            }
          } else if (local === 'grpSp') {
            const groupObjs = await this.parseGroup(
              child,
              zCounter,
              slideDir,
              slideRels,
              zip,
              themeColors,
            );
            zCounter += groupObjs.length;
            objects.push(...groupObjs);
          } else if (local === 'graphicFrame') {
            const hasTable = child.getElementsByTagNameNS('*', 'tbl').length > 0;
            if (hasTable) fidelityAccumulator.tableSlides.push(slideLabel);
            else fidelityAccumulator.unsupportedGraphicSlides.push(slideLabel);

            const placeholder = this.parseUnsupportedGraphicFrame(
              child,
              zCounter++,
              hasTable ? 'Imported Table (Read-Only Placeholder)' : 'Unsupported Chart / SmartArt',
            );
            objects.push(placeholder);
          }
        }
      }

      slides.push({
        id: `slide_${sIdx + 1}_${Math.random().toString(36).slice(2, 6)}`,
        backgroundColor,
        objects,
        notes,
      });
    }

    // Core metadata
    const coreXml = await this.zipSecurity.readSafeXmlText(zip, 'docProps/core.xml');
    const metadata = this.extractMetadata(coreXml, fileName, bytes.byteLength, slides.length);
    const fidelityReport = this.buildPptxFidelityReport(zip, fileName, fidelityAccumulator);

    return {
      presentation: {
        title: metadata.title || fileName.replace(/\.pptx$/i, ''),
        slideWidthIn: Math.max(4, slideWidthIn),
        slideHeightIn: Math.max(3, slideHeightIn),
        slides,
      },
      metadata,
      fidelityReport,
    };
  }

  private async readRels(zip: JSZip, relsPath: string): Promise<Map<string, RelationshipEntry>> {
    const map = new Map<string, RelationshipEntry>();
    const xml = await this.zipSecurity.readSafeXmlText(zip, relsPath);
    if (!xml) return map;
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    for (const rel of Array.from(doc.getElementsByTagNameNS('*', 'Relationship'))) {
      const id = rel.getAttribute('Id') || '';
      const type = rel.getAttribute('Type') || '';
      const target = rel.getAttribute('Target') || '';
      const targetMode = rel.getAttribute('TargetMode') || undefined;
      if (id && target) {
        map.set(id, { id, type, target, targetMode });
      }
    }
    return map;
  }

  private async readThemeColors(zip: JSZip): Promise<Record<string, string>> {
    const map: Record<string, string> = {
      dk1: '#0f172a',
      lt1: '#ffffff',
      dk2: '#1e293b',
      lt2: '#f1f5f9',
      accent1: '#1d4ed8',
      accent2: '#0f766e',
      accent3: '#d97706',
      accent4: '#dc2626',
      accent5: '#7c3aed',
      accent6: '#0284c7',
      tx1: '#0f172a',
      bg1: '#ffffff',
    };
    const xml = await this.zipSecurity.readSafeXmlText(zip, 'ppt/theme/theme1.xml');
    if (!xml) return map;
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const clrScheme = doc.getElementsByTagNameNS('*', 'clrScheme')[0];
    if (!clrScheme) return map;
    for (const child of Array.from(clrScheme.children)) {
      const srgb = child.getElementsByTagNameNS('*', 'srgbClr')[0]?.getAttribute('val');
      const sys = child.getElementsByTagNameNS('*', 'sysClr')[0]?.getAttribute('lastClr');
      const hex = srgb || sys;
      if (hex && /^[0-9a-fA-F]{6}$/.test(hex)) {
        map[child.localName] = `#${hex}`;
      }
    }
    map['tx1'] = map['dk1'];
    map['bg1'] = map['lt1'];
    return map;
  }

  private extractColor(parent: Element | null, themeColors: Record<string, string>): string | null {
    if (!parent) return null;
    const srgb = parent.getElementsByTagNameNS('*', 'srgbClr')[0]?.getAttribute('val');
    if (srgb && /^[0-9a-fA-F]{6}$/.test(srgb)) {
      return `#${srgb}`;
    }
    const scheme = parent.getElementsByTagNameNS('*', 'schemeClr')[0]?.getAttribute('val');
    if (scheme && themeColors[scheme]) {
      return themeColors[scheme];
    }
    return null;
  }

  private extractBackgroundColor(
    doc: Document,
    themeColors: Record<string, string>,
  ): string | null {
    const bg = doc.getElementsByTagNameNS('*', 'bg')[0];
    if (!bg) return null;
    const solid = bg.getElementsByTagNameNS('*', 'solidFill')[0];
    return this.extractColor(solid, themeColors);
  }

  private extractXfrm(el: Element): {
    xIn: number;
    yIn: number;
    wIn: number;
    hIn: number;
    rotation: number;
  } {
    const xfrm = el.getElementsByTagNameNS('*', 'xfrm')[0];
    if (!xfrm) return { xIn: 0.5, yIn: 0.5, wIn: 3, hIn: 1, rotation: 0 };
    const off = xfrm.getElementsByTagNameNS('*', 'off')[0];
    const ext = xfrm.getElementsByTagNameNS('*', 'ext')[0];
    const rotAttr = xfrm.getAttribute('rot');
    return {
      xIn: emuToInches(Number(off?.getAttribute('x') || 0)),
      yIn: emuToInches(Number(off?.getAttribute('y') || 0)),
      wIn: Math.max(0.2, emuToInches(Number(ext?.getAttribute('cx') || 914400))),
      hIn: Math.max(0.2, emuToInches(Number(ext?.getAttribute('cy') || 457200))),
      rotation: rotAttr ? ooxmlAngleToDegrees(Number(rotAttr)) : 0,
    };
  }

  private parseShapeOrText(
    sp: Element,
    zIndex: number,
    themeColors: Record<string, string>,
  ): SlideObject | null {
    const cNvPr = sp.getElementsByTagNameNS('*', 'cNvPr')[0];
    const name = cNvPr?.getAttribute('name') || `Element ${zIndex}`;
    const geom = this.extractXfrm(sp);

    const spPr = sp.getElementsByTagNameNS('*', 'spPr')[0];
    const prstGeom = spPr?.getElementsByTagNameNS('*', 'prstGeom')[0]?.getAttribute('prst') || '';
    const solidFill = spPr?.getElementsByTagNameNS('*', 'solidFill')[0] ?? null;
    const fillColor = this.extractColor(solidFill, themeColors) ?? undefined;
    const ln = spPr?.getElementsByTagNameNS('*', 'ln')[0] ?? null;
    const strokeColor = this.extractColor(ln, themeColors) ?? undefined;
    const lnWidth = ln?.getAttribute('w')
      ? Math.max(1, Number(ln.getAttribute('w')) / 12700)
      : undefined;

    // Extract text body paragraphs/runs
    const txBody = sp.getElementsByTagNameNS('*', 'txBody')[0];
    let text = '';
    let fontSizePt = 18;
    let bold = false;
    let italic = false;
    let underline = false;
    let color = '#0f172a';
    let fontFamily = 'Arial';
    let align: 'left' | 'center' | 'right' = 'left';
    let listType: 'none' | 'bullet' | 'number' = 'none';

    if (txBody) {
      const paras = Array.from(txBody.getElementsByTagNameNS('*', 'p'));
      const paraLines: string[] = [];
      let styleCaptured = false;

      for (const p of paras) {
        const pPr = p.getElementsByTagNameNS('*', 'pPr')[0];
        if (!styleCaptured && pPr) {
          const algn = pPr.getAttribute('algn');
          if (algn === 'ctr') align = 'center';
          else if (algn === 'r') align = 'right';
          if (pPr.getElementsByTagNameNS('*', 'buChar').length > 0) listType = 'bullet';
          if (pPr.getElementsByTagNameNS('*', 'buAutoNum').length > 0) listType = 'number';
        }

        const runs = Array.from(p.getElementsByTagNameNS('*', 'r'));
        let line = '';
        for (const r of runs) {
          const t = r.getElementsByTagNameNS('*', 't')[0]?.textContent ?? '';
          line += t;
          if (!styleCaptured && t.trim()) {
            const rPr = r.getElementsByTagNameNS('*', 'rPr')[0];
            if (rPr) {
              const sz = rPr.getAttribute('sz');
              if (sz && Number(sz) > 0) fontSizePt = Math.round(Number(sz) / 100);
              bold = rPr.getAttribute('b') === '1' || rPr.getAttribute('b') === 'true';
              italic = rPr.getAttribute('i') === '1' || rPr.getAttribute('i') === 'true';
              underline = Boolean(rPr.getAttribute('u') && rPr.getAttribute('u') !== 'none');
              const runColor = this.extractColor(rPr, themeColors);
              if (runColor) color = runColor;
              const latin = rPr.getElementsByTagNameNS('*', 'latin')[0]?.getAttribute('typeface');
              if (latin) fontFamily = latin;
            }
            styleCaptured = true;
          }
        }
        paraLines.push(line);
      }
      text = paraLines.join('\n').trim();
    }

    const isTextBox =
      Boolean(text) && !fillColor && !strokeColor && (prstGeom === '' || prstGeom === 'rect');

    let kind: SlideObjectKind = 'rect';
    if (isTextBox) kind = 'text';
    else if (prstGeom === 'roundRect') kind = 'roundRect';
    else if (prstGeom === 'ellipse') kind = 'ellipse';
    else if (prstGeom === 'triangle') kind = 'triangle';
    else if (prstGeom === 'line' || sp.localName === 'cxnSp') kind = 'line';
    else if (prstGeom.toLowerCase().includes('arrow')) kind = 'arrow';
    else if (text && !fillColor) kind = 'text';

    return {
      id: `ppt_${zIndex}_${Math.random().toString(36).slice(2, 7)}`,
      kind,
      name,
      ...geom,
      zIndex,
      opacity: 1,
      locked: false,
      text: text || undefined,
      fontFamily,
      fontSizePt,
      bold,
      italic,
      underline,
      color,
      align,
      valign: 'top',
      listType,
      lineHeight: 1.25,
      fillColor: fillColor ?? (kind === 'text' ? 'transparent' : '#dbeafe'),
      strokeColor: strokeColor ?? (kind === 'text' ? 'transparent' : '#1d4ed8'),
      strokeWidthPt: lnWidth ?? (kind === 'text' ? 0 : 1.5),
    };
  }

  private async parsePicture(
    pic: Element,
    zIndex: number,
    slideDir: string,
    slideRels: Map<string, RelationshipEntry>,
    zip: JSZip,
  ): Promise<SlideObject | null> {
    const blip = pic.getElementsByTagNameNS('*', 'blip')[0];
    const rId =
      blip?.getAttribute('r:embed') ||
      blip?.getAttributeNS(
        'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
        'embed',
      );
    if (!rId) return null;
    const rel = slideRels.get(rId);
    if (!rel || rel.targetMode === 'External') return null;

    const mediaPath = this.sanitizer.resolveRelationshipPath(slideDir, rel.target);
    const bytes = await this.zipSecurity.readSafeBinary(zip, mediaPath);
    if (!bytes) return null;

    const lower = mediaPath.toLowerCase();
    const mimeType: 'image/png' | 'image/jpeg' =
      lower.endsWith('.jpg') || lower.endsWith('.jpeg') ? 'image/jpeg' : 'image/png';
    const b64 = this.uint8ToBase64(bytes);
    const geom = this.extractXfrm(pic);
    const cNvPr = pic.getElementsByTagNameNS('*', 'cNvPr')[0];

    return {
      id: `pic_${zIndex}_${Math.random().toString(36).slice(2, 7)}`,
      kind: 'image',
      name: cNvPr?.getAttribute('name') || `Image ${zIndex}`,
      ...geom,
      zIndex,
      opacity: 1,
      locked: false,
      dataUrl: `data:${mimeType};base64,${b64}`,
      mimeType,
      aspectRatio: geom.wIn / Math.max(0.1, geom.hIn),
      aspectLocked: true,
      altText: cNvPr?.getAttribute('descr') || cNvPr?.getAttribute('name') || 'Slide image',
    };
  }

  private async parseGroup(
    grpSp: Element,
    startZ: number,
    slideDir: string,
    slideRels: Map<string, RelationshipEntry>,
    zip: JSZip,
    themeColors: Record<string, string>,
  ): Promise<SlideObject[]> {
    const groupId = `grp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const out: SlideObject[] = [];
    let z = startZ;
    for (const child of Array.from(grpSp.children)) {
      if (child.localName === 'sp') {
        const obj = this.parseShapeOrText(child, z++, themeColors);
        if (obj) out.push({ ...obj, groupId });
      } else if (child.localName === 'pic') {
        const pic = await this.parsePicture(child, z++, slideDir, slideRels, zip);
        if (pic) out.push({ ...pic, groupId });
      }
    }
    return out;
  }

  private parseUnsupportedGraphicFrame(frame: Element, zIndex: number, label: string): SlideObject {
    const geom = this.extractXfrm(frame);
    return {
      id: `unsup_${zIndex}_${Math.random().toString(36).slice(2, 6)}`,
      kind: 'unsupported',
      name: label,
      ...geom,
      zIndex,
      opacity: 1,
      locked: false,
      unsupportedLabel: label,
      fillColor: '#fef3c7',
      strokeColor: '#d97706',
      strokeWidthPt: 1.5,
    };
  }

  private extractNotesText(notesDoc: Document): string {
    const txBodies = Array.from(notesDoc.getElementsByTagNameNS('*', 'txBody'));
    const parts: string[] = [];
    for (const tb of txBodies) {
      const txt = Array.from(tb.getElementsByTagNameNS('*', 't'))
        .map((t) => t.textContent ?? '')
        .join('')
        .trim();
      // Skip pure slide-number placeholder text
      if (txt && !/^\d+$/.test(txt)) {
        parts.push(txt);
      }
    }
    return parts.join('\n').trim();
  }

  private extractMetadata(
    coreXml: string | null,
    fileName: string,
    fileSize: number,
    slideCount: number,
  ): DocumentMetadata {
    if (!coreXml) return { title: fileName, fileSize, slideCount };
    const doc = new DOMParser().parseFromString(coreXml, 'application/xml');
    const get = (tag: string) => doc.getElementsByTagNameNS('*', tag)[0]?.textContent?.trim();
    return {
      title: get('title') || fileName,
      author: get('creator'),
      subject: get('subject'),
      fileSize,
      slideCount,
    };
  }

  private buildPptxFidelityReport(
    zip: JSZip,
    fileName: string,
    acc: {
      textCount: number;
      shapeCount: number;
      imageCount: number;
      notesCount: number;
      animationSlides: string[];
      transitionSlides: string[];
      unsupportedGraphicSlides: string[];
      tableSlides: string[];
      gradientSlides: string[];
      shadowSlides: string[];
      externalLinks: number;
    },
  ): FidelityReport {
    const items: FidelityItem[] = [];

    if (acc.textCount > 0) {
      items.push({
        id: 'pptx-text',
        feature: 'Editable Text Objects',
        category: 'Core Content',
        status: 'preserved',
        count: acc.textCount,
        locations: ['ppt/slides/'],
        explanation:
          'Text boxes, paragraphs, font sizes, bold/italic/underline, colors, and alignment are editable inline.',
        exportEffect: 'Exported as editable PowerPoint text objects.',
      });
    }

    if (acc.shapeCount > 0) {
      items.push({
        id: 'pptx-shapes',
        feature: 'Common Vector Shapes',
        category: 'Core Content',
        status: 'preserved',
        count: acc.shapeCount,
        locations: ['ppt/slides/'],
        explanation:
          'Rectangles, rounded rectangles, ellipses, triangles, lines, and arrows remain editable.',
        exportEffect: 'Exported as editable native PPTX shapes.',
      });
    }

    if (acc.imageCount > 0) {
      items.push({
        id: 'pptx-images',
        feature: 'Embedded Slide Images',
        category: 'Media',
        status: 'preserved',
        count: acc.imageCount,
        locations: ['ppt/media/'],
        explanation: 'Embedded raster images are imported with position, size, and rotation.',
        exportEffect: 'Re-embedded into exported PPTX and PDF.',
      });
    }

    if (acc.notesCount > 0) {
      items.push({
        id: 'pptx-notes',
        feature: 'Speaker Notes',
        category: 'Presentation',
        status: 'preserved',
        count: acc.notesCount,
        locations: ['ppt/notesSlides/'],
        explanation: 'Speaker notes are editable per slide.',
        exportEffect: 'Exported into PowerPoint speaker notes.',
      });
    }

    if (acc.animationSlides.length > 0) {
      items.push({
        id: 'pptx-animations',
        feature: 'Slide Animations',
        category: 'Motion',
        status: 'unsupported',
        count: acc.animationSlides.length,
        locations: acc.animationSlides,
        explanation: 'PowerPoint animation timelines (<p:timing>) are not played or editable.',
        exportEffect: 'Animations are omitted on PPTX export; slides present statically.',
      });
    }

    if (acc.transitionSlides.length > 0) {
      items.push({
        id: 'pptx-transitions',
        feature: 'Slide Transitions',
        category: 'Motion',
        status: 'unsupported',
        count: acc.transitionSlides.length,
        locations: acc.transitionSlides,
        explanation: 'Slide transition effects (<p:transition>) are not supported.',
        exportEffect: 'Transitions are omitted on export.',
      });
    }

    const chartFiles = Object.keys(zip.files).filter((k) => k.startsWith('ppt/charts/'));
    if (chartFiles.length > 0) {
      items.push({
        id: 'pptx-charts',
        feature: 'Native Charts',
        category: 'Graphics',
        status: 'unsupported',
        count: chartFiles.length,
        locations: chartFiles,
        explanation:
          'Embedded PowerPoint charts are marked with placeholders rather than silently deleted.',
        exportEffect: 'Chart XML cannot be reconstructed by the browser editor.',
      });
    }

    const diagramFiles = Object.keys(zip.files).filter((k) => k.startsWith('ppt/diagrams/'));
    if (diagramFiles.length > 0) {
      items.push({
        id: 'pptx-smartart',
        feature: 'SmartArt Diagrams',
        category: 'Graphics',
        status: 'unsupported',
        count: diagramFiles.length,
        locations: diagramFiles,
        explanation: 'SmartArt graphics are not natively editable.',
        exportEffect: 'Marked as placeholders; SmartArt XML is not preserved on export.',
      });
    }

    if (acc.tableSlides.length > 0) {
      items.push({
        id: 'pptx-tables',
        feature: 'PowerPoint Tables',
        category: 'Structure',
        status: 'unsupported',
        count: acc.tableSlides.length,
        locations: acc.tableSlides,
        explanation: 'Complex slide tables are represented with a clearly marked placeholder box.',
        exportEffect: 'Native PowerPoint tables are not edited in place.',
      });
    }

    const mediaAV = Object.keys(zip.files).filter((k) =>
      /^ppt\/media\/.*\.(mp4|mov|avi|mp3|wav|m4a)$/i.test(k),
    );
    if (mediaAV.length > 0) {
      items.push({
        id: 'pptx-av-media',
        feature: 'Embedded Audio / Video',
        category: 'Media',
        status: 'unsupported',
        count: mediaAV.length,
        locations: mediaAV,
        explanation: 'Embedded audio/video streams are not supported.',
        exportEffect: 'Multimedia clips are omitted on export.',
      });
    }

    if (acc.gradientSlides.length > 0 || acc.shadowSlides.length > 0) {
      items.push({
        id: 'pptx-effects',
        feature: 'Gradient Fills & Drop Shadows',
        category: 'Styling',
        status: 'approximated',
        count: acc.gradientSlides.length + acc.shadowSlides.length,
        locations: [...new Set([...acc.gradientSlides, ...acc.shadowSlides])],
        explanation: 'Advanced gradient/shadow styling approximates to solid fills and borders.',
        exportEffect: 'Exported using clean solid colors and outlines.',
      });
    }

    return buildFidelityReport('pptx', fileName, items);
  }

  private uint8ToBase64(bytes: Uint8Array): string {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }
}
