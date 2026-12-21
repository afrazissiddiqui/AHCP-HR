import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { apiUrl } from '../config/api.config';
import { ClientLogService } from './client-log.service';

export type SystemLogCategory =
  | 'audit'
  | 'auth-security'
  | 'integrations'
  | 'sync-jobs'
  | 'http-requests'
  | 'errors'
  | 'file-exports'
  | 'client-logs';

export interface SystemLogQuery {
  [key: string]: string | number | boolean | null | undefined;
}

export interface SystemLogPage {
  rows: Record<string, unknown>[];
  currentPage: number;
  lastPage: number;
  total: number;
}

const LOGS_BASE_URL = apiUrl('logs');
const CATEGORY_ENDPOINTS: Record<SystemLogCategory, string> = {
  audit: 'audit',
  'auth-security': 'auth-security',
  integrations: 'integrations',
  'sync-jobs': 'sync-jobs',
  'http-requests': 'http-requests',
  errors: 'errors',
  'file-exports': 'file-exports',
  'client-logs': 'client-logs',
};

@Injectable({ providedIn: 'root' })
export class SystemLogsService {
  private readonly http = inject(HttpClient);
  private readonly clientLogs = inject(ClientLogService);

  getSummary(): Observable<Record<string, unknown>> {
    return this.http.get<unknown>(`${LOGS_BASE_URL}/summary`).pipe(
      map((response) => this.asRecord(this.unwrapData(response))),
    );
  }

  getLogs(category: SystemLogCategory, query: SystemLogQuery): Observable<SystemLogPage> {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== null && value !== undefined && String(value).trim() !== '') {
        params = params.set(key, String(value));
      }
    }

    return this.http
      .get<unknown>(`${LOGS_BASE_URL}/${CATEGORY_ENDPOINTS[category]}`, { params })
      .pipe(map((response) => this.toPage(response)));
  }

  exportCsv(category: SystemLogCategory, query: SystemLogQuery): Observable<Blob> {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== null && value !== undefined && String(value).trim() !== '') {
        params = params.set(key, String(value));
      }
    }
    return this.http.get(`${LOGS_BASE_URL}/export/${category}`, {
      params,
      responseType: 'blob',
    });
  }

  getCorrelationTrace(correlationId: string): Observable<Record<string, unknown>> {
    return this.http
      .get<unknown>(`${LOGS_BASE_URL}/correlation/${encodeURIComponent(correlationId)}`)
      .pipe(map((response) => this.asRecord(this.unwrapData(response))));
  }

  getRecordHistory(model: string, id: string | number): Observable<Record<string, unknown>> {
    return this.http
      .get<unknown>(`${LOGS_BASE_URL}/audit/record/${encodeURIComponent(model)}/${encodeURIComponent(String(id))}`)
      .pipe(map((response) => this.asRecord(this.unwrapData(response))));
  }

  resolveError(id: string | number, resolutionNotes: string): Observable<unknown> {
    return this.http.post(`${LOGS_BASE_URL}/errors/${encodeURIComponent(String(id))}/resolve`, {
      resolution_notes: resolutionNotes,
    });
  }

  trackExportPrint(payload: {
    action: 'EXPORT_XLSX' | 'EXPORT_CSV' | 'EXPORT_PDF' | 'PRINT' | 'DOWNLOAD' | 'VIEW';
    module: string;
    entity_type?: string;
    entity_id?: string | number;
    file_name?: string;
    file_path?: string;
    mime_type?: string;
    file_size?: number;
    metadata?: Record<string, unknown>;
  }): void {
    this.http.post(apiUrl('activity-logs/export-print'), payload).subscribe({
      error: (error: unknown) => this.clientLogs.record('error', 'activity-tracking', 'Could not record export or print activity', {
        action: payload.action,
        module: payload.module,
        error: error instanceof Error ? error.message : String(error),
      }),
    });
  }

  private toPage(response: unknown): SystemLogPage {
    const root = this.asRecord(response);
    const data = this.asRecord(root['data']);
    const rows = Array.isArray(root['data'])
      ? root['data']
      : this.firstArray(data, ['data', 'items', 'results', 'records'])
        ?? this.firstArray(root, ['items', 'results', 'records', 'logs'])
        ?? [];
    const pagination = Array.isArray(root['data']) ? root : data;
    return {
      rows: rows.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item)),
      currentPage: this.numberValue(pagination['current_page'] ?? pagination['currentPage'], 1),
      lastPage: this.numberValue(pagination['last_page'] ?? pagination['lastPage'], 1),
      total: this.numberValue(pagination['total'], rows.length),
    };
  }

  private firstArray(record: Record<string, unknown>, keys: string[]): unknown[] | null {
    for (const key of keys) {
      if (Array.isArray(record[key])) {
        return record[key] as unknown[];
      }
    }
    return null;
  }

  private unwrapData(response: unknown): unknown {
    const record = this.asRecord(response);
    return record['data'] ?? response;
  }

  private asRecord(value: unknown): Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  }

  private numberValue(value: unknown, fallback: number): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  }
}
