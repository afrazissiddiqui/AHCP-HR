import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { apiUrl } from '../config/api.config';
import { ClientLogService } from './client-log.service';
import { SystemLogsService } from './system-logs.service';

describe('SystemLogsService', () => {
  let service: SystemLogsService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        SystemLogsService,
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ClientLogService, useValue: { record: vi.fn() } },
      ],
    });
    service = TestBed.inject(SystemLogsService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('loads one log category with filters and maps Laravel pagination', () => {
    let result: unknown;
    service.getLogs('audit', { search: 'leave', page: 2, per_page: 25 }).subscribe((page) => {
      result = page;
    });

    const request = httpMock.expectOne((req) => req.url === apiUrl('logs/audit'));
    expect(request.request.method).toBe('GET');
    expect(request.request.params.get('search')).toBe('leave');
    expect(request.request.params.get('page')).toBe('2');
    request.flush({
      data: {
        data: [{ id: 8, event: 'updated' }],
        current_page: 2,
        last_page: 4,
        total: 76,
      },
    });

    expect(result).toEqual({
      rows: [{ id: 8, event: 'updated' }],
      currentPage: 2,
      lastPage: 4,
      total: 76,
    });
  });

  it('uses the dedicated trace endpoint for a correlation ID', () => {
    let result: Record<string, unknown> | undefined;
    service.getCorrelationTrace('cli_test-123').subscribe((trace) => {
      result = trace;
    });

    const request = httpMock.expectOne(apiUrl('logs/correlation/cli_test-123'));
    expect(request.request.method).toBe('GET');
    request.flush({ data: { http_requests: [{ status_code: 500 }] } });

    expect(result).toEqual({ http_requests: [{ status_code: 500 }] });
  });

  it('records export and print metadata through the strict activity endpoint', () => {
    service.trackExportPrint({
      action: 'PRINT',
      module: 'IGP Gate Pass',
      entity_type: 'InwardGatePass',
      entity_id: 24,
      file_name: 'igp_24.pdf',
    });

    const request = httpMock.expectOne(apiUrl('activity-logs/export-print'));
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      action: 'PRINT',
      module: 'IGP Gate Pass',
      entity_type: 'InwardGatePass',
      entity_id: 24,
      file_name: 'igp_24.pdf',
    });
    request.flush({ status: true });
  });
});
