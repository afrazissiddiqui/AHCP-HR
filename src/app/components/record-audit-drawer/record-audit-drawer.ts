import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output, inject, signal } from '@angular/core';
import { finalize } from 'rxjs';
import { SystemLogsService } from '../../services/system-logs.service';
import { formatApiErrorMessage } from '../../utils/api-error.util';

@Component({
  selector: 'app-record-audit-drawer',
  standalone: true,
  imports: [CommonModule],
  template: `
    @if (open) {
      <div class="audit-drawer-backdrop" (click)="closed.emit()">
        <aside class="audit-drawer" role="dialog" aria-modal="true" aria-label="Record history" (click)="$event.stopPropagation()">
          <header><div><p>Record history</p><h2>{{ model }} · {{ recordId }}</h2></div><button type="button" aria-label="Close" (click)="closed.emit()">×</button></header>
          @if (loading()) { <p class="drawer-state">Loading record history…</p> }
          @if (error()) { <p class="drawer-error">{{ error() }}</p> }
          <section class="timeline">
            @for (item of timeline(); track $index) {
              <article>
                <strong>{{ value(item['event'] ?? item['action'] ?? item['type'] ?? 'Record activity') }}</strong>
                <time>{{ value(item['created_at'] ?? item['occurred_at']) }}</time>
                <p>By {{ value(item['user_name'] ?? item['user'] ?? item['updated_by'] ?? item['created_by']) }}</p>
                @if (item['changed_fields'] || item['old_values'] || item['new_values']) {
                  <details><summary>Field changes</summary><pre>Old: {{ item['old_values'] | json }}&#10;New: {{ item['new_values'] | json }}</pre></details>
                }
                @if (item['remarks'] || item['approval_remarks']) { <p>Remarks: {{ value(item['remarks'] ?? item['approval_remarks']) }}</p> }
              </article>
            }
            @if (!loading() && !timeline().length && !error()) { <p class="drawer-state">No history was returned for this record.</p> }
          </section>
        </aside>
      </div>
    }
  `,
  styles: [`
    .audit-drawer-backdrop{position:fixed;inset:0;z-index:1100;display:flex;justify-content:flex-end;background:#10182880}
    .audit-drawer{width:min(620px,95vw);height:100%;overflow:auto;background:#fff;padding:22px;box-shadow:-8px 0 30px #0002;color:#182230}
    header{display:flex;justify-content:space-between;border-bottom:1px solid #e4eaf0;padding-bottom:16px}header p{margin:0 0 6px;color:#667085}header h2{margin:0;font-size:18px}header button{border:0;background:none;font-size:26px;cursor:pointer}
    .timeline{display:grid;gap:12px;padding-top:18px}.timeline article{border-left:3px solid #1769aa;background:#f8fafc;padding:12px 14px}.timeline time{display:block;margin-top:5px;color:#667085;font-size:12px}.timeline p{margin:8px 0}.timeline pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px}.drawer-state{text-align:center;padding:24px;color:#667085}.drawer-error{color:#b42318}
  `],
})
export class RecordAuditDrawerComponent {
  private readonly logsService = inject(SystemLogsService);
  private modelValue = '';
  private recordIdValue: string | number = '';
  private lastRequestedKey = '';
  @Input() set model(value: string) {
    this.modelValue = value;
    this.loadWhenReady();
  }
  get model(): string {
    return this.modelValue;
  }
  @Input() set recordId(value: string | number) {
    this.recordIdValue = value;
    this.loadWhenReady();
  }
  get recordId(): string | number {
    return this.recordIdValue;
  }
  @Input() set open(value: boolean) {
    this.isOpen.set(value);
    if (!value) {
      this.lastRequestedKey = '';
    } else {
      this.loadWhenReady();
    }
  }
  get open(): boolean {
    return this.isOpen();
  }
  @Output() readonly closed = new EventEmitter<void>();
  protected readonly isOpen = signal(false);
  protected readonly loading = signal(false);
  protected readonly error = signal('');
  protected readonly timeline = signal<Record<string, unknown>[]>([]);

  private loadWhenReady(): void {
    if (!this.isOpen() || !this.modelValue || this.recordIdValue === '') {
      return;
    }
    const requestKey = `${this.modelValue}:${this.recordIdValue}`;
    if (requestKey === this.lastRequestedKey) {
      return;
    }
    this.lastRequestedKey = requestKey;
    this.loadHistory();
  }

  private loadHistory(): void {
    this.loading.set(true);
    this.error.set('');
    this.logsService.getRecordHistory(this.modelValue, this.recordIdValue).pipe(finalize(() => this.loading.set(false))).subscribe({
      next: (result) => {
        const unifiedTimeline = result['unified_timeline'];
        const items = Array.isArray(unifiedTimeline)
          ? unifiedTimeline
          : Object.values(result).filter(Array.isArray).flat() as unknown[];
        this.timeline.set(items
          .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item))
          .sort((left, right) => String(right['created_at'] ?? '').localeCompare(String(left['created_at'] ?? ''))));
      },
      error: (error: unknown) => this.error.set(formatApiErrorMessage(error, 'Could not load this record history.')),
    });
  }

  protected value(value: unknown): string {
    if (value === null || value === undefined || value === '') {
      return '—';
    }
    return typeof value === 'object' ? JSON.stringify(value) : String(value);
  }
}
