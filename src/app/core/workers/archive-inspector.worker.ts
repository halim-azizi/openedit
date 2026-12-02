/// <reference lib="webworker" />

import JSZip from 'jszip';
import { SECURITY_LIMITS } from '../configuration/app-config';
import { WorkerMessageEvent, WorkerRequest } from '../models/document.models';

interface InspectZipPayload {
  bytes: ArrayBuffer;
  fileName: string;
}

interface InspectZipResult {
  valid: boolean;
  type?: 'docx' | 'pptx';
  errorTitle?: string;
  errorMessage?: string;
}

function validatePath(entryPath: string): void {
  if (!entryPath || entryPath.includes('\0') || entryPath.includes('\\')) {
    throw new Error(`Unsafe archive path: ${entryPath}`);
  }
  if (/^[a-zA-Z]:/.test(entryPath) || entryPath.startsWith('/')) {
    throw new Error(`Unsafe absolute archive path: ${entryPath}`);
  }
  for (const seg of entryPath.split('/')) {
    if (seg === '..') {
      throw new Error(`Unsafe archive path traversal detected: ${entryPath}`);
    }
  }
}

addEventListener('message', async (event: MessageEvent<WorkerRequest<InspectZipPayload>>) => {
  const req = event.data;
  if (!req || req.type !== 'inspect-ooxml-zip') return;

  try {
    const { bytes } = req.payload;
    const zip = await JSZip.loadAsync(bytes);
    const entries = Object.entries(zip.files);

    if (entries.length > SECURITY_LIMITS.maxZipEntries) {
      throw new Error(
        `Archive exceeds security safeguard limit of ${SECURITY_LIMITS.maxZipEntries} entries.`,
      );
    }

    let declaredTotal = 0;
    for (const [rawPath, entry] of entries) {
      validatePath(rawPath);
      const internalMeta = entry as unknown as { _data?: { uncompressedSize?: number } };
      const size = internalMeta._data?.uncompressedSize;
      if (typeof size === 'number' && size > 0) {
        declaredTotal += size;
        if (declaredTotal > SECURITY_LIMITS.maxZipUncompressedBytes) {
          throw new Error('Archive exceeds decompressed size safeguard.');
        }
      }
    }

    const hasContentTypes = Boolean(zip.file('[Content_Types].xml'));
    const hasWord = Boolean(zip.file('word/document.xml'));
    const hasPpt = Boolean(zip.file('ppt/presentation.xml'));
    const hasMacros =
      Boolean(zip.file('word/vbaProject.bin')) || Boolean(zip.file('ppt/vbaProject.bin'));

    let result: InspectZipResult;
    if (hasMacros) {
      result = {
        valid: false,
        errorTitle: 'Macro-enabled document blocked',
        errorMessage:
          'This file contains VBA macros (vbaProject.bin). OpenEdit rejects macro-enabled documents for security.',
      };
    } else if (hasContentTypes && hasWord) {
      result = { valid: true, type: 'docx' };
    } else if (hasContentTypes && hasPpt) {
      result = { valid: true, type: 'pptx' };
    } else {
      result = {
        valid: false,
        errorTitle: 'Unsupported ZIP archive',
        errorMessage:
          'This ZIP archive is not a recognized Word (.docx) or PowerPoint (.pptx) package.',
      };
    }

    const msg: WorkerMessageEvent<InspectZipResult> = {
      jobId: req.jobId,
      kind: 'success',
      result,
    };
    postMessage(msg);
  } catch (err) {
    const msg: WorkerMessageEvent<InspectZipResult> = {
      jobId: req.jobId,
      kind: 'error',
      error: err instanceof Error ? err.message : 'Unable to validate ZIP archive.',
    };
    postMessage(msg);
  }
});
