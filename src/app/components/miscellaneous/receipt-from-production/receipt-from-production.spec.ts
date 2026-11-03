import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { of } from 'rxjs';
import { ReceiptFromProduction } from './receipt-from-production';
import { ReceiptFromProductionService } from './receipt-from-production.service';

describe('ReceiptFromProduction', () => {
  let fixture: ComponentFixture<ReceiptFromProduction>;
  let component: ReceiptFromProduction;
  let service: jasmine.SpyObj<ReceiptFromProductionService>;

  beforeEach(async () => {
    service = jasmine.createSpyObj('ReceiptFromProductionService', ['list']);
    service.list.and.returnValue(of([]));

    await TestBed.configureTestingModule({
      imports: [RouterTestingModule, ReceiptFromProduction],
      providers: [{ provide: ReceiptFromProductionService, useValue: service }],
    }).compileComponents();

    fixture = TestBed.createComponent(ReceiptFromProduction);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('renders the add button label', () => {
    const button = fixture.nativeElement.querySelector('.btn-default');
    expect(button?.textContent).toContain('Add Receipt from Production');
  });

  it('renders a Print action for each receipt and prints when clicked', () => {
    component.rows.set([
      {
        docEntry: '1',
        docNum: '1001',
        docDate: '2026-11-03',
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
        machineName: '',
        items: [],
        itemCount: 0,
      },
    ]);
    fixture.detectChanges();

    const printButton = fixture.nativeElement.querySelector('.sir-row-actions .sir-action-button-primary') as HTMLButtonElement;
    const printSpy = spyOn(window, 'print');

    expect(printButton?.textContent).toContain('Print');
    printButton.click();
    expect(printSpy).toHaveBeenCalled();
  });
});
