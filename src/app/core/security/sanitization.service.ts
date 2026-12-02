import { Injectable } from '@angular/core';
import DOMPurify from 'dompurify';

const FORBIDDEN_URI_SCHEME = /^\s*(javascript|vbscript|file|data:\s*text\/html)/i;
const SAFE_EXTERNAL_URL = /^(https?:|mailto:)/i;

@Injectable({ providedIn: 'root' })
export class SanitizationService {
  /**
   * Sanitizes untrusted imported or pasted HTML.
   * Strips scripts, event handlers, iframes, objects, and dangerous URI schemes.
   */
  sanitizeHtml(rawHtml: string): string {
    if (!rawHtml) return '';
    return DOMPurify.sanitize(rawHtml, {
      USE_PROFILES: { html: true },
      FORBID_TAGS: [
        'script',
        'iframe',
        'object',
        'embed',
        'form',
        'input',
        'button',
        'textarea',
        'select',
        'style',
        'link',
        'meta',
        'base',
        'applet',
      ],
      FORBID_ATTR: [
        'onerror',
        'onload',
        'onclick',
        'onmouseover',
        'onfocus',
        'onblur',
        'formaction',
        'srcdoc',
      ],
      ALLOW_DATA_ATTR: true,
      ADD_ATTR: ['target', 'rel', 'colspan', 'rowspan', 'data-page-break', 'data-align'],
    });
  }

  /**
   * Sanitizes untrusted SVG markup by stripping scripts, foreignObject, and external references.
   */
  sanitizeSvg(rawSvg: string): string {
    if (!rawSvg) return '';
    return DOMPurify.sanitize(rawSvg, {
      USE_PROFILES: { svg: true, svgFilters: true },
      FORBID_TAGS: ['script', 'foreignObject', 'iframe', 'object', 'embed', 'a'],
      FORBID_ATTR: ['onload', 'onerror', 'onclick', 'xlink:href', 'href'],
    });
  }

  /**
   * Validates whether an external URL is safe to present/open on explicit user click.
   */
  isSafeExternalUrl(url: string): boolean {
    if (!url || typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (FORBIDDEN_URI_SCHEME.test(trimmed)) return false;
    return SAFE_EXTERNAL_URL.test(trimmed);
  }

  /**
   * Validates a link URL for document hyperlinks (allows https, http, mailto, or in-doc #anchor).
   */
  sanitizeLinkUrl(url: string): string | null {
    const trimmed = url.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith('#')) {
      return /^#[a-zA-Z0-9_-]+$/.test(trimmed) ? trimmed : null;
    }
    if (this.isSafeExternalUrl(trimmed)) {
      return trimmed;
    }
    return null;
  }

  /**
   * Validates and normalizes an internal OOXML ZIP package path.
   * Rejects path traversal, absolute paths, drive letters, backslashes, and null bytes.
   */
  validatePackagePath(entryPath: string): string {
    if (!entryPath || entryPath.includes('\0')) {
      throw new Error('Invalid archive path: empty or contains null byte.');
    }
    if (entryPath.includes('\\')) {
      throw new Error(`Unsafe archive path containing backslash: ${entryPath}`);
    }
    if (/^[a-zA-Z]:/.test(entryPath) || entryPath.startsWith('/')) {
      throw new Error(`Unsafe absolute archive path: ${entryPath}`);
    }
    const segments = entryPath.split('/');
    const resolved: string[] = [];
    for (const seg of segments) {
      if (!seg || seg === '.') continue;
      if (seg === '..') {
        throw new Error(`Unsafe archive path traversal detected: ${entryPath}`);
      }
      resolved.push(seg);
    }
    return resolved.join('/');
  }

  /**
   * Safely resolves a relative OOXML relationship target against a base directory.
   */
  resolveRelationshipPath(baseDir: string, target: string): string {
    if (!target || target.includes('\0')) {
      throw new Error('Invalid relationship target.');
    }
    if (FORBIDDEN_URI_SCHEME.test(target) || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(target)) {
      throw new Error(
        `External or protocol URI is not allowed as internal package target: ${target}`,
      );
    }
    const cleanedTarget = target.replace(/\\/g, '/');
    const baseSegments = cleanedTarget.startsWith('/')
      ? []
      : baseDir
          .replace(/^\/+|\/+$/g, '')
          .split('/')
          .filter(Boolean);
    const targetSegments = cleanedTarget.replace(/^\/+/, '').split('/');
    const stack = [...baseSegments];
    for (const seg of targetSegments) {
      if (!seg || seg === '.') continue;
      if (seg === '..') {
        if (stack.length === 0) {
          throw new Error(`Relationship path escapes archive root: ${target}`);
        }
        stack.pop();
      } else {
        stack.push(seg);
      }
    }
    return stack.join('/');
  }

  /**
   * Sanitizes an output filename for safe cross-platform downloads.
   */
  sanitizeFilename(name: string, requiredExtension?: string): string {
    let cleaned = Array.from(name || 'document')
      .filter((ch) => {
        const code = ch.charCodeAt(0);
        return code >= 32 && code !== 127;
      })
      .join('')
      .replace(/[<>:"/\\|?*]+/g, '_')
      .replace(/\.\.+/g, '.')
      .trim();

    // Prevent Windows reserved device names
    const baseNoExt = cleaned.replace(/\.[^.]+$/, '');
    if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(baseNoExt)) {
      cleaned = `openedit_${cleaned}`;
    }

    if (!cleaned || cleaned === '.') {
      cleaned = 'document';
    }

    if (cleaned.length > 180) {
      cleaned = cleaned.slice(0, 180);
    }

    if (requiredExtension) {
      const normalizedExt = requiredExtension.startsWith('.')
        ? requiredExtension.toLowerCase()
        : `.${requiredExtension.toLowerCase()}`;
      if (!cleaned.toLowerCase().endsWith(normalizedExt)) {
        // Strip mismatched known doc extension if present
        cleaned = cleaned.replace(/\.(pdf|docx|pptx|html|md|zip)$/i, '');
        cleaned = `${cleaned}${normalizedExt}`;
      }
    }

    return cleaned;
  }

  /**
   * Validates raw XML text before DOMParser to reject dangerous DTD / ENTITY declarations (XXE defense).
   */
  assertSafeXml(xmlText: string): void {
    if (/<!DOCTYPE\b/i.test(xmlText) || /<!ENTITY\b/i.test(xmlText)) {
      throw new Error(
        'Document XML contains prohibited DOCTYPE or ENTITY declarations and was blocked for security.',
      );
    }
  }
}
