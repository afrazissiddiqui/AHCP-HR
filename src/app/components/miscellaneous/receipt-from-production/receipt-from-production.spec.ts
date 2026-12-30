import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import * as QRCode from 'qrcode';
import { of } from 'rxjs';
import { AlertService } from '../../../services/alert.service';
import { ReceiptFromProduction } from './receipt-from-production';
import { ReceiptFromProductionService } from './receipt-from-production.service';

describe('ReceiptFromProduction', () => {
  let fixture: ComponentFixture<ReceiptFromProduction>;
  let component: ReceiptFromProduction;
  let service: jasmine.SpyObj<ReceiptFromProductionService>;
  let alertService: jasmine.SpyObj<AlertService>;

  beforeEach(async () => {
    service = jasmine.createSpyObj('ReceiptFromProductionService', ['list']);
    service.list.and.returnValue(of([]));
    alertService = jasmine.createSpyObj('AlertService', ['warning', 'error']);

    await TestBed.configureTestingModule({
      imports: [RouterTestingModule, ReceiptFromProduction],
      providers: [
        { provide: ReceiptFromProductionService, useValue: service },
        { provide: AlertService, useValue: alertService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ReceiptFromProduction);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('renders the add button label', () => {
    const button = fixture.nativeElement.querySelector('.btn-default');
    expect(button?.textContent).toContain('Add Receipt from Production');
  });

  it('defaults the receipt date range to the current date', () => {
    const today = new Date();
    const expected = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    expect(component.fromDate()).toBe(expected);
    expect(component.toDate()).toBe(expected);
  });

  it('displays distinct batch values from receipt lines and supports searching by batch', () => {
    const row = {
      docEntry: '1',
      docNum: '1001',
      docDate: '2026-11-03',
      taxDate: '2026-11-02',
      docDueDate: '2026-11-04',
      seriesName: '',
      branch: '',
      warehouse: 'FG',
      remarks: '',
      status: 'O',
      customerCode: '',
      customerName: '',
      driverName: '',
      vehicleNo: '',
      transporterName: '',
      shift: '',
      machineId: 'M-100',
      machineName: 'Blow Molding',
      productionTime: '',
      items: [
        { lineNum: '0', itemCode: 'P-100', itemDescription: '', quantity: 1, unitPrice: 1, warehouse: 'FG', lineTotal: 1, batchNumber: 'BATCH-1', itemColor: '', material: '', manufacturingDate: '', expiryDate: '' },
        { lineNum: '1', itemCode: 'P-200', itemDescription: '', quantity: 1, unitPrice: 1, warehouse: 'FG', lineTotal: 1, batchNumber: 'BATCH-2', itemColor: '', material: '', manufacturingDate: '', expiryDate: '' },
        { lineNum: '2', itemCode: 'P-300', itemDescription: '', quantity: 1, unitPrice: 1, warehouse: 'FG', lineTotal: 1, batchNumber: 'BATCH-1', itemColor: '', material: '', manufacturingDate: '', expiryDate: '' },
      ],
      itemCount: 3,
    };
    component.rows.set([row]);
    fixture.detectChanges();

    const postingDateColumnIndex = Array.from(
      fixture.nativeElement.querySelectorAll('thead th') as NodeListOf<HTMLElement>,
      (header) => header.textContent?.trim(),
    ).indexOf('Posting Date');
    expect(fixture.nativeElement.querySelectorAll('tbody tr')[0].querySelectorAll('td')[postingDateColumnIndex].textContent.trim()).toBe('2026-11-02');

    const headerTexts = Array.from(
      fixture.nativeElement.querySelectorAll('thead th') as NodeListOf<HTMLElement>,
      (header) => header.textContent?.trim(),
    );
    const batchColumnIndex = headerTexts.indexOf('Batch');
    expect(batchColumnIndex).toBeGreaterThanOrEqual(0);
    expect(fixture.nativeElement.querySelectorAll('tbody tr')[0].querySelectorAll('td')[batchColumnIndex].textContent.trim()).toBe('BATCH-1, BATCH-2');

    component.onSearchChange('BATCH-2');
    expect(component.filteredRows()).toEqual([row]);

    component.viewDetails(row);
    fixture.detectChanges();
    const detailText = fixture.nativeElement.querySelector('.misc-detail-body').textContent;
    expect(detailText).toContain('Document Date');
    expect(detailText).toContain('2026-11-03');
    expect(detailText).not.toContain('Posting Date');
    expect(detailText).not.toContain('2026-11-02');
    expect(detailText).toContain('Due Date');
    expect(detailText).toContain('2026-11-04');
    expect(detailText).toContain('Machine ID');
    expect(detailText).toContain('M-100');
    expect(detailText).toContain('Machine Name');
    expect(detailText).toContain('Blow Molding');
  });

  it('loads records with the selected date range and rejects reversed ranges', () => {
    component.fromDate.set('2026-10-01');
    component.toDate.set('2026-10-31');
    component.applyDateRange();

    expect(service.list).toHaveBeenCalledWith('2026-10-01', '2026-10-31');

    service.list.calls.reset();
    component.fromDate.set('2026-11-01');
    component.toDate.set('2026-10-31');
    component.applyDateRange();

    expect(service.list).not.toHaveBeenCalled();
    expect(alertService.warning).toHaveBeenCalledWith('Invalid Date Range', 'Choose a valid from date and to date.');
  });

  it('filters receipts by branch and resets the current page', () => {
    const baseRow = {
      docEntry: '1',
      docNum: '1001',
      docDate: '2026-11-03',
      taxDate: '2026-11-02',
      docDueDate: '2026-11-04',
      seriesName: '',
      warehouse: 'FG',
      remarks: '',
      status: 'O',
      customerCode: '',
      customerName: '',
      driverName: '',
      vehicleNo: '',
      transporterName: '',
      shift: '',
      machineId: '',
      machineName: '',
      productionTime: '',
      items: [],
      itemCount: 0,
    };
    const peshawar = { ...baseRow, branch: '1', docNum: '1001' };
    const headOffice = { ...baseRow, branch: '2', docNum: '1002' };
    component.rows.set([peshawar, headOffice]);

    expect(component.branchOptions()).toEqual(['AHCP Peshawar', 'AHCP_HO']);
    expect(component.filteredRows()).toEqual([peshawar, headOffice]);

    component.currentPage.set(2);
    component.onBranchChange('AHCP Peshawar');

    expect(component.filteredRows()).toEqual([peshawar]);
    expect(component.currentPage()).toBe(1);
  });

  it('prints one 4x4-inch sticker with a unique QR code for each receipt line', async () => {
    const row = {
      docEntry: '1',
      docNum: '1001',
      docDate: '2026-11-03',
      taxDate: '2026-11-02',
      docDueDate: '2026-11-03',
      seriesName: '',
      branch: '',
      warehouse: '',
      remarks: '',
      status: 'O',
      customerCode: '',
      customerName: '',
      driverName: '',
      vehicleNo: '',
      transporterName: '',
      shift: '',
      machineId: '',
      machineName: 'H1- HyPET-225, 48 Cavity, Serial# 3406566',
      productionTime: '09:30',
      items: [
        {
          lineNum: '0',
          itemCode: 'P-100',
          itemDescription: 'Preform 41.50 GMS PCO 1881',
          quantity: 8448,
          unitPrice: 1,
          warehouse: 'FG',
          lineTotal: 8448,
          batchNumber: 'BATCH-1',
          itemColor: 'Flint',
          material: 'IR',
          manufacturingDate: '2026-07-01',
          expiryDate: '',
        },
        {
          lineNum: '1',
          itemCode: 'P-200',
          itemDescription: 'Preform 30 GMS',
          quantity: 1200,
          unitPrice: 1,
          warehouse: 'FG',
          lineTotal: 1200,
          batchNumber: 'BATCH-2',
          itemColor: 'Clear',
          material: 'PET',
          manufacturingDate: '2026-07-01',
          expiryDate: '2027-01-01',
        },
      ],
      itemCount: 2,
    };
    const printDocument = jasmine.createSpyObj<Document>('PrintDocument', ['open', 'write', 'close']);
    const printWindow = jasmine.createSpyObj<Window>('PrintWindow', ['focus', 'print', 'close'], ['document']);
    Object.defineProperty(printWindow, 'document', { value: printDocument });
    spyOn(window, 'open').and.returnValue(printWindow);
    const qrSpy = spyOn(QRCode, 'toDataURL').and.callFake(async (text) =>
      `data:image/png;base64,${btoa(typeof text === 'string' ? text : JSON.stringify(text) ?? '')}`,
    );
    component.rows.set([row]);
    fixture.detectChanges();

    const printButton = fixture.nativeElement.querySelector('.sir-row-actions .sir-action-button-primary') as HTMLButtonElement;
    expect(printButton?.textContent).toContain('Print');
    await component.printRecord(row);

    const printedHtml = printDocument.write.calls.mostRecent().args[0] as string;
    const qrPayloads = qrSpy.calls.allArgs().map(([payload]) => JSON.parse(payload as string));
    expect(printedHtml).toContain('@page { size: 4in 4in;');
    expect(printedHtml).toContain('<div class="sticker-topline">');
    expect(printedHtml).toContain('<div class="sticker-code"><label>Batch / Sticker ID</label><strong>BATCH-1</strong></div>');
    expect(printedHtml).toContain('grid-template-columns: minmax(0, 1fr) 1.65in;');
    expect(printedHtml).toContain('grid-template-rows: repeat(4, minmax(0, 1fr));');
    expect(printedHtml).toContain('min-height: 0; overflow: hidden; width: 100%; }');
    expect(printedHtml).toContain('.sticker-qr img { display: block; height: 1.5in; image-rendering: pixelated; max-height: 100%; max-width: 100%; object-fit: contain; width: 1.5in; }');
    expect(qrSpy.calls.allArgs().every(([, options]) => options?.width === 480)).toBe(true);
    expect(printedHtml).toContain('<meta name="viewport" content="width=device-width, initial-scale=1">');
    expect(printedHtml).toContain('<button type="button" onclick="window.print()">Print stickers</button>');
    expect(printedHtml).toContain('window.onload = function ()');
    expect(printedHtml).toContain('window.print();');
    expect(printedHtml).toContain('Preform 41.50 GMS PCO 1881');
    expect(printedHtml).toContain('Flint');
    expect(printedHtml).toContain('<div class="sticker-field"><label>Machine</label><strong>H1</strong></div>');
    expect(qrPayloads.every((payload) => payload.machine === 'H1')).toBe(true);
    expect(printedHtml).toContain('<label>Item Gram</label>');
    expect(printedHtml).toContain('IR');
    expect(printedHtml).toContain('<label>Production Date</label><strong>01-07-2026</strong>');
    expect(printedHtml).not.toContain('Production Date &amp; Time');
    expect(printedHtml).toContain('<label>Best Before</label><strong>—</strong>');
    expect(printedHtml.match(/class="sticker"/g)?.length).toBe(2);
    expect(printedHtml).toContain('BATCH-1');
    expect(printedHtml).toContain('BATCH-2');
    expect(qrPayloads.map((payload) => payload.stickerId)).toEqual(['BATCH-1', 'BATCH-2']);
    expect(qrPayloads[0].batchNumber).toBe('BATCH-1');
    expect(qrPayloads[1].batchNumber).toBe('BATCH-2');
    expect(printDocument.open).toHaveBeenCalled();
    expect(printDocument.close).toHaveBeenCalled();
  });
});
