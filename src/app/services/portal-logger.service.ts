import { Injectable, inject } from '@angular/core';
import { ClientLogLevel, ClientLogService } from './client-log.service';

@Injectable({ providedIn: 'root' })
export class PortalLoggerService {
  private readonly clientLogs = inject(ClientLogService);

  debug(message: string, metadata?: Record<string, unknown>): void {
    this.write('debug', message, metadata);
  }

  info(message: string, metadata?: Record<string, unknown>): void {
    this.write('info', message, metadata);
  }

  warn(message: string, metadata?: Record<string, unknown>): void {
    this.write('warning', message, metadata);
  }

  error(message: string, error?: unknown, metadata?: Record<string, unknown>): void {
    this.write('error', message, {
      ...metadata,
      ...(error === undefined ? {} : { error: this.toMessage(error) }),
    });
  }

  private write(level: ClientLogLevel, message: string, metadata?: Record<string, unknown>): void {
    this.clientLogs.record(level, 'application', message, metadata);
  }

  private toMessage(value: unknown): string {
    if (value instanceof Error) {
      return value.stack ?? value.message;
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
