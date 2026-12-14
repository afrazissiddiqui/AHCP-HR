import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DestroyRef, signal, type WritableSignal } from '@angular/core';
import { of } from 'rxjs';
import { IgpComponent } from './igp';
import { IgpService, type IgpRecord } from './igp.service';
import { AlertService } from '../../../services/alert.service';
import { GatePassLayoutService } from '../gate-pass-layout.service';
import { ShellbarSearchService } from '../../../services/shellbar-search.service';
import { Router } from '@angular/router';

describe('IgpComponent', () => {
  let component: IgpComponent;
  let fixture: ComponentFixture<IgpComponent>;
  let router: Router;
  let records: WritableSignal<IgpRecord[]>;
  let navigatedRoute: unknown[] | null = null;

  beforeEach(async () => {
    records = signal<IgpRecord[]>([]);
    await TestBed.configureTestingModule({
      imports: [IgpComponent],
      providers: [
        {
          provide: IgpService,
          useValue: {
            records,
            fetchInwardGatePasses: () => of([]),
            fetchInwardGatePassDetail: () => of({} as IgpRecord),
            deleteInwardGatePass: () => of({}),
            removeIgpRecord: () => undefined,
          },
        },
        {
          provide: Router,
          useValue: {
            navigateByUrl: () => Promise.resolve(true),
            navigate: (commands: unknown[]) => {
              navigatedRoute = commands;
              return Promise.resolve(true);
            },
          },
        },
        { provide: GatePassLayoutService, useValue: { toggleSidebar: () => undefined } },
        {
          provide: AlertService,
          useValue: {
            warning: () => undefined,
            error: () => undefined,
            success: () => undefined,
            confirm: () => Promise.resolve({ isConfirmed: true }),
          },
        },
        { provide: ShellbarSearchService, useValue: { syncQuery: () => undefined } },
        { provide: DestroyRef, useValue: { onDestroy: () => undefined } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(IgpComponent);
    component = fixture.componentInstance;
    router = TestBed.inject(Router);
    fixture.detectChanges();
  });

  it('builds printable content with the selected IGP details and line items', () => {
    const record = {
      Id: '101',
      referenceNo: 'IGP-001',
      type: 'Inward',
      submittedDate: '2026-07-14',
      businessPartnerName: 'ABC Traders',
      department: 'Stores',
      vehicleNo: 'ABC-123',
      location: 'Lahore',
      totalQty: 25,
      status: 'Posted',
      remarks: 'Ready for dispatch',
      lines: [
        {
          itemCode: 'ITM-1',
          itemName: 'Widget',
          qty: 10,
          serialNumbers: 'BATCH-1',
          category: 'General',
          packingCondition: 'Box',
          productQuality: 'Good',
          uom: 'PCS',
          info: 'Fragile',
          remarks: 'Handle with care',
        },
      ],
    } as unknown as IgpRecord;

    const markup = component.buildPrintableDocument(record);

    expect(markup).toContain('IGP-001');
    expect(markup).toContain('ABC Traders');
    expect(markup).toContain('Widget');
    expect(markup).toContain('Line items');
  });

  it('opens the detail modal when View is clicked', () => {
    const record = {
      Id: 101,
      referenceNo: 'IGP-001',
      businessPartnerName: 'ABC Traders',
      department: 'Stores',
      status: 'Posted',
      submittedDate: '2026-07-14',
      type: 'Inward',
      vehicleNo: 'ABC-123',
      location: 'Lahore',
      totalQty: 25,
      remarks: 'Ready for dispatch',
      lines: [],
    } as unknown as IgpRecord;

    component.viewDetails(record);
    fixture.detectChanges();

    expect(component.showDetailDialog()).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('IGP details');
  });

  it('displays the sum of line Quantity values as Total qty in the detail modal', () => {
    component.selectedRow.set({
      totalQty: 999,
      lines: [
        { quantity: 10, qty: 100 },
        { quantity: 5, qty: 50 },
      ],
    } as unknown as IgpRecord);
    component.showDetailDialog.set(true);
    fixture.detectChanges();

    const totalQty = fixture.nativeElement.querySelector('.js-detail-grid .js-detail-item:last-child span');
    expect(totalQty?.textContent?.trim()).toBe('15');
  });

  it('displays the sum of line Quantity values in the Total qty column', () => {
    const record = {
      lines: [
        { quantity: 10 },
        { quantity: null },
        { quantity: 5 },
      ],
    } as unknown as IgpRecord;

    expect(component.formatCell(record, 'totalQty')).toBe('15');
  });

  it('displays the sum of line Doc Quantity values in the Doc Quantity column', () => {
    const record = {
      lines: [
        { qty: 100, quantity: 10 },
        { qty: 50, quantity: 5 },
      ],
    } as unknown as IgpRecord;

    expect(component.formatCell(record, 'docQuantity')).toBe('150');
  });

  it('filters base document numbers exactly within the selected document type', () => {
    records.set([
      createIgpRecord(1, 'Purchase Order', '363'),
      createIgpRecord(2, 'Purchase Order', '1363'),
      createIgpRecord(3, 'Sales Return Request', '363'),
    ]);
    component.baseDocumentTypeFilter = 'po';
    component.baseDocumentNumberFilter = '363';

    expect(component.filteredList.map((record) => record.Id)).toEqual([1]);
  });

  it('filters standalone IGPs by type without requiring a base document number', () => {
    records.set([
      createIgpRecord(1, 'Purchase Order', '363'),
      createIgpRecord(2, 'Stand Alone Documents', '—'),
    ]);
    component.baseDocumentTypeFilter = 'stand-alone';

    expect(component.filteredList.map((record) => record.Id)).toEqual([2]);
  });

  it('displays Null when no line Quantity values are provided', () => {
    const record = {
      lines: [{ quantity: null }],
    } as unknown as IgpRecord;

    expect(component.formatCell(record, 'totalQty')).toBe('Null');
  });

  it('navigates to the edit screen when Update is clicked', () => {
    const record = {
      Id: 101,
      referenceNo: 'IGP-001',
    } as unknown as IgpRecord;

    component.onUpdate(record);

    expect(navigatedRoute).toEqual(['/gate-pass/igp/edit', 101]);
  });
});

function createIgpRecord(Id: number, type: string, baseDocNo: string): IgpRecord {
  return {
    Id,
    referenceNo: `IGP-${Id}`,
    title: '',
    department: '',
    status: '',
    submittedDate: '',
    type,
    businessPartnerCode: '',
    baseDocNo,
    poNumber: baseDocNo,
    businessPartnerName: '',
    vehicleNo: '',
    fromUnit: '',
    kantaSlip: '',
    biltyNo: '',
    store: '',
    driverName: '',
    driverCnic: '',
    driverPhone: '',
    weight: '',
    location: '',
    employee: '',
    lines: [],
    totalQty: 0,
  };
}
