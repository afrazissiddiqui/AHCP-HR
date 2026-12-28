import { CommonModule } from '@angular/common';
import { Component, computed, effect, inject, OnInit, signal, CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AlertService } from '../../../../services/alert.service';
import { AuthService } from '../../../../services/auth.service';
import { FormDraftService } from '../../../../services/form-draft.service';
import { OitmItemsService } from '../../../../services/oitm-items.service';
import { WarehouseService } from '../../../../services/warehouse.service';
import { DepartmentsPrService, DepartmentPr } from '../../../../services/departments-pr.service';
import { MiscellaneousLayoutService } from '../../miscellaneous-layout.service';
import { OitmItem } from '../../../../constants/oitm-items';
import { OitmItemPickerDialogComponent } from '../../oitm-item-picker-dialog';
import { WarehouseSearchSelectComponent } from '../../warehouse-search-select';
import { getWarehouseStock } from '../../../../utils/warehouse-stock.util';
import {
  InventoryTransferHeader,
  InventoryTransferLine,
  createEmptyInventoryTransferHeader,
  createEmptyInventoryTransferLine,
} from '../../inventory-transfer/inventory-transfer.model';
import {
  buildCreateInventoryTransferRequestPayload,
  InventoryTransferService,
} from '../../inventory-transfer/inventory-transfer.service';
import { formatApiErrorMessage, formatSapApiFailureMessage } from '../../../../utils/api-error.util';

interface InventoryTransferRequestDraft {
  header: InventoryTransferHeader;
  lines: InventoryTransferLine[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isInventoryTransferRequestDraft(value: unknown): value is InventoryTransferRequestDraft {
  if (!isRecord(value) || !isRecord(value['header']) || !Array.isArray(value['lines'])) {
    return false;
  }

  const header = value['header'];
  const headerFields = [
    'businessPartner', 'name', 'contactPerson', 'shipTo', 'postingDate', 'docDate', 'taxDate',
    'fromBranch', 'fromWarehouse', 'toWarehouse', 'toBinLocation', 'journalRemarks', 'remarks',
  ];
  if (!headerFields.every((field) => typeof header[field] === 'string') ||
      ['baseItrDocEntry', 'baseItrDocNum'].some((field) => header[field] !== undefined && typeof header[field] !== 'string') ||
      value['lines'].length > 1000) {
    return false;
  }

  const stringFields = [
    'itemCode', 'itemDescription', 'itemCost', 'uomCode', 'uomName', 'distrRule',
    'fromWarehouse', 'fromBinLocation', 'toWarehouse', 'firstToBinLocation', 'toBranch', 'batchNumber',
  ];
  return value['lines'].every((line: unknown) =>
    isRecord(line) &&
    stringFields.every((field) => typeof line[field] === 'string') &&
    (line['departmentLocation'] === undefined || typeof line['departmentLocation'] === 'string') &&
    (line['inStock'] === undefined || line['inStock'] === null || typeof line['inStock'] === 'string' ||
      (typeof line['inStock'] === 'number' && Number.isFinite(line['inStock']))) &&
    (line['quantity'] === null || (typeof line['quantity'] === 'number' && Number.isFinite(line['quantity']))) &&
    ['baseEntry', 'baseLine'].every((field) => line[field] === undefined || typeof line[field] === 'string'));
}

@Component({
  selector: 'app-add-inventory-transfer-request',
  standalone: true,
  imports: [CommonModule, FormsModule, OitmItemPickerDialogComponent, WarehouseSearchSelectComponent],
  templateUrl: './add-inventory-transfer-request.html',
  styleUrls: ['../../miscellaneous-form.css'],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
})
export class AddInventoryTransferRequest implements OnInit {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly authService = inject(AuthService);
  private readonly formDraftService = inject(FormDraftService);
  private readonly alertService = inject(AlertService);
  private readonly inventoryTransferService = inject(InventoryTransferService);
  private readonly oitmItemsService = inject(OitmItemsService);
  private readonly warehouseService = inject(WarehouseService);
  private readonly departmentsPrService = inject(DepartmentsPrService);
  protected readonly layout = inject(MiscellaneousLayoutService);

  readonly saving = signal(false);
  readonly activeSection = signal<'header' | 'items' | 'footer'>('header');
  readonly itemPickerOpen = signal(false);
  readonly itemPickerRowIndex = signal<number | null>(null);
  readonly submittedBy = signal(this.authService.getSessionUser()?.name ?? '');

  readonly editingId = signal<string | null>(this.route.snapshot.paramMap.get('id'));
  readonly pageTitle = computed(() => (this.editingId() ? 'Edit Inventory Transfer Request' : 'Add Inventory Transfer Request'));

  readonly headerForm = signal<InventoryTransferHeader>(createEmptyInventoryTransferHeader());
  readonly contentLines = signal<InventoryTransferLine[]>([createEmptyInventoryTransferLine()]);
  readonly departmentOptions = signal<DepartmentPr[]>([]);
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
      this.formDraftService.scheduleSave('misc-inventory-transfer-request', () => ({ header, lines }));
    });
  }

  ngOnInit(): void {
    if (this.editingId() === null) {
      const draft = this.formDraftService.loadDraft('misc-inventory-transfer-request', isInventoryTransferRequestDraft);
      if (draft) {
        this.headerForm.set(draft.header);
        this.contentLines.set(draft.lines.map((line) => ({ ...line, departmentLocation: line.departmentLocation ?? '' })));
        this.draftRecovered.set(true);
      }
    }

    this.oitmItemsService.ensureLoaded().subscribe({ error: () => undefined });
    this.warehouseService.ensureLoaded().subscribe({ error: () => undefined });
    this.departmentsPrService.ensureLoaded().subscribe((options) => this.departmentOptions.set(options));
  }

  updateHeaderField(field: keyof InventoryTransferHeader, value: string): void {
    this.headerForm.update((state) => ({ ...state, [field]: value }));
  }

  addContentLine(): void {
    const header = this.headerForm();
    this.contentLines.update((rows) => [
      ...rows,
      createEmptyInventoryTransferLine(header.fromWarehouse, header.toWarehouse),
    ]);
  }

  deleteContentLine(index: number): void {
    this.contentLines.update((rows) => rows.filter((_, i) => i !== index));
  }

  updateContentLine(index: number, field: keyof InventoryTransferLine, value: string): void {
    if (field === 'quantity') {
      this.contentLines.update((rows) =>
        rows.map((row, rowIndex) => {
          if (rowIndex !== index) {
            return row;
          }
          const numericValue = value === '' ? null : Number(value);
          return { ...row, quantity: Number.isNaN(numericValue) ? null : numericValue };
        }),
      );
      return;
    }

    if (field === 'fromWarehouse' || field === 'itemCode') {
      this.contentLines.update((rows) =>
        rows.map((row, rowIndex) => {
          if (rowIndex !== index) {
            return row;
          }
          const nextRow = { ...row, [field]: value };
          const item = this.oitmItemsService.getCatalog().find(
            (entry) => entry.itemCode.trim().toLowerCase() === nextRow.itemCode.trim().toLowerCase(),
          );
          const options = this.batchOptionsForLine(nextRow);
          const nextBatch = options.includes(nextRow.batchNumber) ? nextRow.batchNumber : '';
          return {
            ...nextRow,
            inStock: item ? getWarehouseStock(item, nextRow.fromWarehouse) : null,
            batchNumber: nextBatch,
          };
        }),
      );
      return;
    }

    this.contentLines.update((rows) => rows.map((row, rowIndex) => (rowIndex === index ? { ...row, [field]: value } : row)));
  }

  batchOptionsForLine(line: InventoryTransferLine): string[] {
    if (!line.itemCode.trim()) {
      return [];
    }

    const item = this.oitmItemsService.getCatalog().find((entry) => entry.itemCode === line.itemCode);
    if (!item?.batches?.length) {
      return [];
    }

    const selectedWarehouse = this.resolveWarehouseAliases(line.fromWarehouse);
    const filtered = selectedWarehouse.length
      ? item.batches.filter((batch) => {
          const batchWarehouse = this.resolveWarehouseAliases(batch.warehouse);
          return batchWarehouse.some((value) => selectedWarehouse.includes(value));
        })
      : item.batches;

    return [...new Set(filtered.map((batch) => batch.batchNumber.trim()).filter(Boolean))];
  }

  scrollTo(section: 'header' | 'items' | 'footer'): void {
    this.activeSection.set(section);
    document.getElementById(section)?.scrollIntoView({ behavior: 'smooth' });
  }

  openItemPicker(index: number): void {
    this.itemPickerRowIndex.set(index);
    this.itemPickerOpen.set(true);
  }

  onItemsSelected(items: OitmItem[]): void {
    const index = this.itemPickerRowIndex();
    if (index === null || items.length === 0) {
      return;
    }

    const fromWarehouse = this.headerForm().fromWarehouse.trim();
    if (items.length > 0 && !fromWarehouse) {
      const codes = items.map((item) => item.itemCode).join(', ');
      this.alertService.validation(`Select From Warehouse first. Items not added: ${codes}.`);
      this.itemPickerRowIndex.set(null);
      return;
    }

    this.contentLines.update((rows) => {
      const updated = [...rows];
      const first = items[0];
      const firstRow = updated[index] ?? createEmptyInventoryTransferLine(fromWarehouse, this.headerForm().toWarehouse);
      const firstFromWarehouse = firstRow.fromWarehouse || fromWarehouse;
      const firstBatch = this.findBatchForWarehouse(first, firstFromWarehouse);
      updated[index] = {
        ...firstRow,
        itemCode: first.itemCode,
        itemDescription: first.itemName,
        inStock: getWarehouseStock(first, firstFromWarehouse),
        fromWarehouse: firstFromWarehouse,
        toWarehouse: firstRow.toWarehouse || this.headerForm().toWarehouse,
        batchNumber: firstBatch?.batchNumber || '',
        baseEntry: firstRow.baseEntry || '',
        baseLine: firstRow.baseLine || '',
      };

      const extras = items.slice(1).map((item) => {
        const line = createEmptyInventoryTransferLine(fromWarehouse, this.headerForm().toWarehouse);
        const batch = this.findBatchForWarehouse(item, line.fromWarehouse);
        return {
          ...line,
          itemCode: item.itemCode,
          itemDescription: item.itemName,
          inStock: getWarehouseStock(item, line.fromWarehouse),
          batchNumber: batch?.batchNumber || '',
        };
      });

      return [...updated, ...extras];
    });

    this.itemPickerRowIndex.set(null);
  }

  private findBatchForWarehouse(item: OitmItem | undefined, warehouseValue: string) {
    if (!item || !warehouseValue.trim()) {
      return undefined;
    }

    const selectedWarehouse = this.resolveWarehouseAliases(warehouseValue);
    return item.batches?.find((batch) => {
      const batchWarehouse = this.resolveWarehouseAliases(batch.warehouse);
      return batchWarehouse.some((value) => selectedWarehouse.includes(value));
    });
  }

  private resolveWarehouseAliases(value: string): string[] {
    const normalized = value.trim().toLowerCase();
    if (!normalized) {
      return [];
    }

    const aliases = new Set([normalized]);
    const warehouse = this.warehouseService.getCatalog().find((entry) => {
      const code = entry.warehouseCode.trim().toLowerCase();
      const name = entry.warehouseName.trim().toLowerCase();
      return code === normalized || name === normalized;
    });

    if (warehouse) {
      aliases.add(warehouse.warehouseCode.trim().toLowerCase());
      aliases.add(warehouse.warehouseName.trim().toLowerCase());
    }

    return [...aliases];
  }

  private normalizeWarehouseCode(value: string): string {
    const trimmed = value.trim();
    if (!trimmed) {
      return '';
    }

    const normalized = trimmed.toLowerCase();
    const warehouse = this.warehouseService.getCatalog().find((entry) => {
      const code = entry.warehouseCode.trim().toLowerCase();
      const name = entry.warehouseName.trim().toLowerCase();
      const combined = `${entry.warehouseCode.trim()} ${entry.warehouseName.trim()}`.toLowerCase();
      return code === normalized || name === normalized || combined === normalized;
    });

    return warehouse?.warehouseCode.trim() || trimmed;
  }

  private removeRow(index: number): void {
    this.contentLines.update((rows) => {
      if (rows.length <= 1) {
        return [createEmptyInventoryTransferLine(this.headerForm().fromWarehouse, this.headerForm().toWarehouse)];
      }

      return rows.filter((_, rowIndex) => rowIndex !== index);
    });
  }

  async clearForm(): Promise<void> {
    const result = await this.alertService.confirm('Clear form?', 'This will remove all entered Inventory Transfer Request data.');
    if (!result?.isConfirmed) {
      return;
    }

    this.skipNextDraftSave = true;
    this.formDraftService.clearDraft('misc-inventory-transfer-request');
    this.draftRecovered.set(false);
    this.headerForm.set(createEmptyInventoryTransferHeader());
    this.contentLines.set([createEmptyInventoryTransferLine()]);
    this.itemPickerOpen.set(false);
    this.itemPickerRowIndex.set(null);
  }

  clearSavedCopy(): void {
    this.formDraftService.clearDraft('misc-inventory-transfer-request');
    this.draftRecovered.set(false);
  }

  save(): void {
    if (this.saving()) {
      return;
    }

    const header = this.headerForm();
    if (!header.docDate.trim()) {
      this.alertService.validation('Doc Date is required.');
      return;
    }

    if (!header.taxDate.trim()) {
      this.alertService.validation('Tax Date is required.');
      return;
    }

    if (!header.fromWarehouse.trim()) {
      this.alertService.validation('From Warehouse is required.');
      return;
    }

    if (!header.toWarehouse.trim()) {
      this.alertService.validation('To Warehouse is required.');
      return;
    }

    if (header.fromWarehouse.trim() === header.toWarehouse.trim()) {
      this.alertService.validation('Receipt warehouse cannot be identical to the release warehouse.');
      return;
    }

    const lines = this.contentLines().filter((line) => line.itemCode.trim());
    if (lines.length === 0) {
      this.alertService.validation('At least one line item is required.');
      return;
    }

    const missingQuantity = lines.some((line) => line.quantity == null || line.quantity <= 0);
    if (missingQuantity) {
      this.alertService.validation('Quantity is required for every line item.');
      return;
    }

    const missingWarehouse = lines.some((line) => !line.fromWarehouse.trim() || !line.toWarehouse.trim());
    if (missingWarehouse) {
      this.alertService.validation('From Warehouse and To Warehouse are required for every line item.');
      return;
    }

    const normalizedHeader = {
      ...header,
      fromWarehouse: this.normalizeWarehouseCode(header.fromWarehouse),
      toWarehouse: this.normalizeWarehouseCode(header.toWarehouse),
    };

    const normalizedLines = lines.map((line) => ({
      ...line,
      fromWarehouse: this.normalizeWarehouseCode(line.fromWarehouse),
      toWarehouse: this.normalizeWarehouseCode(line.toWarehouse),
    }));

    const payload = buildCreateInventoryTransferRequestPayload(normalizedHeader, normalizedLines);

    this.saving.set(true);
    this.inventoryTransferService.create(payload).subscribe({
      next: (response) => {
        this.saving.set(false);
        const ok = response?.success === true || response?.status === true;
        if (!ok) {
          void this.alertService.error('Save Failed', formatSapApiFailureMessage(response, 'Inventory transfer request could not be saved.'));
          return;
        }

        this.formDraftService.clearDraft('misc-inventory-transfer-request');
        const message = response?.message?.trim() || (response?.docEntry != null ? `Inventory transfer request created (Doc #${response.docEntry}).` : 'Inventory transfer request was created successfully.');

        void this.alertService.successAndWait('Success', message).then(() => {
          void this.router.navigate(['/miscellaneous/inventory-transfer-request']);
        });
      },
      error: (err: unknown) => {
        this.saving.set(false);
        void this.alertService.error('Save Failed', formatApiErrorMessage(err, 'Could not save inventory transfer request. Make sure the backend is running.'));
      },
    });
  }
}
