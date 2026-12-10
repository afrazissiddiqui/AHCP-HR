import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { finalize } from 'rxjs';
import { AlertService } from '../../../services/alert.service';
import { OitmItemsService } from '../../../services/oitm-items.service';
import {
  CrushedRisenConsumptionDetail,
  CrushedRisenConsumptionDetailLine,
  CrushedRisenConsumptionRecord,
  CrushedRisenConsumptionService,
  CrushedRisenConsumptionUpdatePayload,
} from '../../../services/crushed-risen-consumption.service';
import { ReceiptFromProductionService } from '../../miscellaneous/receipt-from-production/receipt-from-production.service';
import { formatApiErrorMessage } from '../../../utils/api-error.util';
import { formatBranchNameForDisplay } from '../../../utils/branch-name.util';
import { displayDateSlash } from '../../../utils/date-format.util';
import { MiscellaneousLayoutService } from '../../miscellaneous/miscellaneous-layout.service';
import { TablePaginationComponent } from '../../table-pagination/table-pagination';

@Component({
  selector: 'app-crushed-risen-consumption-list',
  imports: [CommonModule, FormsModule, TablePaginationComponent],
  templateUrl: './crushed-risen-consumption-list.html',
  styleUrls: [
    '../../miscellaneous/miscellaneous-list.css',
    '../../miscellaneous/miscellaneous-form.css',
    '../../sample-inspection-request/sample-inspection-request.css',
    './crushed-risen-consumption-list.css',
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CrushedRisenConsumptionListComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly consumptionService = inject(CrushedRisenConsumptionService);
  private readonly alertService = inject(AlertService);
  private readonly oitmItemsService = inject(OitmItemsService);
  private readonly receiptFromProductionService = inject(ReceiptFromProductionService);
  protected readonly layout = inject(MiscellaneousLayoutService);

  readonly records = signal<CrushedRisenConsumptionRecord[]>([]);
  readonly searchText = signal('');
  readonly selectedBranch = signal('');
  readonly currentPage = signal(1);
  readonly pageSize = signal(10);
  readonly pageSizeOptions = [5, 10, 20, 50];
  readonly branchOptions = computed(() =>
    [...new Set(this.records().map((record) => formatBranchNameForDisplay(record.branch)).filter(Boolean))].sort(
      (a, b) => a.localeCompare(b),
    ),
  );
  readonly filteredRecords = computed(() => {
    const term = this.searchText().trim().toLowerCase();
    const branch = this.selectedBranch();

    return this.records().filter((record) => {
      const matchesBranch = !branch || formatBranchNameForDisplay(record.branch) === branch;
      const matchesSearch =
        !term ||
        [
          record.documentNumberFromProduction,
          record.itemNameFromProduction,
          record.itemCodeFromProduction,
          record.crcNumber,
          record.status,
        ].some((value) => value.toLowerCase().includes(term));
      return matchesBranch && matchesSearch;
    });
  });
  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.filteredRecords().length / this.pageSize())));
  readonly paginatedRecords = computed(() => {
    const start = (this.currentPage() - 1) * this.pageSize();
    return this.filteredRecords().slice(start, start + this.pageSize());
  });
  readonly loading = signal(false);
  readonly detail = signal<CrushedRisenConsumptionDetail | null>(null);
  readonly detailLoading = signal(false);
  readonly deletingId = signal<number | null>(null);
  readonly detailEditing = signal(false);
  readonly updating = signal(false);
  readonly displayDateSlash = displayDateSlash;
  readonly machineOptions = computed(() =>
    this.oitmItemsService.getCatalog().filter((item) => item.fetchPro?.trim() === 'Y'),
  );

  ngOnInit(): void {
    this.loadRecords();
    this.oitmItemsService.ensureLoaded().subscribe({
      error: (error: unknown) => {
        void this.alertService.error(
          'Load Failed',
          formatApiErrorMessage(error, 'Failed to load machine items.'),
        );
      },
    });
  }

  loadRecords(): void {
    this.loading.set(true);
    this.consumptionService
      .fetchRecords()
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (records) => {
          this.records.set(records);
          this.loadMissingBranches(records);
          this.currentPage.set(1);
        },
        error: (error: unknown) => {
          this.records.set([]);
          this.currentPage.set(1);
          void this.alertService.error(
            'Load Failed',
            formatApiErrorMessage(error, 'Failed to load Crushed Risen Consumption records.'),
          );
        },
      });
  }

  private loadMissingBranches(records: CrushedRisenConsumptionRecord[]): void {
      if (!records.some((record) => !record.branch.trim())) {
        return;
      }

      this.receiptFromProductionService.listProductionOrders().subscribe({
        next: (orders) => {
          const branchesByDocumentNumber = new Map<string, string>(
            orders.map((order) => [order.docNum.trim().toLowerCase(), order.branch] as const),
          );
          this.records.update((currentRecords) =>
            currentRecords.map((record) => ({
              ...record,
              branch:
                record.branch ||
                branchesByDocumentNumber.get(record.documentNumberFromProduction.trim().toLowerCase()) ||
                '',
            })),
          );
        },
        error: (error: unknown) => {
          void this.alertService.error(
            'Load Failed',
            formatApiErrorMessage(error, 'Failed to load production order branches.'),
          );
        },
      });
  }

  viewRecord(record: CrushedRisenConsumptionRecord): void {
    this.loadRecordDetail(record, false);
  }

  printRecord(record: CrushedRisenConsumptionDetail): void {
    const printWindow = window.open('', '_blank', 'width=1000,height=800');
    if (!printWindow) {
      this.alertService.warning('Print', 'Your browser blocked the print window. Please allow pop-ups and try again.');
      return;
    }

    printWindow.document.open();
    printWindow.document.write(this.buildPrintDocument(record));
    printWindow.document.close();
    printWindow.focus();
    printWindow.setTimeout(() => {
      printWindow.focus();
      printWindow.print();
    }, 250);
  }

  private buildPrintDocument(record: CrushedRisenConsumptionDetail): string {
    const escapeHtml = (value: string | number | null | undefined): string =>
      String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
    const displayValue = (value: string | number | null | undefined): string =>
      value === null || value === undefined || String(value).trim() === ''
        ? '—'
        : escapeHtml(value);
    const updatedAt = [this.displayDateSlash(record.updateDate), record.updateTime]
      .filter(Boolean)
      .join(' ');
    const detailRows = [
      ['CRC Number', record.crcNumber],
      ['Document Number of From Production', record.documentNumberFromProduction],
      ['Doc Entry of Product', record.productDocEntry],
      ['Item Name From Production', record.itemNameFromProduction],
      ['Item Code From Production', record.itemCodeFromProduction],
      ['Status', record.status],
      ['User Signed', record.signedUser],
      ['Remark', record.remark],
      ['Create Date', this.displayDateSlash(record.createDate)],
      ['Create Time', record.createTime],
      ['Update Date / Time', updatedAt],
      ['SAP Document', `${record.sapDocNum} (${record.sapDocEntry})`],
    ].map(([label, value]) =>
      `<div class="detail"><strong>${escapeHtml(label)}</strong>${displayValue(value)}</div>`,
    ).join('');
    const lineRows = record.lines.map((line, index) =>
      `<tr><td>${index + 1}</td><td>${displayValue(line.machineId)}</td><td>${displayValue(line.machineName)}</td><td>${displayValue(line.moldNumber)}</td><td>${displayValue(line.cavityNumber)}</td><td>${displayValue(line.employeeShift)}</td><td>${displayValue(line.crushedRisenConsumption)}</td></tr>`,
    ).join('');

    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Crushed Risen Consumption ${escapeHtml(record.crcNumber)}</title>
  <style>
    body { color: #172b4d; font: 12px Arial, sans-serif; margin: 24px; }
    h1 { font-size: 20px; margin: 0 0 18px; }
    h2 { font-size: 15px; margin: 24px 0 10px; }
    .details { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
    .detail { border-bottom: 1px solid #d8dee8; padding: 6px 0; }
    .detail strong { color: #53647b; display: block; font-size: 10px; margin-bottom: 4px; }
    table { border-collapse: collapse; font-size: 10px; width: 100%; }
    th, td { border: 1px solid #cbd5e1; padding: 6px; text-align: left; vertical-align: top; }
    th { background: #eef3fb; }
    @media print { body { margin: 12mm; } }
  </style>
</head>
<body>
  <h1>Crushed Risen Consumption</h1>
  <div class="details">${detailRows}</div>
  <h2>Consumption Lines (${record.lines.length})</h2>
  <table>
    <thead><tr><th>Sr. No</th><th>Machine ID</th><th>Machine Name</th><th>Mold Number</th><th>Cavity Number</th><th>Employee Shift</th><th>Crushed Risen Consumption</th></tr></thead>
    <tbody>${lineRows || '<tr><td colspan="7">No consumption lines</td></tr>'}</tbody>
  </table>
</body>
</html>`;
  }

  editRecord(record: CrushedRisenConsumptionRecord): void {
    void this.router.navigateByUrl(`/miscellaneous/crushed-risen-consumption/edit/${record.id}`);
  }

  private loadRecordDetail(record: CrushedRisenConsumptionRecord, editing: boolean): void {
    this.detail.set(null);
    this.detailEditing.set(false);
    this.detailLoading.set(true);
    this.consumptionService
      .fetchRecordDetail(record.id)
      .pipe(finalize(() => this.detailLoading.set(false)))
      .subscribe({
        next: (detail) => {
          this.detail.set(detail);
          this.detailEditing.set(editing);
        },
        error: (error: unknown) => {
          void this.alertService.error(
            'Load Failed',
            formatApiErrorMessage(error, 'Failed to load Crushed Risen Consumption details.'),
          );
        },
      });
  }

  updateDetailField(field: 'remark' | 'status', value: string): void {
    this.detail.update((detail) => (detail ? { ...detail, [field]: value } : detail));
  }

  setPage(page: number): void {
    if (page >= 1 && page <= this.totalPages()) {
      this.currentPage.set(page);
    }
  }

  onPageSizeChange(pageSize: number): void {
    this.pageSize.set(pageSize);
    this.currentPage.set(1);
  }

  onSearchChange(value: string): void {
    this.searchText.set(value);
    this.currentPage.set(1);
  }

  onBranchChange(value: string): void {
    this.selectedBranch.set(value);
    this.currentPage.set(1);
  }

  updateDetailLine(
    index: number,
    field: keyof CrushedRisenConsumptionDetailLine,
    value: string | number | null,
  ): void {
    this.detail.update((detail) =>
      detail
        ? {
            ...detail,
            lines: detail.lines.map((line, lineIndex) => {
              if (lineIndex !== index) {
                return line;
              }
              if (field === 'machineId' && typeof value === 'string') {
                const machine = this.findMachineById(value);
                return {
                  ...line,
                  machineId: value,
                  machineName: machine?.itemName ?? '',
                  cavityNumber: machine?.cavityNumber ?? '',
                };
              }
              if (field === 'machineName' && typeof value === 'string') {
                const machine = this.findMachineByName(value);
                return {
                  ...line,
                  machineName: value,
                  machineId: machine?.itemCode ?? '',
                  cavityNumber: machine?.cavityNumber ?? '',
                };
              }
              return { ...line, [field]: value };
            }),
          }
        : detail,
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

  addDetailLine(): void {
    this.detail.update((detail) =>
      detail
        ? {
            ...detail,
            lines: [
              ...detail.lines,
              {
                machineId: '',
                machineName: '',
                moldNumber: '',
                cavityNumber: '',
                employeeShift: '',
                crushedRisenConsumption: null,
              },
            ],
          }
        : detail,
    );
  }

  deleteDetailLine(index: number): void {
    this.detail.update((detail) =>
      detail
        ? { ...detail, lines: detail.lines.filter((_, lineIndex) => lineIndex !== index) }
        : detail,
    );
  }

  cancelDetailEdit(): void {
    const record = this.detail();
    if (record) {
      this.viewRecord(record);
    }
  }

  saveDetailChanges(): void {
    const detail = this.detail();
    if (!detail || this.updating()) {
      return;
    }

    const payload: CrushedRisenConsumptionUpdatePayload = {
      remark: detail.remark.trim(),
      status: detail.status.trim(),
      lines: detail.lines.map((line) => ({
        machineId: line.machineId.trim(),
        machineName: line.machineName.trim(),
        moldNumber: line.moldNumber.trim(),
        cavityNumber: line.cavityNumber.trim(),
        employeeShift: line.employeeShift.trim(),
        crushedRisenConsumption: line.crushedRisenConsumption,
      })),
    };

    this.updating.set(true);
    this.consumptionService
      .updateRecord(detail.id, payload)
      .pipe(finalize(() => this.updating.set(false)))
      .subscribe({
        next: () => {
          this.detail.update((current) =>
            current
              ? { ...current, remark: payload.remark, status: payload.status, lines: payload.lines }
              : current,
          );
          this.records.update((records) =>
            records.map((record) =>
              record.id === detail.id ? { ...record, status: payload.status } : record,
            ),
          );
          this.detailEditing.set(false);
          void this.alertService.success('Updated', 'Crushed Risen Consumption updated successfully.');
        },
        error: (error: unknown) => {
          void this.alertService.error(
            'Update Failed',
            formatApiErrorMessage(error, 'Failed to update Crushed Risen Consumption.'),
          );
        },
      });
  }

  closeDetail(): void {
    if (this.updating()) {
      return;
    }
    this.detail.set(null);
    this.detailEditing.set(false);
  }

  async deleteRecord(record: CrushedRisenConsumptionRecord): Promise<void> {
    if (this.deletingId() !== null) {
      return;
    }

    const result = await this.alertService.confirm(
      'Delete Crushed Risen Consumption?',
      `Delete the record for production document ${record.documentNumberFromProduction}?`,
    );
    if (!result.isConfirmed) {
      return;
    }

    this.deletingId.set(record.id);
    this.consumptionService
      .deleteRecord(record.id)
      .pipe(finalize(() => this.deletingId.set(null)))
      .subscribe({
        next: () => {
          const records = this.records().filter((item) => item.id !== record.id);
          this.records.set(records);
          this.currentPage.set(Math.min(this.currentPage(), Math.max(1, Math.ceil(records.length / this.pageSize()))));
          if (this.detail()?.id === record.id) {
            this.closeDetail();
          }
          void this.alertService.success('Deleted', 'Crushed Risen Consumption record deleted successfully.');
        },
        error: (error: unknown) => {
          void this.alertService.error(
            'Delete Failed',
            formatApiErrorMessage(error, 'Failed to delete Crushed Risen Consumption record.'),
          );
        },
      });
  }

  addRecord(): void {
    void this.router.navigateByUrl('/miscellaneous/crushed-risen-consumption/create');
  }
}
