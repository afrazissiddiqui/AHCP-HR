import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { apiUrl } from '../config/api.config';
import {
  PayrollProcessingRecord,
  PayrollProcessingListRecord,
  PayrollProcessingSubmitPayload,
  PayrollProcessingService,
} from './payroll-processing.service';

describe('PayrollProcessingService', () => {
  let service: PayrollProcessingService;
  let httpMock: HttpTestingController;

  const payload: PayrollProcessingSubmitPayload = {
    header: {
      month: 12,
      year: 2026,
      remarks: 'December Payroll',
      currency: 'PKR',
      status: 'Draft',
      processedBy: 1,
      processedDate: '2026-12-01',
    },
    details: [],
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        PayrollProcessingService,
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(PayrollProcessingService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('updates a payroll draft at the id-specific endpoint', () => {
    service.updatePayrollProcessing(12, payload).subscribe();

    const request = httpMock.expectOne(`${apiUrl('payroll-processing-update')}/12`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(payload);
    request.flush({ status: true });
  });

  it('loads update fields from the detail endpoint using the listing id', () => {
    let listRecordId = 0;
    service.fetchPayrollProcessingList().subscribe((records) => {
      listRecordId = records[0].Id;
    });

    httpMock.expectOne(apiUrl('payroll-processing-list')).flush({
      data: [{
        id: 18,
        document_name: 'Payroll_Processing',
        header: { month: 12, year: 2026, remarks: 'December Payroll', status: 'Draft' },
      }],
    });

    let detail: PayrollProcessingRecord | undefined;
    service.fetchPayrollProcessingDetail(listRecordId).subscribe((record) => {
      detail = record;
    });

    const request = httpMock.expectOne(apiUrl('payroll-processing-detail/18'));
    expect(request.request.method).toBe('GET');
    request.flush({
      data: [{
        id: 18,
        document_name: 'Payroll_Processing',
        header: { month: 12, year: 2026, remarks: 'December Payroll', status: 'Draft' },
        details: [{
          employeeId: 'employee-1',
          employeeCode: 'EMP-001',
          mobileAllowance: 2500,
          approved: true,
        }],
      }],
    });

    expect(detail?.Id).toBe(18);
    expect(detail?.Header).toEqual(jasmine.objectContaining({
      month: 12,
      year: 2026,
      remarks: 'December Payroll',
    }));
    expect(detail?.Details[0]).toEqual(jasmine.objectContaining({
      employeeId: 'employee-1',
      mobileAllowance: 2500,
      approved: true,
    }));
  });

  it('posts an existing payroll draft to SAP without a payload', () => {
    service.postPayrollToSap(12).subscribe();

    const request = httpMock.expectOne(`${apiUrl('payroll-processing')}/12/post-to-sap`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({});
    request.flush({ status: true });
  });

  it('deletes a payroll process by id and reports unsuccessful API responses', () => {
    let completed = false;
    service.deletePayrollProcessing(12).subscribe(() => {
      completed = true;
    });

    const request = httpMock.expectOne(apiUrl('payroll-processing-delete/12'));
    expect(request.request.method).toBe('DELETE');
    request.flush({ status: true, message: 'Payroll process deleted successfully.' });
    expect(completed).toBe(true);

    let errorMessage = '';
    service.deletePayrollProcessing(13).subscribe({
      error: (error: Error) => {
        errorMessage = error.message;
      },
    });
    httpMock.expectOne(apiUrl('payroll-processing-delete/13')).flush({
      status: false,
      message: 'Payroll process cannot be deleted.',
    });
    expect(errorMessage).toBe('Payroll process cannot be deleted.');
  });

  it('maps posted timestamps and SAP document entries from the list response', () => {
    let records: PayrollProcessingListRecord[] | undefined;
    service.fetchPayrollProcessingList().subscribe((result) => {
      records = result;
    });

    const request = httpMock.expectOne(apiUrl('payroll-processing-list'));
    request.flush({
      data: [
        {
          id: 12,
          month: 12,
          year: 2026,
          status: 'Posted',
          posted_at: '2026-12-18 10:30:00',
          sap_doc_entries: [{ branch: '1', card_code: 'V001', doc_entry: 345 }],
        },
      ],
    });

    expect(records?.[0].PostedAt).toBe('2026-12-18 10:30:00');
    expect(records?.[0].SapDocEntries).toEqual([
      { branch: '1', cardCode: 'V001', docEntry: '345' },
    ]);
  });

  it('updates cached list status after successful SAP posting', () => {
    service.fetchPayrollProcessingList().subscribe();
    httpMock.expectOne(apiUrl('payroll-processing-list')).flush({
      data: [{ id: 12, month: 12, year: 2026, status: 'Draft' }],
    });

    service.markPayrollProcessingPosted(12, '2026-12-18 10:30:00', [
      { branch: '1', cardCode: 'V001', docEntry: '345' },
    ]);

    expect(service.records()[0]).toEqual(jasmine.objectContaining({
      Status: 'Posted',
      PostedAt: '2026-12-18 10:30:00',
      SapDocEntries: [{ branch: '1', cardCode: 'V001', docEntry: '345' }],
    }));
  });
});
