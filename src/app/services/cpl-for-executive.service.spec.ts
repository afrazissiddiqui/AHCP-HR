import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { apiUrl } from '../config/api.config';
import { CplForExecutiveRecord, CplForExecutiveService } from './cpl-for-executive.service';

describe('CplForExecutiveService', () => {
  let service: CplForExecutiveService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        CplForExecutiveService,
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(CplForExecutiveService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('maps CPL for Executives records from the API data array', () => {
    let records: CplForExecutiveRecord[] | undefined;

    service.fetchCplForExecutiveList().subscribe((result) => {
      records = result;
    });

    const request = httpMock.expectOne(apiUrl('cpl-for-executive-list'));
    expect(request.request.method).toBe('GET');
    request.flush({
      status: true,
      message: 'CPL for Executives records retrieved successfully',
      total: 1,
      data: [
        {
          id: 12,
          employee_code: 'EMP-001',
          employee_name: 'Alex Executive',
          work_done: 'Reviewed operations',
        },
      ],
    });

    expect(records).toEqual([
      {
        id: '12',
        values: {
          id: 12,
          employee_code: 'EMP-001',
          employee_name: 'Alex Executive',
          work_done: 'Reviewed operations',
        },
      },
    ]);
  });

  it('returns an empty list for the current empty API response', () => {
    let records: CplForExecutiveRecord[] | undefined;

    service.fetchCplForExecutiveList().subscribe((result) => {
      records = result;
    });

    httpMock.expectOne(apiUrl('cpl-for-executive-list')).flush({
      status: true,
      message: 'CPL for Executives records retrieved successfully',
      total: 0,
      data: [],
    });

    expect(records).toEqual([]);
  });
});
