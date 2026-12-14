import '@angular/compiler';
import { TestBed } from '@angular/core/testing';
import { BrowserDynamicTestingModule, platformBrowserDynamicTesting } from '@angular/platform-browser-dynamic/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { beforeAll, describe, expect, it, beforeEach, afterEach } from 'vitest';
import { apiUrl } from '../../config/api.config';
import { OpenBaseDocumentsService } from './open-base-documents.service';

describe('OpenBaseDocumentsService', () => {
  let service: OpenBaseDocumentsService;
  let httpMock: HttpTestingController;

  beforeAll(() => {
    TestBed.initTestEnvironment(BrowserDynamicTestingModule, platformBrowserDynamicTesting());
  });

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [OpenBaseDocumentsService, provideHttpClient(), provideHttpClientTesting()],
    });

    service = TestBed.inject(OpenBaseDocumentsService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('fetches purchase requests from the purchase_requests API', () => {
    const response = [
      {
        docNum: 'PR-1001',
        cardName: 'Test Vendor',
        docDate: '2026-08-12',
        lines: [{
          itemCode: 'ITM-01',
          itemName: 'Item 1',
          quantity: 2,
          LineVendor: 'LV-000291',
          LineVendorName: 'AT2E China Co. Ltd.',
        }],
      },
    ];

    service.fetchPurchaseRequests().subscribe((documents) => {
      expect(documents.length).toBe(1);
      expect(documents[0].number).toBe('PR-1001');
      expect(documents[0].partner).toBe('Test Vendor');
      expect(documents[0].lines?.[0]?.vendor).toBe('AT2E China Co. Ltd.');
    });

    const req = httpMock.expectOne(apiUrl('purchase_requests'));
    expect(req.request.method).toBe('GET');
    req.flush(response);
  });

  it('maps OpenCreQty from a purchase order line for Add IGP remaining quantity', () => {
    service.fetchPurchaseOrders().subscribe((documents) => {
      expect(documents).toHaveLength(1);
      expect(documents[0].lines?.[0]?.remainingQuantity).toBe(90);
    });

    const req = httpMock.expectOne(apiUrl('get_po_records'));
    req.flush([
      {
        DocNum: 'PO-1001',
        DocumentLines: [
          {
            ItemCode: 'ITM-01',
            Dscription: 'Item 1',
            Quantity: 10,
            OpenCreQty: '90.000000',
          },
        ],
      },
    ]);
  });

  it('normalizes open delivery status so OGP can show the document', () => {
    service.fetchDeliveries().subscribe((documents) => {
      expect(documents).toHaveLength(1);
      expect(documents[0].number).toBe('1');
      expect(documents[0].partner).toBe('Test Customer');
      expect(documents[0].status).toBe('O');
    });

    const req = httpMock.expectOne(apiUrl('delivery'));
    req.flush({
      status: true,
      delivery: {
        count: 1,
        data: [
          {
            DocNum: '1',
            DocType: 'I',
            DocDate: '2026-07-01 00:00:00.0000000',
            DocStatus: 'O',
            CardCode: 'CC-000006',
            CardName: 'Test Customer',
          },
        ],
      },
    });
  });

  it('preserves SAP DocNum when it differs from the displayed number fields', () => {
    service.fetchDeliveries().subscribe((documents) => {
      expect(documents).toHaveLength(1);
      expect(documents[0].number).toBe('118');
      expect(documents[0].DocNum).toBe('166');
      expect(documents[0].docNum).toBe('166');
    });

    const req = httpMock.expectOne(apiUrl('delivery'));
    req.flush({
      delivery: {
        data: [
          {
            number: '118',
            NumAtCard: '118',
            Document: { DocNum: '166' },
          },
        ],
      },
    });
  });
});
