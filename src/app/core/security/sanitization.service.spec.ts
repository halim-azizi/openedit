import { TestBed } from '@angular/core/testing';
import { SanitizationService } from './sanitization.service';

describe('SanitizationService', () => {
  let service: SanitizationService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(SanitizationService);
  });

  it('strips scripts, iframes, and inline event handlers from untrusted HTML', () => {
    const dirty =
      '<p onclick="alert(1)">Hello</p><script>window.__xss=1</script><img src=x onerror=alert(2)><iframe src="https://evil.test"></iframe>';
    const clean = service.sanitizeHtml(dirty);
    expect(clean).toContain('Hello');
    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('onerror');
    expect(clean).not.toContain('onclick');
    expect(clean).not.toContain('<iframe');
  });

  it('rejects dangerous URI schemes in links', () => {
    expect(service.sanitizeLinkUrl('javascript:alert(1)')).toBeNull();
    expect(service.sanitizeLinkUrl('vbscript:msgbox(1)')).toBeNull();
    expect(service.sanitizeLinkUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(service.sanitizeLinkUrl('https://example.org/doc')).toBe('https://example.org/doc');
    expect(service.sanitizeLinkUrl('mailto:user@example.org')).toBe('mailto:user@example.org');
    expect(service.sanitizeLinkUrl('#section-1')).toBe('#section-1');
  });

  it('blocks ZIP path traversal and absolute paths', () => {
    expect(service.validatePackagePath('word/document.xml')).toBe('word/document.xml');
    expect(() => service.validatePackagePath('../evil.xml')).toThrow();
    expect(() => service.validatePackagePath('word/../../etc/passwd')).toThrow();
    expect(() => service.validatePackagePath('/etc/passwd')).toThrow();
    expect(() => service.validatePackagePath('C:\\Windows\\win.ini')).toThrow();
  });

  it('resolves relative OOXML relationship paths safely', () => {
    expect(service.resolveRelationshipPath('ppt/slides', '../media/image1.png')).toBe(
      'ppt/media/image1.png',
    );
    expect(service.resolveRelationshipPath('word', '/word/media/pic.jpg')).toBe(
      'word/media/pic.jpg',
    );
    expect(() => service.resolveRelationshipPath('ppt/slides', '../../../escape.txt')).toThrow();
    expect(() =>
      service.resolveRelationshipPath('word', 'https://attacker.invalid/track.png'),
    ).toThrow();
  });

  it('sanitizes filenames and enforces required extensions', () => {
    expect(service.sanitizeFilename('report<>:"/\\|?*.pdf', '.pdf')).toBe('report_.pdf');
    expect(service.sanitizeFilename('CON.pdf', '.pdf')).toBe('openedit_CON.pdf');
    expect(service.sanitizeFilename('my-deck.docx', '.pptx')).toBe('my-deck.pptx');
  });

  it('rejects XML containing DOCTYPE or ENTITY declarations', () => {
    expect(() =>
      service.assertSafeXml('<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><a/>'),
    ).toThrow();
    expect(() => service.assertSafeXml('<document><p>Safe</p></document>')).not.toThrow();
  });
});
