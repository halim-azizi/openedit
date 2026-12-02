import { Injectable, inject } from '@angular/core';
import JSZip from 'jszip';
import { SECURITY_LIMITS } from '../configuration/app-config';
import { SanitizationService } from './sanitization.service';

export interface ZipSecurityBudget {
  maxEntries: number;
  maxUncompressedBytes: number;
  maxSingleXmlBytes: number;
  maxSingleImageBytes: number;
}

export interface SafeZipResult {
  zip: JSZip;
  entryPaths: string[];
  entryCount: number;
}

@Injectable({ providedIn: 'root' })
export class ZipSecurityService {
  private readonly sanitizer = inject(SanitizationService);

  private readonly defaultBudget: ZipSecurityBudget = {
    maxEntries: SECURITY_LIMITS.maxZipEntries,
    maxUncompressedBytes: SECURITY_LIMITS.maxZipUncompressedBytes,
    maxSingleXmlBytes: SECURITY_LIMITS.maxXmlEntryBytes,
    maxSingleImageBytes: SECURITY_LIMITS.maxImageBytes,
  };

  /**
   * Loads and validates a ZIP archive against entry-count, path-traversal, and size safeguards.
   */
  async loadAndValidateZip(
    data: ArrayBuffer | Uint8Array,
    budgetOverrides?: Partial<ZipSecurityBudget>,
  ): Promise<SafeZipResult> {
    const budget: ZipSecurityBudget = { ...this.defaultBudget, ...budgetOverrides };
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);

    if (bytes.byteLength < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
      throw new Error('Invalid ZIP signature. File is not a valid ZIP-based OOXML package.');
    }

    let zip: JSZip;
    try {
      zip = await JSZip.loadAsync(bytes);
    } catch (err) {
      throw new Error(
        `Unable to read ZIP package structure: ${err instanceof Error ? err.message : 'Corrupted archive'}`,
        { cause: err },
      );
    }

    const entryPaths: string[] = [];
    let declaredUncompressedTotal = 0;

    for (const [rawPath, entry] of Object.entries(zip.files)) {
      entryPaths.push(rawPath);
      if (entryPaths.length > budget.maxEntries) {
        throw new Error(
          `Archive exceeds the security safeguard limit of ${budget.maxEntries} entries.`,
        );
      }

      // Path traversal / unsafe path guard
      this.sanitizer.validatePackagePath(rawPath);

      // Inspect internal JSZip metadata if present before decompressing
      const internalMeta = entry as unknown as {
        _data?: { uncompressedSize?: number };
      };
      const declaredSize = internalMeta._data?.uncompressedSize;
      if (typeof declaredSize === 'number' && declaredSize > 0) {
        declaredUncompressedTotal += declaredSize;
        if (declaredUncompressedTotal > budget.maxUncompressedBytes) {
          throw new Error(
            `Archive exceeds the security decompressed size safeguard (${Math.round(budget.maxUncompressedBytes / (1024 * 1024))} MB).`,
          );
        }
      }
    }

    return {
      zip,
      entryPaths,
      entryCount: entryPaths.length,
    };
  }

  /**
   * Safely extracts an XML or text entry with strict byte budget and XXE check.
   */
  async readSafeXmlText(
    zip: JSZip,
    entryPath: string,
    maxBytes = SECURITY_LIMITS.maxXmlEntryBytes,
  ): Promise<string | null> {
    const safePath = this.sanitizer.validatePackagePath(entryPath);
    const entry = zip.file(safePath);
    if (!entry) return null;

    const bytes = await entry.async('uint8array');
    if (bytes.byteLength > maxBytes) {
      throw new Error(
        `XML entry "${safePath}" exceeds safety size budget (${Math.round(maxBytes / (1024 * 1024))} MB).`,
      );
    }
    const text = new TextDecoder('utf-8').decode(bytes);
    this.sanitizer.assertSafeXml(text);
    return text;
  }

  /**
   * Safely extracts a binary asset (e.g. embedded image) within size limits.
   */
  async readSafeBinary(
    zip: JSZip,
    entryPath: string,
    maxBytes = SECURITY_LIMITS.maxImageBytes,
  ): Promise<Uint8Array | null> {
    const safePath = this.sanitizer.validatePackagePath(entryPath);
    const entry = zip.file(safePath);
    if (!entry) return null;

    const bytes = await entry.async('uint8array');
    if (bytes.byteLength > maxBytes) {
      throw new Error(
        `Embedded binary asset "${safePath}" exceeds safety size budget (${Math.round(maxBytes / (1024 * 1024))} MB).`,
      );
    }
    return bytes;
  }
}
