import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { SUPPORTED_DOCUMENT_TYPES } from '../configuration/app-config';
import { DocumentHandoffPayload, DocumentType } from '../models/document.models';
import { FileValidatorService } from '../security/file-validator.service';
import { NotificationService } from './notification.service';

@Injectable({ providedIn: 'root' })
export class DocumentHandoffService {
  private readonly router = inject(Router);
  private readonly validator = inject(FileValidatorService);
  private readonly notifications = inject(NotificationService);

  private pendingPayload: DocumentHandoffPayload | null = null;
  readonly activeUnsavedEditor = signal<{ type: DocumentType; fileName: string } | null>(null);

  setUnsavedState(info: { type: DocumentType; fileName: string } | null): void {
    this.activeUnsavedEditor.set(info);
  }

  consumePending(expectedType?: DocumentType): DocumentHandoffPayload | null {
    if (!this.pendingPayload) return null;
    if (expectedType && this.pendingPayload.type !== expectedType) {
      return null;
    }
    const payload = this.pendingPayload;
    this.pendingPayload = null;
    return payload;
  }

  async openLocalFile(file: File): Promise<boolean> {
    const result = await this.validator.validateFile(file);
    if (!result.valid || !result.type || !result.bytes) {
      this.notifications.error(
        result.errorTitle ?? 'Unsupported file',
        result.errorMessage ?? 'Unable to open the selected file.',
      );
      return false;
    }

    this.pendingPayload = {
      kind: 'file',
      type: result.type,
      file,
      bytes: result.bytes,
      fileName: result.fileName,
    };

    const targetRoute = SUPPORTED_DOCUMENT_TYPES[result.type].route;
    await this.router.navigateByUrl(targetRoute);
    return true;
  }

  async openSession(sessionId: string, type: DocumentType): Promise<void> {
    this.pendingPayload = {
      kind: 'session',
      type,
      sessionId,
    };
    await this.router.navigateByUrl(SUPPORTED_DOCUMENT_TYPES[type].route);
  }

  async createBlank(type: DocumentType): Promise<void> {
    this.pendingPayload = {
      kind: 'blank',
      type,
    };
    await this.router.navigateByUrl(SUPPORTED_DOCUMENT_TYPES[type].route);
  }

  async openSample(type: DocumentType, sampleUrl: string, fileName: string): Promise<void> {
    this.pendingPayload = {
      kind: 'sample',
      type,
      sampleUrl,
      fileName,
    };
    await this.router.navigateByUrl(SUPPORTED_DOCUMENT_TYPES[type].route);
  }
}
