import { Injectable, computed, effect, signal } from '@angular/core';

export type ThemePreference = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'openedit.theme';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly systemPrefersDark = signal<boolean>(this.readSystemDark());
  readonly preference = signal<ThemePreference>(this.readStoredPreference());

  readonly resolvedTheme = computed<'light' | 'dark'>(() => {
    const pref = this.preference();
    if (pref === 'system') {
      return this.systemPrefersDark() ? 'dark' : 'light';
    }
    return pref;
  });

  constructor() {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const handler = (event: MediaQueryListEvent) => {
        this.systemPrefersDark.set(event.matches);
        this.applyThemeToDocument();
      };
      mq.addEventListener('change', handler);
    }

    this.applyThemeToDocument();

    effect(() => {
      this.resolvedTheme();
      this.applyThemeToDocument();
    });
  }

  setPreference(pref: ThemePreference): void {
    this.preference.set(pref);
    this.applyThemeToDocument();
    try {
      localStorage.setItem(STORAGE_KEY, pref);
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }

  cycleTheme(): void {
    const current = this.preference();
    if (current === 'system') {
      this.setPreference(this.resolvedTheme() === 'dark' ? 'light' : 'dark');
    } else if (current === 'dark') {
      this.setPreference('light');
    } else {
      this.setPreference('dark');
    }
  }

  private applyThemeToDocument(): void {
    const theme = this.resolvedTheme();
    if (typeof document !== 'undefined') {
      document.documentElement.dataset['theme'] = theme;
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) {
        metaTheme.setAttribute('content', theme === 'dark' ? '#0f172a' : '#1d4ed8');
      }
    }
  }

  private readSystemDark(): boolean {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  private readStoredPreference(): ThemePreference {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored === 'light' || stored === 'dark' || stored === 'system') {
        return stored;
      }
    } catch {
      // Ignore
    }
    return 'system';
  }
}
