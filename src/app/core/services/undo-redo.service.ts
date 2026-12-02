import { Injectable, computed, signal } from '@angular/core';
import { SECURITY_LIMITS } from '../configuration/app-config';

export interface UndoableCommand {
  id: string;
  label: string;
  timestamp: number;
  coalesceKey?: string;
  execute(): void;
  undo(): void;
  redo?(): void;
  mergeWith?(next: UndoableCommand): boolean;
}

export class DocumentHistoryStack {
  private readonly undoStack = signal<UndoableCommand[]>([]);
  private readonly redoStack = signal<UndoableCommand[]>([]);
  readonly isTruncated = signal<boolean>(false);

  readonly canUndo = computed(() => this.undoStack().length > 0);
  readonly canRedo = computed(() => this.redoStack().length > 0);
  readonly undoCount = computed(() => this.undoStack().length);
  readonly redoCount = computed(() => this.redoStack().length);
  readonly undoLabel = computed(() => {
    const stack = this.undoStack();
    return stack.length > 0 ? stack[stack.length - 1].label : '';
  });
  readonly redoLabel = computed(() => {
    const stack = this.redoStack();
    return stack.length > 0 ? stack[stack.length - 1].label : '';
  });

  constructor(
    readonly maxDepth: number = SECURITY_LIMITS.maxUndoHistory,
    readonly coalesceWindowMs: number = 600,
  ) {}

  execute(command: UndoableCommand): void {
    command.execute();
    this.recordExecuted(command);
  }

  recordExecuted(command: UndoableCommand): void {
    const current = this.undoStack();
    if (current.length > 0) {
      const top = current[current.length - 1];
      if (
        command.coalesceKey &&
        top.coalesceKey === command.coalesceKey &&
        command.timestamp - top.timestamp <= this.coalesceWindowMs &&
        top.mergeWith &&
        top.mergeWith(command)
      ) {
        this.undoStack.set([...current.slice(0, -1), top]);
        this.redoStack.set([]);
        return;
      }
    }

    const next = [...current, command];
    if (next.length > this.maxDepth) {
      next.splice(0, next.length - this.maxDepth);
      this.isTruncated.set(true);
    }
    this.undoStack.set(next);
    this.redoStack.set([]);
  }

  undo(): UndoableCommand | null {
    const current = this.undoStack();
    if (current.length === 0) return null;
    const command = current[current.length - 1];
    this.undoStack.set(current.slice(0, -1));
    command.undo();
    this.redoStack.set([...this.redoStack(), command]);
    return command;
  }

  redo(): UndoableCommand | null {
    const current = this.redoStack();
    if (current.length === 0) return null;
    const command = current[current.length - 1];
    this.redoStack.set(current.slice(0, -1));
    if (command.redo) {
      command.redo();
    } else {
      command.execute();
    }
    this.undoStack.set([...this.undoStack(), command]);
    return command;
  }

  clear(): void {
    this.undoStack.set([]);
    this.redoStack.set([]);
    this.isTruncated.set(false);
  }
}

@Injectable({ providedIn: 'root' })
export class UndoRedoService {
  private readonly stacks = new Map<string, DocumentHistoryStack>();

  getStack(documentId: string, maxDepth = SECURITY_LIMITS.maxUndoHistory): DocumentHistoryStack {
    let stack = this.stacks.get(documentId);
    if (!stack) {
      stack = new DocumentHistoryStack(maxDepth);
      this.stacks.set(documentId, stack);
    }
    return stack;
  }

  disposeStack(documentId: string): void {
    const stack = this.stacks.get(documentId);
    if (stack) {
      stack.clear();
      this.stacks.delete(documentId);
    }
  }
}
