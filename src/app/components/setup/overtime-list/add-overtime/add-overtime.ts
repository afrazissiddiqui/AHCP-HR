import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, HostListener, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { forkJoin, from, last, of, Subscription } from 'rxjs';
import { catchError, concatMap, finalize, map, switchMap, toArray } from 'rxjs/operators';
import {
  AttendanceDailyRecord,
  AttendanceManagementService,
  formatPunchTime,
} from '../../../../services/attendance-management.service';
import { AlertService } from '../../../../services/alert.service';
import { FormDraftService } from '../../../../services/form-draft.service';
import {
  ApplicationFormRecord,
  ApplicationFormService,
  EmployeeRosterListRecord,
  canonicalizeEmployeeCodeValue,
} from '../../../../services/application-form.service';
import {
  buildPaginationFooterItems,
  paginationItemTrack,
  PaginationFooterItem,
} from '../../../../utils/pagination.util';
import {
  EmployeeShiftAllocationRecord,
  EmployeeShiftAllocationService,
} from '../../../../services/employee-shift-allocation.service';
import {
  OvertimeDailyDetailSavePayload,
  OvertimeListRecord,
  OvertimeListService,
} from '../../../../services/overtime-list.service';
import { WorkstationRecord, WorkstationService } from '../../../../services/workstation.service';
import { formatApiErrorMessage } from '../../../../utils/api-error.util';
import {
  computeOvertimeRate,
  roundPayrollAmount,
} from '../../../HR-Portal/payroll-master/payroll-setup/payroll-setup.service';

interface OvertimeEmployee extends ApplicationFormRecord {
  flag: '0' | '1';
  overtimeStatus: 'Not Posted' | 'Approved';
  workingHours: string | null;
  shiftHours: string | null;
  calculatedOvertimeHours: string | null;
  calculatedOvertimeAmount: number | null;
  calculatedOrdinaryOvertimeAmount: number | null;
  calculatedOrdinaryOvertimeHours: string | null;
  calculatedSpecialOvertimeHours: string | null;
  calculatedSpecialOvertimeAmount: number | null;
  calculatedDowntimeHours: string | null;
  calculatedDowntimeAmount: number | null;
  cplAvailedDays?: number;
  cplDaysOff?: number;
}

interface DailyOvertimeDetail {
  date: string;
  shift: string;
  shiftHours: string | null;
  punchIn: string;
  punchOut: string;
  workingHours: string | null;
  cplChecked?: boolean;
  overtimeHours: string | null;
  approvedHours: string;
  downtimeHours: string | null;
  approvedDowntimeHours: string;
  regularRate: number | null;
  specialRate: string;
  downtimeRate: number | null;
}

interface OvertimeDraft {
  month: string;
  selectedEmployeeKeys: string[];
  cplDaysOff: Record<string, number>;
}

function isOvertimeDraft(value: unknown): value is OvertimeDraft {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const draft = value as Record<string, unknown>;
  const cplDaysOff = draft['cplDaysOff'];
  const month = draft['month'];
  return (
    typeof month === 'string' &&
    /^\d{4}-\d{2}$/.test(month) &&
    Number(month.slice(5, 7)) >= 1 &&
    Number(month.slice(5, 7)) <= 12 &&
    Array.isArray(draft['selectedEmployeeKeys']) &&
    draft['selectedEmployeeKeys'].every((key) => typeof key === 'string') &&
    !!cplDaysOff &&
    typeof cplDaysOff === 'object' &&
    Object.values(cplDaysOff).every((days) => typeof days === 'number' && Number.isFinite(days) && days >= 0)
  );
}

@Component({
  selector: 'app-add-overtime',
  imports: [CommonModule, FormsModule],
  templateUrl: './add-overtime.html',
  styleUrl: './add-overtime.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AddOvertimeComponent implements OnDestroy, OnInit {
  private readonly applicationFormService = inject(ApplicationFormService);
  private readonly employeeShiftAllocationService = inject(EmployeeShiftAllocationService);
  private readonly overtimeListService = inject(OvertimeListService);
  private readonly attendanceService = inject(AttendanceManagementService);
  private readonly workstationService = inject(WorkstationService);
  private readonly alertService = inject(AlertService);
  private readonly formDraftService = inject(FormDraftService);
  private readonly router = inject(Router);

  readonly loading = signal(false);
  readonly hoursLoading = signal(false);
  readonly posting = signal(false);
  readonly dailyDetailsEmployeeKey = signal<string | null>(null);
  readonly dailyDetailsEmployee = computed(() =>
    this.employees().find((employee) => this.employeeKey(employee) === this.dailyDetailsEmployeeKey()) ?? null,
  );
  readonly dailyDetails = signal<DailyOvertimeDetail[]>([]);
  readonly dailyDetailsLoading = signal(false);
  readonly dailyDetailsError = signal('');
  readonly searchText = signal('');
  readonly selectedDepartment = signal('');
  readonly selectedMonth = signal(this.localDateValue(new Date()).slice(0, 7));
  readonly fixedOtHours = signal(0);
  readonly employees = signal<OvertimeEmployee[]>([]);
  readonly selectedEmployeeKeys = signal<ReadonlySet<string>>(new Set());
  readonly postErrors = signal<Record<string, string>>({});
  readonly currentPage = signal(1);
  readonly pageSize = signal(25);
  readonly pageSizeOptions = [10, 25, 50, 100];
  private rosterRecords: EmployeeRosterListRecord[] = [];
  private indexedRosterRecords: EmployeeRosterListRecord[] | null = null;
  private readonly rosterAssignmentsByEmployeeDate = new Map<
    string,
    Map<string, EmployeeRosterListRecord>
  >();
  private shiftAllocations: EmployeeShiftAllocationRecord[] = [];
  private workstations: WorkstationRecord[] = [];
  private overtimeRecords: OvertimeListRecord[] = [];
  private hoursRequestId = 0;
  private hoursSubscription: Subscription | null = null;
  private dailyDetailsSubscription: Subscription | null = null;
  private dailyDetailsRequestId = 0;
  private readonly dailyDetailsCache = new Map<string, DailyOvertimeDetail[]>();
  private readonly dailySaveTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly pendingDailySavePayloads = new Map<string, OvertimeDailyDetailSavePayload>();
  private restoredDraft: OvertimeDraft | null = null;
  draftRestored = false;
  draftSaved = false;
  private readonly eligibleEmployees = computed(() =>
    this.employees().filter((employee) =>
      employee.flag === '0' &&
      this.isYes(employee.detail?.hrSettings.attendanceShiftManagement) &&
      this.isYes(employee.detail?.remuneration.overTimeApplicable),
    ),
  );
  readonly departments = computed(() => {
    const departments = new Map<string, string>();
    for (const employee of this.eligibleEmployees()) {
      const department = employee.Department.trim();
      if (department) {
        const key = department.toLocaleLowerCase();
        if (!departments.has(key)) {
          departments.set(key, department);
        }
      }
    }
    return [...departments.values()].sort((left, right) => left.localeCompare(right));
  });
  readonly filteredEmployees = computed(() => {
    const query = this.searchText().trim().toLocaleLowerCase();
    const department = this.selectedDepartment().trim().toLocaleLowerCase();
    const departmentEmployees = this.eligibleEmployees().filter((employee) =>
      !department || employee.Department.trim().toLocaleLowerCase() === department,
    );

    if (!query) {
      return departmentEmployees;
    }

    return departmentEmployees.filter((employee) =>
      [employee.EmployeeCode, employee.EmployeeName, employee.Department, employee.Designation]
        .some((value) => value.toLocaleLowerCase().includes(query)),
    );
  });
  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.filteredEmployees().length / this.pageSize())));
  readonly activePage = computed(() => Math.min(this.currentPage(), this.totalPages()));
  readonly paginatedEmployees = computed(() => {
    const start = (this.activePage() - 1) * this.pageSize();
    return this.filteredEmployees().slice(start, start + this.pageSize());
  });
  readonly paginationItems = computed<PaginationFooterItem[]>(() =>
    buildPaginationFooterItems(this.totalPages(), this.activePage()),
  );
  readonly paginationStart = computed(() =>
    this.filteredEmployees().length ? (this.activePage() - 1) * this.pageSize() + 1 : 0,
  );
  readonly paginationEnd = computed(() =>
    Math.min(this.activePage() * this.pageSize(), this.filteredEmployees().length),
  );
  readonly filteredSelectableEmployees = computed(() =>
    this.filteredEmployees().filter((employee) =>
      this.isSelectableForPosting(employee),
    ),
  );
  readonly allVisibleSelected = computed(() => {
    const visible = this.filteredSelectableEmployees();
    return visible.length > 0 && visible.every((employee) =>
      this.selectedEmployeeKeys().has(this.employeeKey(employee)),
    );
  });

  ngOnInit(): void {
    const draft = this.formDraftService.loadDraft('setup:overtime-list:add', isOvertimeDraft);
    if (draft) {
      this.restoredDraft = draft;
      this.selectedMonth.set(draft.month);
      this.selectedEmployeeKeys.set(new Set(draft.selectedEmployeeKeys));
      this.draftRestored = true;
      this.draftSaved = true;
    }

    this.loadEmployees();
  }

  ngOnDestroy(): void {
    this.cancelDailyDetailsRequest();
    this.flushPendingDailySaves();
  }

  @HostListener('window:blur')
  @HostListener('window:beforeunload')
  flushPendingDailySaves(): void {
    for (const [key, timer] of this.dailySaveTimers) {
      clearTimeout(timer);
      this.dailySaveTimers.delete(key);
      const payload = this.pendingDailySavePayloads.get(key);
      if (payload) {
        this.pendingDailySavePayloads.delete(key);
        this.saveDailyDetailPayload(payload);
      }
    }
  }

  private scheduleDraftSave(): void {
    this.formDraftService.scheduleSave('setup:overtime-list:add', () => {
      return {
        month: this.selectedMonth(),
        selectedEmployeeKeys: [...this.selectedEmployeeKeys()],
        cplDaysOff: Object.fromEntries(
          this.employees().map((employee) => [this.employeeKey(employee), employee.cplDaysOff ?? 0]),
        ),
      };
    });
    this.draftSaved = true;
  }

  clearSavedDraft(): void {
    this.formDraftService.clearDraft('setup:overtime-list:add');
    this.restoredDraft = null;
    this.draftRestored = false;
    this.draftSaved = false;
  }

  async clearForm(): Promise<void> {
    if (this.posting()) {
      return;
    }

    const confirmed = await this.alertService.confirmWarning(
      'Clear overtime selections?',
      'This will remove the selected employees and all entered overtime adjustments.',
      'Clear form',
    );
    if (!confirmed) {
      return;
    }

    this.selectedMonth.set(this.localDateValue(new Date()).slice(0, 7));
    this.selectedEmployeeKeys.set(new Set());
    this.selectedDepartment.set('');
    this.searchText.set('');
    this.postErrors.set({});
    this.currentPage.set(1);
    this.employees.update((employees) =>
      employees.map((employee) => ({ ...employee, cplDaysOff: 0, cplAvailedDays: 0 })),
    );
    this.dailyDetailsCache.clear();
    this.clearDailySaveTimers();
    this.cancelDailyDetailsRequest();
    this.dailyDetailsEmployeeKey.set(null);
    this.dailyDetails.set([]);
    this.restoredDraft = null;
    this.formDraftService.clearDraft('setup:overtime-list:add');
    this.draftRestored = false;
    this.draftSaved = false;
    this.loadMonthlyOvertime();
  }

  onSearchChange(value: string): void {
    this.searchText.set(value);
    this.currentPage.set(1);
  }

  onDepartmentChange(value: string): void {
    this.selectedDepartment.set(value);
    this.currentPage.set(1);
  }

  onMonthChange(value: string): void {
    if (!this.isValidMonth(value)) {
      return;
    }
    this.cancelDailyDetailsRequest();
    this.dailyDetailsCache.clear();
    this.dailyDetailsEmployeeKey.set(null);
    this.dailyDetails.set([]);
    this.dailyDetailsError.set('');
    this.selectedMonth.set(value);
    this.restoredDraft = null;
    this.postErrors.set({});
    this.currentPage.set(1);
    this.applyPostedEmployeeFlags(value);
    this.employees.update((employees) => employees.map((employee) => ({
      ...employee,
      workingHours: null,
      shiftHours: null,
      calculatedOvertimeHours: null,
      calculatedOvertimeAmount: null,
      calculatedOrdinaryOvertimeAmount: null,
      calculatedOrdinaryOvertimeHours: null,
      calculatedSpecialOvertimeHours: null,
      calculatedSpecialOvertimeAmount: null,
      calculatedDowntimeHours: null,
      calculatedDowntimeAmount: null,
      cplAvailedDays: 0,
      cplDaysOff: 0,
    })));
    this.loadMonthlyOvertime();
    this.scheduleDraftSave();
  }

  toggleDailyDetails(employee: OvertimeEmployee): void {
    const employeeKey = this.employeeKey(employee);
    if (this.dailyDetailsEmployeeKey() === employeeKey) {
      this.closeDailyDetails();
      return;
    }

    this.dailyDetailsEmployeeKey.set(employeeKey);
    this.loadDailyDetails(employee);
  }

  closeDailyDetails(): void {
    this.cancelDailyDetailsRequest();
    this.dailyDetailsEmployeeKey.set(null);
    this.dailyDetails.set([]);
    this.dailyDetailsError.set('');
  }

  saveDailyDetails(employee: OvertimeEmployee): void {
    const employeePrefix = `${this.employeeKey(employee)}|`;
    const pendingPayloads: OvertimeDailyDetailSavePayload[] = [];

    for (const [key, payload] of this.pendingDailySavePayloads) {
      if (!key.startsWith(employeePrefix)) {
        continue;
      }

      const timer = this.dailySaveTimers.get(key);
      if (timer !== undefined) {
        clearTimeout(timer);
        this.dailySaveTimers.delete(key);
      }
      this.pendingDailySavePayloads.delete(key);
      pendingPayloads.push(payload);
    }

    if (!pendingPayloads.length) {
      this.alertService.success(
        'Daily Overtime Details Saved',
        'Daily overtime details are up to date.',
      );
      return;
    }

    forkJoin(pendingPayloads.map((payload) =>
      this.overtimeListService.saveOvertimeDailyDetail(payload),
    )).subscribe({
      next: () => this.alertService.success(
        'Daily Overtime Details Saved',
        'Daily overtime details have been saved successfully.',
      ),
      error: (error: unknown) => this.alertService.error(
        'Daily Overtime Details Not Saved',
        formatApiErrorMessage(error, 'Daily overtime details could not be saved.'),
      ),
    });
  }

  retryDailyDetails(employee: OvertimeEmployee): void {
    this.loadDailyDetails(employee);
  }

  onPageSizeChange(value: number | string): void {
    const size = Number(value);
    if (Number.isInteger(size) && size > 0) {
      this.pageSize.set(size);
      this.currentPage.set(1);
    }
  }

  setPage(page: number): void {
    if (page >= 1 && page <= this.totalPages()) {
      this.currentPage.set(page);
    }
  }

  trackPaginationItem(index: number, item: PaginationFooterItem): string {
    return paginationItemTrack(index, item);
  }

  overtimeHours(employee: OvertimeEmployee): string {
    const dailyDetails = this.dailyDetailsForEmployee(employee);
    if (dailyDetails?.length) {
      const approvedMinutes = dailyDetails.reduce(
        (total, detail) => total + this.approvedHoursForDetail(detail) * 60,
        0,
      );
      return this.formatDuration(Math.round(approvedMinutes));
    }
    if (employee.calculatedOvertimeHours !== null) {
      return employee.calculatedOvertimeHours;
    }
    const workingMinutes = this.durationToMinutes(employee.workingHours);
    const shiftMinutes = this.durationToMinutes(employee.shiftHours);
    if (workingMinutes === null || shiftMinutes === null) {
      return '—';
    }
    return this.formatDuration(Math.max(0, workingMinutes - shiftMinutes));
  }

  totalDowntimeAmount(employee: OvertimeEmployee): string {
    const details = this.dailyDetailsForEmployee(employee);
    if (!details?.length) {
      return employee.calculatedDowntimeAmount === null
        ? '—'
        : employee.calculatedDowntimeAmount.toFixed(2);
    }

    let total = 0;
    for (const detail of details) {
      const dailyTotal = this.dailyDowntimeTotal(detail);
      if (dailyTotal === '—') {
        return '—';
      }
      total += Number(dailyTotal);
    }
    return total.toFixed(2);
  }

  approvedDowntimePlaceholder(detail: DailyOvertimeDetail): string {
    const downtimeMinutes = this.effectiveDowntimeMinutes(detail);
    return downtimeMinutes === null ? '0' : String(downtimeMinutes / 60);
  }

  totalDailyShiftHours(): string {
    const totalMinutes = this.dailyDetails().reduce(
      (total, detail) => total + (this.durationToMinutes(detail.shiftHours) ?? 0),
      0,
    );
    return this.formatDuration(totalMinutes);
  }

  totalDailyWorkingHours(): string {
    const totalMinutes = this.dailyDetails().reduce(
      (total, detail) => total + this.effectiveWorkingMinutes(detail),
      0,
    );
    return totalMinutes < 0
      ? `-${this.formatDuration(Math.abs(totalMinutes))}`
      : this.formatDuration(totalMinutes);
  }

  totalDailyOvertimeHours(): string {
    const totalMinutes = this.dailyDetails().reduce(
      (total, detail) => total + this.effectiveOvertimeMinutes(detail),
      0,
    );
    return this.formatDuration(totalMinutes);
  }

  totalDailyApprovedHours(): string {
    const totalMinutes = this.dailyDetails().reduce(
      (total, detail) => total + this.approvedHoursForDetail(detail) * 60,
      0,
    );
    return this.formatDuration(Math.round(totalMinutes));
  }

  totalDailyApprovedOrdinaryHours(): string {
    const totalMinutes = this.dailyDetails().reduce(
      (total, detail) => total + this.approvedOrdinaryHoursForDetail(detail) * 60,
      0,
    );
    return this.formatDuration(Math.round(totalMinutes));
  }

  totalDailyApprovedSpecialHours(): string {
    const totalMinutes = this.dailyDetails().reduce(
      (total, detail) => total + this.approvedSpecialHoursForDetail(detail) * 60,
      0,
    );
    return this.formatDuration(Math.round(totalMinutes));
  }

  totalDailyDowntimeHours(): string {
    const totalMinutes = this.dailyDetails().reduce(
      (total, detail) => total + (this.effectiveDowntimeMinutes(detail) ?? 0),
      0,
    );
    return this.formatDuration(totalMinutes);
  }

  totalDailyApprovedDowntimeHours(): string {
    const totalMinutes = this.dailyDetails().reduce(
      (total, detail) => total + (this.approvedDowntimeMinutesForDetail(detail) ?? 0),
      0,
    );
    return this.formatDuration(Math.round(totalMinutes));
  }

  onApprovedDowntimeHoursChange(
    employee: OvertimeEmployee,
    date: string,
    value: string | number | null,
  ): void {
    this.updateDailyDetail(employee, date, {
      approvedDowntimeHours: this.optionalNonNegativeValue(value),
    });
  }

  onCplChange(
    employee: OvertimeEmployee,
    date: string,
    checked: boolean,
  ): void {
    const detail = this.dailyDetailsForEmployee(employee)?.find((item) => item.date === date);
    if (!detail || !this.isCplEligible(detail)) {
      return;
    }
    this.updateDailyDetail(employee, date, { cplChecked: checked });
  }

  totalOvertimeAmount(employee: OvertimeEmployee): string {
    const ordinaryAmount = this.totalOrdinaryOvertimeAmount(employee);
    const specialAmount = this.totalSpecialOvertimeAmount(employee);
    if (ordinaryAmount === '—' || specialAmount === '—') {
      return '—';
    }
    return (Number(ordinaryAmount) + Number(specialAmount)).toFixed(2);
  }

  totalOrdinaryOvertimeAmount(employee: OvertimeEmployee): string {
    const details = this.dailyDetailsForEmployee(employee);
    const ordinaryHours = this.ordinaryHoursAfterCpl(employee);
    if (ordinaryHours === null) {
      return (employee.cplDaysOff ?? 0) === 0 && employee.calculatedOrdinaryOvertimeAmount !== null
        ? employee.calculatedOrdinaryOvertimeAmount.toFixed(2)
        : '—';
    }

    const regularRate = details?.find((detail) => detail.regularRate !== null)?.regularRate ??
      this.overtimeRate(employee);
    return this.overtimeAmount(ordinaryHours, regularRate);
  }

  totalSpecialOvertimeAmount(employee: OvertimeEmployee): string {
    const details = this.dailyDetailsForEmployee(employee);
    if (!details?.length) {
      return employee.calculatedSpecialOvertimeAmount === null
        ? '—'
        : employee.calculatedSpecialOvertimeAmount.toFixed(2);
    }

    return this.sumDailyOvertimeAmounts(details, (detail) => this.dailySpecialOvertimeTotal(detail));
  }

  hoursBeyondShift(employee: OvertimeEmployee): number {
    const overtimeMinutes = this.durationToMinutes(this.overtimeHours(employee));
    if (overtimeMinutes === null) {
      return 0;
    }
    return Math.min(overtimeMinutes / 60, this.fixedOtHours());
  }

  totalOrdinaryHours(employee: OvertimeEmployee): string {
    const ordinaryHours = this.ordinaryHoursAfterCpl(employee);
    return ordinaryHours === null
      ? '—'
      : this.formatDuration(Math.round(ordinaryHours * 60));
  }

  additionalOvertimeHours(employee: OvertimeEmployee): number {
    const ordinaryHours = this.ordinaryOvertimeHours(employee) ?? 0;
    return Math.max(0, ordinaryHours - this.fixedOtHours());
  }

  cplHoursToCash(employee: OvertimeEmployee): number {
    const ordinaryHours = this.ordinaryHoursAfterCpl(employee) ?? 0;
    return Math.max(0, ordinaryHours - this.fixedOtHours());
  }

  private ordinaryHoursAfterCpl(employee: OvertimeEmployee): number | null {
    const ordinaryHours = this.ordinaryOvertimeHours(employee);
    return ordinaryHours === null
      ? null
      : Math.max(0, ordinaryHours - ((employee.cplDaysOff ?? 0) * 8));
  }

  private ordinaryOvertimeHours(employee: OvertimeEmployee): number | null {
    const details = this.dailyDetailsForEmployee(employee);
    if (details?.length) {
      return details.reduce(
        (total, detail) => total + this.approvedOrdinaryHoursForDetail(detail),
        0,
      );
    }

    const ordinaryMinutes = this.durationToMinutes(employee.calculatedOrdinaryOvertimeHours);
    return ordinaryMinutes === null ? null : ordinaryMinutes / 60;
  }

  private specialOvertimeHours(employee: OvertimeEmployee): number | null {
    const details = this.dailyDetailsForEmployee(employee);
    if (details?.length) {
      return details.reduce(
        (total, detail) => total + this.approvedSpecialHoursForDetail(detail),
        0,
      );
    }

    const specialMinutes = this.durationToMinutes(employee.calculatedSpecialOvertimeHours);
    return specialMinutes === null ? null : specialMinutes / 60;
  }

  cplAvailed(employee: OvertimeEmployee): string {
    const availedDays = employee.cplAvailedDays ?? 0;
    return availedDays ? String(availedDays) : '—';
  }

  maxCplDaysOff(employee: OvertimeEmployee): number {
    return Math.max(0, Math.floor(this.additionalOvertimeHours(employee) / 8));
  }

  private adjustCplDaysOff(employee: OvertimeEmployee, adjustment: number): void {
    if (adjustment === 0) {
      return;
    }
    this.employees.update((employees) => employees.map((item) =>
      this.employeeKey(item) === this.employeeKey(employee)
        ? (() => {
            const current = item.cplDaysOff ?? 0;
            const next = adjustment > 0
              ? current + 1
              : Math.max(0, current - 1);
            return { ...item, cplDaysOff: next };
          })()
        : item,
    ));
  }

  cumulativeOTHours(employee: OvertimeEmployee): number {
    return (this.ordinaryHoursAfterCpl(employee) ?? 0) +
      (this.specialOvertimeHours(employee) ?? 0);
  }

  onCplDaysOffChange(employee: OvertimeEmployee, value: string | number): void {
    const parsed = Number(value);
    const requestedDaysOff = value === '' || !Number.isFinite(parsed)
      ? 0
      : Math.max(0, Math.floor(parsed));
    const cplDaysOff = Math.min(requestedDaysOff, this.maxCplDaysOff(employee));
    this.employees.update((employees) => employees.map((item) =>
      this.employeeKey(item) === this.employeeKey(employee)
        ? { ...item, cplDaysOff }
        : item,
    ));
    this.scheduleDraftSave();
  }

  formatOvertimeValue(hours: number): string {
    return Number.isInteger(hours) ? String(hours) : String(Number(hours.toFixed(2)));
  }

  approvedHoursPlaceholder(detail: DailyOvertimeDetail): string {
    return String(this.effectiveOvertimeMinutes(detail) / 60);
  }

  effectiveWorkingMinutes(detail: DailyOvertimeDetail): number {
    const workingMinutes = this.durationToMinutes(detail.workingHours) ?? 0;
    return workingMinutes - (detail.cplChecked && this.isCplEligible(detail) ? 8 * 60 : 0);
  }

  isCplEligible(detail: DailyOvertimeDetail): boolean {
    if (detail.specialRate.trim()) {
      const specialRate = Number(detail.specialRate);
      if (Number.isFinite(specialRate) && specialRate >= 0) {
        return false;
      }
    }
    if (detail.shift.trim().toLocaleLowerCase() === 'no shift assigned') {
      return false;
    }
    const shiftMinutes = this.durationToMinutes(detail.shiftHours);
    return shiftMinutes === 0;
  }

  effectiveWorkingHours(detail: DailyOvertimeDetail): string {
    const minutes = this.effectiveWorkingMinutes(detail);
    if (minutes < 0) {
      const absoluteMinutes = Math.abs(minutes);
      return `-${this.formatDuration(absoluteMinutes)}`;
    }
    return this.formatDuration(minutes);
  }

  effectiveOvertimeMinutes(detail: DailyOvertimeDetail): number {
    const shiftMinutes = this.durationToMinutes(detail.shiftHours);
    if (shiftMinutes === null) {
      return 0;
    }
    return Math.max(0, this.effectiveWorkingMinutes(detail) - shiftMinutes);
  }

  effectiveDowntimeMinutes(detail: DailyOvertimeDetail): number | null {
    const shiftMinutes = this.durationToMinutes(detail.shiftHours);
    if (shiftMinutes === null) {
      return null;
    }
    if (this.isPunchMissing(detail.punchIn) || this.isPunchMissing(detail.punchOut)) {
      return 0;
    }
    return Math.max(0, shiftMinutes - this.effectiveWorkingMinutes(detail));
  }

  private isPunchMissing(punch: string | null | undefined): boolean {
    return !punch || punch.trim() === '—';
  }

  effectiveOvertimeHours(detail: DailyOvertimeDetail): string {
    return this.formatDuration(this.effectiveOvertimeMinutes(detail));
  }

  effectiveDowntimeHours(detail: DailyOvertimeDetail): string {
    const minutes = this.effectiveDowntimeMinutes(detail);
    return minutes === null ? '—' : this.formatDuration(minutes);
  }

  approvedHoursForDetail(detail: DailyOvertimeDetail): number {
    if (detail.approvedHours.trim()) {
      const approvedHours = Number(detail.approvedHours);
      if (Number.isFinite(approvedHours) && approvedHours >= 0) {
        return approvedHours;
      }
    }
    return this.effectiveOvertimeMinutes(detail) / 60;
  }

  approvedOrdinaryHoursValue(detail: DailyOvertimeDetail): string {
    if (detail.specialRate.trim()) {
      return '';
    }
    return detail.approvedHours.trim()
      ? detail.approvedHours
      : this.approvedHoursPlaceholder(detail);
  }

  approvedSpecialHoursValue(detail: DailyOvertimeDetail): string {
    if (!detail.specialRate.trim()) {
      return '0';
    }
    return detail.approvedHours.trim()
      ? detail.approvedHours
      : this.approvedHoursPlaceholder(detail);
  }

  totalDailyOrdinaryOvertimeAmount(): string {
    return this.sumDailyOvertimeAmounts(
      this.dailyDetails(),
      (detail) => this.dailyOrdinaryOvertimeTotal(detail),
    );
  }

  totalDailySpecialOvertimeAmount(): string {
    return this.sumDailyOvertimeAmounts(
      this.dailyDetails(),
      (detail) => this.dailySpecialOvertimeTotal(detail),
    );
  }

  dailyOrdinaryOvertimeTotal(detail: DailyOvertimeDetail): string {
    return this.overtimeAmount(
      this.approvedOrdinaryHoursForDetail(detail),
      detail.regularRate,
    );
  }

  dailySpecialOvertimeTotal(detail: DailyOvertimeDetail): string {
    const specialRate = detail.specialRate.trim() ? Number(detail.specialRate) : null;
    return this.overtimeAmount(
      this.approvedSpecialHoursForDetail(detail),
      specialRate,
    );
  }

  dailyOvertimeTotal(detail: DailyOvertimeDetail): string {
    const ordinaryTotal = this.dailyOrdinaryOvertimeTotal(detail);
    const specialTotal = this.dailySpecialOvertimeTotal(detail);
    if (ordinaryTotal === '—' || specialTotal === '—') {
      return '—';
    }
    return (Number(ordinaryTotal) + Number(specialTotal)).toFixed(2);
  }

  private approvedOrdinaryHoursForDetail(detail: DailyOvertimeDetail): number {
    if (detail.specialRate.trim()) {
      return 0;
    }
    if (detail.approvedHours.trim()) {
      return this.nonNegativeHours(detail.approvedHours);
    }
    return this.approvedHoursForDetail(detail);
  }

  private approvedSpecialHoursForDetail(detail: DailyOvertimeDetail): number {
    return detail.specialRate.trim() ? this.approvedHoursForDetail(detail) : 0;
  }

  private nonNegativeHours(value: string): number {
    const hours = Number(value);
    return Number.isFinite(hours) && hours >= 0 ? hours : 0;
  }

  private overtimeAmount(approvedHours: number, rate: number | null): string {
    if (rate === null || !Number.isFinite(rate) || rate < 0) {
      return approvedHours === 0 ? '0.00' : '—';
    }
    return (approvedHours * rate).toFixed(2);
  }

  private sumDailyOvertimeAmounts(
    details: DailyOvertimeDetail[],
    getAmount: (detail: DailyOvertimeDetail) => string,
  ): string {
    let total = 0;
    for (const detail of details) {
      const amount = getAmount(detail);
      if (amount === '—') {
        return '—';
      }
      total += Number(amount);
    }
    return total.toFixed(2);
  }

  dailyDowntimeTotal(detail: DailyOvertimeDetail): string {
    const downtimeMinutes = this.approvedDowntimeMinutesForDetail(detail);
    if (downtimeMinutes === null) {
      return '—';
    }
    const approvedHours = downtimeMinutes / 60;
    const rate = detail.downtimeRate;
    if (rate === null || !Number.isFinite(rate) || rate < 0) {
      return approvedHours === 0 ? '0.00' : '—';
    }
    return roundPayrollAmount(approvedHours * rate).toFixed(2);
  }

  rateValue(value: number | null): string {
    return value === null ? '—' : value.toFixed(2);
  }

  onApprovedHoursChange(employee: OvertimeEmployee, date: string, value: string | number | null): void {
    this.updateDailyDetail(employee, date, {
      approvedHours: this.optionalNonNegativeValue(value),
    });
  }

  onSpecialRateChange(employee: OvertimeEmployee, date: string, value: string | number | null): void {
    const specialRate = this.optionalNonNegativeValue(value);
    const detail = this.dailyDetailsForEmployee(employee)?.find((item) => item.date === date);
    this.updateDailyDetail(employee, date, {
      specialRate,
      cplChecked: specialRate ? false : detail?.cplChecked,
    });
  }

  hasOvertimeHours(employee: OvertimeEmployee): boolean {
    const overtimeMinutes = this.durationToMinutes(this.overtimeHours(employee));
    return overtimeMinutes !== null && overtimeMinutes > 0;
  }

  isSelectableForPosting(employee: OvertimeEmployee): boolean {
    return employee.flag === '0' &&
      this.durationToMinutes(employee.workingHours) !== null &&
      this.durationToMinutes(employee.shiftHours) !== null &&
      this.hasOvertimeHours(employee) &&
      this.shiftIdForMonth(employee, this.selectedMonth()) !== null;
  }

  postEligibilityMessage(employee: OvertimeEmployee): string {
    const postError = this.postErrors()[this.employeeKey(employee)];
    if (postError) {
      return postError;
    }
    if (employee.flag === '1') {
      return 'Already posted for this month';
    }
    if (this.hoursLoading() && (!employee.workingHours || !employee.shiftHours)) {
      return 'Waiting for monthly hours';
    }

    const workingMinutes = this.durationToMinutes(employee.workingHours);
    const shiftMinutes = this.durationToMinutes(employee.shiftHours);
    if (workingMinutes === null || shiftMinutes === null) {
      return 'Monthly working or shift hours unavailable';
    }
    if (!this.hasOvertimeHours(employee)) {
      return 'No overtime hours for selected month';
    }
    if (!this.shiftIdForMonth(employee, this.selectedMonth())) {
      return 'No shift assignment found for selected month';
    }
    const basicSalary = employee.detail?.remuneration?.basicSalary ?? '';
    const grossSalary = Number(basicSalary.replace(/,/g, '').trim());
    if ((!Number.isFinite(grossSalary) || grossSalary <= 0) && !employee.apiId) {
      return 'Gross salary unavailable';
    }
    return 'Ready to post';
  }

  private formatDuration(totalMinutes: number): string {
    const overtimeMinutes = Math.max(0, totalMinutes);
    const hours = Math.floor(overtimeMinutes / 60);
    const minutes = overtimeMinutes % 60;
    if (hours === 0 && minutes === 0) {
      return '0h';
    }
    if (hours === 0) {
      return `${minutes}m`;
    }
    return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
  }

  employeeKey(employee: ApplicationFormRecord): string {
    return employee.EmployeeCode;
  }

  toggleAllVisible(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) {
      return;
    }

    const checked = target.checked;
    this.selectedEmployeeKeys.update((selectedKeys) => {
      const nextSelectedKeys = new Set(selectedKeys);
      for (const employee of this.filteredSelectableEmployees()) {
        const key = this.employeeKey(employee);
        if (checked) {
          nextSelectedKeys.add(key);
        } else {
          nextSelectedKeys.delete(key);
        }
      }
      return nextSelectedKeys;
    });
    this.scheduleDraftSave();
  }

  toggleEmployeeSelection(employee: ApplicationFormRecord, event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) {
      return;
    }

    const key = this.employeeKey(employee);
    this.selectedEmployeeKeys.update((selectedKeys) => {
      const nextSelectedKeys = new Set(selectedKeys);
      if (target.checked) {
        nextSelectedKeys.add(key);
      } else {
        nextSelectedKeys.delete(key);
      }
      return nextSelectedKeys;
    });
    this.postErrors.update((errors) => {
      const nextErrors = { ...errors };
      delete nextErrors[key];
      return nextErrors;
    });
    this.scheduleDraftSave();
  }

  goToList(): void {
    void this.router.navigate(['/setup/overtime-list']);
  }

  postSelectedEmployees(): void {
    const employeesToPost = this.employees().filter((employee) =>
      employee.flag === '0' &&
      this.selectedEmployeeKeys().has(this.employeeKey(employee)) &&
      this.isSelectableForPosting(employee),
    );
    if (!employeesToPost.length || this.posting()) {
      return;
    }

    const month = this.selectedMonth();
    const overtimeDate = `${month}-01`;
    this.posting.set(true);
    const employeesMissingSalary = employeesToPost.filter((employee) =>
      this.overtimeRate(employee) === null && !!employee.apiId,
    );
    const profileDetails$ = employeesMissingSalary.length
      ? this.applicationFormService
          .fetchEmployeeProfileDetailsInBatches(employeesMissingSalary, 5)
          .pipe(last())
      : of([]);
    profileDetails$.subscribe({
      next: (details) => {
        const employeesWithDetails = employeesToPost.map((employee) => {
          const detailRecord = details.find((record) =>
            this.normalizeEmployeeKey(record.EmployeeCode) === this.normalizeEmployeeKey(employee.EmployeeCode),
          );
          if (!detailRecord?.detail) {
            return employee;
          }
          return {
            ...employee,
            detail: {
              ...employee.detail,
              ...detailRecord.detail,
              remuneration: {
                ...employee.detail?.remuneration,
                ...detailRecord.detail.remuneration,
              },
            },
          };
        });
        this.submitEmployees(employeesWithDetails, month, overtimeDate);
      },
      error: (error: unknown) => {
        this.posting.set(false);
        void this.alertService.error(
          'Salary Data Unavailable',
          formatApiErrorMessage(error, 'Employee gross salaries could not be loaded to calculate overtime rates.'),
        );
      },
    });
  }

  private submitEmployees(
    employeesToPost: OvertimeEmployee[],
    month: string,
    overtimeDate: string,
  ): void {
    from(employeesToPost).pipe(
      concatMap((employee) => {
        const overtimeRate = this.overtimeRate(employee);
        if (overtimeRate === null) {
          return of({
            employee,
            success: false as const,
            errorMessage: 'Gross salary is unavailable; overtime rate could not be calculated.',
          });
        }

        const workingMinutes = this.durationToMinutes(employee.workingHours);
        const shiftMinutes = this.durationToMinutes(employee.shiftHours);
        const overtimeMinutes = this.durationToMinutes(this.overtimeHours(employee));
        const overtimeAmount = this.overtimeAmountForPosting(employee);
        const downtimeMinutes = this.durationToMinutes(employee.calculatedDowntimeHours);
        const downtimeAmount = this.downtimeAmountForPosting(employee);
        const shiftId = this.shiftIdForMonth(employee, month);
        if (
          workingMinutes === null ||
          shiftMinutes === null ||
          overtimeMinutes === null ||
          overtimeAmount === null ||
          downtimeMinutes === null ||
          downtimeAmount === null ||
          !shiftId
        ) {
          return of({
            employee,
            success: false as const,
            errorMessage: 'Monthly hours, downtime, or shift assignment are unavailable; this employee was not posted.',
          });
        }

        const payload = {
          employee_code: employee.EmployeeCode,
          employee_name: employee.EmployeeName,
          overtime_date: overtimeDate,
          shift_id: String(shiftId),
          total_overtime_amount: overtimeAmount,
          total_down_time_hours: downtimeMinutes / 60,
          total_down_time_amount: downtimeAmount,
          working_hours: workingMinutes / 60,
          hours_beyond_shift: overtimeMinutes / 60,
          fixed_ot_hours: this.hoursBeyondShift(employee),
          cumulative_ot_hours: this.cumulativeOTHours(employee),
          cpl_hours_to_cash: this.cplHoursToCash(employee),
          cpl_days_off: employee.cplDaysOff ?? 0,
          shift_hours: shiftMinutes / 60,
          overtime_hours: overtimeMinutes / 60,
          overtime_rate: overtimeRate,
          exceptional_ot: this.additionalOvertimeHours(employee),
          flag: 1 as const,
        };
        return this.overtimeListService.postOvertimeEmployee([payload]).pipe(
          map(() => ({ employee, payload, success: true as const })),
          catchError((error: unknown) => of({
            employee,
            payload,
            success: false as const,
            errorMessage: formatApiErrorMessage(error, 'Post failed.'),
          })),
        );
      }),
      toArray(),
    ).subscribe((results) => {
      const successfulKeys = new Set(
        results.filter((result) => result.success).map((result) => this.employeeKey(result.employee)),
      );
      this.overtimeRecords = [
        ...this.overtimeRecords,
        ...results
          .filter((result) => result.success)
          .map(({ employee, payload }) => ({
            id: `local-${month}-${this.employeeKey(employee)}`,
            values: payload,
          })),
      ];
      this.employees.update((employees) => employees.map((employee) =>
        successfulKeys.has(this.employeeKey(employee))
          ? { ...employee, flag: '1', overtimeStatus: 'Approved' }
          : employee,
      ));
      this.selectedEmployeeKeys.update((selectedKeys) =>
        new Set([...selectedKeys].filter((key) => !successfulKeys.has(key))),
      );
      this.posting.set(false);

      const failedResults = results.filter((result) => !result.success);
      this.postErrors.set(Object.fromEntries(
        failedResults.map((result) => [this.employeeKey(result.employee), result.errorMessage]),
      ));
      if (failedResults.length) {
        this.scheduleDraftSave();
        const failedDetails = failedResults
          .map((result) => `${result.employee.EmployeeName}: ${result.errorMessage}`)
          .join('; ');
        void this.alertService.error(
          'Some Employees Were Not Posted',
          `${successfulKeys.size} employee(s) posted and marked Approved. ${failedResults.length} employee(s) remain unposted: ${failedDetails}`,
        );
        return;
      }

      this.clearSavedDraft();
      void this.alertService.success(
        'Overtime Posted',
        `${successfulKeys.size} employee(s) posted and marked Approved.`,
      );
    });
  }

  private loadEmployees(): void {
    this.loading.set(true);
    forkJoin({
      employees: this.applicationFormService.fetchEmployeeProfiles(),
      overtimeRecords: this.overtimeListService.fetchOvertimeList(),
      roster: this.applicationFormService.fetchEmployeeRosterList().pipe(
        catchError((error: unknown) => {
          void this.alertService.error(
            'Roster Data Unavailable',
            formatApiErrorMessage(error, 'Employee roster data could not be loaded. Shift-hour calculations may be unavailable.'),
          );
          return of([] as EmployeeRosterListRecord[]);
        }),
      ),
      workstations: this.workstationService.fetchWorkstations().pipe(
        catchError((error: unknown) => {
          void this.alertService.error(
            'Shift Data Unavailable',
            formatApiErrorMessage(error, 'Workstation data could not be loaded. Shift-hour calculations may be unavailable.'),
          );
          return of([] as WorkstationRecord[]);
        }),
      ),
      shiftAllocations: this.employeeShiftAllocationService.fetchShiftAllocations().pipe(
        catchError((error: unknown) => {
          void this.alertService.error(
            'Shift Allocation Data Unavailable',
            formatApiErrorMessage(error, 'Shift allocation details could not be loaded. Shift-hour calculations may be unavailable.'),
          );
          return of([] as EmployeeShiftAllocationRecord[]);
        }),
      ),
    }).subscribe({
      next: ({ employees, overtimeRecords, roster, workstations, shiftAllocations }) => {
        this.rosterRecords = roster;
        this.workstations = workstations;
        this.shiftAllocations = shiftAllocations;
        this.overtimeRecords = overtimeRecords;
        const postedEmployeeKeys = this.postedEmployeeKeys(this.overtimeRecords, this.selectedMonth());
        this.employees.set(employees.map((employee) => {
          const isPosted = postedEmployeeKeys.has(employee.EmployeeCode) ||
            (!!employee.apiId && postedEmployeeKeys.has(employee.apiId));
          return {
            ...employee,
            flag: isPosted ? '1' : '0',
            overtimeStatus: isPosted ? 'Approved' : 'Not Posted',
            workingHours: null,
            shiftHours: null,
            calculatedOvertimeHours: null,
            calculatedOvertimeAmount: null,
            calculatedOrdinaryOvertimeAmount: null,
            calculatedOrdinaryOvertimeHours: null,
            calculatedSpecialOvertimeHours: null,
            calculatedSpecialOvertimeAmount: null,
            calculatedDowntimeHours: null,
            calculatedDowntimeAmount: null,
            cplAvailedDays: 0,
            cplDaysOff: this.restoredDraft?.month === this.selectedMonth()
              ? this.restoredDraft.cplDaysOff[employee.EmployeeCode] ?? 0
              : 0,
          };
        }));
        this.loading.set(false);
        this.loadMonthlyOvertime();
      },
      error: (error: unknown) => {
        this.employees.set([]);
        this.loading.set(false);
        void this.alertService.error(
          'Load Failed',
          formatApiErrorMessage(error, 'Failed to load eligible employees.'),
        );
      },
    });
  }

  private applyPostedEmployeeFlags(month: string): void {
    const postedEmployeeKeys = this.postedEmployeeKeys(this.overtimeRecords, month);
    this.employees.update((employees) => employees.map((employee) => {
      const isPosted = postedEmployeeKeys.has(employee.EmployeeCode) ||
        (!!employee.apiId && postedEmployeeKeys.has(employee.apiId));
      return {
        ...employee,
        flag: isPosted ? '1' : '0',
        overtimeStatus: isPosted ? 'Approved' : 'Not Posted',
      };
    }));
  }

  private overtimeRate(employee: OvertimeEmployee): number | null {
    const grossSalary = this.grossSalary(employee);
    return grossSalary !== null ? computeOvertimeRate(grossSalary) : null;
  }

  private downtimeRate(employee: OvertimeEmployee): number | null {
    const grossSalary = this.grossSalary(employee);
    if (grossSalary === null) {
      return null;
    }
    return roundPayrollAmount(grossSalary / 26 / 8);
  }

  private grossSalary(employee: OvertimeEmployee): number | null {
    const basicSalary = employee.detail?.remuneration?.basicSalary ?? '';
    const grossSalary = Number(basicSalary.replace(/,/g, '').trim());
    return Number.isFinite(grossSalary) && grossSalary > 0 ? grossSalary : null;
  }

  private shiftIdForMonth(employee: OvertimeEmployee, month: string): number | null {
    const [year, monthNumber] = month.split('-').map(Number);
    const fromDate = `${month}-01`;
    const toDate = this.localDateValue(new Date(year, monthNumber, 0));
    const employeeCode = this.normalizeEmployeeKey(employee.EmployeeCode);
    const assignments = Array.from(
      this.rosterShiftsByDate(employeeCode, fromDate, toDate),
      ([date, shift]) => ({ date, shift: shift.trim() }),
    )
      .filter((assignment) => assignment.shift)
      .sort((left, right) => left.date.localeCompare(right.date));

    for (const assignment of assignments) {
      const shift = assignment.shift.trim();
      const normalizedShift = shift.toLocaleLowerCase();
      if (['off', 'day off', 'scheduled day off', 'hol', 'holiday', 'l', 'leave'].includes(normalizedShift)) {
        continue;
      }

      const directId = Number(shift);
      if (Number.isSafeInteger(directId) && directId > 0) {
        return directId;
      }

      const shiftAllocation = this.shiftAllocations.find((record) =>
        [record.code, record.shift, record.name]
          .some((value) => value.trim().toLocaleLowerCase() === normalizedShift),
      );
      const workstation = this.workstations.find((record) =>
        [record.code, record.shift, record.name, record.description]
          .some((value) => value.trim().toLocaleLowerCase() === normalizedShift),
      );
      for (const candidateId of [shiftAllocation?.id, workstation?.id]) {
        const resolvedId = Number(candidateId);
        if (Number.isSafeInteger(resolvedId) && resolvedId > 0) {
          return resolvedId;
        }
      }
    }

    return null;
  }

  private loadMonthlyOvertime(): void {
    this.hoursSubscription?.unsubscribe();
    const requestId = ++this.hoursRequestId;
    const month = this.selectedMonth();
    const [year, monthNumber] = month.split('-').map(Number);
    const fromDate = `${month}-01`;
    const toDate = this.localDateValue(new Date(year, monthNumber, 0));
    const employees = this.employees().filter((employee) =>
      employee.flag === '0' &&
      this.isYes(employee.detail?.hrSettings.attendanceShiftManagement) &&
      this.isYes(employee.detail?.remuneration.overTimeApplicable),
    );
    if (!employees.length) {
      this.hoursLoading.set(false);
      return;
    }

    this.hoursLoading.set(true);
    this.hoursSubscription = forkJoin({
      attendance: this.attendanceService.fetchRosterAttendance(employees, fromDate, toDate),
      savedDetails: this.overtimeListService.fetchOvertimeDailyDetailList({ month }).pipe(
        catchError((error: unknown) => {
          void this.alertService.error(
            'Saved Overtime Details Unavailable',
            formatApiErrorMessage(error, 'Saved daily overtime overrides could not be loaded. Attendance totals are shown instead.'),
          );
          return of([] as Record<string, unknown>[]);
        }),
      ),
    }).pipe(
      map(({ attendance, savedDetails }) => {
        const attendanceByEmployeeDate = this.indexAttendanceByEmployeeDate(attendance);
        const savedDetailsByEmployee = new Map<string, Record<string, unknown>[]>();
        for (const savedDetail of savedDetails) {
          const employeeCode = this.savedDailyDetailValue(savedDetail, 'employee_code', 'employeecode');
          const employeeKey = this.normalizeEmployeeKey(this.apiInputValue(employeeCode));
          if (!employeeKey) {
            continue;
          }
          const rows = savedDetailsByEmployee.get(employeeKey) ?? [];
          rows.push(savedDetail);
          savedDetailsByEmployee.set(employeeKey, rows);
        }

        return employees.map((employee) => {
          const employeeAttendance = attendanceByEmployeeDate.get(
            employee.EmployeeCode.trim().toLocaleLowerCase(),
          ) ?? new Map<string, AttendanceDailyRecord>();
          const details = this.mergeSavedDailyDetails(
            this.calculateDailyDetails(employee, employeeAttendance, fromDate, toDate),
            savedDetailsByEmployee.get(this.normalizeEmployeeKey(employee.EmployeeCode)) ?? [],
          );
          this.dailyDetailsCache.set(`${month}|${this.employeeKey(employee)}`, details);
          return {
            employee,
            ...this.calculateMonthlyHours(employee, employeeAttendance, fromDate, toDate),
            ...(details.length ? this.calculateDailyOverrideMetrics(details) : {}),
          };
        });
      }),
      catchError((error: unknown) => {
        void this.alertService.error(
          'Attendance Data Unavailable',
          formatApiErrorMessage(error, 'Attendance data could not be loaded to calculate monthly overtime hours.'),
        );
        return of(employees.map((employee) => ({
          employee,
          workingHours: null,
          shiftHours: null,
          calculatedOvertimeHours: null,
          calculatedOvertimeAmount: null,
          calculatedOrdinaryOvertimeAmount: null,
          calculatedOrdinaryOvertimeHours: null,
          calculatedSpecialOvertimeHours: null,
          calculatedSpecialOvertimeAmount: null,
          calculatedDowntimeHours: null,
          calculatedDowntimeAmount: null,
          cplAvailedDays: 0,
          cplDaysOff: 0,
        })));
      }),
      finalize(() => {
        if (requestId === this.hoursRequestId) {
          this.hoursLoading.set(false);
        }
      }),
    ).subscribe((monthlyHours) => {
      if (requestId !== this.hoursRequestId || month !== this.selectedMonth()) {
        return;
      }
      const hoursByEmployee = new Map(monthlyHours.map(({ employee, ...hours }) => [
        this.employeeKey(employee),
        hours,
      ]));
      this.employees.update((current) => current.map((employee) => {
        const hours = hoursByEmployee.get(this.employeeKey(employee));
        return hours ? { ...employee, ...hours } : employee;
      }));
    });
  }

  private loadDailyDetails(employee: OvertimeEmployee): void {
    this.cancelDailyDetailsRequest();
    const month = this.selectedMonth();
    const cacheKey = `${month}|${this.employeeKey(employee)}`;
    const cachedDetails = this.dailyDetailsCache.get(cacheKey);
    this.dailyDetails.set(cachedDetails ?? []);
    this.dailyDetailsError.set('');
    if (cachedDetails) {
      return;
    }

    const [year, monthNumber] = month.split('-').map(Number);
    const fromDate = `${month}-01`;
    const toDate = this.localDateValue(new Date(year, monthNumber, 0));
    const requestId = ++this.dailyDetailsRequestId;
    this.dailyDetailsLoading.set(true);
    this.dailyDetailsSubscription = this.attendanceService.fetchEmployeeRosterAttendance(
      employee,
      fromDate,
      toDate,
    ).pipe(
      map((attendance) => {
        const attendanceByEmployeeDate = this.indexAttendanceByEmployeeDate(attendance);
        const employeeAttendance = attendanceByEmployeeDate.get(
          employee.EmployeeCode.trim().toLocaleLowerCase(),
        ) ?? new Map<string, AttendanceDailyRecord>();
        return this.calculateDailyDetails(employee, employeeAttendance, fromDate, toDate);
      }),
      switchMap((details) => this.overtimeListService.fetchOvertimeDailyDetailList({
        month,
        employee_code: employee.EmployeeCode,
      }).pipe(
        map((savedDetails) => this.mergeSavedDailyDetails(details, savedDetails)),
      )),
      finalize(() => {
        if (requestId === this.dailyDetailsRequestId) {
          this.dailyDetailsLoading.set(false);
        }
      }),
    ).subscribe({
      next: (details) => {
        if (requestId !== this.dailyDetailsRequestId || this.dailyDetailsEmployeeKey() !== this.employeeKey(employee)) {
          return;
        }
        this.dailyDetailsCache.set(cacheKey, details);
        if (details.length) {
          this.updateDailyOverrideMetrics(employee, details);
        }
        this.dailyDetails.set(details);
      },
      error: (error: unknown) => {
        if (requestId !== this.dailyDetailsRequestId) {
          return;
        }
        this.dailyDetailsError.set(
          formatApiErrorMessage(error, 'Daily attendance details could not be loaded.'),
        );
      },
    });
  }

  private cancelDailyDetailsRequest(): void {
    this.dailyDetailsRequestId += 1;
    this.dailyDetailsSubscription?.unsubscribe();
    this.dailyDetailsSubscription = null;
    this.dailyDetailsLoading.set(false);
  }

  private updateDailyDetail(
    employee: OvertimeEmployee,
    date: string,
    changes: Partial<Pick<DailyOvertimeDetail,
      'approvedHours' |
      'approvedDowntimeHours' | 'specialRate' | 'cplChecked'
    >>,
  ): void {
    const employeeKey = this.employeeKey(employee);
    const cacheKey = `${this.selectedMonth()}|${employeeKey}`;
    const details = this.dailyDetailsCache.get(cacheKey);
    if (!details) {
      return;
    }
    const updatedDetails = details.map((detail) =>
      detail.date === date ? { ...detail, ...changes } : detail,
    );
    this.dailyDetailsCache.set(cacheKey, updatedDetails);
    const updatedDetail = updatedDetails.find((detail) => detail.date === date);
    if (this.dailyDetailsEmployeeKey() === employeeKey) {
      this.dailyDetails.set(updatedDetails);
    }
    if (updatedDetail) {
      this.updateDailyOverrideMetrics(employee, updatedDetails);
      this.scheduleDailyDetailSave(employee, updatedDetail);
    }
    this.scheduleDraftSave();
  }

  private mergeSavedDailyDetails(
    details: DailyOvertimeDetail[],
    savedDetails: Record<string, unknown>[],
  ): DailyOvertimeDetail[] {
    const savedByDate = new Map<string, Record<string, unknown>>();
    let hasDatedDetails = false;
    for (const saved of savedDetails) {
      const savedDate = this.savedDailyDetailValue(saved, 'attendance_date', 'attendancedate');
      if (savedDate === undefined) {
        continue;
      }
      hasDatedDetails = true;
      const date = this.apiInputValue(savedDate).slice(0, 10);
      if (!savedByDate.has(date)) {
        savedByDate.set(date, saved);
      }
    }

    const fallback = hasDatedDetails ? undefined : savedDetails[0];
    return details.map((detail) =>
      this.mergeSavedDailyDetail(detail, savedByDate.get(detail.date) ?? fallback),
    );
  }

  private mergeSavedDailyDetail(
    detail: DailyOvertimeDetail,
    saved: Record<string, unknown> | undefined,
  ): DailyOvertimeDetail {
    if (!saved) {
      return detail;
    }

    const cplCheck = this.savedDailyDetailValue(saved, 'cpl_check', 'cplcheck');
    const approvedHours = this.savedDailyDetailValue(saved, 'approved_hours', 'approvedhours');
    const approvedDowntimeHours = this.savedDailyDetailValue(
      saved,
      'approved_downtime_hours',
      'approveddowntimehours',
    );
    const specialRate = this.savedDailyDetailValue(saved, 'special_rate', 'specialrate');
    return {
      ...detail,
      cplChecked: cplCheck === undefined ? detail.cplChecked : this.apiBooleanValue(cplCheck),
      approvedHours: approvedHours === undefined ? detail.approvedHours : this.apiInputValue(approvedHours),
      approvedDowntimeHours: approvedDowntimeHours === undefined
        ? detail.approvedDowntimeHours
        : this.apiInputValue(approvedDowntimeHours),
      specialRate: specialRate === undefined ? detail.specialRate : this.apiInputValue(specialRate),
    };
  }

  private calculateDailyOverrideMetrics(
    details: DailyOvertimeDetail[],
  ): Pick<
    OvertimeEmployee,
    'calculatedOvertimeHours' | 'calculatedOvertimeAmount' |
    'calculatedOrdinaryOvertimeAmount' |
    'calculatedOrdinaryOvertimeHours' | 'calculatedSpecialOvertimeHours' |
    'calculatedSpecialOvertimeAmount' |
    'calculatedDowntimeHours' | 'calculatedDowntimeAmount' | 'cplAvailedDays'
  > {
    let overtimeMinutes = 0;
    let ordinaryOvertimeMinutes = 0;
    let specialOvertimeMinutes = 0;
    let ordinaryOvertimeAmount = 0;
    let specialOvertimeAmount = 0;
    let downtimeMinutes = 0;
    let downtimeAmount = 0;
    let ordinaryOvertimeAmountAvailable = true;
    let specialOvertimeAmountAvailable = true;
    let downtimeAmountAvailable = true;
    let downtimeHoursAvailable = true;

    for (const detail of details) {
      const approvedMinutes = this.approvedHoursForDetail(detail) * 60;
      overtimeMinutes += approvedMinutes;
      if (detail.specialRate.trim()) {
        specialOvertimeMinutes += approvedMinutes;
      } else {
        ordinaryOvertimeMinutes += approvedMinutes;
      }

      const dailyOrdinaryOvertimeAmount = this.dailyOrdinaryOvertimeTotal(detail);
      if (dailyOrdinaryOvertimeAmount === '—') {
        ordinaryOvertimeAmountAvailable = false;
      } else {
        ordinaryOvertimeAmount += Number(dailyOrdinaryOvertimeAmount);
      }
      const dailySpecialOvertimeAmount = this.dailySpecialOvertimeTotal(detail);
      if (dailySpecialOvertimeAmount === '—') {
        specialOvertimeAmountAvailable = false;
      } else {
        specialOvertimeAmount += Number(dailySpecialOvertimeAmount);
      }

      const approvedDowntimeMinutes = this.approvedDowntimeMinutesForDetail(detail);
      if (approvedDowntimeMinutes === null) {
        downtimeHoursAvailable = false;
      } else {
        downtimeMinutes += approvedDowntimeMinutes;
      }
      const dailyDowntimeAmount = this.dailyDowntimeTotal(detail);
      if (dailyDowntimeAmount === '—') {
        downtimeAmountAvailable = false;
      } else {
        downtimeAmount += Number(dailyDowntimeAmount);
      }
    }

    return {
      calculatedOvertimeHours: this.formatDuration(Math.round(overtimeMinutes)),
      calculatedOvertimeAmount: ordinaryOvertimeAmountAvailable && specialOvertimeAmountAvailable
        ? roundPayrollAmount(ordinaryOvertimeAmount + specialOvertimeAmount)
        : null,
      calculatedOrdinaryOvertimeAmount: ordinaryOvertimeAmountAvailable
        ? roundPayrollAmount(ordinaryOvertimeAmount)
        : null,
      calculatedOrdinaryOvertimeHours: this.formatDuration(Math.round(ordinaryOvertimeMinutes)),
      calculatedSpecialOvertimeHours: this.formatDuration(Math.round(specialOvertimeMinutes)),
      calculatedSpecialOvertimeAmount: specialOvertimeAmountAvailable
        ? roundPayrollAmount(specialOvertimeAmount)
        : null,
      calculatedDowntimeHours: downtimeHoursAvailable
        ? this.formatDuration(Math.round(downtimeMinutes))
        : null,
      calculatedDowntimeAmount: downtimeAmountAvailable ? roundPayrollAmount(downtimeAmount) : null,
      cplAvailedDays: details.filter(
        (detail) => detail.cplChecked && this.isCplEligible(detail),
      ).length,
    };
  }

  private updateDailyOverrideMetrics(employee: OvertimeEmployee, details: DailyOvertimeDetail[]): void {
    const metrics = this.calculateDailyOverrideMetrics(details);
    this.employees.update((employees) => employees.map((item) =>
      this.employeeKey(item) === this.employeeKey(employee)
        ? { ...item, ...metrics }
        : item,
    ));
  }

  private savedDailyDetailValue(row: Record<string, unknown>, ...fieldNames: string[]): unknown {
    const normalizedNames = new Set(fieldNames.map((name) => name.toLocaleLowerCase().replace(/[^a-z]/g, '')));
    const entry = Object.entries(row).find(([name]) =>
      normalizedNames.has(name.toLocaleLowerCase().replace(/[^a-z]/g, '')),
    );
    return entry?.[1];
  }

  private apiInputValue(value: unknown): string {
    return value === null || value === undefined ? '' : String(value);
  }

  private apiBooleanValue(value: unknown): boolean {
    return value === true || value === 1 ||
      (typeof value === 'string' && ['1', 'true', 'yes'].includes(value.trim().toLocaleLowerCase()));
  }

  private approvedOrdinaryHoursSaveValue(detail: DailyOvertimeDetail): number | null {
    if (detail.specialRate.trim()) {
      return null;
    }
    return this.approvedHoursForDetail(detail);
  }

  private totalSpecialOvertimeSaveValue(detail: DailyOvertimeDetail): number | null {
    const amount = this.dailySpecialOvertimeTotal(detail);
    return amount === '—' ? null : Number(amount);
  }

  private scheduleDailyDetailSave(employee: OvertimeEmployee, detail: DailyOvertimeDetail): void {
    const key = `${this.employeeKey(employee)}|${detail.date}`;
    const existingTimer = this.dailySaveTimers.get(key);
    if (existingTimer !== undefined) {
      clearTimeout(existingTimer);
    }

    const specialRate = detail.specialRate.trim() ? Number(detail.specialRate) : null;
    const approvedDowntimeMinutes = this.approvedDowntimeMinutesForDetail(detail);
    const payload: OvertimeDailyDetailSavePayload = {
      employee_code: employee.EmployeeCode,
      attendance_date: detail.date,
      cpl_check: !!detail.cplChecked,
      approved_hours: this.approvedHoursForDetail(detail),
      approved_ordinary_hours: this.approvedOrdinaryHoursSaveValue(detail),
      approved_special_hours: this.approvedSpecialHoursForDetail(detail),
      total_ordinary_hours: this.approvedOrdinaryHoursForDetail(detail),
      total_special_hours: this.approvedSpecialHoursForDetail(detail),
      total_overtime_hours: this.approvedHoursForDetail(detail),
      total_special_overtime: this.totalSpecialOvertimeSaveValue(detail),
      approved_downtime_hours: (approvedDowntimeMinutes ?? 0) / 60,
      special_rate: specialRate !== null && Number.isFinite(specialRate) ? specialRate : null,
    };
    const timer = setTimeout(() => {
      this.dailySaveTimers.delete(key);
      this.pendingDailySavePayloads.delete(key);
      this.saveDailyDetailPayload(payload);
    }, 350);
    this.dailySaveTimers.set(key, timer);
    this.pendingDailySavePayloads.set(key, payload);
  }

  private saveDailyDetailPayload(payload: OvertimeDailyDetailSavePayload): void {
    this.overtimeListService.saveOvertimeDailyDetail(payload).subscribe({
      error: (error: unknown) => {
        void this.alertService.error(
          'Daily Overtime Details Not Saved',
          formatApiErrorMessage(error, `Daily overtime details for ${payload.attendance_date} could not be saved.`),
        );
      },
    });
  }

  private clearDailySaveTimers(): void {
    for (const timer of this.dailySaveTimers.values()) {
      clearTimeout(timer);
    }
    this.dailySaveTimers.clear();
    this.pendingDailySavePayloads.clear();
  }

  private dailyDetailsForEmployee(employee: OvertimeEmployee): DailyOvertimeDetail[] | undefined {
    const employeeKey = this.employeeKey(employee);
    const activeEmployeeKey = this.dailyDetailsEmployeeKey();
    const activeDetails = this.dailyDetails();
    const cachedDetails = this.dailyDetailsCache.get(`${this.selectedMonth()}|${employeeKey}`);
    if (cachedDetails !== undefined) {
      return cachedDetails;
    }
    if (
      activeEmployeeKey === employeeKey &&
      !this.dailyDetailsLoading() &&
      !this.dailyDetailsError()
    ) {
      return activeDetails;
    }
    return undefined;
  }

  private approvedDowntimeMinutesForDetail(detail: DailyOvertimeDetail): number | null {
    const effectiveDowntimeMinutes = this.effectiveDowntimeMinutes(detail);
    if (effectiveDowntimeMinutes === 0 &&
      (this.isPunchMissing(detail.punchIn) || this.isPunchMissing(detail.punchOut))) {
      return 0;
    }
    if (detail.approvedDowntimeHours.trim()) {
      const approvedHours = Number(detail.approvedDowntimeHours);
      return Number.isFinite(approvedHours) && approvedHours >= 0
        ? approvedHours * 60
        : null;
    }
    return this.effectiveDowntimeMinutes(detail);
  }

  private downtimeAmountForPosting(employee: OvertimeEmployee): number | null {
    const details = this.dailyDetailsForEmployee(employee);
    if (details === undefined) {
      return employee.calculatedDowntimeAmount;
    }

    let total = 0;
    for (const detail of details) {
      const dailyTotal = this.dailyDowntimeTotal(detail);
      if (dailyTotal === '—') {
        return null;
      }
      total += Number(dailyTotal);
    }
    return roundPayrollAmount(total);
  }

  private overtimeAmountForPosting(employee: OvertimeEmployee): number | null {
    const displayedTotalAmount = this.totalOvertimeAmount(employee);
    if (displayedTotalAmount !== '—') {
      return roundPayrollAmount(Number(displayedTotalAmount));
    }

    const details = this.dailyDetailsForEmployee(employee);
    if (details === undefined) {
      return employee.calculatedOvertimeAmount;
    }

    let total = 0;
    for (const detail of details) {
      const dailyTotal = this.dailyOvertimeTotal(detail);
      if (dailyTotal === '—') {
        return null;
      }
      total += Number(dailyTotal);
    }
    return roundPayrollAmount(total);
  }

  private calculateDailyDetails(
    employee: OvertimeEmployee,
    employeeAttendance: Map<string, AttendanceDailyRecord>,
    fromDate: string,
    toDate: string,
  ): DailyOvertimeDetail[] {
    const employeeCode = this.normalizeEmployeeKey(employee.EmployeeCode);
    const shiftsByDate = this.rosterShiftsByDate(employeeCode, fromDate, toDate);

    const attendanceByDate = new Map([...employeeAttendance].filter(([date]) =>
      date >= fromDate && date <= toDate,
    ));

    const dates = [...new Set([...shiftsByDate.keys(), ...attendanceByDate.keys()])].sort();
    const daysInMonth = Number(toDate.slice(-2));
    return dates.map((date) => {
      const attendance = attendanceByDate.get(date);
      const shift = shiftsByDate.get(date) ?? '';
      const shiftHours = shift ? this.shiftHoursForAssignment(shift, this.shiftAllocations, this.workstations) : null;
      const shiftMinutes = this.durationToMinutes(shiftHours);
      const workingMinutes = attendance?.WorkingMinutes ?? 0;
      const hasMissingPunch = this.isPunchMissing(attendance?.PunchIn) ||
        this.isPunchMissing(attendance?.PunchOut);
      return {
        date,
        shift: shift ? this.shiftLabelForAssignment(shift) : 'No shift assigned',
        shiftHours,
        punchIn: attendance ? formatPunchTime(attendance.PunchIn) : '—',
        punchOut: attendance ? formatPunchTime(attendance.PunchOut) : '—',
        workingHours: attendance ? this.formatDuration(workingMinutes) : null,
        cplChecked: false,
        overtimeHours: attendance && shiftMinutes !== null
          ? this.formatDuration(Math.max(0, workingMinutes - shiftMinutes))
          : null,
        approvedHours: '',
        downtimeHours: shiftMinutes === null
          ? null
          : hasMissingPunch
            ? '0h'
            : this.formatDuration(Math.max(0, shiftMinutes - workingMinutes)),
        approvedDowntimeHours: '',
        regularRate: this.overtimeRate(employee),
        specialRate: '',
        downtimeRate: this.downtimeRate(employee),
      };
    });
  }

  private indexAttendanceByEmployeeDate(
    attendanceByEmployeeDay: Map<string, AttendanceDailyRecord>,
  ): Map<string, Map<string, AttendanceDailyRecord>> {
    const indexedAttendance = new Map<string, Map<string, AttendanceDailyRecord>>();
    for (const [key, attendance] of attendanceByEmployeeDay) {
      const separatorIndex = key.lastIndexOf('|');
      if (separatorIndex < 1) {
        continue;
      }

      const employeeKey = key.slice(0, separatorIndex).trim().toLocaleLowerCase();
      const date = this.dateValue(attendance.AttendanceDate);
      if (!employeeKey || !date) {
        continue;
      }

      let employeeAttendance = indexedAttendance.get(employeeKey);
      if (!employeeAttendance) {
        employeeAttendance = new Map<string, AttendanceDailyRecord>();
        indexedAttendance.set(employeeKey, employeeAttendance);
      }
      employeeAttendance.set(date, attendance);
    }
    return indexedAttendance;
  }

  private optionalNonNegativeValue(value: string | number | null): string {
    if (value === null || String(value).trim() === '') {
      return '';
    }
    const parsed = Number(value);
    return Number.isFinite(parsed) ? String(Math.max(0, parsed)) : '';
  }

  private shiftLabelForAssignment(shift: string): string {
    const normalizedShift = shift.trim().toLocaleLowerCase();
    const shiftAllocation = this.shiftAllocations.find((record) =>
      [record.id, record.code, record.shift, record.name]
        .some((value) => value.trim().toLocaleLowerCase() === normalizedShift),
    );
    if (shiftAllocation?.name && shiftAllocation.name.trim().toLocaleLowerCase() !== normalizedShift) {
      return `${shiftAllocation.name} (${shift})`;
    }

    const workstation = this.workstations.find((record) =>
      [record.code, String(record.id), record.shift, record.name, record.description]
        .some((value) => value.trim().toLocaleLowerCase() === normalizedShift),
    );
    if (workstation?.name && workstation.name.trim().toLocaleLowerCase() !== normalizedShift) {
      return `${workstation.name} (${shift})`;
    }
    return shift;
  }

  private calculateMonthlyHours(
    employee: OvertimeEmployee,
    employeeAttendance: Map<string, AttendanceDailyRecord>,
    fromDate: string,
    toDate: string,
  ): Pick<
    OvertimeEmployee,
    'workingHours' | 'shiftHours' | 'calculatedOvertimeHours' | 'calculatedOvertimeAmount' |
    'calculatedOrdinaryOvertimeAmount' |
    'calculatedOrdinaryOvertimeHours' | 'calculatedSpecialOvertimeHours' |
    'calculatedSpecialOvertimeAmount' | 'calculatedDowntimeHours' | 'calculatedDowntimeAmount'
  > {
    let totalWorkingMinutes = 0;
    let totalShiftMinutes = 0;
    let totalOvertimeMinutes = 0;
    let totalOvertimeAmount = 0;
    let totalDowntimeMinutes = 0;
    let totalDowntimeAmount = 0;
    let hasAttendance = false;
    let hasShiftHours = false;
    let overtimeAmountAvailable = true;
    let downtimeAmountAvailable = true;
    const employeeCode = this.normalizeEmployeeKey(employee.EmployeeCode);
    const daysInMonth = Number(toDate.slice(-2));
    const shiftsByDate = this.rosterShiftsByDate(employeeCode, fromDate, toDate);

    for (const [date, attendance] of employeeAttendance) {
      if (date < fromDate || date > toDate) {
        continue;
      }

      hasAttendance = true;
      totalWorkingMinutes += attendance.WorkingMinutes;
      const shift = shiftsByDate.get(date);
      if (shift === undefined) {
        continue;
      }
      const shiftMinutes = this.durationToMinutes(
        this.shiftHoursForAssignment(shift, this.shiftAllocations, this.workstations),
      );
      if (shiftMinutes === null) {
        continue;
      }
      hasShiftHours = true;
      totalShiftMinutes += shiftMinutes;
      const overtimeMinutes = Math.max(0, attendance.WorkingMinutes - shiftMinutes);
      totalOvertimeMinutes += overtimeMinutes;
      if (overtimeMinutes > 0) {
        const rate = this.overtimeRate(employee);
        if (rate === null) {
          overtimeAmountAvailable = false;
        } else {
          totalOvertimeAmount += Number(((overtimeMinutes / 60) * rate).toFixed(2));
        }
      }
      const hasMissingPunch = this.isPunchMissing(attendance.PunchIn) ||
        this.isPunchMissing(attendance.PunchOut);
      const downtimeMinutes = hasMissingPunch
        ? 0
        : Math.max(0, shiftMinutes - attendance.WorkingMinutes);
      totalDowntimeMinutes += downtimeMinutes;
      if (downtimeMinutes > 0) {
        const rate = this.downtimeRate(employee);
        if (rate === null) {
          downtimeAmountAvailable = false;
        } else {
          totalDowntimeAmount += roundPayrollAmount((downtimeMinutes / 60) * rate);
        }
      }
    }

    return {
      workingHours: hasAttendance ? this.formatDuration(totalWorkingMinutes) : null,
      shiftHours: hasShiftHours ? this.formatDuration(totalShiftMinutes) : null,
      calculatedOvertimeHours: hasAttendance && hasShiftHours
        ? this.formatDuration(totalOvertimeMinutes)
        : null,
      calculatedOvertimeAmount: hasAttendance && hasShiftHours && overtimeAmountAvailable
        ? roundPayrollAmount(totalOvertimeAmount)
        : null,
      calculatedOrdinaryOvertimeAmount: hasAttendance && hasShiftHours && overtimeAmountAvailable
        ? roundPayrollAmount(totalOvertimeAmount)
        : null,
      calculatedOrdinaryOvertimeHours: hasAttendance && hasShiftHours
        ? this.formatDuration(totalOvertimeMinutes)
        : null,
      calculatedSpecialOvertimeHours: hasAttendance && hasShiftHours
        ? this.formatDuration(0)
        : null,
      calculatedSpecialOvertimeAmount: hasAttendance && hasShiftHours ? 0 : null,
      calculatedDowntimeHours: hasAttendance && hasShiftHours
        ? this.formatDuration(totalDowntimeMinutes)
        : null,
      calculatedDowntimeAmount: hasAttendance && hasShiftHours && downtimeAmountAvailable
        ? roundPayrollAmount(totalDowntimeAmount)
        : null,
    };
  }

  private postedEmployeeKeys(records: OvertimeListRecord[], month: string): Set<string> {
    const keys = new Set<string>();
    for (const record of records) {
      const values = record.values;
      const flag = Object.entries(values).find(([key]) =>
        key.toLocaleLowerCase().replace(/[^a-z]/g, '') === 'flag',
      )?.[1];
      if (flag === false || String(flag ?? '').trim() === '0') {
        continue;
      }
      const employeeKey = values['employeeId'] ?? values['employee_id'] ??
        values['employeeCode'] ?? values['employee_code'] ?? values['EmployeeCode'];
      const overtimeDate = Object.entries(values).find(([key]) =>
        ['overtimedate', 'otdate', 'date'].includes(key.toLocaleLowerCase().replace(/[^a-z]/g, '')),
      )?.[1];
      const overtimeMonth = overtimeDate instanceof Date
        ? `${overtimeDate.getFullYear()}-${String(overtimeDate.getMonth() + 1).padStart(2, '0')}`
        : typeof overtimeDate === 'string'
          ? overtimeDate.trim().match(/^\d{4}-\d{2}/)?.[0]
          : undefined;
      if (
        employeeKey !== undefined &&
        employeeKey !== null &&
        String(employeeKey).trim() &&
        overtimeMonth === month
      ) {
        keys.add(String(employeeKey).trim());
      }
    }
    return keys;
  }

  private shiftHoursForAssignment(
    shift: string,
    shiftAllocations: EmployeeShiftAllocationRecord[],
    workstations: WorkstationRecord[],
  ): string | null {
    const assignedShift = shift.trim().toLocaleLowerCase();
    if (['off', 'hol', 'l'].includes(assignedShift)) {
      return '0h';
    }

    const shiftAllocation = shiftAllocations.find((record) =>
      [record.id, record.code, record.shift, record.name]
        .some((value) => value.trim().toLocaleLowerCase() === assignedShift),
    );
    if (shiftAllocation?.startTime && shiftAllocation.endTime) {
      return this.shiftDuration(shiftAllocation.startTime, shiftAllocation.endTime);
    }

    const workstation = workstations.find((record) =>
      [record.code, String(record.id), record.shift, record.name, record.description]
        .some((value) => value.trim().toLocaleLowerCase() === assignedShift),
    );
    if (!workstation) {
      return null;
    }

    return this.shiftDuration(workstation.officeInTime, workstation.officeOutTime);
  }

  private shiftDuration(startTime: string, endTime: string): string | null {
    const start = this.timeInMinutes(startTime);
    const end = this.timeInMinutes(endTime);
    if (start === null || end === null) {
      return null;
    }
    const duration = (end - start + 24 * 60) % (24 * 60);
    const hours = Math.floor(duration / 60);
    const minutes = duration % 60;
    return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
  }

  private rosterShiftsByDate(
    employeeCode: string,
    fromDate: string,
    toDate: string,
  ): Map<string, string> {
    if (this.indexedRosterRecords !== this.rosterRecords) {
      this.rosterAssignmentsByEmployeeDate.clear();
      for (const assignment of this.rosterRecords) {
        const employeeKey = this.normalizeEmployeeKey(assignment.employee_id);
        const date = this.dateValue(assignment.shift_date);
        if (!employeeKey || !date) {
          continue;
        }

        let assignmentsByDate = this.rosterAssignmentsByEmployeeDate.get(employeeKey);
        if (!assignmentsByDate) {
          assignmentsByDate = new Map<string, EmployeeRosterListRecord>();
          this.rosterAssignmentsByEmployeeDate.set(employeeKey, assignmentsByDate);
        }

        const current = assignmentsByDate.get(date);
        if (!current || this.compareRosterRecordVersion(current, assignment) <= 0) {
          assignmentsByDate.set(date, assignment);
        }
      }
      this.indexedRosterRecords = this.rosterRecords;
    }

    const assignmentsByDate = this.rosterAssignmentsByEmployeeDate.get(employeeCode);
    if (!assignmentsByDate) {
      return new Map<string, string>();
    }

    const shiftsByDate = new Map<string, string>();
    for (const [date, assignment] of assignmentsByDate) {
      if (date >= fromDate && date <= toDate) {
        shiftsByDate.set(date, assignment.shift);
      }
    }
    return shiftsByDate;
  }

  private compareRosterRecordVersion(
    left: EmployeeRosterListRecord,
    right: EmployeeRosterListRecord,
  ): number {
    const leftTimestamp = Date.parse(left.updated_at || left.created_at || '');
    const rightTimestamp = Date.parse(right.updated_at || right.created_at || '');
    if (Number.isFinite(leftTimestamp) && Number.isFinite(rightTimestamp) && leftTimestamp !== rightTimestamp) {
      return leftTimestamp - rightTimestamp;
    }

    const leftId = Number(left.id);
    const rightId = Number(right.id);
    if (Number.isFinite(leftId) && Number.isFinite(rightId) && leftId !== rightId) {
      return leftId - rightId;
    }

    return 0;
  }

  private normalizeEmployeeKey(value: string): string {
    return canonicalizeEmployeeCodeValue(value).trim().toLocaleLowerCase();
  }

  private dateValue(value: string): string {
    return value.trim().match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? '';
  }

  private localDateValue(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  private isValidMonth(value: string): boolean {
    const match = value.match(/^(\d{4})-(\d{2})$/);
    if (!match) {
      return false;
    }
    const month = Number(match[2]);
    return month >= 1 && month <= 12;
  }

  private timeInMinutes(value: string): number | null {
    const match = value.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (!match) {
      return null;
    }
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    return hours < 24 && minutes < 60 ? hours * 60 + minutes : null;
  }

  private durationToMinutes(value: string | null): number | null {
    if (!value?.trim()) {
      return null;
    }
    const text = value.trim();
    const clockFormat = text.match(/^(\d{1,3}):(\d{2})$/);
    if (clockFormat) {
      const minutes = Number(clockFormat[2]);
      return minutes < 60 ? Number(clockFormat[1]) * 60 + minutes : null;
    }

    const parts = [...text.matchAll(/(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes)/gi)];
    if (parts.length) {
      return parts.reduce((total, part) => {
        const amount = Number(part[1]);
        return total + (part[2].toLocaleLowerCase().startsWith('h') ? amount * 60 : amount);
      }, 0);
    }

    const numericHours = Number(text);
    return Number.isFinite(numericHours) && numericHours >= 0 ? numericHours * 60 : null;
  }

  private isYes(value: unknown): boolean {
    return value === true || ['yes', 'true', '1'].includes(String(value ?? '').trim().toLocaleLowerCase());
  }
}
