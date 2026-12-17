import { HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { isAhcpApiRequest, isBiometricsApiRequest } from '../config/api.config';

const CORRELATION_ID_PATTERN = /^[A-Za-z0-9._:-]{6,100}$/;

@Injectable({
  providedIn: 'root',
})
export class HttpTelemetryService {
  private readonly correlationId = signal<string | null>(null);
  readonly correlationIdValue = this.correlationId.asReadonly();

  setCorrelationId(id: string | null): void {
    this.correlationId.set(id);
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
  const correlationRequest = req.clone({
    setHeaders: {
      'X-Correlation-Id': correlationId,
    },
  });

  return next(correlationRequest).pipe(
    (source) => new (class {
      subscribe(observer: Parameters<typeof source.subscribe>[0]) {
        return source.subscribe({
          ...observer,
          next(value) {
            if (value instanceof HttpResponse) {
              const responseCorrelationId = value.headers.get('X-Correlation-Id');
              if (isValidCorrelationId(responseCorrelationId)) {
                telemetry.setCorrelationId(responseCorrelationId);
              }
            }
            observer.next?.(value);
          },
        });
      }
    })(),
  );
};
