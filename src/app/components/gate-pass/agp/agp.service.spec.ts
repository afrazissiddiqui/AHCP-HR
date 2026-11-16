import '@angular/compiler';
import { TestBed } from '@angular/core/testing';
import { BrowserDynamicTestingModule, platformBrowserDynamicTesting } from '@angular/platform-browser-dynamic/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { apiUrl } from '../../../config/api.config';
import { AgpAddPayload, AgpRecord, AgpService } from './agp.service';

describe('AgpService', () => {
  let service: AgpService;
  let httpMock: HttpTestingController;

  beforeAll(() => {
    TestBed.initTestEnvironment(BrowserDynamicTestingModule, platformBrowserDynamicTesting());
  });

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [AgpService, provideHttpClient(), provideHttpClientTesting()],
    });

    service = TestBed.inject(AgpService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('omits the immutable base document number and maps server-paginated AGP records', () => {
    const payload: AgpAddPayload = {
      type: 'Purchase Order',
      baseDocNo: 'PO-1001',
      documentDate: '2026-10-13',
      referenceNo: 'AGP-1001',
      businessPartnerCode: 'BP-01',
      businessPartnerName: 'Test Partner',
      vehicleNo: '',
      location: '',
      reasonForMovement: '',
      requestingEmployee: '',
      requestingDepartment: '',
      requestedBy: '',
      issuedTo: '',
      articleOutDate: '',
      articleReturnedDate: null,
      issueResolved: 'No',
      transporterName: '',
      transporterCnic: '',
      transporterPhone: '',
      biltyNo: '',
      freightAmount: 0,
      attachmentFileName: '',
      headOfSupplyChainApproval: false,
      remarks: '',
      lines: [],
      totalQtySent: 0,
      totalQtyReceived: 0,
    };

    service.addArticleGatePass(payload).subscribe();

    const addRequest = httpMock.expectOne(apiUrl('article-gate-pass-add'));
    expect(addRequest.request.method).toBe('POST');
    expect(addRequest.request.body.articleReturnedDate).toBeNull();
    addRequest.flush({ success: true });

    service.updateArticleGatePass(12, payload).subscribe();

    const req = httpMock.expectOne(`${apiUrl('article-gate-pass-update')}/12`);
    expect(req.request.method).toBe('POST');
    const body = JSON.parse(req.request.body as string) as Record<string, unknown>;
    expect(body).not.toHaveProperty('baseDocNo');
    expect(body['articleReturnedDate']).toBeNull();
    expect(body['referenceNo']).toBe(payload.referenceNo);
    req.flush({ success: true });

    let records: AgpRecord[] = [];
    service.fetchArticleGatePasses(2, 50).subscribe((result) => {
      records = result;
    });

    const pageRequest = httpMock.expectOne((request) =>
      request.url === apiUrl('article-gate-pass-list') &&
      request.params.get('page') === '2' &&
      request.params.get('per_page') === '50',
    );
    pageRequest.flush({
      current_page: 2,
      last_page: 3,
      per_page: 15,
      from: 16,
      to: 16,
      total: 31,
      data: [{ id: 42, reference_no: 'AGP-0042', business_partner_name: 'Test Partner' }],
    });

    expect(records).toHaveLength(1);
    expect(records[0]?.Id).toBe(42);
    expect(service.pagination()).toEqual({
      currentPage: 2,
      lastPage: 3,
      perPage: 15,
      from: 16,
      to: 16,
      total: 31,
    });
  });

  it('maps purchase request tax codes and required dates from the detail response', () => {
    let taxCode = '';
    let requiredDate = '';

    service.fetchArticleGatePassDetail(42).subscribe((record) => {
      taxCode = record.lines[0]?.taxCode ?? '';
      requiredDate = record.lines[0]?.requiredDate ?? '';
    });

    const request = httpMock.expectOne(`${apiUrl('article-gate-pass-detail')}/42`);
    request.flush({
      id: 42,
      type: 'Purchase Request',
      lines: [{
        itemCode: 'ITEM-01',
        itemName: 'Requested item',
        taxCode: 'PT05',
        requiredDate: '2026-08-10',
      }],
    });

    expect(taxCode).toBe('PT05');
    expect(requiredDate).toBe('2026-08-10');
  });

  it('maps wrapped AGP detail headers and item lines from the detail endpoint', () => {
    let record: AgpRecord | undefined;

    service.fetchArticleGatePassDetail(42).subscribe((result) => {
      record = result;
    });

    const request = httpMock.expectOne(`${apiUrl('article-gate-pass-detail')}/42`);
    request.flush({
      success: true,
      Data: {
        Header: {
          ID: 42,
          AGPNo: 'AGP-0042',
          DocDate: '2026-08-10',
          DocType: 'Purchase Request',
          CardCode: 'BP-01',
          CardName: 'Test Partner',
          RequestingDepartment: 'Operations',
        },
        Items: [{
          ItemCode: 'ITEM-01',
          ItemName: 'Requested item',
          QtySent: 3,
        }],
      },
    });

    expect(record?.referenceNo).toBe('AGP-0042');
    expect(record?.submittedDate).toBe('2026-08-10');
    expect(record?.type).toBe('Purchase Request');
    expect(record?.businessPartnerCode).toBe('BP-01');
    expect(record?.businessPartnerName).toBe('Test Partner');
    expect(record?.requestingDepartment).toBe('Operations');
    expect(record?.lines).toHaveLength(1);
    expect(record?.lines[0]?.itemCode).toBe('ITEM-01');
    expect(record?.lines[0]?.qtySent).toBe(3);
  });
});
