import { Injectable, signal } from '@angular/core';

export interface ShortcutDefinition {
  id: string;
  keys: string;
  description: string;
  category: 'General' | 'Editing' | 'PDF' | 'Word (DOCX)' | 'PowerPoint (PPTX)';
  /** When true, fires even while focused inside an input/textarea/contenteditable. */
  allowInInput?: boolean;
  handler: (event: KeyboardEvent) => void;
}

@Injectable({ providedIn: 'root' })
export class KeyboardShortcutService {
  readonly isMac =
    typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || '');

  private readonly registry = signal<ShortcutDefinition[]>([]);
  readonly shortcuts = this.registry.asReadonly();

  private listenerBound = false;

  constructor() {
    this.bindGlobalListener();
  }

  register(def: ShortcutDefinition): () => void {
    this.registry.update((list) => [...list.filter((s) => s.id !== def.id), def]);
    return () => this.unregister(def.id);
  }

  unregister(id: string): void {
    this.registry.update((list) => list.filter((s) => s.id !== id));
  }

  formatKeys(keys: string): string {
    return keys.replace(/Mod/gi, this.isMac ? 'Cmd' : 'Ctrl');
  }

  private bindGlobalListener(): void {
    if (this.listenerBound || typeof window === 'undefined') return;
    this.listenerBound = true;
    window.addEventListener('keydown', (event) => this.handleKeyDown(event));
  }

  private handleKeyDown(event: KeyboardEvent): void {
    const active = document.activeElement as HTMLElement | null;
    const isEditable =
      Boolean(active) &&
      (active!.tagName === 'INPUT' ||
        active!.tagName === 'TEXTAREA' ||
        active!.tagName === 'SELECT' ||
        active!.isContentEditable);

    const list = this.registry();
    // Iterate reverse so route-specific shortcuts registered later take precedence
    for (let i = list.length - 1; i >= 0; i--) {
      const def = list[i];
      if (!def.allowInInput && isEditable) {
        continue;
      }
      if (this.matches(event, def.keys)) {
        event.preventDefault();
        def.handler(event);
        return;
      }
    }
  }

  private matches(event: KeyboardEvent, combo: string): boolean {
    const parts = combo
      .toLowerCase()
      .split('+')
      .map((p) => p.trim());
    const key = parts[parts.length - 1];
    const needMod = parts.includes('mod');
    const needShift = parts.includes('shift');
    const needAlt = parts.includes('alt');

    const hasMod = this.isMac ? event.metaKey : event.ctrlKey;
    if (needMod !== hasMod) return false;
    if (needShift !== event.shiftKey) return false;
    if (needAlt !== event.altKey) return false;

    const eventKey = event.key.toLowerCase();
    if (key === 'space') return eventKey === ' ' || event.code === 'Space';
    if (key === 'plus' || key === '=') return eventKey === '+' || eventKey === '=';
    if (key === 'minus' || key === '-') return eventKey === '-' || eventKey === '_';
    return eventKey === key;
  }
}
