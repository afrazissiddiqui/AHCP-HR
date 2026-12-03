import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { finalize } from 'rxjs';
import { AlertService } from '../../../services/alert.service';
import { AuthService } from '../../../services/auth.service';
import { FormDraftService } from '../../../services/form-draft.service';
import {
  CrushedRisenConsumptionAddPayload,
  CrushedRisenConsumptionDetail,
  CrushedRisenConsumptionService,
  CrushedRisenConsumptionUpdatePayload,
} from '../../../services/crushed-risen-consumption.service';
import { OitmItemsService } from '../../../services/oitm-items.service';
import { formatApiErrorMessage } from '../../../utils/api-error.util';
import { PageToolbarComponent } from '../../page-toolbar/page-toolbar';
import { MiscellaneousLayoutService } from '../../miscellaneous/miscellaneous-layout.service';
import { ProductionOrderRecord, ReceiptFromProductionService } from '../../miscellaneous/receipt-from-production/receipt-from-production.service';

interface CrushedRisenConsumptionHeader {
  series: string;
  signedUser: string;
  remark: string;
  itemNameFromProduction: string;
  documentNumberFromProduction: string;
  cancel: '' | 'Yes' | 'No';
  status: string;
  itemCodeFromProduction: string;
  productDocEntry: string;
  crcNumber: string;
  createDate: string;
  createTime: string;
}

type CrushedRisenConsumptionHeaderField = Exclude<keyof CrushedRisenConsumptionHeader, 'signedUser'>;

interface CrushedRisenConsumptionLine {
  machineId: string;
  machineName: string;
  moldNumberFromProductionOrder: string;
  cavityNumberFromProductionOrder: string;
  employeeShift: string;
  crushedRisenConsumption: number | string | null;
}

interface CrushedRisenConsumptionDraft {
  header: CrushedRisenConsumptionHeader;
  lines: CrushedRisenConsumptionLine[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCrushedRisenConsumptionDraft(value: unknown): value is CrushedRisenConsumptionDraft {
  if (!isRecord(value) || !isRecord(value['header']) || !Array.isArray(value['lines'])) {
    return false;
  }

  const header = value['header'];
  const stringFields = [
    'series', 'signedUser', 'remark', 'itemNameFromProduction', 'documentNumberFromProduction',
    'status', 'itemCodeFromProduction', 'productDocEntry', 'crcNumber', 'createDate', 'createTime',
  ];
  if (!stringFields.every((field) => typeof header[field] === 'string') ||
      !['', 'Yes', 'No'].includes(String(header['cancel']))) {
    return false;
  }

  return value['lines'].length <= 1000 && value['lines'].every((line: unknown) => {
    if (!isRecord(line)) {
      return false;
    }
    return ['machineId', 'machineName', 'moldNumberFromProductionOrder', 'cavityNumberFromProductionOrder', 'employeeShift']
      .every((field) => typeof line[field] === 'string') &&
      (line['crushedRisenConsumption'] === null ||
        typeof line['crushedRisenConsumption'] === 'string' ||
        (typeof line['crushedRisenConsumption'] === 'number' && Number.isFinite(line['crushedRisenConsumption'])));
  });
}

@Component({
  selector: 'app-crushed-risen-consumption',
  imports: [CommonModule, FormsModule, PageToolbarComponent],
  templateUrl: './crushed-risen-consumption.html',
  styleUrl: '../../miscellaneous/miscellaneous-form.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CrushedRisenConsumptionComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly authService = inject(AuthService);
  private readonly alertService = inject(AlertService);
  private readonly consumptionService = inject(CrushedRisenConsumptionService);
  private readonly formDraftService = inject(FormDraftService);
  private readonly oitmItemsService = inject(OitmItemsService);
  private readonly receiptFromProductionService = inject(ReceiptFromProductionService);
  protected readonly layout = inject(MiscellaneousLayoutService);

  readonly saving = signal(false);
  readonly loadingRecord = signal(false);
  readonly editingId = signal<number | null>(this.readEditingId());
  readonly isEditing = computed(() => this.editingId() !== null);
  readonly productionOrders = signal<ProductionOrderRecord[]>([]);
  readonly productionOrdersLoading = signal(false);
  readonly productionOrdersError = signal<string | null>(null);
  readonly productionOrderDialogOpen = signal(false);
  readonly productionOrderSearchText = signal('');
  readonly selectedProductionOrder = signal<ProductionOrderRecord | null>(null);
  readonly machineOptions = computed(() =>
    this.oitmItemsService.getCatalog().filter((item) => item.fetchPro?.trim() === 'Y'),
  );

  readonly filteredProductionOrders = computed(() => {
    const query = this.productionOrderSearchText().trim().toLowerCase();
    if (!query) {
      return this.productionOrders();
    }

    return this.productionOrders().filter((order) => {
      const searchable = [
        order.docEntry,
        order.docNum,
        order.customerCode,
        order.itemCode,
        order.itemDescription,
        order.postDate,
        order.dueDate,
        order.warehouse,
        order.status,
        order.branch,
      ]
        .join(' ')
        .toLowerCase();
      return searchable.includes(query);
    });
  });

  readonly headerForm = signal<CrushedRisenConsumptionHeader>({
    series: '',
    signedUser: this.authService.getSessionUser()?.name ?? '',
    remark: '',
    itemNameFromProduction: '',
    documentNumberFromProduction: '',
    cancel: '',
    status: 'Open',
    itemCodeFromProduction: '',
    productDocEntry: '',
    crcNumber: '',
    createDate: this.getDateValue(),
    createTime: this.getTimeValue(),
  });
  readonly contentLines = signal<CrushedRisenConsumptionLine[]>([this.createEmptyLine()]);
  readonly draftRecovered = signal(false);
  private skipNextDraftSave = false;

  constructor() {
    effect(() => {
      const editing = this.editingId();
      const header = this.headerForm();
      const lines = this.contentLines();
      if (editing !== null || this.skipNextDraftSave) {
        this.skipNextDraftSave = false;
        return;
      }
      this.formDraftService.scheduleSave('misc-crushed-risen-consumption', () => ({ header, lines }));
    });
  }

  ngOnInit(): void {
    const id = Number(this.route.snapshot.paramMap.get('id'));
    if (Number.isInteger(id) && id > 0) {
      this.editingId.set(id);
      this.loadRecordForEditing(id);
    } else {
      const draft = this.formDraftService.loadDraft('misc-crushed-risen-consumption', isCrushedRisenConsumptionDraft);
      if (draft) {
        this.headerForm.set(draft.header);
        this.contentLines.set(draft.lines);
        this.draftRecovered.set(true);
      }
    }

    this.oitmItemsService.ensureLoaded().subscribe({
      error: (error: unknown) => {
        void this.alertService.error(
          'Load Failed',
          formatApiErrorMessage(error, 'Failed to load machine items.'),
        );
      },
    });
  }

  updateHeaderField<K extends CrushedRisenConsumptionHeaderField>(
    field: K,
    value: CrushedRisenConsumptionHeader[K],
  ): void {
    this.headerForm.update((header) => ({ ...header, [field]: value }));
  }

  updateContentLine<K extends keyof CrushedRisenConsumptionLine>(
    index: number,
    field: K,
    value: CrushedRisenConsumptionLine[K],
  ): void {
    this.contentLines.update((lines) =>
      lines.map((line, lineIndex) => {
        if (lineIndex !== index) {
          return line;
        }
        if (field === 'machineId' && typeof value === 'string') {
          const machine = this.findMachineById(value);
          return {
            ...line,
            machineId: value,
            machineName: machine?.itemName ?? '',
            cavityNumberFromProductionOrder: machine?.cavityNumber ?? '',
          };
        }
        if (field === 'machineName' && typeof value === 'string') {
          const machine = this.findMachineByName(value);
          return {
            ...line,
            machineName: value,
            machineId: machine?.itemCode ?? '',
            cavityNumberFromProductionOrder: machine?.cavityNumber ?? '',
          };
        }
        return { ...line, [field]: value };
      }),
    );
  }

  private findMachineById(value: string) {
    const normalized = value.trim().toLowerCase();
    return this.machineOptions().find((item) => item.itemCode.trim().toLowerCase() === normalized);
  }

  private findMachineByName(value: string) {
    const normalized = value.trim().toLowerCase();
    return this.machineOptions().find((item) => item.itemName.trim().toLowerCase() === normalized);
  }

  moldOptionsForMachine(machineId: string): string[] {
    return this.findMachineById(machineId)
      ?.properties?.map((property) => property.name.trim())
      .filter(Boolean) ?? [];
  }

  addContentLine(): void {
    this.contentLines.update((lines) => [...lines, this.createEmptyLine()]);
  }

  deleteContentLine(index: number): void {
    this.contentLines.update((lines) =>
      lines.length > 1 ? lines.filter((_, lineIndex) => lineIndex !== index) : lines,
    );
  }

  saveRecord(): void {
    if (this.saving() || this.loadingRecord()) {
      return;
    }

    const header = this.headerForm();
    const lines = this.contentLines().map((line) => ({
      machineId: line.machineId.trim(),
      machineName: line.machineName.trim(),
      moldNumber: line.moldNumberFromProductionOrder.trim(),
      cavityNumber: line.cavityNumberFromProductionOrder.trim(),
      employeeShift: line.employeeShift.trim(),
      crushedRisenConsumption: line.crushedRisenConsumption,
    }));

    if (this.isEditing()) {
      const id = this.editingId();
      if (id === null) {
        return;
      }
      const payload: CrushedRisenConsumptionUpdatePayload = {
        remark: header.remark.trim(),
        status: header.status.trim(),
        lines,
      };
      this.saving.set(true);
      this.consumptionService
        .updateRecord(id, payload)
        .pipe(finalize(() => this.saving.set(false)))
        .subscribe({
          next: () => {
            void this.alertService.success('Updated', 'Crushed Risen Consumption updated successfully.');
            this.backToPurchaseRequest();
          },
          error: (error: unknown) => {
            void this.alertService.error(
              'Update Failed',
              formatApiErrorMessage(error, 'Failed to update Crushed Risen Consumption.'),
            );
          },
        });
      return;
    }

    if (!header.documentNumberFromProduction.trim() || !header.productDocEntry.trim()) {
      void this.alertService.validation('Select a production order before saving.');
      return;
    }

    const createTime = this.getTimeValue();
    this.headerForm.update((current) => ({ ...current, createTime }));
    const payload: CrushedRisenConsumptionAddPayload = {
      docNumPo: header.documentNumberFromProduction.trim(),
      docEntryPo: header.productDocEntry.trim(),
      itemCode: header.itemCodeFromProduction.trim(),
      itemName: header.itemNameFromProduction.trim(),
      crcNumber: header.crcNumber.trim(),
      status: header.status,
      userSigned: header.signedUser,
      remark: header.remark.trim(),
      createDate: header.createDate,
      createTime: this.formatCreateTime(createTime),
      lines: lines.map((line) => ({
        ...line,
        crushedRisenConsumption:
          line.crushedRisenConsumption === null || line.crushedRisenConsumption === ''
            ? null
            : Number(line.crushedRisenConsumption),
      })),
    };

    this.saving.set(true);
    this.consumptionService
      .addRecord(payload)
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.formDraftService.clearDraft('misc-crushed-risen-consumption');
          void this.alertService.success('Saved', 'Crushed Risen Consumption saved successfully.');
          this.backToPurchaseRequest();
        },
        error: (error: unknown) => {
          void this.alertService.error(
            'Save Failed',
            formatApiErrorMessage(error, 'Failed to save Crushed Risen Consumption.'),
          );
        },
      });
  }

  private loadRecordForEditing(id: number): void {
    this.loadingRecord.set(true);
    this.consumptionService
      .fetchRecordDetail(id)
      .pipe(finalize(() => this.loadingRecord.set(false)))
      .subscribe({
        next: (record) => this.populateForm(record),
        error: (error: unknown) => {
          void this.alertService.error(
            'Load Failed',
            formatApiErrorMessage(error, 'Failed to load Crushed Risen Consumption details.'),
          );
          this.backToPurchaseRequest();
        },
      });
  }

  private populateForm(record: CrushedRisenConsumptionDetail): void {
    this.headerForm.set({
      series: record.series,
      signedUser: record.signedUser,
      remark: record.remark,
      itemNameFromProduction: record.itemNameFromProduction,
      documentNumberFromProduction: record.documentNumberFromProduction,
      cancel: '',
      status: record.status,
      itemCodeFromProduction: record.itemCodeFromProduction,
      productDocEntry: record.productDocEntry,
      crcNumber: record.crcNumber,
      createDate: record.createDate.slice(0, 10),
      createTime: this.normalizeCreateTime(record.createTime),
    });
    this.contentLines.set(
      record.lines.map((line) => ({
        machineId: line.machineId,
        machineName: line.machineName,
        moldNumberFromProductionOrder: line.moldNumber,
        cavityNumberFromProductionOrder: line.cavityNumber,
        employeeShift: this.normalizeEmployeeShift(line.employeeShift),
        crushedRisenConsumption: line.crushedRisenConsumption,
      })),
    );
  }

  openProductionOrderDialog(): void {
    this.productionOrderDialogOpen.set(true);
    this.productionOrderSearchText.set('');
    this.productionOrdersLoading.set(true);
    this.productionOrdersError.set(null);

    this.receiptFromProductionService
      .listProductionOrders()
      .pipe(finalize(() => this.productionOrdersLoading.set(false)))
      .subscribe({
        next: (orders) => {
          this.productionOrders.set(orders);
          this.productionOrdersError.set(null);
        },
        error: (error: unknown) => {
          this.productionOrders.set([]);
          this.productionOrdersError.set('Could not load production orders.');
          void this.alertService.error('Load Failed', formatApiErrorMessage(error, 'Could not load production orders.'));
        },
      });
  }

  closeProductionOrderDialog(): void {
    this.productionOrderDialogOpen.set(false);
  }

  chooseProductionOrder(order: ProductionOrderRecord): void {
    this.productionOrderDialogOpen.set(false);
    this.selectedProductionOrder.set(order);

    const firstItem = order.items?.[0];
    const machineId = order.U_MachineID ?? '';
    const machineName = order.U_MachineName ?? '';
    const moldNumber = order.U_MoldNo ?? '';
    const cavityNumber = order.U_Cavity_NUM ?? '';
    const employeeShift = this.normalizeEmployeeShift(order.U_Shift ?? order.U_EmployeeShift ?? '');
    const itemCode = order.itemCode.trim() || firstItem?.itemCode.trim() || '';
    const itemName = order.itemDescription.trim() || firstItem?.itemDescription.trim() || '';

    this.headerForm.update((header) => ({
      ...header,
      documentNumberFromProduction: order.docNum || header.documentNumberFromProduction,
      productDocEntry: order.docEntry || header.productDocEntry,
      itemCodeFromProduction: itemCode || header.itemCodeFromProduction,
      itemNameFromProduction: itemName || header.itemNameFromProduction,
      status: order.status || header.status,
      series: order.seriesName || header.series,
    }));

    this.contentLines.update((lines) =>
      lines.map((line, index) =>
        index === 0
          ? {
              ...line,
              machineId: machineId || line.machineId,
              machineName: machineName || line.machineName,
              moldNumberFromProductionOrder: moldNumber || line.moldNumberFromProductionOrder,
              cavityNumberFromProductionOrder: cavityNumber || line.cavityNumberFromProductionOrder,
              employeeShift: employeeShift || line.employeeShift,
            }
          : line,
      ),
    );
  }

  private createEmptyLine(): CrushedRisenConsumptionLine {
    return {
      machineId: '',
      machineName: '',
      moldNumberFromProductionOrder: '',
      cavityNumberFromProductionOrder: '',
      employeeShift: '',
      crushedRisenConsumption: null,
    };
  }

  private readEditingId(): number | null {
    const id = Number(this.route.snapshot.paramMap.get('id'));
    return Number.isInteger(id) && id > 0 ? id : null;
  }

  async clearForm(): Promise<void> {
    const result = await this.alertService.confirm('Clear form?', 'This will remove all entered Crushed Risen Consumption data.');
    if (!result?.isConfirmed) {
      return;
    }

    this.skipNextDraftSave = true;
    this.formDraftService.clearDraft('misc-crushed-risen-consumption');
    this.draftRecovered.set(false);
    this.headerForm.set({
      series: '',
      signedUser: this.authService.getSessionUser()?.name ?? '',
      remark: '',
      itemNameFromProduction: '',
      documentNumberFromProduction: '',
      cancel: '',
      status: 'Open',
      itemCodeFromProduction: '',
      productDocEntry: '',
      crcNumber: '',
      createDate: this.getDateValue(),
      createTime: this.getTimeValue(),
    });
    this.contentLines.set([this.createEmptyLine()]);
  }

  clearSavedCopy(): void {
    this.formDraftService.clearDraft('misc-crushed-risen-consumption');
    this.draftRecovered.set(false);
  }

  private normalizeEmployeeShift(value: string): string {
    const normalized = value.trim().toLowerCase();
    switch (normalized) {
      case '01':
      case '1':
      case 'a':
      case 'shift a':
        return '01';
      case '02':
      case '2':
      case 'b':
      case 'shift b':
        return '02';
      case '03':
      case '3':
      case 'c':
      case 'shift c':
        return '03';
      default:
        return value;
    }
  }

  private getDateValue(): string {
    return new Date().toISOString().slice(0, 10);
  }

  private getTimeValue(): string {
    return new Date().toTimeString().slice(0, 5);
  }

  private formatCreateTime(time: string): string {
    const match = /^(\d{1,2}):(\d{2})$/.exec(time);
    if (!match) {
      return time;
    }

    const hour = Number(match[1]);
    const minute = match[2];
    if (hour < 0 || hour > 23) {
      return time;
    }

    return `${String(hour % 12 || 12).padStart(2, '0')}:${minute} ${hour < 12 ? 'AM' : 'PM'}`;
  }

  private normalizeCreateTime(time: string): string {
    const match = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i.exec(time.trim());
    if (!match) {
      return time;
    }

    let hour = Number(match[1]);
    const minute = Number(match[2]);
    const period = match[3]?.toUpperCase();
    if (minute > 59 || (period ? hour < 1 || hour > 12 : hour > 23)) {
      return time;
    }

    if (period === 'PM' && hour < 12) {
      hour += 12;
    } else if (period === 'AM' && hour === 12) {
      hour = 0;
    }

    return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  }

  backToPurchaseRequest(): void {
    void this.router.navigateByUrl('/miscellaneous/crushed-risen-consumption');
  }
}
