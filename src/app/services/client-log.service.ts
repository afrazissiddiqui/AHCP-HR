import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Router, NavigationEnd } from '@angular/router';
import { filter } from 'rxjs';
import { apiUrl } from '../config/api.config';
import { HttpTelemetryService } from './http-telemetry.service';

export type ClientLogLevel = 'debug' | 'info' | 'warning' | 'error' | 'critical';

export interface ClientLogItem {
  level: ClientLogLevel;
  category: string;
  message: string;
  url?: string;
  http_status?: number;
  correlation_id?: string;
  metadata?: Record<string, unknown>;
  occurred_at: string;
}

const CLIENT_LOGS_URL = apiUrl('client-logs');
const MAX_BATCH_SIZE = 50;

@Injectable({ providedIn: 'root' })
export class ClientLogService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly telemetry = inject(HttpTelemetryService);
  private queue: ClientLogItem[] = [];
  private flushInProgress = false;

  constructor() {
    this.router.events.pipe(filter((event) => event instanceof NavigationEnd)).subscribe((event) => {
      const navigation = event as NavigationEnd;
      this.record('info', 'navigation', 'User navigated', {
        url: navigation.urlAfterRedirects,
      });
    });

    if (typeof window !== 'undefined') {
      window.addEventListener('error', (event) => {
        this.record('error', 'browser', event.message || 'Browser error', {
          filename: event.filename,
          line: event.lineno,
          column: event.colno,
        });
      });
      window.addEventListener('unhandledrejection', (event) => {
        this.record('error', 'browser', 'Unhandled promise rejection', {
          reason: this.toMessage(event.reason),
        });
      });
      window.setInterval(() => this.flush(), 5000);
    }
  }

  record(
    level: ClientLogLevel,
    category: string,
    message: string,
    metadata?: Record<string, unknown>,
    httpStatus?: number,
  ): void {
    this.queue.push({
      level,
      category,
      message,
      url: typeof window === 'undefined' ? undefined : window.location.pathname,
      http_status: httpStatus,
      correlation_id: this.telemetry.correlationIdValue() ?? undefined,
      metadata,
      occurred_at: new Date().toISOString(),
    });
    if (this.queue.length >= MAX_BATCH_SIZE) {
      this.flush();
    }
  }

  flush(): void {
    if (this.flushInProgress || !this.queue.length) {
      return;
    }

    const batch = this.queue.splice(0, MAX_BATCH_SIZE);
    this.flushInProgress = true;
    this.http.post<{ status: boolean; accepted_count: number }>(CLIENT_LOGS_URL, { logs: batch }).subscribe({
      next: () => {
        this.flushInProgress = false;
        if (this.queue.length >= MAX_BATCH_SIZE) {
          this.flush();
        }
      },
      error: () => {
        this.queue = [...batch, ...this.queue];
        this.flushInProgress = false;
      },
    });
  }

  private toMessage(value: unknown): string {
    if (value instanceof Error) {
      return value.message;
    }
    if (typeof value === 'string') {
      return value;
    }
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
}
