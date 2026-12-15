import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { ReceiptFromProductionService } from './receipt-from-production.service';

describe('ReceiptFromProductionService', () => {
  let service: ReceiptFromProductionService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
    });

    service = TestBed.inject(ReceiptFromProductionService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('maps top-level production order item fields into order items when no line array is present', () => {
    const response = {
      data: [
        {
          DocEntry: '17',
          DocNum: '1',
          ItemCode: 'FG-Own-P-00000001',
          ProdName: 'Own Flint - Preform 15 Gram',
          PlannedQty: '4364363.000000',
          CmpltQty: '117221.000000',
          RjctQty: '0.000000',
          PostDate: '2026-06-28 00:00:00.0000000',
        },
      ],
    };

    service.listProductionOrders().subscribe((orders) => {
      expect(orders.length).toBe(1);
      expect(orders[0].items).toBeDefined();
      const matchedItem = orders[0].items?.find(
        (item) =>
          item.itemCode === 'FG-Own-P-00000001' &&
          item.itemDescription === 'Own Flint - Preform 15 Gram' &&
          item.quantity === 4364363,
      );
      expect(matchedItem).toBeDefined();
    });

    const req = httpMock.expectOne((request) => request.url.includes('production_orders'));
    expect(req.request.method).toBe('GET');
    req.flush(response);
  });

  it('maps U_NoJC from production order rows into the parsed item', () => {
    const response = {
      data: [
        {
          DocEntry: '18',
          DocNum: '2',
          ItemCode: 'FG-Own-P-00000002',
          ItemName: 'Own Flint - Preform 20 Gram',
          U_NoJC: '12000',
        },
      ],
    };

    service.listProductionOrders().subscribe((orders) => {
      expect(orders[0].items?.[0].jumboCartons).toBe(12000);
    });

    const req = httpMock.expectOne((request) => request.url.includes('production_orders'));
    expect(req.request.method).toBe('GET');
    req.flush(response);
  });

  it('uses the parent order U_NoJC value when line items do not carry it', () => {
    const response = {
      data: [
        {
          DocEntry: '19',
          DocNum: '3',
          ItemCode: 'FG-Own-P-00000003',
          ItemName: 'Own Flint - Preform 30 Gram',
          U_NoJC: '9',
          items: [
            {
              ItemCode: 'FG-Own-P-00000003',
              ItemName: 'Own Flint - Preform 30 Gram',
              Quantity: '5',
            },
          ],
        },
      ],
    };

    service.listProductionOrders().subscribe((orders) => {
      expect(orders[0].items?.[0].jumboCartons).toBe(9);
    });

    const req = httpMock.expectOne((request) => request.url.includes('production_orders'));
    expect(req.request.method).toBe('GET');
    req.flush(response);
  });

  it('accepts a single SAP object wrapped in value and exposes DocNum/DocEntry', () => {
    const response = {
      value: {
        DocEntry: '880',
        DocNum: '497',
        CardCode: 'CC-000003',
        CardName: 'Northern Bottling Company (Pvt) Limited',
        ItemCode: 'FG-Own-P-00000017',
        ProdName: 'Own Flint - Preform 19.5 Gram',
        PlannedQty: '739968.000000',
        CmpltQty: '739968.000000',
        RjctQty: '0.000000',
        PostDate: '2026-10-02 00:00:00.0000000',
      },
    };

    service.listProductionOrders().subscribe((orders) => {
      expect(orders.length).toBe(1);
      expect(orders[0].docEntry).toBe('880');
      expect(orders[0].docNum).toBe('497');
      expect(orders[0].customerCode).toBe('CC-000003');
      expect(orders[0].itemCode).toBe('FG-Own-P-00000017');
      expect(orders[0].itemDescription).toBe('Own Flint - Preform 19.5 Gram');
    });

    const req = httpMock.expectOne((request) => request.url.includes('production_orders'));
    expect(req.request.method).toBe('GET');
    req.flush(response);
  });

  it('maps receipt branch ids to friendly labels', () => {
    const response = {
      data: [
        { DocEntry: '1', DocNum: 'R-1', branch: '1', items: [] },
        { DocEntry: '2', DocNum: 'R-2', branch: '2', items: [] },
        { DocEntry: '3', DocNum: 'R-3', branch: '3', items: [] },
      ],
    };

    service.list('2026-10-01', '2026-10-31').subscribe((rows) => {
      expect(rows.map((row) => row.branch)).toEqual(['Peshawar', 'HeadOffice', 'Faisalabad']);
    });

    const req = httpMock.expectOne((request) => request.url.includes('receipt_from_production'));
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('from_date')).toBe('2026-10-01');
    expect(req.request.params.get('to_date')).toBe('2026-10-31');
    req.flush(response);
  });

  it('maps document, posting, and due dates from their distinct SAP fields', () => {
    const response = {
      data: [
        {
          DocEntry: '12',
          DocNum: 'R-12',
          DocDate: '2026-11-18',
          TaxDate: '2026-11-11',
          DocDueDate: '2026-11-13',
          items: [],
        },
        {
          DocEntry: '13',
          DocNum: 'R-13',
          DocDate: '2026-11-18',
          TAX_DATE: '2026-11-11',
          DocDueDate: '2026-11-13',
          items: [],
        },
      ],
    };

    service.list('2026-11-01', '2026-11-30').subscribe((rows) => {
      expect(rows[0].docDate).toBe('2026-11-18');
      expect(rows[0].taxDate).toBe('2026-11-11');
      expect(rows[0].docDueDate).toBe('2026-11-13');
      expect(rows[1].taxDate).toBe('2026-11-11');
    });

    const req = httpMock.expectOne((request) => request.url.includes('receipt_from_production'));
    req.flush(response);
  });

  it('maps header and line fields used by production stickers', () => {
    const response = {
      data: [
        {
          DocEntry: '42',
          DocNum: 'P-10726',
          DocDate: '2026-07-01',
          ProductionTime: '09:30',
          machine_id: 'M-100',
          machine_name: 'H-1',
          U_EmployeeShift: 'A',
          items: [
            {
              LineNum: '0',
              ItemCode: 'P-100',
              Dscription: 'Preform 41.50 GMS PCO 1881',
              Quantity: '8448',
              BatchNum: 'FSD-26-000001',
              SWW: '19.5 ',
              U_ItemColor: 'Flint',
              U_Material: 'IR',
              MnfDate: '2026-07-01',
              ExpDate: '2027-01-01',
            },
          ],
        },
      ],
    };

    service.list('2026-10-01', '2026-10-31').subscribe((rows) => {
      expect(rows[0].productionTime).toBe('09:30');
      expect(rows[0].machineId).toBe('M-100');
      expect(rows[0].machineName).toBe('H-1');
      expect(rows[0].shift).toBe('A');
      expect(rows[0].items[0]).toEqual(jasmine.objectContaining({
        batchNumber: 'FSD-26-000001',
        itemColor: 'Flint',
        material: '19.5',
        manufacturingDate: '2026-07-01',
        expiryDate: '2027-01-01',
      }));
    });

    const req = httpMock.expectOne((request) => request.url.includes('receipt_from_production'));
    req.flush(response);
  });
});
