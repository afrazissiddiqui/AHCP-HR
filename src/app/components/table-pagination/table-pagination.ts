import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { buildCompactPageNumbers } from '../../utils/pagination.util';

type PageItem = number | 'ellipsis';

@Component({
  selector: 'app-table-pagination',
  templateUrl: './table-pagination.html',
  styleUrl: './table-pagination.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TablePaginationComponent {
  readonly currentPage = input.required<number>();
  readonly pageSize = input.required<number>();
  readonly totalItems = input.required<number>();
  readonly totalPagesOverride = input<number | undefined>(undefined);
  readonly pageSizeOptions = input<number[]>([5, 10, 20, 50]);
  readonly disabled = input(false);

  readonly pageChange = output<number>();
  readonly pageSizeChange = output<number>();

  readonly totalPages = computed(() =>
    Math.max(1, this.totalPagesOverride() ?? Math.ceil(this.totalItems() / this.pageSize())),
  );
  readonly pages = computed<PageItem[]>(() => {
    const pageNumbers = buildCompactPageNumbers(this.totalPages(), this.currentPage());
    const items: PageItem[] = [];

    pageNumbers.forEach((page, index) => {
      const previousPage = pageNumbers[index - 1];
      if (previousPage !== undefined && page - previousPage > 1) {
        items.push('ellipsis');
      }
      items.push(page);
    });

    return items;
  });
  readonly rangeStart = computed(() =>
    this.totalItems() === 0 ? 0 : (this.currentPage() - 1) * this.pageSize() + 1,
  );
  readonly rangeEnd = computed(() => Math.min(this.currentPage() * this.pageSize(), this.totalItems()));

  selectPage(page: number): void {
    this.pageChange.emit(page);
  }

  selectPageSize(event: Event): void {
    const select = event.currentTarget;
    if (!(select instanceof HTMLSelectElement)) {
      return;
    }

    const pageSize = Number(select.value);
    if (this.pageSizeOptions().includes(pageSize)) {
      this.pageSizeChange.emit(pageSize);
    }
  }
}
