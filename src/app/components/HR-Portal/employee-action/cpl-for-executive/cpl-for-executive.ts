import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PageToolbarComponent } from '../../../page-toolbar/page-toolbar';
import { SidebarComponent, SidebarItem, SidebarSection } from '../../../sidebar/sidebar';
import { AlertService } from '../../../../services/alert.service';
import { ApplicationFormRecord, ApplicationFormService } from '../../../../services/application-form.service';
import {
  CplForExecutiveAddPayload,
  CplForExecutiveRecord,
  CplForExecutiveService,
} from '../../../../services/cpl-for-executive.service';
import { GatePassDepartmentService } from '../../../gate-pass/gate-pass-department.service';
import { formatApiErrorMessage } from '../../../../utils/api-error.util';
import {
  glAccountBranchLabel,
  resolveBranchCode,
} from '../../../setup/gl-account-determination/gl-account-branch.options';
import { EMPLOYEE_ACTION_SIDEBAR_ITEMS, EMPLOYEE_ACTION_SIDEBAR_SECTIONS } from '../employee-action-sidebar';

interface CplEmployeeOption {
  code: string;
  name: string;
  department: string;
  branch: string;
  branchCode: string;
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
  departmentSearchText = '';
  branch = '';
  branchCode = '';
  dateRanges: CplDateRange[] = [{ dateFrom: '', dateTo: '' }];
  workDone = '';
  private readonly employeeOptions = signal<CplEmployeeOption[]>([]);
  readonly codeSuggestionsOpen = signal(false);
  readonly nameSuggestionsOpen = signal(false);
  readonly departmentSuggestionsOpen = signal(false);
  readonly departmentOptions = signal<string[]>([]);
  readonly cplRecords = signal<CplForExecutiveRecord[]>([]);
  readonly cplLoading = signal(false);
  readonly cplSubmitting = signal(false);
  readonly editingRecordId = signal<string | null>(null);
  readonly deletingRecordId = signal<string | null>(null);

  constructor(
    private readonly alertService: AlertService,
    private readonly applicationFormService: ApplicationFormService,
    private readonly departmentService: GatePassDepartmentService,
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
    this.departmentService.ensureLoaded().subscribe({
      next: (departments) => {
        this.departmentOptions.set(departments.map((department) => department.name));
      },
    });
    this.loadCplForExecutiveList();
  }

  cplListColumns(): Array<{ key: string; label: string }> {
    const firstRecord = this.cplRecords()[0];
    if (!firstRecord) {
      return [];
    }

    const columns: Array<{ key: string; label: string }> = [];

    Object.keys(firstRecord.values)
      .filter((key) => {
        const value = firstRecord.values[key];
        return value !== null && typeof value !== 'object';
      })
      .slice(0, 8)
      .forEach((key) => {
        if (this.isSyncedDaysColumn(key)) {
          columns.push(
            { key: '__from_date', label: 'From date' },
            { key: '__to_date', label: 'To date' },
          );
        } else {
          columns.push({
            key,
            label: this.formatColumnLabel(key),
          });
        }
      });

    return columns;
  }

  cplCellValue(record: CplForExecutiveRecord, key: string): string {
    if (key === '__from_date' || key === '__to_date') {
      const ranges = this.readDateRanges(record.values);
      const values = ranges
        .map((range) => key === '__from_date' ? range.dateFrom : range.dateTo)
        .filter((value) => value);

      if (values.length > 0) {
        return values.join(', ');
      }

      const directKey = key === '__from_date'
        ? ['date_from', 'dateFrom', 'from_date', 'fromDate']
        : ['date_to', 'dateTo', 'to_date', 'toDate'];
      return this.valueAsString(record.values, directKey) || '—';
    }

    const value = record.values[key];
    if (value === null || value === undefined || String(value).trim() === '') {
      return '—';
    }
    return String(value);
  }

  canEditRecord(record: CplForExecutiveRecord): boolean {
    return !record.id.startsWith('cpl-executive-');
  }

  editRecord(record: CplForExecutiveRecord): void {
    if (!this.canEditRecord(record) || this.cplSubmitting() || this.deletingRecordId()) {
      return;
    }

    const values = record.values;
    const ranges = this.readDateRanges(values);
    this.employeeCode = this.valueAsString(values, ['employee_code', 'employeeCode']);
    this.employeeName = this.valueAsString(values, ['employee_name', 'employeeName']);
    this.department = this.valueAsString(values, ['department']);
    this.departmentSearchText = this.department;
    this.departmentSuggestionsOpen.set(false);
    const rawBranch = this.valueAsString(values, ['branch', 'branch_code', 'branchCode']);
    this.branchCode = resolveBranchCode(rawBranch);
    this.branch = glAccountBranchLabel(this.branchCode);
    this.dateRanges = ranges.length > 0 ? ranges : [{ dateFrom: '', dateTo: '' }];
    this.workDone = this.valueAsString(values, ['work_done', 'workDone']);
    this.editingRecordId.set(record.id);
  }

  deleteRecord(record: CplForExecutiveRecord): void {
    if (
      !this.canEditRecord(record)
      || this.cplSubmitting()
      || this.deletingRecordId()
    ) {
      return;
    }

    const employeeName = this.valueAsString(record.values, ['employee_name', 'employeeName']);
    void this.alertService
      .confirmWarning(
        'Delete CPL record?',
        `Delete the CPL for Executive record${employeeName ? ` for ${employeeName}` : ''}? This cannot be undone.`,
        'Delete',
      )
      .then((confirmed) => {
        if (!confirmed) {
          return;
        }

        this.deletingRecordId.set(record.id);
        this.cplForExecutiveService.deleteCplForExecutive(record.id).subscribe({
          next: () => {
            this.deletingRecordId.set(null);
            if (this.editingRecordId() === record.id) {
              this.cancelEdit();
            }
            this.alertService.success('Deleted', 'CPL for Executive record deleted successfully.');
            this.loadCplForExecutiveList();
          },
          error: (error: unknown) => {
            this.deletingRecordId.set(null);
            this.alertService.error(
              'Delete Failed',
              formatApiErrorMessage(error, 'Failed to delete CPL for Executive record.'),
            );
          },
        });
      });
  }

  cancelEdit(): void {
    this.editingRecordId.set(null);
    this.clearForm();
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

  onDepartmentInput(value: string): void {
    this.departmentSearchText = value;
    this.department = '';
    this.departmentSuggestionsOpen.set(true);
  }

  openDepartmentSuggestions(): void {
    this.departmentSuggestionsOpen.set(true);
  }

  closeDepartmentSuggestions(): void {
    this.departmentSuggestionsOpen.set(false);
  }

  onDepartmentBlur(): void {
    setTimeout(() => this.closeDepartmentSuggestions(), 150);
  }

  departmentSuggestions(): string[] {
    const query = this.departmentSearchText.trim().toLowerCase();
    return this.departmentOptions()
      .filter((department) => !query || department.toLowerCase().includes(query))
      .slice(0, 10);
  }

  selectDepartment(department: string): void {
    this.department = department;
    this.departmentSearchText = department;
    this.closeDepartmentSuggestions();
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
    this.departmentSearchText = employee.department;
    this.departmentSuggestionsOpen.set(false);
    this.branch = employee.branch;
    this.branchCode = employee.branchCode;
    this.closeCodeSuggestions();
    this.closeNameSuggestions();
  }

  clearForm(): void {
    this.employeeCode = '';
    this.employeeName = '';
    this.department = '';
    this.departmentSearchText = '';
    this.branch = '';
    this.branchCode = '';
    this.dateRanges = [{ dateFrom: '', dateTo: '' }];
    this.workDone = '';
    this.closeDepartmentSuggestions();
    this.closeCodeSuggestions();
    this.closeNameSuggestions();
  }

  onSubmit(): void {
    if (this.cplSubmitting() || this.deletingRecordId()) {
      return;
    }

    if (
      !this.employeeCode.trim()
      || !this.employeeName.trim()
      || !this.department.trim()
      || !this.branchCode
      || !this.workDone.trim()
      || this.dateRanges.length === 0
      || this.dateRanges.some((range) => this.numberOfDaysFor(range) === null)
    ) {
      this.alertService.warning(
        'Missing or invalid details',
        'Select an employee, complete all fields, and enter valid date ranges before submitting.',
      );
      return;
    }

    const payload: CplForExecutiveAddPayload = {
      employee_code: this.employeeCode.trim(),
      employee_name: this.employeeName.trim(),
      department: this.department.trim(),
      branch: this.branchCode,
      date_ranges: this.dateRanges.map((range) => ({
        date_from: range.dateFrom,
        date_to: range.dateTo,
        number_of_days: this.numberOfDaysFor(range) ?? 0,
      })),
      work_done: this.workDone.trim(),
    };

    this.cplSubmitting.set(true);
    const recordId = this.editingRecordId();
    const request = recordId
      ? this.cplForExecutiveService.updateCplForExecutive(recordId, payload)
      : this.cplForExecutiveService.addCplForExecutive(payload);
    request.subscribe({
      next: () => {
        this.cplSubmitting.set(false);
        this.alertService.success(
          recordId ? 'Updated' : 'Submitted',
          `CPL for Executive ${recordId ? 'updated' : 'submitted'} successfully.`,
        );
        this.editingRecordId.set(null);
        this.clearForm();
        this.loadCplForExecutiveList();
      },
      error: (error: unknown) => {
        this.cplSubmitting.set(false);
        this.alertService.error(
          recordId ? 'Update Failed' : 'Submission Failed',
          formatApiErrorMessage(
            error,
            `Failed to ${recordId ? 'update' : 'submit'} CPL for Executive.`,
          ),
        );
      },
    });
  }

  private readDateRanges(values: Record<string, unknown>): CplDateRange[] {
    const rawRanges = this.value(values, ['date_ranges', 'dateRanges']);
    let ranges: unknown = rawRanges;
    if (typeof rawRanges === 'string') {
      try {
        ranges = JSON.parse(rawRanges);
      } catch {
        ranges = [];
      }
    }

    if (!Array.isArray(ranges)) {
      return [];
    }

    return ranges
      .filter((range): range is Record<string, unknown> => this.isRecord(range))
      .map((range) => ({
        dateFrom: this.valueAsString(range, ['date_from', 'dateFrom']),
        dateTo: this.valueAsString(range, ['date_to', 'dateTo']),
      }))
      .filter((range) => range.dateFrom && range.dateTo);
  }

  private valueAsString(source: Record<string, unknown>, keys: string[]): string {
    const value = this.value(source, keys);
    return value === null || value === undefined ? '' : String(value).trim();
  }

  private value(source: Record<string, unknown>, keys: string[]): unknown {
    const normalizedKeys = new Set(keys.map((key) => this.normalizeKey(key)));
    const entry = Object.entries(source).find(([key]) => normalizedKeys.has(this.normalizeKey(key)));
    return entry?.[1];
  }

  private normalizeKey(value: string): string {
    return value.toLocaleLowerCase().replace(/[^a-z0-9]/g, '');
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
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
    const resolvedBranchCode = resolveBranchCode(branchCode);

    return {
      code: employeeCode === '—' ? '' : employeeCode,
      name: record.EmployeeName === '—' ? '' : record.EmployeeName.trim(),
      department,
      branch: glAccountBranchLabel(resolvedBranchCode),
      branchCode: resolvedBranchCode,
    };
  }

  private clearEmployeeOrganization(): void {
    this.department = '';
    this.departmentSearchText = '';
    this.departmentSuggestionsOpen.set(false);
    this.branch = '';
    this.branchCode = '';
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

  private isSyncedDaysColumn(key: string): boolean {
    const normalizedKey = this.normalizeKey(key);
    return normalizedKey === 'synceddays'
      || normalizedKey === 'syncedday'
      || normalizedKey === 'numberofdays';
  }
}
