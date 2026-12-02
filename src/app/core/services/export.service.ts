import { Injectable, inject } from '@angular/core';
import { ExportOptions, ExportResult } from '../models/document.models';
import { SanitizationService } from '../security/sanitization.service';

interface FileSystemWritableFileStreamLike {
  write(data: Blob | ArrayBuffer | Uint8Array): Promise<void>;
  close(): Promise<void>;
}

interface FileSystemFileHandleLike {
  name: string;
  createWritable(): Promise<FileSystemWritableFileStreamLike>;
}

interface WindowWithFileSystemAccess extends Window {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{ description: string; accept: Record<string, string[]> }>;
  }) => Promise<FileSystemFileHandleLike>;
}

@Injectable({ providedIn: 'root' })
export class ExportService {
  private readonly sanitizer = inject(SanitizationService);

  supportsFileSystemSave(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof (window as WindowWithFileSystemAccess).showSaveFilePicker === 'function'
    );
  }

  async exportBytes(
    data: Uint8Array | ArrayBuffer | Blob,
    options: ExportOptions,
  ): Promise<ExportResult> {
    const extMatch = options.fileName.match(/(\.[^.]+)$/);
    const ext = extMatch ? extMatch[1] : undefined;
    const safeName = this.sanitizer.sanitizeFilename(options.fileName, ext);

    let blob: Blob;
    if (data instanceof Blob) {
      blob = data;
    } else if (data instanceof Uint8Array) {
      const copy = new Uint8Array(data.byteLength);
      copy.set(data);
      blob = new Blob([copy.buffer], { type: options.mimeType });
    } else {
      blob = new Blob([data], { type: options.mimeType });
    }

    if (options.useFileSystemAccess && this.supportsFileSystemSave()) {
      try {
        const picker = (window as WindowWithFileSystemAccess).showSaveFilePicker!;
        const handle = await picker({
          suggestedName: safeName,
          types: ext
            ? [
                {
                  description: safeName,
                  accept: { [options.mimeType]: [ext] },
                },
              ]
            : undefined,
        });
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
        return {
          success: true,
          fileName: handle.name || safeName,
          byteLength: blob.size,
          method: 'file-system-access',
        };
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return {
            success: false,
            fileName: safeName,
            byteLength: 0,
            method: 'file-system-access',
            canceled: true,
          };
        }
        // Fallback smoothly to standard blob download if picker fails
      }
    }

    const url = URL.createObjectURL(blob);
    try {
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = safeName;
      anchor.rel = 'noopener';
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      return {
        success: true,
        fileName: safeName,
        byteLength: blob.size,
        method: 'blob-download',
      };
    } catch (err) {
      return {
        success: false,
        fileName: safeName,
        byteLength: 0,
        method: 'blob-download',
        error: err instanceof Error ? err.message : 'Download failed',
      };
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }
  }
}
