import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { CommonModule, DOCUMENT } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ColumnResizeDirective } from '../../../column-resize';
import { PageToolbarComponent } from '../../page-toolbar/page-toolbar';
import { AlertService } from '../../../services/alert.service';
import { formatApiErrorMessage } from '../../../utils/api-error.util';
import { GatePassLayoutService } from '../gate-pass-layout.service';
import { gatePassWarehouseLabel } from '../gate-pass-warehouse.options';
import { compareGatePassListRecords, formatGatePassListCell } from '../gate-pass-list-display.util';
import { IgpService, IgpRecord } from './igp.service';
import { ShellbarSearchService } from '../../../services/shellbar-search.service';
import { connectShellbarSearch } from '../../../utils/shellbar-search-connect.util';
import { TablePaginationComponent } from '../../table-pagination/table-pagination';
import { SystemLogsService } from '../../../services/system-logs.service';

type IgpSortableKey = Exclude<keyof IgpRecord, 'lines' | 'selected'> | 'docQuantity';
type BaseDocumentTypeFilter = '' | 'po' | 'sales-return' | 'stand-alone';

interface ColumnConfig {
  key: IgpSortableKey;
  label: string;
  visible: boolean;
}

@Component({
  selector: 'app-igp',
  standalone: true,
  imports: [CommonModule, FormsModule, ColumnResizeDirective, PageToolbarComponent, TablePaginationComponent],
  templateUrl: './igp.html',
  styleUrl: './igp.css',
})
export class IgpComponent implements OnInit {
  private readonly igpService = inject(IgpService);
  private readonly router = inject(Router);
  private readonly layout = inject(GatePassLayoutService);
  private readonly alertService = inject(AlertService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly shellbarSearch = inject(ShellbarSearchService);
  private readonly document = inject(DOCUMENT);
  private readonly systemLogsService = inject(SystemLogsService);

  readonly warehouseLabel = gatePassWarehouseLabel;
  readonly records = this.igpService.records;
  readonly listLoading = signal(true);

  formatCell(record: IgpRecord, key: IgpSortableKey): string {
    if (key === 'totalQty') {
      return this.formatTotalQuantity(record);
    }

    if (key === 'docQuantity') {
      return String(this.getDocQuantityTotal(record) ?? 'Null');
    }

    return formatGatePassListCell(record[key] as string | number | null | undefined, key);
  }

  private getDocQuantityTotal(record: IgpRecord): number | null {
    const quantities = record.lines
      .map((line) => line.qty)
      .filter((quantity) => Number.isFinite(quantity));
    return quantities.length
      ? quantities.reduce((total, quantity) => total + quantity, 0)
      : null;
  }

  formatTotalQuantity(record: IgpRecord | null): string {
    if (!record) {
      return '—';
    }

    const quantities = record.lines
      .map((line) => line.quantity)
      .filter((quantity): quantity is number => quantity !== null && Number.isFinite(quantity));
    return quantities.length
      ? String(quantities.reduce((total, quantity) => total + quantity, 0))
      : 'Null';
  }

  trackRowId(_index: number, record: IgpRecord): string | number {
    return record.Id ?? record.referenceNo ?? _index;
  }

  ngOnInit(): void {
    connectShellbarSearch(this.shellbarSearch, this.destroyRef, {
      getSearchText: () => this.searchText,
      setSearchText: (value) => { this.searchText = value; },
      onSearchChange: () => this.onSearchChange(),
    });

    this.loadList();
  }

  loadList(): void {
    this.listLoading.set(true);
    this.igpService.fetchInwardGatePasses().subscribe({
      next: () => this.listLoading.set(false),
      error: (error: unknown) => {
        this.listLoading.set(false);
        this.alertService.error(
          'Load Failed',
          formatApiErrorMessage(error, 'Failed to load IGP records.'),
        );
      },
    });
  }

  Math = Math;

  columns: ColumnConfig[] = [
    { key: 'referenceNo', label: 'IGP no.', visible: true },
    { key: 'type', label: 'Type', visible: true },
    { key: 'submittedDate', label: 'Date', visible: true },
    { key: 'businessPartnerName', label: 'Business partner', visible: true },
    { key: 'department', label: 'Department', visible: true },
    { key: 'vehicleNo', label: 'Vehicle no.', visible: true },
    { key: 'location', label: 'Branch', visible: true },
    { key: 'docQuantity', label: 'Doc Quantity', visible: true },
    { key: 'totalQty', label: 'Total qty', visible: true },
    { key: 'status', label: 'Status', visible: true },
  ];

  get visibleColumnCount(): number {
    return this.columns.filter((col) => col.visible).length;
  }

  get rows(): IgpRecord[] {
    return this.records();
  }

  searchText = '';
  baseDocumentTypeFilter: BaseDocumentTypeFilter = '';
  baseDocumentNumberFilter = '';
  sortColumn: IgpSortableKey = 'Id';
  sortDirection: 'asc' | 'desc' = 'desc';
  currentPage = 1;
  pageSize = 10;
  pageSizeOptions: number[] = [5, 10, 20, 50];

  showDialog = false;
  readonly showDetailDialog = signal(false);
  readonly detailLoading = signal(false);
  readonly selectedRow = signal<IgpRecord | null>(null);
  readonly skeletonDetailFields = Array.from({ length: 12 }, (_, index) => index);
  readonly skeletonLineRows = Array.from({ length: 3 }, (_, index) => index);
  readonly skeletonLineColumns = Array.from({ length: 8 }, (_, index) => index);
  activeTab: 'sort' | 'filter' | 'group' = 'filter';

  openDialog(): void {
    this.showDialog = true;
  }

  closeDialog(): void {
    this.showDialog = false;
  }

  viewDetails(record: IgpRecord): void {
    if (!record.Id) {
      this.alertService.warning('View', 'Unable to view this row: missing IGP id.');
      return;
    }

    this.showDetailDialog.set(true);
    this.selectedRow.set(record);
    this.detailLoading.set(true);

    this.igpService.fetchInwardGatePassDetail(record.Id).subscribe({
      next: (detail) => {
        this.selectedRow.set(detail);
        this.detailLoading.set(false);
      },
      error: (error: unknown) => {
        this.selectedRow.set(record);
        this.detailLoading.set(false);
        this.alertService.error(
          'Load Failed',
          formatApiErrorMessage(error, 'Failed to load IGP details.'),
        );
      },
    });
  }

  onUpdate(record: IgpRecord): void {
    if (!record.Id) {
      this.alertService.warning('Update', 'Unable to update this row: missing IGP id.');
      return;
    }

    void this.router.navigate(['/gate-pass/igp/edit', record.Id]);
  }

  async onDelete(record: IgpRecord): Promise<void> {
    const result = await this.alertService.confirm(
      'Delete IGP?',
      `Remove ${record.referenceNo} (${record.businessPartnerName}) from the list?`,
    );
    if (!result.isConfirmed) {
      return;
    }

    if (!record.Id) {
      this.alertService.warning('Delete', 'Unable to delete this row: missing IGP id.');
      return;
    }

    this.igpService.deleteInwardGatePass(record.Id).subscribe({
      next: () => {
        this.igpService.removeIgpRecord(record);
        if (this.paginatedList.length === 0 && this.currentPage > 1) {
          this.currentPage -= 1;
        }
        this.alertService.success('Deleted', 'IGP record removed successfully.');
      },
      error: (error: unknown) => {
        this.alertService.error(
          'Delete Failed',
          formatApiErrorMessage(error, 'Failed to delete IGP record.'),
        );
      },
    });
  }

  closeDetailDialog(): void {
    this.selectedRow.set(null);
    this.showDetailDialog.set(false);
    this.detailLoading.set(false);
  }

  printRecord(record: IgpRecord): void {
    if (!record.Id) {
      this.alertService.warning('Print', 'Unable to print this row: missing IGP id.');
      return;
    }

    const printWindow = this.document.defaultView?.open('', '_blank', 'width=900,height=800');
    if (!printWindow) {
      this.alertService.warning('Print', 'Your browser blocked the print window. Please allow pop-ups and try again.');
      return;
    }

    const content = this.buildPrintableDocument(record);
    printWindow.document.write(content);
    printWindow.document.close();

    printWindow.onload = () => {
      setTimeout(() => {
        printWindow.focus();
        printWindow.print();
        this.systemLogsService.trackExportPrint({
          action: 'PRINT',
          module: 'IGP Gate Pass',
          entity_type: 'InwardGatePass',
          entity_id: record.Id,
          file_name: `igp_${record.Id}.pdf`,
          mime_type: 'application/pdf',
        });
      }, 250);
    };
  }

  buildPrintableDocument(record: IgpRecord): string {
    const headerFields = [
      ['IGP no.', record.referenceNo],
      ['Date', record.submittedDate],
      ['Type', record.type],
      ['Business partner', record.businessPartnerName],
      ['Department', record.department],
      ['Vehicle', record.vehicleNo],
      ['Branch', record.location],
      ['Status', record.status],
      ['Total qty', record.totalQty],
    ];

    const lineItems = (record.lines ?? [])
      .map((line, index) => `
        <tr>
          <td>${index + 1}</td>
          <td>${this.escapeHtml(line.itemCode ?? '—')}</td>
          <td>${this.escapeHtml(line.itemName ?? '—')}</td>
          <td>${this.escapeHtml(line.serialNumbers ?? '—')}</td>
          <td>${this.escapeHtml(line.category ?? '—')}</td>
          <td>${this.escapeHtml(line.packingCondition ?? '—')}</td>
          <td>${this.escapeHtml(line.productQuality ?? '—')}</td>
          <td>${this.escapeHtml(line.qty ?? '—')}</td>
          <td>${this.escapeHtml(line.maximumQuantity ?? '—')}</td>
          <td>${this.escapeHtml(line.remainingQuantity ?? '—')}</td>
          <td>${this.escapeHtml(line.quantity ?? '—')}</td>
          <td>${this.escapeHtml(line.uom ?? '—')}</td>
        </tr>`)
      .join('');

    const remarks = this.escapeHtml(record.remarks ?? '—');

    return `<!doctype html>
      <html lang="en">
      <head>
        <meta charset="utf-8" />
        <title>IGP Print - ${this.escapeHtml(record.referenceNo ?? 'IGP')}</title>
        <style>
          :root { color-scheme: light; }
          body { font-family: Arial, sans-serif; margin: 0; padding: 24px; background: #fff; color: #1d2d3e; }
          .print-shell { max-width: 900px; margin: 0 auto; border: 1px solid #dbe4ee; border-radius: 14px; overflow: hidden; box-shadow: 0 12px 28px rgba(0,0,0,0.08); }
          .print-header { background: linear-gradient(135deg, #0a6ed1, #004d9f); color: #fff; padding: 24px 28px; }
          .print-header h1 { margin: 0 0 6px; font-size: 24px; }
          .print-header p { margin: 0; opacity: 0.92; }
          .print-body { padding: 24px 28px 28px; }
          .print-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px 18px; margin-bottom: 22px; }
          .print-field { background: #f7f9fc; border: 1px solid #e7edf4; border-radius: 8px; padding: 10px 12px; }
          .print-field strong { display: block; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #5d6874; margin-bottom: 4px; }
          .print-field span { font-size: 14px; color: #17212b; }
          .print-section { margin-top: 18px; }
          .print-section h2 { font-size: 15px; margin: 0 0 10px; color: #0a6ed1; border-bottom: 2px solid #eef5ff; padding-bottom: 6px; }
          table { width: 100%; border-collapse: collapse; font-size: 13px; }
          th, td { border: 1px solid #e5eaf0; padding: 8px 10px; text-align: left; }
          th { background: #f3f7fb; color: #3c4858; font-weight: 700; }
          .remarks-box { background: #f9fbfe; border: 1px solid #e7edf4; border-radius: 8px; padding: 12px; color: #394651; line-height: 1.5; }
          @page { margin: 10mm; size: auto; }
          @media print { body { padding: 0; } .print-shell { box-shadow: none; border-color: #b9c4cf; } }
        </style>
      </head>
      <body>
        <div class="print-shell">
          <div class="print-header">
            <h1>Inward Gate Pass</h1>
            <p>Posted line printout for ${this.escapeHtml(record.referenceNo ?? 'IGP')}</p>
          </div>
          <div class="print-body">
            <div class="print-grid">
              ${headerFields.map(([label, value]) => `
                <div class="print-field">
                  <strong>${this.escapeHtml(label)}</strong>
                  <span>${this.escapeHtml(value ?? '—')}</span>
                </div>`).join('')}
            </div>
            <div class="print-section">
              <h2>Remarks</h2>
              <div class="remarks-box">${remarks}</div>
            </div>
            <div class="print-section">
              <h2>Line items</h2>
              <table>
                <thead>
                  <tr>
                    <th>Sr.#</th>
                    <th>Item code</th>
                    <th>Item name</th>
                    <th>Batch #</th>
                    <th>Category</th>
                    <th>Packing</th>
                    <th>Quality</th>
                    <th>Doc Quantity</th>
                    <th>Maximum Quantity</th>
                    <th>Remaining Quantity</th>
                    <th>Quantity</th>
                    <th>UOM</th>
                  </tr>
                </thead>
                <tbody>${lineItems || '<tr><td colspan="12">No line items available.</td></tr>'}</tbody>
              </table>
            </div>
          </div>
        </div>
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

  private escapeHtml(value: unknown): string {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  formatDetail(value: string | number | null | undefined): string {
    if (value === null || value === undefined || value === '' || value === '—') {
      return '—';
    }
    return String(value);
  }

  toggleAll(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.filteredList.forEach((s) => (s.selected = checked));
  }

  isAllSelected(): boolean {
    return this.filteredList.length > 0 && this.filteredList.every((s) => s.selected);
  }

  getSelectedCount(): number {
    return this.rows.filter((x) => x.selected).length;
  }

  get filteredList(): IgpRecord[] {
    let list = [...this.rows];

    if (this.baseDocumentTypeFilter) {
      list = list.filter((item) => this.getBaseDocumentType(item.type) === this.baseDocumentTypeFilter);
    }

    const baseDocumentNumber = this.baseDocumentNumberFilter.trim().toLowerCase();
    if (baseDocumentNumber && this.baseDocumentTypeFilter !== 'stand-alone') {
      list = list.filter((item) => item.baseDocNo.trim().toLowerCase() === baseDocumentNumber);
    }

    if (this.searchText) {
      const search = this.searchText.toLowerCase();
      list = list.filter((item) => {
        const hay = [
          item.title,
          item.department,
          item.referenceNo,
          item.status,
          item.type,
          item.businessPartnerName,
          item.businessPartnerCode,
          item.baseDocNo,
          item.vehicleNo,
          item.location,
          String(item.Id),
          String(item.totalQty ?? ''),
          String(this.getDocQuantityTotal(item) ?? ''),
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(search);
      });
    }

    if (this.sortColumn === 'docQuantity') {
      const factor = this.sortDirection === 'asc' ? 1 : -1;
      list.sort((a, b) =>
        ((this.getDocQuantityTotal(a) ?? 0) - (this.getDocQuantityTotal(b) ?? 0)) * factor,
      );
    } else {
      list.sort((a, b) => compareGatePassListRecords(a, b, this.sortColumn, this.sortDirection));
    }

    return list;
  }

  private getBaseDocumentType(type: string): Exclude<BaseDocumentTypeFilter, ''> | null {
    const normalizedType = type.toLowerCase().replace(/[^a-z]/g, '');
    if (normalizedType === 'po' || normalizedType === 'purchaseorder') {
      return 'po';
    }
    if (normalizedType === 'salesreturn' || normalizedType === 'salesreturnrequest') {
      return 'sales-return';
    }
    if (normalizedType === 'standalone' || normalizedType === 'standalonedocuments') {
      return 'stand-alone';
    }
    return null;
  }

  onBaseDocumentFilterChange(): void {
    this.currentPage = 1;
  }

  get paginatedList(): IgpRecord[] {
    const start = (this.currentPage - 1) * this.pageSize;
    return this.filteredList.slice(start, start + this.pageSize);
  }

  get totalPages(): number {
    return Math.ceil(this.filteredList.length / this.pageSize);
  }

  onSearchChange(): void {
    this.shellbarSearch.syncQuery(this.searchText);
    this.currentPage = 1;
  }

  sortData(column: IgpSortableKey): void {
    if (this.sortColumn === column) {
      this.sortDirection = this.sortDirection === 'asc' ? 'desc' : 'asc';
    } else {
      this.sortColumn = column;
      this.sortDirection = 'asc';
    }
  }

  setPage(page: number): void {
    if (page >= 1 && page <= this.totalPages) {
      this.currentPage = page;
    }
  }

  onPageSizeChange(pageSize: number): void {
    this.pageSize = pageSize;
    this.currentPage = 1;
  }

  createNew(): void {
    void this.router.navigateByUrl('/gate-pass/igp/create');
  }

  toggleSidebar(): void {
    this.layout.toggleSidebar();
  }
}
