import { Injectable } from '@angular/core';
import { WorkerMessageEvent, WorkerRequest } from '../models/document.models';

export interface WorkerJobOptions {
  transfer?: Transferable[];
  onProgress?: (progress: number, message?: string) => void;
  signal?: AbortSignal;
}

/**
 * Typed Web Worker RPC runner with job IDs, progress reporting, cancellation,
 * stale-result protection, and automatic main-thread fallback when Workers are unsupported.
 */
@Injectable({ providedIn: 'root' })
export class WorkerRpcService {
  private jobCounter = 0;

  createJobId(prefix = 'job'): string {
    this.jobCounter += 1;
    return `${prefix}_${Date.now()}_${this.jobCounter}`;
  }

  run<TPayload, TResult>(
    workerFactory: () => Worker | null,
    type: string,
    payload: TPayload,
    fallback: (payload: TPayload) => Promise<TResult>,
    options?: WorkerJobOptions,
  ): Promise<TResult> {
    if (typeof Worker === 'undefined') {
      return fallback(payload);
    }

    let worker: Worker | null;
    try {
      worker = workerFactory();
    } catch {
      return fallback(payload);
    }

    if (!worker) {
      return fallback(payload);
    }

    const activeWorker = worker;
    const jobId = this.createJobId(type);

    return new Promise<TResult>((resolve, reject) => {
      let settled = false;

      const cleanup = () => {
        activeWorker.removeEventListener('message', onMessage);
        activeWorker.removeEventListener('error', onError);
        options?.signal?.removeEventListener('abort', onAbort);
        activeWorker.terminate();
      };

      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new DOMException('Operation canceled by user.', 'AbortError'));
      };

      const onMessage = (event: MessageEvent<WorkerMessageEvent<TResult>>) => {
        const msg = event.data;
        if (!msg || msg.jobId !== jobId) return;

        if (msg.kind === 'progress') {
          options?.onProgress?.(msg.progress, msg.message);
          return;
        }

        if (settled) return;
        settled = true;
        cleanup();

        if (msg.kind === 'success') {
          resolve(msg.result);
        } else {
          reject(new Error(msg.error || 'Worker task failed'));
        }
      };

      const onError = (err: ErrorEvent) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error(err.message || 'Worker execution error'));
      };

      if (options?.signal?.aborted) {
        onAbort();
        return;
      }

      options?.signal?.addEventListener('abort', onAbort);
      activeWorker.addEventListener('message', onMessage);
      activeWorker.addEventListener('error', onError);

      const req: WorkerRequest<TPayload> = { jobId, type, payload };
      if (options?.transfer && options.transfer.length > 0) {
        activeWorker.postMessage(req, options.transfer);
      } else {
        activeWorker.postMessage(req);
      }
    });
  }
}
