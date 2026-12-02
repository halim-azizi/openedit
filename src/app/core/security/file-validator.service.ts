import { Injectable, inject } from '@angular/core';
import { UNSUPPORTED_LEGACY_EXTENSIONS } from '../configuration/app-config';
import { DocumentType } from '../models/document.models';
import { WorkerRpcService } from '../workers/worker-rpc.service';
import { ZipSecurityService } from './zip-security.service';

export interface ValidatedFileResult {
  valid: boolean;
  type?: DocumentType;
  fileName: string;
  byteLength: number;
  bytes?: ArrayBuffer;
  errorTitle?: string;
  errorMessage?: string;
}

@Injectable({ providedIn: 'root' })
export class FileValidatorService {
  private readonly zipSecurity = inject(ZipSecurityService);
  private readonly workerRpc = inject(WorkerRpcService);

  getExtension(fileName: string): string {
    const dotIndex = fileName.lastIndexOf('.');
    return dotIndex >= 0 ? fileName.slice(dotIndex).toLowerCase() : '';
  }

  async validateFile(file: File): Promise<ValidatedFileResult> {
    const ext = this.getExtension(file.name);
    if (UNSUPPORTED_LEGACY_EXTENSIONS[ext]) {
      return {
        valid: false,
        fileName: file.name,
        byteLength: file.size,
        errorTitle: `Unsupported file format (${ext})`,
        errorMessage: UNSUPPORTED_LEGACY_EXTENSIONS[ext],
      };
    }

    if (file.size === 0) {
      return {
        valid: false,
        fileName: file.name,
        byteLength: 0,
        errorTitle: 'Empty file',
        errorMessage: `"${file.name}" is 0 bytes and cannot be opened.`,
      };
    }

    let bytes: ArrayBuffer;
    try {
      bytes = await file.arrayBuffer();
    } catch {
      return {
        valid: false,
        fileName: file.name,
        byteLength: file.size,
        errorTitle: 'Could not read file',
        errorMessage: `Unable to read "${file.name}" from your device.`,
      };
    }

    return this.validateBytes(bytes, file.name);
  }

  async validateBytes(bytes: ArrayBuffer, fileName: string): Promise<ValidatedFileResult> {
    const ext = this.getExtension(fileName);
    if (UNSUPPORTED_LEGACY_EXTENSIONS[ext]) {
      return {
        valid: false,
        fileName,
        byteLength: bytes.byteLength,
        errorTitle: `Unsupported file format (${ext})`,
        errorMessage: UNSUPPORTED_LEGACY_EXTENSIONS[ext],
      };
    }

    const header = new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 1024));
    if (header.byteLength < 4) {
      return {
        valid: false,
        fileName,
        byteLength: bytes.byteLength,
        errorTitle: 'Invalid or truncated file',
        errorMessage: `"${fileName}" is too small to be a valid PDF, DOCX, or PPTX document.`,
      };
    }

    // Check PDF magic header (%PDF- anywhere within the first 1024 bytes per PDF spec)
    const headerAscii = new TextDecoder('latin1').decode(header);
    if (headerAscii.includes('%PDF-')) {
      return {
        valid: true,
        type: 'pdf',
        fileName,
        byteLength: bytes.byteLength,
        bytes,
      };
    }

    // Check OLE Compound File Binary (encrypted Office or legacy .doc/.ppt renamed)
    if (header[0] === 0xd0 && header[1] === 0xcf && header[2] === 0x11 && header[3] === 0xe0) {
      return {
        valid: false,
        fileName,
        byteLength: bytes.byteLength,
        errorTitle: 'Encrypted or legacy Office format',
        errorMessage:
          'This file uses the legacy OLE binary format or Office password encryption, which is not supported in browser-side OOXML editing.',
      };
    }

    // Check ZIP magic bytes (PK\x03\x04) for DOCX / PPTX (offloaded to Web Worker when available)
    if (header[0] === 0x50 && header[1] === 0x4b && header[2] === 0x03 && header[3] === 0x04) {
      try {
        // Clone buffer before sending to worker so original bytes remain intact for caller
        const workerCopy = bytes.slice(0);
        const inspected = await this.workerRpc.run<
          { bytes: ArrayBuffer; fileName: string },
          { valid: boolean; type?: 'docx' | 'pptx'; errorTitle?: string; errorMessage?: string }
        >(
          () =>
            typeof Worker !== 'undefined'
              ? new Worker(new URL('../workers/archive-inspector.worker', import.meta.url), {
                  type: 'module',
                })
              : null,
          'inspect-ooxml-zip',
          { bytes: workerCopy, fileName },
          async () => {
            const { zip } = await this.zipSecurity.loadAndValidateZip(bytes);
            const hasContentTypes = Boolean(zip.file('[Content_Types].xml'));
            const hasWord = Boolean(zip.file('word/document.xml'));
            const hasPpt = Boolean(zip.file('ppt/presentation.xml'));
            const hasMacros =
              Boolean(zip.file('word/vbaProject.bin')) || Boolean(zip.file('ppt/vbaProject.bin'));

            if (hasMacros) {
              return {
                valid: false,
                errorTitle: 'Macro-enabled document blocked',
                errorMessage:
                  'This file contains VBA macros (vbaProject.bin). OpenEdit rejects macro-enabled documents for security.',
              };
            }
            if (hasContentTypes && hasWord) return { valid: true, type: 'docx' };
            if (hasContentTypes && hasPpt) return { valid: true, type: 'pptx' };
            return {
              valid: false,
              errorTitle: 'Unsupported ZIP archive',
              errorMessage:
                'This ZIP archive is not a recognized Word (.docx) or PowerPoint (.pptx) package.',
            };
          },
          { transfer: [workerCopy] },
        );

        if (inspected.valid && inspected.type) {
          return {
            valid: true,
            type: inspected.type,
            fileName,
            byteLength: bytes.byteLength,
            bytes,
          };
        }

        return {
          valid: false,
          fileName,
          byteLength: bytes.byteLength,
          errorTitle: inspected.errorTitle ?? 'Unsupported ZIP archive',
          errorMessage:
            inspected.errorMessage ??
            'This ZIP archive is not a recognized Word (.docx) or PowerPoint (.pptx) package.',
        };
      } catch (err) {
        return {
          valid: false,
          fileName,
          byteLength: bytes.byteLength,
          errorTitle: 'Invalid or unsafe Office archive',
          errorMessage:
            err instanceof Error
              ? err.message
              : 'The file could not be validated as a safe OOXML package.',
        };
      }
    }

    return {
      valid: false,
      fileName,
      byteLength: bytes.byteLength,
      errorTitle: 'Unsupported file type',
      errorMessage: `"${fileName}" does not match a valid PDF, DOCX, or PPTX file signature. Supported formats are .pdf, .docx, and .pptx.`,
    };
  }
}
