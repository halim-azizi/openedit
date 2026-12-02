import { TestBed } from '@angular/core/testing';
import JSZip from 'jszip';
import { FileValidatorService } from './file-validator.service';

describe('FileValidatorService', () => {
  let service: FileValidatorService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(FileValidatorService);
  });

  it('detects valid PDF header bytes', async () => {
    const bytes = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n').buffer;
    const res = await service.validateBytes(bytes, 'sample.pdf');
    expect(res.valid).toBe(true);
    expect(res.type).toBe('pdf');
  });

  it('detects valid DOCX OOXML package', async () => {
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<Types/>');
    zip.file('word/document.xml', '<w:document/>');
    const bytes = await zip.generateAsync({ type: 'arraybuffer' });
    const res = await service.validateBytes(bytes, 'report.docx');
    expect(res.valid).toBe(true);
    expect(res.type).toBe('docx');
  });

  it('detects valid PPTX OOXML package', async () => {
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<Types/>');
    zip.file('ppt/presentation.xml', '<p:presentation/>');
    const bytes = await zip.generateAsync({ type: 'arraybuffer' });
    const res = await service.validateBytes(bytes, 'slides.pptx');
    expect(res.valid).toBe(true);
    expect(res.type).toBe('pptx');
  });

  it('blocks macro-enabled Office files with vbaProject.bin', async () => {
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<Types/>');
    zip.file('word/document.xml', '<w:document/>');
    zip.file('word/vbaProject.bin', new Uint8Array([1, 2, 3]));
    const bytes = await zip.generateAsync({ type: 'arraybuffer' });
    const res = await service.validateBytes(bytes, 'macro.docx');
    expect(res.valid).toBe(false);
    expect(res.errorMessage).toContain('VBA macros');
  });

  it('rejects legacy .doc and .ppt extensions with clear errors', async () => {
    const dummy = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0]).buffer;
    const resDoc = await service.validateBytes(dummy, 'legacy.doc');
    expect(resDoc.valid).toBe(false);
    expect(resDoc.errorMessage).toContain('.docx');

    const resPpt = await service.validateBytes(dummy, 'legacy.ppt');
    expect(resPpt.valid).toBe(false);
    expect(resPpt.errorMessage).toContain('.pptx');
  });

  it('rejects corrupted binary files', async () => {
    const garbage = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer;
    const res = await service.validateBytes(garbage, 'corrupt.pdf');
    expect(res.valid).toBe(false);
  });
});
