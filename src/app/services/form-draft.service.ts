import { Injectable } from '@angular/core';
import { AlertService } from './alert.service';
import { AuthService } from './auth.service';

interface StoredFormDraft {
  version: number;
  savedAt: number;
  data: unknown;
}

interface PendingDraft {
  version: number;
  snapshot: () => unknown;
  timeoutId: ReturnType<typeof setTimeout>;
}

const DRAFT_STORAGE_PREFIX = 'ahcp-form-draft:';
const DRAFT_VERSION = 1;
const DRAFT_EXPIRY_MS = 24 * 60 * 60 * 1000;
const DRAFT_SAVE_DELAY_MS = 300;

@Injectable({ providedIn: 'root' })
export class FormDraftService {
  private readonly pendingDrafts = new Map<string, PendingDraft>();
  private storageWarningShown = false;

  constructor(
    private readonly authService: AuthService,
    private readonly alertService: AlertService,
  ) {
    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', this.flushPendingDrafts);
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }
  }

  scheduleSave(formKey: string, snapshot: () => unknown, version = DRAFT_VERSION): void {
    const storageKey = this.getStorageKey(formKey);
    const pending = this.pendingDrafts.get(storageKey);
    if (pending) {
      clearTimeout(pending.timeoutId);
    }

    const timeoutId = setTimeout(() => this.flushPendingDraft(storageKey), DRAFT_SAVE_DELAY_MS);
    this.pendingDrafts.set(storageKey, { version, snapshot, timeoutId });
  }

  flushDraft(formKey: string): void {
    this.flushPendingDraft(this.getStorageKey(formKey));
  }

  private flushPendingDraft(storageKey: string): void {
    const pending = this.pendingDrafts.get(storageKey);
    if (!pending) {
      return;
    }

    clearTimeout(pending.timeoutId);
    this.pendingDrafts.delete(storageKey);

    try {
      const envelope: StoredFormDraft = {
        version: pending.version,
        savedAt: Date.now(),
        data: pending.snapshot(),
      };
      sessionStorage.setItem(storageKey, JSON.stringify(envelope));
    } catch {
      this.showStorageWarning();
    }
  }

  loadDraft<T>(formKey: string, isValid: (value: unknown) => value is T, version = DRAFT_VERSION): T | null {
    try {
      const storageKey = this.getStorageKey(formKey);
      const rawDraft = sessionStorage.getItem(storageKey);
      if (!rawDraft) {
        return null;
      }

      const parsed: unknown = JSON.parse(rawDraft);
      if (!this.isStoredDraft(parsed) || parsed.version !== version || Date.now() - parsed.savedAt > DRAFT_EXPIRY_MS) {
        sessionStorage.removeItem(storageKey);
        return null;
      }

      if (!isValid(parsed.data)) {
        sessionStorage.removeItem(storageKey);
        this.alertService.toast('An invalid saved form draft was removed.', 'warning');
        return null;
      }

      return parsed.data;
    } catch {
      this.showStorageWarning();
      return null;
    }
  }

  clearDraft(formKey: string): void {
    const storageKey = this.getStorageKey(formKey);
    const pending = this.pendingDrafts.get(storageKey);
    if (pending) {
      clearTimeout(pending.timeoutId);
      this.pendingDrafts.delete(storageKey);
    }

    try {
      sessionStorage.removeItem(storageKey);
    } catch {
      this.showStorageWarning();
    }
  }

  private getStorageKey(formKey: string): string {
    const identity =
      this.authService.getSessionUserId()?.trim() ||
      this.authService.getSessionUser()?.email?.trim().toLowerCase() ||
      'default';
    return `${DRAFT_STORAGE_PREFIX}${encodeURIComponent(identity)}:${formKey}`;
  }

  private isStoredDraft(value: unknown): value is StoredFormDraft {
    if (!value || typeof value !== 'object') {
      return false;
    }

    const draft = value as Record<string, unknown>;
    return (
      typeof draft['version'] === 'number' &&
      typeof draft['savedAt'] === 'number' &&
      'data' in draft
    );
  }

  private readonly flushPendingDrafts = (): void => {
    for (const storageKey of this.pendingDrafts.keys()) {
      this.flushPendingDraft(storageKey);
    }
  };

  private readonly onVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') {
      this.flushPendingDrafts();
    }
  };

  private showStorageWarning(): void {
    if (this.storageWarningShown) {
      return;
    }

    this.storageWarningShown = true;
    this.alertService.toast('This browser could not save a form draft for this tab.', 'warning');
  }
}
