import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PageToolbarComponent } from '../../../page-toolbar/page-toolbar';
import { SidebarComponent, SidebarItem, SidebarSection } from '../../../sidebar/sidebar';
import { AlertService } from '../../../../services/alert.service';
import { ApplicationFormRecord, ApplicationFormService } from '../../../../services/application-form.service';
import { CplForExecutiveRecord, CplForExecutiveService } from '../../../../services/cpl-for-executive.service';
import { formatApiErrorMessage } from '../../../../utils/api-error.util';
import { glAccountBranchLabel } from '../../../setup/gl-account-determination/gl-account-branch.options';
import { EMPLOYEE_ACTION_SIDEBAR_ITEMS, EMPLOYEE_ACTION_SIDEBAR_SECTIONS } from '../employee-action-sidebar';

interface CplEmployeeOption {
  code: string;
  name: string;
  department: string;
  branch: string;
}

interface CplDateRange {
  dateFrom: string;
  dateTo: string;
}

@Component({
  selector: 'app-cpl-for-executive',
  standalone: true,
  imports: [CommonModule, FormsModule, SidebarComponent, PageToolbarComponent],
  templateUrl: './cpl-for-executive.html',
  styleUrl: './cpl-for-executive.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CplForExecutiveComponent implements OnInit {
  readonly sidebarItems: SidebarItem[] = EMPLOYEE_ACTION_SIDEBAR_ITEMS;
  readonly sidebarSections: SidebarSection[] = EMPLOYEE_ACTION_SIDEBAR_SECTIONS;
  activeSidebarItemId = 'cpl-for-executive';
  readonly sidebarCollapsed = signal(false);

  employeeCode = '';
  employeeName = '';
  department = '';
  branch = '';
  dateRanges: CplDateRange[] = [{ dateFrom: '', dateTo: '' }];
  workDone = '';
  private readonly employeeOptions = signal<CplEmployeeOption[]>([]);
  readonly codeSuggestionsOpen = signal(false);
  readonly nameSuggestionsOpen = signal(false);
  readonly cplRecords = signal<CplForExecutiveRecord[]>([]);
  readonly cplLoading = signal(false);

  constructor(
    private readonly alertService: AlertService,
    private readonly applicationFormService: ApplicationFormService,
    private readonly cplForExecutiveService: CplForExecutiveService,
  ) {}

  numberOfDaysFor(range: CplDateRange): number | null {
    if (!range.dateFrom || !range.dateTo) {
      return null;
    }

    const from = this.parseDate(range.dateFrom);
    const to = this.parseDate(range.dateTo);
    if (from === null || to === null || to < from) {
      return null;
    }

    return Math.floor((to - from) / 86_400_000) + 1;
  }

  addDateRange(): void {
    this.dateRanges.push({ dateFrom: '', dateTo: '' });
  }

  removeDateRange(index: number): void {
    if (this.dateRanges.length > 1 && index >= 0 && index < this.dateRanges.length) {
      this.dateRanges.splice(index, 1);
    }
  }

  ngOnInit(): void {
    this.applicationFormService.fetchEmployeeProfiles().subscribe({
      next: (records) => {
        this.employeeOptions.set(
          records
            .map((record) => this.toEmployeeOption(record))
            .filter((employee) => employee.code || employee.name),
        );
      },
      error: (error: unknown) => {
        this.alertService.error(
          'Load Failed',
          formatApiErrorMessage(error, 'Failed to load employees for search.'),
        );
      },
    });
    this.loadCplForExecutiveList();
  }

  cplListColumns(): Array<{ key: string; label: string }> {
    const firstRecord = this.cplRecords()[0];
    if (!firstRecord) {
      return [];
    }

    return Object.keys(firstRecord.values)
      .filter((key) => {
        const value = firstRecord.values[key];
        return value !== null && typeof value !== 'object';
      })
      .slice(0, 8)
      .map((key) => ({
        key,
        label: this.formatColumnLabel(key),
      }));
  }

  cplCellValue(record: CplForExecutiveRecord, key: string): string {
    const value = record.values[key];
    if (value === null || value === undefined || String(value).trim() === '') {
      return '—';
    }
    return String(value);
  }

  toggleSidebar(): void {
    this.sidebarCollapsed.update((collapsed) => !collapsed);
  }

  onFolderSelected(folderId: string): void {
    this.activeSidebarItemId = folderId;
  }

  onEmployeeCodeInput(value: string): void {
    this.employeeCode = value;
    this.employeeName = '';
    this.clearEmployeeOrganization();
    this.codeSuggestionsOpen.set(value.trim().length > 0);
    this.nameSuggestionsOpen.set(false);
  }

  onEmployeeNameInput(value: string): void {
    this.employeeName = value;
    this.employeeCode = '';
    this.clearEmployeeOrganization();
    this.nameSuggestionsOpen.set(value.trim().length > 0);
    this.codeSuggestionsOpen.set(false);
  }

  openCodeSuggestions(): void {
    this.codeSuggestionsOpen.set(this.employeeCode.trim().length > 0);
    this.nameSuggestionsOpen.set(false);
  }

  openNameSuggestions(): void {
    this.nameSuggestionsOpen.set(this.employeeName.trim().length > 0);
    this.codeSuggestionsOpen.set(false);
  }

  closeCodeSuggestions(): void {
    this.codeSuggestionsOpen.set(false);
  }

  closeNameSuggestions(): void {
    this.nameSuggestionsOpen.set(false);
  }

  onEmployeeCodeBlur(): void {
    setTimeout(() => this.closeCodeSuggestions(), 150);
  }

  onEmployeeNameBlur(): void {
    setTimeout(() => this.closeNameSuggestions(), 150);
  }

  codeSuggestions(): CplEmployeeOption[] {
    return this.filterEmployeeSuggestions(this.employeeCode);
  }

  nameSuggestions(): CplEmployeeOption[] {
    return this.filterEmployeeSuggestions(this.employeeName);
  }

  selectEmployee(employee: CplEmployeeOption): void {
    this.employeeCode = employee.code;
    this.employeeName = employee.name;
    this.department = employee.department;
    this.branch = employee.branch;
    this.closeCodeSuggestions();
    this.closeNameSuggestions();
  }

  clearForm(): void {
    this.employeeCode = '';
    this.employeeName = '';
    this.department = '';
    this.branch = '';
    this.dateRanges = [{ dateFrom: '', dateTo: '' }];
    this.workDone = '';
    this.closeCodeSuggestions();
    this.closeNameSuggestions();
  }

  onSubmit(): void {
    this.alertService.warning(
      'Submission unavailable',
      'CPL For Executive is not connected to a submission service yet. Your details have not been saved.',
    );
  }

  private toEmployeeOption(record: ApplicationFormRecord): CplEmployeeOption {
    const employeeCode = record.detail?.loginDetails.employeeCode?.trim()
      || record.apiId?.trim()
      || String(record.EmployeeCode ?? '').trim();
    const personalInfo = record.detail?.personalInfo;
    const requisition = record.detail?.requisition;
    const department = this.firstNonEmpty(
      personalInfo?.departmentInAhcp,
      record.Department,
      requisition?.department,
    );
    const branchCode = this.firstNonEmpty(
      personalInfo?.branchLocation,
      requisition?.location,
    );

    return {
      code: employeeCode === '—' ? '' : employeeCode,
      name: record.EmployeeName === '—' ? '' : record.EmployeeName.trim(),
      department,
      branch: glAccountBranchLabel(branchCode),
    };
  }

  private clearEmployeeOrganization(): void {
    this.department = '';
    this.branch = '';
  }

  private firstNonEmpty(...values: Array<string | null | undefined>): string {
    return values
      .map((value) => value?.trim() ?? '')
      .find((value) => value && value !== '—') ?? '';
  }

  private parseDate(value: string): number | null {
    const [year, month, day] = value.split('-').map(Number);
    if (!year || !month || !day) {
      return null;
    }

    const timestamp = Date.UTC(year, month - 1, day);
    const parsedDate = new Date(timestamp);
    if (
      parsedDate.getUTCFullYear() !== year
      || parsedDate.getUTCMonth() !== month - 1
      || parsedDate.getUTCDate() !== day
    ) {
      return null;
    }

    return timestamp;
  }

  private filterEmployeeSuggestions(query: string): CplEmployeeOption[] {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) {
      return [];
    }

    return this.employeeOptions()
      .filter((employee) =>
        employee.code.toLowerCase().includes(normalizedQuery)
        || employee.name.toLowerCase().includes(normalizedQuery)
        || employee.department.toLowerCase().includes(normalizedQuery),
      )
      .slice(0, 10);
  }

  private loadCplForExecutiveList(): void {
    this.cplLoading.set(true);
    this.cplForExecutiveService.fetchCplForExecutiveList().subscribe({
      next: (records) => {
        this.cplRecords.set(records);
        this.cplLoading.set(false);
      },
      error: (error: unknown) => {
        this.cplLoading.set(false);
        this.alertService.error(
          'Load Failed',
          formatApiErrorMessage(error, 'Failed to load CPL for Executives records.'),
        );
      },
    });
  }

  private formatColumnLabel(key: string): string {
    return key
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/[_-]+/g, ' ')
      .replace(/\b\w/g, (character) => character.toUpperCase());
  }
}
