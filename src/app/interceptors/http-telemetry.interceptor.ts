import { HttpErrorResponse, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, tap, throwError } from 'rxjs';
import { isAhcpApiRequest, isBiometricsApiRequest } from '../config/api.config';
import { AuthService } from '../services/auth.service';
import { ClientLogService } from '../services/client-log.service';
import { HttpTelemetryService } from '../services/http-telemetry.service';

const CORRELATION_ID_PATTERN = /^[A-Za-z0-9._:-]{6,100}$/;

function requestPath(url: string): string {
  try {
    return new URL(url, globalThis.location?.origin).pathname;
  } catch {
    return url.split('?')[0] ?? url;
  }
}

export function isValidCorrelationId(value: string | null): value is string {
  return value !== null && CORRELATION_ID_PATTERN.test(value);
}

export function generateCorrelationId(): string {
  let uuid: string | null = null;

  if (typeof globalThis.crypto?.randomUUID === 'function') {
    try {
      uuid = globalThis.crypto.randomUUID();
    } catch {
      uuid = null;
    }
  }

  if (!uuid && typeof globalThis.crypto?.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    try {
      globalThis.crypto.getRandomValues(bytes);
      uuid = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    } catch {
      uuid = null;
    }
  }

  if (!uuid) {
    let fallbackSequence = 0;
    const timestamp = Date.now().toString(36);
    fallbackSequence = (fallbackSequence + 1) % 0x100000;
    const randomPart = Math.random().toString(36).slice(2);
    uuid = `${timestamp}${fallbackSequence.toString(36)}${randomPart}`.replace(/[^a-z0-9]/gi, '');
  }

  const compactUuid = uuid.replace(/-/g, '').toLowerCase();
  return `cli_${compactUuid}`;
}

export const httpTelemetryInterceptor: HttpInterceptorFn = (req, next) => {
  if (isBiometricsApiRequest(req.url) || !isAhcpApiRequest(req.url)) {
    return next(req);
  }

  const existingCorrelationId = req.headers.get('X-Correlation-Id');
  const correlationId = isValidCorrelationId(existingCorrelationId)
    ? existingCorrelationId
    : generateCorrelationId();

  const telemetry = inject(HttpTelemetryService);
  const clientLogs = inject(ClientLogService);
  const authService = inject(AuthService);
  const startedAt = Date.now();
  const correlationRequest = req.clone({
    setHeaders: {
      'X-Correlation-Id': correlationId,
    },
  });

  return next(correlationRequest).pipe(
    tap((value) => {
      if (value instanceof HttpResponse) {
        const durationMs = Date.now() - startedAt;
        const responseCorrelationId = value.headers.get('X-Correlation-Id');
        if (isValidCorrelationId(responseCorrelationId)) {
          telemetry.setCorrelationId(responseCorrelationId);
        }
        if (durationMs > 3000 && !req.url.includes('/client-logs')) {
          clientLogs.record('warning', 'http', 'Slow API response', {
            method: req.method,
            url: requestPath(req.url),
            duration_ms: durationMs,
            correlation_id: isValidCorrelationId(responseCorrelationId) ? responseCorrelationId : correlationId,
          }, value.status);
        }
      }
    }),
    catchError((error: unknown) => {
      if (error instanceof HttpErrorResponse && !req.url.includes('/client-logs')) {
        const durationMs = Date.now() - startedAt;
        const responseCorrelationId = error.headers.get('X-Correlation-Id');
        if (isValidCorrelationId(responseCorrelationId)) {
          telemetry.setCorrelationId(responseCorrelationId);
        }
        clientLogs.record('error', 'http', 'API request failed', {
          method: req.method,
          url: requestPath(req.url),
          duration_ms: durationMs,
          correlation_id: isValidCorrelationId(responseCorrelationId) ? responseCorrelationId : correlationId,
          message: error.message,
        }, error.status);
        if (durationMs > 3000) {
          clientLogs.record('warning', 'http', 'Slow API request failed', {
            method: req.method,
            url: requestPath(req.url),
            duration_ms: durationMs,
            correlation_id: isValidCorrelationId(responseCorrelationId) ? responseCorrelationId : correlationId,
          }, error.status);
        }
        if (error.status === 401 && authService.isLoggedIn() && !req.url.includes('/logout')) {
          authService.expireSession();
        }
      }
      return throwError(() => error);
    }),
  );
};
