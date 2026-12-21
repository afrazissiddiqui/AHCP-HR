import { ErrorHandler, Injectable, inject } from '@angular/core';
import { PortalLoggerService } from './portal-logger.service';

@Injectable()
export class GlobalErrorHandlerService implements ErrorHandler {
  private readonly logger = inject(PortalLoggerService);

  handleError(error: unknown): void {
    this.logger.error('Unhandled Angular error', error, { category: 'angular' });
  }
}
