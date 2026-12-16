import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Observable, map, retry, throwError, timer } from 'rxjs';
import { apiUrl } from '../config/api.config';

export interface OvertimeListRecord {
  id: string;
  values: Record<string, unknown>;
}

export interface OvertimeEmployeePostPayload {
  employee_code: string;
  employee_name: string;
  overtime_date: string;
  shift_id: string;
  total_overtime_amount: number;
  total_down_time_hours: number;
  total_down_time_amount: number;
  working_hours: number;
  hours_beyond_shift: number;
  fixed_ot_hours: number;
  cumulative_ot_hours: number;
  cpl_hours_to_cash: number;
  cpl_days_off: number;
  shift_hours: number;
  overtime_hours: number;
  overtime_rate: number;
  exceptional_ot: number;
  flag: 1;
}

export interface OvertimeDailyDetailSavePayload {
  employee_code: string;
  attendance_date: string;
  cpl_check: boolean;
  approved_hours: number;
  approved_ordinary_hours: number | null;
  approved_special_hours: number | null;
  total_ordinary_hours: number;
  total_special_hours: number;
  total_overtime_hours: number;
  total_special_overtime: number | null;
  approved_downtime_hours: number;
  special_rate: number | null;
}

export interface OvertimeDailyDetailQuery {
  month: string;
  employee_code?: string;
  attendance_date?: string;
  from_date?: string;
  to_date?: string;
}

const OVERTIME_RECORD_LIST_URL = apiUrl('overtime-record-list');
const OVERTIME_RECORD_DETAIL_URL = apiUrl('overtime-record-detail');
const OVERTIME_EMPLOYEE_POST_URL = apiUrl('overtime-record-add');
const OVERTIME_DAILY_DETAIL_SAVE_URL = apiUrl('overtime-daily-detail-save');
const OVERTIME_DAILY_DETAIL_LIST_URL = apiUrl('overtime-daily-detail-list');
const OVERTIME_POST_RATE_LIMIT_RETRIES = 5;
const OVERTIME_POST_RETRY_BASE_DELAY_MS = 1000;
const OVERTIME_POST_RETRY_MAX_DELAY_MS = 30000;

function isRateLimitedOvertimeError(error: unknown): boolean {
  if (error instanceof HttpErrorResponse && error.status === 429) {
    return true;
  }

  const message = error instanceof Error ? error.message : String(error ?? '');
  return /too many attempts|too many requests/i.test(message);
}

function overtimePostRetryDelay(error: unknown, retryCount: number): Observable<unknown> {
  if (!isRateLimitedOvertimeError(error)) {
    return throwError(() => error);
  }

  const backoffLimit = Math.min(
    OVERTIME_POST_RETRY_BASE_DELAY_MS * 2 ** (retryCount - 1),
    OVERTIME_POST_RETRY_MAX_DELAY_MS,
  );
  const jitteredBackoff = Math.floor(Math.random() * backoffLimit);
  const retryAfter = error instanceof HttpErrorResponse
    ? error.headers.get('Retry-After')
    : null;
  const retryAfterSeconds = retryAfter ? Number(retryAfter) : Number.NaN;
  const retryAfterDate = retryAfter ? Date.parse(retryAfter) : Number.NaN;
  const serverDelay = Number.isFinite(retryAfterSeconds)
    ? Math.max(0, retryAfterSeconds * 1000)
    : Number.isFinite(retryAfterDate)
      ? Math.max(0, retryAfterDate - Date.now())
      : 0;

  return timer(Math.max(serverDelay, jitteredBackoff));
}

@Injectable({
  providedIn: 'root',
})
export class OvertimeListService {
  private readonly http = inject(HttpClient);

  fetchOvertimeList(): Observable<OvertimeListRecord[]> {
    return this.http.get<unknown>(OVERTIME_RECORD_LIST_URL).pipe(
      retry({
        count: 2,
        delay: (error: unknown, retryCount: number) =>
          error instanceof HttpErrorResponse && (error.status === 0 || error.status >= 500)
            ? timer(retryCount * 500)
            : throwError(() => error),
      }),
      map((response) => this.mapResponse(response)),
    );
  }

  fetchOvertimeRecordDetail(id: string | number): Observable<OvertimeListRecord> {
    const identifier = encodeURIComponent(String(id));
    return this.http.get<unknown>(`${OVERTIME_RECORD_DETAIL_URL}/${identifier}`).pipe(
      map((response) => {
        this.throwIfApiRequestFailed(response, 'Overtime record details could not be loaded.');
        const values = this.extractRecord(response);
        if (!values) {
          throw new Error('Overtime record details were not returned by the API.');
        }
        return { id: String(id), values };
      }),
    );
  }

  fetchOvertimeDailyDetailList(
    query: OvertimeDailyDetailQuery,
  ): Observable<Record<string, unknown>[]> {
    let params = new HttpParams().set('month', query.month);
    for (const key of ['employee_code', 'attendance_date', 'from_date', 'to_date'] as const) {
      const value = query[key];
      if (value !== undefined) {
        params = params.set(key, value);
      }
    }
    return this.http.get<unknown>(OVERTIME_DAILY_DETAIL_LIST_URL, { params }).pipe(
      map((response) => {
        this.throwIfApiRequestFailed(response, 'Daily overtime details could not be loaded.');
        return this.extractDailyDetailRows(response);
      }),
    );
  }

  saveOvertimeDailyDetail(payload: OvertimeDailyDetailSavePayload): Observable<unknown> {
    return this.http.post<unknown>(OVERTIME_DAILY_DETAIL_SAVE_URL, payload).pipe(
      map((response) => {
        this.throwIfApiRequestFailed(response, 'Daily overtime details could not be saved.');
        return response;
      }),
    );
  }

  postOvertimeEmployee(payload: OvertimeEmployeePostPayload[]): Observable<unknown> {
    return this.http.post<unknown>(OVERTIME_EMPLOYEE_POST_URL, payload).pipe(
      map((response) => {
        if (response && typeof response === 'object' && !Array.isArray(response)) {
          const result = response as Record<string, unknown>;
          if (result['status'] === false || result['success'] === false) {
            const message = result['message'] ?? result['error'];
            throw new Error(typeof message === 'string' && message.trim()
              ? message
              : 'Overtime record could not be posted.');
          }
        }
        return response;
      }),
      retry({
        count: OVERTIME_POST_RATE_LIMIT_RETRIES,
        delay: overtimePostRetryDelay,
      }),
    );
  }

  private mapResponse(response: unknown): OvertimeListRecord[] {
    const rows = this.extractRows(response);
    return rows.map((values, index) => ({
      id: this.recordId(values, index),
      values,
    }));
  }

  private extractRows(response: unknown): Record<string, unknown>[] {
    if (Array.isArray(response)) {
      return response.filter((item): item is Record<string, unknown> => this.isRecord(item));
    }
    if (!this.isRecord(response)) {
      return [];
    }

    for (const key of ['data', 'results', 'records', 'list', 'overtimeRecords', 'overtime_record_list']) {
      const value = response[key];
      if (Array.isArray(value)) {
        return value.filter((item): item is Record<string, unknown> => this.isRecord(item));
      }
      if (this.isRecord(value)) {
        const nestedRows = this.extractRows(value);
        if (nestedRows.length || Object.keys(value).length === 0) {
          return nestedRows;
        }
      }
    }

    return [];
  }

  private extractDailyDetailRows(response: unknown): Record<string, unknown>[] {
    if (Array.isArray(response)) {
      return response.filter((item): item is Record<string, unknown> => this.isRecord(item));
    }
    if (!this.isRecord(response)) {
      return [];
    }

    for (const key of ['data', 'results', 'records', 'list', 'details', 'dailyDetails']) {
      const value = response[key];
      if (Array.isArray(value)) {
        return value.filter((item): item is Record<string, unknown> => this.isRecord(item));
      }
      if (this.isRecord(value)) {
        const rows = this.extractDailyDetailRows(value);
        if (rows.length) {
          return rows;
        }
      }
    }

    return Object.keys(response).some((key) =>
      [
        'attendancedate',
        'employeecode',
        'approvedhours',
        'approveddowntimehours',
        'specialrate',
        'cplcheck',
      ].includes(key.toLocaleLowerCase().replace(/[^a-z]/g, '')),
    )
      ? [response]
      : [];
  }

  private extractRecord(response: unknown): Record<string, unknown> | null {
    if (!this.isRecord(response)) {
      return null;
    }
    for (const key of ['data', 'result', 'record', 'overtimeRecord']) {
      const value = response[key];
      if (Array.isArray(value)) {
        const firstRecord = value.find((item) => this.isRecord(item));
        if (this.isRecord(firstRecord)) {
          return firstRecord;
        }
      } else if (this.isRecord(value)) {
        const nestedRecord = this.extractRecord(value);
        if (nestedRecord) {
          return nestedRecord;
        }
      }
    }
    return response;
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  private throwIfApiRequestFailed(response: unknown, fallbackMessage: string): void {
    if (!this.isRecord(response) || (response['status'] !== false && response['success'] !== false)) {
      return;
    }

    const message = response['message'] ?? response['error'];
    throw new Error(typeof message === 'string' && message.trim() ? message : fallbackMessage);
  }

  private recordId(record: Record<string, unknown>, index: number): string {
    const id = record['id'] ?? record['Id'] ?? record['ID'] ?? record['overtime_id'] ?? record['overtimeId'];
    return id === undefined || id === null || id === '' ? `overtime-${index}` : String(id);
  }
}
