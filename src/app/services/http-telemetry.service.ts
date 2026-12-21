import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class HttpTelemetryService {
  private readonly correlationId = signal<string | null>(null);
  readonly correlationIdValue = this.correlationId.asReadonly();

  setCorrelationId(id: string | null): void {
    this.correlationId.set(id);
  }
}
