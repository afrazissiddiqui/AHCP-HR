import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import {
  Subscription,
  catchError,
  concatMap,
  from,
  last,
  map,
  of,
  retry,
  switchMap,
  tap,
  throwError,
  timer,
  toArray,
} from 'rxjs';
import { finalize } from 'rxjs/operators';
import * as XLSX from 'xlsx';
import {
  ApplicationFormRecord,
  ApplicationFormService,
} from '../../../../../services/application-form.service';
import { AlertService } from '../../../../../services/alert.service';
import { AuthService } from '../../../../../services/auth.service';
import { FormDraftService } from '../../../../../services/form-draft.service';
import {
  LoanAdvanceRecord,
  LoanAdvanceService,
} from '../../../../../services/loan-advance.service';
import {
  LeaveApplicationRecord,
  LeaveApplicationService,
} from '../../../../../services/leave-application.service';
import { OvertimeListRecord, OvertimeListService } from '../../../../../services/overtime-list.service';
import {
  PayrollProcessingService,
  PayrollProcessingDetailPayload,
  PayrollProcessingSubmitPayload,
  PayrollSapDocEntry,
  extractPayrollSapDocEntries,
} from '../../../../../services/payroll-processing.service';
import { SystemLogsService } from '../../../../../services/system-logs.service';
import {
  AttendanceManagementService,
  canonicalAttendanceKey,
} from '../../../../../services/attendance-management.service';
import {
  latestSubmittedCumulativeOvertimeHours,
  sumSubmittedTotalDownTimeAmount,
  latestSubmittedTotalOvertimeAmount,
} from '../payroll-overtime.util';
import {
  computePayrollLeaveDeduction,
  countPayrollLeaveDays,
  PayrollLeaveDayCounts,
  payrollLeaveSearchEmployeeCode,
} from '../payroll-leave.util';
import {
  DEFAULT_MINIMUM_WAGE,
  PayrollSetupService,
  computeBasicSalary,
  computeEobiContributions,
  computeFuelAllowance,
  computeGratuity,
  computeGrossSalary,
  computeGrossSalaryBreakdown,
  computeGrossSalaryPayables,
  computeMedicalAllowance,
  computeProvidentFund,
  computeYearsOfService,
} from '../../payroll-setup/payroll-setup.service';
import {
  isPayrollDraftSnapshot,
  PAYROLL_EDITABLE_FIELDS,
  PayrollDraftSnapshot,
  PayrollEditableField,
} from './payroll-draft';
import {
  computeMonthlyWithholdingTax,
  WithholdingTaxRecord,
  WithholdingTaxService,
} from '../../../../../services/withholding-tax.service';
import {
  GL_ACCOUNT_BRANCH_OPTIONS,
  resolveBranchCode,
} from '../../../../setup/gl-account-determination/gl-account-branch.options';
import { formatApiErrorMessage } from '../../../../../utils/api-error.util';
import {
  buildPaginationFooterItems,
  paginationItemTrack,
  PaginationFooterItem,
} from '../../../../../utils/pagination.util';
import { ApplicationDetailDialogComponent } from '../../../Application-Form/application-detail-dialog/application-detail-dialog';
import {
  computeSocialSecurityKpk,
  computeSocialSecurityPunjab,
} from '../payroll-social-security.util';

export interface PayrollProcessRow {
  apiId: string;
  employeeCode: string;
  legacyCode: string;
  personName: string;
  username: string;
  designation: string;
  department: string;
  employeeCategory: string;
  employmentNature: string;
  employmentType: string;
  jobTitle: string;
  location: string;
  workGradeLevel: string;
  dateOfJoining: string;
  yearsOfService: number;
  overtimeApplicable: boolean;
  allowancesApplicable: boolean;
  eobiApplicable: boolean;
  providentApplicable: boolean;
  basicSalary: number;
  grossSalary: number;
  grossSalaryInCash: number;
  grossSalaryInBank: number;
  paymentMode: string;
  medicalAllowance: number;
  allowedLiters: number;
  monthlyFuelRate: number;
  fuelAllowance: number;
  mobileAllowance: number;
  carAllowance: number;
  otherAllowances: number;
  bonus: number;
  lastMonthGrossSalary: number;
  overtimeHours: number;
  downTime: number;
  overtime: number;
  providentFund: number;
  providentFundEmployer: number;
  socialSecurityPunjab: number;
  socialSecurityKpk: number;
  gratuity: number;
  eobiEmployee: number;
  eobiEmployer: number;
  arrears: number;
  loanAdjustment: number;
  loanAdvForm: number;
  lateAttendDeduction: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
  costToCompany: number;
  taxDeduction: number;
  approved: boolean;
  grossPayableCash?: number;
  totalEarnings?: number;
  netPayable?: number;
  netPayableAfterTax?: number;
  netPayableManagement?: number;
}

const PAYROLL_PROFILE_REQUEST_INTERVAL_MS = 1100;

function payrollProfileRetryDelay(error: unknown, retryCount: number) {
  if (!(error instanceof HttpErrorResponse) || error.status !== 429) {
    return throwError(() => error);
  }

  const retryAfter = error.headers.get('Retry-After');
  const retryAfterSeconds = retryAfter ? Number(retryAfter) : Number.NaN;
  const retryAfterDate = retryAfter ? Date.parse(retryAfter) : Number.NaN;
  const serverDelay = Number.isFinite(retryAfterSeconds)
    ? Math.max(0, retryAfterSeconds * 1000)
    : Number.isFinite(retryAfterDate)
      ? Math.max(0, retryAfterDate - Date.now())
      : 1000 * 2 ** (retryCount - 1);

  return timer(serverDelay);
}

interface PayrollEmployeeLeaveResult {
  employeeCode: string;
  records: LeaveApplicationRecord[];
  error?: unknown;
}

export type PayrollColumnTone =
  | 'salary'
  | 'allowances'
  | 'bonuses'
  | 'providentFund'
  | 'socialSecurity'
  | 'eobi'
  | 'other'
  | 'loan'
  | 'final'
  | 'approval';

export type PayrollColumnType = 'currency' | 'readonly' | 'readonly-pill' | 'approval' | 'print';

export interface PayrollColumnGroup {
  id: string;
  label: string;
  tone: PayrollColumnTone;
}

export interface PayrollColumnDef {
  key: string;
  label: string;
  groupId: string;
  type: PayrollColumnType;
  minWidth: number;
}

interface PayrollMonthOption {
  value: number;
  label: string;
}

const PAYROLL_DRAFT_KEY = 'payroll:processing:create';
const PAYROLL_DRAFT_VERSION = 1;

@Component({
  selector: 'app-add-payroll-process',
  standalone: true,
  imports: [CommonModule, FormsModule, ApplicationDetailDialogComponent],
  templateUrl: './add-payroll-process.html',
  styleUrl: './add-payroll-process.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AddPayrollProcessComponent implements OnInit {
  private readonly applicationFormService = inject(ApplicationFormService);
  private readonly alertService = inject(AlertService);
  private readonly authService = inject(AuthService);
  private readonly formDraftService = inject(FormDraftService);
  private readonly loanAdvanceService = inject(LoanAdvanceService);
  private readonly leaveApplicationService = inject(LeaveApplicationService);
  private readonly overtimeListService = inject(OvertimeListService);
  private readonly payrollSetupService = inject(PayrollSetupService);
  private readonly payrollProcessingService = inject(PayrollProcessingService);
  private readonly attendanceManagementService = inject(AttendanceManagementService);
  private readonly systemLogsService = inject(SystemLogsService);
  private readonly route = inject(ActivatedRoute);
  private readonly withholdingTaxService = inject(WithholdingTaxService);
  private readonly router = inject(Router);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);

  readonly employeeSummaries = signal<ApplicationFormRecord[]>([]);
  readonly editingPayrollRows = signal<PayrollProcessRow[]>([]);
  readonly overtimeRecords = signal<OvertimeListRecord[]>([]);
  readonly rowCache = signal<Map<string, PayrollProcessRow>>(new Map());
  readonly loading = signal(true);
  readonly loadingPageDetails = signal(false);
  readonly loadingOvertimeRecords = signal(true);
  readonly loadingLeaveDays = signal(false);
  readonly leaveDaysLoadFailed = signal(false);
  readonly loadingPayrollWorkingDays = signal(false);
  readonly payrollWorkingDaysLoadFailed = signal(false);
  readonly exporting = signal(false);
  readonly saving = signal(false);
  readonly postingToSap = signal(false);
  readonly editingId = signal<number | null>(null);
  readonly recordStatus = signal<'Draft' | 'Posted'>('Draft');
  readonly loadingPayrollRecord = signal(false);
  readonly currentPage = signal(1);
  readonly pageSize = signal(10);
  readonly pageSizeOptions = [10, 25, 50, 100];
  readonly remarks = signal('');
  readonly fuelPriceAdjust = signal(0);
  readonly minimumWageAdjust = this.payrollSetupService.minimumWage;
  readonly hasSavedDraft = signal(false);
  readonly draftRestored = signal(false);
  readonly searchText = signal('');
  readonly selectedBranch = signal('');
  readonly branchOptions = GL_ACCOUNT_BRANCH_OPTIONS;
  readonly allApprovalsSelected = signal(false);
  readonly selectedMonth = signal(new Date().getMonth() + 1);
  readonly selectedYear = signal(new Date().getFullYear());
  readonly monthOptions: PayrollMonthOption[] = [
    { value: 1, label: 'January' },
    { value: 2, label: 'February' },
    { value: 3, label: 'March' },
    { value: 4, label: 'April' },
    { value: 5, label: 'May' },
    { value: 6, label: 'June' },
    { value: 7, label: 'July' },
    { value: 8, label: 'August' },
    { value: 9, label: 'September' },
    { value: 10, label: 'October' },
    { value: 11, label: 'November' },
    { value: 12, label: 'December' },
  ];
  readonly yearOptions = this.buildYearOptions();
  readonly loggedInUserName = signal('—');
  readonly loggedInUserId = signal('—');
  readonly detailOpen = signal(false);
  readonly detailLoading = signal(false);
  readonly detailRecord = signal<ApplicationFormRecord | null>(null);
  readonly withholdingTaxBrackets = signal<WithholdingTaxRecord[]>([]);

  private readonly fixedPane = viewChild<ElementRef<HTMLElement>>('fixedPane');
  private readonly scrollPane = viewChild<ElementRef<HTMLElement>>('scrollPane');
  private syncingScroll = false;
  private pageDetailsSub?: Subscription;
  private leaveDaysSub?: Subscription;
  private workingDaysSub?: Subscription;
  private pageDetailsGeneration = 0;
  private readonly payrollDetailsLoaded = new Set<string>();
  private leaveDaysByEmployee = new Map<string, PayrollLeaveDayCounts>();
  private leaveDaysMonth = '';
  private readonly payrollWorkingDaysByEmployee = signal(new Map<string, number>());
  private payrollWorkingDaysMonth = '';
  private payrollWorkingDaysLoaded = false;
  private readonly lastMonthGrossSalaryCache = new Map<string, number>();
  private readonly approvalOverrides = signal<Map<string, boolean>>(new Map());
  private readonly savedPayrollDetails = new Map<string, PayrollProcessingDetailPayload>();
  private readonly rowDraftOverrides = new Map<
    string,
    Partial<Record<PayrollEditableField, number>>
  >();
  private readonly initialMinimumWageAdjust = DEFAULT_MINIMUM_WAGE;

  readonly currencyCode = 'PKR';

  readonly columnGroups: PayrollColumnGroup[] = [
    { id: 'salary', label: 'Salary', tone: 'salary' },
    { id: 'allowances', label: 'Allowances', tone: 'allowances' },
    { id: 'bonuses', label: 'Bonuses', tone: 'bonuses' },
    { id: 'providentFund', label: 'Provident Fund', tone: 'providentFund' },
    { id: 'socialSecurity', label: 'Social Security', tone: 'socialSecurity' },
    { id: 'eobi', label: 'EOBI', tone: 'eobi' },
    { id: 'other', label: 'End Of Service Benefits', tone: 'other' },
    { id: 'loan', label: 'Adjustments', tone: 'loan' },
    { id: 'final', label: 'Final Totals', tone: 'final' },
    { id: 'approval', label: 'Approval', tone: 'approval' },
  ];

  readonly payrollColumns: PayrollColumnDef[] = [
    { key: 'totalWorkingDays', label: 'Total Present Days', groupId: 'salary', type: 'readonly', minWidth: 168 },
    { key: 'basicSalary', label: 'Basic Salary', groupId: 'salary', type: 'readonly', minWidth: 152 },
    { key: 'grossSalary', label: 'Gross Salary', groupId: 'salary', type: 'readonly', minWidth: 152 },
    { key: 'grossSalaryInCash', label: 'Gross Salary in Cash', groupId: 'salary', type: 'readonly', minWidth: 176 },
    { key: 'grossSalaryInBank', label: 'Gross Salary in Bank', groupId: 'salary', type: 'readonly', minWidth: 176 },
    { key: 'medicalAllowance', label: 'Medical', groupId: 'allowances', type: 'readonly', minWidth: 145 },
    { key: 'allowedLiters', label: 'Petrol Liters', groupId: 'allowances', type: 'readonly', minWidth: 120 },
    { key: 'fuelAllowance', label: 'Fuel', groupId: 'allowances', type: 'readonly', minWidth: 145 },
    { key: 'mobileAllowance', label: 'Mobile', groupId: 'allowances', type: 'currency', minWidth: 145 },
    { key: 'carAllowance', label: 'Car', groupId: 'allowances', type: 'currency', minWidth: 145 },
    { key: 'otherAllowances', label: 'Other', groupId: 'allowances', type: 'currency', minWidth: 145 },
    { key: 'bonus', label: 'Bonus', groupId: 'bonuses', type: 'currency', minWidth: 145 },
    { key: 'overtimeHours', label: 'Overtime Hours (Month Total)', groupId: 'bonuses', type: 'currency', minWidth: 190 },
    { key: 'overtime', label: 'Overtime', groupId: 'bonuses', type: 'readonly', minWidth: 145 },
    { key: 'providentFundEmployer', label: 'P.Fund (Employer)', groupId: 'providentFund', type: 'readonly', minWidth: 152 },
    { key: 'providentFund', label: 'P.Fund (Employee)', groupId: 'providentFund', type: 'readonly', minWidth: 152 },
    { key: 'socialSecurityPunjab', label: 'Punjab', groupId: 'socialSecurity', type: 'readonly', minWidth: 145 },
    { key: 'socialSecurityKpk', label: 'KPK', groupId: 'socialSecurity', type: 'readonly', minWidth: 145 },
    { key: 'eobiEmployer', label: 'EOBI (Employer)', groupId: 'eobi', type: 'readonly', minWidth: 152 },
    { key: 'eobiEmployee', label: 'EOBI (Employee)', groupId: 'eobi', type: 'readonly', minWidth: 152 },
    { key: 'arrears', label: 'Arrears', groupId: 'other', type: 'currency', minWidth: 145 },
    { key: 'gratuity', label: 'Gratuity', groupId: 'other', type: 'currency', minWidth: 145 },
    { key: 'paidLeaveDays', label: 'Paid', groupId: 'loan', type: 'readonly', minWidth: 110 },
    { key: 'unpaidLeaveDays', label: 'Unpaid Leave', groupId: 'loan', type: 'readonly', minWidth: 130 },
    { key: 'downTime', label: 'DownTime', groupId: 'loan', type: 'readonly', minWidth: 130 },
    { key: 'loanAdjustment', label: 'Loan Deduction', groupId: 'loan', type: 'currency', minWidth: 158 },
    { key: 'loanAdvForm', label: 'Advance Deduction', groupId: 'loan', type: 'currency', minWidth: 152 },
    { key: 'lateAttendDeduction', label: 'Leaves Deduction', groupId: 'loan', type: 'currency', minWidth: 182 },
    // { key: 'costToCompany', label: 'Cost to Company', groupId: 'final', type: 'currency', minWidth: 168 },
    { key: 'netPayable', label: 'Gross Payable Bank', groupId: 'final', type: 'readonly', minWidth: 160 },
    { key: 'grossPayableCash', label: 'Gross Payable Cash', groupId: 'final', type: 'readonly', minWidth: 176 },
    { key: 'taxDeduction', label: 'Tax Deduction', groupId: 'final', type: 'readonly', minWidth: 160 },
    { key: 'netPayableAfterTax', label: 'Net Payable (TAX)', groupId: 'final', type: 'readonly', minWidth: 160 },
    { key: 'netPayableManagement', label: 'Net Payable (Management)', groupId: 'final', type: 'readonly', minWidth: 240 },
    // { key: 'totalEarnings', label: 'Total Earnings', groupId: 'final', type: 'readonly-pill', minWidth: 168 },
    // { key: 'finalGrossSalary', label: 'Gross Salary', groupId: 'final', type: 'readonly', minWidth: 152 },
    { key: 'approved', label: 'Approval', groupId: 'approval', type: 'approval', minWidth: 96 },
    { key: 'paySlip', label: 'Pay Slip', groupId: 'approval', type: 'print', minWidth: 120 },
  ];

  readonly scrollMinWidth = computed(() =>
    this.payrollColumns.reduce((sum, col) => sum + col.minWidth, 0),
  );

  readonly filteredEmployeeSummaries = computed(() => {
    const list = this.employeeSummaries();
    const branch = this.selectedBranch();
    const search = this.searchText().trim().toLowerCase();
    const branchFiltered = branch
      ? list.filter(
          (record) =>
            resolveBranchCode(record.detail?.personalInfo.branchLocation ?? '') === branch,
        )
      : list;
    if (!search) {
      return branchFiltered;
    }

    return branchFiltered.filter((record) => {
      const haystack = [
        record.EmployeeName,
        record.EmployeeCode,
        record.apiId,
        record.Department,
        record.Designation,
      ]
        .map((value) => String(value ?? '').toLowerCase())
        .join(' ');
      return haystack.includes(search);
    });
  });

  readonly filteredEditingPayrollRows = computed(() => {
    const branch = this.selectedBranch();
    const search = this.searchText().trim().toLowerCase();
    const cache = this.rowCache();
    return this.editingPayrollRows().map((row) => cache.get(row.apiId) ?? row).filter((row) => {
      if (branch && resolveBranchCode(row.location) !== branch) {
        return false;
      }
      if (!search) {
        return true;
      }
      return [
        row.personName,
        row.employeeCode,
        row.apiId,
        row.department,
        row.designation,
      ].some((value) => String(value ?? '').toLowerCase().includes(search));
    });
  });

  readonly displayedEmployeeCount = computed(() =>
    this.editingId() === null
      ? this.filteredEmployeeSummaries().length
      : this.filteredEditingPayrollRows().length,
  );

  readonly totalEmployeeCount = computed(() =>
    this.editingId() === null
      ? this.employeeSummaries().length
      : this.editingPayrollRows().length,
  );

  readonly paginatedRows = computed(() => {
    if (this.editingId() !== null) {
      const rows = this.filteredEditingPayrollRows();
      const start = (this.currentPage() - 1) * this.pageSize();
      return rows.slice(start, start + this.pageSize());
    }
    const cache = this.rowCache();
    return this.currentPageSummaries().map((summary) => {
      const id = this.resolveEmployeeKey(summary);
      return cache.get(id) ?? this.buildPlaceholderRowFromSummary(summary);
    });
  });

  readonly currentPageSummaries = computed(() => {
    const list = this.filteredEmployeeSummaries();
    const start = (this.currentPage() - 1) * this.pageSize();
    return list.slice(start, start + this.pageSize());
  });

  readonly totalPages = computed(() =>
    Math.max(1, Math.ceil(this.displayedEmployeeCount() / this.pageSize())),
  );

  readonly paginationFooterItems = computed((): PaginationFooterItem[] =>
    buildPaginationFooterItems(this.totalPages(), this.currentPage()),
  );

  readonly paginationItemTrack = paginationItemTrack;
  Math = Math;

  readonly skeletonRows = computed(() =>
    Array.from({ length: this.pageSize() }, (_, index) => index),
  );

  get isExcelExportDisabled(): boolean {
    return this.loading() ||
      this.loadingPageDetails() ||
      this.loadingOvertimeRecords() ||
      this.loadingLeaveDays() ||
      this.loadingPayrollWorkingDays() ||
      this.displayedEmployeeCount() === 0 ||
      this.exporting();
  }

  readonly groupTotals = computed(() => {
    const totals = {
      basicSalary: 0,
      grossSalary: 0,
      grossSalaryInCash: 0,
      grossSalaryInBank: 0,
      medicalAllowance: 0,
      allowedLiters: 0,
      fuelAllowance: 0,
      mobileAllowance: 0,
      carAllowance: 0,
      otherAllowances: 0,
      bonus: 0,
      overtimeHours: 0,
      overtime: 0,
      providentFund: 0,
      providentFundEmployer: 0,
      socialSecurityPunjab: 0,
      socialSecurityKpk: 0,
      gratuity: 0,
      eobiEmployee: 0,
      eobiEmployer: 0,
      arrears: 0,
      loanAdjustment: 0,
      loanAdvForm: 0,
      lateAttendDeduction: 0,
      paidLeaveDays: 0,
      unpaidLeaveDays: 0,
      downTime: 0,
      costToCompany: 0,
      taxDeduction: 0,
      netPayable: 0,
      grossPayableCash: 0,
      netPayableAfterTax: 0,
      netPayableManagement: 0,
      totalEarnings: 0,
      finalGrossSalary: 0,
      totalWorkingDays: 0,
    };

    for (const row of this.paginatedRows()) {
      if (!this.isRowLoaded(row.apiId)) {
        continue;
      }
      totals.basicSalary += row.basicSalary;
      totals.totalWorkingDays += this.payrollWorkingDaysByEmployee().get(
        canonicalAttendanceKey(row.employeeCode),
      ) ?? 0;
      totals.grossSalary += row.grossSalary;
      totals.grossSalaryInCash += row.grossSalaryInCash;
      totals.grossSalaryInBank += row.grossSalaryInBank;
      totals.medicalAllowance += row.medicalAllowance;
      totals.allowedLiters += row.allowedLiters;
      totals.fuelAllowance += row.fuelAllowance;
      totals.mobileAllowance += row.mobileAllowance;
      totals.carAllowance += row.carAllowance;
      totals.otherAllowances += row.otherAllowances;
      totals.bonus += row.bonus;
      totals.overtimeHours += row.overtimeHours;
      totals.overtime += row.overtime;
      totals.providentFund += row.providentFund;
      totals.providentFundEmployer += row.providentFundEmployer;
      totals.socialSecurityPunjab += row.socialSecurityPunjab;
      totals.socialSecurityKpk += row.socialSecurityKpk;
      totals.gratuity += row.gratuity;
      totals.eobiEmployee += row.eobiEmployee;
      totals.eobiEmployer += row.eobiEmployer;
      totals.arrears += row.arrears;
      totals.loanAdjustment += row.loanAdjustment;
      totals.loanAdvForm += row.loanAdvForm;
      totals.lateAttendDeduction += row.lateAttendDeduction;
      totals.paidLeaveDays += row.paidLeaveDays;
      totals.unpaidLeaveDays += row.unpaidLeaveDays;
      totals.downTime += row.downTime;
      totals.costToCompany += row.costToCompany;
      totals.taxDeduction += row.taxDeduction;
      totals.netPayable += row.netPayable ?? this.grossPayableForRow(row);
      totals.grossPayableCash += row.grossPayableCash ?? this.grossPayableCashForRow(row);
      totals.netPayableAfterTax += row.netPayableAfterTax ?? this.netPayableAfterTaxForRow(row);
      totals.netPayableManagement += row.netPayableManagement ?? this.netPayableManagementForRow(row);
      totals.totalEarnings += this.totalEarningsForRow(row);
      totals.finalGrossSalary += row.grossSalary;
    }

    return totals;
  });

  ngOnInit(): void {
    const routeId = this.route.snapshot.paramMap.get('id');
    const editId = routeId === null ? null : Number(routeId);
    if (editId !== null && Number.isSafeInteger(editId) && editId > 0) {
      this.editingId.set(editId);
      this.loadingPayrollRecord.set(true);
      this.loadPayrollRecord(editId);
    } else if (routeId !== null) {
      void this.alertService.errorAndWait('Invalid Payroll ID', 'The payroll process ID is invalid.')
        .then(() => this.back());
    } else {
      this.restoreDraft();
    }
    this.destroyRef.onDestroy(() => this.pageDetailsSub?.unsubscribe());
    this.destroyRef.onDestroy(() => {
      this.leaveDaysSub?.unsubscribe();
      this.workingDaysSub?.unsubscribe();
    });
    this.loadWithholdingTaxes();
    if (editId === null) {
      this.loadLoanAdvances();
      this.loadOvertimeRecords();
      this.loadEmployees();
    } else {
      this.loadingOvertimeRecords.set(false);
      this.refreshLoggedInUserFields();
    }
  }

  isReadOnly(): boolean {
    return this.recordStatus() === 'Posted';
  }

  private loadPayrollRecord(id: number): void {
    this.payrollProcessingService.fetchPayrollProcessingDetail(id).subscribe({
      next: (record) => {
        this.loadingPayrollRecord.set(false);
        this.loading.set(false);
        this.remarks.set(record.Header.remarks);
        this.selectedMonth.set(record.Header.month);
        this.selectedYear.set(record.Header.year);
        this.fuelPriceAdjust.set(record.Header.fuelPriceAdjust ?? 0);
        this.payrollSetupService.setMinimumWage(record.Header.minimumWageAdjust ?? 0);
        this.recordStatus.set(record.Header.status.trim().toLowerCase() === 'posted' ? 'Posted' : 'Draft');

        this.savedPayrollDetails.clear();
        for (const detail of record.Details) {
          for (const key of [detail.employeeId, detail.employeeCode]) {
            const normalized = this.normalizeEmployeeKey(key);
            if (normalized) {
              this.savedPayrollDetails.set(normalized, detail);
            }
          }
        }
        this.hydrateSavedPayrollOverrides(record.Details);
        const rows = record.Details.map((detail) => this.buildRowFromSavedDetail(detail));
        this.editingPayrollRows.set(rows);
        this.rowCache.set(new Map(rows.map((row) => [row.apiId, row])));
        this.payrollDetailsLoaded.clear();
        rows.forEach((row) => this.payrollDetailsLoaded.add(row.apiId));
        this.allApprovalsSelected.set(rows.length > 0 && rows.every((row) => row.approved));
        this.cdr.markForCheck();
      },
      error: (error: unknown) => {
        this.loadingPayrollRecord.set(false);
        this.loading.set(false);
        void this.alertService
          .errorAndWait('Load Failed', formatApiErrorMessage(error, 'Failed to load payroll process for editing.'))
          .then(() => this.back());
      },
    });
  }

  private hydrateSavedPayrollOverrides(details: PayrollProcessingDetailPayload[]): void {
    this.rowDraftOverrides.clear();
    const approvals = new Map<string, boolean>();
    for (const detail of details) {
      const employeeKey = this.findEmployeeSummaryKey(detail) || detail.employeeId || detail.employeeCode;
      if (!employeeKey) {
        continue;
      }
      approvals.set(employeeKey, detail.approved);
      this.rowDraftOverrides.set(employeeKey, {
        mobileAllowance: detail.mobileAllowance,
        carAllowance: detail.carAllowance,
        otherAllowances: detail.otherAllowances,
        bonus: detail.bonus,
        overtimeHours: detail.overtimeHours,
        arrears: detail.arrears,
        loanAdjustment: detail.loanAdjustment,
        loanAdvForm: detail.loanAdvForm,
      });
    }
    this.approvalOverrides.set(approvals);
  }

  private findEmployeeSummaryKey(detail: PayrollProcessingDetailPayload): string {
    const savedKeys = new Set(
      [detail.employeeId, detail.employeeCode]
        .map((key) => this.normalizeEmployeeKey(key))
        .filter((key) => !!key),
    );
    const summary = this.employeeSummaries().find((item) =>
      [item.apiId, item.EmployeeCode]
        .some((key) => savedKeys.has(this.normalizeEmployeeKey(key))),
    );
    return summary ? this.resolveEmployeeKey(summary) : '';
  }

  private findSavedPayrollDetail(employeeId: string, employeeCode: string): PayrollProcessingDetailPayload | undefined {
    return this.savedPayrollDetails.get(this.normalizeEmployeeKey(employeeId))
      ?? this.savedPayrollDetails.get(this.normalizeEmployeeKey(employeeCode));
  }

  private applySavedPayrollDetail(
    row: PayrollProcessRow,
    detail: PayrollProcessingDetailPayload,
  ): PayrollProcessRow {
    return this.recalculateRow({
      ...row,
      employeeCode: detail.employeeCode || row.employeeCode,
      personName: detail.personName || row.personName,
      username: detail.username || row.username,
      location: detail.location || detail.branch || row.location,
      mobileAllowance: detail.mobileAllowance,
      carAllowance: detail.carAllowance,
      otherAllowances: detail.otherAllowances,
      bonus: detail.bonus,
      overtimeHours: detail.overtimeHours,
      downTime: detail.downTime,
      overtime: detail.overtime,
      arrears: detail.arrears,
      loanAdjustment: detail.loanAdjustment,
      loanAdvForm: detail.loanAdvForm,
      lateAttendDeduction: detail.lateAttendDeduction,
      approved: detail.approved,
    });
  }

  private hydrateSavedPayrollRows(): void {
    if (this.employeeSummaries().length === 0 || this.savedPayrollDetails.size === 0) {
      return;
    }

    this.rowCache.update((cache) => {
      const next = new Map(cache);
      for (const savedDetail of new Set(this.savedPayrollDetails.values())) {
        const summaryKey = this.findEmployeeSummaryKey(savedDetail);
        const summary = this.employeeSummaries().find(
          (item) => summaryKey && this.resolveEmployeeKey(item) === summaryKey,
        );
        if (!summary) {
          continue;
        }
        const employeeKey = this.resolveEmployeeKey(summary);
        next.set(employeeKey, this.buildRowFromSavedDetail(savedDetail));
        this.payrollDetailsLoaded.add(employeeKey);
      }
      return next;
    });
  }

  private buildRowFromSavedDetail(detail: PayrollProcessingDetailPayload): PayrollProcessRow {
    const row: PayrollProcessRow = {
      apiId: detail.employeeId || detail.employeeCode,
      employeeCode: detail.employeeCode,
      legacyCode: '',
      personName: detail.personName,
      username: detail.username,
      designation: detail.designation,
      department: detail.department,
      employeeCategory: detail.employeeCategory,
      employmentNature: detail.employmentNature,
      employmentType: detail.employmentType,
      jobTitle: detail.jobTitle,
      location: detail.location || detail.branch,
      workGradeLevel: detail.workGradeLevel,
      dateOfJoining: detail.dateOfJoining,
      yearsOfService: detail.yearsOfService,
      overtimeApplicable: detail.overtimeApplicable,
      allowancesApplicable: detail.allowancesApplicable,
      eobiApplicable: detail.eobiApplicable,
      providentApplicable: detail.providentApplicable,
      basicSalary: detail.basicSalary,
      grossSalary: detail.grossSalary,
      grossSalaryInCash: detail.grossSalaryInCash,
      grossSalaryInBank: detail.grossSalaryInBank,
      paymentMode: detail.paymentMode,
      medicalAllowance: detail.medicalAllowance,
      allowedLiters: detail.allowedLiters,
      monthlyFuelRate: detail.monthlyFuelRate,
      fuelAllowance: detail.fuelAllowance,
      mobileAllowance: detail.mobileAllowance,
      carAllowance: detail.carAllowance,
      otherAllowances: detail.otherAllowances,
      bonus: detail.bonus,
      lastMonthGrossSalary: detail.lastMonthGrossSalary,
      overtimeHours: detail.overtimeHours,
      downTime: detail.downTime,
      overtime: detail.overtime,
      providentFund: detail.providentFund,
      providentFundEmployer: detail.providentFundEmployer,
      socialSecurityPunjab: detail.socialSecurityPunjab,
      socialSecurityKpk: detail.socialSecurityKpk,
      gratuity: detail.gratuity,
      eobiEmployee: detail.eobiEmployee,
      eobiEmployer: detail.eobiEmployer,
      arrears: detail.arrears,
      loanAdjustment: detail.loanAdjustment,
      loanAdvForm: detail.loanAdvForm,
      lateAttendDeduction: detail.lateAttendDeduction,
      paidLeaveDays: detail.paidLeaveDays,
      unpaidLeaveDays: detail.unpaidLeaveDays,
      costToCompany: detail.costToCompany,
      taxDeduction: detail.taxDeduction,
      approved: detail.approved,
      grossPayableCash: detail.grossPayableCash,
      totalEarnings: detail.totalEarnings,
      netPayable: detail.netPayable,
      netPayableAfterTax: detail.netPayableAfterTax,
      netPayableManagement: detail.netPayableManagement,
    };
    return row;
  }

  private normalizeEmployeeKey(value: string | null | undefined): string {
    return String(value ?? '').trim().toLowerCase();
  }

  private restoreDraft(): void {
    const draft = this.formDraftService.loadDraft<PayrollDraftSnapshot>(
      PAYROLL_DRAFT_KEY,
      isPayrollDraftSnapshot,
      PAYROLL_DRAFT_VERSION,
    );
    if (!draft) {
      return;
    }

    this.remarks.set(draft.remarks);
    this.fuelPriceAdjust.set(draft.fuelPriceAdjust);
    this.payrollSetupService.setMinimumWage(draft.minimumWageAdjust);
    this.selectedMonth.set(draft.selectedMonth);
    this.selectedYear.set(draft.selectedYear);
    this.selectedBranch.set(draft.selectedBranch);
    this.searchText.set(draft.searchText);
    this.allApprovalsSelected.set(draft.allApprovalsSelected);
    this.approvalOverrides.set(
      new Map(draft.approvalOverrides.map(({ employeeId, approved }) => [employeeId, approved])),
    );
    this.rowDraftOverrides.clear();
    for (const edit of draft.rowEdits) {
      this.rowDraftOverrides.set(edit.employeeId, { ...edit.values });
    }
    this.hasSavedDraft.set(true);
    this.draftRestored.set(true);
  }

  private scheduleDraftSave(): void {
    if (this.editingId() !== null) {
      return;
    }

    this.formDraftService.scheduleSave(
      PAYROLL_DRAFT_KEY,
      () => ({
        remarks: this.remarks(),
        fuelPriceAdjust: this.fuelPriceAdjust(),
        minimumWageAdjust: this.minimumWageAdjust(),
        selectedMonth: this.selectedMonth(),
        selectedYear: this.selectedYear(),
        selectedBranch: this.selectedBranch(),
        searchText: this.searchText(),
        allApprovalsSelected: this.allApprovalsSelected(),
        approvalOverrides: Array.from(this.approvalOverrides(), ([employeeId, approved]) => ({
          employeeId,
          approved,
        })),
        rowEdits: Array.from(this.rowDraftOverrides, ([employeeId, values]) => ({
          employeeId,
          values: { ...values },
        })),
      }),
      PAYROLL_DRAFT_VERSION,
    );
    this.hasSavedDraft.set(true);
  }

  private pruneDraftEmployeeReferences(records: ApplicationFormRecord[]): void {
    const validEmployeeIds = new Set(records.map((record) => this.resolveEmployeeKey(record)));
    let changed = false;

    for (const employeeId of this.rowDraftOverrides.keys()) {
      if (!validEmployeeIds.has(employeeId)) {
        this.rowDraftOverrides.delete(employeeId);
        changed = true;
      }
    }

    const approvals = this.approvalOverrides();
    const validApprovals = new Map(
      Array.from(approvals).filter(([employeeId]) => validEmployeeIds.has(employeeId)),
    );
    if (validApprovals.size !== approvals.size) {
      this.approvalOverrides.set(validApprovals);
      changed = true;
    }

    if (changed) {
      this.scheduleDraftSave();
    }
  }

  isRowLoaded(apiId: string): boolean {
    return this.rowCache().has(apiId);
  }

  setPage(page: number): void {
    const total = this.totalPages();
    if (page < 1 || page > total) {
      return;
    }
    this.currentPage.set(page);
    this.scrollTablesToTop();
    this.loadCurrentPageDetails();
    this.loadPayrollMonthLeaveDays();
  }

  onPageSizeChange(): void {
    this.currentPage.set(1);
    this.scrollTablesToTop();
    this.loadCurrentPageDetails();
    this.loadPayrollMonthLeaveDays();
  }

  onSelectedMonthChange(value: string | number): void {
    this.selectedMonth.set(Number(value));
    this.rowDraftOverrides.clear();
    this.refreshPayrollRows();
    this.loadPayrollMonthLeaveDays();
    this.loadPayrollMonthWorkingDays();
    this.scheduleDraftSave();
  }

  onSelectedYearChange(value: string | number): void {
    this.selectedYear.set(Number(value));
    this.rowDraftOverrides.clear();
    this.refreshPayrollRows();
    this.loadPayrollMonthLeaveDays();
    this.loadPayrollMonthWorkingDays();
    this.scheduleDraftSave();
  }

  onBranchChange(value: string): void {
    this.selectedBranch.set(value);
    this.currentPage.set(1);
    this.scrollTablesToTop();
    this.loadCurrentPageDetails();
    this.loadPayrollMonthLeaveDays();
    this.scheduleDraftSave();
  }

  onSearchChange(value: string): void {
    this.searchText.set(value);
    this.currentPage.set(1);
    this.scrollTablesToTop();
    this.loadCurrentPageDetails();
    this.loadPayrollMonthLeaveDays();
    this.scheduleDraftSave();
  }

  onFuelPriceAdjustChange(value: string | number): void {
    this.fuelPriceAdjust.set(this.parseAmount(value));
    this.rowCache.update((cache) => {
      const next = new Map(cache);
      for (const [id, row] of next) {
        next.set(id, this.recalculateRow(row));
      }
      return next;
    });
    this.scheduleDraftSave();
  }

  onRemarksChange(value: string): void {
    this.remarks.set(value);
    this.scheduleDraftSave();
  }

  onMinimumWageAdjustChange(value: string | number): void {
    this.onMinimumWageChange(value);
  }

  isLastPageActive(): boolean {
    return this.currentPage() === this.totalPages();
  }

  private scrollTablesToTop(): void {
    const fixed = this.fixedPane()?.nativeElement;
    const scroll = this.scrollPane()?.nativeElement;
    if (fixed) {
      fixed.scrollTop = 0;
    }
    if (scroll) {
      scroll.scrollTop = 0;
    }
  }

  groupColspan(groupId: string): number {
    return this.payrollColumns.filter((col) => col.groupId === groupId).length;
  }

  groupHeaderClass(group: PayrollColumnGroup): string {
    const visibleGroups = this.columnGroups.filter((item) => this.groupColspan(item.id) > 0);
    const isLastGroup = visibleGroups[visibleGroups.length - 1]?.id === group.id;
    return [`tone-${group.tone}`, isLastGroup ? '' : 'comp-section-end'].filter(Boolean).join(' ');
  }

  columnSectionClass(col: PayrollColumnDef): string {
    const columnIndex = this.payrollColumns.findIndex((item) => item.key === col.key);
    if (columnIndex === -1) {
      return '';
    }

    const isLastInGroup =
      columnIndex === this.payrollColumns.length - 1 ||
      this.payrollColumns[columnIndex + 1].groupId !== col.groupId;

    if (!isLastInGroup || columnIndex === this.payrollColumns.length - 1) {
      return '';
    }

    return `comp-section-end comp-section-end--${col.groupId}`;
  }

  onScrollPaneScroll(event: Event): void {
    if (this.syncingScroll) {
      return;
    }
    const fixed = this.fixedPane()?.nativeElement;
    const scroll = event.target as HTMLElement;
    if (!fixed) {
      return;
    }
    this.syncingScroll = true;
    fixed.scrollTop = scroll.scrollTop;
    this.syncingScroll = false;
  }

  onFixedPaneScroll(event: Event): void {
    if (this.syncingScroll) {
      return;
    }
    const scroll = this.scrollPane()?.nativeElement;
    const fixed = event.target as HTMLElement;
    if (!scroll) {
      return;
    }
    this.syncingScroll = true;
    scroll.scrollTop = fixed.scrollTop;
    this.syncingScroll = false;
  }

  avatarInitials(name: string): string {
    const trimmed = name.trim();
    if (!trimmed) {
      return '?';
    }
    const parts = trimmed.split(/\s+/).filter(Boolean);
    if (parts.length === 1) {
      return parts[0].slice(0, 2).toUpperCase();
    }
    return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
  }

  formatMoney(value: number): string {
    return `${this.currencyCode} ${value.toLocaleString('en-PK', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }

  exportToExcel(): void {
    if (this.isExcelExportDisabled) {
      return;
    }

    if (this.editingId() !== null) {
      this.exporting.set(true);
      try {
        this.downloadPayrollWorkbook(this.filteredEditingPayrollRows());
      } catch (error) {
        void this.alertService.error(
          'Export Failed',
          formatApiErrorMessage(error, 'Failed to generate the payroll Excel workbook.'),
        );
      } finally {
        this.exporting.set(false);
      }
      return;
    }

    const summaries = this.filteredEmployeeSummaries();
    const rowsByEmployee = new Map<string, PayrollProcessRow>();
    const summariesToLoad = summaries.filter((summary) => {
      const employeeKey = this.resolveEmployeeKey(summary);
      const cachedRow = this.rowCache().get(employeeKey);
      if (cachedRow && (summary.detail || this.payrollDetailsLoaded.has(employeeKey))) {
        rowsByEmployee.set(employeeKey, cachedRow);
        return false;
      }
      if (summary.detail) {
        rowsByEmployee.set(employeeKey, this.mapRecordToRow(summary));
        return false;
      }
      return true;
    });

    this.exporting.set(true);
    const profiles$ = summariesToLoad.length
      ? this.applicationFormService.fetchEmployeeProfileDetailsInBatches(summariesToLoad, 8).pipe(last())
      : of([]);

    profiles$
      .pipe(
        switchMap((profiles) => {
          for (const profile of profiles) {
            if (profile.detail) {
              const row = this.mapRecordToRow(profile);
              rowsByEmployee.set(this.resolveEmployeeKey(profile), row);
              this.payrollDetailsLoaded.add(row.apiId);
            }
          }

          const missingNames = summaries
            .filter((summary) => !rowsByEmployee.has(this.resolveEmployeeKey(summary)))
            .map((summary) => summary.EmployeeName || summary.EmployeeCode);
          if (missingNames.length > 0) {
            return throwError(
              () => new Error(`Employee details could not be loaded for: ${missingNames.slice(0, 3).join(', ')}.`),
            );
          }

          return this.loadMissingPayrollLeaveDays(summaries).pipe(
            map(() =>
              summaries.map((summary) => {
                const row = rowsByEmployee.get(this.resolveEmployeeKey(summary))!;
                const leaveDays = this.getLeaveDays(row.employeeCode);
                return this.recalculateRow({
                  ...row,
                  paidLeaveDays: leaveDays.paid,
                  unpaidLeaveDays: leaveDays.unpaid,
                });
              }),
            ),
          );
        }),
        finalize(() => this.exporting.set(false)),
      )
      .subscribe({
        next: (rows) => {
          this.rowCache.update((cache) => new Map([...cache, ...rows.map((row) => [row.apiId, row] as const)]));
          try {
            this.downloadPayrollWorkbook(rows);
          } catch (error) {
            void this.alertService.error(
              'Export Failed',
              formatApiErrorMessage(error, 'Failed to generate the payroll Excel workbook.'),
            );
          }
        },
        error: (error: unknown) => {
          void this.alertService.error(
            'Export Failed',
            formatApiErrorMessage(error, 'Failed to load all payroll data for Excel export.'),
          );
        },
      });
  }

  private loadMissingPayrollLeaveDays(summaries: ApplicationFormRecord[]) {
    const missing = summaries.filter((summary) => {
      const employeeCode = summary.EmployeeCode || summary.detail?.loginDetails.employeeCode || '';
      return !this.leaveDaysByEmployee.has(canonicalAttendanceKey(employeeCode));
    });
    if (missing.length === 0) {
      return of(undefined);
    }

    const payrollMonth = this.getSelectedPayrollMonth();
    return from(missing).pipe(
      concatMap((employee) => {
        const employeeCode = employee.EmployeeCode || employee.detail?.loginDetails.employeeCode || '';
        return this.leaveApplicationService
          .fetchLeaveApplicationsForEmployee(
            payrollLeaveSearchEmployeeCode(employeeCode),
            '',
            '',
            '',
          )
          .pipe(
            map((records): PayrollEmployeeLeaveResult => ({ employeeCode, records })),
            catchError((error: unknown) =>
              of<PayrollEmployeeLeaveResult>({ employeeCode, records: [], error }),
            ),
          );
      }),
      toArray(),
      tap((results) => {
        const failed = results.filter((result) => 'error' in result);
        for (const result of results) {
          if (!('error' in result)) {
            this.applyPayrollLeaveDays(result.employeeCode, result.records, payrollMonth);
          }
        }
        if (failed.length > 0) {
          throw new Error(
            `Leave data could not be loaded for ${failed.length} employee(s); no workbook was downloaded.`,
          );
        }
      }),
      map(() => undefined),
    );
  }

  private downloadPayrollWorkbook(rows: PayrollProcessRow[]): void {
    const monthLabel =
      this.monthOptions.find((option) => option.value === this.selectedMonth())?.label ??
      String(this.selectedMonth());
    const groups = this.columnGroups
      .map((group) => ({
        ...group,
        columns: this.payrollColumns.filter(
          (column) => column.groupId === group.id && column.key !== 'paySlip',
        ),
      }))
      .filter((group) => group.columns.length > 0);
    const groupHeaders: string[] = ['Employee', '', ''];
    const subHeaders: string[] = ['Employee Code', 'Legacy Code', 'Employee Name'];
    const groupMerges: XLSX.Range[] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 2 } }];

    for (const group of groups) {
      const start = subHeaders.length;
      for (const column of group.columns) {
        groupHeaders.push('');
        subHeaders.push(
          column.key === 'approved'
            ? 'Accept / Reject'
            : column.label,
        );
      }
      groupHeaders[start] = group.label;
      if (group.columns.length > 1) {
        groupMerges.push({
          s: { r: 0, c: start },
          e: { r: 0, c: start + group.columns.length - 1 },
        });
      }
    }

    const data = rows.map((row) => [
      row.employeeCode,
      row.legacyCode,
      row.personName,
      ...groups.flatMap((group) =>
        group.columns.map((column) =>
          column.key === 'approved'
            ? row.approved ? 'Accept' : 'Reject'
            : this.getColumnValue(row, column),
        ),
      ),
    ]);

    const worksheet = XLSX.utils.aoa_to_sheet([groupHeaders, subHeaders, ...data]);
    worksheet['!merges'] = groupMerges;
    worksheet['!cols'] = [
      { wch: 16 },
      { wch: 16 },
      { wch: 28 },
      ...groups.flatMap((group) =>
        group.columns.map((column) =>
          ({ wch: Math.max(column.label.length + 2, Math.ceil(column.minWidth / 7)) }),
        ),
      ),
    ];
    worksheet['!autofilter'] = {
      ref: XLSX.utils.encode_range({
        s: { r: 1, c: 0 },
        e: { r: Math.max(1, rows.length + 1), c: subHeaders.length - 1 },
      }),
    };
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Payroll Processing');
    const filename = `payroll_${monthLabel}_${this.selectedYear()}.xlsx`;
    XLSX.writeFile(workbook, filename);
    this.systemLogsService.trackExportPrint({
      action: 'EXPORT_XLSX',
      module: 'Payroll Processing',
      file_name: filename,
      mime_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      metadata: { month: monthLabel, year: this.selectedYear(), records: rows.length },
    });
  }

  back(): void {
    void this.router.navigateByUrl('/payroll-master');
  }

  parseAmount(value: string | number): number {
    const num = Number(value);
    return Number.isFinite(num) ? num : 0;
  }

  totalEarningsForRow(row: PayrollProcessRow): number {
    if (row.totalEarnings !== undefined) {
      return row.totalEarnings;
    }
    return (
      row.grossSalary +
      row.fuelAllowance +
      row.mobileAllowance +
      row.carAllowance +
      row.otherAllowances +
      row.bonus +
      row.overtime
    );
  }

  grossPayableForRow(row: PayrollProcessRow): number {
    if (row.netPayable !== undefined) {
      return row.netPayable;
    }
    return this.grossPayablesForRow(row).grossPayableBank;
  }

  grossPayableCashForRow(row: PayrollProcessRow): number {
    if (row.grossPayableCash !== undefined) {
      return row.grossPayableCash;
    }
    return this.grossPayablesForRow(row).grossPayableCash;
  }

  private grossPayablesForRow(row: PayrollProcessRow): {
    grossPayableBank: number;
    grossPayableCash: number;
  } {
    return computeGrossSalaryPayables({
      grossSalaryInBank: row.grossSalaryInBank,
      grossSalaryInCash: row.grossSalaryInCash,
      paymentMode: row.paymentMode,
      fuelAllowance: row.fuelAllowance,
      mobileAllowance: row.mobileAllowance,
      carAllowance: row.carAllowance,
      otherAllowances: row.otherAllowances,
      bonus: row.bonus,
      overtime: row.overtime,
      arrears: row.arrears,
      providentFund: row.providentFund,
      eobiEmployee: row.eobiEmployee,
      loanDeduction: row.loanAdjustment,
      advanceDeduction: row.loanAdvForm,
      lateAttendanceDeduction: row.lateAttendDeduction,
      downTime: row.downTime,
    });
  }

  netPayableAfterTaxForRow(row: PayrollProcessRow): number {
    if (row.netPayableAfterTax !== undefined) {
      return row.netPayableAfterTax;
    }
    return Math.max(0, this.grossPayableForRow(row) - row.taxDeduction);
  }

  netPayableManagementForRow(row: PayrollProcessRow): number {
    if (row.netPayableManagement !== undefined) {
      return row.netPayableManagement;
    }
    return this.netPayableAfterTaxForRow(row) + this.grossPayableCashForRow(row);
  }

  earningsRatioForRow(row: PayrollProcessRow): number {
    if (row.basicSalary <= 0) {
      return 0;
    }
    return Math.round((this.totalEarningsForRow(row) / row.basicSalary) * 100);
  }

  getColumnValue(row: PayrollProcessRow, column: PayrollColumnDef): number | string {
    if (column.key === 'netPayable') {
      return row.netPayable ?? this.grossPayableForRow(row);
    }
    if (column.key === 'totalWorkingDays') {
      if (this.payrollWorkingDaysLoadFailed()) {
        return 'Unavailable';
      }
      return this.payrollWorkingDaysByEmployee().get(canonicalAttendanceKey(row.employeeCode)) ?? 0;
    }
    if (column.key === 'netPayableAfterTax') {
      return row.netPayableAfterTax ?? this.netPayableAfterTaxForRow(row);
    }
    if (column.key === 'netPayableManagement') {
      return row.netPayableManagement ?? this.netPayableManagementForRow(row);
    }
    if (column.key === 'grossPayableCash') {
      return row.grossPayableCash ?? this.grossPayableCashForRow(row);
    }
    if (column.key === 'totalEarnings') {
      return row.totalEarnings ?? this.totalEarningsForRow(row);
    }
    if (column.key === 'grossSalary' || column.key === 'finalGrossSalary') {
      return row.grossSalary;
    }
    if (column.key === 'grossSalaryInCash') {
      return row.grossSalaryInCash;
    }
    if (column.key === 'grossSalaryInBank') {
      return row.grossSalaryInBank;
    }
    if (column.key === 'overtimeHours') {
      return row.overtimeHours;
    }
    if (column.key === 'downTime') {
      return row.downTime;
    }
    const value = row[column.key as keyof PayrollProcessRow];
    return typeof value === 'number' ? value : String(value ?? '');
  }

  isColumnReadonlyForRow(row: PayrollProcessRow, column: PayrollColumnDef): boolean {
    if (column.type !== 'currency') {
      return true;
    }

    if (!row.allowancesApplicable && this.isAllowanceColumn(column.key)) {
      return true;
    }

    if (!row.overtimeApplicable && column.key === 'overtimeHours') {
      return true;
    }

    return false;
  }

  formatColumnDisplay(row: PayrollProcessRow, column: PayrollColumnDef): string {
    const value = this.getColumnValue(row, column);
    if (column.key === 'totalWorkingDays') {
      return typeof value === 'number' ? `${value} days` : value;
    }
    if (this.isLeaveDaysColumn(column.key)) {
      return `${typeof value === 'number' ? value : this.parseAmount(value)} days`;
    }
    if (column.key === 'overtimeHours' || column.key === 'downTime' || column.key === 'allowedLiters') {
      return typeof value === 'number'
        ? value.toLocaleString('en-PK', { maximumFractionDigits: 2 })
        : String(value);
    }
    return this.formatMoney(typeof value === 'number' ? value : this.parseAmount(value));
  }

  private isAllowanceColumn(key: string): boolean {
    return (
      key === 'fuelAllowance' ||
      key === 'mobileAllowance' ||
      key === 'carAllowance' ||
      key === 'otherAllowances'
    );
  }

  isLeaveDaysColumn(key: string): boolean {
    return key === 'paidLeaveDays' || key === 'unpaidLeaveDays';
  }

  readonlyReason(row: PayrollProcessRow, column: PayrollColumnDef): string {
    if (!row.allowancesApplicable && this.isAllowanceColumn(column.key)) {
      return 'Allowances not applicable for this employee';
    }
    if (!row.overtimeApplicable && (column.key === 'overtimeHours' || column.key === 'overtime')) {
      return 'Overtime not applicable for this employee';
    }
    return '';
  }

  getGroupTotal(column: PayrollColumnDef): number | null {
    if (column.key === 'approved' || column.key === 'paySlip') {
      return null;
    }
    if (column.key === 'totalWorkingDays' && this.payrollWorkingDaysLoadFailed()) {
      return null;
    }
    if (column.key === 'netPayable') {
      return this.groupTotals().netPayable;
    }
    if (column.key === 'netPayableAfterTax') {
      return this.groupTotals().netPayableAfterTax;
    }
    if (column.key === 'netPayableManagement') {
      return this.groupTotals().netPayableManagement;
    }
    if (column.key === 'grossPayableCash') {
      return this.groupTotals().grossPayableCash;
    }
    if (column.key === 'totalEarnings') {
      return this.groupTotals().totalEarnings;
    }
    if (column.key === 'finalGrossSalary') {
      return this.groupTotals().finalGrossSalary;
    }
    if (column.key === 'providentFundEmployer') {
      return this.groupTotals().providentFundEmployer;
    }
    const totals = this.groupTotals();
    return totals[column.key as keyof typeof totals] ?? 0;
  }

  formatGroupTotal(column: PayrollColumnDef): string {
    const total = this.getGroupTotal(column);
    if (total === null) {
      return '';
    }
    if (this.isLeaveDaysColumn(column.key)) {
      return `${total} days`;
    }
    if (column.key === 'totalWorkingDays') {
      return `${total} days`;
    }
    if (column.key === 'allowedLiters' || column.key === 'overtimeHours' || column.key === 'downTime') {
      return total.toLocaleString('en-PK', { maximumFractionDigits: 2 });
    }
    return this.formatMoney(total);
  }

  onMinimumWageChange(value: string | number): void {
    this.payrollSetupService.setMinimumWage(this.parseAmount(value));
    this.rowCache.update((cache) => {
      const next = new Map(cache);
      for (const [id, row] of next) {
        next.set(id, this.recalculateRow(row));
      }
      return next;
    });
    this.scheduleDraftSave();
  }

  setApproval(apiId: string, approved: boolean): void {
    this.approvalOverrides.update((overrides) => {
      const next = new Map(overrides);
      next.set(apiId, approved);
      return next;
    });
    this.rowCache.update((cache) => {
      const row = cache.get(apiId);
      if (!row) {
        return cache;
      }
      const next = new Map(cache);
      next.set(apiId, { ...row, approved });
      return next;
    });
    this.scheduleDraftSave();
  }

  toggleAllApprovals(): void {
    const approved = !this.allApprovalsSelected();
    this.allApprovalsSelected.set(approved);
    this.approvalOverrides.set(new Map());
    this.rowCache.update((cache) => {
      const next = new Map(cache);
      for (const [apiId, row] of next) {
        if (row) {
          next.set(apiId, { ...row, approved });
        }
      }
      return next;
    });
    this.scheduleDraftSave();
  }

  printPaySlip(row: PayrollProcessRow): void {
    if (!row?.apiId) {
      return;
    }

    const printWindow = window.open('', '_blank', 'width=900,height=800');
    if (!printWindow) {
      void this.alertService.warning('Print', 'Your browser blocked the pay slip window. Please allow pop-ups and try again.');
      return;
    }

    const content = this.buildPaySlipDocument(row);
    printWindow.document.write(content);
    printWindow.document.close();
    printWindow.onload = () => {
      printWindow.focus();
      printWindow.print();
      this.systemLogsService.trackExportPrint({
        action: 'PRINT',
        module: 'Payroll Processing',
        entity_type: 'payroll',
        entity_id: row.apiId,
        file_name: `payslip_${row.apiId}.pdf`,
        mime_type: 'application/pdf',
      });
    };
  }

  private buildPaySlipDocument(row: PayrollProcessRow): string {
    const totalEarnings = this.totalEarningsForRow(row);
    const grossPayable = this.grossPayableForRow(row);
    const netPayable = this.netPayableAfterTaxForRow(row);
    const paidLeaveDays = this.leaveDaysLoadFailed()
      ? 'Unavailable'
      : this.loadingLeaveDays()
        ? 'Loading...'
        : `${row.paidLeaveDays} days`;
    const unpaidLeaveDays = this.leaveDaysLoadFailed()
      ? 'Unavailable'
      : this.loadingLeaveDays()
        ? 'Loading...'
        : `${row.unpaidLeaveDays} days`;
    const monthLabel =
      this.monthOptions.find((option) => option.value === this.selectedMonth())?.label ??
      String(this.selectedMonth());

    const escapeHtml = (value: string | number | null | undefined): string =>
      String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');

    const fields = [
      ['Employee Code', row.employeeCode],
      ['Employee Name', row.personName],
      ['Designation', row.designation || '—'],
      ['Department', row.department || '—'],
      ['Month', monthLabel],
      ['Year', this.selectedYear()],
      ['Basic Salary', this.formatMoney(row.basicSalary)],
      ['Gross Salary', this.formatMoney(row.grossSalary)],
      ['Gross Salary in Cash', this.formatMoney(row.grossSalaryInCash)],
      ['Gross Salary in Bank', this.formatMoney(row.grossSalaryInBank)],
      ['Fuel Allowance', this.formatMoney(row.fuelAllowance)],
      ['Mobile Allowance', this.formatMoney(row.mobileAllowance)],
      ['Car Allowance', this.formatMoney(row.carAllowance)],
      ['Other Allowances', this.formatMoney(row.otherAllowances)],
      ['Bonus', this.formatMoney(row.bonus)],
      ['Overtime', this.formatMoney(row.overtime)],
      ['Provident Fund', this.formatMoney(row.providentFund)],
      ['Gratuity', this.formatMoney(row.gratuity)],
      ['EOBI Employee', this.formatMoney(row.eobiEmployee)],
      ['EOBI Employer', this.formatMoney(row.eobiEmployer)],
      ['Arrears', this.formatMoney(row.arrears)],
      ['Paid Leave Days', paidLeaveDays],
      ['Unpaid Leave Days', unpaidLeaveDays],
      ['Loan Deduction', this.formatMoney(row.loanAdjustment)],
      ['Advance Deduction', this.formatMoney(row.loanAdvForm)],
      ['Leaves Deduction', this.formatMoney(row.lateAttendDeduction)],
      ['Tax Deduction', this.formatMoney(row.taxDeduction)],
      ['Total Earnings', this.formatMoney(totalEarnings)],
      ['Gross Payable Bank', this.formatMoney(grossPayable)],
      ['Net Payable', this.formatMoney(netPayable)],
      ['Approved', row.approved ? 'Yes' : 'No'],
    ];

    return `<!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Payroll Pay Slip</title>
          <style>
            body { font-family: Arial, sans-serif; margin: 24px; color: #1f2937; }
            .sheet { max-width: 900px; margin: 0 auto; border: 1px solid #dfe7f1; border-radius: 12px; overflow: hidden; }
            .header { background: linear-gradient(135deg, #0a6ed1, #054a97); color: white; padding: 22px 28px; }
            .header h1 { margin: 0; font-size: 26px; }
            .header p { margin: 8px 0 0; opacity: 0.92; }
            .body { padding: 24px 28px 28px; }
            .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px 16px; }
            .field { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; }
            .field strong { display: block; font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: #475569; margin-bottom: 5px; }
            .field span { font-size: 14px; font-weight: 600; color: #0f172a; }
            .totals { margin-top: 22px; border-top: 2px solid #dfe7f1; padding-top: 18px; }
            .total-line { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid #e2e8f0; font-size: 14px; }
            .total-line strong { font-weight: 700; }
            @media print { body { margin: 0; } .sheet { box-shadow: none; border-color: #d1d9e3; } }
          </style>
        </head>
        <body>
          <div class="sheet">
            <div class="header">
              <h1>Payroll Pay Slip</h1>
              <p>${escapeHtml(monthLabel)} ${escapeHtml(this.selectedYear())}</p>
            </div>
            <div class="body">
              <div class="grid">
                ${fields
                  .map(
                    ([label, value]) => `
                      <div class="field">
                        <strong>${escapeHtml(label)}</strong>
                        <span>${escapeHtml(value)}</span>
                      </div>`,
                  )
                  .join('')}
              </div>
              <div class="totals">
                <div class="total-line"><span>Total Earnings</span><strong>${escapeHtml(this.formatMoney(totalEarnings))}</strong></div>
                <div class="total-line"><span>Gross Payable Bank</span><strong>${escapeHtml(this.formatMoney(grossPayable))}</strong></div>
                <div class="total-line"><span>Net Payable</span><strong>${escapeHtml(this.formatMoney(netPayable))}</strong></div>
              </div>
            </div>
          </div>
        </body>
      </html>`;
  }

  private approvalForEmployee(apiId: string): boolean {
    return this.approvalOverrides().get(apiId) ?? this.allApprovalsSelected();
  }

  updateRowField(
    apiId: string,
    field: keyof PayrollProcessRow,
    value: string | number,
  ): void {
    const row = this.rowCache().get(apiId);
    if (!row) {
      return;
    }

    if (!row.allowancesApplicable && this.isAllowanceColumn(String(field))) {
      return;
    }
    if (!row.overtimeApplicable && field === 'overtimeHours') {
      return;
    }

    const numericFields: Array<keyof PayrollProcessRow> = [
      'mobileAllowance',
      'carAllowance',
      'otherAllowances',
      'bonus',
      'overtimeHours',
      'arrears',
      'loanAdjustment',
      'loanAdvForm',
      'lateAttendDeduction',
      'costToCompany',
    ];
    const parsed = numericFields.includes(field)
      ? this.parseAmount(value)
      : String(value);

    this.rowCache.update((cache) => {
      const current = cache.get(apiId);
      if (!current) {
        return cache;
      }
      const next = new Map(cache);
      next.set(apiId, this.recalculateRow({ ...current, [field]: parsed }));
      return next;
    });
    if (PAYROLL_EDITABLE_FIELDS.includes(field as PayrollEditableField)) {
      const edits = this.rowDraftOverrides.get(apiId) ?? {};
      this.rowDraftOverrides.set(apiId, {
        ...edits,
        [field]: this.parseAmount(value),
      });
      this.scheduleDraftSave();
    }
  }

  openEmployeeProfile(apiId: string): void {
    if (!apiId) {
      return;
    }

    this.detailOpen.set(true);
    this.detailLoading.set(true);
    this.detailRecord.set(null);
    this.cdr.markForCheck();

    this.applicationFormService.fetchEmployeeProfileDetail(apiId).subscribe({
      next: (record) => {
        this.detailRecord.set(record);
        this.detailLoading.set(false);
        this.cdr.markForCheck();
      },
      error: (error: unknown) => {
        this.detailOpen.set(false);
        this.detailLoading.set(false);
        this.detailRecord.set(null);
        void this.alertService.error(
          'Load Failed',
          formatApiErrorMessage(error, 'Failed to load employee details.'),
        );
        this.cdr.markForCheck();
      },
    });
  }

  closeEmployeeDetail(): void {
    this.detailOpen.set(false);
    this.detailLoading.set(false);
    this.detailRecord.set(null);
  }

  clearSavedDraft(): void {
    this.formDraftService.clearDraft(PAYROLL_DRAFT_KEY);
    this.hasSavedDraft.set(false);
    this.draftRestored.set(false);
  }

  async clearForm(): Promise<void> {
    const confirmed = await this.alertService.confirmWarning(
      'Clear payroll form?',
      'This will remove the current payroll inputs and saved copy.',
      'Clear form',
    );
    if (!confirmed) {
      return;
    }

    this.formDraftService.clearDraft(PAYROLL_DRAFT_KEY);
    this.hasSavedDraft.set(false);
    this.draftRestored.set(false);
    this.remarks.set('');
    this.fuelPriceAdjust.set(0);
    this.payrollSetupService.setMinimumWage(this.initialMinimumWageAdjust);
    this.selectedMonth.set(new Date().getMonth() + 1);
    this.selectedYear.set(new Date().getFullYear());
    this.selectedBranch.set('');
    this.searchText.set('');
    this.allApprovalsSelected.set(false);
    this.approvalOverrides.set(new Map());
    this.rowDraftOverrides.clear();
    this.currentPage.set(1);
    this.pageSize.set(10);
    this.refreshPayrollRows();
    this.loadPayrollMonthLeaveDays();
  }

  save(): void {
    this.prepareAndSubmit(false);
  }

  async postPayrollToSap(): Promise<void> {
    if (this.saving() || this.postingToSap() || this.isReadOnly() || this.loadingPayrollRecord()) {
      return;
    }

    const confirmed = await this.alertService.confirmWarning(
      'Post final payroll to SAP?',
      'Are you sure you want to post this payroll to SAP? Once the A/P invoice is posted, the payroll cannot be edited.',
      'Post to SAP',
    );
    if (confirmed) {
      this.prepareAndSubmit(true);
    }
  }

  private prepareAndSubmit(postAfterSave: boolean): void {
    if (
      this.saving() ||
      this.loadingOvertimeRecords() ||
      this.loadingPayrollRecord() ||
      this.loading() ||
      this.loadingPageDetails() ||
      this.isReadOnly()
    ) {
      return;
    }

    if (this.editingId() !== null) {
      const approvedRows = Array.from(this.rowCache().values()).filter((row) => row.approved);
      if (approvedRows.length === 0) {
        void this.alertService.validation('Select at least one approved employee before saving.');
        return;
      }
      this.saving.set(true);
      this.postingToSap.set(postAfterSave);
      this.submitPayrollRows(approvedRows, [], postAfterSave);
      return;
    }

    const employeeSummaries = this.filteredEmployeeSummaries();
    if (employeeSummaries.length === 0) {
      void this.alertService.validation('No employees available to save.');
      return;
    }

    const approvedSummaries = employeeSummaries.filter((summary) =>
      this.approvalForEmployee(this.resolveEmployeeKey(summary)),
    );
    if (approvedSummaries.length === 0) {
      void this.alertService.validation('Select at least one approved employee before saving.');
      return;
    }

    const cachedRows = this.rowCache();
    const rowsByEmployee = new Map<string, PayrollProcessRow>();
    const summariesToLoad: ApplicationFormRecord[] = [];
    for (const summary of approvedSummaries) {
      const employeeKey = this.resolveEmployeeKey(summary);
      const cachedRow = cachedRows.get(employeeKey);
      if (summary.detail) {
        rowsByEmployee.set(employeeKey, cachedRow ?? this.mapRecordToRow(summary));
        this.payrollDetailsLoaded.add(employeeKey);
      } else if (cachedRow && this.payrollDetailsLoaded.has(employeeKey)) {
        rowsByEmployee.set(employeeKey, cachedRow);
      } else {
        summariesToLoad.push(summary);
      }
    }

    this.saving.set(true);
    this.postingToSap.set(postAfterSave);
    if (this.editingId() === null) {
      this.formDraftService.flushDraft(PAYROLL_DRAFT_KEY);
    }
    if (summariesToLoad.length === 0) {
      this.submitAvailableApprovedRows(approvedSummaries, rowsByEmployee, [], postAfterSave);
      return;
    }

    from(summariesToLoad)
      .pipe(
        concatMap((summary) =>
          timer(PAYROLL_PROFILE_REQUEST_INTERVAL_MS).pipe(
            switchMap(() =>
              this.applicationFormService.fetchEmployeeProfileDetail(summary.apiId!).pipe(
                retry({ count: 2, delay: payrollProfileRetryDelay }),
                map((record) => ({ summary, record: record.detail ? record : null })),
                catchError(() => of({ summary, record: null })),
              ),
            ),
          ),
        ),
        toArray(),
      )
      .subscribe((results) => {
        const missedEmployees: string[] = [];
        for (const { summary, record } of results) {
          if (!record) {
            missedEmployees.push(summary.EmployeeName || summary.EmployeeCode);
            continue;
          }
          const row = this.mapRecordToRow(record);
          const employeeKey = this.resolveEmployeeKey(summary);
          rowsByEmployee.set(employeeKey, row);
          this.payrollDetailsLoaded.add(employeeKey);
        }
        this.rowCache.update((cache) => new Map([...cache, ...rowsByEmployee]));
        this.submitAvailableApprovedRows(approvedSummaries, rowsByEmployee, missedEmployees, postAfterSave);
      });
  }

  private submitAvailableApprovedRows(
    approvedSummaries: ApplicationFormRecord[],
    rowsByEmployee: Map<string, PayrollProcessRow>,
    missedEmployees: string[] = [],
    postAfterSave = false,
  ): void {
    const loadedRows = approvedSummaries
      .map((summary) => rowsByEmployee.get(this.resolveEmployeeKey(summary)))
      .filter((row): row is PayrollProcessRow => !!row);
    this.submitPayrollRows(loadedRows, missedEmployees, postAfterSave);
  }

  private submitPayrollRows(
    approvedRows: PayrollProcessRow[],
    missedEmployees: string[] = [],
    postAfterSave = false,
  ): void {
    const rowsMissingBranch = approvedRows.filter((row) => !row.location.trim());
    const missedEmployeeNames = [
      ...missedEmployees,
      ...rowsMissingBranch.map((row) => row.personName || row.employeeCode),
    ];
    const rowsWithBranch = approvedRows.filter((row) => !!row.location.trim());
    if ((postAfterSave || this.editingId() !== null) && missedEmployeeNames.length > 0) {
      this.saving.set(false);
      this.postingToSap.set(false);
      void this.alertService.errorAndWait(
        postAfterSave ? 'Payroll Not Ready for SAP' : 'Payroll Draft Not Updated',
        `No draft update${postAfterSave ? ' or SAP posting' : ''} was attempted because payroll details or branch information is missing for: ${missedEmployeeNames.slice(0, 3).join(', ')}${missedEmployeeNames.length > 3 ? ` and ${missedEmployeeNames.length - 3} more` : ''}.`,
      );
      return;
    }
    if (rowsWithBranch.length === 0) {
      this.saving.set(false);
      this.postingToSap.set(false);
      void this.alertService.errorAndWait(
        'Payroll Not Saved',
        `Reason: No selected employees have complete payroll details and a branch. Missing details for: ${missedEmployeeNames.slice(0, 3).join(', ') || 'selected employees'}.`,
      );
      return;
    }
    this.submitApprovedPayrollRows(rowsWithBranch, missedEmployeeNames, postAfterSave);
  }

  private submitApprovedPayrollRows(
    approvedRows: PayrollProcessRow[],
    missedEmployees: string[] = [],
    postAfterSave = false,
  ): void {
    const payload = this.buildPayload(approvedRows);
    const editingId = this.editingId();
    const saveRequest = editingId === null
      ? this.payrollProcessingService.addPayrollProcessing(payload)
      : this.payrollProcessingService.updatePayrollProcessing(editingId, payload);
    let draftSaved = false;

    if (postAfterSave) {
      saveRequest
        .pipe(
          switchMap((saveResponse) => {
            draftSaved = true;
            const id = editingId ?? this.extractCreatedPayrollId(saveResponse);
            if (id === null) {
              return throwError(() => new Error(
                'Draft saved, but the payroll API response did not include its ID. SAP posting was not attempted.',
              ));
            }
            this.editingId.set(id);
            return this.payrollProcessingService.postPayrollToSap(id).pipe(
              map((postResponse) => ({ id, postResponse })),
            );
          }),
          finalize(() => {
            this.saving.set(false);
            this.postingToSap.set(false);
          }),
        )
        .subscribe({
          next: ({ id, postResponse }) => {
            this.recordStatus.set('Posted');
            this.formDraftService.clearDraft(PAYROLL_DRAFT_KEY);
            this.hasSavedDraft.set(false);
            this.draftRestored.set(false);
            this.showSapPostingSuccess(id, postResponse);
          },
          error: (error: unknown) => {
            const reason = formatApiErrorMessage(error, 'The payroll API rejected the request.');
            const prefix = draftSaved
              ? 'Draft is saved, but SAP posting did not complete.'
              : 'Payroll could not be saved or posted.';
            const alert = this.alertService.errorAndWait(
              'SAP Posting Failed',
              `${prefix} Reason: ${reason}`,
            );
            if (draftSaved && this.editingId() === null) {
              void alert.then(() => this.back());
            }
            this.cdr.markForCheck();
          },
        });
      return;
    }

    saveRequest
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.formDraftService.clearDraft(PAYROLL_DRAFT_KEY);
          this.hasSavedDraft.set(false);
          this.draftRestored.set(false);
          if (missedEmployees.length > 0) {
            const missedNames = missedEmployees.slice(0, 3).join(', ');
            const additionalCount = missedEmployees.length - 3;
            const additionalMessage = additionalCount > 0 ? ` and ${additionalCount} more` : '';
            void this.alertService
              .warningAndWait(
                'Payroll Partially Saved',
                `${editingId === null ? 'Saved' : 'Updated'} ${approvedRows.length} employee(s); skipped ${missedEmployees.length} (${missedNames}${additionalMessage}). Reason: required employee details or branch information was unavailable.`,
              )
              .then(() => this.back());
          } else {
            void this.alertService.success(
              'Success',
              `Payroll draft ${editingId === null ? 'saved' : 'updated'} for ${approvedRows.length} approved employee(s).`,
            );
            this.back();
          }
        },
        error: (error: unknown) => {
          const reason = formatApiErrorMessage(error, 'The payroll API rejected the request.');
          void this.alertService.errorAndWait('Save Failed', `Payroll draft was not saved. Reason: ${reason}`);
          this.cdr.markForCheck();
        },
      });
  }

  private extractCreatedPayrollId(response: unknown): number | null {
    if (!response || typeof response !== 'object') {
      return null;
    }
    if (Array.isArray(response)) {
      for (const item of response) {
        const id = this.extractCreatedPayrollId(item);
        if (id !== null) {
          return id;
        }
      }
      return null;
    }

    const record = response as Record<string, unknown>;
    for (const key of ['id', 'Id', 'ID', 'payrollProcessingId', 'payroll_processing_id', 'insertId']) {
      const id = Number(record[key]);
      if (Number.isSafeInteger(id) && id > 0) {
        return id;
      }
    }
    for (const key of ['data', 'record', 'result', 'payrollProcessing', 'payroll_processing']) {
      const id = this.extractCreatedPayrollId(record[key]);
      if (id !== null) {
        return id;
      }
    }
    return null;
  }

  private showSapPostingSuccess(id: number, response: unknown): void {
    const responseEntries = extractPayrollSapDocEntries(response);
    this.payrollProcessingService.markPayrollProcessingPosted(id, null, responseEntries);

    this.payrollProcessingService.fetchPayrollProcessingDetail(id).subscribe({
      next: (record) => {
        const entries = record.SapDocEntries?.length ? record.SapDocEntries : responseEntries;
        this.payrollProcessingService.markPayrollProcessingPosted(id, record.PostedAt, entries);
        void this.alertService
          .successAndWait('Posted to SAP', this.sapPostingMessage(entries))
          .then(() => this.back());
      },
      error: () => {
        void this.alertService
          .successAndWait('Posted to SAP', this.sapPostingMessage(responseEntries))
          .then(() => this.back());
      },
    });
  }

  private sapPostingMessage(entries: PayrollSapDocEntry[]): string {
    const docEntries = entries.map((entry) => entry.docEntry).filter(Boolean);
    return docEntries.length
      ? `Payroll posted successfully. SAP DocEntry: ${docEntries.join(', ')}`
      : 'Payroll posted successfully. SAP DocEntry details are not available yet.';
  }

  private buildPayload(rows: PayrollProcessRow[]): PayrollProcessingSubmitPayload {
    const monthLabel =
      this.monthOptions.find((option) => option.value === this.selectedMonth())?.label ??
      String(this.selectedMonth());
    const remarks = this.remarks().trim() || `${monthLabel} Payroll`;

    return {
      header: {
        month: this.selectedMonth(),
        year: this.selectedYear(),
        remarks,
        currency: this.currencyCode,
        status: 'Draft',
        processedBy: this.authService.getSessionUser()?.id ?? 1,
        processedDate: this.formatProcessedDate(new Date()),
        fuelPriceAdjust: this.fuelPriceAdjust(),
        minimumWageAdjust: this.minimumWageAdjust(),
      },
      details: rows.map((row) => ({
        employeeId: row.apiId,
        employeeCode: row.employeeCode,
        personName: row.personName,
        username: row.username,
        designation: row.designation,
        department: row.department,
        employeeCategory: row.employeeCategory,
        employmentNature: row.employmentNature,
        employmentType: row.employmentType,
        jobTitle: row.jobTitle,
        branch: resolveBranchCode(row.location),
        location: row.location,
        workGradeLevel: row.workGradeLevel,
        dateOfJoining: row.dateOfJoining,
        yearsOfService: row.yearsOfService,
        overtimeApplicable: row.overtimeApplicable,
        allowancesApplicable: row.allowancesApplicable,
        eobiApplicable: row.eobiApplicable,
        providentApplicable: row.providentApplicable,
        basicSalary: row.basicSalary,
        grossSalary: row.grossSalary,
        grossSalaryInCash: row.grossSalaryInCash,
        grossSalaryInBank: row.grossSalaryInBank,
        grossPayableCash: row.grossPayableCash ?? this.grossPayableCashForRow(row),
        paymentMode: row.paymentMode,
        medicalAllowance: row.medicalAllowance,
        allowedLiters: row.allowedLiters,
        monthlyFuelRate: row.monthlyFuelRate,
        fuelAllowance: row.fuelAllowance,
        mobileAllowance: row.mobileAllowance,
        carAllowance: row.carAllowance,
        otherAllowances: row.otherAllowances,
        bonus: row.bonus,
        lastMonthGrossSalary: row.lastMonthGrossSalary,
        overtimeHours: row.overtimeHours,
        downTime: row.downTime,
        overtime: row.overtime,
        providentFund: row.providentFund,
        providentFundEmployer: row.providentFundEmployer,
        socialSecurityPunjab: row.socialSecurityPunjab,
        socialSecurityKpk: row.socialSecurityKpk,
        gratuity: row.gratuity,
        eobiEmployee: row.eobiEmployee,
        eobiEmployer: row.eobiEmployer,
        arrears: row.arrears,
        loanAdjustment: row.loanAdjustment,
        loanAdvForm: row.loanAdvForm,
        lateAttendDeduction: row.lateAttendDeduction,
        paidLeaveDays: row.paidLeaveDays,
        unpaidLeaveDays: row.unpaidLeaveDays,
        costToCompany: row.costToCompany,
        taxDeduction: row.taxDeduction,
        totalEarnings: row.totalEarnings ?? this.totalEarningsForRow(row),
        netPayable: row.netPayable ?? this.grossPayableForRow(row),
        netPayableAfterTax: row.netPayableAfterTax ?? this.netPayableAfterTaxForRow(row),
        netPayableManagement: row.netPayableManagement ?? this.netPayableManagementForRow(row),
        finalGrossSalary: row.grossSalary,
        approved: row.approved,
      })),
    };
  }

  private formatProcessedDate(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  private loadEmployees(): void {
    this.loading.set(true);
    this.rowCache.set(new Map());
    this.payrollDetailsLoaded.clear();
    this.applicationFormService.fetchEmployeeProfiles().subscribe({
      next: (records) => {
        this.loadLoggedInUserProfile();

        const withApiId = records
          .filter((record) => !!record.apiId)
          .sort((left, right) =>
            (left.EmployeeName || '').localeCompare(right.EmployeeName || '', undefined, {
              sensitivity: 'base',
            }),
          );

        this.employeeSummaries.set(withApiId);
        if (this.editingId() !== null) {
          this.hydrateSavedPayrollOverrides(Array.from(new Set(this.savedPayrollDetails.values())));
          this.hydrateSavedPayrollRows();
        }
        this.pruneDraftEmployeeReferences(withApiId);
        this.currentPage.set(1);
        this.loading.set(false);
        this.loadPayrollMonthLeaveDays();
        this.loadPayrollMonthWorkingDays();

        if (withApiId.length === 0) {
          this.cdr.markForCheck();
          return;
        }

        this.loadCurrentPageDetails();
        this.cdr.markForCheck();
      },
      error: (error: unknown) => {
        this.loading.set(false);
        void this.alertService.error(
          'Load Failed',
          formatApiErrorMessage(error, 'Failed to load employees.'),
        );
        this.cdr.markForCheck();
      },
    });
  }

  private loadLoanAdvances(): void {
    this.loanAdvanceService.fetchLoanAdvances().subscribe({
      next: () => {
        this.refreshPayrollRows();
        this.cdr.markForCheck();
      },
      error: () => {
        // Keep payroll usable even if loan/advance records fail to load.
      },
    });
  }

  private loadOvertimeRecords(): void {
    this.overtimeListService.fetchOvertimeList().pipe(
      finalize(() => {
        this.loadingOvertimeRecords.set(false);
        this.cdr.markForCheck();
      }),
    ).subscribe({
      next: (records) => {
        this.overtimeRecords.set(records);
        this.rowCache.update((cache) => {
          const next = new Map(cache);
          for (const [apiId, row] of next) {
            const savedDetail = this.findSavedPayrollDetail(apiId, row.employeeCode);
            next.set(apiId, this.applyDraftToRow({
              ...row,
              overtimeHours: savedDetail?.overtimeHours ?? latestSubmittedCumulativeOvertimeHours(
                  records,
                  [row.employeeCode, row.apiId],
                  this.getSelectedPayrollMonth(),
                ),
              downTime: savedDetail?.downTime ?? sumSubmittedTotalDownTimeAmount(
                  records,
                  [row.employeeCode, row.apiId],
                  this.getSelectedPayrollMonth(),
                ),
              overtime: savedDetail?.overtime ?? latestSubmittedTotalOvertimeAmount(
                  records,
                  [row.employeeCode, row.apiId],
                  this.getSelectedPayrollMonth(),
                ),
            }));
          }
          return next;
        });
        this.cdr.markForCheck();
      },
      error: (error: unknown) => {
        void this.alertService.error(
          'Overtime Data Unavailable',
          formatApiErrorMessage(error, 'Submitted overtime hours could not be loaded.'),
        );
      },
    });
  }

  private loadPayrollMonthLeaveDays(): void {
    if (this.editingId() !== null) {
      this.loadingLeaveDays.set(false);
      return;
    }
    this.leaveDaysSub?.unsubscribe();
    const payrollMonth = this.getSelectedPayrollMonth();
    if (this.leaveDaysMonth !== payrollMonth) {
      this.leaveDaysByEmployee.clear();
      this.leaveDaysMonth = payrollMonth;
      this.leaveDaysLoadFailed.set(false);
    }

    const employeesToLoad = this.currentPageSummaries().filter((employee) =>
      !this.leaveDaysByEmployee.has(canonicalAttendanceKey(employee.EmployeeCode)),
    );
    if (employeesToLoad.length === 0) {
      this.loadingLeaveDays.set(false);
      return;
    }

    this.loadingLeaveDays.set(true);
    const failedEmployees: Array<{ employeeCode: string; error: unknown }> = [];
    this.leaveDaysSub = from(employeesToLoad).pipe(
      concatMap((employee) => {
        const employeeCode = employee.EmployeeCode || employee.detail?.loginDetails.employeeCode || '';
        return this.leaveApplicationService
          .fetchLeaveApplicationsForEmployee(
            payrollLeaveSearchEmployeeCode(employeeCode),
            '',
            '',
            '',
          )
          .pipe(
            map((records): PayrollEmployeeLeaveResult => ({ employeeCode, records })),
            catchError((error: unknown) =>
              of<PayrollEmployeeLeaveResult>({ employeeCode, records: [], error }),
            ),
          );
      }),
      tap((result) => {
        if (!('error' in result)) {
          this.applyPayrollLeaveDays(result.employeeCode, result.records, payrollMonth);
        }
      }),
      toArray(),
    ).subscribe((results) => {
      for (const result of results) {
        if ('error' in result) {
          failedEmployees.push({ employeeCode: result.employeeCode, error: result.error });
        }
      }

      this.leaveDaysLoadFailed.set(failedEmployees.length > 0);
      this.loadingLeaveDays.set(false);
      if (failedEmployees.length > 0) {
        void this.alertService.error(
          'Leave Days Unavailable',
          `${failedEmployees.length} employee leave request(s) could not be loaded. ${formatApiErrorMessage(
            failedEmployees[0].error,
            'Paid and unpaid leave days could not be loaded for this payroll month.',
          )}`,
        );
      }
      this.cdr.markForCheck();
    });
  }

  private loadPayrollMonthWorkingDays(): void {
    const payrollMonth = this.getSelectedPayrollMonth();
    if (this.payrollWorkingDaysLoaded && this.payrollWorkingDaysMonth === payrollMonth) {
      return;
    }

    this.workingDaysSub?.unsubscribe();
    this.payrollWorkingDaysMonth = payrollMonth;
    this.payrollWorkingDaysLoaded = false;
    this.payrollWorkingDaysByEmployee.set(new Map());
    this.payrollWorkingDaysLoadFailed.set(false);
    const employees = this.employeeSummaries();
    if (employees.length === 0) {
      this.loadingPayrollWorkingDays.set(false);
      return;
    }

    const [yearText, monthText] = payrollMonth.split('-');
    const year = Number(yearText);
    const month = Number(monthText);
    const fromDate = `${yearText}-${monthText}-01`;
    const toDate = `${yearText}-${monthText}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`;

    this.loadingPayrollWorkingDays.set(true);
    this.workingDaysSub = this.attendanceManagementService
      .fetchRosterAttendance(employees, fromDate, toDate)
      .subscribe({
        next: (attendanceByEmployeeDay) => {
          const workingDaysByEmployee = new Map<string, number>();
          for (const employee of employees) {
            workingDaysByEmployee.set(
              canonicalAttendanceKey(employee.EmployeeCode),
              0,
            );
          }
          for (const employeeDay of attendanceByEmployeeDay.keys()) {
            const separator = employeeDay.lastIndexOf('|');
            const employeeKey = canonicalAttendanceKey(employeeDay.slice(0, separator));
            workingDaysByEmployee.set(
              employeeKey,
              (workingDaysByEmployee.get(employeeKey) ?? 0) + 1,
            );
          }
          this.payrollWorkingDaysByEmployee.set(workingDaysByEmployee);
          this.payrollWorkingDaysLoaded = true;
          this.loadingPayrollWorkingDays.set(false);
          this.cdr.markForCheck();
        },
        error: (error: unknown) => {
          this.payrollWorkingDaysLoadFailed.set(true);
          this.loadingPayrollWorkingDays.set(false);
          void this.alertService.error(
            'Working Days Unavailable',
            formatApiErrorMessage(error, 'Total working days could not be loaded for this payroll month.'),
          );
          this.cdr.markForCheck();
        },
      });
  }

  private applyPayrollLeaveDays(
    employeeCode: string,
    records: LeaveApplicationRecord[],
    payrollMonth: string,
  ): void {
    const employeeKey = canonicalAttendanceKey(employeeCode);
    const employeeLeaveCounts = countPayrollLeaveDays(records, payrollMonth);
    this.leaveDaysByEmployee.set(
      employeeKey,
      employeeLeaveCounts.get(employeeKey) ?? { paid: 0, unpaid: 0 },
    );
    this.rowCache.update((cache) => {
      const next = new Map(cache);
      for (const [apiId, row] of next) {
        if (canonicalAttendanceKey(row.employeeCode) !== employeeKey) {
          continue;
        }
        const leaveDays = this.getLeaveDays(row.employeeCode);
        next.set(apiId, this.recalculateRow({
          ...row,
          paidLeaveDays: leaveDays.paid,
          unpaidLeaveDays: leaveDays.unpaid,
        }));
      }
      return next;
    });
  }

  private refreshPayrollRows(): void {
    if (this.editingId() !== null) {
      return;
    }
    this.rowCache.set(new Map());
    this.hydrateSavedPayrollRows();
    if (this.employeeSummaries().length > 0) {
      this.loadCurrentPageDetails();
    }
  }

  private loadCurrentPageDetails(): void {
    if (this.editingId() !== null) {
      this.loadingPageDetails.set(false);
      return;
    }
    this.pageDetailsSub?.unsubscribe();
    const generation = ++this.pageDetailsGeneration;

    const missing = this.currentPageSummaries().filter(
      (summary) => !this.rowCache().has(this.resolveEmployeeKey(summary)),
    );

    if (missing.length === 0) {
      this.loadingPageDetails.set(false);
      return;
    }

    this.loadingPageDetails.set(true);

    this.pageDetailsSub = this.applicationFormService
      .fetchEmployeeProfileDetailsInBatches(missing, missing.length)
      .pipe(
        finalize(() => {
          if (generation !== this.pageDetailsGeneration) {
            return;
          }
          this.loadingPageDetails.set(false);
        }),
      )
      .subscribe({
        next: (records) => {
          if (generation !== this.pageDetailsGeneration) {
            return;
          }

          const rows = records.map((record) =>
            record.detail
              ? this.mapRecordToRow(record)
              : this.buildPlaceholderRowFromSummary(record),
          );

          this.rowCache.update((cache) => {
            const next = new Map(cache);
            for (const [index, row] of rows.entries()) {
              next.set(row.apiId, row);
              if (records[index]?.detail) {
                this.payrollDetailsLoaded.add(row.apiId);
              }
            }
            return next;
          });
        },
        error: (error: unknown) => {
          if (generation !== this.pageDetailsGeneration) {
            return;
          }
          void this.alertService.error(
            'Load Failed',
            formatApiErrorMessage(error, 'Failed to load employee payroll details for this page.'),
          );
        },
      });
  }

  private resolveEmployeeKey(record: ApplicationFormRecord): string {
    return record.apiId ?? record.EmployeeCode;
  }

  private buildPlaceholderRowFromSummary(record: ApplicationFormRecord): PayrollProcessRow {
    return this.applyDraftToRow({
      apiId: this.resolveEmployeeKey(record),
      employeeCode: record.EmployeeCode,
      legacyCode: record.detail?.loginDetails.legacyCode || record.ExtEmpNo || '',
      personName: record.EmployeeName,
      username: record.EmployeeCode,
      designation: record.Designation,
      department: record.Department,
      employeeCategory: record.EmploymentCategory,
      employmentNature: record.EmployeeNature,
      employmentType: record.EmploymentType,
      jobTitle: record.Designation,
      location: '',
      workGradeLevel: '',
      dateOfJoining: '',
      yearsOfService: 0,
      overtimeApplicable: false,
      allowancesApplicable: false,
      eobiApplicable: false,
      providentApplicable: false,
      basicSalary: 0,
      grossSalary: 0,
      grossSalaryInCash: 0,
      grossSalaryInBank: 0,
      paymentMode: '',
      medicalAllowance: 0,
      allowedLiters: 0,
      monthlyFuelRate: 0,
      fuelAllowance: 0,
      mobileAllowance: 0,
      carAllowance: 0,
      otherAllowances: 0,
      bonus: 0,
      lastMonthGrossSalary: 0,
      overtimeHours: 0,
      downTime: 0,
      overtime: 0,
      providentFund: 0,
      providentFundEmployer: 0,
      socialSecurityPunjab: 0,
      socialSecurityKpk: 0,
      gratuity: 0,
      eobiEmployee: 0,
      eobiEmployer: 0,
      arrears: 0,
      loanAdjustment: 0,
      loanAdvForm: 0,
      lateAttendDeduction: 0,
      paidLeaveDays: this.getLeaveDays(record.EmployeeCode).paid,
      unpaidLeaveDays: this.getLeaveDays(record.EmployeeCode).unpaid,
      costToCompany: 0,
      taxDeduction: 0,
      approved: this.approvalForEmployee(this.resolveEmployeeKey(record)),
    });
  }

  private mapRecordToRow(record: ApplicationFormRecord): PayrollProcessRow {
    const detail = record.detail;
    const remuneration = detail?.remuneration;
    const employeeCode = record.EmployeeCode || detail?.loginDetails.employeeCode || '';
    const savedPayrollDetail = this.findSavedPayrollDetail(record.apiId ?? '', employeeCode);
    const employeeName = detail?.personalInfo.personName || record.EmployeeName;
    // Application Form "Gross Salary" is stored in remuneration.basicSalary.
    const grossSalary = this.parseAmount(remuneration?.basicSalary ?? 0);
    const paymentMode = String(remuneration?.paymentMode ?? '');
    const cashPercentage = this.parseAmount(remuneration?.cashSalaryPercentage ?? 0);
    const bankPercentage = this.parseAmount(remuneration?.taxPercentage ?? 0);
    const grossSalaryBreakdown = computeGrossSalaryBreakdown(
      grossSalary,
      paymentMode,
      cashPercentage,
      bankPercentage,
    );
    const medicalAllowance = computeMedicalAllowance(grossSalaryBreakdown.grossSalaryInBank);
    const basicSalary = computeBasicSalary(grossSalaryBreakdown.grossSalaryInBank);
    const allowedLiters = this.parseFuelLiters(remuneration?.fuelLimit);
    const profileFuelAmount = this.parseAmount(remuneration?.fuelAllowances ?? 0);
    // Prefer a derived per-liter rate from profile fuel amount; otherwise Fuel Price Adjust is the rate.
    const monthlyFuelRate =
      allowedLiters > 0 && profileFuelAmount > 0
        ? profileFuelAmount / allowedLiters
        : 0;
    const lastMonthGrossSalary = this.resolveLastMonthGrossSalary(
      record.EmployeeCode,
      grossSalary,
    );

    const payrollRow: PayrollProcessRow = {
      apiId: record.apiId ?? record.EmployeeCode,
      employeeCode,
      legacyCode: detail?.loginDetails.legacyCode || record.ExtEmpNo || '',
      personName: employeeName,
      username: detail?.loginDetails.userId || employeeCode,
      designation: record.Designation || detail?.personalInfo.designation || '',
      department: record.Department,
      employeeCategory: record.EmploymentCategory,
      employmentNature: record.EmployeeNature,
      employmentType: record.EmploymentType,
      jobTitle: detail?.personalInfo.designation ?? record.Designation,
      location: resolveBranchCode(detail?.personalInfo.branchLocation ?? ''),
      workGradeLevel: detail?.personalInfo.workGradeLevel ?? '',
      dateOfJoining: remuneration?.dateOfJoining ?? '',
      yearsOfService: 0,
      overtimeApplicable: this.isYesFlag(remuneration?.overTimeApplicable),
      allowancesApplicable: this.isYesFlag(remuneration?.allowancesApplicable),
      eobiApplicable: this.isYesFlag(remuneration?.eobiApplicable),
      providentApplicable: this.isYesFlag(remuneration?.providentApplicable),
      basicSalary,
      grossSalary,
      grossSalaryInCash: grossSalaryBreakdown.grossSalaryInCash,
      grossSalaryInBank: grossSalaryBreakdown.grossSalaryInBank,
      paymentMode,
      medicalAllowance,
      allowedLiters,
      monthlyFuelRate,
      fuelAllowance: 0,
      mobileAllowance: savedPayrollDetail?.mobileAllowance ?? this.parseAmount(remuneration?.mobileAllowances ?? 0),
      carAllowance: savedPayrollDetail?.carAllowance ?? this.parseAmount(remuneration?.carAllowances ?? 0),
      otherAllowances: savedPayrollDetail?.otherAllowances ?? this.parseAmount(remuneration?.otherAllowances ?? 0),
      bonus: savedPayrollDetail?.bonus ?? 0,
      lastMonthGrossSalary,
      overtimeHours: savedPayrollDetail?.overtimeHours ?? latestSubmittedCumulativeOvertimeHours(
        this.overtimeRecords(),
        [employeeCode, record.apiId ?? ''],
        this.getSelectedPayrollMonth(),
      ),
      downTime: savedPayrollDetail?.downTime ?? sumSubmittedTotalDownTimeAmount(
        this.overtimeRecords(),
        [employeeCode, record.apiId ?? ''],
        this.getSelectedPayrollMonth(),
      ),
      overtime: savedPayrollDetail?.overtime ?? latestSubmittedTotalOvertimeAmount(
        this.overtimeRecords(),
        [employeeCode, record.apiId ?? ''],
        this.getSelectedPayrollMonth(),
      ),
      providentFund: 0,
      providentFundEmployer: 0,
      socialSecurityPunjab: 0,
      socialSecurityKpk: 0,
      gratuity: 0,
      eobiEmployee: 0,
      eobiEmployer: 0,
      arrears: savedPayrollDetail?.arrears ?? 0,
      loanAdjustment: savedPayrollDetail?.loanAdjustment ?? this.resolvePayrollLoanAdjustment(employeeCode, employeeName),
      loanAdvForm: savedPayrollDetail?.loanAdvForm ?? this.resolvePayrollAdvanceDeduction(employeeCode, employeeName),
      lateAttendDeduction: savedPayrollDetail?.lateAttendDeduction ?? 0,
      paidLeaveDays: this.getLeaveDays(employeeCode).paid,
      unpaidLeaveDays: this.getLeaveDays(employeeCode).unpaid,
      costToCompany: 0,
      taxDeduction: 0,
      approved: savedPayrollDetail?.approved ?? this.approvalForEmployee(record.apiId ?? record.EmployeeCode),
    };
    const row = this.applyDraftToRow(payrollRow);
    return savedPayrollDetail ? this.applySavedPayrollDetail(row, savedPayrollDetail) : row;
  }

  private applyDraftToRow(row: PayrollProcessRow): PayrollProcessRow {
    return this.recalculateRow({
      ...row,
      ...this.rowDraftOverrides.get(row.apiId),
      approved: this.approvalForEmployee(row.apiId),
    });
  }

  private recalculateRow(row: PayrollProcessRow): PayrollProcessRow {
    // Gross comes from Application Form; medical and basic are derived from it.
    const grossSalary = row.grossSalary > 0 ? row.grossSalary : row.basicSalary;
    const grossSalaryBreakdown = {
      grossSalaryInCash: row.grossSalaryInCash || 0,
      grossSalaryInBank: row.grossSalaryInBank || 0,
    };

    const medicalAllowance = computeMedicalAllowance(grossSalaryBreakdown.grossSalaryInBank);
    const basicSalary = computeBasicSalary(grossSalaryBreakdown.grossSalaryInBank);
    const providentFund = row.providentApplicable ? computeProvidentFund(basicSalary) : 0;

    const effectiveFuelRate = row.monthlyFuelRate + this.fuelPriceAdjust();
    const fuelAllowance = row.allowancesApplicable
      ? computeFuelAllowance(row.allowedLiters, effectiveFuelRate)
      : 0;
    const mobileAllowance = row.allowancesApplicable ? row.mobileAllowance : 0;
    const carAllowance = row.allowancesApplicable ? row.carAllowance : 0;
    const otherAllowances = row.allowancesApplicable ? row.otherAllowances : 0;

    const overtimeHours = row.overtimeApplicable ? row.overtimeHours : 0;
    const overtime = row.overtimeApplicable ? row.overtime : 0;

    const gratuity = computeGratuity(
      grossSalaryBreakdown.grossSalaryInBank,
      row.dateOfJoining,
      this.getPayrollAsOfDate(),
    );
    const minimumWage = this.minimumWageAdjust();
    const { employee: eobiEmployee, employer: eobiEmployer } = computeEobiContributions(
      minimumWage,
      row.eobiApplicable,
    );

    // Social Security calculation based on branch
    const socialSecurityPunjab = this.calculateSocialSecurityPunjab(
      minimumWage,
      grossSalary,
      row.location,
    );
    const socialSecurityKpk = this.calculateSocialSecurityKpk(
      minimumWage,
      grossSalary,
      row.location,
    );
    const leaveDeduction = computePayrollLeaveDeduction(
      grossSalary,
      row.unpaidLeaveDays,
      this.selectedYear(),
      this.selectedMonth(),
    );
    const costToCompany =
      grossSalary +
      fuelAllowance +
      mobileAllowance +
      carAllowance +
      otherAllowances +
      row.bonus +
      overtime +
      eobiEmployer +
      row.arrears +
      gratuity +
      providentFund -
      (socialSecurityPunjab + socialSecurityKpk + eobiEmployee + providentFund + row.loanAdjustment + row.loanAdvForm + leaveDeduction);
    const taxDeduction = computeMonthlyWithholdingTax(
      basicSalary,
      this.withholdingTaxBrackets(),
    );

    const recalculatedRow: PayrollProcessRow = {
      ...row,
      basicSalary,
      medicalAllowance,
      grossSalary,
      grossSalaryInCash: grossSalaryBreakdown.grossSalaryInCash,
      grossSalaryInBank: grossSalaryBreakdown.grossSalaryInBank,
      fuelAllowance,
      mobileAllowance,
      carAllowance,
      otherAllowances,
      overtimeHours,
      overtime,
      providentFund,
      providentFundEmployer: providentFund,
      socialSecurityPunjab,
      socialSecurityKpk,
      gratuity,
      eobiEmployee,
      eobiEmployer,
      lateAttendDeduction: leaveDeduction,
      costToCompany,
      taxDeduction,
    };
    const grossPayables = this.grossPayablesForRow(recalculatedRow);
    const totalEarnings =
      recalculatedRow.grossSalary +
      recalculatedRow.fuelAllowance +
      recalculatedRow.mobileAllowance +
      recalculatedRow.carAllowance +
      recalculatedRow.otherAllowances +
      recalculatedRow.bonus +
      recalculatedRow.overtime;

    return {
      ...recalculatedRow,
      grossPayableCash: grossPayables.grossPayableCash,
      totalEarnings,
      netPayable: grossPayables.grossPayableBank,
      netPayableAfterTax: Math.max(0, grossPayables.grossPayableBank - recalculatedRow.taxDeduction),
      netPayableManagement:
        Math.max(0, grossPayables.grossPayableBank - recalculatedRow.taxDeduction) +
        grossPayables.grossPayableCash,
    };
  }

  private loadWithholdingTaxes(): void {
    this.withholdingTaxService.fetchWithholdingTaxes().subscribe({
      next: (brackets) => {
        this.withholdingTaxBrackets.set(brackets);
        if (this.editingId() === null) {
          this.rowCache.update((cache) => {
            const next = new Map(cache);
            for (const [id, row] of next) {
              next.set(id, this.recalculateRow(row));
            }
            return next;
          });
        }
        this.cdr.markForCheck();
      },
      error: () => {
        // Payroll remains usable when withholding tax setup is unavailable.
      },
    });
  }

  private getPayrollAsOfDate(): Date {
    const year = this.selectedYear();
    const month = this.selectedMonth();
    return new Date(year, month - 1, 1);
  }

  private calculateSocialSecurityPunjab(
    minimumWage: number,
    grossSalary: number,
    location: string,
  ): number {
    return this.parseAmount(
      computeSocialSecurityPunjab(minimumWage, grossSalary, location || ''),
    );
  }

  private calculateSocialSecurityKpk(
    minimumWage: number,
    grossSalary: number,
    location: string,
  ): number {
    return this.parseAmount(
      computeSocialSecurityKpk(minimumWage, grossSalary, location || ''),
    );
  }

  /** Reads application-form Fuel Limit (liters), tolerating formatted API values. */
  private parseFuelLiters(value: string | number | null | undefined): number {
    const formatted = this.applicationFormService.formatFuelLimitForForm(value);
    if (!formatted) {
      return 0;
    }
    return this.parseAmount(formatted.replace(/,/g, ''));
  }

  private isYesFlag(value: string | undefined): boolean {
    const normalized = (value ?? '').trim().toLowerCase();
    return normalized === 'yes' || normalized === 'y' || normalized === '1' || normalized === 'true';
  }

  private resolvePayrollLoanAdjustment(employeeCode: string, employeeName: string): number {
    const loanRecord = this.findLoanAdvanceRecord(employeeCode, employeeName, false);
    if (!loanRecord) {
      return 0;
    }

    return this.parseAmount(
      loanRecord.RepaymentSchedule.installmentAmount ||
        loanRecord.RepaymentSchedule.deductionAmount ||
        loanRecord.LoanDetail.newLoanRequest.installmentAmount ||
        '0',
    );
  }

  private resolvePayrollAdvanceDeduction(employeeCode: string, employeeName: string): number {
    const advanceRecord = this.findLoanAdvanceRecord(employeeCode, employeeName, true);
    if (!advanceRecord) {
      return 0;
    }

    return this.parseAmount(
      advanceRecord.AdvanceDetail.advanceAmountToBeDeductedThisMonth ||
        advanceRecord.RepaymentSchedule.deductionAmount ||
        advanceRecord.AdvanceDetail.newAdvanceRequest.advanceAmountRequested ||
        '0',
    );
  }

  private findLoanAdvanceRecord(
    employeeCode: string,
    employeeName: string,
    salaryAdvance: boolean,
  ): LoanAdvanceRecord | undefined {
    const normalizedCode = employeeCode.trim().toLowerCase();
    const normalizedName = employeeName.trim().toLowerCase();
    const selectedPayrollMonth = this.getSelectedPayrollMonth();

    return [...this.loanAdvanceService.loans()]
      .sort((left, right) => right.Id - left.Id)
      .find((record) => {
        const requestType = this.resolveLoanRequestType(record);
        const matchesRequestType = salaryAdvance
          ? requestType === 'salary advance' || requestType === 'salary_advance' || requestType === 'advance'
          : requestType === 'loan';

        if (!matchesRequestType) {
          return false;
        }

        const recordEmployeeCode = (record.EmployeeID || record.HeaderInfo.employeeID || '').trim().toLowerCase();
        const recordEmployeeName = (record.EmployeeName || record.HeaderInfo.employeeName || '').trim().toLowerCase();
        const matchesEmployee =
          (normalizedCode && recordEmployeeCode === normalizedCode) ||
          (!normalizedCode && normalizedName && recordEmployeeName === normalizedName) ||
          (normalizedCode && recordEmployeeName === normalizedName);

        if (!matchesEmployee) {
          return false;
        }

        const recordPayrollMonth = this.normalizePayrollMonth(
          record.PayrollMonth || record.HeaderInfo.payrollMonth || '',
        );

        return !recordPayrollMonth || recordPayrollMonth === selectedPayrollMonth;
      });
  }

  private resolveLoanRequestType(record: LoanAdvanceRecord): string {
    return (record.RequestType || record.HeaderInfo.requestType || '').trim().toLowerCase();
  }

  private getSelectedPayrollMonth(): string {
    return `${this.selectedYear()}-${String(this.selectedMonth()).padStart(2, '0')}`;
  }

  private getLeaveDays(employeeCode: string): PayrollLeaveDayCounts {
    return this.leaveDaysByEmployee.get(canonicalAttendanceKey(employeeCode)) ?? { paid: 0, unpaid: 0 };
  }

  private normalizePayrollMonth(value: string): string {
    const trimmed = value.trim();
    const directMatch = trimmed.match(/^(\d{4})-(\d{2})$/);
    if (directMatch) {
      return `${directMatch[1]}-${directMatch[2]}`;
    }

    const dateMatch = trimmed.match(/^(\d{4})-(\d{2})-\d{2}$/);
    if (dateMatch) {
      return `${dateMatch[1]}-${dateMatch[2]}`;
    }

    return '';
  }

  private resolveLastMonthGrossSalary(employeeCode: string, grossSalary: number): number {
    const cached = this.lastMonthGrossSalaryCache.get(employeeCode);
    if (cached !== undefined) {
      return cached;
    }

    const priorRecords = this.payrollSetupService
      .records()
      .filter((record) => record.employeeId === employeeCode)
      .sort((a, b) => b.id - a.id);

    const result =
      priorRecords.length > 0
        ? computeGrossSalary(priorRecords[0].basicSalary, priorRecords[0].medicalAllowance)
        : grossSalary;

    this.lastMonthGrossSalaryCache.set(employeeCode, result);
    return result;
  }

  private buildYearOptions(): number[] {
    const currentYear = new Date().getFullYear();
    const years: number[] = [];
    for (let year = currentYear - 5; year <= currentYear + 5; year += 1) {
      years.push(year);
    }
    return years;
  }

  private loadLoggedInUserProfile(): void {
    const sessionUserId = this.authService.getSessionUserId();
    const employeeRecord = this.applicationFormService.getSignedInUserRecord(sessionUserId);

    if (!employeeRecord) {
      this.refreshLoggedInUserFields();
      return;
    }

    const existingUserId = employeeRecord.detail?.loginDetails.userId?.trim();
    if (existingUserId) {
      this.loggedInUserId.set(existingUserId);
      this.loggedInUserName.set(this.resolveLoggedInUserName(employeeRecord));
      this.cdr.markForCheck();
      return;
    }

    const apiId = employeeRecord.apiId;
    if (!apiId) {
      this.refreshLoggedInUserFields();
      return;
    }

    this.applicationFormService.fetchEmployeeProfileDetail(apiId).subscribe({
      next: (record) => {
        const userId = record.detail?.loginDetails.userId?.trim();
        if (userId) {
          this.loggedInUserId.set(userId);
        } else {
          this.loggedInUserId.set(this.resolveLoggedInUserId(record));
        }

        const name =
          record.EmployeeName?.trim() ||
          record.detail?.loginDetails.employeeName?.trim() ||
          record.detail?.personalInfo.personName?.trim();
        if (name) {
          this.loggedInUserName.set(name);
        } else {
          this.loggedInUserName.set(this.resolveLoggedInUserName(record));
        }

        this.cdr.markForCheck();
      },
      error: () => {
        this.refreshLoggedInUserFields();
      },
    });
  }

  private refreshLoggedInUserFields(): void {
    this.loggedInUserId.set(this.resolveLoggedInUserId());
    this.loggedInUserName.set(this.resolveLoggedInUserName());
    this.cdr.markForCheck();
  }

  private resolveLoggedInUserId(record?: ApplicationFormRecord): string {
    const employeeRecord =
      record ??
      this.applicationFormService.getSignedInUserRecord(this.authService.getSessionUserId());
    const loginUserId = employeeRecord?.detail?.loginDetails.userId?.trim();
    if (loginUserId) {
      return loginUserId;
    }

    const sessionUser = this.authService.getSessionUser();
    if (sessionUser?.id) {
      return String(sessionUser.id);
    }

    return this.authService.getSessionUserId()?.trim() || '—';
  }

  private resolveLoggedInUserName(record?: ApplicationFormRecord): string {
    const employeeRecord =
      record ??
      this.applicationFormService.getSignedInUserRecord(this.authService.getSessionUserId());
    if (employeeRecord?.EmployeeName?.trim()) {
      return employeeRecord.EmployeeName.trim();
    }

    const sessionUser = this.authService.getSessionUser();
    if (sessionUser?.name?.trim()) {
      return sessionUser.name.trim();
    }

    return this.authService.getSessionUserId()?.trim() || '—';
  }
}
