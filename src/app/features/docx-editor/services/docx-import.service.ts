import { Injectable, inject } from '@angular/core';
import JSZip from 'jszip';
import * as mammoth from 'mammoth';
import {
  DocumentMetadata,
  FidelityItem,
  FidelityReport,
  buildFidelityReport,
} from '../../../core/models/document.models';
import { SanitizationService } from '../../../core/security/sanitization.service';
import { ZipSecurityService } from '../../../core/security/zip-security.service';
import {
  DEFAULT_DOCX_PAGE_SETTINGS,
  DocxImportedDocument,
  DocxPageSettings,
} from '../models/docx.models';

@Injectable({ providedIn: 'root' })
export class DocxImportService {
  private readonly zipSecurity = inject(ZipSecurityService);
  private readonly sanitizer = inject(SanitizationService);

  async importDocx(bytes: ArrayBuffer, fileName: string): Promise<DocxImportedDocument> {
    const { zip } = await this.zipSecurity.loadAndValidateZip(bytes);
    const documentXml = await this.zipSecurity.readSafeXmlText(zip, 'word/document.xml');
    if (!documentXml) {
      throw new Error('Missing word/document.xml inside DOCX package.');
    }

    const coreXml = await this.zipSecurity.readSafeXmlText(zip, 'docProps/core.xml');
    const relsXml = await this.zipSecurity.readSafeXmlText(zip, 'word/_rels/document.xml.rels');
    const settingsXml = await this.zipSecurity.readSafeXmlText(zip, 'word/settings.xml');

    const pageSettings = await this.extractPageSettings(zip, documentXml);
    const metadata = this.extractMetadata(coreXml, fileName, bytes.byteLength);
    const fidelityReport = this.analyzeFidelity(zip, documentXml, relsXml, settingsXml, fileName);

    // Replace manual page breaks with a marker token before Mammoth conversion so we preserve them
    const pageBreakMarker = '__OE_MANUAL_PAGE_BREAK__';
    let mammothInput = bytes;
    if (/<w:br\b[^>]*w:type=["']page["']/i.test(documentXml)) {
      const patchedXml = documentXml.replace(
        /<w:br\b[^>]*w:type=["']page["'][^>]*\/>/gi,
        `<w:t>${pageBreakMarker}</w:t>`,
      );
      zip.file('word/document.xml', patchedXml);
      mammothInput = await zip.generateAsync({ type: 'arraybuffer' });
    }

    const mammothSource = {
      arrayBuffer: mammothInput,
      // Mammoth's Node unzip entry (used under Vitest/jsdom) reads `buffer` while browser reads `arrayBuffer`
      buffer: mammothInput,
    } as Parameters<typeof mammoth.convertToHtml>[0];

    const result = await mammoth.convertToHtml(mammothSource, {
      styleMap: [
        "p[style-name='Title'] => h1:fresh",
        "p[style-name='Subtitle'] => h2:fresh",
        'u => u',
        'strike => s',
      ],
      convertImage: mammoth.images.imgElement(async (image) => {
        const b64 = await image.readAsBase64String();
        const ct = image.contentType || 'image/png';
        // Restrict to safe raster image types
        if (!/^image\/(png|jpeg|jpg|gif|webp)$/i.test(ct)) {
          return { src: '' };
        }
        return { src: `data:${ct};base64,${b64}` };
      }),
    });

    const htmlWithBreaks = (result.value || '<p></p>').replaceAll(
      pageBreakMarker,
      '</div><div data-page-break="true" class="oe-page-break"></div><div>',
    );
    const sanitizedHtml = this.sanitizer.sanitizeHtml(htmlWithBreaks) || '<p></p>';

    return {
      html: sanitizedHtml,
      pageSettings,
      metadata,
      fidelityReport,
    };
  }

  private extractMetadata(
    coreXml: string | null,
    fileName: string,
    fileSize: number,
  ): DocumentMetadata {
    if (!coreXml) {
      return { title: fileName, fileSize };
    }
    const parser = new DOMParser();
    const doc = parser.parseFromString(coreXml, 'application/xml');
    const getTag = (local: string) => {
      const el = doc.getElementsByTagNameNS('*', local)[0];
      return el?.textContent?.trim() || undefined;
    };
    return {
      title: getTag('title') || fileName,
      author: getTag('creator'),
      subject: getTag('subject'),
      createdAt: getTag('created'),
      modifiedAt: getTag('modified'),
      fileSize,
    };
  }

  private async extractPageSettings(zip: JSZip, documentXml: string): Promise<DocxPageSettings> {
    const settings: DocxPageSettings = { ...DEFAULT_DOCX_PAGE_SETTINGS };
    const parser = new DOMParser();
    const doc = parser.parseFromString(documentXml, 'application/xml');

    const pgSz = doc.getElementsByTagNameNS('*', 'pgSz')[0];
    if (pgSz) {
      const wTwips = Number(pgSz.getAttribute('w:w') || pgSz.getAttribute('w') || 12240);
      const hTwips = Number(pgSz.getAttribute('w:h') || pgSz.getAttribute('h') || 15840);
      const orient = pgSz.getAttribute('w:orient') || pgSz.getAttribute('orient');
      if (orient === 'landscape' || wTwips > hTwips) {
        settings.orientation = 'landscape';
      }
      const shortSideIn = Math.min(wTwips, hTwips) / 1440;
      const longSideIn = Math.max(wTwips, hTwips) / 1440;
      if (Math.abs(longSideIn - 14) < 0.4) {
        settings.pageSize = 'Legal';
      } else if (Math.abs(shortSideIn - 8.27) < 0.15 && Math.abs(longSideIn - 11.69) < 0.3) {
        settings.pageSize = 'A4';
      } else {
        settings.pageSize = 'Letter';
      }
    }

    const pgMar = doc.getElementsByTagNameNS('*', 'pgMar')[0];
    if (pgMar) {
      const readIn = (attr: string, fallback: number) => {
        const raw = Number(pgMar.getAttribute(`w:${attr}`) || pgMar.getAttribute(attr));
        if (!Number.isFinite(raw) || raw <= 0) return fallback;
        return Math.round((raw / 1440) * 100) / 100;
      };
      settings.marginTopIn = readIn('top', 1);
      settings.marginBottomIn = readIn('bottom', 1);
      settings.marginLeftIn = readIn('left', 1);
      settings.marginRightIn = readIn('right', 1);
    }

    // Extract simple header/footer text if present
    const headerEntry = Object.keys(zip.files).find((k) => /^word\/header\d*\.xml$/i.test(k));
    if (headerEntry) {
      const hXml = await this.zipSecurity.readSafeXmlText(zip, headerEntry);
      if (hXml) {
        const hDoc = parser.parseFromString(hXml, 'application/xml');
        settings.headerText = (hDoc.documentElement.textContent || '').trim().slice(0, 140);
      }
    }
    const footerEntry = Object.keys(zip.files).find((k) => /^word\/footer\d*\.xml$/i.test(k));
    if (footerEntry) {
      const fXml = await this.zipSecurity.readSafeXmlText(zip, footerEntry);
      if (fXml) {
        const fDoc = parser.parseFromString(fXml, 'application/xml');
        settings.footerText = (fDoc.documentElement.textContent || '').trim().slice(0, 140);
      }
    }

    return settings;
  }

  /**
   * Inspects the raw OOXML package and XML to report preserved, approximated,
   * and unsupported Word features transparently to the user.
   */
  analyzeFidelity(
    zip: JSZip,
    documentXml: string,
    relsXml: string | null,
    settingsXml: string | null,
    fileName: string,
  ): FidelityReport {
    const items: FidelityItem[] = [];
    const countMatches = (xml: string, regex: RegExp) => (xml.match(regex) ?? []).length;

    const pCount = countMatches(documentXml, /<w:p\b/g);
    const tblCount = countMatches(documentXml, /<w:tbl\b/g);
    const imgCount = Object.keys(zip.files).filter((k) => k.startsWith('word/media/')).length;

    if (pCount > 0) {
      items.push({
        id: 'docx-paragraphs',
        feature: 'Paragraphs & Text Formatting',
        category: 'Core Content',
        status: 'preserved',
        count: pCount,
        locations: ['word/document.xml'],
        explanation:
          'Paragraph text, headings, bold, italic, underline, strike, colors, and alignment are imported.',
        exportEffect: 'Exported as editable OOXML paragraphs and text runs.',
      });
    }

    if (tblCount > 0) {
      items.push({
        id: 'docx-tables',
        feature: 'Tables',
        category: 'Core Content',
        status: 'approximated',
        count: tblCount,
        locations: ['word/document.xml'],
        explanation:
          'Table structure, cell contents, header rows, and basic borders are editable; complex nested Word table styles may be simplified.',
        exportEffect: 'Reconstructed as standard editable Word tables.',
      });
    }

    if (imgCount > 0) {
      items.push({
        id: 'docx-images',
        feature: 'Embedded Images',
        category: 'Media',
        status: 'preserved',
        count: imgCount,
        locations: ['word/media/'],
        explanation: 'Inline raster images (PNG/JPEG/WebP/GIF) are extracted and embedded.',
        exportEffect: 'Re-embedded into exported DOCX, PDF, HTML, and Markdown ZIP.',
      });
    }

    const trackedCount =
      countMatches(documentXml, /<w:ins\b/g) + countMatches(documentXml, /<w:del\b/g);
    if (trackedCount > 0) {
      items.push({
        id: 'docx-tracked-changes',
        feature: 'Tracked Changes (Revisions)',
        category: 'Review',
        status: 'unsupported',
        count: trackedCount,
        locations: ['word/document.xml'],
        explanation:
          'Word revision tracking (<w:ins>/<w:del>) is not preserved as separate revision history.',
        exportEffect:
          'Revision metadata will be dropped on export; review text carefully before saving.',
        workaround: 'Accept or reject tracked changes in a desktop Word processor before editing.',
      });
    }

    if (zip.file('word/comments.xml')) {
      items.push({
        id: 'docx-comments',
        feature: 'Review Comments',
        category: 'Review',
        status: 'unsupported',
        count: 1,
        locations: ['word/comments.xml'],
        explanation: 'Document margin comments are not editable in the rich-text canvas.',
        exportEffect: 'Comments are omitted from the reconstructed DOCX export.',
      });
    }

    if (zip.file('word/footnotes.xml') || zip.file('word/endnotes.xml')) {
      items.push({
        id: 'docx-notes',
        feature: 'Footnotes / Endnotes',
        category: 'References',
        status: 'approximated',
        count: (zip.file('word/footnotes.xml') ? 1 : 0) + (zip.file('word/endnotes.xml') ? 1 : 0),
        locations: ['word/footnotes.xml', 'word/endnotes.xml'].filter((p) => Boolean(zip.file(p))),
        explanation: 'Footnote/endnote references may be flattened inline during rich-text import.',
        exportEffect: 'Footnote anchors will not export as native Word footnote objects.',
      });
    }

    const floatingCount = countMatches(documentXml, /<wp:anchor\b/g);
    if (floatingCount > 0) {
      items.push({
        id: 'docx-floating',
        feature: 'Floating Objects & Text Wrapping',
        category: 'Layout',
        status: 'approximated',
        count: floatingCount,
        locations: ['word/document.xml'],
        explanation:
          'Floating positioned images/shapes with wrap-around text convert to inline flow.',
        exportEffect: 'Exported inline rather than absolute anchor positioning.',
      });
    }

    const textBoxCount = countMatches(documentXml, /<w:txbxContent\b/g);
    if (textBoxCount > 0) {
      items.push({
        id: 'docx-textboxes',
        feature: 'Text Boxes & Shapes',
        category: 'Graphics',
        status: 'unsupported',
        count: textBoxCount,
        locations: ['word/document.xml'],
        explanation: 'DrawingML/VML text boxes and custom Word shapes cannot be edited in place.',
        exportEffect: 'Shape geometry is omitted; visible text may be flattened into paragraphs.',
      });
    }

    const mathCount = countMatches(documentXml, /<m:oMath\b/g);
    if (mathCount > 0) {
      items.push({
        id: 'docx-equations',
        feature: 'OMML Equations',
        category: 'Technical',
        status: 'unsupported',
        count: mathCount,
        locations: ['word/document.xml'],
        explanation: 'Office Math Markup Language (OMML) equations are not natively editable.',
        exportEffect: 'Equations may be lost or degraded on DOCX export.',
      });
    }

    const chartFiles = Object.keys(zip.files).filter((k) => k.startsWith('word/charts/'));
    if (chartFiles.length > 0) {
      items.push({
        id: 'docx-charts',
        feature: 'Embedded Charts',
        category: 'Graphics',
        status: 'unsupported',
        count: chartFiles.length,
        locations: chartFiles,
        explanation: 'Native OOXML charts cannot be edited in OpenEdit.',
        exportEffect: 'Charts are not retained on DOCX reconstruction.',
      });
    }

    const smartArtFiles = Object.keys(zip.files).filter((k) => k.startsWith('word/diagrams/'));
    if (smartArtFiles.length > 0) {
      items.push({
        id: 'docx-smartart',
        feature: 'SmartArt Diagrams',
        category: 'Graphics',
        status: 'unsupported',
        count: smartArtFiles.length,
        locations: smartArtFiles,
        explanation: 'SmartArt diagram definitions are not supported for browser-side editing.',
        exportEffect: 'SmartArt graphics will be omitted on export.',
      });
    }

    const oleFiles = Object.keys(zip.files).filter((k) => k.startsWith('word/embeddings/'));
    if (oleFiles.length > 0) {
      items.push({
        id: 'docx-ole',
        feature: 'Embedded OLE Objects',
        category: 'Embedded',
        status: 'unsupported',
        count: oleFiles.length,
        locations: oleFiles,
        explanation: 'Embedded external OLE binaries are blocked/unsupported for security.',
        exportEffect: 'OLE binaries are stripped on export.',
      });
    }

    const fieldCount =
      countMatches(documentXml, /<w:fldSimple\b/g) + countMatches(documentXml, /<w:fldChar\b/g);
    if (fieldCount > 0) {
      items.push({
        id: 'docx-fields',
        feature: 'Dynamic Word Fields / TOC',
        category: 'Structure',
        status: 'approximated',
        count: fieldCount,
        locations: ['word/document.xml'],
        explanation:
          'Dynamic fields such as auto Table of Contents or cross-references import as static text.',
        exportEffect: 'Exported as plain text rather than auto-updating Word fields.',
      });
    }

    const multiColCount = countMatches(documentXml, /<w:cols\b[^>]*w:num=["'][2-9]/g);
    if (multiColCount > 0) {
      items.push({
        id: 'docx-columns',
        feature: 'Multi-Column Layout',
        category: 'Layout',
        status: 'approximated',
        count: multiColCount,
        locations: ['word/document.xml'],
        explanation: 'Multi-column section layouts display and export as single-column flow.',
        exportEffect: 'Exported as single-column text flow.',
      });
    }

    if (relsXml && /TargetMode=["']External["']/i.test(relsXml)) {
      items.push({
        id: 'docx-ext-rels',
        feature: 'External Relationships / Hyperlinks',
        category: 'Security',
        status: 'preserved',
        count: countMatches(relsXml, /TargetMode=["']External["']/gi),
        locations: ['word/_rels/document.xml.rels'],
        explanation:
          'External hyperlinks are validated for safe protocols (http/https/mailto). Externally linked remote images are never auto-fetched.',
        exportEffect: 'Safe hyperlinks are preserved; remote image fetches remain blocked.',
      });
    }

    if (settingsXml && /<w:documentProtection\b/i.test(settingsXml)) {
      items.push({
        id: 'docx-protection',
        feature: 'Word Editing Protection Flags',
        category: 'Security',
        status: 'unsupported',
        count: 1,
        locations: ['word/settings.xml'],
        explanation: 'The source file declared Word editing restrictions.',
        exportEffect: 'Protection XML flags are not re-applied on reconstructed export.',
      });
    }

    return buildFidelityReport('docx', fileName, items);
  }
}
