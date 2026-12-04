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

  it('posts the executive activity payload to the add endpoint', () => {
    const payload = {
      employee_code: 'Emp-00000020',
      employee_name: 'Abdul Hafeez Babar',
      department: 'Administrative',
      branch: '3',
      date_ranges: [
        { date_from: '2026-12-01', date_to: '2026-12-02', number_of_days: 2 },
        { date_from: '2026-12-05', date_to: '2026-12-05', number_of_days: 1 },
      ],
      work_done: 'Year-end executive audit and reporting.',
    };

    service.addCplForExecutive(payload).subscribe();

    const request = httpMock.expectOne(apiUrl('cpl-for-executive-add'));
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(payload);
    request.flush({ status: true, message: 'CPL for Executive added successfully.' });
  });

  it('surfaces an unsuccessful add response as an error', () => {
    let responseError: unknown;

    service.addCplForExecutive({
      employee_code: 'Emp-00000020',
      employee_name: 'Abdul Hafeez Babar',
      department: 'Administrative',
      branch: '3',
      date_ranges: [{ date_from: '2026-12-01', date_to: '2026-12-02', number_of_days: 2 }],
      work_done: 'Year-end executive audit and reporting.',
    }).subscribe({
      error: (error: unknown) => {
        responseError = error;
      },
    });

    httpMock.expectOne(apiUrl('cpl-for-executive-add')).flush({
      status: false,
      message: 'Could not save record.',
    });

    expect(responseError).toEqual(jasmine.any(Error));
    if (responseError instanceof Error) {
      expect(responseError.message).toBe('Could not save record.');
    }
  });

  it('posts updates to the record-specific endpoint', () => {
    const payload = {
      employee_code: 'Emp-00000020',
      employee_name: 'Abdul Hafeez Babar',
      department: 'Administrative',
      branch: '3',
      date_ranges: [
        { date_from: '2026-12-01', date_to: '2026-12-05', number_of_days: 5 },
      ],
      work_done: 'Updated executive audit deliverables (5 days).',
    };

    service.updateCplForExecutive('1', payload).subscribe();

    const request = httpMock.expectOne(apiUrl('cpl-for-executive-update/1'));
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(payload);
    request.flush({ status: true, message: 'CPL for Executive updated successfully.' });
  });

  it('deletes a record through its ID-specific endpoint', () => {
    service.deleteCplForExecutive('1').subscribe();

    const request = httpMock.expectOne(apiUrl('cpl-for-executive-delete/1'));
    expect(request.request.method).toBe('DELETE');
    request.flush({ status: true, message: 'CPL for Executive deleted successfully.' });
  });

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
