import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import {
  CreatePurchaseRequestPayload,
  PurchaseRequestService,
  normalizePurchaseRequestDocumentType,
} from './purchase-request.service';
import { apiUrl } from '../config/api.config';

describe('PurchaseRequestService', () => {
  let service: PurchaseRequestService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [PurchaseRequestService, provideHttpClient(), provideHttpClientTesting()],
    });

    service = TestBed.inject(PurchaseRequestService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('normalizes the SAP document type for both item and service requests', () => {
    expect(normalizePurchaseRequestDocumentType('Service')).toBe('service');
    expect(normalizePurchaseRequestDocumentType(' ITEM ')).toBe('item');
    expect(normalizePurchaseRequestDocumentType('s')).toBe('service');
    expect(normalizePurchaseRequestDocumentType('i')).toBe('item');
  });

  it('posts the item purchase request payload with header and item required dates', () => {
    const payload: CreatePurchaseRequestPayload = {
      employee_code: 'Emp-00000100',
      docDate: '2026-11-01',
      DocType: 'item',
      requiredDate: '2026-11-10',
      branch: 1,
      remarks: 'feild test',
      items: [
        {
          itemCode: 'Con-00000433',
          infoPrice: 300,
          quantity: 200,
          discount: 40,
          Vendor: 'LV-000291',
          department: 'PD-P-002',
          remarks: 'feild test',
          requiredDate: '2026-11-20',
          taxCode: 'PT04',
          warehouse: 'PSH-WH08',
        },
      ],
    };

    service.create(payload).subscribe();

    const req = httpMock.expectOne(apiUrl('createPurchaseRequest'));
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(payload);
    req.flush({ success: true, message: 'Saved' });
  });
});
