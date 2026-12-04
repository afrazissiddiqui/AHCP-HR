import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { apiUrl } from '../config/api.config';

export interface CplForExecutiveRecord {
  id: string;
  values: Record<string, unknown>;
}

export interface CplForExecutiveListResponse {
  status?: boolean;
  message?: string;
  total?: number;
  data?: unknown;
}

export interface CplForExecutiveDateRangePayload {
  date_from: string;
  date_to: string;
  number_of_days: number;
}

export interface CplForExecutiveAddPayload {
  employee_code: string;
  employee_name: string;
  department: string;
  branch: string;
  date_ranges: CplForExecutiveDateRangePayload[];
  work_done: string;
}

@Injectable({
  providedIn: 'root',
})
export class CplForExecutiveService {
  private readonly http = inject(HttpClient);

  addCplForExecutive(payload: CplForExecutiveAddPayload): Observable<unknown> {
    return this.postMutation(apiUrl('cpl-for-executive-add'), payload, 'submit');
  }

  updateCplForExecutive(
    id: string | number,
    payload: CplForExecutiveAddPayload,
  ): Observable<unknown> {
    const identifier = encodeURIComponent(String(id));
    return this.postMutation(
      apiUrl(`cpl-for-executive-update/${identifier}`),
      payload,
      'update',
    );
  }

  deleteCplForExecutive(id: string | number): Observable<unknown> {
    const identifier = encodeURIComponent(String(id));
    const url = apiUrl(`cpl-for-executive-delete/${identifier}`);
    return this.http.delete<unknown>(url).pipe(
      map((response) => this.ensureMutationSuccess(response, 'delete')),
    );
  }

  private postMutation(url: string, payload: CplForExecutiveAddPayload, action: string): Observable<unknown> {
    return this.http.post<unknown>(url, payload).pipe(
      map((response) => this.ensureMutationSuccess(response, action)),
    );
  }

  private ensureMutationSuccess(response: unknown, action: string): unknown {
    if (
      this.isRecord(response)
      && (response['status'] === false || response['success'] === false)
    ) {
      throw new Error(
        typeof response['message'] === 'string'
          ? response['message']
          : `Failed to ${action} CPL for Executives.`,
      );
    }

    return response;
  }

  fetchCplForExecutiveList(): Observable<CplForExecutiveRecord[]> {
    return this.http.get<CplForExecutiveListResponse | unknown>(
      apiUrl('cpl-for-executive-list'),
    ).pipe(
      map((response) => {
        if (this.isRecord(response) && response['status'] === false) {
          throw new Error(
            typeof response['message'] === 'string'
              ? response['message']
              : 'Failed to load CPL for Executives records.',
          );
        }

        return this.extractRecords(response);
      }),
    );
  }

  private extractRecords(response: unknown): CplForExecutiveRecord[] {
    if (Array.isArray(response)) {
      return this.mapRecords(response);
    }

    if (!this.isRecord(response)) {
      return [];
    }

    for (const key of ['data', 'items', 'results', 'records', 'list']) {
      const value = response[key];
      if (Array.isArray(value)) {
        return this.mapRecords(value);
      }
      if (this.isRecord(value)) {
        const nested = this.extractRecords(value);
        if (nested.length > 0) {
          return nested;
        }
      }
    }

    return [];
  }

  private mapRecords(items: unknown[]): CplForExecutiveRecord[] {
    return items
      .filter((item): item is Record<string, unknown> => this.isRecord(item))
      .map((values, index) => ({
        id: this.pickString(values, ['id', 'Id', 'ID', '_id', 'record_id', 'recordId'])
          || `cpl-executive-${index + 1}`,
        values,
      }));
  }

  private pickString(source: Record<string, unknown>, keys: string[]): string {
    const normalizedKeys = new Set(keys.map((key) => this.normalizeKey(key)));
    for (const [key, value] of Object.entries(source)) {
      if (
        normalizedKeys.has(this.normalizeKey(key))
        && value !== null
        && value !== undefined
        && String(value).trim()
      ) {
        return String(value).trim();
      }
    }
    return '';
  }

  private normalizeKey(value: string): string {
    return value.toLocaleLowerCase().replace(/[^a-z0-9]/g, '');
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }
}
