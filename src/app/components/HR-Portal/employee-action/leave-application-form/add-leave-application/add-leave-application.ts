import { CommonModule } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  HostListener,
  OnDestroy,
  OnInit,
  computed,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { finalize, forkJoin, Observable, of, switchMap } from 'rxjs';
import { AlertService } from '../../../../../services/alert.service';
import {
  LeaveApplicationAddPayload,
  LeaveApplicationRecord,
  LeaveApplicationService,
} from '../../../../../services/leave-application.service';
import {
  ApplicationFormDetail,
  ApplicationFormService,
  ApplicationFormRecord,
} from '../../../../../services/application-form.service';
import { LeaveTypeRecord, LeaveTypeService } from '../../../../../services/leave-type.service';
import { formatApiErrorMessage } from '../../../../../utils/api-error.util';
import {
  CPL_MONTHLY_LEAVE_DAY_LIMIT,
  exceedsCplMonthlyLeaveDayLimit,
  getCplMonthlyQueryRange,
  isCplDailyAdjustmentLeaveType,
  isCplLeaveType,
  isCplMonthlyLimitLeaveType,
} from '../../../../../utils/cpl-leave-limit.util';
import { hasOverlappingLeaveApplication } from '../../../../../utils/leave-date-overlap.util';
import { normalizeEmploymentStatus } from '../../../../../utils/employment-status.util';
import {
  formatApiToDateSlash,
  formatDateForInput,
  formatDateInputSlash,
  formatDateSlashToApi,
  parseSlashOrIsoDate,
} from '../../../../../utils/date-format.util';
import { glAccountBranchLabel } from '../../../../setup/gl-account-determination/gl-account-branch.options';
import { FormDraftService } from '../../../../../services/form-draft.service';
import {
  isDraftNullableNumber,
  isDraftString,
  matchesDraftSchema,
} from '../../form-draft.utils';

const LEAVE_APPLICATION_DRAFT_KEY = 'hr:employee-action:leave-application:add';

interface LeaveApplicationDraft {
  formNumber: string; employeeId: string; employeeName: string; employeeCategory: string;
  employmentNature: string; employmentType: string; workGradeLevel: string; department: string;
  jobTitle: string; location: string; requestDate: string; leaveType: string; causeOfLeave: string;
  fromDate: string; toDate: string; totalLeaveDaysRequested: number | null; totalLeaves: number | null;
  leavesAvailed: number | null; remainingLeaves: number | null; requestStatus: string; remarks: string;
}

function isLeaveApplicationDraft(value: unknown): value is LeaveApplicationDraft {
  return matchesDraftSchema(value, {
    formNumber: isDraftString, employeeId: isDraftString, employeeName: isDraftString,
    employeeCategory: isDraftString, employmentNature: isDraftString, employmentType: isDraftString,
    workGradeLevel: isDraftString, department: isDraftString, jobTitle: isDraftString,
    location: isDraftString, requestDate: isDraftString, leaveType: isDraftString,
    causeOfLeave: isDraftString, fromDate: isDraftString, toDate: isDraftString,
    totalLeaveDaysRequested: isDraftNullableNumber, totalLeaves: isDraftNullableNumber,
    leavesAvailed: isDraftNullableNumber, remainingLeaves: isDraftNullableNumber,
    requestStatus: (item) => item === '' || item === 'Submitted' || item === 'Approved' || item === 'Rejected',
    remarks: isDraftString,
  });
}

interface LeaveEmployeeOption {
  employeeId: string;
  employeeName: string;
  employeeCategory: string;
  employmentNature: string;
  employmentType: string;
  workGradeLevel: string;
  department: string;
  jobTitle: string;
  location: string;
  leaveType: string;
  totalLeaves: number | null;
  leavesAvailed: number | null;
  remainingLeaves: number | null;
}

@Component({
  selector: 'app-add-leave-application',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './add-leave-application.html',
  styleUrls: [
    '../../../Application-Form/create-job-requisition/create-job-requisition.css',
    '../../probation-evaluation-form/add-probation-evaluation/add-probation-evaluation.css',
    './add-leave-application.css',
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AddLeaveApplicationComponent implements OnInit, AfterViewInit, OnDestroy {
  private readonly sectionIds = [
    'header-info-section',
    'leave-detail-section',
    'leave-management-section',
    'leave-balance-information-section',
  ] as const;
  private sectionObserver: IntersectionObserver | null = null;

  protected editingId: string | null = null;
  protected pageTitle = 'Add Leave Request';
  protected submitButtonLabel = 'Save Leave Request';
  protected readonly saving = signal(false);

  get pageSubtitle(): string {
    return 'Submit employee leave requests with balance tracking and approval details.';
  }

  constructor(
    private readonly router: Router,
    private readonly route: ActivatedRoute,
    private readonly alertService: AlertService,
    private readonly leaveService: LeaveApplicationService,
    private readonly applicationFormService: ApplicationFormService,
    private readonly leaveTypeService: LeaveTypeService,
    private readonly cdr: ChangeDetectorRef,
    private readonly formDraftService: FormDraftService,
  ) {}

  private readonly employeeOptions = signal<LeaveEmployeeOption[]>([]);
  private originalLeaveApplicationRecord: LeaveApplicationRecord | null = null;
  private leaveManagementLoadId = 0;
  protected readonly leaveTypeOptions = signal<LeaveTypeRecord[]>([]);
  protected readonly selectedEmployeeLeaveRows = computed(() => {
    const rows = this.selectedEmployeeRecord()?.detail?.leaveManagement ?? [];
    return this.getLeaveRowsWithDefaultTypes(rows);
  });
  protected readonly selectedEmployeeLeaveTypeOptions = computed(() => {
    const seen = new Set<string>();
    const rows = this.selectedEmployeeLeaveRows();
    return rows
      .map((row) => this.resolveLeaveTypeName(row.leaveType))
      .filter((value) => {
        const normalized = value.trim().toLowerCase();
        if (!normalized || seen.has(normalized)) {
          return false;
        }
        seen.add(normalized);
        return true;
      });
  });
  protected readonly leaveTypeSelectOptions = computed(() => {
    const options = [...this.leaveTypeOptions()];
    const current = this.leaveType().trim();
    if (!current) {
      return options;
    }

    const normalizedCurrent = current.toLowerCase();
    const exists = options.some((option) => {
      const name = String(option.name ?? '').trim().toLowerCase();
      const code = String(option.code ?? '').trim().toLowerCase();
      return name === normalizedCurrent || code === normalizedCurrent;
    });

    if (exists) {
      return options;
    }

    return [
      ...options,
      {
        id: `current-${current}`,
        name: current,
        code: '',
        description: '',
        status: 0,
      },
    ];
  });

  protected readonly activeSection = signal('header-info-section');
  protected readonly formNumber = signal(this.generateFormNumber());
  protected readonly employeeId = signal('');
  protected readonly employeeName = signal('');
  protected readonly employeeCategory = signal('');
  protected readonly employmentNature = signal('');
  protected readonly employmentType = signal('');
  protected readonly workGradeLevel = signal('');
  protected readonly department = signal('');
  protected readonly jobTitle = signal('');
  protected readonly location = signal('');
  protected readonly requestDate = signal(this.getTodayDate());
  protected readonly leaveType = signal('');
  protected readonly causeOfLeave = signal('');
  protected readonly fromDate = signal('');
  protected readonly toDate = signal('');
  protected readonly totalLeaveDaysRequested = signal<number | null>(null);
  protected readonly totalLeaves = signal<number | null>(null);
  protected readonly leavesAvailed = signal<number | null>(null);
  protected readonly remainingLeaves = signal<number | null>(null);
  private readonly selectedLeaveTypeTotalLeaves = signal<number | null>(null);
  private readonly selectedLeaveTypeLeavesAvailed = signal<number | null>(null);
  private readonly selectedLeaveTypeRemainingLeaves = signal<number | null>(null);
  protected readonly requestStatus = signal<'Submitted' | 'Approved' | 'Rejected' | ''>('');
  protected readonly remarks = signal('');
  protected readonly leaveBalanceLocked = computed(() => !this.editingId && !!this.selectedEmployeeRecord());
  protected readonly loadingEmployeeLeaveManagement = signal(false);

  protected readonly codeSuggestionsOpen = signal(false);
  protected readonly nameSuggestionsOpen = signal(false);
  protected readonly codeSuggestions = computed(() => this.filterEmployeeSuggestions(this.employeeId()));
  protected readonly nameSuggestions = computed(() => this.filterEmployeeSuggestions(this.employeeName()));

  ngOnInit(): void {
    this.loadLeaveTypeOptions();

    this.applicationFormService.fetchEmployeeProfiles().subscribe({
      next: () => {
        this.employeeOptions.set(this.buildEmployeeOptions());
        if (this.employeeId().trim()) {
          this.loadSelectedEmployeeProfile(null, this.findMatchingEmployeeRecord(this.employeeId()));
        }
        this.cdr.markForCheck();
      },
      error: (error: unknown) => {
        void this.alertService.error(
          'Load Failed',
          formatApiErrorMessage(error, 'Failed to load employees for search.'),
        );
      },
    });

    const editId = this.route.snapshot.paramMap.get('id');
    if (!editId) {
      this.initialDraft = this.buildDraftSnapshot();
      const savedDraft = this.formDraftService.loadDraft(LEAVE_APPLICATION_DRAFT_KEY, isLeaveApplicationDraft);
      if (savedDraft) {
        this.restoreDraft(savedDraft);
        this.draftRestored = true;
        this.draftSaved = true;
        this.cdr.markForCheck();
      }
      return;
    }

    this.editingId = editId;
    this.pageTitle = 'Update Leave Request';
    this.submitButtonLabel = 'Update Leave Request';

    this.leaveService.fetchLeaveApplicationDetail(editId).subscribe({
      next: (record) => {
        this.originalLeaveApplicationRecord = record;
        this.populateFromRecord(record);
        this.cdr.markForCheck();
      },
      error: (error: unknown) => {
        void this.alertService.error(
          'Load Failed',
          formatApiErrorMessage(error, 'Failed to load leave application for edit.'),
        );
      },
    });
  }

  protected draftRestored = false;
  protected draftSaved = false;
  private initialDraft: LeaveApplicationDraft | null = null;

  @HostListener('input')
  @HostListener('change')
  protected onDraftInput(): void {
    if (this.editingId) return;
    this.formDraftService.scheduleSave(LEAVE_APPLICATION_DRAFT_KEY, () => this.buildDraftSnapshot());
    this.draftSaved = true;
  }

  @HostListener('click', ['$event'])
  protected onDraftClick(event: Event): void {
    if (this.editingId || (event.target instanceof Element && event.target.closest('.hr-draft-controls'))) return;
    this.formDraftService.scheduleSave(LEAVE_APPLICATION_DRAFT_KEY, () => this.buildDraftSnapshot());
    this.draftSaved = true;
  }

  protected clearSavedDraft(): void {
    this.formDraftService.clearDraft(LEAVE_APPLICATION_DRAFT_KEY);
    this.draftRestored = false;
    this.draftSaved = false;
  }

  protected async clearForm(): Promise<void> {
    if (this.editingId || this.saving()) return;
    const confirmed = await this.alertService.confirmWarning(
      'Clear leave form?',
      'This will remove all entered leave request details.',
      'Clear form',
    );
    if (!confirmed) return;
    this.formDraftService.clearDraft(LEAVE_APPLICATION_DRAFT_KEY);
    this.restoreDraft(this.initialDraft ?? this.buildDraftSnapshot());
    this.draftRestored = false;
    this.draftSaved = false;
    this.codeSuggestionsOpen.set(false);
    this.nameSuggestionsOpen.set(false);
    this.selectedEmployeeRecord.set(null);
    this.selectedLeaveTypeTotalLeaves.set(null);
    this.selectedLeaveTypeLeavesAvailed.set(null);
    this.selectedLeaveTypeRemainingLeaves.set(null);
    this.cdr.markForCheck();
  }

  private buildDraftSnapshot(): LeaveApplicationDraft {
    return {
      formNumber: this.formNumber(), employeeId: this.employeeId(), employeeName: this.employeeName(),
      employeeCategory: this.employeeCategory(), employmentNature: this.employmentNature(),
      employmentType: this.employmentType(), workGradeLevel: this.workGradeLevel(),
      department: this.department(), jobTitle: this.jobTitle(), location: this.location(),
      requestDate: this.requestDate(), leaveType: this.leaveType(), causeOfLeave: this.causeOfLeave(),
      fromDate: this.fromDate(), toDate: this.toDate(),
      totalLeaveDaysRequested: this.totalLeaveDaysRequested(), totalLeaves: this.totalLeaves(),
      leavesAvailed: this.leavesAvailed(), remainingLeaves: this.remainingLeaves(),
      requestStatus: this.requestStatus(), remarks: this.remarks(),
    };
  }

  private restoreDraft(draft: LeaveApplicationDraft): void {
    this.formNumber.set(draft.formNumber); this.employeeId.set(draft.employeeId);
    this.employeeName.set(draft.employeeName); this.employeeCategory.set(draft.employeeCategory);
    this.employmentNature.set(draft.employmentNature); this.employmentType.set(draft.employmentType);
    this.workGradeLevel.set(draft.workGradeLevel); this.department.set(draft.department);
    this.jobTitle.set(draft.jobTitle); this.location.set(draft.location);
    this.requestDate.set(draft.requestDate); this.leaveType.set(draft.leaveType);
    this.causeOfLeave.set(draft.causeOfLeave); this.fromDate.set(draft.fromDate);
    this.toDate.set(draft.toDate); this.totalLeaveDaysRequested.set(draft.totalLeaveDaysRequested);
    this.totalLeaves.set(draft.totalLeaves); this.leavesAvailed.set(draft.leavesAvailed);
    this.remainingLeaves.set(draft.remainingLeaves);
    this.requestStatus.set(draft.requestStatus as '' | 'Submitted' | 'Approved' | 'Rejected');
    this.remarks.set(draft.remarks);
  }

  ngAfterViewInit(): void {
    this.initializeSectionObserver();
  }

  ngOnDestroy(): void {
    this.sectionObserver?.disconnect();
    this.sectionObserver = null;
  }

  protected back(): void {
    void this.router.navigateByUrl('/employee-action/leave-application-form');
  }

  protected onEmployeeIdInput(value: string): void {
    this.employeeId.set(value);
    if (this.editingId) {
      return;
    }
    this.codeSuggestionsOpen.set(value.trim().length > 0);
    this.closeNameSuggestions();
  }

  protected onEmployeeNameInput(value: string): void {
    this.employeeName.set(value);
    if (this.editingId) {
      return;
    }
    this.nameSuggestionsOpen.set(value.trim().length > 0);
    this.closeCodeSuggestions();
  }

  protected openCodeSuggestions(): void {
    if (this.editingId || !this.employeeId().trim()) {
      return;
    }
    this.codeSuggestionsOpen.set(true);
    this.closeNameSuggestions();
  }

  protected openNameSuggestions(): void {
    if (this.editingId || !this.employeeName().trim()) {
      return;
    }
    this.nameSuggestionsOpen.set(true);
    this.closeCodeSuggestions();
  }

  protected closeCodeSuggestions(): void {
    this.codeSuggestionsOpen.set(false);
  }

  protected closeNameSuggestions(): void {
    this.nameSuggestionsOpen.set(false);
  }

  protected onCodeInputBlur(): void {
    setTimeout(() => this.closeCodeSuggestions(), 150);
  }

  protected onNameInputBlur(): void {
    setTimeout(() => this.closeNameSuggestions(), 150);
  }

  protected selectEmployee(employee: LeaveEmployeeOption): void {
    this.closeCodeSuggestions();
    this.closeNameSuggestions();
    const cachedRecord = this.findMatchingEmployeeRecord(employee.employeeId);
    this.selectedEmployeeRecord.set(cachedRecord);
    this.populateFromEmployeeOption(employee);

    if (!cachedRecord?.apiId) {
      this.cdr.markForCheck();
      return;
    }

    this.loadSelectedEmployeeProfile(cachedRecord.apiId, cachedRecord);
  }

  private readonly selectedEmployeeRecord = signal<ApplicationFormRecord | null>(null);

  protected onLeaveTypeChange(value: string): void {
    const resolved = this.resolveLeaveTypeName(value);
    this.leaveType.set(resolved);
    this.applySelectedLeaveTypeBalance();
  }

  protected onFromDateChange(value: string): void {
    this.fromDate.set(value);
    this.syncTotalLeaveDays();
  }

  protected onToDateChange(value: string): void {
    this.toDate.set(value);
    this.syncTotalLeaveDays();
  }

  protected onTotalLeavesChange(value: number | string | null): void {
    if (this.leaveBalanceLocked()) {
      return;
    }
    this.totalLeaves.set(this.parseNumber(value));
    this.syncRemainingLeaves();
  }

  protected onLeavesAvailedChange(value: number | string | null): void {
    if (this.leaveBalanceLocked()) {
      return;
    }
    this.leavesAvailed.set(this.parseNumber(value));
    this.syncRemainingLeaves();
  }

  protected scrollToSection(sectionId: string): void {
    this.activeSection.set(sectionId);
    setTimeout(() => {
      const element = document.getElementById(sectionId);
      if (element) {
        element.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 0);
  }

  protected save(): void {
    if (this.saving()) {
      return;
    }

    if (!this.formNumber().trim()) {
      void this.alertService.warning('Validation', 'Form Number is required.');
      return;
    }

    if (!this.employeeId().trim() || !this.employeeName().trim()) {
      void this.alertService.warning('Validation', 'Employee ID and Employee Name are required.');
      return;
    }

    if (!this.leaveType().trim() || !this.fromDate().trim() || !this.toDate().trim()) {
      void this.alertService.warning('Validation', 'Leave Type, From Date, and To Date are required.');
      return;
    }

    if (!this.resolveSelectedLeaveTypeCode()) {
      void this.alertService.warning(
        'Validation',
        'The selected leave type has no Type code. Reload leave types and try again.',
      );
      return;
    }

    const totalDays = this.totalLeaveDaysRequested();
    if (totalDays === null || totalDays <= 0) {
      void this.alertService.warning('Validation', 'Enter valid Total Leave Days Requested.');
      return;
    }

    const requiresConfiguredBalance =
      !this.isUnpaidLeaveType(this.leaveType()) &&
      !isCplDailyAdjustmentLeaveType(this.leaveType());
    if (
      requiresConfiguredBalance &&
      this.selectedEmployeeRecord() &&
      this.selectedLeaveTypeTotalLeaves() === null &&
      this.selectedLeaveTypeLeavesAvailed() === null
    ) {
      void this.alertService.warning(
        'Validation',
        'The selected leave type is not configured for this employee in Leave Management.',
      );
      return;
    }

    const remaining = this.selectedLeaveTypeRemainingLeaves();
    if (
      requiresConfiguredBalance &&
      remaining !== null &&
      totalDays > remaining
    ) {
      void this.alertService.warning(
        'Validation',
        'Requested leave days exceed the remaining leave balance for the selected leave type.',
      );
      return;
    }

    const payload = this.buildPayload();
    this.checkDuplicateLeaveApplication(payload);
  }

  private checkDuplicateLeaveApplication(payload: LeaveApplicationAddPayload): void {
    this.saving.set(true);
    this.cdr.markForCheck();
    this.leaveService
      .fetchLeaveApplicationsForEmployee(
        payload.headerInfo.employeeId,
        payload.leaveRequest.fromDate,
        payload.leaveRequest.toDate,
      )
      .subscribe({
        next: (applications) => {
          if (
            hasOverlappingLeaveApplication(
              applications,
              payload.headerInfo.employeeId,
              payload.leaveRequest.fromDate,
              payload.leaveRequest.toDate,
              this.editingId,
            )
          ) {
            this.saving.set(false);
            this.cdr.markForCheck();
            void this.alertService.warning(
              'Validation',
              'The employee already has a leave application that overlaps one of the selected dates.',
            );
            return;
          }

          if (isCplMonthlyLimitLeaveType(payload.leaveRequest.leaveType)) {
            this.checkCplMonthlyLimit(payload);
            return;
          }

          this.submitPayload(payload);
        },
        error: (error: unknown) => {
          this.saving.set(false);
          this.cdr.markForCheck();
          void this.alertService.error(
            'Validation Failed',
            formatApiErrorMessage(error, "Could not verify the employee's existing leave applications."),
          );
        },
      });
  }

  private checkCplMonthlyLimit(payload: LeaveApplicationAddPayload): void {
    const queryRange = getCplMonthlyQueryRange(
      payload.leaveRequest.fromDate,
      payload.leaveRequest.toDate,
    );
    if (!queryRange) {
      void this.alertService.warning('Validation', 'Enter valid From Date and To Date for CPL leave.');
      return;
    }

    this.saving.set(true);
    this.cdr.markForCheck();
    this.leaveService
      .fetchLeaveApplicationsForEmployee(
        payload.headerInfo.employeeId,
        queryRange.fromDate,
        queryRange.toDate,
      )
      .subscribe({
        next: (applications) => {
          if (
            exceedsCplMonthlyLeaveDayLimit(
              applications,
              payload.headerInfo.employeeId,
              payload.leaveRequest.fromDate,
              payload.leaveRequest.toDate,
              this.editingId,
            )
          ) {
            this.saving.set(false);
            this.cdr.markForCheck();
            void this.alertService.warning(
              'Validation',
              `CPL leave is limited to ${CPL_MONTHLY_LEAVE_DAY_LIMIT} days per employee per calendar month.`,
            );
            return;
          }

          this.submitPayload(payload);
        },
        error: (error: unknown) => {
          this.saving.set(false);
          this.cdr.markForCheck();
          void this.alertService.error(
            'Validation Failed',
            formatApiErrorMessage(error, "Could not verify the employee's monthly CPL usage."),
          );
        },
      });
  }

  private submitPayload(payload: LeaveApplicationAddPayload): void {
    const request$ = this.editingId
      ? this.leaveService.updateLeaveApplication(this.editingId, payload)
      : this.leaveService.addLeaveApplication(payload);

    this.saving.set(true);
    this.cdr.markForCheck();

    request$
      .pipe(
        switchMap(() => this.persistLeaveManagementBalance$(payload)),
        finalize(() => {
          this.saving.set(false);
          this.cdr.markForCheck();
        }),
      )
      .subscribe({
      next: async () => {
        if (!this.editingId) {
          this.formDraftService.clearDraft(LEAVE_APPLICATION_DRAFT_KEY);
        }
        const message = this.editingId
          ? 'Leave request updated successfully.'
          : 'Leave request submitted successfully.';
        await this.alertService.successAndWait(this.editingId ? 'Updated' : 'Saved', message);
        this.leaveService.fetchLeaveApplications().subscribe();
        void this.router.navigateByUrl('/employee-action/leave-application-form');
      },
      error: (error: unknown) => {
        const fallback = this.editingId
          ? 'Failed to update leave request.'
          : 'Failed to submit leave request.';
        void this.alertService.error(
          this.editingId ? 'Update Failed' : 'Save Failed',
          formatApiErrorMessage(error, fallback),
        );
      },
    });
  }

  private populateFromRecord(record: LeaveApplicationRecord): void {
    const emptyIfDash = (value: string): string => (value === '—' ? '' : value);
    const header = record.HeaderInfo;
    const leave = record.LeaveRequest;
    const balance = record.LeaveBalanceInformation;

    this.formNumber.set(emptyIfDash(header.formNumber));
    this.employeeId.set(emptyIfDash(header.employeeId));
    this.employeeName.set(emptyIfDash(header.employeeName));
    this.employeeCategory.set(emptyIfDash(header.employeeCategory));
    this.employmentNature.set(emptyIfDash(header.employmentNature));
    this.employmentType.set(emptyIfDash(header.employmentType));
    this.workGradeLevel.set(emptyIfDash(header.workGradeLevel));
    this.department.set(emptyIfDash(header.department));
    this.jobTitle.set(emptyIfDash(header.jobTitle));
    this.location.set(emptyIfDash(header.location));

    this.requestDate.set(emptyIfDash(leave.requestDate) || this.getTodayDate());
    this.leaveType.set(this.resolveLeaveTypeName(emptyIfDash(leave.leaveType)));
    this.causeOfLeave.set(emptyIfDash(leave.causeOfLeave));
    this.fromDate.set(formatDateForInput(emptyIfDash(leave.fromDate)));
    this.toDate.set(formatDateForInput(emptyIfDash(leave.toDate)));
    this.totalLeaveDaysRequested.set(
      leave.totalLeaveDaysRequested > 0 ? leave.totalLeaveDaysRequested : null,
    );
    this.requestStatus.set(
      leave.requestStatus === 'Approved' ||
        leave.requestStatus === 'Rejected' ||
        leave.requestStatus === 'Submitted'
        ? leave.requestStatus
        : '',
    );
    this.remarks.set(emptyIfDash(leave.remarks));

    this.totalLeaves.set(balance.totalLeaves !== null ? balance.totalLeaves : null);
    this.leavesAvailed.set(balance.leavesAvailed !== null ? balance.leavesAvailed : null);
    this.remainingLeaves.set(balance.remainingLeaves !== null ? balance.remainingLeaves : null);

    const matchedRecord = this.findMatchingEmployeeRecord(this.employeeId());
    this.loadSelectedEmployeeProfile(null, matchedRecord);
    this.applySelectedLeaveTypeBalance();
  }

  private findMatchingEmployeeRecord(employeeId: string): ApplicationFormRecord | null {
    const normalizedEmployeeId = employeeId.trim();
    if (!normalizedEmployeeId) {
      return null;
    }

    return (
      this.applicationFormService
        .getApplicationRecords()
        .find((record) => this.resolveEmployeeId(record) === normalizedEmployeeId) ?? null
    );
  }

  private loadSelectedEmployeeProfile(apiId: string | null, fallbackRecord: ApplicationFormRecord | null): void {
    const loadId = ++this.leaveManagementLoadId;
    const candidate = fallbackRecord ?? this.findMatchingEmployeeRecord(this.employeeId());

    if (!candidate) {
      this.selectedEmployeeRecord.set(null);
      this.selectedLeaveTypeTotalLeaves.set(null);
      this.selectedLeaveTypeLeavesAvailed.set(null);
      this.selectedLeaveTypeRemainingLeaves.set(null);
      this.loadingEmployeeLeaveManagement.set(false);
      this.cdr.markForCheck();
      return;
    }

    this.selectedEmployeeRecord.set(candidate);

    const resolvedApiId = (apiId || candidate.apiId || '').trim();
    if (!resolvedApiId) {
      this.applyLeaveBalanceFromEmployeeRecord(candidate);
      return;
    }

    this.loadingEmployeeLeaveManagement.set(true);
    this.cdr.markForCheck();
    this.applicationFormService.fetchEmployeeProfileDetail(resolvedApiId).subscribe({
      next: (fullRecord) => {
        if (loadId !== this.leaveManagementLoadId) {
          return;
        }
        this.applyLeaveBalanceFromEmployeeRecord(fullRecord);
      },
      error: (error: unknown) => {
        if (loadId !== this.leaveManagementLoadId) {
          return;
        }
        this.applyLeaveBalanceFromEmployeeRecord(candidate);
        void this.alertService.error(
          'Leave Management Unavailable',
          formatApiErrorMessage(error, 'Could not load the employee leave management details. Showing available profile data.'),
        );
      },
    });
  }

  private applyLeaveBalanceFromEmployeeRecord(record: ApplicationFormRecord | null): void {
    this.selectedEmployeeRecord.set(record);

    if (!record) {
      this.totalLeaves.set(null);
      this.leavesAvailed.set(null);
      this.remainingLeaves.set(null);
      this.applySelectedLeaveTypeBalance();
      this.loadingEmployeeLeaveManagement.set(false);
      this.cdr.markForCheck();
      return;
    }

    const aggregate = this.extractAggregateLeaveBalance(record);
    this.totalLeaves.set(aggregate.totalLeaves);
    this.leavesAvailed.set(aggregate.leavesAvailed);
    this.remainingLeaves.set(aggregate.remainingLeaves);
    this.applySelectedLeaveTypeBalance();
    this.loadingEmployeeLeaveManagement.set(false);
    this.cdr.markForCheck();
  }

  private buildPayload(): LeaveApplicationAddPayload {
    return {
      headerInfo: {
        type: this.resolveSelectedLeaveTypeCode(),
        formNumber: this.formNumber().trim(),
        employeeId: this.employeeId().trim(),
        employeeName: this.employeeName().trim(),
        employeeCategory: this.employeeCategory().trim(),
        employmentNature: this.employmentNature().trim(),
        employmentType: this.employmentType().trim(),
        workGradeLevel: this.workGradeLevel().trim(),
        department: this.department().trim(),
        jobTitle: this.jobTitle().trim(),
        location: this.location().trim(),
      },
      leaveRequest: {
        requestDate: formatDateSlashToApi(this.requestDate().trim() || this.getTodayDate()),
        leaveType: this.leaveType().trim(),
        causeOfLeave: this.causeOfLeave().trim(),
        fromDate: formatDateSlashToApi(this.fromDate().trim()),
        toDate: formatDateSlashToApi(this.toDate().trim()),
        totalLeaveDaysRequested: this.totalLeaveDaysRequested() ?? 0,
        requestStatus: this.requestStatus() || 'Submitted',
        remarks: this.remarks().trim(),
      },
      leaveBalanceInformation: {
        totalLeaves: this.totalLeaves() ?? 0,
        leavesAvailed: this.leavesAvailed() ?? 0,
        remainingLeaves: this.remainingLeaves() ?? 0,
      },
    };
  }

  private loadLeaveTypeOptions(): void {
    this.leaveTypeService.fetchLeaveTypes().subscribe({
      next: (records) => {
        this.leaveTypeOptions.set(
          records.filter((record) => {
            const status = String(record.status ?? '').trim().toLowerCase();
            return !status || status === '1' || status === 'active';
          }),
        );
        const currentLeaveType = this.leaveType().trim();
        if (currentLeaveType) {
          this.leaveType.set(this.resolveLeaveTypeName(currentLeaveType));
        }
        this.applySelectedLeaveTypeBalance();
        this.cdr.markForCheck();
      },
      error: (error: unknown) => {
        this.leaveTypeOptions.set([]);
        this.cdr.markForCheck();
        void this.alertService.error(
          'Load Failed',
          formatApiErrorMessage(error, 'Failed to load leave types.'),
        );
      },
    });
  }

  private buildEmployeeOptions(): LeaveEmployeeOption[] {
    return this.applicationFormService
      .getApplicationRecords()
      .map((record) => this.toEmployeeOption(record))
      .filter((option) => option.employeeId || option.employeeName);
  }

  private firstNonEmpty(...values: string[]): string {
    for (const value of values) {
      const text = value.trim();
      if (text) {
        return text;
      }
    }
    return '';
  }

  private toEmployeeOption(record: ApplicationFormRecord): LeaveEmployeeOption {
    const emptyIfDash = (value: string): string => (value === '—' ? '' : value);
    const detail = record.detail;
    const personal = detail?.personalInfo;
    const requisition = detail?.requisition;
    const remuneration = detail?.remuneration;
    const leaveBalance = this.extractLeaveBalanceFromRecord(record);

    return {
      employeeId: this.resolveEmployeeId(record),
      employeeName:
        emptyIfDash(personal?.personName ?? '') || emptyIfDash(record.EmployeeName),
      employeeCategory: emptyIfDash(record.EmploymentCategory),
      employmentNature: this.firstNonEmpty(
        emptyIfDash(personal?.employmentNature ?? ''),
        emptyIfDash(record.EmployeeNature),
        emptyIfDash(requisition?.company ?? ''),
      ),
      employmentType: normalizeEmploymentStatus(
        this.firstNonEmpty(
          emptyIfDash(personal?.employmentStatus ?? ''),
          emptyIfDash(record.EmploymentStatus),
          emptyIfDash(record.status),
        ),
      ),
      workGradeLevel:
        emptyIfDash(requisition?.costCenter ?? '') ||
        emptyIfDash(personal?.workGradeLevel ?? ''),
      department:
        emptyIfDash(record.Department) ||
        emptyIfDash(personal?.departmentInAhcp ?? ''),
      jobTitle:
        emptyIfDash(requisition?.internalJobTitle ?? '') ||
        emptyIfDash(record.Designation),
      location: glAccountBranchLabel(
        emptyIfDash(personal?.branchLocation ?? '') ||
          emptyIfDash(requisition?.location ?? '') ||
          emptyIfDash(personal?.city ?? ''),
      ),
      leaveType: leaveBalance.leaveType,
      totalLeaves: leaveBalance.totalLeaves,
      leavesAvailed: leaveBalance.leavesAvailed,
      remainingLeaves: leaveBalance.remainingLeaves,
    };
  }

  private extractLeaveBalanceFromRecord(record: ApplicationFormRecord): {
    leaveType: string;
    totalLeaves: number | null;
    leavesAvailed: number | null;
    remainingLeaves: number | null;
  } {
    const emptyIfDash = (value: string): string => (value === '—' ? '' : value);
    const remuneration = record.detail?.remuneration;
    const leaveRows = this.getLeaveRowsWithDefaultTypes(
      record.detail?.leaveManagement ?? [],
    );
    const primaryLeave = leaveRows[0];

    const leaveType = this.resolveLeaveTypeName(
      emptyIfDash(remuneration?.leaveType ?? primaryLeave?.leaveType ?? ''),
    );

    const matchedRow =
      leaveRows.find((row) => this.leaveTypesMatch(row.leaveType, leaveType)) ?? primaryLeave;

    const totalLeaves = this.parseNumber(
      matchedRow?.leavesAllocated ||
        remuneration?.totalLeaves ||
        remuneration?.leaveDays ||
        '',
    );
    const leavesAvailed = this.parseNumber(
      matchedRow?.leavesAvailed || remuneration?.leavesAvailed || '',
    );
    const remainingFromProfile = this.parseNumber(
      matchedRow?.remainingLeave || remuneration?.remainingLeaves || '',
    );
    const remainingLeaves =
      remainingFromProfile ??
      (totalLeaves !== null && leavesAvailed !== null
        ? Math.max(totalLeaves - leavesAvailed, 0)
        : null);

    return {
      leaveType,
      totalLeaves,
      leavesAvailed,
      remainingLeaves,
    };
  }

  private extractAggregateLeaveBalance(record: ApplicationFormRecord): {
    totalLeaves: number | null;
    leavesAvailed: number | null;
    remainingLeaves: number | null;
  } {
    const leaveRows = record.detail?.leaveManagement ?? [];
    if (!leaveRows.length) {
      const singleBalance = this.extractLeaveBalanceFromRecord(record);
      return {
        totalLeaves: singleBalance.totalLeaves,
        leavesAvailed: singleBalance.leavesAvailed,
        remainingLeaves: singleBalance.remainingLeaves,
      };
    }

    let totalLeaves = 0;
    let leavesAvailed = 0;
    let remainingLeaves = 0;
    let hasAnyValue = false;

    for (const row of leaveRows) {
      const allocated = this.parseNumber(row.leavesAllocated);
      const availed = this.parseNumber(row.leavesAvailed);
      const remaining =
        this.parseNumber(row.remainingLeave) ??
        (allocated !== null && availed !== null ? Math.max(allocated - availed, 0) : null);

      if (allocated !== null) {
        totalLeaves += allocated;
        hasAnyValue = true;
      }
      if (availed !== null) {
        leavesAvailed += availed;
        hasAnyValue = true;
      }
      if (remaining !== null) {
        remainingLeaves += remaining;
        hasAnyValue = true;
      }
    }

    return hasAnyValue
      ? { totalLeaves, leavesAvailed, remainingLeaves }
      : { totalLeaves: null, leavesAvailed: null, remainingLeaves: null };
  }

  private extractLeaveBalanceForLeaveType(
    record: ApplicationFormRecord,
    selectedLeaveType: string,
  ): {
    totalLeaves: number | null;
    leavesAvailed: number | null;
    remainingLeaves: number | null;
  } {
    const emptyIfDash = (value: string): string => (value === '—' ? '' : value);
    const remuneration = record.detail?.remuneration;
    const leaveRows = this.getLeaveRowsWithDefaultTypes(
      record.detail?.leaveManagement ?? [],
    );
    const resolvedLeaveType = this.resolveLeaveTypeName(selectedLeaveType);

    const matchedRow = leaveRows.find((row) =>
      this.leaveTypesMatch(row.leaveType, resolvedLeaveType),
    );

    if (matchedRow) {
      const totalLeaves = this.parseNumber(matchedRow.leavesAllocated);
      const leavesAvailed = this.parseNumber(matchedRow.leavesAvailed);
      const remainingFromProfile = this.parseNumber(matchedRow.remainingLeave);
      return {
        totalLeaves,
        leavesAvailed,
        remainingLeaves:
          remainingFromProfile ??
          (totalLeaves !== null && leavesAvailed !== null
            ? Math.max(totalLeaves - leavesAvailed, 0)
            : null),
      };
    }

    if (
      this.leaveTypesMatch(remuneration?.leaveType ?? '', resolvedLeaveType) ||
      leaveRows.length === 0
    ) {
      return {
        totalLeaves: this.parseNumber(
          remuneration?.totalLeaves || remuneration?.leaveDays || '',
        ),
        leavesAvailed: this.parseNumber(remuneration?.leavesAvailed || ''),
        remainingLeaves: this.parseNumber(remuneration?.remainingLeaves || ''),
      };
    }

    return {
      totalLeaves: null,
      leavesAvailed: null,
      remainingLeaves: null,
    };
  }

  protected resolveLeaveTypeName(value: string): string {
    const trimmed = value.trim();
    if (!trimmed) {
      return '';
    }

    const normalized = trimmed.toLowerCase();
    const matched = this.leaveTypeOptions().find((option) => {
      const name = String(option.name ?? '').trim().toLowerCase();
      const code = String(option.code ?? '').trim().toLowerCase();
      const type = String(option.type ?? '').trim().toLowerCase();
      return name === normalized || code === normalized || type === normalized;
    });
    return matched?.name?.trim() || trimmed;
  }

  private resolveSelectedLeaveTypeCode(): string {
    const selectedLeaveType = this.leaveType().trim();
    if (!selectedLeaveType) {
      return '';
    }

    const normalized = this.resolveLeaveTypeName(selectedLeaveType).toLowerCase();
    const matched = this.leaveTypeOptions().find((option) => {
      const name = String(option.name ?? '').trim().toLowerCase();
      const code = String(option.code ?? '').trim().toLowerCase();
      const type = this.getLeaveTypeCode(option).toLowerCase();
      return name === normalized || code === normalized || type === normalized;
    });

    if (matched) {
      return this.getLeaveTypeCode(matched);
    }

    const originalLeaveName = this.resolveLeaveTypeName(
      this.originalLeaveApplicationRecord?.LeaveRequest.leaveType ?? '',
    ).trim().toLowerCase();
    if (originalLeaveName && originalLeaveName === normalized) {
      return this.originalLeaveApplicationRecord?.LeaveTypeCode?.trim() || '';
    }
    return '';
  }

  private getLeaveTypeCode(option: LeaveTypeRecord): string {
    return String(option.type ?? '').trim() || String(option['Type'] ?? '').trim();
  }

  protected isUnpaidLeaveType(value: string): boolean {
    const leaveTypeName = this.resolveLeaveTypeName(value).trim().toLowerCase();
    if (!leaveTypeName) {
      return false;
    }

    return this.leaveTypeOptions().some((option) => {
      const optionName = String(option.name ?? '').trim().toLowerCase();
      const optionCode = String(option.code ?? '').trim().toLowerCase();
      const optionType = String(option.type ?? '').trim().toLowerCase();
      const nameMatches =
        optionName === leaveTypeName ||
        optionCode === leaveTypeName;

      return nameMatches && (optionType === '02' || optionType === 'unpaid');
    });
  }

  private leaveTypesMatch(left: string, right: string): boolean {
    const normalizedLeft = this.resolveLeaveTypeName(left).toLowerCase();
    const normalizedRight = this.resolveLeaveTypeName(right).toLowerCase();
    return Boolean(normalizedLeft && normalizedRight && normalizedLeft === normalizedRight);
  }

  private getLeaveRowsWithDefaultTypes(
    rows: ApplicationFormDetail['leaveManagement'],
  ): ApplicationFormDetail['leaveManagement'] {
    const defaultOptions = this.leaveTypeOptions().filter(
      (option) =>
        String(option.type ?? '').trim() === '02' ||
        isCplLeaveType(`${option.name} ${option.code}`) ||
        isCplDailyAdjustmentLeaveType(`${option.name} ${option.code}`),
    );
    if (!defaultOptions.length) {
      return rows;
    }

    const combinedRows = rows.map((row) => ({ ...row }));
    for (const option of defaultOptions) {
      const leaveTypeName = String(option.name ?? '').trim();
      if (!leaveTypeName) {
        continue;
      }

      const exists = combinedRows.some((row) =>
        this.leaveTypesMatch(row.leaveType, leaveTypeName),
      );
      if (!exists) {
        combinedRows.push({
          leaveType: leaveTypeName,
          leavesAllocated: '0',
          leavesAvailed: '0',
          remainingLeave: '0',
        });
      }
    }

    return combinedRows;
  }

  private resolveEmployeeId(record: ApplicationFormRecord): string {
    const fromLogin = record.detail?.loginDetails.employeeCode?.trim();
    if (fromLogin) {
      return fromLogin;
    }
    if (record.apiId?.trim()) {
      return record.apiId.trim();
    }
    if (record.EmployeeCode) {
      return String(record.EmployeeCode);
    }
    return '';
  }

  private filterEmployeeSuggestions(query: string): LeaveEmployeeOption[] {
    const q = query.trim().toLowerCase();
    if (!q) {
      return [];
    }

    return this.employeeOptions()
      .filter(
        (employee) =>
          employee.employeeId.toLowerCase().includes(q) ||
          employee.employeeName.toLowerCase().includes(q) ||
          employee.department.toLowerCase().includes(q) ||
          employee.jobTitle.toLowerCase().includes(q),
      )
      .slice(0, 10);
  }

  private populateFromEmployeeOption(employee: LeaveEmployeeOption): void {
    this.employeeId.set(employee.employeeId);
    this.employeeName.set(employee.employeeName);
    this.employeeCategory.set(employee.employeeCategory);
    this.employmentNature.set(employee.employmentNature);
    this.employmentType.set(employee.employmentType);
    this.workGradeLevel.set(employee.workGradeLevel);
    this.department.set(employee.department);
    this.jobTitle.set(employee.jobTitle);
    this.location.set(employee.location);

    if (!this.editingId) {
      this.leaveType.set('');
      if (this.selectedEmployeeRecord()) {
        const balance = this.extractAggregateLeaveBalance(this.selectedEmployeeRecord()!);
        this.totalLeaves.set(balance.totalLeaves);
        this.leavesAvailed.set(balance.leavesAvailed);
        this.remainingLeaves.set(balance.remainingLeaves);
      } else {
        this.totalLeaves.set(employee.totalLeaves);
        this.leavesAvailed.set(employee.leavesAvailed);
        this.remainingLeaves.set(employee.remainingLeaves);
      }
      if (!this.requestStatus()) {
        this.requestStatus.set('Submitted');
      }
    }

    this.applySelectedLeaveTypeBalance();
  }

  private applySelectedLeaveTypeBalance(): void {
    const record = this.selectedEmployeeRecord();
    const selectedLeaveType = this.leaveType().trim();

    if (!record) {
      this.selectedLeaveTypeTotalLeaves.set(null);
      this.selectedLeaveTypeLeavesAvailed.set(null);
      this.selectedLeaveTypeRemainingLeaves.set(null);
      return;
    }

    if (!selectedLeaveType) {
      this.selectedLeaveTypeTotalLeaves.set(null);
      this.selectedLeaveTypeLeavesAvailed.set(null);
      this.selectedLeaveTypeRemainingLeaves.set(null);
      return;
    }

    const balance = this.extractLeaveBalanceForLeaveType(record, selectedLeaveType);
    this.selectedLeaveTypeTotalLeaves.set(balance.totalLeaves);
    this.selectedLeaveTypeLeavesAvailed.set(balance.leavesAvailed);
    this.selectedLeaveTypeRemainingLeaves.set(balance.remainingLeaves);
  }

  private persistLeaveManagementBalance$(payload: LeaveApplicationAddPayload): Observable<null> {
    const currentLeaveType = this.resolveLeaveTypeName(payload.leaveRequest.leaveType);
    const currentDays = payload.leaveRequest.totalLeaveDaysRequested;
    const currentProfile = this.selectedEmployeeRecord();
    const currentProfileId = currentProfile?.apiId?.trim() || '';

    if (!currentProfile || !currentProfileId || !currentProfile.detail || !currentLeaveType || currentDays <= 0) {
      return of(null);
    }

    const currentSnapshot = {
      apiId: currentProfileId,
      record: currentProfile,
      leaveType: currentLeaveType,
      days: currentDays,
    };

    const originalEmployeeId = this.originalLeaveApplicationRecord?.HeaderInfo.employeeId?.trim() || '';
    const originalLeaveType = this.resolveLeaveTypeName(
      this.originalLeaveApplicationRecord?.LeaveRequest.leaveType ?? '',
    );
    const originalDays = this.originalLeaveApplicationRecord?.LeaveRequest.totalLeaveDaysRequested ?? 0;

    if (!this.editingId || !originalEmployeeId || !originalLeaveType || originalDays <= 0) {
      return this.updateEmployeeLeaveBalances$(currentSnapshot.record, currentSnapshot.apiId, [
        { leaveType: currentSnapshot.leaveType, daysDelta: currentSnapshot.days },
      ]).pipe(switchMap(() => of(null)));
    }

    const originalProfile =
      this.applicationFormService
        .getApplicationRecords()
        .find((item) => this.resolveEmployeeId(item) === originalEmployeeId) ?? null;
    const originalProfileId = originalProfile?.apiId?.trim() || '';

    if (!originalProfileId) {
      return this.updateEmployeeLeaveBalances$(currentSnapshot.record, currentSnapshot.apiId, [
        { leaveType: currentSnapshot.leaveType, daysDelta: currentSnapshot.days },
      ]).pipe(switchMap(() => of(null)));
    }

    if (originalProfileId === currentSnapshot.apiId) {
      const deltas = new Map<string, number>();
      deltas.set(originalLeaveType, (deltas.get(originalLeaveType) ?? 0) - originalDays);
      deltas.set(currentSnapshot.leaveType, (deltas.get(currentSnapshot.leaveType) ?? 0) + currentSnapshot.days);
      return this.updateEmployeeLeaveBalances$(
        currentSnapshot.record,
        currentSnapshot.apiId,
        [...deltas.entries()]
          .filter(([, daysDelta]) => daysDelta !== 0)
          .map(([leaveType, daysDelta]) => ({ leaveType, daysDelta })),
      ).pipe(switchMap(() => of(null)));
    }

    return forkJoin([
      this.fetchProfileForBalanceUpdate$(originalProfileId, originalProfile),
      this.fetchProfileForBalanceUpdate$(currentSnapshot.apiId, currentSnapshot.record),
    ]).pipe(
      switchMap(([originalRecord, currentRecord]) =>
        forkJoin([
          this.updateEmployeeLeaveBalances$(originalRecord, originalProfileId, [
            { leaveType: originalLeaveType, daysDelta: -originalDays },
          ]),
          this.updateEmployeeLeaveBalances$(currentRecord, currentSnapshot.apiId, [
            { leaveType: currentSnapshot.leaveType, daysDelta: currentSnapshot.days },
          ]),
        ]),
      ),
      switchMap(() => of(null)),
    );
  }

  private fetchProfileForBalanceUpdate$(
    apiId: string,
    fallback: ApplicationFormRecord | null,
  ): Observable<ApplicationFormRecord> {
    if (fallback?.detail) {
      return of(fallback);
    }
    return this.applicationFormService.fetchEmployeeProfileDetail(apiId);
  }

  private updateEmployeeLeaveBalances$(
    record: ApplicationFormRecord,
    apiId: string,
    adjustments: Array<{ leaveType: string; daysDelta: number }>,
  ): Observable<ApplicationFormRecord | null> {
    if (!record.detail || adjustments.length === 0) {
      return of(null);
    }

    const updatedDetail = this.applyLeaveAdjustments(record.detail, adjustments);
    const updatedRecord: ApplicationFormRecord = {
      ...record,
      detail: updatedDetail,
    };
    const payload = this.applicationFormService.buildFlatEmployeeProfilePayload(updatedDetail);
    return this.applicationFormService.updateEmployeeProfile(apiId, payload).pipe(
      switchMap(() => {
        if (record.apiId === this.selectedEmployeeRecord()?.apiId) {
          this.selectedEmployeeRecord.set(updatedRecord);
          const aggregate = this.extractAggregateLeaveBalance(updatedRecord);
          this.totalLeaves.set(aggregate.totalLeaves);
          this.leavesAvailed.set(aggregate.leavesAvailed);
          this.remainingLeaves.set(aggregate.remainingLeaves);
          this.applySelectedLeaveTypeBalance();
        }
        return of(updatedRecord);
      }),
    );
  }

  private applyLeaveAdjustments(
    detail: ApplicationFormDetail,
    adjustments: Array<{ leaveType: string; daysDelta: number }>,
  ): ApplicationFormDetail {
    const normalizedAdjustments = adjustments
      .map((adjustment) => ({
        leaveType: this.resolveLeaveTypeName(adjustment.leaveType),
        daysDelta: adjustment.daysDelta,
      }))
      .filter((adjustment) => adjustment.leaveType && adjustment.daysDelta !== 0);

    if (!normalizedAdjustments.length) {
      return detail;
    }

    const updatedLeaveManagement = detail.leaveManagement.map((row) => {
      const matchingAdjustment = normalizedAdjustments.find((adjustment) =>
        this.leaveTypesMatch(row.leaveType, adjustment.leaveType),
      );
      if (!matchingAdjustment) {
        return { ...row };
      }

      const allocated = this.parseNumber(row.leavesAllocated) ?? 0;
      const currentAvailed = this.parseNumber(row.leavesAvailed) ?? 0;
      const nextAvailed = Math.max(currentAvailed + matchingAdjustment.daysDelta, 0);
      const nextRemaining = Math.max(allocated - nextAvailed, 0);

      return {
        ...row,
        leavesAvailed: this.formatLeaveNumber(nextAvailed),
        remainingLeave: this.formatLeaveNumber(nextRemaining),
      };
    });

    const primaryRow = updatedLeaveManagement[0];
    const remuneration = primaryRow
      ? {
          ...detail.remuneration,
          leaveType: primaryRow.leaveType || detail.remuneration.leaveType,
          leaveDays: primaryRow.leavesAllocated || detail.remuneration.leaveDays,
          totalLeaves: primaryRow.leavesAllocated || detail.remuneration.totalLeaves,
          leavesAvailed: primaryRow.leavesAvailed || detail.remuneration.leavesAvailed,
          remainingLeaves: primaryRow.remainingLeave || detail.remuneration.remainingLeaves,
        }
      : detail.remuneration;

    return {
      ...detail,
      remuneration,
      leaveManagement: updatedLeaveManagement,
    };
  }

  private formatLeaveNumber(value: number): string {
    return Number.isInteger(value) ? `${value}` : value.toFixed(1).replace(/\.0$/, '');
  }

  private syncTotalLeaveDays(): void {
    const from = this.parseDate(this.fromDate());
    const to = this.parseDate(this.toDate());
    if (!from || !to || to < from) {
      return;
    }
    const diffMs = to.getTime() - from.getTime();
    this.totalLeaveDaysRequested.set(Math.floor(diffMs / 86_400_000) + 1);
  }

  private syncRemainingLeaves(): void {
    const total = this.totalLeaves();
    const availed = this.leavesAvailed();
    if (total === null || availed === null) {
      return;
    }
    this.remainingLeaves.set(Math.max(total - availed, 0));
  }

  private parseNumber(value: number | string | null): number | null {
    if (value === null || value === '') {
      return null;
    }
    const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value));
    return Number.isFinite(parsed) ? parsed : null;
  }

  private parseDate(value: string): Date | null {
    return parseSlashOrIsoDate(value);
  }

  private generateFormNumber(): string {
    const year = new Date().getFullYear();
    const suffix = String(Date.now()).slice(-4);
    return `LR-${year}-${suffix}`;
  }

  private getTodayDate(): string {
    return new Date().toISOString().split('T')[0];
  }

  private initializeSectionObserver(): void {
    const sections = this.sectionIds
      .map((sectionId) => document.getElementById(sectionId))
      .filter((section): section is HTMLElement => section !== null);

    if (!sections.length) {
      return;
    }

    const visibleSections = new Map<string, number>();
    this.sectionObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const sectionId = (entry.target as HTMLElement).id;
          if (entry.isIntersecting) {
            visibleSections.set(sectionId, entry.intersectionRatio);
          } else {
            visibleSections.delete(sectionId);
          }
        }

        if (!visibleSections.size) {
          return;
        }

        const nextActiveSection = [...visibleSections.entries()].sort((left, right) => {
          return right[1] - left[1];
        })[0]?.[0];

        if (nextActiveSection) {
          this.activeSection.set(nextActiveSection);
        }
      },
      {
        root: null,
        rootMargin: '-120px 0px -55% 0px',
        threshold: [0.2, 0.35, 0.5, 0.7],
      },
    );

    for (const section of sections) {
      this.sectionObserver.observe(section);
    }
  }
}
