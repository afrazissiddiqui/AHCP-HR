import { CommonModule } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import * as QRCode from 'qrcode';
import { formatBranchNameForDisplay } from '../../../utils/branch-name.util';
import { AlertService } from '../../../services/alert.service';
import { MiscellaneousLayoutService } from '../miscellaneous-layout.service';
import { ReceiptFromProductionListItem, ReceiptFromProductionService } from './receipt-from-production.service';
import { TablePaginationComponent } from '../../table-pagination/table-pagination';

interface ReceiptFromProductionColumn {
  key: 'docNum' | 'taxDate' | 'warehouse' | 'batch' | 'branch' | 'itemCount' | 'status';
  label: string;
  visible: boolean;
}

function localDateString(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

@Component({
  selector: 'app-receipt-from-production',
  standalone: true,
  imports: [CommonModule, FormsModule, TablePaginationComponent],
  templateUrl: './receipt-from-production.html',
  styleUrls: [
    '../miscellaneous-list.css',
    '../../sample-inspection-request/sample-inspection-request.css',
    './receipt-from-production.css',
  ],
})
export class ReceiptFromProduction implements OnInit {
  private readonly router = inject(Router);
  private readonly receiptService = inject(ReceiptFromProductionService);
  private readonly alertService = inject(AlertService);
  protected readonly layout = inject(MiscellaneousLayoutService);

  readonly searchText = signal('');
  readonly selectedBranch = signal('');
  readonly fromDate = signal(localDateString(new Date()));
  readonly toDate = signal(localDateString(new Date()));
  readonly currentPage = signal(1);
  readonly showDialog = signal(false);
  readonly loading = signal(false);
  readonly loadError = signal<string | null>(null);
  readonly showDetailDialog = signal(false);
  readonly selectedRow = signal<ReceiptFromProductionListItem | null>(null);
  readonly branchNameForDisplay = formatBranchNameForDisplay;
  readonly rows = signal<ReceiptFromProductionListItem[]>([]);
  readonly branchOptions = computed(() =>
    [...new Set(this.rows().map((row) => this.branchNameForDisplay(row.branch)).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b),
    ),
  );
  readonly columns = signal<ReceiptFromProductionColumn[]>([
    { key: 'docNum', label: 'Receipt No', visible: true },
    { key: 'taxDate', label: 'Posting Date', visible: true },
    { key: 'warehouse', label: 'Warehouse', visible: true },
    { key: 'batch', label: 'Batch', visible: true },
    { key: 'branch', label: 'Branch', visible: true },
    { key: 'itemCount', label: 'Items', visible: true },
    { key: 'status', label: 'Status', visible: true },
  ]);

  readonly filteredRows = computed(() => {
    const term = this.searchText().trim().toLowerCase();
    const branch = this.selectedBranch();

    return this.rows().filter((row) => {
      const matchesBranch = !branch || this.branchNameForDisplay(row.branch) === branch;
      const matchesSearch =
        !term ||
        row.docNum.toLowerCase().includes(term) ||
        row.warehouse.toLowerCase().includes(term) ||
        this.batchNumbersForDisplay(row).toLowerCase().includes(term) ||
        row.branch.toLowerCase().includes(term) ||
        row.status.toLowerCase().includes(term);
      return matchesBranch && matchesSearch;
    });
  });

  readonly pageSize = signal(10);
  readonly pageSizeOptions = [5, 10, 20, 50];
  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.filteredRows().length / this.pageSize())));
  readonly paginatedRows = computed(() => {
    const start = (this.currentPage() - 1) * this.pageSize();
    return this.filteredRows().slice(start, start + this.pageSize());
  });
  ngOnInit(): void {
    this.loadRows();
  }

  onAddNewReceipt(): void {
    void this.router.navigate(['/miscellaneous/receipt-from-production/create']);
  }

  toggleSidebar(): void {
    this.layout.toggleSidebar();
  }

  onSearchChange(value: string): void {
    this.searchText.set(value);
    this.currentPage.set(1);
  }

  onBranchChange(value: string): void {
    this.selectedBranch.set(value);
    this.currentPage.set(1);
  }

  applyDateRange(): void {
    if (!this.isDateRangeValid()) {
      this.alertService.warning('Invalid Date Range', 'Choose a valid from date and to date.');
      return;
    }

    this.currentPage.set(1);
    this.loadRows();
  }

  private isDateRangeValid(): boolean {
    const fromDate = this.fromDate().trim();
    const toDate = this.toDate().trim();
    return Boolean(fromDate && toDate && fromDate <= toDate);
  }

  openDialog(): void {
    this.showDialog.set(true);
  }

  closeDialog(): void {
    this.showDialog.set(false);
  }

  isColumnVisible(key: ReceiptFromProductionColumn['key']): boolean {
    return this.columns().find((column) => column.key === key)?.visible !== false;
  }

  toggleColumnVisibility(key: ReceiptFromProductionColumn['key'], visible: boolean): void {
    this.columns.update((columns) => columns.map((column) => (column.key === key ? { ...column, visible } : column)));
  }

  batchNumbersForDisplay(row: ReceiptFromProductionListItem): string {
    return [...new Set(row.items.map((item) => item.batchNumber.trim()).filter(Boolean))].join(', ');
  }

  viewDetails(row: ReceiptFromProductionListItem): void {
    this.selectedRow.set(row);
    this.showDetailDialog.set(true);
  }

  async printRecord(row: ReceiptFromProductionListItem): Promise<void> {
    if (row.items.length === 0) {
      this.alertService.warning('Print', 'No receipt line items are available to print.');
      return;
    }

    const printWindow = window.open('', '_blank', 'width=500,height=500');
    if (!printWindow) {
      this.alertService.warning('Print', 'Your browser blocked the print window. Please allow pop-ups and try again.');
      return;
    }

    try {
      const printDocument = await this.buildReceiptPrintDocument(row);
      printWindow.document.open();
      printWindow.document.write(printDocument);
      printWindow.document.close();
    } catch (error) {
      printWindow.close();
      this.alertService.error('Print', 'Could not generate the production sticker QR codes.');
    }
  }

  private async buildReceiptPrintDocument(row: ReceiptFromProductionListItem): Promise<string> {
    const escapeHtml = (value: string | number | null | undefined): string =>
      String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
    const displayValue = (value: string | number | null | undefined): string =>
      escapeHtml(value === null || value === undefined || value === '' ? '—' : value);
    const machineCode = this.extractMachineCodeForPrint(row.machineName);
    const stickers = (await Promise.all(row.items.map(async (item, index) => {
      const stickerId = item.batchNumber || `P-${row.docNum}-${String(index + 1).padStart(3, '0')}`;
      const productionDate = item.manufacturingDate || row.docDate;
      const qrCode = await QRCode.toDataURL(JSON.stringify({
        stickerId,
        receiptNumber: row.docNum,
        docEntry: row.docEntry,
        lineNumber: item.lineNum || String(index + 1),
        itemCode: item.itemCode,
        productDescription: item.itemDescription,
        colour: item.itemColor,
        material: item.material,
        machine: machineCode,
        productionDate,
        productionTime: row.productionTime,
        shift: row.shift,
        quantity: item.quantity,
        batchNumber: item.batchNumber,
        bestBefore: item.expiryDate || row.docDueDate,
      }), { errorCorrectionLevel: 'M', margin: 1, width: 480 });

      return `
        <section class="sticker">
          <header class="sticker-heading"><span></span><h1>PRODUCTION STICKER</h1><span></span></header>
          <div class="sticker-topline">
            <div class="sticker-code"><label>Batch / Sticker ID</label><strong>${escapeHtml(stickerId)}</strong></div>
            <div class="sticker-qr"><img src="${qrCode}" alt="QR code for ${escapeHtml(stickerId)}"></div>
          </div>
          <div class="sticker-content">
            <div class="sticker-details">
              <div class="sticker-field"><label>Product Description</label><strong>${displayValue(item.itemDescription || item.itemCode)}</strong></div>
              <div class="sticker-field"><label>Colour</label><strong>${displayValue(item.itemColor)}</strong></div>
              <div class="sticker-field"><label>Machine</label><strong>${displayValue(machineCode)}</strong></div>
              <div class="sticker-field"><label>Item Gram</label><strong>${displayValue(item.material)}</strong></div>
              <div class="sticker-field"><label>Production Date</label><strong>${displayValue(this.formatStickerDate(productionDate))}</strong></div>
              <div class="sticker-field"><label>Shift</label><strong>${displayValue(row.shift)}</strong></div>
              <div class="sticker-field"><label>Quantity (PCS)</label><strong>${displayValue(item.quantity.toLocaleString('en-US', { maximumFractionDigits: 2 }))}</strong></div>
              <div class="sticker-field"><label>Best Before</label><strong>${displayValue(this.formatStickerDate(item.expiryDate))}</strong></div>
            </div>
          </div>
        </section>`;
    }))).join('');

    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Production Stickers #${escapeHtml(row.docNum)}</title>
  <style>
    @page { size: 4in 4in; margin: 0; }
    * { box-sizing: border-box; }
    html, body { color: #111; font: 7pt Arial, sans-serif; margin: 0; }
    .print-toolbar { background: #f3f4f6; padding: 12px; text-align: center; }
    .print-toolbar button { background: #1d4ed8; border: 0; border-radius: 6px; color: #fff; cursor: pointer; font: 600 14px Arial, sans-serif; min-height: 44px; padding: 10px 24px; }
    .sticker { border: 1px solid #111; border-radius: 0.1in; display: flex; flex-direction: column; height: 4in; padding: 0.12in; page-break-after: always; width: 4in; }
    .sticker:last-child { page-break-after: auto; }
    .sticker-heading { align-items: center; display: flex; gap: 0.12in; justify-content: center; margin-bottom: 0.12in; }
    .sticker-heading span { background: #111; height: 1px; flex: 1; }
    .sticker-heading h1 { font-size: 10pt; margin: 0; white-space: nowrap; }
    .sticker-topline { align-items: stretch; display: grid; gap: 0.1in; grid-template-columns: minmax(0, 1fr) 1.65in; margin-bottom: 0.1in; min-height: 1.65in; width: 100%; }
    .sticker-code { align-items: flex-start; border: 1px solid #111; border-radius: 0.08in; display: flex; flex-direction: column; justify-content: center; min-width: 0; overflow-wrap: anywhere; padding: 0.12in; text-align: left; }
    .sticker-code label { color: #444; font-size: 6.5pt; margin-bottom: 0.08in; }
    .sticker-code strong { font-size: 14pt; line-height: 1.15; overflow-wrap: anywhere; }
    .sticker-content { display: flex; flex: 1; min-height: 0; width: 100%; }
    .sticker-details { border: 1px solid #111; border-radius: 0.08in; display: grid; flex: 1; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: repeat(4, minmax(0, 1fr)); min-height: 0; overflow: hidden; width: 100%; }
    .sticker-field { border-bottom: 1px solid #777; display: flex; flex-direction: column; justify-content: center; min-width: 0; padding: 0.06in 0.1in; overflow-wrap: anywhere; }
    .sticker-field:nth-child(odd) { border-right: 1px solid #777; }
    .sticker-field:nth-last-child(-n + 2) { border-bottom: 0; }
    .sticker-field label { display: block; font-size: 6.5pt; margin-bottom: 0.035in; }
    .sticker-field strong { display: block; font-size: 8pt; line-height: 1.12; }
    .sticker-qr { align-items: center; border: 1px solid #111; border-radius: 0.08in; display: flex; justify-content: center; min-width: 0; padding: 0.04in; }
    .sticker-qr img { display: block; height: 1.5in; image-rendering: pixelated; max-height: 100%; max-width: 100%; object-fit: contain; width: 1.5in; }
    @media print {
      .print-toolbar { display: none; }
      body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  </style>
</head>
<body>
  <div class="print-toolbar"><button type="button" onclick="window.print()">Print stickers</button></div>
  ${stickers}
  <script>
    window.onload = function () {
      setTimeout(function () {
        window.focus();
        window.print();
      }, 250);
    };
  </script>
</body>
</html>`;
  }

  private formatStickerDate(value: string): string {
    const date = value.split('T')[0];
    const match = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return match ? `${match[3]}-${match[2]}-${match[1]}` : value;
  }

  private formatStickerTime(value: string): string {
    const match = value.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (!match) {
      return value;
    }

    const hour = Number(match[1]);
    return `${String(hour % 12 || 12).padStart(2, '0')}:${match[2]} ${hour >= 12 ? 'PM' : 'AM'}`;
  }

  closeDetailDialog(): void {
    this.selectedRow.set(null);
    this.showDetailDialog.set(false);
  }

  setPage(page: number): void {
    if (page < 1 || page > this.totalPages()) {
      return;
    }
    this.currentPage.set(page);
  }

  onPageSizeChange(pageSize: number): void {
    this.pageSize.set(pageSize);
    this.currentPage.set(1);
  }

  statusLabel(status: string): string {
    return status === 'C' ? 'Close' : 'Open';
  }

  isClosed(status: string): boolean {
    return status === 'C';
  }

  formatAmount(value: number): string {
    return value.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  private extractMachineCodeForPrint(machineName: string | undefined): string {
    const name = machineName?.trim();
    if (!name) {
      return '';
    }

    return name.match(/^([A-Za-z]+\d+)(?=\s*(?:-|,))/)?.[1]
      ?? name.match(/^([A-Za-z]+-\d+)(?=\s*(?:,|$))/)?.[1]
      ?? name.match(/^([^,\s]+)(?=\s*,)/)?.[1]
      ?? name;
  }

  loadRows(): void {
    if (!this.isDateRangeValid()) {
      this.loadError.set('Choose a valid from date and to date before loading records.');
      return;
    }

    this.loading.set(true);
    this.loadError.set(null);

    this.receiptService.list(this.fromDate().trim(), this.toDate().trim()).subscribe({
      next: (rows) => {
        this.rows.set(rows);
        this.currentPage.set(1);
        this.loading.set(false);
      },
      error: () => {
        this.rows.set([]);
        this.currentPage.set(1);
        this.loading.set(false);
        this.loadError.set('Could not load receipt from production records.');
      },
    });
  }
}
