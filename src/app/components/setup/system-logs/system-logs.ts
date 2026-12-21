import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { finalize } from 'rxjs';
import { PermissionService } from '../../../services/permission.service';
import {
  SystemLogCategory,
  SystemLogPage,
  SystemLogQuery,
  SystemLogsService,
} from '../../../services/system-logs.service';
import { formatApiErrorMessage } from '../../../utils/api-error.util';
import { RecordAuditDrawerComponent } from '../../record-audit-drawer/record-audit-drawer';

interface LogTab {
  id: SystemLogCategory;
  label: string;
  section: 'audit' | 'security' | 'integrations' | 'system';
  permission: string;
}

interface OverviewCard {
  section: string;
  label: string;
  value: string;
}

const LOG_TABS: LogTab[] = [
  { id: 'audit', label: 'Audit Trail', section: 'audit', permission: 'system_logs_audit' },
  { id: 'auth-security', label: 'Auth & Security', section: 'security', permission: 'system_logs_security' },
  { id: 'integrations', label: 'SAP & External Integrations', section: 'integrations', permission: 'system_logs_integrations' },
  { id: 'sync-jobs', label: 'Attendance & Scheduled Jobs', section: 'integrations', permission: 'system_logs_integrations' },
  { id: 'errors', label: 'Backend Errors', section: 'system', permission: 'system_logs_system' },
  { id: 'http-requests', label: 'HTTP Access Logs', section: 'system', permission: 'system_logs_system' },
  { id: 'client-logs', label: 'Client / Browser Logs', section: 'system', permission: 'system_logs_system' },
  { id: 'file-exports', label: 'Files, Exports & Prints', section: 'audit', permission: 'system_logs_audit' },
];

const DEFAULT_PAGE: SystemLogPage = { rows: [], currentPage: 1, lastPage: 1, total: 0 };

@Component({
  selector: 'app-system-logs',
  standalone: true,
  imports: [CommonModule, FormsModule, RecordAuditDrawerComponent],
  templateUrl: './system-logs.html',
  styleUrl: './system-logs.css',
})
export class SystemLogsComponent implements OnInit {
  private readonly logsService = inject(SystemLogsService);
  private readonly permissionService = inject(PermissionService);

  readonly summary = signal<Record<string, unknown>>({});
  readonly overviewCards = computed(() => {
    const source = this.summary();
    const kpis = this.asRecord(source['kpis']);
    const cards: OverviewCard[] = [];
    for (const section of ['security', 'audit', 'integrations', 'system']) {
      if (!this.permissionService.can(`system_logs_${section}`, 'list')) {
        continue;
      }
      const sectionKpis = this.asRecord(kpis[section] ?? source[section]);
      if (Object.keys(sectionKpis).length) {
        for (const [label, value] of Object.entries(sectionKpis)) {
          cards.push({ section, label: this.displayKey(label), value: this.cellValue(value) });
        }
      } else if (typeof (kpis[section] ?? source[section]) === 'string' || typeof (kpis[section] ?? source[section]) === 'number') {
        cards.push({ section, label: this.displayKey(section), value: this.cellValue(kpis[section] ?? source[section]) });
      }
    }
    for (const [label, value] of Object.entries(kpis)) {
      if (['audit', 'security', 'integrations', 'system'].includes(label)) {
        continue;
      }
      const section = this.sectionForKpi(label);
      if (section && this.permissionService.can(`system_logs_${section}`, 'list')) {
        cards.push({ section, label: this.displayKey(label), value: this.cellValue(value) });
      }
    }
    return cards;
  });
  readonly tabs = computed(() => LOG_TABS.filter((tab) => this.permissionService.can(tab.permission, 'list')));
  readonly selectedTab = signal<SystemLogCategory | null>(null);
  readonly page = signal<SystemLogPage>(DEFAULT_PAGE);
  readonly loading = signal(false);
  readonly summaryLoading = signal(false);
  readonly errorMessage = signal('');
  readonly search = signal('');
  readonly fromDate = signal('');
  readonly toDate = signal('');
  readonly status = signal('');
  readonly categoryFilter = signal('');
  readonly userId = signal('');
  readonly resolvedFilter = signal('');
  readonly correlationId = signal('');
  readonly trace = signal<Record<string, unknown> | null>(null);
  readonly traceLoading = signal(false);
  readonly traceError = signal('');
  readonly traceRows = computed(() => this.extractTraceRows(this.trace()));
  readonly statusOptions = computed(() => {
    switch (this.selectedTab()) {
      case 'http-requests': return ['400', '401', '403', '404', '500', 'slow'];
      case 'errors':
      case 'client-logs': return ['debug', 'info', 'warning', 'error', 'critical'];
      case 'file-exports': return ['UPLOAD', 'VIEW', 'DELETE', 'EXPORT_CSV', 'EXPORT_XLSX', 'EXPORT_PDF', 'PRINT', 'DOWNLOAD'];
      default: return ['success', 'failed', 'denied', 'error', 'warning', 'resolved'];
    }
  });
  readonly statusLabel = computed(() => {
    switch (this.selectedTab()) {
      case 'audit': return 'Event';
      case 'http-requests': return 'HTTP status';
      case 'errors':
      case 'client-logs': return 'Level';
      case 'file-exports': return 'Action';
      default: return 'Status';
    }
  });
  readonly historyOpen = signal(false);
  readonly historyModel = signal('');
  readonly historyRecordId = signal<string | number>('');
  readonly columns = computed(() => {
    const rows = this.page().rows;
    const preferred = ['created_at', 'occurred_at', 'event', 'level', 'status', 'user_name', 'module', 'message', 'correlation_id'];
    const keys = new Set(rows.flatMap((row) => Object.keys(row)));
    return [...preferred.filter((key) => keys.has(key)), ...[...keys].filter((key) => !preferred.includes(key))];
  });

  ngOnInit(): void {
    this.summaryLoading.set(true);
    this.logsService.getSummary().pipe(finalize(() => this.summaryLoading.set(false))).subscribe({
      next: (summary) => this.summary.set(summary),
      error: (error: unknown) => this.errorMessage.set(formatApiErrorMessage(error, 'Could not load the system log overview.')),
    });
    const initialTab = this.tabs()[0];
    if (initialTab) {
      this.openTab(initialTab.id);
    }
  }

  openTab(category: SystemLogCategory): void {
    this.selectedTab.set(category);
    this.loadPage(1);
  }

  applyFilters(): void {
    this.loadPage(1);
  }

  changePage(pageNumber: number): void {
    const target = Math.max(1, Math.min(this.page().lastPage, pageNumber));
    this.loadPage(target);
  }

  loadPage(pageNumber: number): void {
    const category = this.selectedTab();
    if (!category || !this.permissionService.can(this.permissionFor(category), 'list')) {
      return;
    }

    this.loading.set(true);
    this.errorMessage.set('');
    this.logsService
      .getLogs(category, {
        search: this.search(),
        from_date: this.fromDate(),
        to_date: this.toDate(),
        ...this.categoryQuery(category),
        ...(category === 'errors' && this.resolvedFilter() ? { is_resolved: this.resolvedFilter() } : {}),
        ...(category === 'sync-jobs' || !this.userId() ? {} : { user_id: this.userId() }),
        correlation_id: this.correlationId(),
        page: pageNumber,
        per_page: 25,
      })
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (result) => this.page.set(result),
        error: (error: unknown) => {
          this.page.set(DEFAULT_PAGE);
          this.errorMessage.set(formatApiErrorMessage(error, 'Could not load this log category.'));
        },
      });
  }

  exportCsv(): void {
    const category = this.selectedTab();
    if (!category || !this.permissionService.can(this.permissionFor(category), 'export')) {
      return;
    }
    this.errorMessage.set('');
    this.logsService.exportCsv(category, {
      search: this.search(),
      from_date: this.fromDate(),
      to_date: this.toDate(),
      ...this.categoryQuery(category),
      ...(category === 'errors' && this.resolvedFilter() ? { is_resolved: this.resolvedFilter() } : {}),
      ...(category === 'sync-jobs' || !this.userId() ? {} : { user_id: this.userId() }),
      correlation_id: this.correlationId(),
    }).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `${category}-${new Date().toISOString().slice(0, 10)}.csv`;
        anchor.click();
        URL.revokeObjectURL(url);
      },
      error: (error: unknown) => this.errorMessage.set(formatApiErrorMessage(error, 'Could not export this log category.')),
    });
  }

  openTrace(id: string): void {
    if (!this.canViewTrace()) {
      return;
    }
    this.correlationId.set(id);
    this.traceLoading.set(true);
    this.traceError.set('');
    this.trace.set(null);
    this.logsService.getCorrelationTrace(id).pipe(finalize(() => this.traceLoading.set(false))).subscribe({
      next: (trace) => this.trace.set(trace),
      error: (error: unknown) => this.traceError.set(formatApiErrorMessage(error, 'Could not load this request trace.')),
    });
  }

  closeTrace(): void {
    this.trace.set(null);
  }

  openRecordHistory(row: Record<string, unknown>): void {
    if (!this.permissionService.can('system_logs_audit', 'view')) {
      return;
    }
    const rawModel = String(row['auditable_type'] ?? row['model'] ?? '');
    const model = rawModel.split('\\').pop()?.split('.').pop() ?? '';
    const id = row['auditable_id'] ?? row['record_id'] ?? row['id'];
    if (!model || id === null || id === undefined || id === '') {
      return;
    }
    this.historyModel.set(model);
    this.historyRecordId.set(String(id));
    this.historyOpen.set(true);
  }

  closeRecordHistory(): void {
    this.historyOpen.set(false);
  }

  resolveError(row: Record<string, unknown>): void {
    if (!this.permissionService.can('system_logs_system', 'resolve')) {
      return;
    }
    const id = row['id'];
    if (id === null || id === undefined) {
      return;
    }
    const resolutionNotes = typeof window !== 'undefined' ? window.prompt('Resolution notes (optional)') : '';
    if (resolutionNotes === null) {
      return;
    }
    this.logsService.resolveError(String(id), resolutionNotes).subscribe({
      next: () => this.loadPage(this.page().currentPage),
      error: (error: unknown) => this.errorMessage.set(formatApiErrorMessage(error, 'Could not resolve this error.')),
    });
  }

  canExport(): boolean {
    const category = this.selectedTab();
    return !!category && this.permissionService.can(this.permissionFor(category), 'export');
  }

  canViewTrace(): boolean {
    const category = this.selectedTab();
    return !!category && this.permissionService.can(this.permissionFor(category), 'view');
  }

  hasPermission(moduleSlug: string, action: string): boolean {
    return this.permissionService.can(moduleSlug, action);
  }

  cellValue(value: unknown): string {
    if (value === null || value === undefined || value === '') {
      return '—';
    }
    if (typeof value === 'object') {
      return JSON.stringify(value);
    }
    return String(value);
  }

  displayKey(key: string): string {
    return key.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
  }

  traceSource(row: Record<string, unknown>): string {
    return this.displayKey(String(row['_trace_source'] ?? 'Activity'));
  }

  rowCorrelationId(row: Record<string, unknown>, key: string): string | null {
    return key.toLowerCase().includes('correlation') && row[key]
      ? String(row[key])
      : null;
  }

  isResolved(row: Record<string, unknown>): boolean {
    const value = row['is_resolved'];
    return value === true || value === 1 || value === '1' || String(value).toLowerCase() === 'true';
  }

  private permissionFor(category: SystemLogCategory): string {
    return LOG_TABS.find((tab) => tab.id === category)?.permission ?? '';
  }

  private categoryQuery(category: SystemLogCategory): SystemLogQuery {
    const status = this.status();
    const filter = this.categoryFilter();
    switch (category) {
      case 'audit':
        return { ...(status ? { event: status } : {}), ...(filter ? { module: filter } : {}) };
      case 'auth-security':
        return { ...(status ? { status } : {}), ...(filter ? { event_type: filter } : {}) };
      case 'integrations':
        return { ...(status ? { status } : {}), ...(filter ? { system: filter } : {}) };
      case 'sync-jobs':
        return { ...(status ? { status } : {}), ...(filter ? { job_name: filter } : {}) };
      case 'http-requests':
        return {
          ...(status && status !== 'slow' ? { status_code: status } : {}),
          ...(status === 'slow' ? { is_slow: true } : {}),
          ...(filter ? { method: filter } : {}),
        };
      case 'errors':
        return { ...(status ? { level: status } : {}), ...(filter ? { exception_class: filter } : {}) };
      case 'file-exports':
        return { ...(status ? { action: status } : {}), ...(filter ? { module: filter } : {}) };
      case 'client-logs':
        return { ...(status ? { level: status } : {}), ...(filter ? { category: filter } : {}) };
    }
  }

  private asRecord(value: unknown): Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  }

  private sectionForKpi(label: string): LogTab['section'] | null {
    const key = label.toLowerCase();
    if (/login|security|unauthor|denied/.test(key)) {
      return 'security';
    }
    if (/audit|change|export|print/.test(key)) {
      return 'audit';
    }
    if (/sap|integrat|attendance|sync|job/.test(key)) {
      return 'integrations';
    }
    if (/error|http|slow|browser|crash|exception/.test(key)) {
      return 'system';
    }
    return null;
  }

  private extractTraceRows(trace: Record<string, unknown> | null): Record<string, unknown>[] {
    if (!trace) {
      return [];
    }
    return Object.entries(trace)
      .filter(([, value]) => Array.isArray(value))
      .flatMap(([source, value]) =>
        (value as unknown[])
          .filter((row): row is Record<string, unknown> => !!row && typeof row === 'object' && !Array.isArray(row))
          .map((row) => ({ ...row, _trace_source: source })),
      );
  }
}
